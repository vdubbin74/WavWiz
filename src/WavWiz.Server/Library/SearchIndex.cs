using System.Diagnostics;
using System.Globalization;
using System.Text;
namespace WavWiz.Server.Library;

/// <summary>
/// 0.8.2 search: one box over songs, albums, artists, playlists (and smart playlists) and radio stations. An in-memory token index built
/// from the database, so a query never scans the track table:
///  - names are normalized (accents and case dropped, punctuation = space, a leading "the" ignored; AC/DC also indexes as "acdc"),
///  - each query word matches a word that is the same, starts with it, contains it (3+ letters), or is a typo away (1 edit for 4-7 letters,
///    2 for 8+, swapped letters count as one edit; also a typo inside the start of a longer word),
///  - every query word has to match somewhere in the item (title, artist, album, ...), better matches and better fields rank higher,
///    then favorites / ratings / plays break ties.
/// The index is rebuilt after a scan, an edit (tag editor, hide, aliases) or a playlist / station change, and checks a cheap stamp so
/// nothing is missed. Small libraries rebuild before answering; a big one keeps answering from the old index while it rebuilds.
/// </summary>
public sealed class SearchIndex
{
    public enum Kind : byte { Track, Album, Artist, Playlist, Smart, Radio }
    public sealed record Hit(Kind Kind, int Index, double Score);
    public sealed record Entry(Kind Kind, long Id, string Name, string Sub, string Key, double Pop, int Count, long ArtId, int? Year);

    private sealed class Built
    {
        public List<Entry> Items = new();
        public Dictionary<string, int> Vocab = new(StringComparer.Ordinal);
        public List<string> Words = new();
        public List<uint> Masks = new();               // per word: which letters / digits it has (a fast "can this possibly match" check)
        public List<List<(int Item, float W)>> Post = new();
        public List<string[]> Names = new();          // per item: the normalized main name (for whole-name bonuses)
        public string Stamp = "";
        public int Tracks;
    }

    private readonly Db _db;
    private readonly Func<IEnumerable<(long Id, string Name)>>? _smart;
    private volatile Built? _ix;
    private volatile bool _dirty = true;
    private int _building;
    private readonly object _lock = new();
    private DateTime _stampAt = DateTime.MinValue;
    /// <summary>Above this many songs a stale index keeps answering while a new one is built in the background.</summary>
    public int SyncLimit { get; set; } = 25000;
    public long LastBuildMs { get; private set; }
    public long LastQueryMs { get; private set; }

    public SearchIndex(Db db, Func<IEnumerable<(long Id, string Name)>>? smart = null) { _db = db; _smart = smart; }
    public void Invalidate() => _dirty = true;

    // ---------------- normalization ----------------
    /// <summary>Lower case, accents removed (é->e, ß->ss, ø->o ...), anything not a letter or digit becomes a space, spaces collapsed.</summary>
    public static string Norm(string? s)
    {
        if (string.IsNullOrEmpty(s)) return "";
        var d = s.Normalize(NormalizationForm.FormD); var sb = new StringBuilder(d.Length);
        bool sp = true;
        foreach (var ch0 in d)
        {
            if (CharUnicodeInfo.GetUnicodeCategory(ch0) == UnicodeCategory.NonSpacingMark) continue;
            var ch = char.ToLowerInvariant(ch0);
            string? rep = ch switch { 'ß' => "ss", 'æ' => "ae", 'œ' => "oe", 'ø' => "o", 'ł' => "l", 'đ' => "d", 'ð' => "d", 'þ' => "th", 'ı' => "i", '&' => " and ", _ => null };
            if (rep != null) { foreach (var r in rep) { if (r == ' ') { if (!sp) { sb.Append(' '); sp = true; } } else { sb.Append(r); sp = false; } } continue; }
            if (char.IsLetterOrDigit(ch)) { sb.Append(ch); sp = false; }
            else if (ch == '\'' || ch == '’') { }                     // don't -> dont, guns n' roses -> guns n roses
            else if (!sp) { sb.Append(' '); sp = true; }
        }
        return sb.ToString().Trim();
    }
    /// <summary>A name's words for the index: normalized, a leading "the" dropped (it stays searchable as a word only when it is the whole name).</summary>
    public static string[] Words(string? s)
    {
        var n = Norm(s); if (n.Length == 0) return Array.Empty<string>();
        var w = n.Split(' ', StringSplitOptions.RemoveEmptyEntries);
        if (w.Length > 1 && w[0] == "the") w = w[1..];
        return w;
    }
    /// <summary>Query words: like <see cref="Words"/>; "the" alone at the start is ignored.</summary>
    public static string[] QueryWords(string? q) => Words(q).Take(8).ToArray();

