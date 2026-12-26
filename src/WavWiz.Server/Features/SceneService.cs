using System.Text.Json;
using WavWiz.Server.Api;
namespace WavWiz.Server.Features;

/// <summary>One-tap scenes: named sets of per-device volume/on-off (Party, Night, …).</summary>
public sealed class SceneService
{
    private readonly Db _db;
    private readonly Zones.ZoneManager _zones;
    private readonly EventHub _ev;
    public SceneService(Db db, Zones.ZoneManager zones, EventHub ev) { _db = db; _zones = zones; _ev = ev; }
    /// <summary>0.3.6 K7: set by the host; scenes can load a speaker profile per device.</summary>
    public DeviceProfileService? Profiles;
    /// <summary>0.4.2: set by the host; used to save and re-apply which zones are linked.</summary>
    public Zones.ZoneLinks? Links;
    /// <summary>Phase 2: Queue-first recipe execution.</summary>
    public Zones.QueueService? Queues;

    public sealed class SceneRecipe
    {
        public string? SourceKind { get; set; }     // "radio" | "playlist" | "album" | "keep" | "stop"
        public long? SourceId { get; set; }
        public string? SourceName { get; set; }
        public List<long> ZoneIds { get; set; } = new();
        public List<long> DeviceIds { get; set; } = new();
        public Dictionary<string, double> Volumes { get; set; } = new();   // "z:<zoneId>" or "d:<deviceId>" -> 0..100
        public bool VolumeLock { get; set; }
        public bool ZoneLock { get; set; }
        public int FadeInSec { get; set; }
        public int SleepMin { get; set; }
        public string QueueMode { get; set; } = "main";   // "main" | "dedicated"
    }

    public SceneRecipe? GetRecipe(long id)
    {
        try
        {
            var raw = _db.Setting("scene.recipe." + id);
            return string.IsNullOrWhiteSpace(raw) ? null : JsonSerializer.Deserialize<SceneRecipe>(raw, new JsonSerializerOptions { PropertyNameCaseInsensitive = true });
        }
        catch { return null; }
    }

    public void SetRecipe(long id, SceneRecipe? recipe)
    {
        if (recipe == null) _db.DeleteSetting("scene.recipe." + id);
        else _db.SetSetting("scene.recipe." + id, JsonSerializer.Serialize(recipe));
    }

    public string BuildSummary(long id, SceneRecipe? r = null)
    {
        r ??= GetRecipe(id);
        var groupsById = _zones.Groups().ToDictionary(g => g.Id);
        var devsById = _zones.Zones().ToDictionary(z => z.Id);
        if (r != null)
        {
            var parts = new List<string>();
            if (!string.IsNullOrWhiteSpace(r.SourceName)) parts.Add(r.SourceName!);
            else if (r.SourceKind == "stop") parts.Add("Stop all");
            var targets = new List<string>();
            foreach (var zid in r.ZoneIds)
            {
                if (!groupsById.TryGetValue(zid, out var g)) continue;
                var vol = r.Volumes.TryGetValue("z:" + zid, out var zv) ? $" ({Math.Round(zv)}%)" : "";
                targets.Add(g.Name + vol);
            }
            if (targets.Count == 0)
            {
                foreach (var did in r.DeviceIds)
                {
                    if (!devsById.TryGetValue(did, out var d)) continue;
                    var vol = r.Volumes.TryGetValue("d:" + did, out var dv) ? $" ({Math.Round(dv)}%)" : "";
                    targets.Add(d.Name + vol);
                }
            }
            if (targets.Count > 0) parts.Add(string.Join(", ", targets));
            if (parts.Count > 0) return string.Join(" · ", parts);
        }
        var ms = _db.Query("SELECT device_id,volume,enabled FROM scene_member WHERE scene_id=$s", m => (m.GetInt64(0), m.GetDouble(1), m.GetInt32(2) != 0), ("$s", id));
        var on = ms.Where(m => m.Item3 && devsById.ContainsKey(m.Item1)).Select(m => $"{devsById[m.Item1].Name} ({Math.Round(m.Item2)}%)").ToList();
        return on.Count > 0 ? string.Join(", ", on) : "No speakers selected";
    }

