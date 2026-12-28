using System.Collections.Concurrent;
using System.IO.Compression;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
namespace WavWiz.Server.Library;

/// <summary>
/// Phase 3 (Trevor: Library categories slow / stuck on "Loading" over Tailscale): the Library category lists (artists, albums, genres, years,
/// recently added, favorites) are built once and kept as ready JSON bytes (plain + gzip) until the library, its metadata or its artwork changes.
/// Every change that publishes a "library" or "art" event (scan, rescan, root removed, hide/unhide, aliases, tag edits, Tag Fix, CD rip, art rebuild,
/// online art found) bumps <see cref="Version"/>, so a cached answer is never older than the last change. Responses carry an ETag, so a browser
/// that revalidates gets 304 with no body.
/// </summary>
public sealed class LibraryCache
{
    private readonly ConcurrentDictionary<string, (long Ver, byte[] Json, byte[] Gz, string Tag)> _c = new();
    private long _ver;
    public long Version => Interlocked.Read(ref _ver);
    public int Builds;
    public int Hits;
    public void Invalidate() { Interlocked.Increment(ref _ver); _c.Clear(); }
    public int Count => _c.Count;

    /// <summary>Hook the cache (and the art memory cache) to every library / art change announced on the event hub.</summary>
    public CategoryArt? Cats { get; set; }
    public void Attach(EventHub events, ArtService art)
    {
        events.Published += type =>
        {
            if (type is "library" or "art" or "favorites") { Invalidate(); art.ClearMemory(); Cats?.ClearMemory(); }
        };
    }

    public (byte[] Json, byte[] Gz, string Tag) Get(string key, Func<object> build)
    {
        var v = Version;
        if (_c.TryGetValue(key, out var e) && e.Ver == v) { Interlocked.Increment(ref Hits); return (e.Json, e.Gz, e.Tag); }
        var json = JsonSerializer.SerializeToUtf8Bytes(build(), EventHub.Json);
        using var ms = new MemoryStream();
        using (var gz = new GZipStream(ms, CompressionLevel.Fastest, true)) gz.Write(json);
        var tag = "\"lc-" + v + "-" + Convert.ToHexString(SHA1.HashData(json))[..16] + "\"";
        Interlocked.Increment(ref Builds);
        // a change while building: answer correctly but do not keep a possibly mixed result
        if (Version == v) _c[key] = (v, json, ms.ToArray(), tag);
        return (json, ms.ToArray(), tag);
    }

    public IResult Serve(HttpContext c, string key, Func<object> build)
    {
        var (json, gz, tag) = Get(key, build);
        c.Response.Headers.ETag = tag;
        c.Response.Headers.CacheControl = "private, no-cache";   // always revalidate (cheap 304), never show an old list
        c.Response.Headers.Vary = "Accept-Encoding";
        if (c.Request.Headers.IfNoneMatch.ToString().Split(',').Any(x => x.Trim() == tag)) return Results.StatusCode(304);
        if ((c.Request.Headers.AcceptEncoding.ToString()).Contains("gzip", StringComparison.OrdinalIgnoreCase) && gz.Length < json.Length)
        {
            c.Response.Headers.ContentEncoding = "gzip";
            return Results.Bytes(gz, "application/json; charset=utf-8");
        }
        return Results.Bytes(json, "application/json; charset=utf-8");
    }
}

/// <summary>
/// Phase 3: one picture per category tile (Years, Genres, Folders). Collects the distinct album covers of the category (albums with a cover first),
/// and when 2 or more distinct covers exist renders a collage (2 = side by side, 3 = one big + two stacked, 4+ = 2x2) with ffmpeg, cached on disk
/// under artcache/cat and in memory. With one cover it returns that cover; with none, 204 and the page draws the generated category cover
/// (full year / full genre name). Never contacts online providers: it only uses pictures the local art service already has or can read from files.
/// </summary>
public sealed class CategoryArt
{
    private readonly LibraryService _lib; private readonly ArtService _art; private readonly string _dir; private readonly string _ffmpeg;
    private readonly ConcurrentDictionary<string, byte[]?> _mem = new();
    private readonly SemaphoreSlim _gate = new(2);
    public int Rendered;
    public CategoryArt(LibraryService lib, ArtService art, string dataDir, string ffmpeg)
    {
        _lib = lib; _art = art; _ffmpeg = ffmpeg; _dir = Path.Combine(dataDir, "artcache", "cat"); Directory.CreateDirectory(_dir);
    }
    public void ClearMemory() => _mem.Clear();

