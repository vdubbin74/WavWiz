using System.Globalization;
using System.Text.Json;
using WavWiz.Server.Api;
using WavWiz.Server.Media;
namespace WavWiz.Server.Features;

/// <summary>Pure schedule maths (unit tested): the next run on the SERVER clock, across midnight, weekend-only and once-only.</summary>
public static class ScheduleMath
{
    public static bool IsHm(string t) => t.Length == 5 && t[2] == ':' && int.TryParse(t.AsSpan(0, 2), out var h) && int.TryParse(t.AsSpan(3, 2), out var m) && h is >= 0 and <= 23 && m is >= 0 and <= 59;
    public static bool IsDate(string? d) => d != null && DateTime.TryParseExact(d, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out _);

    /// <summary>Next time this schedule fires strictly after <paramref name="now"/> (local server time), or null (disabled / once-only in the past).
    /// skipUntil: occurrences at or before it are skipped ("Skip next").</summary>
    public static DateTime? NextRun(bool enabled, string days, string hm, string? onceDate, DateTime? skipUntil, DateTime now)
    {
        if (!enabled || !IsHm(hm)) return null;
        var t = TimeSpan.ParseExact(hm, "hh\\:mm", CultureInfo.InvariantCulture);
        if (IsDate(onceDate))
        {
            var at = DateTime.ParseExact(onceDate!, "yyyy-MM-dd", CultureInfo.InvariantCulture) + t;
            return at > now && (skipUntil == null || at > skipUntil) ? at : null;
        }
        for (int i = 0; i <= 14; i++)
        {
            var d = now.Date.AddDays(i); var at = d + t;
            if (at <= now) continue;
            if (!days.Contains(((int)d.DayOfWeek).ToString())) continue;
            if (skipUntil != null && at <= skipUntil) continue;
            return at;
        }
        return null;
    }

    /// <summary>Does it fire in this local minute?</summary>
    public static bool DueAt(string days, string hm, string? onceDate, DateTime minute)
    {
        if (minute.ToString("HH:mm", CultureInfo.InvariantCulture) != hm) return false;
        if (IsDate(onceDate)) return minute.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture) == onceDate;
        return days.Contains(((int)minute.DayOfWeek).ToString());
    }

    /// <summary>Volume of a fade ramp at time <paramref name="sec"/> after start (linear, reaches end exactly at fadeSec).</summary>
    public static double Ramp(double start, double end, double fadeSec, double sec) => fadeSec <= 0 ? end : start + (end - start) * Math.Clamp(sec / fadeSec, 0, 1);

    /// <summary>A plain-English label for an action key (never "all_off" in the UI).</summary>
    public static string Label(string action) => action switch
    {
        "play" => "Play something", "play_radio" => "Play radio", "scene" => "Apply a scene", "volumes" => "Set volumes", "stop" => "Stop playback", "all_off" => "All off", _ => action
    };
}