    /// <summary>0.4.2: the zone layout of right now: each zone's speakers, and the sets of zones that play the same music.</summary>
    public string LayoutJson()
    {
        var gs = _zones.Groups().OrderBy(g => g.Id).ToList();
        var sets = new List<List<long>>(); if (Links != null) foreach (var grp in gs.GroupBy(g => Links.PlaybackId(g.Id)).Where(x => x.Count() > 1)) sets.Add(grp.Select(g => g.Id).ToList());
        return JsonSerializer.Serialize(new { v = 1, zones = gs.Select(g => new { id = g.Id, name = g.Name, deviceIds = g.DeviceIds }), links = sets });
    }
    /// <summary>0.4.2: put the speakers back in their zones and re-link the zones, as the scene saved them. A zone or speaker that no longer exists is skipped.</summary>
    private void ApplyLayout(string json)
    {
        try
        {
            using var d = JsonDocument.Parse(json); var root = d.RootElement;
            var have = _zones.Groups().ToDictionary(g => g.Id); var devs = _zones.Zones().Select(z => z.Id).ToHashSet();
            if (root.TryGetProperty("zones", out var zs))
                foreach (var z in zs.EnumerateArray())
                {
                    var id = z.GetProperty("id").GetInt64(); if (!have.ContainsKey(id)) continue;
                    var ids = z.GetProperty("deviceIds").EnumerateArray().Select(e => e.GetInt64()).Where(devs.Contains).ToList();
                    _zones.UpdateGroup(id, null, ids);
                }
            if (Links != null && root.TryGetProperty("links", out var ls))
            {
                var sets = ls.EnumerateArray().Select(a => a.EnumerateArray().Select(e => e.GetInt64()).Where(have.ContainsKey).ToList()).Where(a => a.Count > 0).ToList();
                foreach (var id in sets.SelectMany(x => x)) Links.SplitOff(id);
                foreach (var set in sets) foreach (var other in set.Skip(1)) Links.Link(other, set[0]);
            }
        }
        catch { /* a layout that cannot be read never stops the scene */ }
    }
    public string? Layout(long id) => _db.Scalar("SELECT layout FROM scene WHERE id=$i", ("$i", id)) as string;

    /// <summary>0.3.0: the scene whose members match the current setup (on/off and volume within 1), or null.</summary>
    public long? ActiveSceneId()
    {
        var zones = _zones.Zones().ToDictionary(z => z.Id);
        foreach (var id in _db.Query("SELECT id FROM scene ORDER BY id", r => r.GetInt64(0)))
        {
            var ms = _db.Query("SELECT device_id,volume,enabled FROM scene_member WHERE scene_id=$s", m => (m.GetInt64(0), m.GetDouble(1), m.GetInt32(2) != 0), ("$s", id));
            if (ms.Count > 0 && ms.All(m => zones.TryGetValue(m.Item1, out var z) && z.Enabled == m.Item3 && (!m.Item3 || Math.Abs(z.Volume - m.Item2) <= 1))) return id;
        }
        return null;
    }

    public object List() { EnsureBuiltins(); var act = ActiveSceneId(); return ListRows(act); }
    private object ListRows(long? act)
    {
        var bi = BuiltinMap();
        var rows = _db.Query("SELECT id,name,icon,created_at,updated_at,layout FROM scene ORDER BY name COLLATE NOCASE",
        r => new { active = r.GetInt64(0) == act, id = r.GetInt64(0), name = r.GetString(1), icon = r.IsDBNull(2) ? null : r.GetString(2), createdAt = r.GetString(3), updatedAt = r.GetString(4),
            hasLayout = !r.IsDBNull(5), layout = r.IsDBNull(5) ? null : (object?)JsonSerializer.Deserialize<JsonElement>(r.GetString(5)),
            recipe = GetRecipe(r.GetInt64(0)), summary = BuildSummary(r.GetInt64(0)),
            members = _db.Query("SELECT device_id,volume,enabled,profile_id FROM scene_member WHERE scene_id=$s", m => new { deviceId = m.GetInt64(0), volume = m.GetDouble(1), enabled = m.GetInt32(2) != 0, profileId = m.IsDBNull(3) ? (long?)null : m.GetInt64(3) }, ("$s", r.GetInt64(0))),
            builtin = bi.TryGetValue(r.GetInt64(0), out var bk) ? bk : null }).ToList();
        // HWMP-167: built-in scenes (Everywhere, then All off) come first; the others keep their name order.
        int Rank(long id) { var b = bi.TryGetValue(id, out var v) ? v : null; return b == "everywhere" ? 0 : b == "alloff" ? 1 : 2; }
        return rows.Select((r, n) => (r, n)).OrderBy(x => Rank(x.r.id)).ThenBy(x => x.n).Select(x => x.r).ToList();
    }

