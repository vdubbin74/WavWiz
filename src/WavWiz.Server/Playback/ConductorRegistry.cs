using System.Text.Json;
using WavWiz.Core.Clock;
using WavWiz.Core.Stream;
namespace WavWiz.Server.Playback;

/// <summary>One playback group: a Conductor (own queue, engine, epoch, now-playing) plus the devices that listen to it.</summary>
public sealed record PlaybackGroupInfo(string Id, string Name, bool IsDefault, bool Materialized, bool Idle, IReadOnlyList<string> PlayerIds, string State, int QueueCount);

/// <summary>
/// 0.4.0 Stage 1. Replaces "the one Conductor" with a set of playback groups (the UI will call them zones in Stage 2).
/// Rules:
///  - "default" is the house group: it is today's Conductor and always exists. Zones that are linked play in it (ZoneLinks decides which device listens to which group).
///  - 0.6.8 zone fix: a device in no zone is SILENT (<see cref="Silence"/>): it listens to no group at all. Nothing falls back to the house group any more.
///  - A device belongs to exactly ONE group at a time. <see cref="Split"/> (unlink) moves it into its own group ("p:&lt;playerId&gt;") that resumes its own saved queue, STOPPED; <see cref="Link"/> moves it (or a whole group) back into another group. The default group keeps playing through a split.
///  - Non-default Conductors are created lazily (first use) and keep their queue while empty so Unlink can bring it back. An idle Conductor has no decoder, no pump timer and no DSP (see Conductor.PumpArmed).
///  - Linked devices share one Conductor, so decode and the frame encode happen once per group, not once per device.
///  - All groups share the default group's monotonic clock.
/// The group layout (which devices are split off) is saved in the setting <c>playback.groups</c>; each group's last queue is saved under its own key (the default group keeps the 0.3.7 key <c>playback.lastQueue</c>, which is therefore its migrated queue).
/// </summary>
public sealed class ConductorRegistry : IDisposable
{
    public const string LayoutKey = "playback.groups";
    private readonly Conductor _default; private readonly Func<string, Conductor> _make; private readonly Db? _db; private readonly EventHub? _events;
    private readonly object _l = new();
    private readonly Dictionary<string, Conductor> _live = new();                       // materialized groups (default always present)
    private readonly Dictionary<string, string> _names = new();                         // non-default group names
    private readonly Dictionary<string, string> _groupOf = new();                       // playerId -> non-default groupId (absent = default)
    private readonly Dictionary<string, IStreamSubscriber> _sessions = new();           // connected sessions we may re-subscribe on moves
    private readonly HashSet<string> _enabled = new();                                  // players that are currently switched on (subscribed somewhere)
    private readonly HashSet<string> _silent = new();                                   // 0.6.8 zone fix: players in no zone - they listen to nothing (in memory; ZoneLinks.Apply rebuilds it at start)
    private Timer? _saveTimer;
    Action<Conductor>? _onUserStarted;
    /// <summary>Called when the user starts or resumes playback on any group (PlayItems / Resume). Applied to conductors created later too.</summary>
    public Action<Conductor>? UserStartedPlaying
    {
        get => _onUserStarted;
        set { _onUserStarted = value; List<Conductor> live; lock (_l) live = _live.Values.ToList(); foreach (var c in live) Hook(c); }
    }
    void Hook(Conductor c) => c.UserStartedPlaying = () => _onUserStarted?.Invoke(c);

    /// <summary>Production: <paramref name="make"/> builds a Conductor for a group id (must reuse the default clock).</summary>
    public ConductorRegistry(Conductor defaultGroup, Func<string, Conductor> make, Db? db = null, EventHub? events = null)
    {
        _default = defaultGroup; _make = make; _db = db; _events = events; _live[Conductor.DefaultGroupId] = defaultGroup; LoadLayout();
    }
    /// <summary>Single group only (tests that build a ZoneManager around one Conductor).</summary>
    public static ConductorRegistry Single(Conductor c) => new(c, id => throw new InvalidOperationException("this registry has only the default group"));