/// <summary>Time-of-day schedules and alarms (0.3.0: play action, once-only, skip next, fade ramp, snooze/stop, auto-stop). Evaluated every second.</summary>
public sealed class ScheduleService
{
    public static readonly string[] Actions = { "play", "play_radio", "stop", "scene", "volumes", "all_off" };
    private readonly Db _db;
    private readonly Zones.ZoneManager _zones;
    private readonly Playback.Conductor _cond;
    private readonly EventHub _ev;
    private readonly object _l = new();
    /// <summary>Resolves a play source to queue items (wired to PlaybackApi.ResolveItems). Tests inject a fake.</summary>
    public Func<JsonElement, List<QueueItem>>? Resolve { get; set; }
    public Func<DateTime> Clock { get; set; } = () => DateTime.Now;
    /// <summary>0.4.0: the Conductor a zone key ("g:3" / "jukebox" / null = everything) plays in, the key's devices, its name, and "stop every group". Wired by the server; tests may leave them (house group).</summary>
    public Func<string?, Playback.Conductor>? CondFor { get; set; }
    public Func<string?, List<long>?>? DevicesOf { get; set; }
    public Func<string?, string?>? KeyName { get; set; }
    public Action? StopAll { get; set; }
    /// <summary>HWMP-124: Queue-first playback. Set by the host; used when an alarm / schedule targets SEVERAL zones (zoneKeys): the queues those zones'
    /// speakers listen to are played / stopped, and the speakers are checked onto the queue the alarm plays on.</summary>
    public Zones.QueueService? Queues { get; set; }
    public Func<string, Playback.Conductor?>? QueueCond { get; set; }
    private Playback.Conductor? CondOfQueue(string q) => QueueCond?.Invoke(q) ?? (q == Playback.Conductor.DefaultGroupId ? _cond : null);
    private Playback.Conductor CondOf(string? key) => CondFor?.Invoke(key) ?? _cond;
    private static string? KeyIn(string payloadJson) { try { using var d = JsonDocument.Parse(string.IsNullOrWhiteSpace(payloadJson) ? "{}" : payloadJson); var k = d.RootElement.Str("zoneKey"); return string.IsNullOrWhiteSpace(k) ? null : k; } catch { return null; } }
    /// <summary>HWMP-124: every zone key a schedule targets. "zoneKeys" (array) wins when it names 2+ zones; otherwise the legacy single "zoneKey".
    /// Empty = everywhere. Payloads saved before zoneKeys existed behave exactly as before.</summary>
    public static List<string> KeysIn(string payloadJson)
    {
        var list = new List<string>();
        try
        {
            using var d = JsonDocument.Parse(string.IsNullOrWhiteSpace(payloadJson) ? "{}" : payloadJson);
            if (d.RootElement.ValueKind == JsonValueKind.Object && d.RootElement.TryGetProperty("zoneKeys", out var arr) && arr.ValueKind == JsonValueKind.Array)
                foreach (var e in arr.EnumerateArray()) if (e.ValueKind == JsonValueKind.String && !string.IsNullOrWhiteSpace(e.GetString()) && !list.Contains(e.GetString()!)) list.Add(e.GetString()!.Trim());
        }
        catch { }
        if (list.Count >= 2) return list;
        var k = KeyIn(payloadJson); return k != null ? new List<string> { k } : list;
    }
    /// <summary>Speakers of several zone keys (union, in key order).</summary>
    private List<long> DevicesOfKeys(List<string> keys) { var ids = new List<long>(); foreach (var k in keys) foreach (var d in DevicesOf?.Invoke(k) ?? new List<long>()) if (!ids.Contains(d)) ids.Add(d); return ids; }
    /// <summary>Queue-first: the distinct queues the given speakers are checked onto.</summary>
    private List<string> QueuesOfDevices(IEnumerable<long> ids)
    {
        var set = ids.ToHashSet(); var qs = new List<string>();
        if (Queues == null || set.Count == 0) return qs;
        foreach (var sp in Queues.State().Speakers) if (set.Contains(sp.Id) && !string.IsNullOrEmpty(sp.QueueId) && !qs.Contains(sp.QueueId!)) qs.Add(sp.QueueId!);
        return qs;
    }
    private void StopRinging(Ringing a)
    {
        if (a.ZoneKeys.Count < 2) { CondOf(a.ZoneKey).Stop(); return; }
        var done = new HashSet<Playback.Conductor>();
        foreach (var k in a.ZoneKeys) { var c = CondOf(k); if (done.Add(c)) c.Stop(); }
        if (Queues != null) foreach (var q in QueuesOfDevices(a.Zones)) { var c = CondOfQueue(q); if (c != null && done.Add(c)) c.Stop(); }
    }

    public sealed class Ringing { public long Id; public string Name = ""; public DateTime StartedAt; public double StartVol, EndVol, FadeSec; public List<long> Zones = new();
        public int SnoozeMin = 9; public int AutoStopMin = 30; public DateTime? SnoozedUntil; public string Payload = "{}"; public double Progress; public string? ZoneKey; public List<string> ZoneKeys = new();
        /// <summary>HWMP-124 (t3654u): fade each speaker up to its own volume (the volume it had, or the scene set) instead of one start/end volume.</summary>
        public bool FadeToOwn; public Dictionary<long, double> OwnTargets = new(); }
    public Ringing? Active { get; private set; }

    public ScheduleService(Db db, Zones.ZoneManager zones, Playback.Conductor cond, EventHub ev) { _db = db; _zones = zones; _cond = cond; _ev = ev; }

    private sealed record Row(long Id, string Name, bool Enabled, string Days, string Time, string Action, string Payload, string? LastRunAt, string CreatedAt, string? OnceDate, string? SkipUntil, string? LastResult);
    private List<Row> Rows(string where = "", params (string, object?)[] ps) => _db.Query($"SELECT id,name,enabled,days,time_hm,action,payload_json,last_run_at,created_at,once_date,skip_until,last_result FROM schedule {where} ORDER BY time_hm,id",
        r => new Row(r.GetInt64(0), r.GetString(1), r.GetInt32(2) != 0, r.GetString(3), r.GetString(4), r.GetString(5), r.IsDBNull(6) ? "{}" : r.GetString(6), r.IsDBNull(7) ? null : r.GetString(7), r.GetString(8),
            r.IsDBNull(9) ? null : r.GetString(9), r.IsDBNull(10) ? null : r.GetString(10), r.IsDBNull(11) ? null : r.GetString(11)), ps);
    private static DateTime? Dt(string? s) => s != null && DateTime.TryParse(s, CultureInfo.InvariantCulture, DateTimeStyles.None, out var d) ? d : null;

