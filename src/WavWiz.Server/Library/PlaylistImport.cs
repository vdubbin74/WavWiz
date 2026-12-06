using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;
using System.Xml;
namespace WavWiz.Server.Library;

// 0.8.2 library batch, phase 1: playlist import (M3U / M3U8 / PLS / XSPF / CSV), a matcher against the local library, and M3U8 / CSV export.
// Everything in this file is pure (no database, no files) so the unit tests can pin each format and every matcher edge case.

/// <summary>One line of an imported playlist. Any field may be missing (a bare M3U has only a path, a CSV export has only tags).</summary>
public sealed record ImportEntry(string? Location, string? Title, string? Artist, string? Album, long? DurationMs, string? Isrc);

public static class PlaylistFormats
{
    public static readonly string[] Known = { "m3u", "m3u8", "pls", "xspf", "csv" };

    /// <summary>Bytes to text: UTF-8 (BOM or not); a file that is not valid UTF-8 (an old ANSI .m3u) falls back to Windows-1252-ish Latin-1. UTF-16 with a BOM is honored too.</summary>
    public static string Decode(byte[] data)
    {
        if (data.Length >= 3 && data[0] == 0xEF && data[1] == 0xBB && data[2] == 0xBF) return Encoding.UTF8.GetString(data, 3, data.Length - 3);
        if (data.Length >= 2 && data[0] == 0xFF && data[1] == 0xFE) return Encoding.Unicode.GetString(data, 2, data.Length - 2);
        if (data.Length >= 2 && data[0] == 0xFE && data[1] == 0xFF) return Encoding.BigEndianUnicode.GetString(data, 2, data.Length - 2);
        try { return new UTF8Encoding(false, true).GetString(data); }
        catch (DecoderFallbackException) { return Encoding.Latin1.GetString(data); }
    }

    /// <summary>Picks the format from the file name, else from the content.</summary>
    public static string Detect(string text, string? fileName)
    {
        var ext = Path.GetExtension(fileName ?? "").TrimStart('.').ToLowerInvariant();
        if (ext is "m3u" or "m3u8" or "pls" or "xspf" or "csv") return ext;
        if (ext is "tsv" or "txt" && LooksCsv(text)) return "csv";
        var t = text.TrimStart('\uFEFF', ' ', '\t', '\r', '\n');
        if (t.StartsWith("<?xml", StringComparison.OrdinalIgnoreCase) || t.StartsWith("<playlist", StringComparison.OrdinalIgnoreCase)) return "xspf";
        if (t.StartsWith("[playlist]", StringComparison.OrdinalIgnoreCase)) return "pls";
        if (t.StartsWith("#EXTM3U", StringComparison.OrdinalIgnoreCase)) return "m3u8";
        return LooksCsv(text) ? "csv" : "m3u8";
    }

    private static bool LooksCsv(string text)
    {
        var first = text.TrimStart('\uFEFF').Split('\n').FirstOrDefault()?.Trim() ?? "";
        if (first.Length == 0 || first.StartsWith('#')) return false;
        var cells = SplitCsvLine(first, Delim(first)).Select(h => h.Trim().ToLowerInvariant()).ToList();
        return cells.Count >= 2 && cells.Any(c => TitleH.Contains(c) || ArtistH.Contains(c));
    }

    public static List<ImportEntry> Parse(string text, string format) => format switch
    {
        "pls" => ParsePls(text),
        "xspf" => ParseXspf(text),
        "csv" => ParseCsv(text),
        _ => ParseM3u(text),
    };

    // ---------- M3U / M3U8 ----------
    /// <summary>Extended M3U: #EXTINF:secs,Artist - Title (secs -1 = unknown), #EXTART / #EXTALB, plain paths, file:// URIs and stream URLs. Blank lines and other # lines are skipped.</summary>
    public static List<ImportEntry> ParseM3u(string text)
    {
        var res = new List<ImportEntry>(); string? title = null, artist = null, album = null, extArt = null; long? dur = null;
        foreach (var raw in text.Split('\n'))
        {
            var line = raw.Trim().TrimStart('\uFEFF'); if (line.Length == 0) continue;
            if (line.StartsWith("#EXTINF:", StringComparison.OrdinalIgnoreCase))
            {
                var body = line[8..]; var c = CommaOutsideQuotes(body);
                var head = c >= 0 ? body[..c] : body; var name = c >= 0 ? body[(c + 1)..].Trim() : "";
                var secTok = head.Trim().Split(' ', 2)[0];      // "#EXTINF:215 tvg-id=..." attributes after the length
                dur = double.TryParse(secTok, NumberStyles.Float, CultureInfo.InvariantCulture, out var s) && s > 0 ? (long)(s * 1000) : null;
                (artist, title) = SplitArtistTitle(name);
                continue;
            }
            if (line.StartsWith("#EXTART:", StringComparison.OrdinalIgnoreCase)) { extArt = NullIfEmpty(line[8..]); continue; }
            if (line.StartsWith("#EXTALB:", StringComparison.OrdinalIgnoreCase)) { album = NullIfEmpty(line[8..]); continue; }
            if (line.StartsWith('#')) continue;
            res.Add(new ImportEntry(line, title, artist ?? extArt, album, dur, null));
            title = artist = extArt = null; dur = null;     // #EXTALB is per playlist in some writers, per track in others: keep it until replaced
        }
        return res;
    }