    public (long Id, string? Err) Create(string? name, string? icon, IEnumerable<(long DeviceId, double Volume, bool Enabled, long? ProfileId)>? members)
    {
        name = (name ?? "").Trim(); if (name.Length is 0 or > 60) return (0, "name must be 1-60 characters");
        var now = DateTimeOffset.UtcNow.ToString("O");
        var id = _db.Insert("INSERT INTO scene(name,icon,created_at,updated_at) VALUES($n,$i,$t,$t)", ("$n", name), ("$i", icon), ("$t", now));
        if (members != null) foreach (var m in members)
            _db.Exec("INSERT INTO scene_member(scene_id,device_id,volume,enabled,profile_id) VALUES($s,$d,$v,$e,$p)", ("$s", id), ("$d", m.DeviceId), ("$v", Math.Clamp(m.Volume, 0, 100)), ("$e", m.Enabled ? 1 : 0), ("$p", m.ProfileId is long pr && (Profiles?.Exists(pr) ?? false) ? pr : null));
        _db.Exec("UPDATE scene SET layout=$l WHERE id=$i", ("$l", LayoutJson()), ("$i", id));      // 0.4.2: every new scene remembers the zone layout
        _ev.Publish("scenes"); return (id, null);
    }

    public string? Update(long id, string? name, string? icon, IEnumerable<(long DeviceId, double Volume, bool Enabled, long? ProfileId)>? members)
    {
        if (Convert.ToInt32(_db.Scalar("SELECT COUNT(*) FROM scene WHERE id=$i", ("$i", id))) == 0) return "scene not found";
        if (name != null) { name = name.Trim(); if (name.Length is 0 or > 60) return "name must be 1-60 characters"; _db.Exec("UPDATE scene SET name=$n WHERE id=$i", ("$n", name), ("$i", id)); }
        if (icon != null) _db.Exec("UPDATE scene SET icon=$n WHERE id=$i", ("$n", icon), ("$i", id));
        if (members != null)
        {
            _db.Exec("DELETE FROM scene_member WHERE scene_id=$s", ("$s", id));
            foreach (var m in members)
                _db.Exec("INSERT INTO scene_member(scene_id,device_id,volume,enabled,profile_id) VALUES($s,$d,$v,$e,$p)", ("$s", id), ("$d", m.DeviceId), ("$v", Math.Clamp(m.Volume, 0, 100)), ("$e", m.Enabled ? 1 : 0), ("$p", m.ProfileId is long pr && (Profiles?.Exists(pr) ?? false) ? pr : null));
        }
        _db.Exec("UPDATE scene SET updated_at=$t WHERE id=$i", ("$t", DateTimeOffset.UtcNow.ToString("O")), ("$i", id));
        _ev.Publish("scenes"); return null;
    }

    public string? Delete(long id) { _db.DeleteSetting("scene.recipe." + id); _db.Exec("DELETE FROM scene_member WHERE scene_id=$i", ("$i", id)); _db.Exec("DELETE FROM scene WHERE id=$i", ("$i", id)); _ev.Publish("scenes"); return null; }

    public string? Apply(long id)
    {
        var members = _db.Query("SELECT device_id,volume,enabled,profile_id FROM scene_member WHERE scene_id=$s", r => (r.GetInt64(0), r.GetDouble(1), r.GetInt32(2) != 0, r.IsDBNull(3) ? (long?)null : r.GetInt64(3)), ("$s", id));
        if (members.Count == 0 && Convert.ToInt32(_db.Scalar("SELECT COUNT(*) FROM scene WHERE id=$i", ("$i", id))) == 0) return "scene not found";
        var recipe = GetRecipe(id);
        if (recipe != null && Queues != null)
        {
            if (string.Equals(recipe.SourceKind, "stop", StringComparison.OrdinalIgnoreCase)) { Queues.PauseAll(); _ev.Publish("scenes"); return null; }
            var qid = Playback.Conductor.DefaultGroupId;
            if (string.Equals(recipe.QueueMode, "dedicated", StringComparison.OrdinalIgnoreCase))
            {
                var name = _db.Scalar("SELECT name FROM scene WHERE id=$i", ("$i", id)) as string ?? "Scene";
                var (created, err, _) = Queues.CreateQueue(name, recipe.ZoneIds, recipe.DeviceIds, locked: recipe.ZoneLock);
                if (err != null) return err;
                if (created != null) qid = created.Id;
            }
            else
            {
                foreach (var zid in recipe.ZoneIds) { var (_, err, _) = Queues.AssignZone(qid, zid, true); if (err != null) return err; }
                foreach (var did in recipe.DeviceIds) { var (_, err, _) = Queues.AssignSpeaker(qid, did, true); if (err != null) return err; }
            }
            foreach (var kv in recipe.Volumes)
            {
                if (kv.Key.StartsWith("z:") && long.TryParse(kv.Key.AsSpan(2), out var zid)) Queues.SetZoneVolume(zid, kv.Value);
                else if (kv.Key.StartsWith("d:") && long.TryParse(kv.Key.AsSpan(2), out var did)) _zones.Patch(did, null, kv.Value, null, true);
            }
            foreach (var zid in recipe.ZoneIds)
            {
                if (recipe.VolumeLock) Queues.SetZoneVolumeLock(zid, true);
                if (recipe.ZoneLock) Queues.SetZoneLock(zid, true);
            }
            if (recipe.VolumeLock) Queues.SetQueueVolumeLock(qid, true);
            _ev.Publish("zones"); _ev.Publish("scenes"); return null;
        }
        var lay = Layout(id); if (lay != null) ApplyLayout(lay);      // 0.4.2: regroup first, then volumes and on/off
        foreach (var (dev, vol, en, prof) in members)
        {
            // K7: the device's profile first (without its own volume), then the scene's on/off and volume - zone volume still scales and the cap is still enforced by Patch
            if (en && prof is long pr && Profiles != null) { try { Profiles.Apply(pr, dev, withVolume: false, withCap: false); } catch { /* a profile that cannot load never stops the scene */ } }
            _zones.Patch(dev, null, vol, null, en);
        }
        _ev.Publish("zones"); _ev.Publish("scenes"); return null;
    }