    public object List()
    {
        var now = Clock();
        return Rows().Select(r =>
        {
            var next = ScheduleMath.NextRun(r.Enabled, r.Days, r.Time, r.OnceDate, Dt(r.SkipUntil), now); var zk = KeyIn(r.Payload);
            var skippedAt = Dt(r.SkipUntil) is DateTime su && su > now ? ScheduleMath.NextRun(r.Enabled, r.Days, r.Time, r.OnceDate, null, now) : null;
            return new { id = r.Id, name = r.Name, enabled = r.Enabled, days = r.Days, time = r.Time, action = r.Action, actionLabel = ScheduleMath.Label(r.Action),
                payload = JsonDocument.Parse(string.IsNullOrWhiteSpace(r.Payload) ? "{}" : r.Payload).RootElement.Clone(), lastRunAt = r.LastRunAt, createdAt = r.CreatedAt,
                zoneKey = zk, zoneName = KeyName?.Invoke(zk), onceDate = r.OnceDate, skipUntil = r.SkipUntil, lastResult = r.LastResult, alarm = r.Action == "play",
                sceneSchedule = SceneSchedOf(r.Action, r.Payload) != null, startOn = SceneSchedOf(r.Action, r.Payload)?.StartOn, offTime = SceneSchedOf(r.Action, r.Payload)?.OffTime,
                nextRunAt = next?.ToString("yyyy-MM-dd'T'HH:mm:ss", CultureInfo.InvariantCulture), skippedRunAt = skippedAt?.ToString("yyyy-MM-dd'T'HH:mm:ss", CultureInfo.InvariantCulture) };
        }).OrderBy(x => x.nextRunAt ?? "9999").ThenBy(x => x.id).ToList();
    }

    public object ClockDto() => new { now = Clock().ToString("yyyy-MM-dd'T'HH:mm:ss", CultureInfo.InvariantCulture), server = Environment.MachineName };
    public object AlarmState() => Active is { } a ? new { id = a.Id, name = a.Name, ringing = a.SnoozedUntil == null, snoozedUntil = a.SnoozedUntil?.ToString("yyyy-MM-dd'T'HH:mm:ss", CultureInfo.InvariantCulture),
        zoneKey = a.ZoneKey, zoneName = KeyName?.Invoke(a.ZoneKey), startedAt = a.StartedAt.ToString("yyyy-MM-dd'T'HH:mm:ss", CultureInfo.InvariantCulture), progress = Math.Round(a.Progress, 3), snoozeMin = a.SnoozeMin, endVol = a.EndVol } : null!;

    private static string? Validate(JsonElement b, bool create, out string? days, out string? once)
    {
        days = b.Str("days"); once = b.Str("onceDate");
        if (create && (b.Str("name") ?? "").Trim().Length is 0 or > 60) return "Give it a name (up to 60 characters).";
        if (b.Str("action") is string a && !Actions.Contains(a)) return "Pick what should happen.";
        if (once != null && once != "" && !ScheduleMath.IsDate(once)) return "The date must look like 2026-10-31.";
        if (days != null && (days.Any(c => c is < '0' or > '6') || days.Distinct().Count() != days.Length)) return "Days must be 0-6 (Sunday-Saturday).";
        if (days != null && days.Length == 0 && string.IsNullOrEmpty(once)) return "Pick at least one day.";
        return null;
    }

    public (long Id, string? Err) Create(JsonElement b)
    {
        var err = Validate(b, true, out var days, out var once); if (err != null) return (0, err);
        var name = b.Str("name")!.Trim();
        var time = b.Str("time") ?? b.Str("timeHm") ?? "";
        var action = b.Str("action") ?? ""; if (!Actions.Contains(action)) return (0, "Pick what should happen.");
        var payload0 = b.Prop("payload") is JsonElement p0 ? p0.GetRawText() : "{}";
        if (SceneSchedOf(action, payload0) is { StartOn: false } so0 && so0.OffTime != null && !ScheduleMath.IsHm(time)) time = so0.OffTime;   // off only
        if (!ScheduleMath.IsHm(time)) return (0, "time must be HH:MM (24-hour)");
        if (ValidateSceneSched(b, action, payload0, time) is string se0) return (0, se0);
        days ??= "0123456"; if (string.IsNullOrEmpty(once)) once = null;
        var payload = b.Prop("payload") is JsonElement p ? p.GetRawText() : "{}";
        var id = _db.Insert("INSERT INTO schedule(name,enabled,days,time_hm,action,payload_json,created_at,once_date) VALUES($n,$e,$d,$t,$a,$p,$c,$o)",
            ("$n", name), ("$e", b.Bool("enabled") != false ? 1 : 0), ("$d", days), ("$t", time), ("$a", action), ("$p", payload), ("$c", DateTimeOffset.UtcNow.ToString("O")), ("$o", once));
        _ev.Publish("schedules"); return (id, null);
    }