    private static int CommaOutsideQuotes(string s) { bool q = false; for (int i = 0; i < s.Length; i++) { if (s[i] == '"') q = !q; else if (s[i] == ',' && !q) return i; } return -1; }

    /// <summary>"Artist - Title" (the #EXTINF convention). No " - " means the whole text is the title.</summary>
    public static (string? Artist, string? Title) SplitArtistTitle(string s)
    {
        s = (s ?? "").Trim(); if (s.Length == 0) return (null, null);
        var i = s.IndexOf(" - ", StringComparison.Ordinal);
        return i > 0 ? (s[..i].Trim(), NullIfEmpty(s[(i + 3)..])) : (null, s);
    }

    // ---------- PLS ----------
    public static List<ImportEntry> ParsePls(string text)
    {
        var map = new SortedDictionary<int, (string? File, string? Title, long? Len)>();
        foreach (var raw in text.Split('\n'))
        {
            var line = raw.Trim().TrimStart('\uFEFF'); var eq = line.IndexOf('='); if (eq <= 0) continue;
            var m = Regex.Match(line[..eq].Trim(), @"^(File|Title|Length)(\d+)$", RegexOptions.IgnoreCase); if (!m.Success) continue;
            int n = int.Parse(m.Groups[2].Value, CultureInfo.InvariantCulture); var v = line[(eq + 1)..].Trim();
            map.TryGetValue(n, out var cur);
            switch (m.Groups[1].Value.ToLowerInvariant())
            {
                case "file": cur.File = v; break;
                case "title": cur.Title = v; break;
                default: cur.Len = long.TryParse(v, NumberStyles.Integer, CultureInfo.InvariantCulture, out var l) && l > 0 ? l * 1000 : null; break;
            }
            map[n] = cur;
        }
        var res = new List<ImportEntry>();
        foreach (var e in map.Values)
        {
            if (string.IsNullOrWhiteSpace(e.File)) continue;
            var (a, t) = SplitArtistTitle(e.Title ?? "");
            res.Add(new ImportEntry(e.File, t, a, null, e.Len, null));
        }
        return res;
    }

    // ---------- XSPF ----------
    /// <summary>XSPF 1.0 (http://xspf.org/ns/0/): location, title, creator, album, duration (ms), identifier (an "isrc:" URN or a bare ISRC). DTDs are refused.</summary>
    public static List<ImportEntry> ParseXspf(string text)
    {
        var res = new List<ImportEntry>();
        var settings = new XmlReaderSettings { DtdProcessing = DtdProcessing.Prohibit, XmlResolver = null, IgnoreComments = true };
        var doc = new XmlDocument { XmlResolver = null };
        using (var r = XmlReader.Create(new StringReader(text.TrimStart('\uFEFF')), settings)) doc.Load(r);
        foreach (XmlNode track in doc.GetElementsByTagName("*").Cast<XmlNode>().Where(n => n.LocalName == "track"))
        {
            string? Child(string name) => track.ChildNodes.Cast<XmlNode>().Where(n => n.LocalName == name).Select(n => NullIfEmpty(n.InnerText)).FirstOrDefault(v => v != null);
            long? dur = long.TryParse(Child("duration"), NumberStyles.Integer, CultureInfo.InvariantCulture, out var d) && d > 0 ? d : null;
            string? isrc = track.ChildNodes.Cast<XmlNode>().Where(n => n.LocalName == "identifier").Select(n => CleanIsrc(Regex.Replace(n.InnerText.Trim(), "^(urn:)?isrc:", "", RegexOptions.IgnoreCase))).FirstOrDefault(v => v != null);
            res.Add(new ImportEntry(Child("location"), Child("title"), Child("creator"), Child("album"), dur, isrc));
        }
        return res;
    }

