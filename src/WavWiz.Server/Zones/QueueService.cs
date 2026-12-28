using System.Text.Json;
using WavWiz.Server.Api;
using WavWiz.Server.Playback;
namespace WavWiz.Server.Zones;

/// <summary>Phase 2: simplified per-speaker volume + Volume Lock math (pure, unit-tested).
/// Each speaker has one straightforward 0-100 volume. When Volume Lock is ON, each speaker's
/// current volume becomes its 100% ceiling: slider 100 = every speaker at its locked ceiling
/// (never louder), and lower percentages scale proportionally. Turning Volume Lock OFF removes
/// the ceiling so speakers scale freely up to 100%.</summary>
public static class VolumeLockMath
{
    public static Dictionary<long, double> CaptureCeilings(IEnumerable<(long Id, double Volume)> speakers)
        => speakers.ToDictionary(s => s.Id, s => Math.Clamp(Math.Round(s.Volume), 0, 100));

    public static double LockedTarget(double ceiling, double slider)
    {
        var c = Math.Clamp(ceiling, 0, 100);
        var s = Math.Clamp(slider, 0, 100);
        return Math.Clamp(Math.Round(c * s / 100.0, MidpointRounding.AwayFromZero), 0, c);
    }

    public static double UnlockedTarget(double current, double currentMax, double targetSlider)
    {
        var t = Math.Clamp(targetSlider, 0, 100);
        if (currentMax <= 0.01) return Math.Round(t, MidpointRounding.AwayFromZero);
        return Math.Clamp(Math.Round(current * (t / currentMax), MidpointRounding.AwayFromZero), 0, 100);
    }

    public static double UnlockedSlider(IReadOnlyList<double> levels)
        => levels.Count == 0 ? 0 : Math.Clamp(Math.Round(levels.Max(), MidpointRounding.AwayFromZero), 0, 100);
}

public sealed class QueueDef
{
    public string Id { get; set; } = Conductor.DefaultGroupId;
    public string Name { get; set; } = "Main Queue";
    public bool IsJukebox { get; set; }
    public bool Locked { get; set; }
    public bool VolumeLock { get; set; }
    public double Slider { get; set; } = 100;
    public Dictionary<long, double> LockedBase { get; set; } = new();
    public List<long> DeviceIds { get; set; } = new();
}

public sealed class VolumeLockState
{
    public bool Locked { get; set; }
    public double Slider { get; set; } = 100;
    public Dictionary<long, double> Ceilings { get; set; } = new();
}

/// <summary>Per-speaker Volume Lock state (setting "spkvollock.{deviceId}"). When Locked is true,
/// neither the speaker's own slider nor any Zone / Queue master slider may raise it above Ceiling.</summary>
public sealed class SpeakerVolumeLockState
{
    public bool Locked { get; set; }
    public double Ceiling { get; set; } = 100;
}

public sealed record QueueDto(
    string Id, string Name, bool IsDefault, bool IsJukebox, bool Locked,
    bool VolumeLock, double Volume, List<long> DeviceIds, List<long> ZoneIds,
    string State, bool Playing, int TrackCount, string? NowTitle, string? NowArtist, bool Live);

public sealed record ZoneAssignmentDto(
    long Id, string Name, List<long> DeviceIds, int TotalSpeakers, int AssignedSpeakers,
    string? QueueId, string? QueueName, bool ZoneLock, bool LockedByOther, string? LockedBy,
    bool VolumeLock, double Volume);

public sealed record SpeakerAssignmentDto(
    long Id, string Name, string PlayerId, double Volume, bool Muted, bool Connected, bool Enabled,
    string? QueueId, string? QueueName, bool Locked, string? LockedBy, double? VolumeCeiling = null);

public sealed record QueueStateDto(
    List<QueueDto> Queues, List<ZoneAssignmentDto> Zones, List<SpeakerAssignmentDto> Speakers);

/// <summary>Phase 2: Queue-first playback coordinator.
/// Queues are independent playback streams backed by Conductors in <see cref="ConductorRegistry"/>.
/// Zones are reusable speaker groups; checking a Zone or Speaker onto a Queue routes every
/// member speaker directly to that Queue's Conductor (no master/follower linking).
/// Unchecking the last speaker pauses the Queue without clearing its radio station or tracks.</summary>
public sealed class QueueService
{
    public const string StateKey = "queues.v2";
    public const string DefaultQueueName = "Main Queue";
    public const string JukeboxQueueId = "jukebox";
    /// <summary>HWMP-132: device ids the running Jukebox borrowed onto its own conductor (JukeboxService.Speakers).</summary>
    public Func<IEnumerable<long>>? JukeboxSpeakers { get; set; }

    private readonly Db _db;
    private readonly ZoneManager _zm;
    private readonly ConductorRegistry _reg;
    private readonly EventHub _ev;
    private readonly object _l = new();
    private List<QueueDef>? _cache;

    public QueueService(Db db, ZoneManager zm, ConductorRegistry reg, EventHub ev)
    {
        _db = db; _zm = zm; _reg = reg; _ev = ev;
    }

