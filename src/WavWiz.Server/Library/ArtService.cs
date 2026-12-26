using System.Collections.Concurrent;
using System.Diagnostics;
using System.Security.Cryptography;
using System.Text;
using System.Net;
using System.Net.Http;
namespace WavWiz.Server.Library;

/// <summary>
/// Album covers (0.0.2): the picture embedded in the file, else cover/folder/front/album .jpg/.png in the track's folder (or its parent, for CD1/CD2 layouts).
/// Small JPEG copies (ffmpeg) are cached under the data folder; the music files are only ever read.
/// </summary>
public sealed class ArtService
{
    private readonly LibraryService _lib; private readonly string _cache; private readonly string _ffmpeg;
    private readonly SemaphoreSlim _gate = new(2); private readonly ConcurrentDictionary<string, bool> _none = new();
    // Dec 15 2026: remote pictures (Radio Browser favicons / station logos) have their own gate, so a slow logo host never queues behind album-cover work
    // (or the other way round), and their "could not fetch" answers expire - a timeout or DNS hiccup used to hide the logo until the server restarted.
    private readonly SemaphoreSlim _rgate = new(4); private readonly ConcurrentDictionary<string, long> _noneR = new();
    public static readonly TimeSpan RemoteRetry = TimeSpan.FromMinutes(10);
    bool RemoteMissed(string key) { if (!_noneR.TryGetValue(key, out var at)) return false; if (Environment.TickCount64 - at < (long)RemoteRetry.TotalMilliseconds) return true; _noneR.TryRemove(key, out _); return false; }
    private static readonly string[] Names = { "cover", "folder", "front", "album", "albumart", "albumartsmall", "artwork" };
    private static readonly string[] Exts = { ".jpg", ".jpeg", ".png", ".webp" };
    public static readonly int[] Sizes = { 96, 192, 384, 768 };

    private readonly string _custom;
    public ArtService(LibraryService lib, string dataDir, string ffmpeg) { _custom = Path.Combine(dataDir, "covers-custom"); _lib = lib; _cache = Path.Combine(dataDir, "artcache"); _ffmpeg = ffmpeg; Directory.CreateDirectory(_cache); if (UpgradeCache(_cache)) _none.Clear(); _gen = ReadGen(); }
    private int ReadGen() { try { var g = Path.Combine(_cache, "rebuild.gen"); return File.Exists(g) && int.TryParse(File.ReadAllText(g).Trim(), out var n) ? n : 0; } catch { return 0; } }