    // ---------- CSV ----------
    private static readonly HashSet<string> TitleH = new() { "title", "track name", "track", "song", "song name", "name", "track title", "song title" };
    private static readonly HashSet<string> ArtistH = new() { "artist", "artist name", "artist name(s)", "artists", "artist(s)", "creator", "performer", "track artist" };
    private static readonly HashSet<string> AlbumH = new() { "album", "album name", "album title", "release" };
    private static readonly HashSet<string> DurH = new() { "duration", "duration (ms)", "duration_ms", "length", "time", "track duration (ms)", "duration ms" };
    private static readonly HashSet<string> IsrcH = new() { "isrc", "isrc code" };
    private static readonly HashSet<string> PathH = new() { "path", "location", "file", "filename", "file path", "uri", "track uri", "spotify uri", "url", "link" };

    /// <summary>CSV / TSV with flexible headers (TuneMyMusic: "Track name, Artist name, Album, Playlist name, Type, ISRC"; Soundiiz: "title, artist, album, isrc";
    /// Exportify-style: "Track Name, Artist Name(s), Album Name, Duration (ms), ISRC"). Delimiter , ; or tab, quoted fields with "" escapes and line breaks.
    /// No recognized header row: the columns are read as Title, Artist, Album, Duration.</summary>
    public static List<ImportEntry> ParseCsv(string text)
    {
        text = text.TrimStart('\uFEFF');
        var firstLine = text.Split('\n')[0]; var delim = Delim(firstLine);
        var rows = ReadCsv(text, delim).Where(r => r.Any(c => c.Trim().Length > 0)).ToList();
        if (rows.Count == 0) return new();
        var head = rows[0].Select(h => h.Trim().ToLowerInvariant()).ToList();
        int Col(HashSet<string> names) => head.FindIndex(names.Contains);
        int ti = Col(TitleH), ar = Col(ArtistH), al = Col(AlbumH), du = Col(DurH), isr = Col(IsrcH), pa = Col(PathH);
        bool hasHeader = ti >= 0 || ar >= 0 || pa >= 0;
        // "name" is the title only when no better title column exists (TuneMyMusic has "Playlist name" too, which is not in the set)
        if (!hasHeader) { ti = 0; ar = 1; al = 2; du = 3; }
        bool durMs = du >= 0 && hasHeader && head[du].Contains("ms");
        var res = new List<ImportEntry>();
        foreach (var r in rows.Skip(hasHeader ? 1 : 0))
        {
            string? Cell(int i) => i >= 0 && i < r.Count ? NullIfEmpty(r[i]) : null;
            var artist = Cell(ar);
            if (artist != null && ar >= 0 && hasHeader && head[ar].Contains("(s)")) artist = artist.Split(',')[0].Trim();   // "Artist Name(s)": the first one is the main artist
            res.Add(new ImportEntry(Cell(pa), Cell(ti), artist, Cell(al), ParseDuration(Cell(du), durMs), CleanIsrc(Cell(isr))));
        }
        return res.Where(e => e.Title != null || e.Location != null).ToList();
    }

    private static char Delim(string line)
    {
        int c = line.Count(ch => ch == ','), s = line.Count(ch => ch == ';'), t = line.Count(ch => ch == '\t');
        return t > c && t >= s ? '\t' : s > c ? ';' : ',';
    }

    private static List<string> SplitCsvLine(string line, char d) => ReadCsv(line, d).FirstOrDefault() ?? new();

    private static IEnumerable<List<string>> ReadCsv(string text, char d)
    {
        var row = new List<string>(); var cell = new StringBuilder(); bool q = false;
        for (int i = 0; i < text.Length; i++)
        {
            char ch = text[i];
            if (q)
            {
                if (ch == '"') { if (i + 1 < text.Length && text[i + 1] == '"') { cell.Append('"'); i++; } else q = false; }
                else cell.Append(ch);
            }
            else if (ch == '"' && cell.ToString().Trim().Length == 0) { cell.Clear(); q = true; }
            else if (ch == d) { row.Add(cell.ToString()); cell.Clear(); }
            else if (ch == '\n') { row.Add(cell.ToString().TrimEnd('\r')); cell.Clear(); yield return row; row = new(); }
            else cell.Append(ch);
        }
        if (cell.Length > 0 || row.Count > 0) { row.Add(cell.ToString().TrimEnd('\r')); yield return row; }
    }

