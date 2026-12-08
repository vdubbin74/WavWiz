using System.Text.Json;
using System.Text.Json.Serialization;
namespace WavWiz.Server.Library;

/// <summary>0.8.2 phase 1: imports a playlist file into a new playlist (whatever matched), keeps the import report (matched / needs a look / not in your library)
/// so it can be re-opened from the playlist later, resolves "needs a look" items (accept / pick another / skip), and exports playlists as M3U8 or CSV.</summary>
public sealed class PlaylistImportService
{
    public const int MaxEntries = 20000;
    private readonly Db _db; private readonly object _l = new();
    private static readonly JsonSerializerOptions J = new(JsonSerializerDefaults.Web) { DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull };
    public PlaylistImportService(Db db) { _db = db; }

    /// <summary>One stored report line. Status: matched | radio | loose | missing | accepted | skipped.</summary>
    public sealed class Item
    {
        public int Index { get; set; } public string Status { get; set; } = "missing"; public string? How { get; set; } public double Score { get; set; }
        public string? Title { get; set; } public string? Artist { get; set; } public string? Album { get; set; } public long? DurationMs { get; set; }
        public string? Location { get; set; } public string? Isrc { get; set; }
        public long? TrackId { get; set; } public long? SuggestedId { get; set; } public long? RadioId { get; set; }
        /// <summary>The status before accept / pick / skip, so Undo can put it back (loose or missing).</summary>
        public string? Was { get; set; }
        public ImportEntry Entry() => new(Location, Title, Artist, Album, DurationMs, Isrc);
    }
    public sealed record Report(long Id, long PlaylistId, string Name, string Format, string? FileName, string CreatedAt, List<Item> Items);

    public List<LibTrack> Library() => _db.Query("SELECT id,path,root_id,title,artist,album_artist,album,duration_ms,isrc FROM track WHERE missing=0",
        r => new LibTrack(r.GetInt64(0), r.GetString(1), r.GetInt64(2), r.GetString(3), r.GetString(4), r.GetString(5), r.GetString(6), r.GetInt64(7), r.IsDBNull(8) ? null : r.GetString(8)));

    /// <summary>Parses + matches + creates the playlist + stores the report. Error text is for the user.</summary>
    public (Report? Report, string? Error) Import(string text, string? name, string? fileName, string? format)
    {
        if (string.IsNullOrWhiteSpace(text)) return (null, "That file is empty.");
        format = string.IsNullOrWhiteSpace(format) ? PlaylistFormats.Detect(text, fileName) : format.Trim().ToLowerInvariant().TrimStart('.');
        if (format == "m3u") format = "m3u8";
        if (!PlaylistFormats.Known.Contains(format)) return (null, "Use an M3U, M3U8, PLS, XSPF or CSV file.");
        List<ImportEntry> entries;
        try { entries = PlaylistFormats.Parse(text, format); }
        catch (System.Xml.XmlException) { return (null, "That XSPF file could not be read (it is not valid XML)."); }
        if (entries.Count == 0) return (null, "No songs were found in that file.");
        if (entries.Count > MaxEntries) return (null, $"That playlist has more than {MaxEntries:N0} songs.");
        var m = new PlaylistMatcher(Library());
        var items = entries.Select((e, i) => { var r = m.Match(e); return new Item
        {
            Index = i, Status = r.Status, How = r.How, Score = r.Score, Title = e.Title, Artist = e.Artist, Album = e.Album, DurationMs = e.DurationMs, Location = e.Location, Isrc = e.Isrc,
            TrackId = r.Status == "matched" ? r.TrackId : null, SuggestedId = r.Status == "loose" ? r.TrackId : null,
        }; }).ToList();
        var plName = (name ?? "").Trim();
        if (plName.Length == 0) plName = Path.GetFileNameWithoutExtension(fileName ?? "").Trim();
        if (plName.Length == 0) plName = "Imported playlist";
        if (plName.Length > 80) plName = plName[..80].Trim();
        var now = DateTimeOffset.UtcNow.ToString("O");
        long pid, rid;
        lock (_l)
        {
            using var c = _db.Open(); using var tx = c.BeginTransaction();
            Db.Exec(c, "INSERT INTO playlist(name,created_at,updated_at) VALUES($n,$t,$t)", tx, ("$n", plName), ("$t", now));
            pid = Convert.ToInt64(Scalar(c, tx, "SELECT last_insert_rowid()"));
            int pos = 0;
            foreach (var it in items)
            {
                if (it.Status == "radio")
                {
                    it.RadioId = Scalar(c, tx, "SELECT id FROM radio_station WHERE url=$u ORDER BY id LIMIT 1", ("$u", it.Location)) as long?;
                    if (it.RadioId == null)
                    {
                        Db.Exec(c, "INSERT INTO radio_station(name,url) VALUES($n,$u)", tx, ("$n", it.Title ?? it.Location), ("$u", it.Location));
                        it.RadioId = Convert.ToInt64(Scalar(c, tx, "SELECT last_insert_rowid()"));
                    }
                    Db.Exec(c, "INSERT INTO playlist_item(playlist_id,position,radio_id) VALUES($p,$o,$r)", tx, ("$p", pid), ("$o", pos++), ("$r", it.RadioId));
                }
                else if (it.Status == "matched") Db.Exec(c, "INSERT INTO playlist_item(playlist_id,position,track_id) VALUES($p,$o,$t)", tx, ("$p", pid), ("$o", pos++), ("$t", it.TrackId));
            }
            Db.Exec(c, "INSERT INTO playlist_import(playlist_id,name,format,file_name,created_at,updated_at,items_json) VALUES($p,$n,$f,$fn,$t,$t,$j)", tx,
                ("$p", pid), ("$n", plName), ("$f", format), ("$fn", fileName), ("$t", now), ("$j", JsonSerializer.Serialize(items, J)));
            rid = Convert.ToInt64(Scalar(c, tx, "SELECT last_insert_rowid()"));
            tx.Commit();
        }
        return (new Report(rid, pid, plName, format, fileName, now, items), null);
    }

