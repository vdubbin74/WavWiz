using System.Globalization;
using System.Text;
namespace WavWiz.Server.Library;

/// <summary>
/// 0.8.2 Library health: the same song in more than one file, songs missing artist / title / album, albums with no cover, files the scan
/// could not read, and songs hidden from the library. WavWiz NEVER deletes or moves a file: the only actions are Hide (a database list,
/// by path, so a rescan keeps it hidden; Show again undoes it), Fix tags (the tag editor) and a CSV list.
/// </summary>
public sealed class LibraryHealth
{
    private readonly Db _db; private readonly LibraryService _lib; private readonly ArtService _art;
    public LibraryHealth(Db db, LibraryService lib, ArtService art) { _db = db; _lib = lib; _art = art; }
    public const int MaxRows = 500;

    public sealed record DupFile(long Id, string Path, string Folder, string? Fmt, int? Kbps, int? Bits, int? Rate, long Size, string Album, bool HasArt, long DurationMs, bool Keeper, string Quality);
    public sealed record DupGroup(string Key, string Title, string Artist, long DurationMs, List<DupFile> Files);

    private sealed record T(long Id, string Path, string Folder, string Title, string Artist, string Aa, string Album, long Dur, string? Codec, int? Kbps, int? Bits, int? Rate, long Size, bool Art, int Flags);

    private List<T> Tracks() => _db.Query("SELECT id,path,folder,title,artist,album,duration_ms,codec,bitrate,bits,sample_rate,size,has_art,tag_flags,album_artist FROM track WHERE missing=0",
        r => new T(r.GetInt64(0), r.GetString(1), r.GetString(2), r.GetString(3), r.GetString(4), r.GetString(14), r.GetString(5), r.GetInt64(6), r.IsDBNull(7) ? null : r.GetString(7),
            r.IsDBNull(8) ? null : r.GetInt32(8), r.IsDBNull(9) ? null : r.GetInt32(9), r.IsDBNull(10) ? null : r.GetInt32(10), r.GetInt64(11), r.GetInt32(12) != 0, r.GetInt32(13)));

    /// <summary>Format family from the codec text or the extension (FLAC, MP3, AAC ...).</summary>
    public static string? Fmt(string? codec, string path)
    {
        var c = (codec ?? "").ToLowerInvariant(); var e = System.IO.Path.GetExtension(path).ToLowerInvariant();
        if (c.Contains("flac") || e == ".flac") return "FLAC"; if (c.Contains("alac")) return "ALAC";
        if (c.Contains("layer 3") || e == ".mp3") return "MP3"; if (c.Contains("opus") || e == ".opus") return "OPUS";
        if (c.Contains("vorbis") || e is ".ogg" or ".oga") return "OGG"; if (c.Contains("aac") || c.Contains("mp4a") || e is ".m4a" or ".aac") return "AAC";
        if (c.Contains("aiff") || e is ".aif" or ".aiff") return "AIFF"; if (c.Contains("pcm") || e == ".wav") return "WAV";
        if (c.Contains("wavpack") || e == ".wv") return "WV"; if (c.Contains("monkey") || e == ".ape") return "APE"; if (c.Contains("windows media") || e == ".wma") return "WMA";
        return e.Length > 1 ? e[1..].ToUpperInvariant() : null;
    }
    public static bool Lossless(string? fmt) => fmt is "FLAC" or "ALAC" or "WAV" or "AIFF" or "WV" or "APE";
    /// <summary>"FLAC 24-bit / 96 kHz", "MP3 320 kbps".</summary>
    public static string QualityText(string? fmt, int? kbps, int? bits, int? rate)
    {
        var parts = new List<string>(); if (fmt != null) parts.Add(fmt);
        if (Lossless(fmt)) { var d = new List<string>(); if (bits is > 0) d.Add(bits + "-bit"); if (rate is > 0) d.Add((rate.Value / 1000.0).ToString(rate.Value % 1000 == 0 ? "0" : "0.#", CultureInfo.InvariantCulture) + " kHz"); if (d.Count > 0) parts.Add(string.Join(" / ", d)); }
        else if (kbps is > 0) parts.Add(kbps + " kbps");
        return string.Join(' ', parts);
    }
    /// <summary>Higher = better copy to keep: lossless first, then bit depth / sample rate (or bitrate), then tags and cover.</summary>
    private static double Rank(T t)
    {
        var f = Fmt(t.Codec, t.Path); double s = Lossless(f) ? 10000 : 0;
        s += Lossless(f) ? (t.Bits ?? 16) * 100 + (t.Rate ?? 44100) / 1000.0 : (t.Kbps ?? 0) * 10 + (f is "OPUS" or "AAC" ? 300 : 0);
        if ((t.Flags & 7) == 0) s += 5; if (t.Art) s += 2;
        return s;
    }
    private static readonly System.Text.RegularExpressions.Regex Feat = new(@"[\s(\[]+(feat\.?|ft\.?|featuring)(\s.*|$)", System.Text.RegularExpressions.RegexOptions.IgnoreCase | System.Text.RegularExpressions.RegexOptions.Compiled);
    /// <summary>The duplicate key: artist (no "feat. ..."), title, both normalized like search (accents, case, punctuation, a leading "the").</summary>
    public static string DupKey(string artist, string title) => string.Join(' ', SearchIndex.Words(Feat.Replace(artist ?? "", ""))) + "|" + string.Join(' ', SearchIndex.Words(Version.Replace(title ?? "", "")));
    // "(Remastered 2009)", "[2011 Remaster]", " - Remastered", "(Album Version)", "(Explicit)": the same recording. "Live" / "Demo" / "Remix" stay apart.
    private static readonly System.Text.RegularExpressions.Regex Version = new(@"\s*(?:[\(\[][^\)\]]*\b(?:remaster(?:ed)?|album version|explicit|clean|mono|stereo|single version|lp version)\b[^\)\]]*[\)\]]|\s-\s(?:\d{4}\s)?(?:digital(?:ly)?\s)?remaster(?:ed)?(?:\s\d{4})?(?:\sversion)?\s*$)",
        System.Text.RegularExpressions.RegexOptions.IgnoreCase | System.Text.RegularExpressions.RegexOptions.CultureInvariant | System.Text.RegularExpressions.RegexOptions.Compiled);