    /// <summary>"3:35", "1:02:03", "215" (seconds), "215000" (ms when the header says ms, or when the number is too big to be seconds).</summary>
    public static long? ParseDuration(string? s, bool ms = false)
    {
        if (string.IsNullOrWhiteSpace(s)) return null; s = s.Trim();
        if (s.Contains(':'))
        {
            var parts = s.Split(':'); double total = 0;
            foreach (var p in parts) { if (!double.TryParse(p, NumberStyles.Float, CultureInfo.InvariantCulture, out var v) || v < 0) return null; total = total * 60 + v; }
            return total > 0 ? (long)(total * 1000) : null;
        }
        if (!double.TryParse(s, NumberStyles.Float, CultureInfo.InvariantCulture, out var n) || n <= 0) return null;
        return ms || n >= 36000 ? (long)n : (long)(n * 1000);
    }

    public static string? CleanIsrc(string? s)
    {
        if (string.IsNullOrWhiteSpace(s)) return null;
        var t = new string(s.Where(char.IsLetterOrDigit).ToArray()).ToUpperInvariant();
        return Regex.IsMatch(t, "^[A-Z]{2}[A-Z0-9]{3}[0-9]{7}$") ? t : null;
    }

    private static string? NullIfEmpty(string? s) { s = s?.Trim(); return string.IsNullOrEmpty(s) ? null : s; }
}

/// <summary>Text normalizing for matching: case, accents, a leading "the", feat./ft., (Remastered 2011) / (Live) / - Radio Edit style suffixes, &amp;/and, punctuation.</summary>
public static class MatchText
{
    private static readonly Regex Bracket = new(@"[\(\[\{]([^\)\]\}]*)[\)\]\}]", RegexOptions.Compiled);
    private static readonly Regex SuffixWords = new(@"\b(remaster(ed)?|re-?master(ed)?|live|radio\s*edit|single\s*(version|edit)|album\s*version|edit|mono|stereo|version|mix|deluxe|bonus|explicit|clean|demo|acoustic|remix|instrumental|extended|original|feat\.?|ft\.?|featuring|with|from|anniversary|edition|\d{4})\b", RegexOptions.Compiled | RegexOptions.IgnoreCase);
    private static readonly Regex DashSuffix = new(@"\s+[-–—]\s+(.*)$", RegexOptions.Compiled);
    private static readonly Regex Feat = new(@"\s*\b(feat\.?|ft\.?|featuring)\s+.*$", RegexOptions.Compiled | RegexOptions.IgnoreCase);

    /// <summary>Lowercase, no accents, &amp; = and, punctuation to spaces, single spaces.</summary>
    public static string Basic(string? s)
    {
        if (string.IsNullOrWhiteSpace(s)) return "";
        var d = s.Normalize(NormalizationForm.FormD); var sb = new StringBuilder(d.Length);
        foreach (var ch in d)
        {
            var cat = CharUnicodeInfo.GetUnicodeCategory(ch);
            if (cat == UnicodeCategory.NonSpacingMark) continue;
            if (ch == '&' || ch == '+') { sb.Append(" and "); continue; }
            if (ch is '\'' or '’' or '`' or '´') continue;            // don't -> dont
            sb.Append(char.IsLetterOrDigit(ch) ? char.ToLowerInvariant(ch) : ' ');
        }
        var r = Regex.Replace(sb.ToString(), @"\s+", " ").Trim();
        r = r.Replace("ß", "ss").Replace("ø", "o").Replace("æ", "ae").Replace("œ", "oe").Replace("đ", "d").Replace("ł", "l");
        return r;
    }

    /// <summary>A title for matching: version suffixes in brackets or after " - " are dropped when they are only version words (so "Song (Remastered 2011)" = "Song",
    /// but "Song (Part 2)" keeps its brackets' words); "feat. X" is dropped.</summary>
    public static string Title(string? s)
    {
        if (string.IsNullOrWhiteSpace(s)) return "";
        var t = Bracket.Replace(s, m => IsVersionOnly(m.Groups[1].Value) ? " " : " " + m.Groups[1].Value + " ");
        var dm = DashSuffix.Match(t); if (dm.Success && IsVersionOnly(dm.Groups[1].Value)) t = t[..dm.Index];
        t = Feat.Replace(t, "");
        var b = Basic(t);
        return b.StartsWith("the ") ? b[4..] : b;
    }

    private static bool IsVersionOnly(string inner)
    {
        if (Regex.IsMatch(inner, @"^\s*(feat\.?|ft\.?|featuring|with)\s", RegexOptions.IgnoreCase)) return true;
        var rest = SuffixWords.Replace(inner, " ");
        return SuffixWords.IsMatch(inner) && Basic(rest).Replace("and", "").Trim().Length == 0;
    }