    public string? Update(long id, JsonElement b)
    {
        if (Convert.ToInt32(_db.Scalar("SELECT COUNT(*) FROM schedule WHERE id=$i", ("$i", id))) == 0) return "schedule not found";
        var err = Validate(b, false, out var days, out var once); if (err != null) return err;
        if (b.Str("name") is string n) { n = n.Trim(); if (n.Length is 0 or > 60) return "Give it a name (up to 60 characters)."; _db.Exec("UPDATE schedule SET name=$n WHERE id=$i", ("$n", n), ("$i", id)); }
        var timeVal = b.Str("time") ?? b.Str("timeHm");
        if (timeVal != null) { if (!ScheduleMath.IsHm(timeVal)) return "time must be HH:MM (24-hour)"; _db.Exec("UPDATE schedule SET time_hm=$t WHERE id=$i", ("$t", timeVal), ("$i", id)); }
        if (b.Str("action") is string a) _db.Exec("UPDATE schedule SET action=$a WHERE id=$i", ("$a", a), ("$i", id));
        if (days != null && days.Length > 0) _db.Exec("UPDATE schedule SET days=$d WHERE id=$i", ("$d", days), ("$i", id));
        if (b.Prop("onceDate") is JsonElement) _db.Exec("UPDATE schedule SET once_date=$o WHERE id=$i", ("$o", string.IsNullOrEmpty(once) ? null : once), ("$i", id));
        if (b.Bool("enabled") is bool en) _db.Exec("UPDATE schedule SET enabled=$e, skip_until=CASE WHEN $e=1 THEN skip_until ELSE NULL END WHERE id=$i", ("$e", en ? 1 : 0), ("$i", id));
        if (b.Prop("payload") is JsonElement p) _db.Exec("UPDATE schedule SET payload_json=$p WHERE id=$i", ("$p", p.GetRawText()), ("$i", id));
        {   // HWMP-167: check the saved scene schedule (start / off) as a whole
            var cur = Rows("WHERE id=$i", ("$i", id)).FirstOrDefault();
            if (cur != null && ValidateSceneSched(b, cur.Action, cur.Payload, cur.Time) is string se) return se;
        }
        _ev.Publish("schedules"); return null;
    }

    public string? Delete(long id) { _db.Exec("DELETE FROM schedule WHERE id=$i", ("$i", id)); _ev.Publish("schedules"); return null; }

    /// <summary>Names of schedules that use a scene (scene delete returns 409 with them unless forced).</summary>
    public List<string> UsingScene(long sceneId) => Rows().Where(r => { try { using var d = JsonDocument.Parse(r.Payload); return d.RootElement.Long("sceneId") == sceneId; } catch { return false; } }).Select(r => r.Name).ToList();

    /// <summary>Skip the next occurrence (toggle: calling again clears the skip).</summary>
    public (bool Skipped, string? Err) Skip(long id)
    {
        var r = Rows("WHERE id=$i", ("$i", id)).FirstOrDefault(); if (r == null) return (false, "schedule not found");
        var now = Clock();
        if (Dt(r.SkipUntil) is DateTime su && su > now) { _db.Exec("UPDATE schedule SET skip_until=NULL WHERE id=$i", ("$i", id)); _ev.Publish("schedules"); return (false, null); }
        var next = ScheduleMath.NextRun(r.Enabled, r.Days, r.Time, r.OnceDate, null, now); if (next == null) return (false, "Nothing to skip.");
        _db.Exec("UPDATE schedule SET skip_until=$s WHERE id=$i", ("$s", next.Value.ToString("yyyy-MM-dd'T'HH:mm:ss", CultureInfo.InvariantCulture)), ("$i", id));
        _ev.Publish("schedules"); return (true, null);
    }

    public string? RunNow(long id, double? testFadeSec = null)
    {
        var r = Rows("WHERE id=$i", ("$i", id)).FirstOrDefault(); if (r == null) return "schedule not found";
        lock (_l)
        {
            if (SceneSchedOf(r.Action, r.Payload) is { StartOn: false } so)
            {   // HWMP-167: "Test now" on an off-only schedule stops playback on the scene's speakers
                var ids = so.SceneId is long sid ? new SceneService(_db, _zones, _ev).SceneSpeakerIds(sid) : new List<long>();
                StopSpeakers(ids); Record(r.Id, Clock(), "Stopped playback on the scene's speakers"); _ev.Publish("zones"); _ev.Publish("now"); return null;
            }
            var res = Run(r.Id, r.Name, r.Action, r.Payload, Clock(), testFadeSec); Record(r.Id, Clock(), res);
        }
        return null;
    }