    public List<DupGroup> Duplicates() => Duplicates(Tracks());
    private List<DupGroup> Duplicates(List<T> all)
    {
        var groups = new List<DupGroup>();
        foreach (var g in all.Where(t => !OnlineArt.IsUnknown(t.Artist) && t.Title.Trim().Length > 0 && t.Dur > 0).GroupBy(t => DupKey(t.Artist, t.Title)).Where(g => g.Count() > 1 && g.Key.Length > 2))
        {
            // the same length, give or take 3 seconds (a radio edit or a live take of the same title is a different song)
            var sorted = g.OrderBy(t => t.Dur).ToList(); var run = new List<T> { sorted[0] };
            void Flush()
            {
                if (run.Count > 1)
                {
                    var best = run.OrderByDescending(Rank).ThenBy(t => t.Id).First();
                    groups.Add(new DupGroup(g.Key + "|" + run[0].Dur / 1000, run[0].Title, run[0].Artist, (long)run.Average(t => t.Dur),
                        run.OrderByDescending(Rank).ThenBy(t => t.Id).Select(t => { var f = Fmt(t.Codec, t.Path); return new DupFile(t.Id, t.Path, t.Folder, f, t.Kbps, t.Bits, t.Rate, t.Size, t.Album, t.Art, t.Dur, t.Id == best.Id, QualityText(f, t.Kbps, t.Bits, t.Rate)); }).ToList()));
                }
                run = new List<T>();
            }
            for (int i = 1; i < sorted.Count; i++) { if (sorted[i].Dur - run[^1].Dur > 3000) Flush(); run.Add(sorted[i]); }
            Flush();
        }
        return groups.OrderBy(g => g.Artist, StringComparer.OrdinalIgnoreCase).ThenBy(g => g.Title, StringComparer.OrdinalIgnoreCase).ToList();
    }