    /// <summary>An artist for matching: no "feat. X", no leading "the".</summary>
    public static string Artist(string? s)
    {
        if (string.IsNullOrWhiteSpace(s)) return "";
        var b = Basic(Feat.Replace(Bracket.Replace(s, m => Regex.IsMatch(m.Groups[1].Value, @"^\s*(feat\.?|ft\.?|featuring)\s", RegexOptions.IgnoreCase) ? " " : m.Value), ""));
        return b.StartsWith("the ") ? b[4..] : b;
    }

    /// <summary>The main artist of "A, B", "A & B", "A x B", "A; B", "A / B", "A feat. B" (normalized). Equal to <see cref="Artist"/> when there is only one.</summary>
    public static string MainArtist(string? s)
    {
        if (string.IsNullOrWhiteSpace(s)) return "";
        var first = Regex.Split(Feat.Replace(s, ""), @"\s*(?:,|;|/|\s&\s|\sx\s|\svs\.?\s|\sand\s)\s*", RegexOptions.IgnoreCase)[0];
        return Artist(first);
    }

    /// <summary>0..1 similarity: Levenshtein ratio blended with word overlap (so a reordered or one-word-off title still scores).</summary>
    public static double Similar(string a, string b)
    {
        if (a.Length == 0 || b.Length == 0) return 0; if (a == b) return 1;
        var ta = a.Split(' ').ToHashSet(); var tb = b.Split(' ').ToHashSet();
        double jac = (double)ta.Intersect(tb).Count() / ta.Union(tb).Count();
        double lev = 1 - (double)Levenshtein(a, b) / Math.Max(a.Length, b.Length);
        return Math.Max(lev, (lev + jac) / 2);
    }

    public static int Levenshtein(string a, string b)
    {
        if (a.Length > 200) a = a[..200]; if (b.Length > 200) b = b[..200];
        var prev = new int[b.Length + 1]; var cur = new int[b.Length + 1];
        for (int j = 0; j <= b.Length; j++) prev[j] = j;
        for (int i = 1; i <= a.Length; i++)
        {
            cur[0] = i;
            for (int j = 1; j <= b.Length; j++) cur[j] = Math.Min(Math.Min(cur[j - 1] + 1, prev[j] + 1), prev[j - 1] + (a[i - 1] == b[j - 1] ? 0 : 1));
            (prev, cur) = (cur, prev);
        }
        return prev[b.Length];
    }
}

/// <summary>A library track as the matcher sees it.</summary>
public sealed record LibTrack(long Id, string Path, long RootId, string Title, string Artist, string AlbumArtist, string Album, long DurationMs, string? Isrc);

/// <summary>Result of matching one entry. Status: matched (sure), loose (a suggestion to confirm), missing, radio (a stream URL kept as a station).</summary>
public sealed record MatchResult(string Status, string? How, long? TrackId, double Score);

/// <summary>Matches imported entries to the library, in this order: exact path; relative path re-rooted against the library roots (Windows / UNC / Linux slashes,
/// drive letters, file:// URIs); ISRC; normalized artist + title with the length within ±3 s; fuzzy artist + title (a loose match, never sure).</summary>
public sealed class PlaylistMatcher
{
    public const long LengthToleranceMs = 3000;
    public const double FuzzyMin = 0.72;
    private readonly List<LibTrack> _all;
    private readonly Dictionary<string, LibTrack> _exact = new(StringComparer.Ordinal);
    private readonly Dictionary<string, List<LibTrack>> _byPath = new(StringComparer.Ordinal);      // normalized full path (lowercase, '/')
    private readonly Dictionary<string, List<LibTrack>> _byRel = new(StringComparer.Ordinal);       // every path tail: "album/01.flac", "artist/album/01.flac", ...
    private readonly Dictionary<string, List<LibTrack>> _byIsrc = new(StringComparer.Ordinal);
    private readonly Dictionary<string, List<LibTrack>> _byKey = new(StringComparer.Ordinal);       // artist|title (artist, album artist and main artist all indexed)
    private readonly Dictionary<string, List<LibTrack>> _byWord = new(StringComparer.Ordinal);      // title word -> tracks (fuzzy candidates)
    private readonly Dictionary<long, (string Title, string Artist, string Main, string AlbumArtist)> _norm = new();

    public PlaylistMatcher(IEnumerable<LibTrack> library)
    {
        _all = library.ToList();
        foreach (var t in _all)
        {
            _exact.TryAdd(t.Path, t);
            var np = NormPath(t.Path); Add(_byPath, np, t);
            var segs = np.Split('/', StringSplitOptions.RemoveEmptyEntries);
            for (int i = Math.Max(0, segs.Length - 8); i < segs.Length; i++) Add(_byRel, string.Join('/', segs[i..]), t);
            if (PlaylistFormats.CleanIsrc(t.Isrc) is { } isrc) Add(_byIsrc, isrc, t);
            var title = MatchText.Title(t.Title); var ar = MatchText.Artist(t.Artist); var main = MatchText.MainArtist(t.Artist); var aa = MatchText.Artist(t.AlbumArtist);
            _norm[t.Id] = (title, ar, main, aa);
            foreach (var a in new[] { ar, main, aa }.Where(x => x.Length > 0).Distinct()) Add(_byKey, a + "|" + title, t);
            foreach (var w in title.Split(' ').Where(w => w.Length >= 2).Distinct()) Add(_byWord, w, t);
        }
    }