    // ---------------- persistence ----------------
    private List<QueueDef> LoadLocked()
    {
        if (_cache != null) { PruneRemovedLocked(); return _cache; }   // HWMP-151
        List<QueueDef>? list = null;
        try
        {
            var raw = _db.Setting(StateKey);
            if (!string.IsNullOrWhiteSpace(raw))
                list = JsonSerializer.Deserialize<List<QueueDef>>(raw);
        }
        catch { list = null; }

        if (list == null || list.Count == 0)
        {
            // Migration-safe bootstrap: create primary House Queue with currently grouped/enabled speakers
            var grouped = _zm.Groups().SelectMany(g => g.DeviceIds).Distinct().ToList();
            if (grouped.Count == 0)
                grouped = _zm.Zones().Where(z => z.Enabled).Select(z => z.Id).ToList();
            list = new List<QueueDef>
            {
                new() { Id = Conductor.DefaultGroupId, Name = DefaultQueueName, DeviceIds = grouped, Slider = 100 }
            };
        }

        // HWMP-122 (Trevor, Dec 20 2026): the Main Queue can be closed while another queue exists, so it is no longer put back on every load.
        // It only comes back when it is closed and no other queue is left, so there is always at least one queue.
        if (!list.Any(q => q.Id == Conductor.DefaultGroupId) && list.Count == 0)
            list.Insert(0, new QueueDef { Id = Conductor.DefaultGroupId, Name = DefaultQueueName, Slider = 100 });

        // 0.1.9 live test: the default queue used to be called "House Queue"; Trevor asked for "Main Queue".
        var def = list.FirstOrDefault(q => q.Id == Conductor.DefaultGroupId);
        if (def != null && (string.IsNullOrWhiteSpace(def.Name) || def.Name == "House Queue")) def.Name = DefaultQueueName;

        foreach (var q in list)
        {
            q.DeviceIds ??= new();
            q.LockedBase ??= new();
            if (q.Id != Conductor.DefaultGroupId) _reg.Ensure(q.Id, q.Name);
        }
        _cache = list;
        PruneRemovedLocked();
        return _cache;
    }

    /// <summary>HWMP-151 (Trevor, Dec 22 2026): forgetting a speaker deleted its zone row but left its id saved on every queue it was checked onto.
    /// The Speakers sheet then counted it ("1 of 4 speakers") while no checkbox was ticked, and it could not be unchecked because the speaker
    /// no longer exists. Drop ids whose zone row is gone from every queue. Only the zone table decides: an offline speaker still has its row,
    /// so it stays assigned. Runs on every load/read, which also cleans queues saved by older versions, and right after a speaker is forgotten.</summary>
    private void PruneRemovedLocked()
    {
        if (_cache == null) return;
        HashSet<long> existing;
        try { existing = _db.Query("SELECT id FROM zone", r => r.GetInt64(0)).ToHashSet(); }
        catch { return; }   // can't read the speaker list: leave the saved queues alone
        bool changed = false;
        foreach (var q in _cache)
        {
            if (q.DeviceIds.RemoveAll(id => !existing.Contains(id)) > 0) changed = true;
            foreach (var id in q.LockedBase.Keys.Where(id => !existing.Contains(id)).ToList()) q.LockedBase.Remove(id);
        }
        if (changed) SaveLocked();
    }

    /// <summary>HWMP-175: after any backup import, drop the in-memory queue list (it may still hold
    /// queues from before the import) and reload queues.v2, then put every saved queue back into its conductor, paused. Conductors that
    /// already held a queue would otherwise keep the old one and save it back over the imported data.</summary>
    public void ReloadAfterImport()
    {
        List<QueueDef> defs;
        lock (_l)
        {
            _cache = null;
            defs = LoadLocked().Select(q => new QueueDef { Id = q.Id, Name = q.Name, DeviceIds = q.DeviceIds.ToList() }).ToList();
        }
        foreach (var q in defs) if (q.Id != Conductor.DefaultGroupId) _reg.Ensure(q.Id, q.Name);
        var ids = defs.Select(q => q.Id).ToHashSet();
        ids.Add(Conductor.DefaultGroupId);
        ids.Add(JukeboxQueueId);
        foreach (var c in _reg.Live())
        {
            try
            {
                c.Stop();
                var key = c.GroupId == Conductor.DefaultGroupId ? Conductor.LastQueueKey : Conductor.LastQueueKey + "." + c.GroupId;
                var raw = ids.Contains(c.GroupId) ? _db.Setting(key) : null;
                if (string.IsNullOrWhiteSpace(raw) || c.RestoreSnapshot(raw, "Restored from the imported backup, paused.") == 0) c.Clear();
                if (c.State == PlayState.Playing) c.Pause();
            }
            catch { }
        }
        ApplyRouting();
        _ev.Publish("zones"); _ev.Publish("queue"); _ev.Publish("now");
    }

    /// <summary>HWMP-151: called when a speaker is forgotten, so its id leaves every queue at once (before a new speaker could reuse the id).</summary>
    public void SpeakerRemoved()
    {
        lock (_l) { LoadLocked(); PruneRemovedLocked(); }
    }

    private void SaveLocked()
    {
        if (_cache == null) return;
        try { _db.SetSetting(StateKey, JsonSerializer.Serialize(_cache)); } catch { }
    }

    // ---------------- Zone Lock & Zone Volume Lock ----------------
    public bool ZoneLockOf(long zoneGroupId) => _db.Setting("zonelock." + zoneGroupId) == "true";