    public object Report()
    {
        var all = Tracks();
        var dups = Duplicates(all);
        var missing = all.Where(t => (t.Flags & 7) != 0 || OnlineArt.IsUnknown(t.Artist) || OnlineArt.IsUnknown(t.Album))
            .Select(t => new { id = t.Id, path = t.Path, folder = t.Folder, title = t.Title, artist = t.Artist, album = t.Album,
                missing = Missing(t) }).Where(x => x.missing.Count > 0).OrderBy(x => x.path, StringComparer.OrdinalIgnoreCase).ToList();
        // albums with no cover: no embedded picture in any song, no folder picture, no cover set in WavWiz and none saved from online
        var noArt = new List<object>(); int noArtTotal = 0;
        foreach (var a in all.Where(t => !OnlineArt.IsUnknown(t.Album)).GroupBy(t => (Aa: AlbumArtistOf(t), t.Album)).Where(g => !g.Any(t => t.Art)).OrderBy(g => g.Key.Aa, StringComparer.OrdinalIgnoreCase).ThenBy(g => g.Key.Album, StringComparer.OrdinalIgnoreCase))
        {
            if (noArtTotal >= 2000) { noArtTotal++; continue; }
            var first = _lib.Track(a.First().Id); if (first == null) continue;
            if (_art.Source(first) != null) continue;
            if (_art.Online?.CacheKey("album", a.Key.Aa, a.Key.Album) != null) continue;
            noArtTotal++;
            if (noArt.Count < MaxRows) noArt.Add(new { artist = a.Key.Aa, album = a.Key.Album, tracks = a.Count(), ids = a.Select(t => t.Id).ToList(), folder = a.First().Folder });
        }
        var hidden = HiddenPaths();
        var broken = _db.Query("SELECT path,error,seen_at FROM scan_error ORDER BY path", r => new { path = r.GetString(0), error = r.GetString(1), seenAt = r.GetString(2), noLength = false, id = (long?)null })
            .Where(x => !hidden.Contains(x.path)).ToList();
        broken.AddRange(all.Where(t => t.Dur <= 0).Select(t => new { path = t.Path, error = "WavWiz could not read how long this song is; it may not play.", seenAt = "", noLength = true, id = (long?)t.Id }));
        var hiddenRows = _db.Query("SELECT path,title,artist,reason,hidden_at FROM track_hidden ORDER BY hidden_at DESC", r => new { path = r.GetString(0), title = r.IsDBNull(1) ? "" : r.GetString(1), artist = r.IsDBNull(2) ? "" : r.GetString(2), reason = r.IsDBNull(3) ? "" : r.GetString(3), hiddenAt = r.GetString(4) });
        return new
        {
            tracks = all.Count,
            counts = new { duplicates = dups.Count, duplicateFiles = dups.Sum(g => g.Files.Count - 1), missingTags = missing.Count, missingArt = noArtTotal, broken = broken.Count, hidden = hiddenRows.Count },
            duplicates = dups.Take(MaxRows).Select(g => new { key = g.Key, title = g.Title, artist = g.Artist, durationMs = g.DurationMs,
                files = g.Files.Select(f => new { id = f.Id, path = f.Path, folder = f.Folder, fmt = f.Fmt, kbps = f.Kbps, bits = f.Bits, rate = f.Rate, size = f.Size, album = f.Album, hasArt = f.HasArt, durationMs = f.DurationMs, keeper = f.Keeper, quality = f.Quality }) }),
            missingTags = missing.Take(MaxRows), missingArt = noArt, broken = broken.Take(MaxRows), hidden = hiddenRows.Take(MaxRows),
            readOnlyNote = "WavWiz never deletes or moves your files. Hide only takes a song out of the WavWiz library (Show again puts it back).",
        };
    }
    private static string AlbumArtistOf(T t) => string.IsNullOrWhiteSpace(t.Aa) ? t.Artist : t.Aa;   // the album page's key (album artist + album)
    private static List<string> Missing(T t)
    {
        var l = new List<string>();
        if ((t.Flags & TagFlags.Artist) != 0 || OnlineArt.IsUnknown(t.Artist)) l.Add("artist");
        if ((t.Flags & TagFlags.Title) != 0) l.Add("title");
        if ((t.Flags & TagFlags.Album) != 0 || OnlineArt.IsUnknown(t.Album)) l.Add("album");
        return l;
    }

    public HashSet<string> HiddenPaths() => _db.Query("SELECT path FROM track_hidden", r => r.GetString(0)).ToHashSet(StringComparer.Ordinal);