    private static void Add(Dictionary<string, List<LibTrack>> d, string k, LibTrack t) { if (k.Length == 0) return; if (!d.TryGetValue(k, out var l)) d[k] = l = new(); if (!l.Contains(t)) l.Add(t); }

    /// <summary>A path in one comparable form: file:// decoded, '\' to '/', lowercase (Windows paths and shares are case-insensitive; a Linux library with two files that differ
    /// only by case falls back to the exact-path check first).</summary>
    public static string NormPath(string? p)
    {
        if (string.IsNullOrWhiteSpace(p)) return "";
        p = p.Trim().Trim('"');
        if (p.StartsWith("file:", StringComparison.OrdinalIgnoreCase))
        {
            p = p[5..]; if (p.StartsWith("///")) p = p[3..]; else if (p.StartsWith("//localhost/", StringComparison.OrdinalIgnoreCase)) p = p[12..]; else if (p.StartsWith("//")) p = "//" + p[2..];
            try { p = Uri.UnescapeDataString(p); } catch { }
            if (!Regex.IsMatch(p, "^[A-Za-z]:") && !p.StartsWith("//")) p = "/" + p.TrimStart('/');
        }
        p = p.Replace('\\', '/');
        var unc = p.StartsWith("//"); p = Regex.Replace(p, "/{2,}", "/"); if (unc) p = "/" + p;
        return p.ToLowerInvariant();
    }

    /// <summary>The tails used for re-rooting, longest first: drive letter / UNC host+share / leading "/" and "./" "../" segments are dropped.</summary>
    public static List<string> Tails(string? location)
    {
        var np = NormPath(location); if (np.Length == 0) return new();
        var segs = np.Split('/', StringSplitOptions.RemoveEmptyEntries).ToList();
        if (np.StartsWith("//") && segs.Count > 2) segs.RemoveRange(0, 2);                       // //host/share/...
        else if (segs.Count > 0 && Regex.IsMatch(segs[0], "^[a-z]:$")) segs.RemoveAt(0);          // c:/...
        segs = segs.Where(s => s != "." && s != "..").ToList();
        var res = new List<string>();
        for (int i = 0; i < segs.Count; i++) res.Add(string.Join('/', segs.Skip(i)));
        return res;
    }

