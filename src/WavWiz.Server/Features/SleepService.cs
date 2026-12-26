using System.Globalization;
namespace WavWiz.Server.Features;

/// <summary>0.3.0 sleep timer: Off / minutes / end of song / end of album, for one zone or all. Fades out over the last 30 s, then stops (all) or
/// switches the zone off, and puts the volumes back where they were. Broadcast as "sleep" over the ws.</summary>
public sealed class SleepService
{
    public const double FadeSec = 30;
    private readonly Zones.ZoneManager _zones; private readonly Playback.Conductor _cond; private readonly EventHub _ev; private readonly object _l = new();
    public Func<DateTime> Clock { get; set; } = () => DateTime.Now;
    public DateTime? EndsAt { get; private set; }
    public string Mode { get; private set; } = "off";
    public List<long>? ZoneIds { get; private set; }
    /// <summary>0.4.0: the zone this timer is for ("g:3" / "jukebox"); null = everything like before.</summary>
    public string? ZoneKey { get; private set; }
    /// <summary>HWMP-130: several zones at once (2+ keys). Empty = the legacy single zoneKey / zoneIds / everything applies.</summary>
    public List<string> ZoneKeys { get; private set; } = new();
    /// <summary>HWMP-130: queue-first playback - the queues the picked zones' speakers listen to are stopped too (wired like ScheduleService).</summary>
    public Zones.QueueService? Queues { get; set; }
    public Func<string, Playback.Conductor?>? QueueCond { get; set; }
    public Func<string?, Playback.Conductor>? CondFor { get; set; }
    public Func<string?, List<long>?>? DevicesOf { get; set; }
    /// <summary>Every live playback group, so an Everywhere timer stops user queues and the Jukebox as well as Main Queue.</summary>
    public Func<IEnumerable<Playback.Conductor>>? AllConds { get; set; }
    /// <summary>The Jukebox when it runs on its own queue-routed conductor, and the speakers it borrowed.</summary>
    public Func<Playback.Conductor?>? RoutedJukebox { get; set; }
    public Func<List<long>>? RoutedJukeboxSpeakers { get; set; }
    private Playback.Conductor Cond(string? key) => CondFor?.Invoke(key) ?? _cond;
    private string? _timedQueue;
    private static bool Playing(Playback.Conductor c) { var n = c.Now(); return n.Item != null && n.State == "playing"; }
    private static bool Loaded(Playback.Conductor c) { var n = c.Now(); return n.Item != null && n.State != "stopped"; }
    private Playback.Conductor? QueueConductor(string id) => QueueCond?.Invoke(id) ?? (id == Playback.Conductor.DefaultGroupId ? _cond : null);
    private Dictionary<long, double>? _saved;
    public SleepService(Zones.ZoneManager zones, Playback.Conductor cond, EventHub ev) { _zones = zones; _cond = cond; _ev = ev; }

    public object State() { lock (_l) return new { mode = Mode, endsAt = EndsAt?.ToString("yyyy-MM-dd'T'HH:mm:ss", CultureInfo.InvariantCulture), remainingSec = EndsAt is DateTime e ? Math.Max(0, (int)(e - Clock()).TotalSeconds) : 0, zoneIds = ZoneIds, zoneKey = ZoneKey, zoneKeys = ZoneKeys.Count >= 2 ? ZoneKeys : ZoneKey != null ? new List<string> { ZoneKey } : new List<string>() }; }

    /// <summary>Milliseconds left in the current song, and to the end of the current album (consecutive queue items with the same album).</summary>
    public static (long Song, long Album) Remaining(IReadOnlyList<Media.QueueItem> q, int index, long posMs, long durMs)
    {
        if (index < 0 || index >= q.Count) return (0, 0);
        long song = Math.Max(0, (durMs > 0 ? durMs : q[index].DurationMs) - posMs), album = song;
        var cur = q[index];
        for (int i = index + 1; i < q.Count; i++) { if (string.IsNullOrWhiteSpace(cur.Album) || !string.Equals(q[i].Album, cur.Album, StringComparison.OrdinalIgnoreCase)) break; album += q[i].DurationMs; }
        return (song, album);
    }

