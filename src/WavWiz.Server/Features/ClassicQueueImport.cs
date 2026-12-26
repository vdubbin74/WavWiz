using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.Data.Sqlite;
using WavWiz.Server.Playback;
using WavWiz.Server.Zones;

namespace WavWiz.Server.Features;

/// <summary>HWMP-175: importing a backup made by the original (classic) WavWiz.
/// Classic kept one saved queue per zone playback group (setting <c>playback.lastQueue</c> for the zone that still used the house group,
/// <c>playback.lastQueue.zg:N</c> for a zone on its own group, <c>playback.lastQueue.jukebox</c> for the Jukebox) and had no Premium
/// queue list (<c>queues.v2</c>). Without conversion Premium's bootstrap put every zoned speaker on one empty Main Queue after a restart.
/// The conversion makes one Premium queue per classic zone that has speakers, named after the zone, puts that zone's speakers on it and
/// gives it that zone's saved queue, rewritten so no song can point at a different song in this library. Everything stays paused.</summary>
public static class ClassicQueueImport
{
    public const string JukeboxKey = Conductor.LastQueueKey + ".jukebox";

    /// <summary>True when the incoming backup carries no Premium queue list, i.e. it was made by the original WavWiz.</summary>
    public static bool IsClassicBackup(JsonElement root)
    {
        if (!root.TryGetProperty("tables", out var tbl) || tbl.ValueKind != JsonValueKind.Object) return false;
        if (tbl.TryGetProperty("setting", out var st) && st.ValueKind == JsonValueKind.Array)
            foreach (var row in st.EnumerateArray())
                if (row.TryGetProperty("key", out var k) && k.ValueKind == JsonValueKind.String && k.GetString() == QueueService.StateKey)
                {
                    var v = row.TryGetProperty("value_json", out var vj) && vj.ValueKind == JsonValueKind.String ? vj.GetString() : null;
                    if (!string.IsNullOrWhiteSpace(v) && v.Trim() != "[]" && v.Trim() != "null") return false;
                }
        return true;
    }

    public sealed class Report
    {
        public List<string> Queues { get; } = new();
        public int SongsKept { get; set; }
        public int SongsDropped { get; set; }
        public int RadioKept { get; set; }
        public bool ClassicLibraryFound { get; set; }
        public string? ClassicLibrary { get; set; }
    }