    public Conductor Default => _default;
    public IMonotonicClock Clock => _default.Clock;

    // ---------------- lookup ----------------
    public static bool IsDefault(string? id) => string.IsNullOrEmpty(id) || id == Conductor.DefaultGroupId;
    public bool Exists(string? id) { if (IsDefault(id)) return true; lock (_l) return _names.ContainsKey(id!); }
    /// <summary>The Conductor for a group id; null/empty = the default group. Unknown id = null. Creates the Conductor on first use.</summary>
    public Conductor? Get(string? id)
    {
        if (IsDefault(id)) return _default;
        lock (_l)
        {
            if (!_names.ContainsKey(id!)) return null;
            return Materialize(id!);
        }
    }
    private Conductor Materialize(string id)
    {
        if (_live.TryGetValue(id, out var c)) return c;
        c = _make(id); _live[id] = c; Hook(c); if (_db != null) c.RestoreLast(); return c;
    }
    /// <summary>0.6.8 zone fix: the group id of a device in no zone. It names no Conductor: the device plays nothing.</summary>
    public const string SilentGroupId = "none";
    public string GroupOf(string playerId) { lock (_l) return _silent.Contains(playerId) ? SilentGroupId : _groupOf.TryGetValue(playerId, out var g) ? g : Conductor.DefaultGroupId; }
    public bool IsSilent(string playerId) { lock (_l) return _silent.Contains(playerId); }
    /// <summary>The Conductor a device listens to. A silent device (in no zone) still gets the house Conductor here so read-only callers keep working; <see cref="Playing"/> and <see cref="Subscribe"/> know it is silent.</summary>
    public Conductor ForPlayer(string playerId) => Get(GroupOf(playerId)) ?? _default;
    /// <summary>Every materialized Conductor (default first).</summary>
    public IReadOnlyList<Conductor> Live() { lock (_l) return _live.Values.OrderBy(c => c.GroupId != Conductor.DefaultGroupId).ToList(); }

    public IReadOnlyList<PlaybackGroupInfo> Groups()
    {
        lock (_l)
        {
            var res = new List<PlaybackGroupInfo>();
            var ids = new List<string> { Conductor.DefaultGroupId }; ids.AddRange(_names.Keys.OrderBy(x => x, StringComparer.Ordinal));
            foreach (var id in ids)
            {
                _live.TryGetValue(id, out var c); var members = _groupOf.Where(kv => kv.Value == id).Select(kv => kv.Key).OrderBy(x => x).ToList();
                if (id == Conductor.DefaultGroupId) members = _sessions.Keys.Where(k => !_groupOf.ContainsKey(k) && !_silent.Contains(k)).OrderBy(x => x).ToList();
                res.Add(new(id, id == Conductor.DefaultGroupId ? "Everything" : _names[id], id == Conductor.DefaultGroupId, c != null, c?.IsIdle ?? true, members, c?.State.ToString().ToLowerInvariant() ?? "stopped", c?.Queue().Count ?? 0));
            }
            return res;
        }
    }