    private static object? Scalar(Microsoft.Data.Sqlite.SqliteConnection c, Microsoft.Data.Sqlite.SqliteTransaction tx, string sql, params (string, object?)[] p)
    {
        using var cmd = c.CreateCommand(); cmd.Transaction = tx; cmd.CommandText = sql;
        foreach (var (n, v) in p) cmd.Parameters.AddWithValue(n, v ?? DBNull.Value);
        var r = cmd.ExecuteScalar(); return r is DBNull ? null : r;
    }

    public Report? Get(long reportId) => _db.Query("SELECT id,playlist_id,name,format,file_name,created_at,items_json FROM playlist_import WHERE id=$i", Map, ("$i", reportId)).FirstOrDefault();
    /// <summary>The newest import report of a playlist (null: it was not imported, or the report was removed).</summary>
    public Report? ForPlaylist(long playlistId) => _db.Query("SELECT id,playlist_id,name,format,file_name,created_at,items_json FROM playlist_import WHERE playlist_id=$p ORDER BY id DESC LIMIT 1", Map, ("$p", playlistId)).FirstOrDefault();
    private static Report Map(Microsoft.Data.Sqlite.SqliteDataReader r) => new(r.GetInt64(0), r.GetInt64(1), r.GetString(2), r.GetString(3), r.IsDBNull(4) ? null : r.GetString(4), r.GetString(5),
        JsonSerializer.Deserialize<List<Item>>(r.GetString(6), J) ?? new());
    public void DeleteForPlaylist(long playlistId) => _db.Exec("DELETE FROM playlist_import WHERE playlist_id=$p", ("$p", playlistId));

    /// <summary>accept (a loose item's suggestion) | pick (any not-yet-added item, with <paramref name="trackId"/>) | skip (a loose item). Accepted songs are put into the
    /// playlist where they stood in the file (after the songs before them that are in it). Returns the updated item, or an error and HTTP code.</summary>
    public (Item? Item, string? Error, int Code) Resolve(long reportId, int index, string? action, long? trackId)
    {
        lock (_l)
        {
            var rep = Get(reportId); if (rep == null) return (null, "That import report was not found.", 404);
            var it = rep.Items.FirstOrDefault(x => x.Index == index); if (it == null) return (null, "No such line in the report.", 404);
            if (Convert.ToInt32(_db.Scalar("SELECT COUNT(*) FROM playlist WHERE id=$i", ("$i", rep.PlaylistId))) == 0) return (null, "That playlist was deleted.", 404);
            switch (action)
            {
                case "accept":
                    if (it.Status != "loose" || it.SuggestedId == null) return (null, "Only a song that needs a look can be accepted.", 409);
                    if (!TrackExists(it.SuggestedId.Value)) return (null, "The suggested file is no longer in your library.", 409);
                    it.Was = it.Status; it.TrackId = it.SuggestedId; it.Status = "accepted"; Insert(rep, it); break;
                case "pick":
                    if (it.Status is "matched" or "accepted" or "radio") return (null, "That song is already in the playlist.", 409);
                    if (trackId is not long tid || !TrackExists(tid)) return (null, "Pick a song from your library.", 400);
                    it.Was = it.Status == "skipped" ? it.Was ?? "loose" : it.Status; it.TrackId = tid; it.Status = "accepted"; it.How = "picked"; Insert(rep, it); break;
                case "skip":
                    if (it.Status != "loose") return (null, "Only a song that needs a look can be skipped.", 409);
                    it.Was = "loose"; it.Status = "skipped"; break;
                case "undo":
                    if (it.Status == "skipped") { it.Status = it.Was ?? "loose"; it.Was = null; break; }
                    if (it.Status != "accepted") return (null, "Only an accepted or skipped song can be undone.", 409);
                    Remove(rep, it); it.Status = it.Was ?? (it.SuggestedId != null ? "loose" : "missing"); it.TrackId = null; it.Was = null;
                    if (it.How == "picked") it.How = it.SuggestedId != null ? "fuzzy" : null;
                    break;
                default: return (null, "action must be accept, pick, skip or undo", 400);
            }
            _db.Exec("UPDATE playlist_import SET items_json=$j, updated_at=$t WHERE id=$i", ("$j", JsonSerializer.Serialize(rep.Items, J)), ("$t", DateTimeOffset.UtcNow.ToString("O")), ("$i", reportId));
            return (it, null, 200);
        }
    }