    public MatchResult Match(ImportEntry e)
    {
        var loc = e.Location?.Trim();
        if (IsStream(loc)) return new("radio", "url", null, 1);       // an internet stream stays a station (the old importer did the same)
        // 1. exact path (as written, then slash/case-normalized)
        if (!string.IsNullOrEmpty(loc))
        {
            if (_exact.TryGetValue(loc, out var ex)) return new("matched", "path", ex.Id, 1);
            if (_byPath.TryGetValue(NormPath(loc), out var np) && np.Count == 1) return new("matched", "path", np[0].Id, 1);
            // 2. relative path re-rooted: the longest tail that names exactly one library file. The file name alone counts only when the tags (if any) agree.
            var tails = Tails(loc);
            for (int i = 0; i < tails.Count; i++)
            {
                if (!_byRel.TryGetValue(tails[i], out var hits)) continue;
                if (hits.Count > 1) break;                     // ambiguous here = ambiguous for every shorter tail: fall through to the tags
                bool fileOnly = !tails[i].Contains('/');
                if (!fileOnly || TagsAgree(e, hits[0])) return new("matched", "relpath", hits[0].Id, fileOnly ? 0.9 : 1);
                break;
            }
        }

        // tags: the entry's own, else "Artist - Title" from the file name
        var (artist, title) = (e.Artist, e.Title);
        if (string.IsNullOrWhiteSpace(title) && !string.IsNullOrEmpty(loc) && !loc.Contains("://") && !loc.StartsWith("spotify:", StringComparison.OrdinalIgnoreCase))
        {
            var stem = System.IO.Path.GetFileNameWithoutExtension(loc.Replace('\\', '/').Split('/').Last());
            var (fa, ft) = LibraryService.FromFileName(stem); title = ft ?? stem; artist ??= fa;
        }
        // 3. ISRC
        if (PlaylistFormats.CleanIsrc(e.Isrc) is { } isrc && _byIsrc.TryGetValue(isrc, out var byIsrc))
        {
            var best = byIsrc.OrderBy(t => e.DurationMs is long d ? Math.Abs(t.DurationMs - d) : 0).First();
            return new("matched", "isrc", best.Id, 1);
        }
        var nt = MatchText.Title(title); if (nt.Length == 0) return new("missing", null, null, 0);
        // 4. normalized artist + title, length within ±3 s (no length in the entry: one candidate, or the first that also matches the album)
        var keys = new[] { MatchText.Artist(artist), MatchText.MainArtist(artist) }.Where(a => a.Length > 0).Distinct().Select(a => a + "|" + nt).ToList();
        var cands = keys.SelectMany(k => _byKey.TryGetValue(k, out var l) ? l : new()).Distinct().ToList();
        if (cands.Count > 0)
        {
            if (e.DurationMs is long d && d > 0)
            {
                var near = cands.Where(t => t.DurationMs <= 0 || Math.Abs(t.DurationMs - d) <= LengthToleranceMs).OrderBy(t => AlbumScore(e, t)).ThenBy(t => Math.Abs(t.DurationMs - d)).ToList();
                if (near.Count > 0) return new("matched", "tags", near[0].Id, 1);
                var closest = cands.OrderBy(t => Math.Abs(t.DurationMs - d)).First();
                return new("loose", "length", closest.Id, 0.8);    // right song, other length (a live / extended cut?)
            }
            var pick = cands.OrderBy(t => AlbumScore(e, t)).ThenBy(t => t.Id).First();
            return new("matched", "tags", pick.Id, cands.Count == 1 ? 1 : 0.95);
        }
        // 5. fuzzy artist + title: candidates share a title word; never "matched"
        var top = Fuzzy(artist, nt, e.DurationMs, 1, 0.6).FirstOrDefault();
        if (top.Track != null && top.Score >= FuzzyMin) return new("loose", "fuzzy", top.Track.Id, Math.Round(top.Score, 3));
        return new("missing", null, null, 0);
    }

    /// <summary>The best <paramref name="n"/> library tracks for an entry by fuzzy score (for "Pick another"), best first.</summary>
    public List<(LibTrack Track, double Score)> Candidates(ImportEntry e, int n = 10)
    {
        var (artist, title) = (e.Artist, e.Title);
        if (string.IsNullOrWhiteSpace(title) && !string.IsNullOrEmpty(e.Location)) { var (fa, ft) = LibraryService.FromFileName(System.IO.Path.GetFileNameWithoutExtension(e.Location.Replace('\\', '/').Split('/').Last())); title = ft ?? title; artist ??= fa; }
        return Fuzzy(artist, MatchText.Title(title), e.DurationMs, Math.Clamp(n, 1, 50), 0.35);
    }

    private List<(LibTrack Track, double Score)> Fuzzy(string? artist, string nt, long? durMs, int n, double minTitle)
    {
        if (nt.Length == 0) return new();
        var na = MatchText.Artist(artist); var nm = MatchText.MainArtist(artist);
        var pool = nt.Split(' ').Where(w => w.Length >= 2).SelectMany(w => _byWord.TryGetValue(w, out var l) ? l : new()).Distinct().Take(5000).ToList();
        if (pool.Count == 0) pool = _all.Count <= 20000 ? _all : new();
        var scored = new List<(LibTrack, double)>();
        foreach (var t in pool)
        {
            var nn = _norm[t.Id];
            double ts = MatchText.Similar(nt, nn.Title);
            if (ts < minTitle) continue;
            double asim = na.Length == 0 ? 0.5 : new[] { MatchText.Similar(na, nn.Artist), MatchText.Similar(nm, nn.Main), MatchText.Similar(na, nn.AlbumArtist) }.Max();
            double s = 0.6 * ts + 0.4 * asim;
            if (durMs is long d2 && d2 > 0 && t.DurationMs > 0) s -= Math.Min(0.15, Math.Max(0, Math.Abs(t.DurationMs - d2) - LengthToleranceMs) / 60000.0);
            scored.Add((t, s));
        }
        return scored.OrderByDescending(x => x.Item2).ThenBy(x => x.Item1.Id).Take(n).ToList();
    }

    private static int AlbumScore(ImportEntry e, LibTrack t) => string.IsNullOrWhiteSpace(e.Album) ? 0 : MatchText.Title(e.Album) == MatchText.Title(t.Album) ? 0 : 1;