    public string? SetZoneLock(long zoneGroupId, bool locked)
    {
        if (!_zm.Groups().Any(g => g.Id == zoneGroupId)) return "zone not found";
        _db.SetSetting("zonelock." + zoneGroupId, locked ? "true" : "false");
        _ev.Publish("zones");
        return null;
    }

    public VolumeLockState ZoneVolumeLockOf(long zoneGroupId)
    {
        try
        {
            var raw = _db.Setting("zvollock." + zoneGroupId);
            if (!string.IsNullOrWhiteSpace(raw))
                return JsonSerializer.Deserialize<VolumeLockState>(raw) ?? new();
        }
        catch { }
        return new();
    }

    private void SaveZoneVolumeLock(long zoneGroupId, VolumeLockState st)
        => _db.SetSetting("zvollock." + zoneGroupId, JsonSerializer.Serialize(st));

    public (double Slider, string? Error) SetZoneVolumeLock(long zoneGroupId, bool locked)
    {
        var grp = _zm.Groups().FirstOrDefault(g => g.Id == zoneGroupId);
        if (grp == null) return (0, "zone not found");
        var devs = _zm.Zones().Where(z => grp.DeviceIds.Contains(z.Id)).ToList();
        var st = ZoneVolumeLockOf(zoneGroupId);
        st.Locked = locked;
        if (locked)
        {
            st.Ceilings = VolumeLockMath.CaptureCeilings(devs.Select(d => (d.Id, d.Volume)));
            st.Slider = 100;
        }
        else
        {
            st.Ceilings.Clear();
            st.Slider = VolumeLockMath.UnlockedSlider(devs.Select(d => d.Volume).ToList());
        }
        SaveZoneVolumeLock(zoneGroupId, st);
        _ev.Publish("zones");
        return (st.Slider, null);
    }

    // ---------------- Per-Speaker Volume Lock ----------------
    /// <summary>Dec 27 2026 (Trevor): the older per-speaker Max volume (setting "volcap.{id}") is no longer shown anywhere in Devices,
    /// yet a locked one still held the speaker down (WavWiz Server stayed at 75 % while its Volume Lock was off). Move each locked older
    /// Max volume onto the visible per-speaker Volume Lock, then unlock the older setting so it cannot limit the speaker unseen.
    /// New lock off: it turns on at the older cap. New lock already on: it keeps the lower of the two limits.
    /// The saved volume is not rescaled: unlocking the older max only stops it scaling, the speaker keeps the level it plays at.
    /// Zone caps ("gvolcap.{group}") are a separate, visible zone limit and are not touched. Runs once per start; a second run finds nothing locked.</summary>
    public int MigrateOldSpeakerCaps()
    {
        int moved = 0;
        foreach (var id in _db.Query("SELECT id FROM zone", r => r.GetInt64(0)).ToList())
        {
            var old = _zm.VolCapOf(id);
            if (!old.Locked || old.Cap is not double oc || !double.IsFinite(oc)) continue;
            // A locked older max of 0 % was already ignored (it pinned speakers at 0), and 100 % limits nothing: just unlock those.
            if (oc > 0 && oc < 100)
            {
                double cap = Math.Clamp(Math.Round(oc, MidpointRounding.AwayFromZero), 1, 99);
                var cur = SpeakerVolumeLockOf(id);
                if (cur.Locked) cap = Math.Min(cap, Math.Clamp(Math.Round(cur.Ceiling, MidpointRounding.AwayFromZero), 0, 100));
                _db.SetSetting("spkvollock." + id, JsonSerializer.Serialize(new SpeakerVolumeLockState { Locked = true, Ceiling = cap }));
                var vol = _db.Scalar("SELECT volume FROM zone WHERE id=$i", ("$i", id));
                if (vol != null && Convert.ToDouble(vol) > cap) _db.Exec("UPDATE zone SET volume=$v WHERE id=$i", ("$v", cap), ("$i", id));
                moved++;
            }
            _db.SetSetting("volcap." + id, JsonSerializer.Serialize(new VolumeCap(old.Cap, false)));
        }
        return moved;
    }

    public SpeakerVolumeLockState SpeakerVolumeLockOf(long deviceId)
    {
        try
        {
            var raw = _db.Setting("spkvollock." + deviceId);
            if (!string.IsNullOrWhiteSpace(raw))
                return JsonSerializer.Deserialize<SpeakerVolumeLockState>(raw) ?? new();
        }
        catch { }
        return new();
    }

    public (bool Locked, double? Ceiling, string? Error) SetSpeakerVolumeLock(long deviceId, bool locked, double? ceiling = null)
    {
        var dev = _zm.Zones().FirstOrDefault(z => z.Id == deviceId);
        if (dev == null) return (false, null, "speaker not found");
        if (locked)
        {
            var c = Math.Clamp(Math.Round(ceiling ?? dev.Volume, MidpointRounding.AwayFromZero), 0, 100);
            _db.SetSetting("spkvollock." + deviceId, JsonSerializer.Serialize(new SpeakerVolumeLockState { Locked = true, Ceiling = c }));
            if (dev.Volume > c) _zm.Patch(deviceId, null, c, null, null);
            _ev.Publish("zones");
            return (true, c, null);
        }
        else
        {
            _db.SetSetting("spkvollock." + deviceId, JsonSerializer.Serialize(new SpeakerVolumeLockState { Locked = false, Ceiling = 100 }));
            _ev.Publish("zones");
            return (false, null, null);
        }
    }