    /// <summary>Snapshot the current device volumes/on-off into a new or existing scene.</summary>
    public (long Id, string? Err) Capture(string? name, long? existingId)
    {
        var zones = _zones.Zones();
        var keep = existingId is long ex0 ? _db.Query("SELECT device_id,profile_id FROM scene_member WHERE scene_id=$s AND profile_id IS NOT NULL", r => (r.GetInt64(0), r.GetInt64(1)), ("$s", ex0)).ToDictionary(x => x.Item1, x => x.Item2) : new();
        var members = zones.Select(z => (z.Id, z.Volume, z.Enabled, keep.TryGetValue(z.Id, out var kp) ? (long?)kp : null));
        if (existingId is long eid) { var err = Update(eid, name, null, members); if (err == null) _db.Exec("UPDATE scene SET layout=$l WHERE id=$i", ("$l", LayoutJson()), ("$i", eid)); return (eid, err); }
        var made = Create(name ?? "Scene", null, members); if (made.Err == null) _db.Exec("UPDATE scene SET layout=$l WHERE id=$i", ("$l", LayoutJson()), ("$i", made.Id)); return made;
    }

    // ---------------- HWMP-167: built-in scenes "Everywhere" and "All off" ----------------
    // Seeded ONCE per database (setting scenes.builtin.seeded). A built-in scene the user deletes stays deleted: the seed never runs again.
    // If no speakers are known yet at the seed, the scenes are created empty and filled ONCE, the first time speakers exist
    // (setting scenes.builtin.filled). After that, speakers are never added automatically, so later edits are never fought.
    public const double BuiltinVolume = 30;
    private const string SeedKey = "scenes.builtin.seeded", FillKey = "scenes.builtin.filled";
    private static bool Truthy(string? v) => v != null && v.Trim('"').Equals("true", StringComparison.OrdinalIgnoreCase);

    /// <summary>Scene id -> "everywhere" | "alloff" for the built-in scenes that still exist.</summary>
    public Dictionary<long, string> BuiltinMap()
    {
        var map = new Dictionary<long, string>();
        foreach (var key in new[] { "everywhere", "alloff" })
            if (long.TryParse((_db.Setting("scenes.builtin." + key) ?? "").Trim('"'), out var id) && Convert.ToInt32(_db.Scalar("SELECT COUNT(*) FROM scene WHERE id=$i", ("$i", id))) > 0) map[id] = key;
        return map;
    }