    /// <summary>Candidate track ids (one per album) for a category, albums with embedded art first, newest added first.</summary>
    public List<long> Candidates(string kind, string name)
    {
        string sql; (string, object?)[] ps;
        const string grp = " GROUP BY album_artist, album ORDER BY MAX(has_art) DESC, MAX(added_at) DESC LIMIT 24";
        switch (kind)
        {
            case "year": if (!int.TryParse(name, out var y)) return new(); sql = "SELECT MIN(id) FROM track WHERE missing=0 AND year=$v" + grp; ps = new[] { ("$v", (object?)y) }; break;
            case "genre": sql = "SELECT MIN(id) FROM track WHERE missing=0 AND genre=$v" + grp; ps = new[] { ("$v", (object?)name) }; break;
            case "folder":
                var p = name.TrimEnd('\\', '/');
                sql = "SELECT MIN(id) FROM track WHERE missing=0 AND (folder=$p OR folder LIKE $l ESCAPE '\\' OR folder LIKE $m ESCAPE '\\')" + grp;
                ps = new[] { ("$p", (object?)p), ("$l", (object?)(Esc(p) + "/%")), ("$m", (object?)(Esc(p) + "\\%")) }; break;
            default: return new();
        }
        return _lib.Db.Query(sql, r => r.GetInt64(0), ps);
    }
    private static string Esc(string x) => x.Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_");

    /// <summary>Distinct covers (by content) among the candidates, at most <paramref name="max"/>.</summary>
    public async Task<List<byte[]>> DistinctCovers(string kind, string name, int size, int max, CancellationToken ct)
    {
        var outp = new List<byte[]>(); var seen = new HashSet<string>();
        foreach (var id in Candidates(kind, name))
        {
            if (outp.Count >= max) break;
            var t = _lib.Track(id); if (t == null) continue;
            byte[]? jpg;
            try { jpg = await _art.GetAsync(t, size, ct); } catch { jpg = null; }
            if (jpg == null) continue;
            if (seen.Add(Convert.ToHexString(SHA1.HashData(jpg)))) outp.Add(jpg);
        }
        return outp;
    }

    public async Task<byte[]?> GetAsync(string kind, string name, int size, CancellationToken ct)
    {
        size = ArtService.SnapSize(size);
        var key = kind + "|" + name + "|" + size + "|" + ArtService.UrlVersion;
        if (_mem.TryGetValue(key, out var hit)) return hit;
        // the chosen covers decide the file name, so a changed cover set is a new file (old ones are simply unused)
        var covers = await DistinctCovers(kind, name, size >= 384 ? 384 : 192, 4, ct);
        if (covers.Count == 0) { Remember(key, null); return null; }
        if (covers.Count == 1) { Remember(key, covers[0]); return covers[0]; }
        var sig = Convert.ToHexString(SHA1.HashData(Encoding.UTF8.GetBytes(key + "|" + string.Join(",", covers.Select(c => Convert.ToHexString(SHA1.HashData(c))))))).ToLowerInvariant();
        var file = Path.Combine(_dir, sig + ".jpg");
        if (await CachedCollage(file, covers[0], ct) is { } cached) { Remember(key, cached); return cached; }
        await _gate.WaitAsync(ct);
        try
        {
            if (await CachedCollage(file, covers[0], ct) is { } again) { Remember(key, again); return again; }
            var made = await Collage(covers, size, ct);
            var jpg = made ?? covers[0];
            Interlocked.Increment(ref Rendered);
            // A failed collage used to be saved as the first cover, and that single cover then stayed cached.
            // Only a real collage is written, so the next request can try again.
            if (made != null)
            {
                try { var tmp = file + "." + Environment.CurrentManagedThreadId + ".tmp"; await File.WriteAllBytesAsync(tmp, made, ct); File.Move(tmp, file, true); } catch { }
                Remember(key, made);
            }
            return jpg;
        }
        finally { _gate.Release(); }
    }
    private void Remember(string key, byte[]? b) { if (_mem.Count > 2000) _mem.Clear(); _mem[key] = b; }