    /// <summary>Linked master slider for a Zone: moves member speakers proportionally while preserving relative balance
    /// and respecting each speaker's individual Volume Lock ceiling.</summary>
    public (double Slider, string? Error) SetZoneVolume(long zoneGroupId, double slider)
    {
        if (!double.IsFinite(slider)) return (0, "level must be 0-100");
        slider = Math.Clamp(Math.Round(slider, MidpointRounding.AwayFromZero), 0, 100);
        var grp = _zm.Groups().FirstOrDefault(g => g.Id == zoneGroupId);
        if (grp == null) return (0, "zone not found");
        var devs = _zm.Zones().Where(z => grp.DeviceIds.Contains(z.Id)).ToList();
        if (devs.Count == 0) return (slider, null);

        var curMax = VolumeLockMath.UnlockedSlider(devs.Select(d => d.Volume).ToList());
        foreach (var d in devs)
        {
            var target = VolumeLockMath.UnlockedTarget(d.Volume, curMax, slider);
            if (VolumeCeilingOf(d.Id) is double ceil && target > ceil) target = ceil;
            _zm.Patch(d.Id, null, target, null, null);
        }
        _ev.Publish("zones");
        return (VolumeLockMath.UnlockedSlider(_zm.Zones().Where(z => grp.DeviceIds.Contains(z.Id)).Select(d => d.Volume).ToList()), null);
    }

    // ---------------- Queue Volume Lock ----------------
    public (double Slider, string? Error, int Status) SetQueueVolumeLock(string queueId, bool locked)
    {
        lock (_l)
        {
            var q = LoadLocked().FirstOrDefault(x => x.Id == queueId);
            if (q == null) return (0, "queue not found", 404);
            var devs = _zm.Zones().Where(z => q.DeviceIds.Contains(z.Id)).ToList();
            q.VolumeLock = locked;
            if (locked)
            {
                q.LockedBase = VolumeLockMath.CaptureCeilings(devs.Select(d => (d.Id, d.Volume)));
                q.Slider = 100;
            }
            else
            {
                q.LockedBase.Clear();
                q.Slider = VolumeLockMath.UnlockedSlider(devs.Select(d => d.Volume).ToList());
            }
            SaveLocked();
            _ev.Publish("zones");
            return (q.Slider, null, 200);
        }
    }

    /// <summary>Linked master slider for a Queue: moves assigned speakers proportionally while preserving relative balance
    /// and respecting each speaker's individual Volume Lock ceiling.</summary>
    public (double Slider, string? Error, int Status) SetQueueVolume(string queueId, double slider)
    {
        if (!double.IsFinite(slider)) return (0, "level must be 0-100", 400);
        slider = Math.Clamp(Math.Round(slider, MidpointRounding.AwayFromZero), 0, 100);
        List<(long Id, double Target)> updates = new();
        List<long> devIds;
        lock (_l)
        {
            var q = LoadLocked().FirstOrDefault(x => x.Id == queueId);
            if (q == null) return (0, "queue not found", 404);
            devIds = q.DeviceIds.ToList();
        }
        var devs = _zm.Zones().Where(z => devIds.Contains(z.Id)).ToList();
        var curMax = VolumeLockMath.UnlockedSlider(devs.Select(d => d.Volume).ToList());
        foreach (var d in devs)
        {
            var target = VolumeLockMath.UnlockedTarget(d.Volume, curMax, slider);
            if (VolumeCeilingOf(d.Id) is double ceil && target > ceil) target = ceil;
            updates.Add((d.Id, target));
        }
        foreach (var (id, target) in updates) _zm.Patch(id, null, target, null, null);
        _ev.Publish("zones");
        var afterMax = VolumeLockMath.UnlockedSlider(_zm.Zones().Where(z => devIds.Contains(z.Id)).Select(d => d.Volume).ToList());
        return (afterMax, null, 200);
    }

    // ---------------- Queue lifecycle ----------------
    public (QueueDto? Queue, string? Error, int Status) CreateQueue(string? name, IReadOnlyList<long>? zoneIds = null, IReadOnlyList<long>? deviceIds = null, bool isJukebox = false, bool locked = false)
    {
        string id;
        lock (_l)
        {
            var list = LoadLocked();
            if (isJukebox)
            {
                var existing = list.FirstOrDefault(x => x.Id == JukeboxQueueId);
                if (existing != null)
                {
                    existing.Locked = locked;
                    if (!string.IsNullOrWhiteSpace(name)) existing.Name = name.Trim();
                    SaveLocked();
                    id = existing.Id;
                }
                else
                {
                    id = JukeboxQueueId;
                    var q = new QueueDef { Id = id, Name = string.IsNullOrWhiteSpace(name) ? "Jukebox" : name.Trim(), IsJukebox = true, Locked = locked, Slider = 100 };
                    list.Add(q);
                    _reg.Ensure(q.Id, q.Name);
                    SaveLocked();
                }
            }
            else
            {
                id = "q:" + Guid.NewGuid().ToString("N")[..8];
                var qName = string.IsNullOrWhiteSpace(name) ? $"Queue {list.Count + 1}" : name.Trim();
                var q = new QueueDef { Id = id, Name = qName, IsJukebox = false, Locked = locked, Slider = 100 };
                list.Add(q);
                _reg.Ensure(q.Id, q.Name);
                SaveLocked();
            }
        }

        if (zoneIds != null)
        {
            foreach (var zid in zoneIds.Distinct())
            {
                var (_, err, st) = AssignZone(id, zid, true);
                if (err != null) return (null, err, st);
            }
        }
        if (deviceIds != null)
        {
            foreach (var did in deviceIds.Distinct())
            {
                var (_, err, st) = AssignSpeaker(id, did, true);
                if (err != null) return (null, err, st);
            }
        }

        _ev.Publish("zones"); _ev.Publish("queue");
        var dto = State().Queues.FirstOrDefault(x => x.Id == id);
        return (dto, null, 200);
    }