    private bool TagsAgree(ImportEntry e, LibTrack t)
    {
        if (string.IsNullOrWhiteSpace(e.Title)) return true;
        return MatchText.Similar(MatchText.Title(e.Title), _norm[t.Id].Title) >= 0.8;
    }

    private static readonly string[] ServicePages = { "spotify.com", "apple.com", "youtube.com", "youtu.be", "deezer.com", "tidal.com", "soundcloud.com", "amazon.com", "music.amazon", "pandora.com", "qobuz.com" };
    /// <summary>An http(s) stream URL (a radio station). Links to a streaming service's song page (a CSV "URL" column) are not streams: they are matched by their tags.</summary>
    public static bool IsStream(string? loc)
    {
        if (loc == null || !(loc.StartsWith("http://", StringComparison.OrdinalIgnoreCase) || loc.StartsWith("https://", StringComparison.OrdinalIgnoreCase))) return false;
        if (!Uri.TryCreate(loc, UriKind.Absolute, out var u)) return false;
        var host = u.Host.ToLowerInvariant();
        return !ServicePages.Any(sp => host == sp || host.EndsWith("." + sp) || host.StartsWith(sp));
    }
}

/// <summary>M3U8 and CSV writers.</summary>
public static class PlaylistExport
{
    public sealed record Row(string Kind, string Title, string Artist, string Album, long DurationMs, string? Path, long? RootId);

    /// <summary>Extended M3U, UTF-8. Paths are written relative to the library root that holds most of the songs (save the file in that folder and any player finds them);
    /// songs in other roots keep their full path. Radio entries are their stream URL.</summary>
    public static string M3u8(string name, IReadOnlyList<Row> rows, IReadOnlyDictionary<long, string> roots, bool relative = true)
    {
        var sb = new StringBuilder("#EXTM3U\n");
        sb.Append("#PLAYLIST:").Append(OneLine(name)).Append('\n');
        long? main = relative ? rows.Where(r => r.RootId != null).GroupBy(r => r.RootId!.Value).OrderByDescending(g => g.Count()).Select(g => (long?)g.Key).FirstOrDefault() : null;
        foreach (var r in rows)
        {
            if (string.IsNullOrEmpty(r.Path)) continue;
            var secs = r.DurationMs > 0 ? (long)Math.Round(r.DurationMs / 1000.0) : -1;
            var label = string.IsNullOrWhiteSpace(r.Artist) ? r.Title : r.Artist + " - " + r.Title;
            sb.Append("#EXTINF:").Append(secs.ToString(CultureInfo.InvariantCulture)).Append(',').Append(OneLine(label)).Append('\n');
            sb.Append(main != null && r.RootId == main && roots.TryGetValue(main.Value, out var root) ? Relative(root, r.Path) : r.Path).Append('\n');
        }
        return sb.ToString();
    }

    /// <summary>The path below <paramref name="root"/>, in the root's own slash style; the full path when it is not below it.</summary>
    public static string Relative(string root, string path)
    {
        var r = root.Replace('\\', '/').TrimEnd('/') + "/"; var p = path.Replace('\\', '/');
        if (!p.StartsWith(r, StringComparison.OrdinalIgnoreCase)) return path;
        var rel = p[r.Length..];
        return root.Contains('\\') ? rel.Replace('/', '\\') : rel;
    }

    public static string Csv(IReadOnlyList<Row> rows)
    {
        var sb = new StringBuilder("Title,Artist,Album,Duration,Path\r\n");
        foreach (var r in rows) sb.Append(Cell(r.Title)).Append(',').Append(Cell(r.Artist)).Append(',').Append(Cell(r.Album)).Append(',').Append(Clock(r.DurationMs)).Append(',').Append(Cell(r.Path)).Append("\r\n");
        return sb.ToString();
    }

    public static string Clock(long ms) { if (ms <= 0) return ""; var t = TimeSpan.FromMilliseconds(ms); return t.TotalHours >= 1 ? $"{(int)t.TotalHours}:{t.Minutes:00}:{t.Seconds:00}" : $"{t.Minutes}:{t.Seconds:00}"; }

    /// <summary>RFC 4180 cell; a leading = + - @ is prefixed with ' so a spreadsheet never runs it as a formula.</summary>
    public static string Cell(string? s)
    {
        s ??= ""; if (s.Length > 0 && "=+-@".Contains(s[0]) && !Regex.IsMatch(s, @"^-?\d")) s = "'" + s;
        return s.IndexOfAny(new[] { ',', '"', '\n', '\r' }) >= 0 ? "\"" + s.Replace("\"", "\"\"") + "\"" : s;
    }

    private static string OneLine(string s) => Regex.Replace(s ?? "", @"[\r\n]+", " ");
}