    /// <summary>Optimal string alignment distance (insert / delete / change / swap two neighbours), stops early above max.</summary>
    /// <summary>One bit per letter a-z (digits share the top bits): a query word with more than k letters the indexed word lacks cannot be
    /// within k edits of it, so most of the vocabulary is skipped without running the edit distance.</summary>
    public static uint Mask(string w)
    {
        uint m = 0;
        foreach (var ch in w) m |= ch is >= 'a' and <= 'z' ? 1u << (ch - 'a') : ch is >= '0' and <= '9' ? 1u << (26 + (ch - '0') % 6) : 0;
        return m;
    }
    public static int Distance(string a, string b, int max)
    {
        int n = a.Length, m = b.Length; if (Math.Abs(n - m) > max) return max + 1;
        if (n == 0) return m; if (m == 0) return n;
        Span<int> buf = m < 80 ? stackalloc int[3 * (m + 1)] : new int[3 * (m + 1)];
        var d0 = buf[..(m + 1)]; var d1 = buf.Slice(m + 1, m + 1); var d2 = buf.Slice(2 * (m + 1), m + 1);
        for (int j = 0; j <= m; j++) d1[j] = j;
        for (int i = 1; i <= n; i++)
        {
            d2[0] = i; int rowMin = i;
            for (int j = 1; j <= m; j++)
            {
                int cost = a[i - 1] == b[j - 1] ? 0 : 1;
                int v = Math.Min(Math.Min(d1[j] + 1, d2[j - 1] + 1), d1[j - 1] + cost);
                if (i > 1 && j > 1 && a[i - 1] == b[j - 2] && a[i - 2] == b[j - 1]) v = Math.Min(v, d0[j - 2] + 1);
                d2[j] = v; if (v < rowMin) rowMin = v;
            }
            if (rowMin > max) return max + 1;
            var t0 = d0; d0 = d1; d1 = d2; d2 = t0;
        }
        return d1[m];
    }
    private static int Allowed(int len) => len <= 3 ? 0 : len <= 7 ? 1 : 2;

    /// <summary>How well one query word matches one indexed word (0 = no match).</summary>
    public static double WordMatch(string q, string w)
    {
        if (q == w) return 1.0;
        if (w.StartsWith(q, StringComparison.Ordinal)) return q.Length == 1 ? 0.55 : 0.88 - Math.Min(0.18, (w.Length - q.Length) * 0.015);
        if (q.Length >= 3 && w.Contains(q, StringComparison.Ordinal)) return 0.62;
        int k = Allowed(q.Length); if (k == 0) return 0;
        if (Math.Abs(q.Length - w.Length) <= k) { int d = Distance(q, w, k); if (d <= k) return d == 1 ? 0.74 : 0.6; }
        if (w.Length > q.Length && q.Length >= 4) { int d = Distance(q, w[..q.Length], k); if (d <= k) return d == 1 ? 0.56 : 0.45; }   // "beatels" -> "beatles", "metalica" -> "metallica"
        return 0;
    }

    // ---------------- build ----------------
    private string Stamp()
    {
        try
        {
            var t = _db.Query("SELECT COUNT(*), COALESCE(MAX(id),0), COALESCE(SUM(mtime),0) FROM track WHERE missing=0", r => $"{r.GetInt64(0)}/{r.GetInt64(1)}/{r.GetInt64(2)}").FirstOrDefault();
            var p = _db.Query("SELECT COUNT(*), COALESCE(MAX(updated_at),'') FROM playlist", r => $"{r.GetInt64(0)}/{r.GetString(1)}").FirstOrDefault();
            var rs = _db.Query("SELECT COUNT(*), COALESCE(MAX(id),0), COALESCE(SUM(LENGTH(name)),0) FROM radio_station", r => $"{r.GetInt64(0)}/{r.GetInt64(1)}/{r.GetInt64(2)}").FirstOrDefault();
            var sm = _db.Setting("smart.playlists") ?? _db.Setting("library.smart") ?? "";
            return t + "|" + p + "|" + rs + "|" + sm.Length;
        }
        catch { return Guid.NewGuid().ToString(); }
    }