    public string? Snooze()
    {
        lock (_l)
        {
            if (Active is not { } a) return "No alarm is ringing.";
            a.SnoozedUntil = Clock().AddMinutes(Math.Clamp(a.SnoozeMin, 1, 60)); StopRinging(a);
            _ev.Publish("alarm", AlarmState()); return null;
        }
    }
    public string? StopAlarm() { lock (_l) { if (Active == null) return "No alarm is ringing."; var a0 = Active; Active = null; StopRinging(a0); _ev.Publish("alarm", new { stopped = true }); return null; } }

    private DateTime _lastMinute = DateTime.MinValue;
    /// <summary>Called every second by the server timer (and by tests with a fake time).</summary>
    public void Tick(DateTimeOffset localNowOff)
    {
        var now = localNowOff.DateTime;
        lock (_l)
        {
            RampActive(now);
            var minute = new DateTime(now.Year, now.Month, now.Day, now.Hour, now.Minute, 0);
            if (minute == _lastMinute) return; _lastMinute = minute;
            TickSceneOffs(minute);   // HWMP-167: off times of scene schedules
            foreach (var s in Rows("WHERE enabled=1"))
            {
                if (!ScheduleMath.DueAt(s.Days, s.Time, s.OnceDate, minute)) continue;
                var ss0 = SceneSchedOf(s.Action, s.Payload);
                if (ss0 is { StartOn: false }) continue;   // HWMP-167: off-only schedule: time_hm is its off time, handled above
                // never twice in the same minute (also across a restart)
                if (Dt(s.LastRunAt) is DateTime lr && new DateTime(lr.Year, lr.Month, lr.Day, lr.Hour, lr.Minute, 0) == minute) continue;
                if (Dt(s.SkipUntil) is DateTime su && minute <= su)
                {
                    if (ss0 is { OffOn: true }) _skippedStart[s.Id] = minute;   // HWMP-167: the off time of this occurrence is skipped too
                    _db.Exec("UPDATE schedule SET skip_until=NULL, last_run_at=$t, last_result=$r WHERE id=$i", ("$t", minute.ToString("yyyy-MM-dd'T'HH:mm:ss", CultureInfo.InvariantCulture)), ("$r", "Skipped"), ("$i", s.Id));
                    _ev.Publish("schedules"); continue;
                }
                string res; try { res = Run(s.Id, s.Name, s.Action, s.Payload, now, null); } catch (Exception e) { res = "Failed: " + e.Message; }
                Record(s.Id, minute, res);
                // once-only alarms switch themselves off; a once-only scene schedule with a later off time waits for that off time
                if (s.OnceDate != null && !(ss0 is { OffOn: true, StartOn: true })) _db.Exec("UPDATE schedule SET enabled=0 WHERE id=$i", ("$i", s.Id));
                _ev.Publish("schedules");
            }
        }
    }

    private void Record(long id, DateTime at, string result) =>
        _db.Exec("UPDATE schedule SET last_run_at=$t, last_result=$r WHERE id=$i", ("$t", at.ToString("yyyy-MM-dd'T'HH:mm:ss", CultureInfo.InvariantCulture)), ("$r", result), ("$i", id));

    private void RampActive(DateTime now)
    {
        if (Active is not { } a) return;
        if (a.SnoozedUntil is DateTime su)
        {
            if (now < su) return;
            a.SnoozedUntil = null; a.StartedAt = now; StartPlay(a.Payload, a, now);   // snooze re-fire
            _ev.Publish("alarm", AlarmState()); return;
        }
        var sec = (now - a.StartedAt).TotalSeconds;
        if (a.AutoStopMin > 0 && sec >= a.AutoStopMin * 60) { Active = null; StopRinging(a); _ev.Publish("alarm", new { stopped = true, auto = true }); return; }
        a.Progress = a.FadeSec <= 0 ? 1 : Math.Clamp(sec / a.FadeSec, 0, 1);
        if (a.FadeSec > 0 && sec <= a.FadeSec + 1)
        {
            if (a.FadeToOwn) { foreach (var z in a.Zones) _zones.Patch(z, null, ScheduleMath.Ramp(0, a.OwnTargets.TryGetValue(z, out var tv) ? tv : a.EndVol, a.FadeSec, sec), null, null); }
            else { var v = ScheduleMath.Ramp(a.StartVol, a.EndVol, a.FadeSec, sec); foreach (var z in a.Zones) _zones.Patch(z, null, v, null, null); }
            _ev.Publish("zones");
        }
    }