    // ---------------- device <-> engine ----------------
    /// <summary>A device connected / switched on: it listens to its group's engine.</summary>
    public void Subscribe(IStreamSubscriber s)
    {
        bool silent; lock (_l) { _sessions[s.Id] = s; _enabled.Add(s.Id); silent = _silent.Contains(s.Id); }
        if (!silent) ForPlayer(s.Id).Subscribe(s);   // 0.6.8 zone fix: a device in no zone stays connected but hears nothing
    }
    /// <summary>A device disconnected / switched off / was removed: it leaves whatever engine it was on.</summary>
    public void Unsubscribe(string playerId)
    {
        List<Conductor> all; lock (_l) { _enabled.Remove(playerId); all = _live.Values.ToList(); }
        foreach (var c in all) c.Unsubscribe(playerId);
    }
    /// <summary>0.8.0: the device's rate needs changed (bit-perfect on / off): a fresh EPOCH from its engine (only if it is listening).</summary>
    public void Resubscribe(IStreamSubscriber s)
    {
        bool on; lock (_l) on = _enabled.Contains(s.Id) && !_silent.Contains(s.Id) && _sessions.ContainsKey(s.Id);
        if (on) ForPlayer(s.Id).Resubscribe(s);
    }
    /// <summary>A device disconnected: forget the session (membership in a group stays, so it comes back to the same group).</summary>
    public void Disconnected(string playerId) { Unsubscribe(playerId); lock (_l) _sessions.Remove(playerId); }
    /// <summary>The device was removed for good: it leaves its engine and its group membership.</summary>
    public void Forget(string playerId)
    {
        Unsubscribe(playerId); bool had; lock (_l) { _sessions.Remove(playerId); _silent.Remove(playerId); had = _groupOf.Remove(playerId); }
        if (had) SaveLayout();
    }
    /// <summary>0.6.8-#11e: the same phone came back under a new id - its group membership moves to the new id.</summary>
    public void Rekey(string oldId, string newId)
    {
        Unsubscribe(oldId); bool had;
        lock (_l) { _sessions.Remove(oldId); had = _groupOf.Remove(oldId, out var g); if (had) _groupOf[newId] = g!; if (_silent.Remove(oldId)) _silent.Add(newId); }
        if (had) SaveLayout();
    }
    /// <summary>The player's group is playing (what the room health check needs).</summary>
    public bool Playing(string playerId) { if (IsSilent(playerId)) return false; var c = ForPlayer(playerId); return c.State == PlayState.Playing && c.Engine.Playing; }
    public long StreamAgeMs(string playerId) { if (IsSilent(playerId)) return 0; var c = ForPlayer(playerId); return c.Engine.Playing ? (c.Clock.NowUs - c.Engine.EpochStartUs) / 1000 : 0; }
    /// <summary>Everyone listening to anything (Diagnostics).</summary>
    public List<IStreamSubscriber> Subscribers() { var r = new List<IStreamSubscriber>(); foreach (var c in Live()) r.AddRange(c.Subscribers()); return r; }

    // ---------------- link / unlink ----------------
    public static string OwnGroupId(string playerId) => "p:" + playerId;

    /// <summary>Unlink: the device leaves its group and gets its own, which resumes its own saved queue (stopped, not auto-playing). The group it left keeps playing for everyone else. Returns the new group id.</summary>
    public string Split(string playerId, string? name = null)
    {
        string id = OwnGroupId(playerId);
        lock (_l) { if (_groupOf.TryGetValue(playerId, out var cur) && cur == id) return id; _names[id] = string.IsNullOrWhiteSpace(name) ? (_names.TryGetValue(id, out var old) ? old : "Zone " + (_names.Count + 1)) : name!.Trim(); }
        Move(playerId, id); return id;
    }