    public (string? Error, int Status) UpdateQueue(string queueId, string? name, bool? locked)
    {
        lock (_l)
        {
            var q = LoadLocked().FirstOrDefault(x => x.Id == queueId);
            if (q == null) return ("queue not found", 404);
            if (!string.IsNullOrWhiteSpace(name))
            {
                q.Name = name.Trim();
                if (q.Id != Conductor.DefaultGroupId) _reg.Ensure(q.Id, q.Name);
            }
            if (locked.HasValue) q.Locked = locked.Value;
            SaveLocked();
        }
        _ev.Publish("zones"); _ev.Publish("queue");
        return (null, 200);
    }

    public (string? Error, int Status) CloseQueue(string queueId)
    {
        // HWMP-122 (Trevor, Dec 20 2026): any queue (Main Queue too) can be closed as long as at least one other queue remains;
        // only the last remaining queue cannot be closed.
        List<long> detach;
        lock (_l)
        {
            var list = LoadLocked();
            var q = list.FirstOrDefault(x => x.Id == queueId);
            if (q == null) return ("queue not found", 404);
            if (list.Count <= 1) return ("The last queue cannot be closed.", 400);
            detach = q.DeviceIds.ToList();
            list.Remove(q);
            SaveLocked();
        }

        var zonesById = _zm.Zones().ToDictionary(z => z.Id);
        foreach (var did in detach)
            if (zonesById.TryGetValue(did, out var d)) _reg.Silence(d.PlayerId);

        if (queueId == Conductor.DefaultGroupId)
        {
            // the house conductor always exists (it is the fallback for unassigned players); closing the Main Queue stops and empties it instead
            try { var dc = _reg.Get(Conductor.DefaultGroupId); dc?.Stop(); dc?.Clear(); dc?.ForgetSaved(); } catch { }
        }
        else _reg.Remove(queueId);
        _ev.Publish("zones"); _ev.Publish("queue");
        return (null, 200);
    }

    // ---------------- Lock checks ----------------
    private string? CheckLockConflictLocked(string targetQueueId, IEnumerable<long> deviceIds)
    {
        var list = LoadLocked();
        var groups = _zm.Groups();
        var devSet = deviceIds.ToHashSet();

        // 1. Check if any device is currently in another LOCKED queue (e.g. Jukebox)
        foreach (var other in list)
        {
            if (other.Id == targetQueueId || !other.Locked) continue;
            if (other.DeviceIds.Any(devSet.Contains))
                return $"Locked by {other.Name}. Unlock it first.";
        }

        // 2. Check if any device belongs to a Zone with Zone Lock ON that is currently active in ANOTHER queue
        foreach (var grp in groups)
        {
            if (!ZoneLockOf(grp.Id)) continue;
            if (!grp.DeviceIds.Any(devSet.Contains)) continue;
            var ownerQueue = list.FirstOrDefault(q => q.Id != targetQueueId && q.DeviceIds.Any(d => grp.DeviceIds.Contains(d)));
            if (ownerQueue != null)
                return $"{grp.Name} is locked ({ownerQueue.Name}). Unlock {grp.Name} first.";
        }
        return null;
    }

    // ---------------- Speaker & Zone assignment ----------------
    public (QueueStateDto? State, string? Error, int Status) AssignZone(string queueId, long zoneGroupId, bool assign)
    {
        var grp = _zm.Groups().FirstOrDefault(g => g.Id == zoneGroupId);
        if (grp == null) return (null, "zone not found", 404);
        return AssignDevices(queueId, grp.DeviceIds, assign);
    }

    public (QueueStateDto? State, string? Error, int Status) AssignSpeaker(string queueId, long deviceId, bool assign)
    {
        if (!_zm.Zones().Any(z => z.Id == deviceId)) return (null, "speaker not found", 404);
        return AssignDevices(queueId, new[] { deviceId }, assign);
    }