    /// <summary>Accepts every "needs a look" suggestion that is still in the library. Returns how many were added.</summary>
    public (int Added, string? Error, int Code) AcceptAll(long reportId)
    {
        var rep = Get(reportId); if (rep == null) return (0, "That import report was not found.", 404);
        int n = 0;
        foreach (var it in rep.Items.Where(x => x.Status == "loose" && x.SuggestedId != null).ToList())
            if (Resolve(reportId, it.Index, "accept", null).Error == null) n++;
        return (n, null, 200);
    }

    private void Remove(Report rep, Item it)
    {
        using var c = _db.Open();
        var refs = Db.Query(c, "SELECT track_id,radio_id,remote_json FROM playlist_item WHERE playlist_id=$p ORDER BY position", r => (T: r.IsDBNull(0) ? (long?)null : r.GetInt64(0), R: r.IsDBNull(1) ? (long?)null : r.GetInt64(1), J: r.IsDBNull(2) ? null : r.GetString(2)), ("$p", rep.PlaylistId));   // 0.8.3: keep remote songs when the report rewrites the playlist
        int pos = rep.Items.Count(x => x.Index < it.Index && x.Status is "matched" or "accepted" or "radio");
        int at = pos < refs.Count && refs[pos].T == it.TrackId ? pos : refs.FindIndex(x => x.T == it.TrackId);
        if (at < 0) return;                 // the user already took it out of the playlist
        refs.RemoveAt(at);
        using var tx = c.BeginTransaction();
        Db.Exec(c, "DELETE FROM playlist_item WHERE playlist_id=$p", tx, ("$p", rep.PlaylistId)); int o = 0;
        foreach (var (t, r, j) in refs) Db.Exec(c, "INSERT INTO playlist_item(playlist_id,position,track_id,radio_id,remote_json) VALUES($p,$o,$t,$r,$j)", tx, ("$p", rep.PlaylistId), ("$o", o++), ("$t", t), ("$r", r), ("$j", j));
        Db.Exec(c, "UPDATE playlist SET updated_at=$t WHERE id=$i", tx, ("$t", DateTimeOffset.UtcNow.ToString("O")), ("$i", rep.PlaylistId));
        tx.Commit();
    }

    /// <summary>Per playlist: imported (has a report), how many lines still need a look, and the source file name (for the playlist list pills).</summary>
    public Dictionary<long, (int ToReview, string? FileName)> Summaries()
    {
        var d = new Dictionary<long, (int, string?)>();
        foreach (var r in _db.Query("SELECT id,playlist_id,name,format,file_name,created_at,items_json FROM playlist_import WHERE id IN (SELECT MAX(id) FROM playlist_import GROUP BY playlist_id)", Map))
            d[r.PlaylistId] = (r.Items.Count(x => x.Status == "loose"), r.FileName);
        return d;
    }

    private bool TrackExists(long id) => Convert.ToInt32(_db.Scalar("SELECT COUNT(*) FROM track WHERE id=$i AND missing=0", ("$i", id))) > 0;