    /// <summary>0.4.0 Stage 2: put a device into a named group (created on first use). Used by ZoneLinks to mirror the Zones screen; the default group needs no name.</summary>
    public void Assign(string playerId, string groupId, string? name = null)
    {
        if (!IsDefault(groupId)) { bool added; lock (_l) { added = !_names.ContainsKey(groupId) || (!string.IsNullOrWhiteSpace(name) && _names[groupId] != name); if (added) _names[groupId] = string.IsNullOrWhiteSpace(name) ? (_names.TryGetValue(groupId, out var o) ? o : groupId) : name!; } if (added) SaveLayout(); }
        Move(playerId, IsDefault(groupId) ? Conductor.DefaultGroupId : groupId);
    }
    /// <summary>0.6.8 zone fix: a device in no zone plays nothing. It leaves whatever group it was in (a group nobody listens to any more stops) and
    /// is not subscribed again until <see cref="Assign"/> puts it into a zone's group. Replaces the old "no zone = house group" fallback.</summary>
    public void Silence(string playerId)
    {
        Conductor? from; string fromId; bool wasOn;
        lock (_l)
        {
            if (_silent.Contains(playerId)) return;
            fromId = _groupOf.TryGetValue(playerId, out var g) ? g : Conductor.DefaultGroupId; _live.TryGetValue(fromId, out from);
            _groupOf.Remove(playerId); _silent.Add(playerId); wasOn = _enabled.Contains(playerId);
        }
        if (wasOn) from?.Release(playerId); else from?.Unsubscribe(playerId);
        if (from != null && fromId != Conductor.DefaultGroupId && !from.Subscribers().Any() && from.State == PlayState.Playing) from.Pause();
        SaveLayout(); _events?.Publish("zones");
    }
    /// <summary>0.4.1: a zone's playback group exists even with 0 speakers (so a zoneId for it always resolves).</summary>
    public void Ensure(string groupId, string name)
    {
        if (IsDefault(groupId)) return; bool changed = false;
        lock (_l) { if (!_names.TryGetValue(groupId, out var o) || (!string.IsNullOrWhiteSpace(name) && o != name)) { _names[groupId] = string.IsNullOrWhiteSpace(name) ? groupId : name; changed = true; } }
        if (changed) SaveLayout();
    }
    /// <summary>0.4.1: drop zone groups ("zg:...") nobody refers to and nobody is in: stops them, forgets their saved queue. Returns how many were dropped.</summary>
    public int Prune(ISet<string> keep)
    {
        List<(string Id, Conductor? C)> gone = new();
        lock (_l)
        {
            foreach (var id in _names.Keys.Where(k => k.StartsWith("zg:") && !keep.Contains(k) && !_groupOf.ContainsValue(k)).ToList())
            { _live.TryGetValue(id, out var c); _live.Remove(id); _names.Remove(id); gone.Add((id, c)); }
        }
        foreach (var (id, c) in gone) { if (c != null) { try { c.Stop(); c.Dispose(); c.ForgetSaved(); } catch { } } else { try { _db?.DeleteSetting(LastQueueKeyFor(id)); } catch { } } }
        if (gone.Count > 0) SaveLayout();
        return gone.Count;
    }
    /// <summary>Phase 2: close a user-created or Jukebox queue: stop, dispose, and forget its conductor.</summary>
    public bool Remove(string groupId)
    {
        if (IsDefault(groupId)) return false;
        Conductor? c = null; bool existed;
        lock (_l)
        {
            existed = _names.Remove(groupId) | _live.Remove(groupId, out c);
            foreach (var k in _groupOf.Where(kv => kv.Value == groupId).Select(kv => kv.Key).ToList()) _groupOf.Remove(k);
        }
        if (c != null) { try { c.Stop(); c.Dispose(); c.ForgetSaved(); } catch { } }
        else { try { _db?.DeleteSetting(LastQueueKeyFor(groupId)); } catch { } }
        if (existed) SaveLayout();
        return existed;
    }
    private static string LastQueueKeyFor(string id) => Conductor.LastQueueKey + "." + id;
    /// <summary>The name a group shows (the house group is "Everything").</summary>
    public string NameOf(string? groupId) { if (IsDefault(groupId)) return "Everything"; lock (_l) return _names.TryGetValue(groupId!, out var n) ? n : groupId!; }

    /// <summary>Link: a device joins another group (default = the house group) and listens to that group's music. Its own group keeps its queue (stopped) for the next Split.</summary>
    public void Link(string playerId, string? intoGroupId = null)
    {
        var into = IsDefault(intoGroupId) ? Conductor.DefaultGroupId : intoGroupId!;
        if (!Exists(into)) throw new ArgumentException("no such zone");
        Move(playerId, into);
    }

    /// <summary>Link a whole group into another: all its devices move, its Conductor goes idle (stopped, queue kept).</summary>
    public void LinkGroup(string fromGroupId, string? intoGroupId = null)
    {
        if (IsDefault(fromGroupId)) throw new ArgumentException("the house group cannot be linked into another");
        var into = IsDefault(intoGroupId) ? Conductor.DefaultGroupId : intoGroupId!;
        if (fromGroupId == into) return; if (!Exists(into) || !Exists(fromGroupId)) throw new ArgumentException("no such zone");
        string[] members; lock (_l) members = _groupOf.Where(kv => kv.Value == fromGroupId).Select(kv => kv.Key).ToArray();
        foreach (var m in members) Move(m, into);
    }