    /// <summary>HWMP-130: <paramref name="zoneKeys"/> with 2+ zones targets all of them; 1 zone behaves like zoneKey; null / empty keeps the legacy request.</summary>
    /// <summary><paramref name="queueId"/> is the queue the client is viewing. It only chooses which song to time; it does not turn an Everywhere timer into a zone timer.</summary>
    public string? Set(string? mode, double? minutes, List<long>? zoneIds, string? zoneKey = null, List<string>? zoneKeys = null, string? queueId = null)
    {
        lock (_l)
        {
            Restore();
            var now = Clock();
            if (mode == "off" || (mode == null && (minutes ?? 0) <= 0)) { _timedQueue = null; EndsAt = null; Mode = "off"; ZoneIds = null; ZoneKey = null; ZoneKeys = new(); Publish(); return null; }
            var keys = (zoneKeys ?? new List<string>()).Where(k => !string.IsNullOrWhiteSpace(k)).Select(k => k.Trim()).Distinct().ToList();
            if (keys.Count == 1) zoneKey = keys[0];
            double ms;
            Playback.Conductor? timed = null;
            if (mode is "song" or "album")
            {
                zoneKey = string.IsNullOrWhiteSpace(zoneKey) ? null : zoneKey;
                // HWMP-130: "after this song" on several zones follows the first picked zone that is playing (else the first one)
                Playback.Conductor tc;
                if (Queues == null)
                    tc = keys.Count >= 2 ? keys.Select(k => Cond(k)).FirstOrDefault(c => { var n0 = c.Now(); return n0.Item != null && n0.State != "stopped"; }) ?? Cond(keys[0]) : Cond(zoneKey);
                else if (keys.Count >= 2)
                {
                    var candidates = keys.Select(k => TargetCond(k, queueId)).ToList();
                    tc = candidates.FirstOrDefault(Playing) ?? candidates.FirstOrDefault(Loaded) ?? candidates[0];
                }
                else if (zoneKey != null) tc = TargetCond(zoneKey, queueId);
                else if (zoneIds is { Count: > 0 })
                {
                    var candidates = DeviceConds(zoneIds);
                    tc = candidates.FirstOrDefault(c => c.GroupId == queueId && Playing(c)) ?? candidates.FirstOrDefault(Playing) ?? candidates.FirstOrDefault(Loaded) ?? Cond(null);
                }
                else tc = EverywhereCond(queueId);
                timed = tc;
                var np = tc.Now(); var q = tc.Queue();
                if (np.Item == null || np.State == "stopped") return "Nothing is playing.";
                if (Playback.Conductor.IsLive(np.Item.Kind)) return "End of song doesn't work for radio. Pick a time instead.";
                var (song, album) = Remaining(q, np.Index, np.PositionMs, np.DurationMs); ms = mode == "song" ? song : album;
            }
            else { if (minutes is not double m || m <= 0 || m > 24 * 60) return "Pick 1 minute to 24 hours."; ms = m * 60_000; mode = "minutes"; }
            _timedQueue = timed?.GroupId;
            EndsAt = now.AddMilliseconds(ms); Mode = mode!; ZoneIds = zoneIds is { Count: > 0 } ? zoneIds : null; ZoneKey = string.IsNullOrWhiteSpace(zoneKey) ? null : zoneKey;
            if (keys.Count >= 2) { ZoneKeys = keys; ZoneKey = null; ZoneIds = null; } else ZoneKeys = new();
            Publish(); return null;
        }
    }

    /// <summary>Everywhere: prefer the queue the client is viewing while it plays, then another playing queue. Closed queues are not candidates.</summary>
    private Playback.Conductor EverywhereCond(string? queueId)
    {
        var open = Queues!.State().Queues;
        var candidates = new List<Playback.Conductor>();
        void Add(Playback.Conductor? c) { if (c != null && !candidates.Contains(c)) candidates.Add(c); }
        var preferred = open.FirstOrDefault(q => q.Id == queueId);
        var viewed = preferred != null ? QueueConductor(preferred.Id) : null;
        if (viewed == null && queueId == Zones.QueueService.JukeboxQueueId) viewed = RoutedJukebox?.Invoke();
        if (viewed != null && Playing(viewed)) return viewed;

        // Without a playing viewed queue, keep Main Queue first when it is open and playing, as older clients expect.
        foreach (var q in open.OrderByDescending(q => q.Id == Playback.Conductor.DefaultGroupId)) Add(QueueConductor(q.Id));
        Add(RoutedJukebox?.Invoke());
        // Older playback groups (split zones, classic Jukebox) can still play outside the queue list.
        if (AllConds != null)
            foreach (var c in AllConds())
                if (c.GroupId != Playback.Conductor.DefaultGroupId) Add(c);

        return candidates.FirstOrDefault(Playing) ?? (viewed != null && Loaded(viewed) ? viewed : null) ?? candidates.FirstOrDefault(Loaded) ?? viewed ?? _cond;
    }