    private string Run(long id, string name, string action, string payloadJson, DateTime now, double? testFadeSec)
    {
        using var doc = JsonDocument.Parse(string.IsNullOrWhiteSpace(payloadJson) ? "{}" : payloadJson);
        var p = doc.RootElement; string result = "OK"; var zkey = KeyIn(payloadJson); var cond = CondOf(zkey);
        var zkeys = KeysIn(payloadJson); var multi = zkeys.Count >= 2;   // HWMP-124: several zones picked
        switch (action)
        {
            case "stop":
            {
                // HWMP-125: speaker-first stop — stop the queues those selected speakers are on (spans zones or ungrouped)
                var stopDevs = p.LongList("deviceIds") ?? new List<long>();
                if (stopDevs.Count > 0 && Queues != null)
                {
                    var done = new HashSet<Playback.Conductor>();
                    foreach (var q in QueuesOfDevices(stopDevs)) { var c = CondOfQueue(q); if (c != null && done.Add(c)) c.Stop(); }
                    if (done.Count == 0) cond.Stop();
                }
                else
                {
                    cond.Stop();   // 0.4.0: only the target zone's music when the schedule names one
                    if (multi)   // HWMP-124: every picked zone, plus the queues its speakers listen to (queue-first)
                    {
                        var done = new HashSet<Playback.Conductor> { cond };
                        foreach (var k in zkeys) { var c = CondOf(k); if (done.Add(c)) c.Stop(); }
                        foreach (var q in QueuesOfDevices(DevicesOfKeys(zkeys))) { var c = CondOfQueue(q); if (c != null && done.Add(c)) c.Stop(); }
                    }
                }
                break;
            }
            case "all_off":
                if (StopAll != null) StopAll(); else _cond.Stop();   // everything off stops every playback group
                foreach (var z in _zones.Zones()) _zones.Patch(z.Id, null, null, null, false);
                break;
            case "play_radio":
            {
                var rid = p.Long("radioId");
                if (rid != null) { var it = cond.StationToItem(rid.Value); if (it != null) cond.PlayItems(new[] { it }); else result = "Station not found"; }
                break;
            }
            case "scene":
            {
                var sid = p.Long("sceneId");
                // HWMP-167: a scheduled scene changes only its own speakers (a later scene overrides only its members)
                if (sid != null) result = new SceneService(_db, _zones, _ev).ApplyMembers(sid.Value) ?? "OK";
                break;
            }
            case "volumes":
                if (p.Prop("devices") is JsonElement arr && arr.ValueKind == JsonValueKind.Array)
                    foreach (var e in arr.EnumerateArray())
                    {
                        var did = e.Long("deviceId") ?? e.Long("id"); if (did == null) continue;
                        _zones.Patch(did.Value, null, e.Num("volume"), null, e.Bool("enabled"));
                    }
                break;
            case "play":
            {
                var a = new Ringing { Id = id, Name = name, StartedAt = now, Payload = payloadJson,
                    StartVol = Math.Clamp(p.Num("startVol") ?? 10, 0, 100), EndVol = Math.Clamp(p.Num("endVol") ?? 40, 0, 100),
                    FadeToOwn = p.Bool("fadeToOwn") == true,
                    FadeSec = testFadeSec ?? Math.Clamp(p.Num("fadeMin") ?? 0, 0, 30) * 60, SnoozeMin = (int)Math.Clamp(p.Num("snoozeMin") ?? 9, 1, 60), AutoStopMin = (int)Math.Clamp(p.Num("autoStopMin") ?? 30, 0, 24 * 60), ZoneKey = zkey, ZoneKeys = zkeys };
                result = StartPlay(payloadJson, a, now);
                Active = a; _ev.Publish("alarm", AlarmState());
                break;
            }
        }
        _ev.Publish("zones"); _ev.Publish("now");
        return result;
    }