    private void Insert(Report rep, Item it)
    {
        using var c = _db.Open();
        var refs = Db.Query(c, "SELECT track_id,radio_id,remote_json FROM playlist_item WHERE playlist_id=$p ORDER BY position", r => (T: r.IsDBNull(0) ? (long?)null : r.GetInt64(0), R: r.IsDBNull(1) ? (long?)null : r.GetInt64(1), J: r.IsDBNull(2) ? null : r.GetString(2)), ("$p", rep.PlaylistId));   // 0.8.3: keep remote songs when the report rewrites the playlist
        using var tx = c.BeginTransaction();
        int pos = Math.Clamp(rep.Items.Count(x => x.Index < it.Index && x.Status is "matched" or "accepted" or "radio"), 0, refs.Count);
        refs.Insert(pos, (it.TrackId, null, null));
        Db.Exec(c, "DELETE FROM playlist_item WHERE playlist_id=$p", tx, ("$p", rep.PlaylistId)); int o = 0;
        foreach (var (t, r, j) in refs) Db.Exec(c, "INSERT INTO playlist_item(playlist_id,position,track_id,radio_id,remote_json) VALUES($p,$o,$t,$r,$j)", tx, ("$p", rep.PlaylistId), ("$o", o++), ("$t", t), ("$r", r), ("$j", j));
        Db.Exec(c, "UPDATE playlist SET updated_at=$t WHERE id=$i", tx, ("$t", DateTimeOffset.UtcNow.ToString("O")), ("$i", rep.PlaylistId));
        tx.Commit();
    }

    /// <summary>"Pick another": the closest library songs for one report line.</summary>
    public List<(LibTrack Track, double Score)>? Candidates(long reportId, int index, int n = 10)
    {
        var it = Get(reportId)?.Items.FirstOrDefault(x => x.Index == index); if (it == null) return null;
        return new PlaylistMatcher(Library()).Candidates(it.Entry(), n);
    }

    /// <summary>Not in your library (and skipped) as CSV: Title, Artist, Album, Duration, ISRC, Location.</summary>
    public static string MissingCsv(Report rep)
    {
        var sb = new System.Text.StringBuilder("Title,Artist,Album,Duration,ISRC,Location\r\n");
        foreach (var it in rep.Items.Where(x => x.Status is "missing" or "skipped"))
            sb.Append(PlaylistExport.Cell(it.Title)).Append(',').Append(PlaylistExport.Cell(it.Artist)).Append(',').Append(PlaylistExport.Cell(it.Album)).Append(',')
              .Append(PlaylistExport.Clock(it.DurationMs ?? 0)).Append(',').Append(PlaylistExport.Cell(it.Isrc)).Append(',').Append(PlaylistExport.Cell(it.Location)).Append("\r\n");
        return sb.ToString();
    }

    /// <summary>The playlist's rows for export (songs and stations, in order). Null when the playlist does not exist.</summary>
    public (string Name, List<PlaylistExport.Row> Rows, Dictionary<long, string> Roots)? ExportRows(long playlistId)
    {
        var name = _db.Scalar("SELECT name FROM playlist WHERE id=$i", ("$i", playlistId)) as string; if (name == null) return null;
        var rows = _db.Query("""
            SELECT CASE WHEN i.radio_id IS NOT NULL THEN 'radio' ELSE 'track' END, COALESCE(t.title, r.name, ''), COALESCE(t.artist, ''), COALESCE(t.album, ''), COALESCE(t.duration_ms, 0), COALESCE(t.path, r.url), t.root_id
            FROM playlist_item i LEFT JOIN track t ON t.id=i.track_id LEFT JOIN radio_station r ON r.id=i.radio_id WHERE i.playlist_id=$p ORDER BY i.position
            """, r => new PlaylistExport.Row(r.GetString(0), r.GetString(1), r.GetString(2), r.GetString(3), r.GetInt64(4), r.IsDBNull(5) ? null : r.GetString(5), r.IsDBNull(6) ? null : r.GetInt64(6)), ("$p", playlistId));
        var roots = _db.Query("SELECT id,path FROM library_root", r => (r.GetInt64(0), r.GetString(1))).ToDictionary(x => x.Item1, x => x.Item2);
        return (name, rows, roots);
    }

    /// <summary>A file name made from the playlist name (no characters Windows refuses).</summary>
    public static string FileName(string name, string ext)
    {
        var n = new string((name ?? "").Select(ch => Path.GetInvalidFileNameChars().Contains(ch) || "<>:\"/\\|?*".Contains(ch) || ch < 32 ? '_' : ch).ToArray()).Trim().TrimEnd('.');
        return (n.Length == 0 ? "playlist" : n) + "." + ext;
    }
}
