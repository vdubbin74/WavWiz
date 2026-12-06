using System.Globalization;
using System.Text.Json;
using WavWiz.Server.Api;
namespace WavWiz.Server.Features;

/// <summary>
/// 0.8.2 tag &amp; art editor - an extension of Tag &amp; cover fix (same job / item tables, same Undo button):
///  - edit title, artist, album artist, album, track / disc number, year and genre for one or many songs, and set the album cover from a
///    file or from Look it up (MusicBrainz + Cover Art Archive, shown as before / after first);
///  - the tags are written into the files when WavWiz may write them; the old values (and the old embedded cover) are kept with the job,
///    so Undo puts the files back;
///  - a file WavWiz cannot write (a read-only share, a read-only file) keeps the edit in the WavWiz database instead (tag_override, laid
///    over the file's own tags after every rescan; a cover goes to the WavWiz cover store), and the editor says so before saving.
/// </summary>
public sealed partial class TagFixService
{
    /// <summary>Where the editor keeps old covers / old database values for Undo: &lt;data&gt;/tag-backups/job-N.</summary>
    public string? DataDir { get; set; }
    public static readonly string[] EditFields = { "title", "artist", "albumArtist", "album", "trackNo", "discNo", "year", "genre" };

    public sealed record EditTrack(long Id, string Path, string Title, string Artist, string AlbumArtist, string Album, int? TrackNo, int? DiscNo, int? Year, string Genre, long DurationMs, bool HasArt, string? Codec);
    public List<EditTrack> EditTracks(IEnumerable<long> ids)
    {
        var list = new List<EditTrack>();
        foreach (var id in ids.Distinct().Take(2000))
            list.AddRange(_db.Query("SELECT id,path,title,artist,album_artist,album,track_no,disc_no,year,COALESCE(genre,''),duration_ms,has_art,codec FROM track WHERE id=$i",
                r => new EditTrack(r.GetInt64(0), r.GetString(1), r.GetString(2), r.GetString(3), r.GetString(4), r.GetString(5), r.IsDBNull(6) ? null : r.GetInt32(6),
                    r.IsDBNull(7) ? null : r.GetInt32(7), r.IsDBNull(8) ? null : r.GetInt32(8), r.GetString(9), r.GetInt64(10), r.GetInt32(11) != 0, r.IsDBNull(12) ? null : r.GetString(12)), ("$i", id)));
        return list;
    }
    public static string? FieldOf(EditTrack t, string f) => f switch
    {
        "title" => t.Title, "artist" => t.Artist, "albumArtist" => t.AlbumArtist, "album" => t.Album,
        "trackNo" => t.TrackNo?.ToString(CultureInfo.InvariantCulture), "discNo" => t.DiscNo?.ToString(CultureInfo.InvariantCulture),
        "year" => t.Year?.ToString(CultureInfo.InvariantCulture), "genre" => t.Genre, _ => null,
    };

    /// <summary>null = WavWiz can write this file; otherwise why not (said in plain words).</summary>
    public static string? WriteProblem(string path)
    {
        try
        {
            var fi = new FileInfo(path);
            if (!fi.Exists) return "The file is not there (the drive may be disconnected).";
            if (fi.IsReadOnly) return "The file is marked read-only.";
            using (new FileStream(path, FileMode.Open, FileAccess.ReadWrite, FileShare.ReadWrite)) { }   // opens for writing, writes nothing
            return null;
        }
        catch (UnauthorizedAccessException) { return "WavWiz is not allowed to change files in this folder (it looks like a read-only share)."; }
        catch (IOException) { return "The file is in use, or the drive is read-only."; }
        catch (Exception e) { return "The file cannot be changed: " + e.Message; }
    }