    // ---- 0.3.1 B19: corrupted (magenta/green striped) thumbnails. The decoder used to conceal damaged / unsupported data and the result was cached
    // forever. Now: sniff the format, decode strictly (any decode error = no picture), normalize to 8-bit RGB with even sizes, re-check the JPEG we
    // made, and reject striped noise. A rejected picture is "no art": the web UI shows its themed initials tile. The cache is rebuilt once on upgrade.
    public const int CacheVersion = 5;   // 0.4.4 F24: 5 = thumbnails cached under a shared folder picture (one cover on most songs) are cleared once.
    // (was 4)   // 0.3.6 K4: 4 = stale thumbnails from older builds are cleared once. 0.3.2 F10/F11: 3 F10/F11: 3 = rebuilt after the 0.3.1 validator rejected every picture
    /// <summary>0.3.2 F10: art URL version sent to the web UI (&amp;cv=) so pictures the browser / WebView2 cached from older builds are never reused.</summary>
    public static string UrlVersion => CacheVersion + "." + WavWiz.Core.WavWizInfo.Version + (_gen > 0 ? "." + _gen : "");
    /// <summary>0.4.4 F24: bumped by "Rebuild album art" (kept in artcache/rebuild.gen) so browsers never reuse a picture they cached before the rebuild.</summary>
    private static int _gen;
    /// <summary>0.3.2 F11: validator problems (could not check a thumbnail; the thumbnail is kept). Newest last, max 50.</summary>
    public static readonly ConcurrentQueue<string> ValidatorLog = new();
    /// <summary>0.3.2 F11: test hook - replaces the thumbnail check (throwing = a validator failure).</summary>
    public Func<byte[], bool>? ValidatorOverride { get; set; }
    /// <summary>0.3.2 F10: forget every "no picture" answer (on upgrade and when asked).</summary>
    public void ClearNegative() { _none.Clear(); _noneR.Clear(); }
    /// <summary>F154: forget resized thumbnails (and the negative entry) built from an online cache key, so Tag Fix Apply/Undo shows at once.</summary>
    public void ForgetOnline(string key)
    {
        var hash = Convert.ToHexString(SHA1.HashData(Encoding.UTF8.GetBytes("online|" + key))).ToLowerInvariant();
        _none.TryRemove(hash, out _);
        foreach (var size in Sizes) { try { var f = Path.Combine(_cache, $"v{CacheVersion}-{hash}-{size}.jpg"); if (File.Exists(f)) File.Delete(f); } catch { } }
    }
    public int NegativeCount => _none.Count + _noneR.Count;
    static void LogValidator(string msg)
    {
        ValidatorLog.Enqueue(DateTime.Now.ToString("s") + " art validator: " + msg); while (ValidatorLog.Count > 50) ValidatorLog.TryDequeue(out _);
        try { Console.Error.WriteLine("[art] validator: " + msg); } catch { }
    }
    /// <summary>Clears thumbnails made by older versions (once; a marker file records the version).</summary>
    /// <summary>0.3.2 F10: also removes "none" marker files and returns true when it upgraded, so the in-memory negative cache is cleared too.</summary>
    public static bool UpgradeCache(string dir)
    {
        try
        {
            var marker = Path.Combine(dir, "cache.version");
            if (File.Exists(marker) && File.ReadAllText(marker).Trim() == CacheVersion.ToString()) return false;
            foreach (var pat in new[] { "*.jpg", "*.none", "*.neg" }) foreach (var f in Directory.EnumerateFiles(dir, pat)) { try { File.Delete(f); } catch { } }
            File.WriteAllText(marker, CacheVersion.ToString());
            return true;
        }
        catch { return false; }
    }
    /// <summary>Image formats we accept (magic bytes): JPEG, PNG, WebP, GIF, BMP. Anything else (a URL stored as a "picture", HTML, junk) is no art.</summary>
    public static string? Sniff(byte[]? b)
    {
        if (b == null || b.Length < 16) return null;
        if (b[0] == 0xFF && b[1] == 0xD8 && b[2] == 0xFF) return "jpeg";
        if (b[0] == 0x89 && b[1] == 0x50 && b[2] == 0x4E && b[3] == 0x47) return "png";
        if (b[0] == (byte)'R' && b[1] == (byte)'I' && b[2] == (byte)'F' && b[3] == (byte)'F' && b[8] == (byte)'W' && b[9] == (byte)'E' && b[10] == (byte)'B' && b[11] == (byte)'P') return "webp";
        if (b[0] == (byte)'G' && b[1] == (byte)'I' && b[2] == (byte)'F') return "gif";
        if (b[0] == (byte)'B' && b[1] == (byte)'M') return "bmp";
        return null;
    }
    /// <summary>Dec 15 2026: many station favicons are .ico files; ffmpeg decodes them, so they may be resized (Sniff stays JPEG/PNG/WebP/GIF/BMP for tag editing).</summary>
    static bool IsIco(byte[] b) => b.Length >= 16 && b[0] == 0 && b[1] == 0 && b[2] == 1 && b[3] == 0 && b[4] > 0;
    /// <summary>A finished thumbnail: a complete JPEG (SOI ... EOI).</summary>
    public static bool LooksLikeJpeg(byte[]? j) => j != null && j.Length > 100 && j[0] == 0xFF && j[1] == 0xD8 && j[^2] == 0xFF && j[^1] == 0xD9;
    /// <summary>Striped-noise check on a small 8-bit RGB sample (w x h): the corruption shows as saturated magenta / green pixels alternating
    /// from row to row. True = looks corrupted. Conservative: a normal green or purple cover is smooth, so it passes.</summary>
    public static bool LooksStriped(byte[] rgb, int w, int h)
    {
        if (rgb.Length < w * h * 3 || w < 4 || h < 4) return false;
        int mg = 0; double rowJump = 0;
        for (int y = 0; y < h; y++)
            for (int x = 0; x < w; x++)
            {
                int i = (y * w + x) * 3, r = rgb[i], g = rgb[i + 1], bl = rgb[i + 2];
                if ((g > r + 60 && g > bl + 60) || (r > g + 60 && bl > g + 60)) mg++;
                if (y > 0) { int k = i - w * 3; rowJump += Math.Abs(r - rgb[k]) + Math.Abs(g - rgb[k + 1]) + Math.Abs(bl - rgb[k + 2]); }
            }
        double mgFrac = mg / (double)(w * h), jump = rowJump / ((h - 1) * w * 3.0);
        return mgFrac > 0.35 && jump > 40;
    }