    /// <summary>A cached category picture, unless it is the old fallback: the first cover saved unchanged after the collage failed.</summary>
    private static async Task<byte[]?> CachedCollage(string file, byte[] firstCover, CancellationToken ct)
    {
        if (!File.Exists(file)) return null;
        try
        {
            var b = await File.ReadAllBytesAsync(file, ct);
            if (!ArtService.LooksLikeJpeg(b)) return null;
            if (b.AsSpan().SequenceEqual(firstCover)) return null;
            return b;
        }
        catch { return null; }
    }

    /// <summary>Layout of n (2..4) covers on an S x S canvas: list of (x, y, w, h).</summary>
    public static List<(int X, int Y, int W, int H)> Layout(int n, int s)
    {
        int h = s / 2;
        return n switch
        {
            2 => new() { (0, 0, h, s), (h, 0, s - h, s) },
            3 => new() { (0, 0, h, s), (h, 0, s - h, h), (h, h, s - h, s - h) },
            _ => new() { (0, 0, h, h), (h, 0, s - h, h), (0, h, h, s - h), (h, h, s - h, s - h) },
        };
    }

    private async Task<byte[]?> Collage(List<byte[]> covers, int s, CancellationToken ct)
    {
        // Pi / full ffmpeg: overlay collage. Windows ships an LGPL ffmpeg without overlay, color, or setsar, so that call fails
        // and used to fall back to one cover. The tile path uses only scale and crop, which the shipped build has.
        return await CollageWithOverlay(covers, s, ct) ?? await CollageFromTiles(covers, s, ct);
    }

    private async Task<byte[]?> CollageWithOverlay(List<byte[]> covers, int s, CancellationToken ct)
    {
        s = Math.Max(64, s); var lay = Layout(covers.Count, s);
        var psi = new System.Diagnostics.ProcessStartInfo(_ffmpeg) { RedirectStandardOutput = true, RedirectStandardError = true, UseShellExecute = false, CreateNoWindow = true };
        var tmp = new List<string>();
        try
        {
            var args = new List<string> { "-v", "error", "-y" };
            for (int i = 0; i < lay.Count; i++)
            {
                var f = Path.Combine(Path.GetTempPath(), "wwcat-" + Guid.NewGuid().ToString("N") + ".jpg");
                await File.WriteAllBytesAsync(f, covers[i], ct); tmp.Add(f);
                args.AddRange(new[] { "-i", f });
            }
            var fc = new StringBuilder();
            for (int i = 0; i < lay.Count; i++)
            {
                var (x, y, w, hh) = lay[i];
                fc.Append($"[{i}:v]scale={w}:{hh}:force_original_aspect_ratio=increase:flags={ArtService.Sws},crop={w}:{hh},setsar=1[c{i}];");
            }
            fc.Append($"color=c=black:s={s}x{s}[bg];");
            string prev = "bg";
            for (int i = 0; i < lay.Count; i++)
            {
                var nx = i == lay.Count - 1 ? "out" : "o" + i;
                fc.Append($"[{prev}][c{i}]overlay={lay[i].X}:{lay[i].Y}{(i == lay.Count - 1 ? ":shortest=1" : "")}[{nx}];");
                prev = nx;
            }
            args.AddRange(new[] { "-filter_complex", fc.ToString().TrimEnd(';'), "-map", "[out]", "-frames:v", "1", "-q:v", "3", "-f", "mjpeg", "pipe:1" });
            foreach (var a in args) psi.ArgumentList.Add(a);
            using var p = System.Diagnostics.Process.Start(psi)!;
            using var tk = CancellationTokenSource.CreateLinkedTokenSource(ct); tk.CancelAfter(TimeSpan.FromSeconds(20));
            var err = p.StandardError.ReadToEndAsync(tk.Token);
            using var ms = new MemoryStream(); await p.StandardOutput.BaseStream.CopyToAsync(ms, tk.Token);
            await p.WaitForExitAsync(tk.Token); await err;
            var jpg = ms.ToArray();
            return p.ExitCode == 0 && ArtService.LooksLikeJpeg(jpg) ? jpg : null;
        }
        catch { return null; }
        finally { foreach (var f in tmp) { try { File.Delete(f); } catch { } } }
    }