    /// <summary>Hide songs (by id) and / or unreadable files (by path) from the library. Files are not touched. Returns how many were hidden.</summary>
    public int Hide(IEnumerable<long> ids, IEnumerable<string> paths, string reason)
    {
        int n = 0; var now = DateTimeOffset.UtcNow.ToString("O");
        var rows = ids.Distinct().Select(id => _db.Query("SELECT path,title,artist FROM track WHERE id=$i", r => (P: r.GetString(0), T: r.GetString(1), A: r.GetString(2)), ("$i", id)).Select(x => (Id: id, x.P, x.T, x.A)).FirstOrDefault()).Where(x => x.P != null).ToList();
        var known = paths.Distinct(StringComparer.Ordinal).Where(p => !string.IsNullOrWhiteSpace(p) && p.Length <= 2000
            && (Convert.ToInt32(_db.Scalar("SELECT COUNT(*) FROM scan_error WHERE path=$p", ("$p", p))) > 0 || Convert.ToInt32(_db.Scalar("SELECT COUNT(*) FROM track WHERE path=$p", ("$p", p))) > 0)).ToList();   // only files WavWiz knows
        using var c = _db.Open(); using var tx = c.BeginTransaction();
        foreach (var (id, P, T, A) in rows)
        {
            var row = (P, T, A);
            Db.Exec(c, "INSERT INTO track_hidden(path,title,artist,reason,hidden_at) VALUES($p,$t,$a,$r,$h) ON CONFLICT(path) DO UPDATE SET reason=$r", tx, ("$p", row.P), ("$t", row.T), ("$a", row.A), ("$r", reason), ("$h", now));
            Db.Exec(c, "UPDATE track SET missing=2 WHERE id=$i AND missing=0", tx, ("$i", id)); n++;
        }
        foreach (var p in known)
        {
            Db.Exec(c, "INSERT INTO track_hidden(path,title,artist,reason,hidden_at) VALUES($p,$t,'',$r,$h) ON CONFLICT(path) DO UPDATE SET reason=$r", tx, ("$p", p), ("$t", System.IO.Path.GetFileName(p)), ("$r", reason), ("$h", now));
            Db.Exec(c, "UPDATE track SET missing=2 WHERE path=$p AND missing=0", tx, ("$p", p)); n++;
        }
        tx.Commit(); if (n > 0) _lib.NotifyChanged();
        return n;
    }
    /// <summary>Show hidden songs again.</summary>
    public int Unhide(IEnumerable<string> paths)
    {
        int n = 0; using var c = _db.Open(); using var tx = c.BeginTransaction();
        foreach (var p in paths.Distinct(StringComparer.Ordinal))
        {
            Db.Exec(c, "DELETE FROM track_hidden WHERE path=$p", tx, ("$p", p));
            Db.Exec(c, "UPDATE track SET missing=0 WHERE path=$p AND missing=2", tx, ("$p", p)); n++;
        }
        tx.Commit(); if (n > 0) _lib.NotifyChanged();
        return n;
    }

    /// <summary>The report as CSV (Excel-friendly: UTF-8 BOM, quoted fields).</summary>
    public string Csv()
    {
        var all = Tracks(); var sb = new StringBuilder("\uFEFF");
        static string Q(object? v) { var s = Convert.ToString(v, CultureInfo.InvariantCulture) ?? ""; if (s.Length > 0 && "=+-@".Contains(s[0])) s = "'" + s; return "\"" + s.Replace("\"", "\"\"") + "\""; }
        sb.Append("Problem,Artist,Title,Album,Quality,Keep,Length,File,Detail\r\n");
        foreach (var g in Duplicates(all))
            foreach (var f in g.Files)
                sb.Append(string.Join(',', Q("Duplicate"), Q(g.Artist), Q(g.Title), Q(f.Album), Q(f.Quality), Q(f.Keeper ? "keep" : ""), Q(TimeSpan.FromMilliseconds(f.DurationMs).ToString(@"m\:ss")), Q(f.Path), Q(""))).Append("\r\n");
        foreach (var t in all) { var m = Missing(t); if (m.Count > 0) sb.Append(string.Join(',', Q("Missing tags"), Q(t.Artist), Q(t.Title), Q(t.Album), Q(""), Q(""), Q(""), Q(t.Path), Q("missing " + string.Join(", ", m)))).Append("\r\n"); }
        foreach (var e in _db.Query("SELECT path,error FROM scan_error ORDER BY path", r => (r.GetString(0), r.GetString(1))))
            sb.Append(string.Join(',', Q("Unreadable"), Q(""), Q(System.IO.Path.GetFileName(e.Item1)), Q(""), Q(""), Q(""), Q(""), Q(e.Item1), Q(e.Item2))).Append("\r\n");
        foreach (var h in _db.Query("SELECT path,title,artist FROM track_hidden ORDER BY path", r => (r.GetString(0), r.IsDBNull(1) ? "" : r.GetString(1), r.IsDBNull(2) ? "" : r.GetString(2))))
            sb.Append(string.Join(',', Q("Hidden"), Q(h.Item3), Q(h.Item2), Q(""), Q(""), Q(""), Q(""), Q(h.Item1), Q(""))).Append("\r\n");
        return sb.ToString();
    }
}