    private void Move(string playerId, string toGroup)
    {
        Conductor? from; Conductor to; bool wasOn; IStreamSubscriber? sess; string fromId;
        lock (_l)
        {
            bool wasSilent = _silent.Remove(playerId);   // 0.6.8 zone fix: a silent device listens to nothing, so there is nothing to leave
            fromId = wasSilent ? SilentGroupId : _groupOf.TryGetValue(playerId, out var g) ? g : Conductor.DefaultGroupId;
            if (fromId == toGroup) return;
            if (wasSilent) from = null; else _live.TryGetValue(fromId, out from);
            if (toGroup == Conductor.DefaultGroupId) _groupOf.Remove(playerId); else _groupOf[playerId] = toGroup;
            to = toGroup == Conductor.DefaultGroupId ? _default : Materialize(toGroup);
            wasOn = _enabled.Contains(playerId); _sessions.TryGetValue(playerId, out sess);
        }
        if (wasOn) from?.Release(playerId); else from?.Unsubscribe(playerId);
        if (wasOn && sess != null) to.Subscribe(sess);
        // a non-default group nobody listens to any more goes quiet (queue kept)
        if (from != null && fromId != Conductor.DefaultGroupId && !from.Subscribers().Any() && from.State == PlayState.Playing) from.Pause();
        SaveLayout(); _events?.Publish("zones");
    }

    // ---------------- persistence ----------------
    private void LoadLayout()
    {
        try
        {
            var raw = _db?.Setting(LayoutKey); if (string.IsNullOrWhiteSpace(raw)) return;
            using var doc = JsonDocument.Parse(raw);
            if (!doc.RootElement.TryGetProperty("groups", out var arr) || arr.ValueKind != JsonValueKind.Array) return;
            foreach (var e in arr.EnumerateArray())
            {
                var id = e.GetProperty("id").GetString(); if (string.IsNullOrWhiteSpace(id) || id == Conductor.DefaultGroupId) continue;
                _names[id] = e.TryGetProperty("name", out var n) ? n.GetString() ?? id : id;
                if (e.TryGetProperty("players", out var pl) && pl.ValueKind == JsonValueKind.Array) foreach (var p in pl.EnumerateArray()) if (p.GetString() is { Length: > 0 } pid) _groupOf[pid] = id;
            }
        }
        catch { /* a damaged layout means "everything linked", i.e. today's behavior */ }
    }
    private void SaveLayout()
    {
        if (_db == null) return;
        try
        {
            string json; lock (_l) json = JsonSerializer.Serialize(new { v = 1, groups = _names.Select(kv => new { id = kv.Key, name = kv.Value, players = _groupOf.Where(x => x.Value == kv.Key).Select(x => x.Key).OrderBy(x => x).ToList() }).ToList() });
            _db.SetSetting(LayoutKey, json);
        }
        catch { }
    }

    /// <summary>Restores the default group's saved queue and every split group's, then starts one shared 2 s save timer for all of them (idle groups write nothing: SaveLast skips unchanged queues).</summary>
    public void EnablePersistence()
    {
        _default.RestoreLast();
        string[] ids; lock (_l) ids = _names.Keys.ToArray();
        foreach (var id in ids) Get(id);          // Materialize restores the saved queue
        _saveTimer ??= new Timer(_ => SaveAll(), null, 2000, 2000);
    }
    public void SaveAll() { foreach (var c in Live()) { if (c.GroupId != Conductor.DefaultGroupId && c.IsIdle && c.Queue().Count == 0) continue; c.SaveLast(); } }

    public void Dispose()
    {
        _saveTimer?.Dispose(); SaveAll();
        foreach (var c in Live()) c.Dispose();
    }
}