    /// <summary>What the editor shows before anything changes: the songs, each field's shared value (null = they differ), and whether the files can be written.</summary>
    public object EditInfo(IEnumerable<long> ids)
    {
        var ts = EditTracks(ids);
        var common = new Dictionary<string, string?>(); var mixed = new List<string>();
        foreach (var f in EditFields)
        {
            var vals = ts.Select(t => FieldOf(t, f) ?? "").Distinct(StringComparer.Ordinal).ToList();
            if (vals.Count == 1) common[f] = vals[0]; else { common[f] = null; mixed.Add(f); }
        }
        var problems = ts.Select(t => (t.Id, Why: WriteProblem(t.Path))).ToList();
        var ro = problems.Where(p => p.Why != null).ToList();
        var albums = ts.Select(t => (t.AlbumArtist, t.Album)).Distinct().Count();
        return new
        {
            tracks = ts.Select(t => new { id = t.Id, title = t.Title, artist = t.Artist, albumArtist = t.AlbumArtist, album = t.Album, trackNo = t.TrackNo, discNo = t.DiscNo, year = t.Year, genre = t.Genre, durationMs = t.DurationMs, hasArt = t.HasArt, path = t.Path, file = System.IO.Path.GetFileName(t.Path) }),
            common, mixed, albums, coverTrackId = ts.FirstOrDefault()?.Id,
            writable = problems.Count - ro.Count, readOnly = ro.Count, readOnlyReason = ro.Select(p => p.Why).FirstOrDefault(),
            lastEdit = LastEditJob(),
        };
    }
    public long? LastEditJob() => _db.Scalar("SELECT id FROM tag_fix_job WHERE kind='edit' AND status='applied' ORDER BY id DESC LIMIT 1") is long l ? l : null;

    public sealed record CoverChange(byte[]? Bytes, string? Url);

    private static string? CleanValue(string f, string? v)
    {
        v = (v ?? "").Trim(); if (v.Length > 400) v = v[..400];
        if (f is "trackNo" or "discNo" or "year") { if (v.Length == 0) return ""; return int.TryParse(v, NumberStyles.None, CultureInfo.InvariantCulture, out var n) && n > 0 && n < (f == "year" ? 3000 : 1000) ? n.ToString(CultureInfo.InvariantCulture) : null; }
        return v;
    }