    public static int SnapSize(int want) => Sizes.FirstOrDefault(s => s >= want) is var x && x > 0 ? x : Sizes[^1];

    /// <summary>Finds the picture for a track: (source key, loader) or null.</summary>
    public (string Key, Func<byte[]?> Load)? Source(TrackRow t)
    {
        try
        {
            // 0.8.2 tag editor: a cover set in WavWiz for files it cannot write (read-only share) wins over what the files carry
            if (CustomPath(t.AlbumArtist, t.Album) is { } cp && File.Exists(cp)) { var ci = new FileInfo(cp); return ("cst|" + cp + "|" + ci.Length + "|" + ci.LastWriteTimeUtc.Ticks, () => File.ReadAllBytes(cp)); }
            var fi = new FileInfo(t.Path); if (!fi.Exists) return null;
            // embedded art wins (it is what the tagger chose for this exact file); its key is this file
            if (HasEmbedded(t)) return ("emb|" + t.Path + "|" + fi.Length + "|" + fi.LastWriteTimeUtc.Ticks, () => ReadEmbedded(t.Path));
            // 0.4.4 F24: a folder picture belongs to ONE real album. It is used only when the track's folder holds exactly one known album and the
            // track is that album (or has no album tag). A mixed folder (a flat "Music" folder, a downloads folder, a library root with a folder.jpg)
            // gives no folder picture at all, so one album's cover never spreads over the library; those songs show the themed placeholder.
            var folderAlbum = FolderAlbum(fi.DirectoryName);
            if (folderAlbum == null) return null;
            if (!OnlineArt.IsUnknown(t.Album) && folderAlbum.Value.Album.Length > 0 && !SameAlbum(folderAlbum.Value, t)) return null;
            string? dirImage = FolderImage(fi.DirectoryName) ?? FolderImage(fi.Directory?.Parent?.FullName, onlyIfSiblingDisc: fi.Directory?.Name);
            if (dirImage != null) { var di = new FileInfo(dirImage); return ("dir|" + dirImage + "|" + di.Length + "|" + di.LastWriteTimeUtc.Ticks + "|" + OnlineArt.Norm(folderAlbum.Value.Artist) + "\u001f" + OnlineArt.Norm(folderAlbum.Value.Album), () => File.ReadAllBytes(dirImage)); }
        }
        catch { }
        return null;
    }

    /// <summary>0.8.2: where a cover set in the tag editor (kept in WavWiz, not in the files) is stored for one album (album artist + album).</summary>
    public string? CustomPath(string? albumArtist, string? album)
    {
        if (OnlineArt.IsUnknown(album ?? "")) return null;
        var key = OnlineArt.Norm(albumArtist ?? "") + "\u001f" + OnlineArt.Norm(album ?? "");
        return Path.Combine(_custom, Convert.ToHexString(SHA1.HashData(Encoding.UTF8.GetBytes(key))).ToLowerInvariant()[..24] + ".img");
    }
    /// <summary>Saves (bytes) or removes (null) the album's WavWiz-only cover; returns the old bytes (for Undo).</summary>
    public byte[]? SetCustom(string albumArtist, string album, byte[]? bytes)
    {
        var p = CustomPath(albumArtist, album); if (p == null) return null;
        byte[]? old = null; try { if (File.Exists(p)) old = File.ReadAllBytes(p); } catch { }
        if (bytes == null) { try { File.Delete(p); } catch { } }
        else { Directory.CreateDirectory(_custom); var tmp = p + ".tmp"; File.WriteAllBytes(tmp, bytes); File.Move(tmp, p, true); }
        return old;
    }