    public void Rebuild()
    {
        var sw = Stopwatch.StartNew();
        var b = new Built { Stamp = Stamp() };
        void Add(Entry e, params (string? Text, float W)[] fields)
        {
            int idx = b.Items.Count; b.Items.Add(e);
            var best = new Dictionary<int, float>();
            foreach (var (text, w) in fields)
            {
                var words = Words(text); if (words.Length == 0) continue;
                foreach (var word in words) Put(word, w);
                if (words.Length > 1)
                {   // AC/DC -> "acdc", "Guns N' Roses" -> "gunsnroses": the name with no spaces, for people who type it that way
                    var joined = string.Concat(words); if (joined.Length <= 40) Put(joined, w * 0.95f);
                }
            }
            foreach (var (tok, w) in best) b.Post[tok].Add((idx, w));
            b.Names.Add(Words(e.Name));
            void Put(string word, float w)
            {
                if (!b.Vocab.TryGetValue(word, out var id)) { id = b.Words.Count; b.Vocab[word] = id; b.Words.Add(word); b.Masks.Add(Mask(word)); b.Post.Add(new()); }
                if (!best.TryGetValue(id, out var o) || o < w) best[id] = w;
            }
        }
        // songs (favorites / stars / plays make the popularity used to break ties)
        var tracks = _db.Query(@"SELECT t.id, t.title, t.artist, t.album_artist, t.album, COALESCE(t.genre,''), t.year, COALESCE(s.play_count,0), COALESCE(r.stars,0),
                EXISTS(SELECT 1 FROM favorite f WHERE f.kind='track' AND f.ref=CAST(t.id AS TEXT))
            FROM track t LEFT JOIN track_stats s ON s.track_id=t.id LEFT JOIN track_rating r ON r.track_id=t.id WHERE t.missing=0",
            r => (Id: r.GetInt64(0), Title: r.GetString(1), Artist: r.GetString(2), Aa: r.GetString(3), Album: r.GetString(4), Genre: r.GetString(5), Year: r.IsDBNull(6) ? (int?)null : r.GetInt32(6),
                  Plays: r.GetInt64(7), Stars: r.GetInt32(8), Fav: r.GetInt64(9) != 0));
        b.Tracks = tracks.Count;
        foreach (var t in tracks)
        {
            double pop = Math.Log(1 + t.Plays) * 0.2 + t.Stars * 0.12 + (t.Fav ? 0.4 : 0);
            Add(new Entry(Kind.Track, t.Id, t.Title, t.Artist, "", pop, 1, t.Id, t.Year),
                (t.Title, 1.0f), (t.Artist, 0.78f), (t.Aa == t.Artist ? null : t.Aa, 0.6f), (OnlineArt.IsUnknown(t.Album) ? null : t.Album, 0.62f), (t.Genre, 0.35f));
        }
        // albums
        var albums = new Dictionary<string, (string Aa, string Album, int N, long Art, int? Year, double Pop)>(StringComparer.Ordinal);
        foreach (var t in tracks)
        {
            if (OnlineArt.IsUnknown(t.Album)) continue;
            var k = t.Aa + "\u001f" + t.Album;
            double p = Math.Log(1 + t.Plays) * 0.05 + (t.Fav ? 0.05 : 0);
            albums[k] = albums.TryGetValue(k, out var a) ? (a.Aa, a.Album, a.N + 1, Math.Min(a.Art, t.Id), a.Year ?? t.Year, a.Pop + p) : (t.Aa, t.Album, 1, t.Id, t.Year, p);
        }
        var favAlbums = _db.Query("SELECT ref FROM favorite WHERE kind='album'", r => r.GetString(0)).ToHashSet(StringComparer.Ordinal);
        foreach (var (k, a) in albums)
            Add(new Entry(Kind.Album, 0, a.Album, a.Aa, k, Math.Min(1.0, a.Pop) + (favAlbums.Contains(k) ? 0.4 : 0), a.N, a.Art, a.Year), (a.Album, 1.0f), (a.Aa, 0.72f));
        // artists (album artists and song artists; one entry per name)
        var artists = new Dictionary<string, (string Name, int N, long Art, double Pop, HashSet<string> Albums)>(StringComparer.OrdinalIgnoreCase);
        foreach (var t in tracks)
            foreach (var name in t.Aa == t.Artist || string.IsNullOrWhiteSpace(t.Aa) ? new[] { t.Artist } : new[] { t.Aa, t.Artist })
            {
                if (OnlineArt.IsUnknown(name)) continue;
                if (!artists.TryGetValue(name, out var a)) artists[name] = a = (name, 0, t.Id, 0, new HashSet<string>(StringComparer.Ordinal));
                if (!OnlineArt.IsUnknown(t.Album)) a.Albums.Add(t.Album);
                artists[name] = (a.Name, a.N + 1, Math.Min(a.Art, t.Id), a.Pop + Math.Log(1 + t.Plays) * 0.04, a.Albums);
            }
        foreach (var a in artists.Values) Add(new Entry(Kind.Artist, 0, a.Name, "", a.Name, Math.Min(1.2, a.Pop + Math.Log(1 + a.N) * 0.05), a.N, a.Art, a.Albums.Count), (a.Name, 1.0f));
        // playlists, smart playlists, radio stations
        foreach (var p in _db.Query("SELECT p.id, p.name, (SELECT COUNT(*) FROM playlist_item i WHERE i.playlist_id=p.id) FROM playlist p", r => (r.GetInt64(0), r.GetString(1), r.GetInt32(2))))
            Add(new Entry(Kind.Playlist, p.Item1, p.Item2, "Playlist", "", 0.2, p.Item3, 0, null), (p.Item2, 1.0f));
        if (_smart != null) try { foreach (var (id, name) in _smart()) Add(new Entry(Kind.Smart, id, name, "Smart playlist", "", 0.2, 0, 0, null), (name, 1.0f)); } catch { }
        foreach (var r0 in _db.Query("SELECT id, name, COALESCE(genre,''), favorite FROM radio_station", r => (r.GetInt64(0), r.GetString(1), r.GetString(2), r.GetInt32(3) != 0)))
            Add(new Entry(Kind.Radio, r0.Item1, r0.Item2, r0.Item3, "", r0.Item4 ? 0.3 : 0.1, 0, 0, null), (r0.Item2, 1.0f), (r0.Item3, 0.4f));
        _ix = b; LastBuildMs = sw.ElapsedMilliseconds;
    }