    /// <summary>Saves an edit. changes: per track id, field -> new value ("" clears a number / genre). Returns (job id, summary) or an error.</summary>
    public async Task<(long JobId, string Summary, int Files, int Db, int Failed)?> EditAsync(Dictionary<long, Dictionary<string, string?>> changes, CoverChange? cover, bool writeFiles, Action<string>? error = null)
    {
        var ts = EditTracks(changes.Keys);
        if (ts.Count == 0) { error?.Invoke("Pick at least one song."); return null; }
        foreach (var (id, fs) in changes)
            foreach (var (f, v) in fs)
            {
                if (!EditFields.Contains(f)) { error?.Invoke($"Unknown field {f}."); return null; }
                if (CleanValue(f, v) == null) { error?.Invoke(f == "year" ? "The year must look like 1995." : "Track and disc numbers must be whole numbers."); return null; }
                if (f is "title" or "artist" or "album" && (v ?? "").Trim().Length == 0) { error?.Invoke($"The {f} cannot be empty."); return null; }
            }
        byte[]? img = null;
        if (cover != null)
        {
            img = cover.Bytes ?? (cover.Url != null ? await DownloadCoverAsync(cover.Url) : null);
            if (img == null || Library.ArtService.Sniff(img) == null) { error?.Invoke(cover.Url != null ? "The cover could not be downloaded." : "That file is not a JPEG or PNG picture."); return null; }
        }
        var now = DateTimeOffset.UtcNow.ToString("O");
        var jobId = _db.Insert("INSERT INTO tag_fix_job(status,write_files,created_at,summary,kind) VALUES('pending',$w,$t,'Saving…','edit')", ("$w", writeFiles ? 1 : 0), ("$t", now));
        var backup = System.IO.Path.Combine(DataDir ?? System.IO.Path.GetTempPath(), "tag-backups", "job-" + jobId);
        Directory.CreateDirectory(backup);
        _db.Exec("UPDATE tag_fix_job SET backup_dir=$b WHERE id=$i", ("$b", backup), ("$i", jobId));
        var prevOverrides = new Dictionary<string, string?>();   // "path|field" -> the override that was there before (null = none)
        int files = 0, dbOnly = 0, failed = 0;
        var after = new Dictionary<long, (string Aa, string Album, string Path, bool File)>();
        foreach (var t in ts)
        {
            var want = changes.TryGetValue(t.Id, out var w) ? w : new();
            var diff = want.Select(kv => (F: kv.Key, Old: FieldOf(t, kv.Key) ?? "", New: CleanValue(kv.Key, kv.Value)!)).Where(x => x.Old != x.New).ToList();
            bool canFile = writeFiles && WriteProblem(t.Path) == null;
            bool wrote = false;
            if (diff.Count > 0 && canFile)
            {
                try { WriteFields(t.Path, diff.ToDictionary(x => x.F, x => x.New)); wrote = true; files++; }
                catch { failed++; canFile = false; }
            }
            if (diff.Count > 0 && !wrote)
            {
                foreach (var d in diff)
                {
                    var col = Library.LibraryService.OverrideColumn(d.F)!;
                    var k = t.Path + "|" + col;
                    if (!prevOverrides.ContainsKey(k)) prevOverrides[k] = _db.Query("SELECT value FROM tag_override WHERE path=$p AND field=$f", r => r.IsDBNull(0) ? null : r.GetString(0), ("$p", t.Path), ("$f", col)).Select(x => (string?)x ?? "\u0000").FirstOrDefault();
                    _db.Exec("INSERT INTO tag_override(path,field,value,job_id) VALUES($p,$f,$v,$j) ON CONFLICT(path,field) DO UPDATE SET value=$v,job_id=$j", ("$p", t.Path), ("$f", col), ("$v", d.New), ("$j", jobId));
                }
                dbOnly++;
            }
            foreach (var d in diff)
                _db.Exec("INSERT INTO tag_fix_item(job_id,track_id,field,old_value,new_value,approved,applied,target) VALUES($j,$t,$f,$o,$n,1,1,$g)",
                    ("$j", jobId), ("$t", t.Id), ("$f", d.F), ("$o", d.Old), ("$n", d.New), ("$g", wrote ? "file" : "db"));
            if (diff.Count > 0) SetTrackFields(t.Id, diff.ToDictionary(x => x.F, x => x.New));
            var nt = EditTracks(new[] { t.Id }).First();
            after[t.Id] = (nt.AlbumArtist, nt.Album, nt.Path, canFile);
        }
        int covers = 0;
        if (img != null)
        {
            var mime = Library.ArtService.Sniff(img) == "png" ? "image/png" : "image/jpeg";
            foreach (var (tid, a) in after)
            {
                bool embedded = false;
                if (a.File)
                {
                    try
                    {
                        var old = Library.ArtService.ReadEmbedded(a.Path);
                        File.WriteAllBytes(System.IO.Path.Combine(backup, $"cover-{tid}.bin"), old ?? Array.Empty<byte>());
                        ReplaceCover(a.Path, img, mime);
                        _db.Exec("UPDATE track SET has_art=1 WHERE id=$i", ("$i", tid));
                        _db.Exec("INSERT INTO tag_fix_item(job_id,track_id,field,old_value,new_value,approved,applied,target) VALUES($j,$t,'cover',$o,'file',1,1,'file')", ("$j", jobId), ("$t", tid), ("$o", old == null ? "none" : "embedded"));
                        covers++; embedded = true;
                    }
                    catch { failed++; }      // could not write this file after all: the cover goes to the WavWiz cover store below
                }
                if (embedded) continue;
                var key = a.Aa + "\u001f" + a.Album;
                if (_db.Scalar("SELECT COUNT(*) FROM tag_fix_item WHERE job_id=$j AND field='cover' AND target='db' AND new_value=$k", ("$j", jobId), ("$k", key)) is long c && c > 0) continue;
                var oldC = _art.SetCustom(a.Aa, a.Album, img);
                var bk = System.IO.Path.Combine(backup, "custom-" + Convert.ToHexString(System.Security.Cryptography.SHA1.HashData(System.Text.Encoding.UTF8.GetBytes(key)))[..16] + ".bin");
                File.WriteAllBytes(bk, oldC ?? Array.Empty<byte>());
                _db.Exec("INSERT INTO tag_fix_item(job_id,track_id,field,old_value,new_value,approved,applied,target,art_url) VALUES($j,$t,'cover',$o,$k,1,1,'db',$b)", ("$j", jobId), ("$t", tid), ("$o", oldC == null ? "none" : "custom"), ("$k", key), ("$b", bk));
                covers++;
            }
        }
        File.WriteAllText(System.IO.Path.Combine(backup, "overrides.json"), JsonSerializer.Serialize(prevOverrides));
        int songs = changes.Count;
        var sum = $"Edited {songs} song{(songs == 1 ? "" : "s")}" + (files > 0 ? $"; tags written to {files} file{(files == 1 ? "" : "s")}" : "")
            + (dbOnly > 0 ? $"; {dbOnly} kept in WavWiz only (the file{(dbOnly == 1 ? "" : "s")} could not be changed)" : "")
            + (covers > 0 ? $"; cover set" : "") + (failed > 0 ? $"; {failed} could not be saved" : "") + ".";
        _db.Exec("UPDATE tag_fix_job SET status='applied',applied_at=$t,summary=$s WHERE id=$i", ("$t", DateTimeOffset.UtcNow.ToString("O")), ("$s", sum), ("$i", jobId));
        _lib.NotifyChanged(); _ev.Publish("library");
        if (covers > 0) foreach (var a in after.Values.Select(x => (x.Aa, x.Album)).Distinct()) _ev.Publish("art", new { kind = "album", artist = a.Aa, album = a.Album });
        return (jobId, sum, files, dbOnly, failed);
    }