    private (QueueStateDto? State, string? Error, int Status) AssignDevices(string queueId, IReadOnlyList<long> deviceIds, bool assign)
    {
        var ids = deviceIds.Distinct().ToList();
        var devsById = _zm.Zones().ToDictionary(z => z.Id);
        List<string> queuesToPause = new();
        string qName;

        lock (_l)
        {
            var list = LoadLocked();
            var target = list.FirstOrDefault(x => x.Id == queueId);
            if (target == null) return (null, "queue not found", 404);
            qName = target.Name;

            if (assign)
            {
                var conflict = CheckLockConflictLocked(queueId, ids);
                if (conflict != null) return (null, conflict, 409);

                // Remove from any other unlocked queue; if that queue hits 0 speakers, pause it without clearing!
                foreach (var other in list)
                {
                    if (other.Id == queueId) continue;
                    int removed = other.DeviceIds.RemoveAll(ids.Contains);
                    if (removed > 0 && other.DeviceIds.Count == 0) queuesToPause.Add(other.Id);
                }

                foreach (var id in ids)
                {
                    if (!target.DeviceIds.Contains(id)) target.DeviceIds.Add(id);
                    if (target.VolumeLock && !target.LockedBase.ContainsKey(id) && devsById.TryGetValue(id, out var d))
                        target.LockedBase[id] = Math.Clamp(Math.Round(d.Volume), 0, 100);
                }
            }
            else
            {
                int removed = target.DeviceIds.RemoveAll(ids.Contains);
                if (removed > 0 && target.DeviceIds.Count == 0) queuesToPause.Add(target.Id);
            }
            SaveLocked();
        }

        // Pause any queue that just hit 0 speakers BEFORE silencing so its radio/track queue stays intact & paused!
        foreach (var qid in queuesToPause)
        {
            var cd = _reg.Get(qid);
            if (cd != null && cd.State == PlayState.Playing) cd.Pause();
        }

        // Route every speaker cleanly on the ConductorRegistry
        foreach (var id in ids)
        {
            if (!devsById.TryGetValue(id, out var d)) continue;
            if (assign)
            {
                if (!d.Enabled) _zm.Patch(id, null, null, null, true);
                _reg.Assign(d.PlayerId, queueId, qName);
            }
            else
            {
                _reg.Silence(d.PlayerId);
            }
        }

        _ev.Publish("zones"); _ev.Publish("queue");
        return (State(), null, 200);
    }

    // ---------------- Jukebox dedicated queue ----------------
    public (QueueDto? Queue, string? Error, int Status) StartJukeboxQueue(IReadOnlyList<long>? zoneIds, IReadOnlyList<long>? deviceIds, bool locked = true)
        => CreateQueue("Jukebox", zoneIds, deviceIds, isJukebox: true, locked: locked);

    public void StopJukeboxQueue()
    {
        List<long> restore;
        lock (_l)
        {
            var list = LoadLocked();
            var jb = list.FirstOrDefault(x => x.Id == JukeboxQueueId);
            if (jb == null) return;
            restore = jb.DeviceIds.ToList();
            list.Remove(jb);
            SaveLocked();
        }
        var cd = _reg.Get(JukeboxQueueId);
        try { cd?.Stop(); } catch { }
        var devsById = _zm.Zones().ToDictionary(z => z.Id);
        foreach (var id in restore)
            if (devsById.TryGetValue(id, out var d)) _reg.Silence(d.PlayerId);
        _reg.Remove(JukeboxQueueId);
        _ev.Publish("zones"); _ev.Publish("queue");
    }

    // ---------------- Pause All / Play All ----------------
    private List<string> _pausedAllIds = new();

    public List<string> PauseAll()
    {
        var paused = new List<string>();
        foreach (var cd in _reg.Live())
        {
            if (cd.State == PlayState.Playing)
            {
                cd.Pause();
                paused.Add(cd.GroupId);
            }
        }
        lock (_l) _pausedAllIds = paused;
        _ev.Publish("now"); _ev.Publish("zones");
        return paused;
    }

    public List<string> PlayAll(IReadOnlyList<string>? queueIds = null)
    {
        List<string> targets;
        lock (_l)
        {
            targets = (queueIds != null && queueIds.Count > 0 ? queueIds.Distinct().ToList() : _pausedAllIds.ToList());
            if (targets.Count == 0)
            {
                // fallback: resume any paused queue that has speakers and items
                targets = LoadLocked().Where(q => q.DeviceIds.Count > 0).Select(q => q.Id).ToList();
            }
        }
        var resumed = new List<string>();
        foreach (var qid in targets)
        {
            var cd = _reg.Get(qid);
            if (cd != null && cd.State == PlayState.Paused)
            {
                cd.Resume();
                resumed.Add(qid);
            }
        }
        if (resumed.Count > 0) lock (_l) _pausedAllIds.Clear();
        _ev.Publish("now"); _ev.Publish("zones");
        return resumed;
    }

    /// <summary>Effective per-speaker Volume Lock ceiling (0-100). Returns null when this speaker's Volume Lock is off.
    /// Volume Lock lives on individual speakers only, so no hidden Zone or Queue lock can pin a speaker to 0.</summary>
    public double? VolumeCeilingOf(long deviceId)
    {
        var st = SpeakerVolumeLockOf(deviceId);
        return st.Locked ? Math.Clamp(Math.Round(st.Ceiling, MidpointRounding.AwayFromZero), 0, 100) : null;
    }