    /// <summary>The queues the given speakers actually hear, including a Jukebox that borrowed them.</summary>
    private List<Playback.Conductor> DeviceConds(IEnumerable<long> ids)
    {
        var set = ids.ToHashSet(); var result = new List<Playback.Conductor>();
        if (Queues == null || set.Count == 0) return result;
        var jb = RoutedJukebox?.Invoke();
        var borrowed = jb != null ? (RoutedJukeboxSpeakers?.Invoke() ?? new List<long>()).ToHashSet() : new HashSet<long>();
        foreach (var sp in Queues.State().Speakers)
        {
            if (!set.Contains(sp.Id)) continue;
            var c = jb != null && borrowed.Contains(sp.Id) ? jb : !string.IsNullOrEmpty(sp.QueueId) ? QueueConductor(sp.QueueId!) : null;
            if (c != null && !result.Contains(c)) result.Add(c);
        }
        return result;
    }

    /// <summary>Playback belonging to one explicit target. Null means use the legacy zone / Jukebox conductor.</summary>
    private List<Playback.Conductor>? RoutedConds(string key)
    {
        if (Queues == null) return null;
        if (key == Zones.ZoneLinks.JukeboxGroup)
        {
            var jb = RoutedJukebox?.Invoke();
            if (jb != null) return new() { jb };
            if (Queues.State().Queues.Any(q => q.Id == key) && QueueConductor(key) is { } qj) return new() { qj };
            return null;
        }
        if (key.StartsWith("q:") || key == Playback.Conductor.DefaultGroupId)
        {
            var q = Queues.State().Queues.FirstOrDefault(x => x.Id == key);
            var c = q != null ? QueueConductor(q.Id) : null;
            return c != null ? new() { c } : new();
        }
        if (key.StartsWith("g:"))
        {
            var routed = DeviceConds(DevicesOf?.Invoke(key) ?? new List<long>());
            if (routed.Count > 0) return routed;
        }
        return null;
    }

    private Playback.Conductor TargetCond(string key, string? queueId)
    {
        var routed = RoutedConds(key);
        var legacy = Cond(key);
        if (routed == null) return legacy;
        var candidates = new List<Playback.Conductor>(routed);
        // Older split zones and the classic Jukebox play on their own conductor. A closed Main Queue is never a fallback.
        bool closedDefault = ReferenceEquals(legacy, _cond) && !Queues!.State().Queues.Any(q => q.Id == Playback.Conductor.DefaultGroupId);
        if (!key.StartsWith("q:") && key != Playback.Conductor.DefaultGroupId && !closedDefault && !candidates.Contains(legacy)) candidates.Add(legacy);
        return candidates.FirstOrDefault(c => c.GroupId == queueId && Playing(c)) ?? candidates.FirstOrDefault(Playing) ?? candidates.FirstOrDefault(Loaded) ?? candidates.FirstOrDefault() ?? legacy;
    }

    private List<long>? TargetDevices(string key)
    {
        if (key == Zones.ZoneLinks.JukeboxGroup && RoutedJukebox?.Invoke() != null) return RoutedJukeboxSpeakers?.Invoke() ?? new List<long>();
        if (Queues != null && (key == Zones.ZoneLinks.JukeboxGroup || key.StartsWith("q:") || key == Playback.Conductor.DefaultGroupId))
        {
            var q = Queues.State().Queues.FirstOrDefault(x => x.Id == key);
            if (q != null) return q.DeviceIds;
            if (key != Zones.ZoneLinks.JukeboxGroup) return new List<long>();
        }
        return DevicesOf?.Invoke(key);
    }

