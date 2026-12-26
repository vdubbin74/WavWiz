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
    private Playback.Conductor Cond(string? key) => CondFor?.Invoke(key) ?? _cond;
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
    public string? Set(string? mode, double? minutes, List<long>? zoneIds, string? zoneKey = null, List<string>? zoneKeys = null)
    {
        lock (_l)
        {
            Restore();
            var now = Clock();
            if (mode == "off" || (mode == null && (minutes ?? 0) <= 0)) { EndsAt = null; Mode = "off"; ZoneIds = null; ZoneKey = null; ZoneKeys = new(); Publish(); return null; }
            var keys = (zoneKeys ?? new List<string>()).Where(k => !string.IsNullOrWhiteSpace(k)).Select(k => k.Trim()).Distinct().ToList();
            if (keys.Count == 1) zoneKey = keys[0];
            double ms;
            if (mode is "song" or "album")
            {
                zoneKey = string.IsNullOrWhiteSpace(zoneKey) ? null : zoneKey;
                // HWMP-130: "after this song" on several zones follows the first picked zone that is playing (else the first one)
                var tc = keys.Count >= 2 ? keys.Select(k => Cond(k)).FirstOrDefault(c => { var n0 = c.Now(); return n0.Item != null && n0.State != "stopped"; }) ?? Cond(keys[0]) : Cond(zoneKey);
                var np = tc.Now(); var q = tc.Queue();
                if (np.Item == null || np.State == "stopped") return "Nothing is playing.";
                if (Playback.Conductor.IsLive(np.Item.Kind)) return "End of song doesn't work for radio. Pick a time instead.";
                var (song, album) = Remaining(q, np.Index, np.PositionMs, np.DurationMs); ms = mode == "song" ? song : album;
            }
            else { if (minutes is not double m || m <= 0 || m > 24 * 60) return "Pick 1 minute to 24 hours."; ms = m * 60_000; mode = "minutes"; }
            EndsAt = now.AddMilliseconds(ms); Mode = mode!; ZoneIds = zoneIds is { Count: > 0 } ? zoneIds : null; ZoneKey = string.IsNullOrWhiteSpace(zoneKey) ? null : zoneKey;
            if (keys.Count >= 2) { ZoneKeys = keys; ZoneKey = null; ZoneIds = null; } else ZoneKeys = new();
            Publish(); return null;
        }
    }

    /// <summary>HWMP-130: speakers of several zone keys (union, in key order).</summary>
    private List<long> DevicesOfKeys(List<string> keys) { var ids = new List<long>(); foreach (var k in keys) foreach (var d in DevicesOf?.Invoke(k) ?? new List<long>()) if (!ids.Contains(d)) ids.Add(d); return ids; }
    /// <summary>Queue-first: the distinct queues the given speakers are checked onto.</summary>
    private List<string> QueuesOfDevices(IEnumerable<long> ids)
    {
        var set = ids.ToHashSet(); var qs = new List<string>();
        if (Queues == null || set.Count == 0) return qs;
        foreach (var sp in Queues.State().Speakers) if (set.Contains(sp.Id) && !string.IsNullOrEmpty(sp.QueueId) && !qs.Contains(sp.QueueId!)) qs.Add(sp.QueueId!);
        return qs;
    }
    /// <summary>HWMP-130: stop the music of every picked zone (its playback group and the queues its speakers listen to), each conductor once.</summary>
    private void StopKeys(List<string> keys)
    {
        var done = new HashSet<Playback.Conductor>();
        foreach (var k in keys) { var c = Cond(k); if (done.Add(c)) c.Stop(); }
        if (Queues != null) foreach (var q in QueuesOfDevices(DevicesOfKeys(keys))) { var c = QueueCond?.Invoke(q); if (c != null && done.Add(c)) c.Stop(); }
    }

    public void Tick()
    {
        lock (_l)
        {
            if (EndsAt is not DateTime e) return;
            var left = (e - Clock()).TotalSeconds;
            var multi = ZoneKeys.Count >= 2;
            var targets = ZoneIds ?? (multi ? DevicesOfKeys(ZoneKeys) : ZoneKey != null ? DevicesOf?.Invoke(ZoneKey) : null) ?? _zones.Zones().Where(z => z.Enabled).Select(z => z.Id).ToList();
            if (left <= 0)
            {
                if (multi) StopKeys(ZoneKeys);                           // HWMP-130: every picked zone, nothing else
                else if (ZoneKey != null) Cond(ZoneKey).Stop();      // a zone's timer stops that zone's music (its speakers keep their on / off state)
                else if (ZoneIds == null) _cond.Stop(); else foreach (var z in ZoneIds) _zones.Patch(z, null, null, null, false);
                Restore(); EndsAt = null; Mode = "off"; ZoneIds = null; ZoneKey = null; ZoneKeys = new(); _ev.Publish("zones"); Publish(); return;
            }
            if (left <= FadeSec)
            {
                _saved ??= _zones.Zones().Where(z => targets.Contains(z.Id)).ToDictionary(z => z.Id, z => z.Volume);
                foreach (var (id, v) in _saved) _zones.Patch(id, null, v * Math.Clamp(left / FadeSec, 0, 1), null, null);
                _ev.Publish("zones");
            }
        }
    }

    private void Restore() { if (_saved == null) return; foreach (var (id, v) in _saved) _zones.Patch(id, null, v, null, null); _saved = null; }
    private void Publish() => _ev.Publish("sleep", State());
}