    // ---------------- HWMP-162: incoming AirPlay follows the queues the speakers are checked onto ----------------
    private readonly Dictionary<long, string> _liveRoute = new();   // device id -> conductor a running AirPlay session plays it on
    /// <summary>The queues (with their checked speakers) in saved order, copied under the lock.</summary>
    private List<(string Id, string Name, bool Jukebox, List<long> Devices)> QueueSpeakerLists()
    {
        lock (_l) return LoadLocked().Select(q => (q.Id, q.Name, q.IsJukebox || q.Id == JukeboxQueueId, q.DeviceIds.ToList())).ToList();
    }
    /// <summary>HWMP-162: the queue the house "WavWiz – Everywhere" AirPlay plays on: the open queue most speakers are checked onto
    /// (a tie goes to a queue that is playing, then to the Main Queue, then to the saved order). Speakers checked onto other queues are
    /// moved to it for the session (see <see cref="RouteForLive"/>) so Everywhere still reaches every speaker. Null when no queue has speakers.</summary>
    public (string Id, string Name)? LiveTargetQueue()
    {
        var qs = QueueSpeakerLists().Where(q => !q.Jukebox && q.Devices.Count > 0).ToList();
        if (qs.Count == 0) return null;
        bool Playing(string id) { try { return _reg.Get(id)?.State == PlayState.Playing; } catch { return false; } }
        var best = qs.Select((q, i) => (q, i)).OrderByDescending(x => x.q.Devices.Count).ThenByDescending(x => Playing(x.q.Id))
            .ThenByDescending(x => x.q.Id == Conductor.DefaultGroupId).ThenBy(x => x.i).First().q;
        return (best.Id, best.Name);
    }
    /// <summary>HWMP-162: the speakers of one zone (a zone's own AirPlay name) and the queue each is checked onto (null = none).</summary>
    public List<(long Device, string Player, string? Queue)> ZoneSpeakerQueues(long zoneId)
    {
        var members = _db.Query("SELECT device_id FROM zone_group_member WHERE group_id=$g", r => r.GetInt64(0), ("$g", zoneId)).ToHashSet();
        var on = new Dictionary<long, string>();
        foreach (var q in QueueSpeakerLists().Where(q => !q.Jukebox).OrderByDescending(q => q.Id == JukeboxQueueId)) foreach (var d in q.Devices) on[d] = q.Id;
        return _zm.Zones().Where(z => members.Contains(z.Id)).Select(z => (z.Id, z.PlayerId, on.TryGetValue(z.Id, out var q) ? q : null)).ToList();
    }
    /// <summary>Speakers checked onto any open queue except the Jukebox's, as device id -> player id.</summary>
    public List<(long Device, string Player)> SpeakersOnQueues()
    {
        var on = QueueSpeakerLists().Where(q => !q.Jukebox).SelectMany(q => q.Devices).ToHashSet();
        return _zm.Zones().Where(z => on.Contains(z.Id)).Select(z => (z.Id, z.PlayerId)).ToList();
    }
    /// <summary>Play these speakers from <paramref name="condId"/> until <see cref="UnrouteForLive"/> (routing only: the saved queue checkboxes stay as they are).</summary>
    public void RouteForLive(IEnumerable<long> deviceIds, string condId)
    {
        lock (_l) foreach (var d in deviceIds) _liveRoute[d] = condId;
        ApplyRouting();
    }
    public void UnrouteForLive(IEnumerable<long> deviceIds)
    {
        lock (_l) foreach (var d in deviceIds) _liveRoute.Remove(d);
        ApplyRouting();
    }

    /// <summary>Queue-first: every speaker listens to the queue it is checked onto (silent when it is on none).
    /// ZoneLinks.Apply (startup, a speaker connecting, zone edits) delegates routing here so speakers already
    /// playing on their queue are never moved, released, or paused.</summary>
    public void ApplyRouting(string? onlyPlayer = null)
    {
        List<QueueDef> defs;
        lock (_l) defs = LoadLocked().Select(q => new QueueDef { Id = q.Id, Name = q.Name, DeviceIds = q.DeviceIds.ToList() }).ToList();
        var want = new Dictionary<long, QueueDef>();
        // later queues win only if a device somehow sits in two; Jukebox queue wins over normal queues
        foreach (var q in defs.OrderBy(q => q.Id == JukeboxQueueId ? 1 : 0))
            foreach (var id in q.DeviceIds) want[id] = q;
        var jbLegacy = new HashSet<string>();
        try { if (_zm.Links?.JukeboxRunning?.Invoke() == true) jbLegacy = _zm.Links.JukeboxPlayers().ToHashSet(); } catch { }
        // HWMP-132: speakers borrowed by the running (queue-routed) Jukebox listen to the Jukebox's own conductor, whatever queue they are checked onto,
        // until the Jukebox stops - a queue edit or a speaker change meanwhile never takes them back.
        var jbIds = new HashSet<long>();
        try { if (JukeboxSpeakers != null) jbIds = JukeboxSpeakers().ToHashSet(); } catch { }
        if (jbIds.Count > 0) _reg.Ensure(JukeboxQueueId, "Jukebox");
        foreach (var d in _zm.Zones())
        {
            if (onlyPlayer != null && d.PlayerId != onlyPlayer) continue;
            string? liveTo; lock (_l) liveTo = _liveRoute.TryGetValue(d.Id, out var lr) ? lr : null;
            if (liveTo != null && !jbIds.Contains(d.Id))
            {   // HWMP-162: a running AirPlay session plays this speaker (the Jukebox keeps its own speakers)
                if (_reg.GroupOf(d.PlayerId) != liveTo) _reg.Assign(d.PlayerId, liveTo, _reg.NameOf(liveTo));
                continue;
            }
            if (jbIds.Contains(d.Id))
            {
                if (_reg.GroupOf(d.PlayerId) != JukeboxQueueId) _reg.Assign(d.PlayerId, JukeboxQueueId, "Jukebox");
                continue;
            }
            if (jbLegacy.Contains(d.PlayerId))
            {
                // classic Jukebox zone borrow: under Queue-first the legacy pass no longer assigns it, so put it on the Jukebox conductor here
                if (_zm.Links?.AfterApply != null) { _reg.Ensure(JukeboxQueueId, "Jukebox"); if (_reg.GroupOf(d.PlayerId) != JukeboxQueueId) _reg.Assign(d.PlayerId, JukeboxQueueId, "Jukebox"); }
                continue;
            }
            if (want.TryGetValue(d.Id, out var q))
            {
                if (_reg.GroupOf(d.PlayerId) != (ConductorRegistry.IsDefault(q.Id) ? Conductor.DefaultGroupId : q.Id)) _reg.Assign(d.PlayerId, q.Id, q.Name);
            }
            else if (!_reg.IsSilent(d.PlayerId)) _reg.Silence(d.PlayerId);
        }
    }