    /// <summary>Puts edited values on the track row (and the search text); clears the matching "missing tag" flags.</summary>
    private void SetTrackFields(long id, Dictionary<string, string> f)
    {
        int clear = 0;
        foreach (var (k, v) in f)
        {
            var col = Library.LibraryService.OverrideColumn(k)!;
            object? val = col is "track_no" or "disc_no" or "year" ? (v.Length == 0 ? null : int.Parse(v, CultureInfo.InvariantCulture)) : v;
            if (col == "artist") _db.Exec("UPDATE track SET artist=COALESCE((SELECT canonical FROM artist_alias WHERE name=$v),$v), raw_artist=$v WHERE id=$i", ("$v", val), ("$i", id));
            else if (col == "album_artist") _db.Exec("UPDATE track SET album_artist=COALESCE((SELECT canonical FROM artist_alias WHERE name=$v),$v), raw_album_artist=$v WHERE id=$i", ("$v", val), ("$i", id));
            else _db.Exec($"UPDATE track SET {col}=$v WHERE id=$i", ("$v", val), ("$i", id));
            clear |= k switch { "title" => Library.TagFlags.Title, "artist" => Library.TagFlags.Artist, "album" => Library.TagFlags.Album, "genre" => v.Length > 0 ? Library.TagFlags.Genre : 0, "year" => v.Length > 0 ? Library.TagFlags.Year : 0, "trackNo" => v.Length > 0 ? Library.TagFlags.TrackNo : 0, _ => 0 };
        }
        _db.Exec("UPDATE track SET tag_flags=(tag_flags & ~$c), search=LOWER(title||' '||artist||' '||album_artist||' '||album||' '||COALESCE(genre,'')) WHERE id=$i", ("$c", clear), ("$i", id));
    }

    /// <summary>Writes the given fields into one file with TagLib ("" clears a number / genre).</summary>
    public static void WriteFields(string path, IReadOnlyDictionary<string, string> f)
    {
        var tf = TagLib.File.Create(path);
        try
        {
            foreach (var (k, v) in f)
                switch (k)
                {
                    case "title": tf.Tag.Title = v; break;
                    case "artist": tf.Tag.Performers = v.Length == 0 ? Array.Empty<string>() : new[] { v }; break;
                    case "albumArtist": tf.Tag.AlbumArtists = v.Length == 0 ? Array.Empty<string>() : new[] { v }; break;
                    case "album": tf.Tag.Album = v; break;
                    case "trackNo": tf.Tag.Track = v.Length == 0 ? 0 : uint.Parse(v, CultureInfo.InvariantCulture); break;
                    case "discNo": tf.Tag.Disc = v.Length == 0 ? 0 : uint.Parse(v, CultureInfo.InvariantCulture); break;
                    case "year": tf.Tag.Year = v.Length == 0 ? 0 : uint.Parse(v, CultureInfo.InvariantCulture); break;
                    case "genre": tf.Tag.Genres = v.Length == 0 ? Array.Empty<string>() : new[] { v }; break;
                }
            tf.Save();
        }
        finally { tf.Dispose(); }
    }
    /// <summary>Replaces the front cover (other pictures, e.g. a back cover, stay); null removes the front cover.</summary>
    public static void ReplaceCover(string path, byte[]? img, string mime = "image/jpeg")
    {
        var tf = TagLib.File.Create(path);
        try
        {
            var keep = tf.Tag.Pictures.Where(p => p.Type != TagLib.PictureType.FrontCover && !(p.Type == TagLib.PictureType.Other && img != null && tf.Tag.Pictures.Length == 1)).ToList();
            if (img != null) keep.Insert(0, new TagLib.Picture(new TagLib.ByteVector(img)) { Type = TagLib.PictureType.FrontCover, Description = "Cover", MimeType = mime });
            tf.Tag.Pictures = keep.ToArray();
            tf.Save();
        }
        finally { tf.Dispose(); }
    }