    private string StartPlay(string payloadJson, Ringing a, DateTime now)
    {
        using var doc = JsonDocument.Parse(payloadJson); var p = doc.RootElement;
        if (p.Long("sceneId") is long sc) new SceneService(_db, _zones, _ev).ApplyMembers(sc);   // HWMP-167: the scene's speakers and volumes; other speakers keep theirs
        // HWMP-125: speaker-first payload supports explicit per-speaker target volumes via payload.devices [{deviceId, volume}]
        var explicitTargets = new Dictionary<long, double>();
        var zones = p.LongList("deviceIds") ?? new List<long>();
        var hasExplicitDevs = zones.Count > 0;
        if (p.Prop("devices") is JsonElement devArr && devArr.ValueKind == JsonValueKind.Array)
        {
            foreach (var e in devArr.EnumerateArray())
            {
                var did = e.Long("deviceId") ?? e.Long("id"); if (did == null) continue;
                hasExplicitDevs = true;
                if (!zones.Contains(did.Value)) zones.Add(did.Value);
                if (e.Num("volume") is double v) explicitTargets[did.Value] = Math.Clamp(v, 0, 100);
            }
        }
        if (zones.Count == 0 && p.Long("sceneId") is long sc2) zones = _db.Query("SELECT device_id FROM scene_member WHERE scene_id=$s AND enabled=1", r => r.GetInt64(0), ("$s", sc2));
        // 0.4.0: an alarm for one zone rings in that zone only: its speakers come on, every other zone keeps its own music
        var tz = a.ZoneKey != null ? DevicesOf?.Invoke(a.ZoneKey) : null;
        var multi = a.ZoneKeys.Count >= 2;
        if (multi) tz = DevicesOfKeys(a.ZoneKeys);   // HWMP-124: speakers of every picked zone
        if (zones.Count == 0 && tz is { Count: > 0 }) zones = tz;
        if (zones.Count > 0 && p.Long("sceneId") == null && a.ZoneKey == null) foreach (var z in _zones.Zones()) _zones.Patch(z.Id, null, null, null, zones.Contains(z.Id));
        a.Zones = zones.Count > 0 ? zones : _zones.Zones().Where(z => z.Enabled).Select(z => z.Id).ToList();
        if (a.FadeToOwn)
        {
            // HWMP-124/125: each speaker's target is its configured alarm volume (payload.devices), else its current volume (or scene volume).
            if (a.OwnTargets.Count == 0)
            {
                var vols = _zones.Zones().ToDictionary(d => d.Id, d => d.Volume);
                foreach (var z in a.Zones) a.OwnTargets[z] = explicitTargets.TryGetValue(z, out var ev) ? ev : (vols.TryGetValue(z, out var cv) ? cv : a.EndVol);
            }
            foreach (var z in a.Zones) _zones.Patch(z, null, a.FadeSec > 0 ? 0 : a.OwnTargets[z], null, true);
        }
        else foreach (var z in a.Zones) _zones.Patch(z, null, a.FadeSec > 0 ? a.StartVol : (explicitTargets.TryGetValue(z, out var ev) ? ev : a.EndVol), null, true);
        var src = p.Str("source") ?? "radio";
        var q = new Dictionary<string, object?>();
        switch (src)
        {
            case "playlist": q["kind"] = "playlist"; q["id"] = p.Long("id"); break;
            case "album": q["kind"] = "node"; q["node"] = "album:" + (p.Str("ref") ?? ""); break;
            case "track": q["kind"] = "tracks"; q["ids"] = new[] { p.Long("id") ?? 0 }; break;
            default: q["kind"] = "radio"; q["id"] = p.Long("id") ?? p.Long("radioId"); break;
        }
        var items = Resolve?.Invoke(JsonSerializer.SerializeToElement(q)) ?? new();
        if (items.Count == 0) return "Nothing to play (the source is gone)";
        if ((multi || (hasExplicitDevs && a.ZoneKey != "jukebox")) && Queues != null && a.Zones.Count > 0)
        {
            // HWMP-124/125 (queue-first): check every picked speaker onto the queue the alarm plays on, so they all hear it (even across zones or ungrouped)
            var target = CondOf(a.ZoneKey).GroupId;
            // a legacy zone playback group (zg:N) is not a queue: play on the Main Queue instead
            if (target.StartsWith("zg:")) target = Playback.Conductor.DefaultGroupId;
            foreach (var d in a.Zones) Queues.AssignSpeaker(target, d, true);
            Queues.ApplyRouting();
            (QueueCond?.Invoke(target) ?? CondOf(a.ZoneKey)).PlayItems(items); return "OK";
        }
        CondOf(a.ZoneKey).PlayItems(items);
        if (multi) { var done = new HashSet<Playback.Conductor> { CondOf(a.ZoneKey) }; foreach (var k in a.ZoneKeys) { var c = CondOf(k); if (done.Add(c)) c.PlayItems(items); } }
        return "OK";
    }

    // ---------------- HWMP-167: scene schedules with an optional start time and an optional off time ----------------
    // A scene schedule (action "scene" saved from the new editor, payload.sceneSchedule = true) has:
    //   start: payload.startOn (default true). When on, the row's time_hm is the start time and the scene is applied (its own speakers only).
    //   off:   payload.offOn + payload.offTime "HH:MM". When on, playback stops at that time on the scene's speakers only.
    //   start off + off on = "off only": time_hm holds the off time.
    // Older scene schedules (no sceneSchedule flag) keep working as start-only, exactly as before.
    public sealed record SceneSched(long? SceneId, bool StartOn, bool OffOn, string? OffTime);
    public static SceneSched? SceneSchedOf(string action, string payloadJson)
    {
        if (action != "scene") return null;
        try
        {
            using var d = JsonDocument.Parse(string.IsNullOrWhiteSpace(payloadJson) ? "{}" : payloadJson);
            var p = d.RootElement;
            if (p.ValueKind != JsonValueKind.Object || p.Bool("sceneSchedule") != true) return null;
            var startOn = p.Bool("startOn") ?? true;
            var offTime = p.Str("offTime");
            var offOn = (p.Bool("offOn") ?? !string.IsNullOrEmpty(offTime)) && !string.IsNullOrEmpty(offTime);
            return new SceneSched(p.Long("sceneId"), startOn, offOn, offOn ? offTime : null);
        }
        catch { return null; }
    }
    /// <summary>The off time falls on the day after the start when both are set and the off time is not later than the start (e.g. 10 PM to 1 AM).</summary>
    private static bool OffNextDay(SceneSched ss, string time) => ss.StartOn && ss.OffOn && ss.OffTime != null && string.CompareOrdinal(ss.OffTime, time) <= 0;