    // ---------------- Read state ----------------
    public QueueStateDto State()
    {
        var allDevs = _zm.Zones();
        var allGroups = _zm.Groups();
        List<QueueDef> defs;
        lock (_l) defs = LoadLocked().Select(q => new QueueDef
        {
            Id = q.Id, Name = q.Name, IsJukebox = q.IsJukebox, Locked = q.Locked,
            VolumeLock = q.VolumeLock, Slider = q.Slider,
            LockedBase = new Dictionary<long, double>(q.LockedBase),
            DeviceIds = q.DeviceIds.ToList()
        }).ToList();

        // Map each device to its active queue
        var devToQueue = new Dictionary<long, QueueDef>();
        foreach (var q in defs)
            foreach (var did in q.DeviceIds) devToQueue[did] = q;

        // Zone lock map
        var zoneLocks = allGroups.ToDictionary(g => g.Id, g => ZoneLockOf(g.Id));

        // Build Queue DTOs
        var qDtos = new List<QueueDto>();
        foreach (var q in defs)
        {
            var cd = _reg.Get(q.Id);
            var now = cd?.Now();
            var tracks = cd?.Queue().Count ?? 0;
            var qDevs = allDevs.Where(d => q.DeviceIds.Contains(d.Id)).ToList();
            double vol = VolumeLockMath.UnlockedSlider(qDevs.Select(d => d.Volume).ToList());
            var qZoneIds = allGroups.Where(g => g.DeviceIds.Count > 0 && g.DeviceIds.Any(id => q.DeviceIds.Contains(id))).Select(g => g.Id).ToList();
            var live = now?.Item != null && Conductor.IsLive(now.Item.Kind);
            var title = !string.IsNullOrWhiteSpace(now?.LiveSong) ? now.LiveSong : !string.IsNullOrWhiteSpace(now?.LiveTitle) ? now.LiveTitle : now?.Item?.Title;
            var artist = !string.IsNullOrWhiteSpace(now?.LiveArtist) ? now.LiveArtist : now?.Item?.Artist;
            qDtos.Add(new QueueDto(
                q.Id, q.Name, q.Id == Conductor.DefaultGroupId, q.IsJukebox, q.Locked,
                false, vol, q.DeviceIds, qZoneIds,
                now?.State ?? "stopped", string.Equals(now?.State, "playing", StringComparison.OrdinalIgnoreCase),
                tracks, title, artist, live));
        }

        // Build Zone Assignment DTOs
        var zDtos = new List<ZoneAssignmentDto>();
        foreach (var g in allGroups)
        {
            var gDevs = allDevs.Where(d => g.DeviceIds.Contains(d.Id)).ToList();
            var assignedQueues = g.DeviceIds.Where(devToQueue.ContainsKey).Select(id => devToQueue[id]).ToList();
            var primaryQ = assignedQueues.GroupBy(x => x.Id).OrderByDescending(x => x.Count()).FirstOrDefault()?.First();
            var zLock = zoneLocks.GetValueOrDefault(g.Id);
            var lockedByQueue = assignedQueues.FirstOrDefault(x => x.Locked);
            bool locked = lockedByQueue != null || (zLock && primaryQ != null);
            string? lockedBy = lockedByQueue?.Name ?? (zLock && primaryQ != null ? g.Name : null);

            double vol = VolumeLockMath.UnlockedSlider(gDevs.Select(d => d.Volume).ToList());

            zDtos.Add(new ZoneAssignmentDto(
                g.Id, g.Name, g.DeviceIds, g.DeviceIds.Count, assignedQueues.Count,
                primaryQ?.Id, primaryQ?.Name, zLock, locked, lockedBy, false, vol));
        }

        // Build Speaker Assignment DTOs
        var sDtos = new List<SpeakerAssignmentDto>();
        foreach (var d in allDevs)
        {
            devToQueue.TryGetValue(d.Id, out var q);
            var parentLockedZone = allGroups.FirstOrDefault(g => g.DeviceIds.Contains(d.Id) && zoneLocks.GetValueOrDefault(g.Id));
            bool locked = (q != null && q.Locked) || (q != null && parentLockedZone != null);
            string? lockedBy = q?.Locked == true ? q.Name : (parentLockedZone != null && q != null ? parentLockedZone.Name : null);
            double? ceil = VolumeCeilingOf(d.Id);
            sDtos.Add(new SpeakerAssignmentDto(
                d.Id, d.Name, d.PlayerId, Math.Round(d.Volume), d.Muted, d.Connected, d.Enabled,
                q?.Id, q?.Name, locked, lockedBy, ceil));
        }

        return new QueueStateDto(qDtos, zDtos, sDtos);
    }
}