    /// <summary>Undo of an editor job: old values back on the track rows and into the files that were written, the old WavWiz-only
    /// values back (or removed), and the old covers back.</summary>
    private string? UndoEdit(long jobId)
    {
        var bdir = _db.Scalar("SELECT backup_dir FROM tag_fix_job WHERE id=$i", ("$i", jobId)) as string;
        var items = _db.Query("SELECT id,track_id,field,old_value,new_value,target,art_url FROM tag_fix_item WHERE job_id=$j AND applied=1",
            r => (Id: r.GetInt64(0), Track: r.GetInt64(1), Field: r.GetString(2), Old: r.IsDBNull(3) ? "" : r.GetString(3), New: r.IsDBNull(4) ? "" : r.GetString(4), Target: r.IsDBNull(5) ? "db" : r.GetString(5), Bk: r.IsDBNull(6) ? null : r.GetString(6)), ("$j", jobId));
        if (items.Count == 0) return "nothing to undo";
        var prev = new Dictionary<string, string?>();
        try { if (bdir != null && File.Exists(System.IO.Path.Combine(bdir, "overrides.json"))) prev = JsonSerializer.Deserialize<Dictionary<string, string?>>(File.ReadAllText(System.IO.Path.Combine(bdir, "overrides.json"))) ?? new(); } catch { }
        int fileErrors = 0;
        foreach (var it in items.Where(x => x.Field == "cover"))
        {
            var path = _db.Scalar("SELECT path FROM track WHERE id=$i", ("$i", it.Track)) as string;
            if (it.Target == "file" && path != null && bdir != null)
            {
                try
                {
                    var bk = System.IO.Path.Combine(bdir, $"cover-{it.Track}.bin"); var old = File.Exists(bk) ? File.ReadAllBytes(bk) : null;
                    ReplaceCover(path, old is { Length: > 0 } ? old : null, old is { Length: > 0 } && Library.ArtService.Sniff(old) == "png" ? "image/png" : "image/jpeg");
                    _db.Exec("UPDATE track SET has_art=$h WHERE id=$i", ("$h", old is { Length: > 0 } ? 1 : 0), ("$i", it.Track));
                }
                catch { fileErrors++; }
            }
            else if (it.Target == "db")
            {
                var p = it.New.Split('\u001f'); byte[]? old = it.Bk != null && File.Exists(it.Bk) ? File.ReadAllBytes(it.Bk) : null;
                if (p.Length == 2) _art.SetCustom(p[0], p[1], old is { Length: > 0 } ? old : null);
                if (p.Length == 2) _ev.Publish("art", new { kind = "album", artist = p[0], album = p[1] });
            }
            _db.Exec("UPDATE tag_fix_item SET applied=0 WHERE id=$i", ("$i", it.Id));
        }
        foreach (var g in items.Where(x => x.Field != "cover").GroupBy(x => x.Track))
        {
            var path = _db.Scalar("SELECT path FROM track WHERE id=$i", ("$i", g.Key)) as string;
            var olds = g.ToDictionary(x => x.Field, x => x.Old);
            if (path != null && g.Any(x => x.Target == "file"))
                try { WriteFields(path, g.Where(x => x.Target == "file").ToDictionary(x => x.Field, x => x.Old)); } catch { fileErrors++; }
            if (path != null)
                foreach (var x in g.Where(x => x.Target == "db"))
                {
                    var col = Library.LibraryService.OverrideColumn(x.Field)!;
                    if (prev.TryGetValue(path + "|" + col, out var pv) && pv != null && pv != "\u0000") _db.Exec("UPDATE tag_override SET value=$v,job_id=NULL WHERE path=$p AND field=$f", ("$v", pv), ("$p", path), ("$f", col));
                    else _db.Exec("DELETE FROM tag_override WHERE path=$p AND field=$f AND job_id=$j", ("$p", path), ("$f", col), ("$j", jobId));
                }
            SetTrackFields(g.Key, olds);
            foreach (var x in g) _db.Exec("UPDATE tag_fix_item SET applied=0 WHERE id=$i", ("$i", x.Id));
        }
        _db.Exec("UPDATE tag_fix_job SET status='undone',undone_at=$t,summary=summary||$s WHERE id=$i", ("$t", DateTimeOffset.UtcNow.ToString("O")), ("$s", fileErrors > 0 ? $" Undone ({fileErrors} file(s) could not be put back)." : " Undone."), ("$i", jobId));
        _lib.NotifyChanged(); _ev.Publish("library"); return null;
    }