    static bool SameAlbum((string Artist, string Album) a, TrackRow t) => OnlineArt.Norm(a.Album) == OnlineArt.Norm(t.Album);
    /// <summary>0.4.4 F24: the one real album (album artist, album) of the tracks in this folder, ("", "") when it holds only untagged songs (the folder is their album), or null when it
    /// holds more than one (a mixed folder). Library roots never count as an album folder.</summary>
    public (string Artist, string Album)? FolderAlbum(string? dir)
    {
        if (string.IsNullOrEmpty(dir)) return null;
        try
        {
            if (Convert.ToInt32(_lib.Scalar("SELECT COUNT(*) FROM library_root WHERE path=$p OR path=$q", ("$p", dir), ("$q", dir + Path.DirectorySeparatorChar))) > 0) return null;
            var albums = _lib.Db.Query("SELECT DISTINCT album FROM track WHERE missing=0 AND folder=$f", r => r.GetString(0), ("$f", dir))
                .Where(a => !OnlineArt.IsUnknown(a)).Select(a => a.Trim()).Distinct(StringComparer.OrdinalIgnoreCase).Take(2).ToList();
            if (albums.Count == 0) return ("", "");      // only untagged songs in a (non-root) folder: treat the folder as their album
            if (albums.Count != 1) return null;
            var artist = _lib.Db.Query("SELECT album_artist FROM track WHERE missing=0 AND folder=$f AND album=$a LIMIT 1", r => r.GetString(0), ("$f", dir), ("$a", albums[0])).FirstOrDefault() ?? "";
            return (artist, albums[0]);
        }
        catch { return null; }
    }

    /// <summary>0.4.4 F24: "Rebuild album art" - clears every cached thumbnail and "no picture" answer, bumps the art URL version (browsers
    /// fetch fresh pictures) and rebuilds one cover per album in the background. Returns how many cached files were removed.</summary>
    public int Rebuild(CancellationToken ct = default)
    {
        int removed = 0;
        foreach (var pat in new[] { "*.jpg", "*.none", "*.neg", "*.tmp" })
            foreach (var f in Directory.EnumerateFiles(_cache, pat)) { try { File.Delete(f); removed++; } catch { } }
        _none.Clear(); _noneR.Clear(); _gen = ReadGen() + 1; try { File.WriteAllText(Path.Combine(_cache, "rebuild.gen"), _gen.ToString()); } catch { }
        Rebuilding = true;
        _ = Task.Run(async () =>
        {
            try
            {
                var ids = _lib.Db.Query("SELECT MIN(id) FROM track WHERE missing=0 GROUP BY folder, album_artist, album", r => r.GetInt64(0));
                foreach (var id in ids) { if (ct.IsCancellationRequested) break; var t = _lib.Track(id); if (t != null) try { await GetAsync(t, 192, ct); } catch { } }
            }
            finally { Rebuilding = false; }
        }, ct);
        return removed;
    }
    public bool Rebuilding { get; private set; }

    private bool HasEmbedded(TrackRow t) => Convert.ToInt32(_lib.Scalar("SELECT has_art FROM track WHERE id=$i", ("$i", t.Id))) != 0;

    public static byte[]? ReadEmbedded(string path)
    {
        try { using var tf = TagLib.File.Create(path, TagLib.ReadStyle.Average); var pic = tf.Tag.Pictures.FirstOrDefault(p => p.Type == TagLib.PictureType.FrontCover) ?? tf.Tag.Pictures.FirstOrDefault(); return pic?.Data.Data; }
        catch { return null; }
    }