    private static string? ValidateSceneSched(JsonElement b, string? action, string? payloadJson, string? time)
    {
        if (action != "scene" || payloadJson == null) return null;
        var ss = SceneSchedOf(action, payloadJson); if (ss == null) return null;
        if (ss.SceneId == null) return "Choose a scene.";
        if (!ss.StartOn && !ss.OffOn) return "Set a start time, an off time, or both.";
        if (ss.StartOn && (time == null || !ScheduleMath.IsHm(time))) return "time must be HH:MM (24-hour)";
        if (ss.OffOn && !ScheduleMath.IsHm(ss.OffTime!)) return "The off time must be HH:MM (24-hour).";
        if (!ss.StartOn && time != null && time != ss.OffTime) return "time must be HH:MM (24-hour)";
        return null;
    }

    /// <summary>Stop playback on the given speakers only. A queue whose every speaker is in the set is stopped; otherwise only the set's
    /// speakers on that queue are switched off (they stop hearing it, the other speakers keep playing). Speakers on no queue are not playing, so they are left as they are.</summary>
    private void StopSpeakers(List<long> ids)
    {
        if (ids.Count == 0) return;
        var set = ids.ToHashSet();
        var done = new HashSet<long>();
        if (Queues != null)
        {
            var byQueue = new Dictionary<string, List<long>>();
            foreach (var sp in Queues.State().Speakers) if (!string.IsNullOrEmpty(sp.QueueId)) { if (!byQueue.TryGetValue(sp.QueueId!, out var l)) byQueue[sp.QueueId!] = l = new(); l.Add(sp.Id); }
            foreach (var (q, members) in byQueue)
            {
                var hit = members.Where(set.Contains).ToList(); if (hit.Count == 0) continue;
                if (hit.Count == members.Count) { CondOfQueue(q)?.Stop(); foreach (var m in members) done.Add(m); }
                else foreach (var m in hit) { _zones.Patch(m, null, null, null, false); done.Add(m); }
            }
        }
        // speakers on no queue are not playing anything: leave their on/off state alone
    }

    private readonly Dictionary<long, DateTime> _lastOff = new();
    private readonly Dictionary<long, DateTime> _skippedStart = new();   // schedule id -> start day of an occurrence skipped with "Skip next"
    /// <summary>Called once per new minute from Tick. Fires the off time of scene schedules.</summary>
    private void TickSceneOffs(DateTime minute)
    {
        foreach (var s in Rows("WHERE enabled=1 AND action='scene'"))
        {
            var ss = SceneSchedOf(s.Action, s.Payload); if (ss == null || !ss.OffOn) continue;
            if (minute.ToString("HH:mm", CultureInfo.InvariantCulture) != ss.OffTime) continue;
            var day = OffNextDay(ss, s.Time) ? minute.AddDays(-1) : minute;   // the start day of this occurrence
            if (ScheduleMath.IsDate(s.OnceDate)) { if (day.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture) != s.OnceDate) continue; }
            else if (!s.Days.Contains(((int)day.DayOfWeek).ToString())) continue;
            if (_lastOff.TryGetValue(s.Id, out var lo) && lo == minute) continue;
            _lastOff[s.Id] = minute;
            if (!ss.StartOn && Dt(s.SkipUntil) is DateTime su && minute <= su)
            {
                _db.Exec("UPDATE schedule SET skip_until=NULL WHERE id=$i", ("$i", s.Id));
                Record(s.Id, minute, "Skipped"); _ev.Publish("schedules"); continue;
            }
            if (ss.StartOn && _skippedStart.TryGetValue(s.Id, out var sk) && sk.Date == day.Date) { _skippedStart.Remove(s.Id); continue; }
            string res;
            try { var ids = ss.SceneId is long sid ? new SceneService(_db, _zones, _ev).SceneSpeakerIds(sid) : new List<long>(); StopSpeakers(ids); res = "Stopped playback on the scene's speakers"; }
            catch (Exception e) { res = "Failed: " + e.Message; }
            if (!ss.StartOn) Record(s.Id, minute, res);
            if (s.OnceDate != null) _db.Exec("UPDATE schedule SET enabled=0 WHERE id=$i", ("$i", s.Id));
            _ev.Publish("zones"); _ev.Publish("now"); _ev.Publish("schedules");
        }
    }

}