    // ---------------- Look it up (MusicBrainz + Cover Art Archive) ----------------
    public sealed record Proposal(long Id, Dictionary<string, string?> Before, Dictionary<string, string?> After);
    public sealed record Candidate(string Kind, string? ReleaseId, string Title, string Artist, string? Date, string? Country, string? CoverUrl, int Score, List<Proposal> Proposals, int Matched);

    /// <summary>Looks the songs up: one album -> release search + the release's track list; loose songs -> a recording search per song (max 8).
    /// Every MusicBrainz call goes through the shared 1 req / 1.1 s gate. Nothing is changed: the editor shows before / after first.</summary>
    public async Task<object> LookupAsync(IEnumerable<long> ids, CancellationToken ct = default)
    {
        var ts = EditTracks(ids); var cands = new List<Candidate>();
        if (ts.Count == 0) return new { candidates = cands, note = "Pick at least one song." };
        var albums = ts.Where(t => !Library.OnlineArt.IsUnknown(t.Album)).Select(t => (t.AlbumArtist, t.Album)).Distinct().ToList();
        string note = "";
        try
        {
            if (albums.Count == 1 && ts.All(t => !Library.OnlineArt.IsUnknown(t.Album)))
            {
                var (aa, al) = albums[0];
                var q = $"release:\"{Escape(al)}\"" + (Library.OnlineArt.IsUnknown(aa) ? "" : $" AND artist:\"{Escape(aa)}\"");
                using var doc = await MbJson("https://musicbrainz.org/ws/2/release/?query=" + Uri.EscapeDataString(q) + "&fmt=json&limit=5", ct);
                var rels = doc?.RootElement.TryGetProperty("releases", out var r) == true ? r.EnumerateArray().Select(x => (Id: x.Str("id"), Score: x.TryGetProperty("score", out var s) && s.ValueKind == JsonValueKind.Number ? s.GetInt32() : 0, Tracks: x.TryGetProperty("track-count", out var tc) && tc.ValueKind == JsonValueKind.Number ? tc.GetInt32() : 0)).Where(x => x.Id != null).ToList() : new();
                // prefer releases with at least as many tracks as the songs being edited, best score first; look at two at most
                foreach (var rel in rels.Where(x => x.Score >= 60).OrderByDescending(x => x.Tracks >= ts.Count).ThenByDescending(x => x.Score).Take(2))
                {
                    using var d = await MbJson($"https://musicbrainz.org/ws/2/release/{rel.Id}?inc=recordings+artist-credits+genres&fmt=json", ct);
                    if (d == null) continue;
                    var c = MatchRelease(d.RootElement, ts, rel.Score); if (c != null) cands.Add(c);
                }
                if (cands.Count == 0) note = "MusicBrainz has no album that matches. Check the album and artist names, or type the tags in.";
            }
            else
            {
                foreach (var t in ts.Take(8))
                {
                    var q = BuildQuery(t.Artist, t.Album, t.Title) ?? $"recording:\"{Escape(Path.GetFileNameWithoutExtension(t.Path))}\"";
                    using var doc = await MbJson("https://musicbrainz.org/ws/2/recording/?query=" + Uri.EscapeDataString(q) + "&fmt=json&limit=1", ct);
                    if (doc?.RootElement.TryGetProperty("recordings", out var recs) != true || recs.GetArrayLength() == 0) continue;
                    var p = FromRecording(recs[0], t); if (p == null) continue;
                    var c = cands.FirstOrDefault(x => x.Kind == "songs");
                    if (c == null) cands.Add(c = new Candidate("songs", null, "Song by song", "", null, null, null, 0, new(), 0));
                    c.Proposals.Add(p.Value.P); cands[cands.IndexOf(c)] = c with { Matched = c.Matched + 1, CoverUrl = c.CoverUrl ?? p.Value.Cover };
                }
                if (ts.Count > 8) note = "Only the first 8 songs were looked up (MusicBrainz allows one request a second). Edit an album at a time for more.";
                if (cands.Count == 0) note = "MusicBrainz found nothing for these songs.";
            }
        }
        catch (OperationCanceledException) { throw; }
        catch { note = "MusicBrainz could not be reached. Check the internet connection and try again."; }
        return new { candidates = cands, note, fields = EditFields };
    }
    private async Task<JsonDocument?> MbJson(string url, CancellationToken ct)
    {
        await Library.MbGate.WaitAsync(ct);
        using var resp = await _http.GetAsync(url, ct);
        if (!resp.IsSuccessStatusCode) return null;
        return await JsonDocument.ParseAsync(await resp.Content.ReadAsStreamAsync(ct), cancellationToken: ct);
    }
    public static string Credit(JsonElement e)
    {
        if (!e.TryGetProperty("artist-credit", out var ac) || ac.ValueKind != JsonValueKind.Array) return "";
        var sb = new System.Text.StringBuilder();
        foreach (var c in ac.EnumerateArray()) { sb.Append(c.Str("name") ?? (c.TryGetProperty("artist", out var a) ? a.Str("name") : "")); sb.Append(c.Str("joinphrase") ?? ""); }
        return sb.ToString().Trim();
    }
    private static Dictionary<string, string?> Snap(EditTrack t) => EditFields.ToDictionary(f => f, f => FieldOf(t, f));