    private static string? FolderImage(string? dir, string? onlyIfSiblingDisc = null)
    {
        if (dir == null || !Directory.Exists(dir)) return null;
        if (onlyIfSiblingDisc != null && !System.Text.RegularExpressions.Regex.IsMatch(onlyIfSiblingDisc, @"^(cd|disc|disk)\s*\d+$", System.Text.RegularExpressions.RegexOptions.IgnoreCase)) return null;
        try
        {
            var files = Directory.EnumerateFiles(dir).Where(f => Exts.Contains(Path.GetExtension(f), StringComparer.OrdinalIgnoreCase)).ToList();
            foreach (var n in Names) { var m = files.FirstOrDefault(f => string.Equals(Path.GetFileNameWithoutExtension(f), n, StringComparison.OrdinalIgnoreCase)); if (m != null) return m; }
        }
        catch { }
        return null;
    }

    /// <summary>0.2.1 F13: online covers / artist photos (Cover Art Archive, Wikidata), null = off.</summary>
    public OnlineArt? Online { get; set; }

    /// <summary>Returns the cached/rendered JPEG bytes, or null when this track has no picture. 0.2.1: no embedded or folder picture
    /// falls back to the album's online cover (cached; looked up in the background the first time).</summary>
    // Phase 3: covers already served, in memory (bounded), so scrolling back / re-opening the Library does not re-read the cache files.
    // Cleared on library / art changes (LibraryCache). "No picture" answers are remembered per track for a while too, so a song without art
    // does not re-check its file, folder and the online cache on every request.
    private readonly ConcurrentDictionary<string, byte[]> _mem = new();
    private readonly ConcurrentDictionary<long, (long At, int MissGen)> _noArt = new();
    private int _missGen;
    private const int MemMax = 1500;
    public static readonly TimeSpan NoArtTtl = TimeSpan.FromMinutes(10);
    public int MemoryHits;
    /// <summary>Forget the in-memory covers and "no picture" answers (library scan, metadata edit, art rebuild, online art arrived).</summary>
    public void ClearMemory()
    {
        _mem.Clear(); _noArt.Clear(); Interlocked.Increment(ref _missGen); _none.Clear();
    }
    public async Task<byte[]?> GetAsync(TrackRow t, int size, CancellationToken ct)
    {
        size = SnapSize(size);
        var mk = t.Id + "|" + size;
        if (_mem.TryGetValue(mk, out var m)) { Interlocked.Increment(ref MemoryHits); return m; }
        var gen = Volatile.Read(ref _missGen);
        if (_noArt.TryGetValue(t.Id, out var na) && na.MissGen == gen && Environment.TickCount64 - na.At < (long)NoArtTtl.TotalMilliseconds && !OnlineCoverArrived(t)) return null;
        var jpg = await GetUncachedAsync(t, size, ct);
        if (jpg != null) { if (_mem.Count >= MemMax) _mem.Clear(); _mem[mk] = jpg; _noArt.TryRemove(t.Id, out _); }
        else _noArt[t.Id] = (Environment.TickCount64, gen);
        return jpg;
    }
    /// <summary>A remembered "no picture" is stale once an online cover for the album has been cached (looked up after a scan or manually).</summary>
    private bool OnlineCoverArrived(TrackRow t)
    {
        try { if (Online == null || string.IsNullOrWhiteSpace(t.Album)) return false; var who = string.IsNullOrWhiteSpace(t.AlbumArtist) ? t.Artist : t.AlbumArtist; return Online.CacheKey("album", who, t.Album) != null; }
        catch { return false; }
    }
    private async Task<byte[]?> GetUncachedAsync(TrackRow t, int size, CancellationToken ct)
    {
        var src = Source(t);
        if (src == null)
        {
            var who = string.IsNullOrWhiteSpace(t.AlbumArtist) ? t.Artist : t.AlbumArtist;
            if (Online == null || string.IsNullOrWhiteSpace(t.Album)) return null;
            var key = Online.CacheKey("album", who, t.Album);
            // Phase 3 (Trevor): browsing never starts an online lookup. Only a cover already found (by the lookup after a scan, or by a manual
            // "Look up missing covers") is served; otherwise 204 and the page draws the generated cover.
            if (key == null) return null;
            return await Cached("online|" + key, () => Online.Album(who, t.Album), size, ct);
        }
        return await Cached(src.Value.Key, src.Value.Load, size, ct);
    }
    /// <summary>0.2.1 F13: an artist photo (online, cached), or null - the web UI then draws a generated portrait.</summary>
    public async Task<byte[]?> ArtistAsync(string name, int size, CancellationToken ct)
    {
        if (Online == null || string.IsNullOrWhiteSpace(name)) return null;
        var key = Online.CacheKey("artist", name);
        if (key == null) return null;   // Phase 3: no online lookup while browsing (see GetAsync)
        return await Cached("online|" + key, () => Online.Artist(name), size, ct);
    }