    private Built Index()
    {
        var ix = _ix;
        if (!_dirty && ix != null && DateTime.UtcNow - _stampAt < TimeSpan.FromSeconds(5)) return ix;
        if (!_dirty && ix != null)
        {   // every few seconds: something changed that no event told us about (a playlist edit, a station added from another tool)?
            _stampAt = DateTime.UtcNow; if (Stamp() == ix.Stamp) return ix; _dirty = true;
        }
        if (ix == null || ix.Tracks <= SyncLimit)
        {
            lock (_lock) { if (_dirty || _ix == null) { _dirty = false; _stampAt = DateTime.UtcNow; Rebuild(); } }
            return _ix!;
        }
        if (Interlocked.CompareExchange(ref _building, 1, 0) == 0)
            _ = Task.Run(() => { try { lock (_lock) { _dirty = false; _stampAt = DateTime.UtcNow; Rebuild(); } } catch { _dirty = true; } finally { _building = 0; } });
        return ix;
    }
    /// <summary>Build now if needed (startup warm-up; tests).</summary>
    public void Warm() { try { Index(); } catch { } }

    // ---------------- query ----------------
    public sealed record Result(List<(Entry E, double S)> Tracks, List<(Entry E, double S)> Albums, List<(Entry E, double S)> Artists,
        List<(Entry E, double S)> Playlists, List<(Entry E, double S)> Radio, (Entry E, double S)? Top, long Ms, int Total);