    /// <summary>Runs right after <see cref="BackupService.Import"/> committed a classic backup. Writes queues.v2 and the converted saved queues.</summary>
    public static Report Convert(Db db, bool sameLibrary = false)
    {
        var rep = new Report();
        var groups = db.Query("SELECT id,name FROM zone_group ORDER BY sort,id", r => (Id: r.GetInt64(0), Name: r.GetString(1)));
        var speakerIds = db.Query("SELECT id FROM zone", r => r.GetInt64(0)).ToHashSet();
        var members = new Dictionary<long, List<long>>();
        foreach (var (g, d) in db.Query("SELECT m.group_id,m.device_id FROM zone_group_member m JOIN zone_group g ON g.id=m.group_id ORDER BY g.sort,g.id,m.device_id", r => (r.GetInt64(0), r.GetInt64(1))))
        {
            if (!speakerIds.Contains(d)) continue;
            if (!members.TryGetValue(g, out var l)) members[g] = l = new();
            if (!l.Contains(d)) l.Add(d);
        }

        // zone.links: zone id -> playback group. A zone missing from it (or linked to "default") used the house group, playback.lastQueue.
        var links = new Dictionary<long, string>();
        try
        {
            var raw = db.Setting("zone.links");
            if (!string.IsNullOrWhiteSpace(raw))
                using (var doc = JsonDocument.Parse(raw))
                    if (doc.RootElement.ValueKind == JsonValueKind.Object)
                        foreach (var p in doc.RootElement.EnumerateObject())
                            if (long.TryParse(p.Name, out var zid) && p.Value.ValueKind == JsonValueKind.String && p.Value.GetString() is { Length: > 0 } gid)
                                links[zid] = gid;
        }
        catch { }

        var matcher = new SongMatcher(db, sameLibrary);
        rep.ClassicLibraryFound = matcher.ClassicFound; rep.ClassicLibrary = matcher.ClassicPath;

        var queues = new List<QueueDef>();
        var taken = new HashSet<long>();          // a speaker sits on one queue only
        bool defaultUsed = false;
        var rewritten = new Dictionary<string, string?>();   // saved-queue key -> converted json (null = nothing saved)

        string? Converted(string key)
        {
            if (rewritten.TryGetValue(key, out var done)) return done;
            var raw = db.Setting(key);
            string? res = null;
            if (!string.IsNullOrWhiteSpace(raw)) res = matcher.Rewrite(raw, rep);
            rewritten[key] = res;
            return res;
        }

        foreach (var g in groups)
        {
            if (!members.TryGetValue(g.Id, out var devs) || devs.Count == 0) continue;   // a zone without speakers gets no queue; its saved queue stays stored as it is
            var src = links.TryGetValue(g.Id, out var lg) && lg != Conductor.DefaultGroupId ? lg : Conductor.DefaultGroupId;
            var srcKey = src == Conductor.DefaultGroupId ? Conductor.LastQueueKey : Conductor.LastQueueKey + "." + src;
            string qid;
            if (src == Conductor.DefaultGroupId && !defaultUsed) { qid = Conductor.DefaultGroupId; defaultUsed = true; }
            else if (src != Conductor.DefaultGroupId && queues.All(q => q.Id != src)) qid = src;
            else qid = "q:" + Guid.NewGuid().ToString("N")[..8];   // another zone already took that saved queue's place: this zone gets its own copy
            var mine = devs.Where(taken.Add).ToList();
            queues.Add(new QueueDef { Id = qid, Name = string.IsNullOrWhiteSpace(g.Name) ? "Zone " + g.Id : g.Name, DeviceIds = mine, Slider = 100 });
            rep.Queues.Add(g.Name);
            var content = Converted(srcKey);
            var dstKey = qid == Conductor.DefaultGroupId ? Conductor.LastQueueKey : Conductor.LastQueueKey + "." + qid;
            // Put the zone's saved queue under this queue's own key (the default queue keeps playback.lastQueue).
            if (dstKey != srcKey)
            {
                if (content != null) db.SetSetting(dstKey, content); else db.DeleteSetting(dstKey);
            }
        }

        // Write back converted saved queues that stayed under their own key (the default group, and zg:* groups that became queues).
        foreach (var (key, content) in rewritten)
        {
            var gid = key == Conductor.LastQueueKey ? Conductor.DefaultGroupId : key[(Conductor.LastQueueKey.Length + 1)..];
            if (queues.Any(q => q.Id == gid))
            {
                if (content != null) db.SetSetting(key, content); else db.DeleteSetting(key);
            }
        }

        // The Jukebox saved queue stays the Jukebox queue; only its songs are checked the same safe way.
        var jb = db.Setting(JukeboxKey);
        if (!string.IsNullOrWhiteSpace(jb)) { var c = matcher.Rewrite(jb, rep); if (c != null) db.SetSetting(JukeboxKey, c); }

        // Speakers that were in no zone in classic stay on no queue. If no zone had speakers, keep one empty Main Queue so there is always a queue.
        if (queues.Count == 0) queues.Add(new QueueDef { Id = Conductor.DefaultGroupId, Name = QueueService.DefaultQueueName, Slider = 100 });
        db.SetSetting(QueueService.StateKey, JsonSerializer.Serialize(queues));
        return rep;
    }

    /// <summary>Maps classic saved-queue songs onto this library without ever attaching a different song.</summary>
    sealed class SongMatcher
    {
        readonly Db _db;
        readonly Dictionary<long, string>? _classic;   // classic track id -> file path, from the original WavWiz database on this machine
        public bool ClassicFound => _classic != null;
        public string? ClassicPath { get; }
        readonly bool _sameLibrary;