    /// <summary>Premium 0.1.2: on Windows, replacing a cached picture that another request (or antivirus / the indexer) has open threw
    /// UnauthorizedAccessException ("Access to the path is denied") out of the art endpoint (Kestrel 500s in Trevor's log). The picture is
    /// still good: keep the existing cache file and drop the temp copy.</summary>
    static void MoveIntoCache(string tmp, string file)
    {
        try { File.Move(tmp, file, true); }
        catch (Exception e) when (e is UnauthorizedAccessException or IOException) { try { File.Delete(tmp); } catch { } }
    }
    /// <summary>Premium 0.1.2: read a cached picture without blocking a concurrent replace/delete; null when it vanished or is locked (regenerate).</summary>
    static async Task<byte[]?> ReadShared(string file, CancellationToken ct)
    {
        try
        {
            await using var fs = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete, 1, true);
            var b = new byte[fs.Length]; int g = 0; while (g < b.Length) { int r = await fs.ReadAsync(b.AsMemory(g), ct); if (r == 0) break; g += r; }
            return g == b.Length ? b : null;
        }
        catch (Exception e) when (e is UnauthorizedAccessException or IOException) { return null; }
    }

    private async Task<byte[]?> Cached(string srcKey, Func<byte[]?> load, int size, CancellationToken ct)
    {
        size = SnapSize(size);
        var hash = Convert.ToHexString(SHA1.HashData(Encoding.UTF8.GetBytes(srcKey))).ToLowerInvariant();
        var file = Path.Combine(_cache, $"v{CacheVersion}-{hash}-{size}.jpg");
        if (File.Exists(file) && await ReadShared(file, ct) is { } hit) return hit;
        if (_none.ContainsKey(hash)) return null;
        await _gate.WaitAsync(ct);
        try
        {
            if (File.Exists(file) && await ReadShared(file, ct) is { } hit2) return hit2;
            var raw = load(); if (raw == null || raw.Length == 0) { _none[hash] = true; return null; }
            var jpg = await ResizeAsync(raw, size, ct);
            if (jpg == null) { _none[hash] = true; return null; }
            var tmp = file + "." + Environment.CurrentManagedThreadId + ".tmp"; await File.WriteAllBytesAsync(tmp, jpg, ct); MoveIntoCache(tmp, file);
            return jpg;
        }
        finally { _gate.Release(); }
    }

    /// <summary>Test hook: when this returns true the host is treated as fetchable (still http(s) only). Redirect hops are still checked with <see cref="RemoteUrlGuard"/> unless they also pass this hook.</summary>
    public Func<Uri, bool>? AllowRemoteHost { get; set; }

    const int RemoteMaxBytes = 8_000_000;
    const int RemoteMaxHops = 5;

    bool RemoteAllowed(Uri u) => AllowRemoteHost?.Invoke(u) == true || RemoteUrlGuard.IsSafeRemoteUrl(u.AbsoluteUri);

    /// <summary>Fetch a remote image (e.g. Radio Browser favicon), resize to JPEG, cache under artcache/remote-*.
    /// SSRF: only http(s); loopback/private/link-local/CGNAT hosts are refused; redirects are followed manually and re-checked each hop. 8 MB cap, 8 s timeout.</summary>
    public async Task<byte[]?> GetRemoteAsync(string? url, int size, CancellationToken ct)
    {
        if (!Uri.TryCreate((url ?? "").Trim(), UriKind.Absolute, out var start) || start.Scheme is not ("http" or "https")) return null;
        size = SnapSize(size);
        var hash = Convert.ToHexString(SHA1.HashData(Encoding.UTF8.GetBytes(start.AbsoluteUri))).ToLowerInvariant();
        var file = Path.Combine(_cache, $"remote-v{CacheVersion}-{hash}-{size}.jpg");
        // Dec 15 2026 (Trevor: station logos slow on every open): a picture already on disk is served FIRST. The SSRF guard resolves the host name
        // (a blocking DNS lookup, seconds on a slow resolver) and used to run before this check on every single request, cached or not. A cache
        // file only exists because the guard passed when it was fetched.
        if (File.Exists(file) && await ReadShared(file, ct) is { } hit) return hit;
        if (RemoteMissed(hash)) return null;
        if (!await Task.Run(() => RemoteAllowed(start), ct)) return null;   // DNS off the request thread
        await _rgate.WaitAsync(ct);
        try
        {
            if (File.Exists(file) && await ReadShared(file, ct) is { } hit2) return hit2;
            using var handler = new HttpClientHandler { AllowAutoRedirect = false };
            using var http = new HttpClient(handler) { Timeout = TimeSpan.FromSeconds(8) };
            http.DefaultRequestHeaders.UserAgent.ParseAdd("WavWiz/" + WavWiz.Core.WavWizInfo.Version);
            byte[]? raw;
            try { raw = await FetchRemoteBytes(http, start, ct); }
            catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }
            catch { _noneR[hash] = Environment.TickCount64; return null; }
            if (raw == null || raw.Length < 32 || raw.Length > RemoteMaxBytes) { _noneR[hash] = Environment.TickCount64; return null; }
            var jpg = await ResizeAsync(raw, size, ct);
            if (jpg == null) { _noneR[hash] = Environment.TickCount64; return null; }
            var tmp = file + "." + Environment.CurrentManagedThreadId + ".tmp"; await File.WriteAllBytesAsync(tmp, jpg, ct); MoveIntoCache(tmp, file);
            return jpg;
        }
        finally { _rgate.Release(); }
    }

    async Task<byte[]?> FetchRemoteBytes(HttpClient http, Uri start, CancellationToken ct)
    {
        var current = start;
        for (int hop = 0; hop <= RemoteMaxHops; hop++)
        {
            if (!RemoteAllowed(current)) return null;
            using var req = new HttpRequestMessage(HttpMethod.Get, current);
            using var resp = await http.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, ct);
            if ((int)resp.StatusCode is >= 300 and < 400)
            {
                var loc = resp.Headers.Location; if (loc == null) return null;
                current = loc.IsAbsoluteUri ? loc : new Uri(current, loc);
                continue;
            }
            if (!resp.IsSuccessStatusCode) return null;
            if (resp.Content.Headers.ContentLength is long cl && (cl < 32 || cl > RemoteMaxBytes)) return null;
            await using var stream = await resp.Content.ReadAsStreamAsync(ct);
            using var ms = new MemoryStream();
            var buf = new byte[8192];
            int n; long total = 0;
            while ((n = await stream.ReadAsync(buf, ct)) > 0)
            {
                total += n;
                if (total > RemoteMaxBytes) return null;
                ms.Write(buf, 0, n);
            }
            return ms.ToArray();
        }
        return null;
    }

    /// <summary>0.3.2 F10/F11: swscale flags that are correct on the shipped ffmpeg build.</summary>
    public const string Sws = "lanczos+bitexact+accurate_rnd+full_chroma_int";
    public Task<byte[]?> ThumbAsync(byte[] raw, int size, CancellationToken ct = default) => ResizeAsync(raw, size, ct);
    /// <summary>0.7.0 t1960: resize and cache under <paramref name="srcKey"/> (radio placeholder, already-fetched logos in tests).</summary>
    public Task<byte[]?> ResizeCachedAsync(string srcKey, byte[] raw, int size, CancellationToken ct) =>
        string.IsNullOrEmpty(srcKey) || raw.Length == 0 ? Task.FromResult<byte[]?>(null) : Cached(srcKey, () => raw, size, ct);
    private async Task<byte[]?> ResizeAsync(byte[] raw, int size, CancellationToken ct)
    {
        if (Sniff(raw) == null && !IsIco(raw)) return null;
        // strict decode (no error concealment), 8-bit RGB first (CMYK/YCCK, 16-bit, palette, alpha), even sizes, then a baseline 4:2:0 JPEG
        // 0.3.2 F10/F11: the shipped LGPL ffmpeg (no x86 asm) produces magenta/green garbage on swscale's fast paths - the real cause of the
        // 0.3.0 scrambled covers. Every scale / pixel-format step therefore uses the bit-exact C path (Sws), incl. the auto-inserted converters.
        var vf = $"format=rgb24,scale='min({size},iw)':'min({size},ih)':force_original_aspect_ratio=decrease:flags={Sws},scale='max(2,trunc(iw/2)*2)':'max(2,trunc(ih/2)*2)':flags={Sws},format=yuvj420p";
        var (jpg, err) = await Ffmpeg(raw, new[] { "-v", "error", "-err_detect", "explode", "-xerror", "-i", "pipe:0", "-sws_flags", Sws, "-vf", vf, "-frames:v", "1", "-q:v", "4", "-f", "mjpeg", "pipe:1" }, ct);
        if (jpg == null || !string.IsNullOrWhiteSpace(err) || !LooksLikeJpeg(jpg)) return null;
        // 0.3.2 F10/F11: validate what we made WITHOUT a second ffmpeg run (the shipped LGPL ffmpeg has no rawvideo muxer, so 0.3.1 rejected
        // every picture). Our managed reader takes the 8x8 block averages of the JPEG. Only a confirmed striped picture is rejected; if the check
        // itself fails, the thumbnail is kept and the problem is logged.
        try
        {
            bool bad;
            if (ValidatorOverride != null) bad = !ValidatorOverride(jpg);
            else { var (px, w, h) = JpegDc.Decode(jpg); bad = LooksStriped(px, w, h); }
            if (bad) return null;
        }
        catch (Exception e) { LogValidator($"could not check a {jpg.Length}-byte thumbnail ({e.GetType().Name}: {e.Message}); kept it"); }
        return jpg;
    }

    private async Task<(byte[]? Out, string Err)> Ffmpeg(byte[] input, string[] args, CancellationToken ct)
    {
        var psi = new ProcessStartInfo(_ffmpeg) { RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true, UseShellExecute = false, CreateNoWindow = true };
        foreach (var a in args) psi.ArgumentList.Add(a);
        try
        {
            using var p = Process.Start(psi)!; using var tk = CancellationTokenSource.CreateLinkedTokenSource(ct); tk.CancelAfter(TimeSpan.FromSeconds(20));
            var err = p.StandardError.ReadToEndAsync(tk.Token);
            var wr = Task.Run(async () => { try { await p.StandardInput.BaseStream.WriteAsync(input, tk.Token); } catch { } finally { try { p.StandardInput.Close(); } catch { } } });
            using var ms = new MemoryStream(); await p.StandardOutput.BaseStream.CopyToAsync(ms, tk.Token);
            await wr; await p.WaitForExitAsync(tk.Token);
            var e = await err;
            return p.ExitCode == 0 && ms.Length > 0 ? (ms.ToArray(), e) : (null, e);
        }
        catch { return (null, "failed"); }
    }
}