    private readonly object _bl = new();
    public void EnsureBuiltins()
    {
        lock (_bl)
        {
            try
            {
                var devs = _zones.Zones().Select(z => z.Id).ToList();
                if (!Truthy(_db.Setting(SeedKey)))
                {
                    foreach (var (key, name, icon, on) in new[] { ("everywhere", "Everywhere", "🏠", true), ("alloff", "All off", "🌙", false) })
                    {
                        // a scene the user already named "Everywhere" / "All off" becomes the built-in one (left as they made it)
                        var existing = _db.Scalar("SELECT id FROM scene WHERE name=$n COLLATE NOCASE ORDER BY id LIMIT 1", ("$n", name));
                        long id;
                        if (existing != null) id = Convert.ToInt64(existing);
                        else
                        {
                            var now = DateTimeOffset.UtcNow.ToString("O");
                            id = _db.Insert("INSERT INTO scene(name,icon,created_at,updated_at,layout) VALUES($n,$i,$t,$t,NULL)", ("$n", name), ("$i", icon), ("$t", now));
                            foreach (var d in devs) _db.Exec("INSERT INTO scene_member(scene_id,device_id,volume,enabled) VALUES($s,$d,$v,$e)", ("$s", id), ("$d", d), ("$v", BuiltinVolume), ("$e", on ? 1 : 0));
                        }
                        _db.SetSetting("scenes.builtin." + key, id.ToString());
                    }
                    _db.SetSetting(SeedKey, "true");
                    if (devs.Count > 0) _db.SetSetting(FillKey, "true");
                    _ev.Publish("scenes");
                    return;
                }
                if (Truthy(_db.Setting(FillKey)) || devs.Count == 0) return;
                foreach (var (id, key) in BuiltinMap())
                {
                    if (Convert.ToInt32(_db.Scalar("SELECT COUNT(*) FROM scene_member WHERE scene_id=$s", ("$s", id))) > 0) continue;
                    foreach (var d in devs) _db.Exec("INSERT OR IGNORE INTO scene_member(scene_id,device_id,volume,enabled) VALUES($s,$d,$v,$e)", ("$s", id), ("$d", d), ("$v", BuiltinVolume), ("$e", key == "everywhere" ? 1 : 0));
                }
                _db.SetSetting(FillKey, "true");
                _ev.Publish("scenes");
            }
            catch { /* built-ins are a convenience: never break the scenes list */ }
        }
    }

    /// <summary>HWMP-167: the speakers a scene is about (its members; recipe scenes: the recipe's speakers and the speakers of its zones).</summary>
    public List<long> SceneSpeakerIds(long id)
    {
        var ids = new List<long>();
        var r = GetRecipe(id);
        if (r != null && (r.ZoneIds.Count > 0 || r.DeviceIds.Count > 0))
        {
            var groups = _zones.Groups().ToDictionary(g => g.Id);
            foreach (var d in r.DeviceIds) if (!ids.Contains(d)) ids.Add(d);
            foreach (var z in r.ZoneIds) if (groups.TryGetValue(z, out var g)) foreach (var d in g.DeviceIds) if (!ids.Contains(d)) ids.Add(d);
            return ids;
        }
        return _db.Query("SELECT device_id FROM scene_member WHERE scene_id=$s", m => m.GetInt64(0), ("$s", id));
    }

    /// <summary>HWMP-167: apply a scene from a schedule or a scene alarm: only the scene's own speakers change (on/off, volume, profile).
    /// Speakers that are not in the scene keep what they have, and the zone layout is left alone, so a later scene overrides only its members.</summary>
    public string? ApplyMembers(long id)
    {
        var members = _db.Query("SELECT device_id,volume,enabled,profile_id FROM scene_member WHERE scene_id=$s", r => (r.GetInt64(0), r.GetDouble(1), r.GetInt32(2) != 0, r.IsDBNull(3) ? (long?)null : r.GetInt64(3)), ("$s", id));
        if (members.Count == 0 && Convert.ToInt32(_db.Scalar("SELECT COUNT(*) FROM scene WHERE id=$i", ("$i", id))) == 0) return "scene not found";
        var recipe = GetRecipe(id);
        if (recipe != null && (recipe.ZoneIds.Count > 0 || recipe.DeviceIds.Count > 0))
        {
            var known = _zones.Zones().Select(z => z.Id).ToHashSet();
            foreach (var d in SceneSpeakerIds(id))
            {
                if (!known.Contains(d)) continue;
                double? v = recipe.Volumes.TryGetValue("d:" + d, out var dv) ? dv : null;
                if (v == null) foreach (var z in recipe.ZoneIds) if (recipe.Volumes.TryGetValue("z:" + z, out var zv) && _zones.Groups().Any(g => g.Id == z && g.DeviceIds.Contains(d))) { v = zv; break; }
                _zones.Patch(d, null, v, null, true);
            }
            _ev.Publish("zones"); _ev.Publish("scenes"); return null;
        }
        foreach (var (dev, vol, en, prof) in members)
        {
            if (en && prof is long pr && Profiles != null) { try { Profiles.Apply(pr, dev, withVolume: false, withCap: false); } catch { } }
            _zones.Patch(dev, null, vol, null, en);
        }
        _ev.Publish("zones"); _ev.Publish("scenes"); return null;
    }
}