        public SongMatcher(Db db, bool sameLibrary = false)
        {
            _db = db;
            if (sameLibrary) { _sameLibrary = true; ClassicPath = db.Path; _classic = new(); return; }
            foreach (var p in ClassicDbCandidates())
            {
                try
                {
                    if (!File.Exists(p)) continue;
                    if (SamePath(p, db.Path)) { _sameLibrary = true; ClassicPath = p; _classic = new(); break; }
                    var map = new Dictionary<long, string>();
                    using var c = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = p, Mode = SqliteOpenMode.ReadOnly }.ToString());
                    c.Open();
                    using var cmd = c.CreateCommand(); cmd.CommandText = "SELECT id, path FROM track";
                    using var r = cmd.ExecuteReader();
                    while (r.Read()) if (!r.IsDBNull(1)) map[r.GetInt64(0)] = r.GetString(1);
                    _classic = map; ClassicPath = p; break;
                }
                catch { /* unreadable or locked beyond waiting: treat as not found */ }
            }
        }

        static bool SamePath(string a, string b)
        {
            try { a = Path.GetFullPath(a); b = Path.GetFullPath(b); } catch { }
            return string.Equals(a, b, OperatingSystem.IsWindows() ? StringComparison.OrdinalIgnoreCase : StringComparison.Ordinal);
        }

        /// <summary>Where the original WavWiz keeps its data when installed beside Premium: Windows C:\ProgramData\WavWiz, Linux ~/.local/share/WavWiz-server.
        /// WAVWIZ_CLASSIC_DATA_DIR overrides it (classic installed with its own data folder).</summary>
        static IEnumerable<string> ClassicDbCandidates()
        {
            var env = Environment.GetEnvironmentVariable("WAVWIZ_CLASSIC_DATA_DIR");
            if (!string.IsNullOrWhiteSpace(env)) { yield return Path.Combine(env, "wavwiz.db"); yield break; }
            if (OperatingSystem.IsWindows())
                yield return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "WavWiz", "wavwiz.db");
            else
                yield return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "WavWiz-server", "wavwiz.db");
        }

        long? MapTrack(long oldId)
        {
            if (_sameLibrary)   // Premium is reading the very same database file: the ids are this library's own
                return _db.Scalar("SELECT id FROM track WHERE id=$i", ("$i", oldId)) is { } s ? System.Convert.ToInt64(s) : null;
            if (_classic != null && _classic.TryGetValue(oldId, out var path))
            {
                var hit = _db.Scalar("SELECT id FROM track WHERE path=$p", ("$p", path));
                if (hit == null && OperatingSystem.IsWindows()) hit = _db.Scalar("SELECT id FROM track WHERE path=$p COLLATE NOCASE", ("$p", path));
                return hit == null ? null : System.Convert.ToInt64(hit);
            }
            // No classic library to map through: the bare id says nothing about which song it was. Drop it rather than risk a different song.
            return null;
        }

        public string? Rewrite(string raw, Report rep)
        {
            JsonNode? node;
            try { node = JsonNode.Parse(raw); } catch { return raw; }
            if (node is not JsonObject obj || obj["items"] is not JsonArray items) return raw;
            var stations = _db.Query("SELECT id,url FROM radio_station", r => (Id: r.GetInt64(0), Url: r.IsDBNull(1) ? "" : r.GetString(1)));
            var newItems = new JsonArray();
            var posMap = new Dictionary<int, int>();
            int pos = 0;
            foreach (var it in items)
            {
                JsonObject? keep = null;
                if (it is JsonObject o)
                {
                    var kind = o["k"]?.GetValue<string>();
                    long? id = null;
                    try { if (o["id"] is JsonValue iv && iv.TryGetValue<long>(out var l)) id = l; } catch { }
                    string? u = null;
                    try { u = o["u"] is JsonValue uv && uv.TryGetValue<string>(out var us) ? us : null; } catch { }
                    if (kind == "track")
                    {
                        var mapped = id != null ? MapTrack(id.Value) : null;
                        if (mapped != null) { keep = (JsonObject)o.DeepClone(); keep["id"] = mapped.Value; rep.SongsKept++; }
                        else rep.SongsDropped++;
                    }
                    else if (kind == "radio")
                    {
                        if (id != null && stations.Any(s => s.Id == id.Value)) { keep = (JsonObject)o.DeepClone(); rep.RadioKept++; }
                        else if (!string.IsNullOrEmpty(u)) { keep = (JsonObject)o.DeepClone(); keep["id"] = null; rep.RadioKept++; }   // play by its URL
                        else if (id != null)
                        {
                            // station id no longer exists and the item has no URL: nothing safe to play
                        }
                    }
                    else if (kind == "remote") keep = (JsonObject)o.DeepClone();   // remote songs carry their own reference and tags
                    else keep = (JsonObject)o.DeepClone();
                }
                if (keep != null) { posMap[pos] = newItems.Count; newItems.Add(keep); }
                pos++;
            }
            int want = 0; try { want = obj["index"]?.GetValue<int>() ?? 0; } catch { }
            int newIdx = 0; bool found = false;
            for (int p = want; p < pos; p++) if (posMap.TryGetValue(p, out var ni)) { newIdx = ni; found = true; break; }
            if (!found) for (int p = Math.Min(want, pos) - 1; p >= 0; p--) if (posMap.TryGetValue(p, out var ni)) { newIdx = ni; found = true; break; }
            if (!posMap.ContainsKey(want)) obj["posMs"] = 0;
            obj["index"] = newIdx;
            foreach (var key in new[] { "played", "hist" })
                if (obj[key] is JsonArray arr)
                {
                    var na = new JsonArray();
                    foreach (var e in arr) { try { if (posMap.TryGetValue(e!.GetValue<int>(), out var ni)) na.Add(ni); } catch { } }
                    obj[key] = na;
                }
            obj["items"] = newItems;
            return obj.ToJsonString();
        }
    }
}