    /// <summary>
    /// Collage for an ffmpeg that can scale and crop but cannot overlay pictures (the Windows LGPL build).
    /// Each cover is scaled and cropped to its tile, decoded, pasted onto one canvas, and encoded back to JPEG through a PPM.
    /// </summary>
    private async Task<byte[]?> CollageFromTiles(List<byte[]> covers, int s, CancellationToken ct)
    {
        s = Math.Max(64, s); var lay = Layout(covers.Count, s);
        var canvas = new byte[s * s * 3];
        var tmp = new List<string>();
        try
        {
            for (int i = 0; i < lay.Count; i++)
            {
                var (x, y, w, hh) = lay[i];
                var src = Path.Combine(Path.GetTempPath(), "wwcat-" + Guid.NewGuid().ToString("N") + ".jpg");
                await File.WriteAllBytesAsync(src, covers[i], ct); tmp.Add(src);
                var tile = await RunFfmpeg(new[]
                {
                    "-v", "error", "-y", "-i", src,
                    "-vf", $"scale={w}:{hh}:force_original_aspect_ratio=increase:flags={ArtService.Sws},crop={w}:{hh}",
                    "-frames:v", "1", "-q:v", "3", "-f", "mjpeg", "pipe:1"
                }, ct);
                if (tile == null || !ArtService.LooksLikeJpeg(tile)) return null;
                byte[] rgb; int tw, th;
                try { (rgb, tw, th) = JpegRgb.Decode(tile); } catch { return null; }
                Paste(canvas, s, rgb, tw, th, x, y, w, hh);
            }
            var ppm = Path.Combine(Path.GetTempPath(), "wwcat-" + Guid.NewGuid().ToString("N") + ".ppm");
            tmp.Add(ppm);
            var header = Encoding.ASCII.GetBytes($"P6\n{s} {s}\n255\n");
            var ppmBytes = new byte[header.Length + canvas.Length];
            Buffer.BlockCopy(header, 0, ppmBytes, 0, header.Length);
            Buffer.BlockCopy(canvas, 0, ppmBytes, header.Length, canvas.Length);
            await File.WriteAllBytesAsync(ppm, ppmBytes, ct);
            var jpg = await RunFfmpeg(new[]
            {
                "-v", "error", "-y", "-f", "ppm_pipe", "-i", ppm,
                "-sws_flags", ArtService.Sws, "-vf", "format=yuvj420p",
                "-frames:v", "1", "-q:v", "3", "-f", "mjpeg", "pipe:1"
            }, ct);
            return jpg != null && ArtService.LooksLikeJpeg(jpg) ? jpg : null;
        }
        catch { return null; }
        finally { foreach (var f in tmp) { try { File.Delete(f); } catch { } } }
    }

    static void Paste(byte[] canvas, int s, byte[] rgb, int tw, int th, int x, int y, int w, int h)
    {
        int cw = Math.Min(w, tw), ch = Math.Min(h, th);
        for (int row = 0; row < ch; row++)
        {
            int dy = y + row; if (dy < 0 || dy >= s) continue;
            for (int col = 0; col < cw; col++)
            {
                int dx = x + col; if (dx < 0 || dx >= s) continue;
                int si = (row * tw + col) * 3, di = (dy * s + dx) * 3;
                canvas[di] = rgb[si]; canvas[di + 1] = rgb[si + 1]; canvas[di + 2] = rgb[si + 2];
            }
        }
    }

    async Task<byte[]?> RunFfmpeg(string[] args, CancellationToken ct)
    {
        var psi = new System.Diagnostics.ProcessStartInfo(_ffmpeg) { RedirectStandardOutput = true, RedirectStandardError = true, UseShellExecute = false, CreateNoWindow = true };
        foreach (var a in args) psi.ArgumentList.Add(a);
        try
        {
            using var p = System.Diagnostics.Process.Start(psi)!;
            using var tk = CancellationTokenSource.CreateLinkedTokenSource(ct); tk.CancelAfter(TimeSpan.FromSeconds(20));
            var err = p.StandardError.ReadToEndAsync(tk.Token);
            using var ms = new MemoryStream(); await p.StandardOutput.BaseStream.CopyToAsync(ms, tk.Token);
            await p.WaitForExitAsync(tk.Token); await err;
            var jpg = ms.ToArray();
            return p.ExitCode == 0 && jpg.Length > 0 ? jpg : null;
        }
        catch { return null; }
    }
}