    public Result Search(string? q, int perKind = 30)
    {
        var sw = Stopwatch.StartNew();
        var empty = new Result(new(), new(), new(), new(), new(), null, 0, 0);
        var qw = QueryWords(q); if (qw.Length == 0) return empty;
        var b = Index();
        // per query word: the matching index words and how well they match
        var scores = new Dictionary<int, double>[qw.Length];
        for (int i = 0; i < qw.Length; i++)
        {
            var d = scores[i] = new();
            var qi = qw[i];
            if (b.Vocab.TryGetValue(qi, out var exact)) d[exact] = 1.0;
            if (qi.Length == 1 && i < qw.Length - 1) continue;        // a lone letter in the middle only matches itself
            uint qm = Mask(qi); int k = Allowed(qi.Length);
            for (int w = 0; w < b.Words.Count; w++)
            {
                if (System.Numerics.BitOperations.PopCount(qm & ~b.Masks[w]) > k) continue;   // more missing letters than allowed typos
                if (w == exact && d.ContainsKey(w)) continue;
                var m = WordMatch(qi, b.Words[w]); if (m > 0) d[w] = m;
            }
        }
        // items where every query word matched something
        Dictionary<int, double>? acc = null;
        for (int i = 0; i < qw.Length; i++)
        {
            var cur = new Dictionary<int, double>();
            foreach (var (w, m) in scores[i])
                foreach (var (item, fw) in b.Post[w])
                {
                    if (acc != null && !acc.ContainsKey(item)) continue;
                    var v = m * fw; if (!cur.TryGetValue(item, out var o) || o < v) cur[item] = v;
                }
            if (acc != null) foreach (var k in cur.Keys.ToList()) cur[k] += acc[k];
            acc = cur; if (acc.Count == 0) break;
        }
        // all words typed together ("acdc", "pinkfloyd") as one more way to match
        if (qw.Length > 1)
        {
            var joined = string.Concat(qw); uint jm = Mask(joined); int jk = Allowed(joined.Length);
            for (int w = 0; w < b.Words.Count; w++)
            {
                if (System.Numerics.BitOperations.PopCount(jm & ~b.Masks[w]) > jk) continue;
                var m = WordMatch(joined, b.Words[w]); if (m < 0.7) continue;
                foreach (var (item, fw) in b.Post[w]) { var v = m * fw * qw.Length; acc ??= new(); if (!acc.TryGetValue(item, out var o) || o < v) acc[item] = v; }
            }
        }
        if (acc == null || acc.Count == 0) { LastQueryMs = sw.ElapsedMilliseconds; return empty with { Ms = LastQueryMs }; }
        var qn = string.Join(' ', qw);
        var ranked = new List<(Entry E, double S)>(acc.Count);
        foreach (var (item, raw) in acc)
        {
            var e = b.Items[item]; double s = raw / qw.Length;
            var name = string.Join(' ', b.Names[item]);
            if (name == qn) s += 0.45; else if (name.StartsWith(qn, StringComparison.Ordinal)) s += 0.2;
            s += e.Kind switch { Kind.Artist => 0.08, Kind.Album => 0.04, Kind.Playlist or Kind.Smart => 0.03, _ => 0 };
            ranked.Add((e, s + Math.Min(0.25, e.Pop * 0.12)));
        }
        List<(Entry E, double S)> Take(params Kind[] k) => ranked.Where(x => k.Contains(x.E.Kind)).OrderByDescending(x => x.S).ThenBy(x => x.E.Name.Length).ThenBy(x => x.E.Name, StringComparer.OrdinalIgnoreCase).Take(perKind).ToList();
        var res = new Result(Take(Kind.Track), Take(Kind.Album), Take(Kind.Artist), Take(Kind.Playlist, Kind.Smart), Take(Kind.Radio),
            ranked.OrderByDescending(x => x.S).ThenBy(x => x.E.Kind).Select(x => ((Entry E, double S)?)x).FirstOrDefault(), 0, ranked.Count);
        LastQueryMs = sw.ElapsedMilliseconds;
        return res with { Ms = LastQueryMs };
    }
}