    /// <summary>Pairs the songs with a MusicBrainz release's tracks (disc + track number with a sane length, else the same title, else the
    /// only track within 3 s) and proposes its tags. Pure: tested with canned JSON.</summary>
    public static Candidate? MatchRelease(JsonElement rel, IReadOnlyList<EditTrack> ts, int score = 100)
    {
        var relTitle = rel.Str("title") ?? ""; var relArtist = Credit(rel); var date = rel.Str("date"); var year = date is { Length: >= 4 } && int.TryParse(date[..4], out var y) ? y.ToString(CultureInfo.InvariantCulture) : null;
        string? genre = null;
        if (rel.TryGetProperty("genres", out var gs) && gs.ValueKind == JsonValueKind.Array)
            genre = gs.EnumerateArray().OrderByDescending(g => g.TryGetProperty("count", out var c) && c.ValueKind == JsonValueKind.Number ? c.GetInt32() : 0).Select(g => g.Str("name")).FirstOrDefault(n => !string.IsNullOrWhiteSpace(n));
        if (genre != null) genre = CultureInfo.InvariantCulture.TextInfo.ToTitleCase(genre);
        var tracks = new List<(int Disc, int No, string Title, string Artist, long Len)>();
        int media = 0;
        if (rel.TryGetProperty("media", out var ms) && ms.ValueKind == JsonValueKind.Array)
            foreach (var m in ms.EnumerateArray())
            {
                media++; int disc = m.TryGetProperty("position", out var dp) && dp.ValueKind == JsonValueKind.Number ? dp.GetInt32() : media;
                if (!m.TryGetProperty("tracks", out var tl) || tl.ValueKind != JsonValueKind.Array) continue;
                foreach (var tr in tl.EnumerateArray())
                {
                    int no = tr.TryGetProperty("position", out var p) && p.ValueKind == JsonValueKind.Number ? p.GetInt32() : int.TryParse(tr.Str("number"), out var nn) ? nn : 0;
                    var rec = tr.TryGetProperty("recording", out var rc) ? rc : tr;
                    var title = tr.Str("title") ?? rec.Str("title") ?? "";
                    var artist = Credit(tr); if (artist.Length == 0) artist = Credit(rec); if (artist.Length == 0) artist = relArtist;
                    long len = tr.TryGetProperty("length", out var l) && l.ValueKind == JsonValueKind.Number ? l.GetInt64() : rec.TryGetProperty("length", out var l2) && l2.ValueKind == JsonValueKind.Number ? l2.GetInt64() : 0;
                    tracks.Add((disc, no, title, artist, len));
                }
            }
        if (tracks.Count == 0) return null;
        var used = new HashSet<int>(); var props = new List<Proposal>(); int matched = 0;
        static string N(string s) => string.Join(' ', Library.SearchIndex.Words(s));
        foreach (var t in ts)
        {
            int pick = -1;
            for (int i = 0; i < tracks.Count && pick < 0; i++)
                if (!used.Contains(i) && t.TrackNo == tracks[i].No && (t.DiscNo ?? 1) == tracks[i].Disc && (tracks[i].Len == 0 || t.DurationMs == 0 || Math.Abs(tracks[i].Len - t.DurationMs) < 15000)) pick = i;
            for (int i = 0; i < tracks.Count && pick < 0; i++) if (!used.Contains(i) && N(tracks[i].Title) == N(t.Title) && N(t.Title).Length > 0) pick = i;
            if (pick < 0 && t.DurationMs > 0)
            {
                var near = tracks.Select((x, i) => (x, i)).Where(z => !used.Contains(z.i) && z.x.Len > 0 && Math.Abs(z.x.Len - t.DurationMs) <= 3000).ToList();
                if (near.Count == 1) pick = near[0].i;
            }
            var before = Snap(t);
            if (pick < 0) { props.Add(new Proposal(t.Id, before, new Dictionary<string, string?>(before))); continue; }
            used.Add(pick); matched++; var m = tracks[pick];
            var a = new Dictionary<string, string?>(before)
            {
                ["title"] = m.Title, ["artist"] = m.Artist, ["albumArtist"] = relArtist.Length > 0 ? relArtist : before["albumArtist"], ["album"] = relTitle.Length > 0 ? relTitle : before["album"],
                ["trackNo"] = m.No > 0 ? m.No.ToString(CultureInfo.InvariantCulture) : before["trackNo"],
                ["discNo"] = media > 1 ? m.Disc.ToString(CultureInfo.InvariantCulture) : before["discNo"],
                ["year"] = year ?? before["year"], ["genre"] = genre ?? before["genre"],
            };
            props.Add(new Proposal(t.Id, before, a));
        }
        if (matched == 0) return null;
        var front = rel.TryGetProperty("cover-art-archive", out var caa) && caa.TryGetProperty("front", out var f) && f.ValueKind == JsonValueKind.True;
        var id = rel.Str("id");
        return new Candidate("release", id, relTitle, relArtist, date, rel.Str("country"), front && id != null ? $"https://coverartarchive.org/release/{id}/front-500" : null, score, props, matched);
    }
    private static (Proposal P, string? Cover)? FromRecording(JsonElement rec, EditTrack t)
    {
        var before = Snap(t); var a = new Dictionary<string, string?>(before);
        var title = rec.Str("title"); if (string.IsNullOrWhiteSpace(title)) return null;
        a["title"] = title; var artist = Credit(rec); if (artist.Length > 0) a["artist"] = artist;
        string? cover = null;
        if (rec.TryGetProperty("releases", out var rels) && rels.ValueKind == JsonValueKind.Array && rels.GetArrayLength() > 0)
        {
            var r0 = rels[0]; if (r0.Str("title") is { Length: > 0 } al) a["album"] = al;
            var ra = Credit(r0); if (ra.Length > 0) a["albumArtist"] = ra; else if (artist.Length > 0 && Library.OnlineArt.IsUnknown(t.AlbumArtist)) a["albumArtist"] = artist;
            if (r0.Str("date") is { Length: >= 4 } d && int.TryParse(d[..4], out var y)) a["year"] = y.ToString(CultureInfo.InvariantCulture);
            if (r0.Str("id") is { } rid) cover = $"https://coverartarchive.org/release/{rid}/front-500";
        }
        return (new Proposal(t.Id, before, a), cover);
    }
}