    /// <summary>HWMP-130: speakers of several zone keys (union, in key order).</summary>
    private List<long> DevicesOfKeys(List<string> keys) { var ids = new List<long>(); foreach (var k in keys) foreach (var d in TargetDevices(k) ?? new List<long>()) if (!ids.Contains(d)) ids.Add(d); return ids; }
    /// <summary>Queue-first: the distinct queues the given speakers are checked onto.</summary>
    private List<string> QueuesOfDevices(IEnumerable<long> ids)
    {
        var set = ids.ToHashSet(); var qs = new List<string>();
        if (Queues == null || set.Count == 0) return qs;
        foreach (var sp in Queues.State().Speakers) if (set.Contains(sp.Id) && !string.IsNullOrEmpty(sp.QueueId) && !qs.Contains(sp.QueueId!)) qs.Add(sp.QueueId!);
        return qs;
    }
    /// <summary>HWMP-130: stop the music of every picked zone (the queues its speakers listen to, or its older playback group), each conductor once.</summary>
    private void StopKeys(List<string> keys)
    {
        var done = new HashSet<Playback.Conductor>();
        void Stop(Playback.Conductor? c) { if (c != null && done.Add(c)) c.Stop(); }
        foreach (var k in keys)
        {
            var routed = RoutedConds(k);
            if (routed == null) { Stop(Cond(k)); continue; }
            foreach (var c in routed) Stop(c);
            // Preserve older split-zone playback without stopping an unrelated Main Queue.
            if (k.StartsWith("g:"))
            {
                var legacy = Cond(k);
                if (!ReferenceEquals(legacy, _cond) && !legacy.GroupId.StartsWith("q:") && legacy.GroupId != Zones.ZoneLinks.JukeboxGroup) Stop(legacy);
            }
        }
        // The queue whose song was timed must stop even if its speakers were moved while the timer ran.
        if (_timedQueue != null && AllConds != null) Stop(AllConds().FirstOrDefault(c => c.GroupId == _timedQueue));
    }

    private void StopEverywhere()
    {
        var done = new HashSet<Playback.Conductor> { _cond };
        var all = new List<Playback.Conductor> { _cond };
        if (Queues != null) foreach (var q in Queues.State().Queues) if (QueueConductor(q.Id) is { } c && done.Add(c)) all.Add(c);
        if (AllConds != null) foreach (var c in AllConds()) if (done.Add(c)) all.Add(c);
        List<Exception>? errors = null;
        foreach (var c in all)
        {
            try { c.Stop(); }
            catch (Exception ex) { (errors ??= new()).Add(ex); }
        }
        if (errors != null) throw new AggregateException(errors);
    }

    public void Tick()
    {
        lock (_l)
        {
            if (EndsAt is not DateTime e) return;
            var left = (e - Clock()).TotalSeconds;
            var multi = ZoneKeys.Count >= 2;
            var targets = ZoneIds ?? (multi ? DevicesOfKeys(ZoneKeys) : ZoneKey != null ? TargetDevices(ZoneKey) : null) ?? _zones.Zones().Where(z => z.Enabled).Select(z => z.Id).ToList();
            if (left <= 0)
            {
                try
                {
                    if (multi) StopKeys(ZoneKeys);                           // HWMP-130: every picked zone, nothing else
                    else if (ZoneKey != null && Queues != null) StopKeys(new List<string> { ZoneKey });
                    else if (ZoneKey != null) Cond(ZoneKey).Stop();      // a zone's timer stops that zone's music (its speakers keep their on / off state)
                    else if (ZoneIds == null) StopEverywhere(); else foreach (var z in ZoneIds) _zones.Patch(z, null, null, null, false);
                }
                finally
                {
                    Restore(); _timedQueue = null; EndsAt = null; Mode = "off"; ZoneIds = null; ZoneKey = null; ZoneKeys = new(); _ev.Publish("zones"); Publish();
                }
                return;
            }
            if (left <= FadeSec)
            {
                if (Queues != null && ZoneIds == null && !multi && ZoneKey == null)
                    foreach (var q in Queues.State().Queues) foreach (var d in q.DeviceIds) if (!targets.Contains(d)) targets.Add(d);
                if (Queues != null && ZoneIds == null && !multi && ZoneKey == null && RoutedJukebox?.Invoke() != null)
                    foreach (var d in RoutedJukeboxSpeakers?.Invoke() ?? new List<long>()) if (!targets.Contains(d)) targets.Add(d);
                _saved ??= new Dictionary<long, double>();
                foreach (var z in _zones.Zones()) if (targets.Contains(z.Id) && !_saved.ContainsKey(z.Id)) _saved[z.Id] = z.Volume;
                foreach (var (id, v) in _saved) _zones.Patch(id, null, v * Math.Clamp(left / FadeSec, 0, 1), null, null);
                _ev.Publish("zones");
            }
        }
    }

    private void Restore() { if (_saved == null) return; foreach (var (id, v) in _saved) _zones.Patch(id, null, v, null, null); _saved = null; }
    private void Publish() => _ev.Publish("sleep", State());
}
