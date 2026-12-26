using System.Collections.Concurrent;
using WavWiz.Core.Clock;
using WavWiz.Core.Protocol;
using WavWiz.Measure;
using WavWiz.Server.Net;
using WavWiz.Server.Zones;
namespace WavWiz.Server.Calibration;

/// <summary>Confidence is ALWAYS 0..1 (0.3.7 L26); SnrDb / PeakDb / RmsDb are the raw numbers of that attempt.</summary>
public sealed record RunResult(string ZoneId, string Kind, bool Ok, double? RawLatencyMs, double Confidence, string? Note, double SnrDb = 0, double PeakDb = -120, double RmsDb = -120);
/// <param name="FasterMs">0.7.1: the speaker sounds this many ms EARLIER than the reference (null = not faster). Calibrate offers to make it the reference.</param>
public sealed record Proposal(long ZoneId, string ZoneName, string DeviceId, double OffsetMs, double ProposedLatencyMs, double SpreadMs, double Confidence, string? Warning, bool Commit, double? FasterMs = null);

public sealed class CalSession
{
    public bool Quick;
    public string Id = Guid.NewGuid().ToString("N")[..16];
    public DateTime Created = DateTime.UtcNow;
    public string Mode = "phone";               // phone | same-recording | ear | pc-mic (0.2.0: the by-ear helper also opens a session so music is paused)
    /// <summary>0.2.0 item 29: music was playing when calibration started (or someone pressed Play mid-session): resume it when the session ends.</summary>
    public bool ResumeAfter;
    /// <summary>0.4.0 Stage 4: the playback groups this session paused (only the groups of the speakers it measures - other zones keep playing).</summary>
    public readonly List<Playback.Conductor> PausedConds = new();
    /// <summary>Group ids still paused when the session ended (kept empty when auto-resumed).</summary>
    public List<string> ResumeGroupIds = new();
    /// <summary>Phase 3: playback groups automatically resumed when the session ended (finish, cancel, or failure).</summary>
    public List<string> ResumedGroupIds = new();
    /// <summary>Phase 3: snapshot of each playing group paused by this session (group id, position ms, queue index).</summary>
    public readonly List<(string GroupId, long PositionMs, int Index)> PausedSnapshots = new();
    /// <summary>Phase 3: target speaker zone ids requested when the session started, so all involved playback groups are snapshotted up front.</summary>
    public readonly List<long> TargetZoneIds = new();
    /// <summary>Phase 3: original AirPlay/Sonos volume and subscription state before the first test chirp, keyed by AirPlay key.</summary>
    public readonly Dictionary<string, (int Volume, bool Subscribed)> AirPlaySaved = new(StringComparer.Ordinal);
    public bool Resumed;
    public bool Ended;
    /// <summary>0.2.0 item 28: a regular user's session may only measure/save their own device (null = admin, no limit).</summary>
    public long? OnlyZoneId;
    public long ReferenceZoneId;
    public string MicSource = "phone", MicProcessing = "unknown";
    public readonly ConcurrentDictionary<string, (long ZoneId, long AtUs, double Distance, string Kind, long RunId)> Pending = new();
    public readonly List<(long Zone, string Kind, double Raw, double Conf)> Runs = new();
    public readonly List<string> Notes = new();
    /// <summary>0.3.7 L24: speakers that stayed silent after every retry (name), and the per-attempt measurements (L25: snr / peak / rms) for the log and the live meter.</summary>
    public readonly HashSet<long> Touched = new();   // 0.4.9 F71: zones that played a test sound (restored when the session ends)
    public readonly List<string> Silent = new(); public readonly List<object> Attempts = new();
    /// <summary>0.3.7 L20: the test sound's own volume (percent); each speaker's max-volume lock caps it.</summary>
    public double TestVolume = 100;   // 0.4.9 F71: full volume by default; caps are bypassed for the test sound only
    public long RunSeq;
    public List<Proposal>? Proposals;
    public readonly object L = new();
    // ---- 0.2.5: live progress (PC-mic runs on the server; a phone mic run reports through the same fields) ----
    public string Phase = "ready";              // ready | running | done | failed | canceled
    public int Step, Steps; public string? Label, Error;
    public readonly List<string> Log = new();
    /// <summary>The "Calibration mic" this session listens with: the Player PC + mic for pc-mic, the phone link for a phone.</summary>
    public string? MicPlayerId, MicId, MicName, LinkToken, MicDevice;
    public bool MicBluetooth;
    public readonly CancellationTokenSource Cancel = new();
    // ---- 0.3.1 B3: guided calibration - before each speaker the run waits for "Ready" (no test sound until then); Skip leaves a speaker's delay
    // unchanged (noted in the summary); Retry re-measures only that speaker. A phone runs its own guided loop and reports skips / retries here.
    public bool Guided = true;
    public readonly HashSet<long> Skipped = new();
    public TaskCompletionSource<string>? Gate;
    public GuidePrompt? Prompt;
    public List<PlanStep>? Plan; public double LevelDb = -20;
}

/// <summary>0.3.1 B3: what the page shows while the run waits: "Step X of N", the speaker, the instruction.</summary>
public sealed record GuidePrompt(int Step, int Steps, long ZoneId, string Name, string Kind, string Text, bool CanSkip);

/// <summary>
/// Phone-mic calibration (spec 8). The server schedules a chirp pattern at a DAC time T on a chosen player, the phone records, the server finds the pattern
/// in the recording. Raw latency = arrival - T - 2.9 ms/m; the saved value is the DIFFERENCE to the reference speaker, so the phone's own input delay cancels.
/// </summary>
public sealed class CalibrationService
{
    private readonly Db _db; private readonly IMonotonicClock _clock; private readonly ZoneManager _zones; private readonly AudioHost _host; private readonly EventHub _ev;
    private readonly ConcurrentDictionary<string, CalSession> _sessions = new();
    private readonly ChirpDetector _det = new();
    public const double DefaultLevelDb = -12;
    public const long LeadUs = 1_500_000;
    public const double PairGapSec = 5.0;

    private readonly Playback.Conductor? _cond;
    /// <summary>Phase 3: server-side AirPlay/Sonos output registry so calibration chirps can play directly to AirPlay/Sonos speakers without an AudioHost PlayerSession.</summary>
    public Func<AirPlay.AirPlayOutputs?>? AirPlayOutputsProvider { get; set; }
    /// <summary>Phase 3: optional callback (e.g. AirPlaySpeakers.Push) invoked after restoring an AirPlay/Sonos speaker so Sonos UPnP volume/DSP/delay return to card state.</summary>
    public Action<string>? AirPlayRestoreHandler { get; set; }
    /// <summary>Phase 3: server log sink (wired to wavwiz-server.log).</summary>
    public Action<string>? Log { get; set; }
    public CalibrationService(Db db, IMonotonicClock clock, ZoneManager zones, AudioHost host, EventHub ev, Playback.Conductor? cond = null) { _db = db; _clock = clock; _zones = zones; _host = host; _ev = ev; _cond = cond;
        // 0.4.9 F71: the server stopped mid-calibration - tell those speakers to put their own volume back once they are reachable again
        var left = CalMarker(); if (left.Count > 0) _ = Task.Run(async () => { for (int i = 0; i < 12 && left.Count > 0; i++) { await Task.Delay(5000); left = left.Where(z => !SendRestore(z)).ToList(); } SetMarker(new()); }); }

    // ---- 0.4.9 F71: a "calibrating" marker (zone ids that played a test sound) so a restart still restores; the stored volume and cap are never changed
    public const string MarkerKey = "cal.active";
    public List<long> CalMarker() { try { return System.Text.Json.JsonSerializer.Deserialize<List<long>>(_db.Setting(MarkerKey) ?? "[]") ?? new(); } catch { return new(); } }
    private void SetMarker(List<long> ids) { try { _db.SetSetting(MarkerKey, System.Text.Json.JsonSerializer.Serialize(ids.Distinct().ToList())); } catch { } }
    private void Mark(CalSession s, long zoneId) { lock (s.L) s.Touched.Add(zoneId); lock (_markL) { var m = CalMarker(); if (!m.Contains(zoneId)) { m.Add(zoneId); SetMarker(m); } } }
    private readonly object _markL = new();
    /// <summary>Tell one zone's player to end the test sound now and restore its volume, mute and EQ. False when it is not reachable.</summary>
    private bool SendRestore(long zoneId) { try { var pid = _zones.ZonePlayer(zoneId); var ps = pid == null ? null : _host.Get(pid); if (ps == null) return false; ps.SendJson(MsgType.CalCmd, new CalCmd("restore", "restore", 0)); return true; } catch { return false; } }
    /// <summary>Restore every speaker this session touched (finish, cancel, failure, timeout), including server-driven AirPlay/Sonos speakers. Safe to call more than once.</summary>
    public void RestoreVolumes(CalSession s)
    {
        List<long> ids; List<(string Key, int Volume, bool Subscribed)> apSaved;
        lock (s.L) { ids = s.Touched.ToList(); s.Touched.Clear(); apSaved = s.AirPlaySaved.Select(kv => (kv.Key, kv.Value.Volume, kv.Value.Subscribed)).ToList(); s.AirPlaySaved.Clear(); }
        foreach (var z in ids) SendRestore(z);
        var outs = AirPlayOutputsProvider?.Invoke();
        foreach (var (key, vol, wasSub) in apSaved)
        {
            try
            {
                outs?.RestoreAfterCalibration(key, vol, wasSub);
                AirPlayRestoreHandler?.Invoke(AirPlay.AirPlayOutputs.PlayerId(key));
                Log?.Invoke($"[cal] session {s.Id}: restored AirPlay/Sonos speaker {key} volume -> {vol}%");
            }
            catch (Exception e) { Log?.Invoke($"[cal] session {s.Id}: failed to restore AirPlay/Sonos speaker {key}: {e.Message}"); }
        }
        lock (_markL) { var others = _sessions.Values.Where(x => x != s && !x.Ended).SelectMany(x => { lock (x.L) return x.Touched.ToList(); }).ToHashSet(); SetMarker(CalMarker().Where(z => !ids.Contains(z) || others.Contains(z)).ToList()); }
    }

    public CalSession? Get(string id) { Purge(); return _sessions.TryGetValue(id, out var s) ? s : null; }
    private void Purge() { foreach (var k in _sessions.Where(x => x.Value.Created < DateTime.UtcNow.AddHours(-1)).Select(x => x.Key).ToList()) if (_sessions.TryGetValue(k, out var old)) End(old, "expired"); }

    /// <summary>0.2.0 item 29 safe rail: chirps must never be drowned by music. Snapshots and pauses each playing playback group involved in calibration so it can auto-resume afterwards.</summary>
    public void Quiet(CalSession s)
    {
        if (_cond == null || s.Ended) return;
        // 0.4.0 Stage 4: pause ONLY the playback groups of the speakers this session plays test sounds on (and the reference). Another zone's music is left alone.
        foreach (var c in InvolvedConds(s))
            if (c.State == Playback.PlayState.Playing)
            {
                var snap = c.Now();
                c.Pause();
                lock (s.L)
                {
                    s.ResumeAfter = true;
                    if (!s.PausedConds.Contains(c))
                    {
                        s.PausedConds.Add(c);
                        s.PausedSnapshots.Add((c.GroupId, snap.PositionMs, snap.Index));
                    }
                    s.Notes.Add(Registry == null || Registry.Live().Count <= 1 ? "music paused for the measurement" : $"music in {(Registry.NameOf(c.GroupId))} paused for the measurement");
                }
                Log?.Invoke($"[cal] session {s.Id}: paused group {c.GroupId} at {snap.PositionMs} ms (track #{snap.Index})");
            }
    }
    /// <summary>The registry that maps a speaker (player) to its playback group. Null = a single group (tests, old wiring).</summary>
    public Playback.ConductorRegistry? Registry { get; set; }
    /// <summary>Speakers this session touches: the reference, the single device a regular user may measure, the requested target zones, the plan's devices and every device with a pending test sound.</summary>
    internal List<Playback.Conductor> InvolvedConds(CalSession s)
    {
        var ids = new HashSet<long>(); if (s.ReferenceZoneId != 0) ids.Add(s.ReferenceZoneId); if (s.OnlyZoneId is { } o) ids.Add(o);
        List<PlanStep>? plan; List<long> targets; lock (s.L) { plan = s.Plan?.ToList(); targets = s.TargetZoneIds.ToList(); }
        foreach (var tid in targets) ids.Add(tid);
        if (plan != null) foreach (var p in plan) ids.Add(p.ZoneId);
        foreach (var p in s.Pending.Values) ids.Add(p.ZoneId);
        var r = new List<Playback.Conductor>();
        foreach (var id in ids)
        {
            var pid = _zones.ZonePlayer(id); if (pid == null) continue;
            var c = Registry?.ForPlayer(pid) ?? _cond!; if (!r.Contains(c)) r.Add(c);
        }
        if (r.Count == 0) r.Add(_cond!);
        return r;
    }

    /// <summary>Phase 3: automatically resumes every playback group that was actively playing when calibration paused it. Previously paused or stopped groups are untouched. Safe to call more than once.</summary>
    private int ResumePaused(CalSession s, string why)
    {
        List<Playback.Conductor> toResume;
        lock (s.L)
        {
            if (s.Resumed) return 0;
            s.Resumed = true;
            s.ResumeAfter = false;
            toResume = s.PausedConds.ToList();
        }
        var resumedIds = new List<string>();
        foreach (var c in toResume)
        {
            if (c.State != Playback.PlayState.Paused) continue;
            try
            {
                c.Resume();
                if (c.State == Playback.PlayState.Playing) resumedIds.Add(c.GroupId);
            }
            catch (Exception e) { Log?.Invoke($"[cal] session {s.Id}: failed to auto-resume group {c.GroupId}: {e.Message}"); }
        }
        lock (s.L) { s.ResumedGroupIds = resumedIds; s.ResumeGroupIds = new List<string>(); }
        if (resumedIds.Count > 0) Log?.Invoke($"[cal] session {s.Id}: auto-resumed {resumedIds.Count} group(s) on {why}: {string.Join(", ", resumedIds)}");
        return resumedIds.Count;
    }

    /// <summary>Ends a session (finish, save, cancel or failure). Restores speaker volumes first, then automatically resumes any playback groups that were playing before calibration. Safe to call more than once.</summary>
    public bool End(CalSession s, string why = "ended")
    {
        lock (s.L) { if (s.Ended) return false; s.Ended = true; if (s.Phase is "running" or "ready") s.Phase = "canceled"; }
        try { s.Cancel.Cancel(); } catch { }
        try { RestoreVolumes(s); } catch { }   // 0.4.9 F71 + Phase 3 AirPlay/Sonos restore BEFORE resuming music
        int resumedCount = ResumePaused(s, why);
        _sessions.TryRemove(s.Id, out _);
        if (s.MicPlayerId != null || s.LinkToken != null) _ev.Publish("calmics");
        Log?.Invoke($"[cal] session {s.Id}: ended ({why}), auto-resumed={resumedCount}");
        return resumedCount > 0;
    }

    public int OpenSessions => _sessions.Count(x => !x.Value.Ended);
    public IReadOnlyList<CalSession> Open => _sessions.Values.Where(x => !x.Ended).ToList();
    public PcMicBroker? Mics { get; set; }

    public object Progress(CalSession s)
    {
        lock (s.L) return new { id = s.Id, mode = s.Mode, phase = s.Phase, step = s.Step, steps = s.Steps, label = s.Label, error = s.Error, log = s.Log.TakeLast(40).ToList(), silent = s.Silent.ToList(), testVolume = s.TestVolume, attempts = s.Attempts.TakeLast(30).ToList(),
            proposals = s.Proposals, messages = s.Phase == "done" ? s.Notes.ToList() : null, guided = s.Guided, skipped = s.Skipped.ToList(),
            prompt = s.Phase == "waiting" && s.Prompt is { } gp ? new { step = gp.Step, steps = gp.Steps, zoneId = gp.ZoneId, name = gp.Name, kind = gp.Kind, text = gp.Text, canSkip = gp.CanSkip } : null, micName = s.MicName, micBluetooth = s.MicBluetooth, micDevice = s.MicDevice, referenceZoneId = s.ReferenceZoneId };
    }
    private void Push(CalSession s) { _ev.Publish("calrun", new { id = s.Id, phase = s.Phase, step = s.Step, steps = s.Steps, label = s.Label, mode = s.Mode, linkToken = s.LinkToken }); }
    public void Report(CalSession s, string? phase = null, int? step = null, int? steps = null, string? label = null, string? log = null, string? error = null)
    {
        if (phase is "running" or "waiting" || (phase == null && s.Phase is "running" or "waiting")) Quiet(s);      // 0.3.7 L21: paused for the ENTIRE calibration (someone pressing Play mid-run is paused again at once)
        lock (s.L) { if (phase != null) s.Phase = phase; if (step != null) s.Step = step.Value; if (steps != null) s.Steps = steps.Value; if (label != null) s.Label = label; if (log != null) s.Log.Add(log); if (error != null) s.Error = error; }
        if (phase is "failed" or "canceled")
        {
            Log?.Invoke($"[cal] session {s.Id}: {phase}{(error != null ? " - " + error : label != null ? " - " + label : "")}");
            try { RestoreVolumes(s); } catch { }
            ResumePaused(s, phase);
        }
        else if (error != null) Log?.Invoke($"[cal] session {s.Id}: error - {error}");
        else if (label != null && step != null) Log?.Invoke($"[cal] session {s.Id}: step {step}/{s.Steps} - {label}");
        Push(s);
    }

    /// <summary>
    /// 0.2.5 PC-mic calibration (the main way). Runs on the server: for each step it schedules the chirp pattern on one speaker and asks the Player PC
    /// with the microphone to record that window natively; the same detector and the same reference-relative math as the phone, so the mic's own input
    /// delay cancels. Music stays paused for the whole run (and resumes when the session ends); a step that is not heard well is tried once more.
    /// </summary>
    public async Task RunPcMic(CalSession s, List<PlanStep> plan, double levelDb, bool retry = false)
    {
        var broker = Mics ?? throw new InvalidOperationException("no microphone broker");
        lock (s.L) { if (!retry) { s.Plan = plan; s.LevelDb = levelDb; } }
        Report(s, phase: "running", step: 0, steps: plan.Count, label: "Starting", log: retry ? "Measuring again" : $"Listening with {s.MicName}{(s.MicBluetooth ? " (Bluetooth - results may be off)" : "")}");
        int heard = 0, refHeard = 0; var ct = s.Cancel.Token;
        var groups = GuideGroups(plan);
        // 0.3.7 L22: the live mic level meter stays on for the WHOLE run (it switches itself off after 60 s, so it is renewed) and is shown on the progress screen
        var micPs = s.MicPlayerId != null ? _host.Get(s.MicPlayerId) : null; using var meterCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        if (micPs != null && s.MicId != null) { broker.Level(micPs, s.MicId, true); _ = Task.Run(async () => { try { while (!meterCts.IsCancellationRequested) { await Task.Delay(40_000, meterCts.Token); broker.Level(micPs, s.MicId!, true); } } catch { } }); }
        try
        {
            int i = 0;
            for (int gi = 0; gi < groups.Count; gi++)
            {
                var grp = groups[gi]; if (ct.IsCancellationRequested || s.Ended) return;
                // B3: wait for Ready (or Skip) before any test sound of this speaker
                if (s.Guided)
                {
                    var answer = await WaitReady(s, new GuidePrompt(gi + 1, groups.Count, grp.ZoneId, grp.Name, grp.Kind, GuideText(grp.Name), grp.Kind == "dev"), ct);
                    if (answer == "skip" && grp.Kind == "dev")
                    {
                        lock (s.L) s.Skipped.Add(grp.ZoneId);
                        Report(s, phase: "running", step: i += grp.Steps.Count, log: $"{grp.Name}: skipped (delay unchanged)"); continue;
                    }
                    Report(s, phase: "running");
                    // 0.3.7 L22: a pre-check at EVERY spot, before any measurement: one test sound, rated good / weak / too quiet, with retry, skip or continue anyway
                    bool skipGroup = false;
                    for (int chk = 0; !ct.IsCancellationRequested; chk++)
                    {
                        Report(s, phase: "running", label: $"Checking the microphone at {grp.Name}");
                        var (cres, cack) = await TryOnce(s, broker, grp.Steps[0], "pre", levelDb, LeadUs + (chk > 0 ? 1_000_000 : 0), $"{grp.Name} (check)", ct);
                        var rating = cres.Ok ? CalQuality.Rate(cres.PeakDb, cres.Confidence) : "quiet";
                        Report(s, log: $"{grp.Name}: check {rating}: snr {cres.SnrDb:0.0} dB, mic peak {cres.PeakDb:0.0} dBFS, rms {cres.RmsDb:0.0} dBFS, quality {CalQuality.Pct(cres.Confidence)}%");
                        if (rating == "good") break;
                        var capped = "";   // 0.4.9 F71: the max-volume cap no longer limits the test sound
                        var guide = (rating == "weak" ? $"{grp.Name}: the test sound is weak at the microphone ({cres.SnrDb:0} dB above the room noise). Move the microphone closer to the speaker (about 3 ft), or raise the test volume." : $"{grp.Name}: the test sound is too quiet to measure (mic peak {cres.PeakDb:0} dBFS, {cres.SnrDb:0} dB above the room noise). Move the microphone closer to the speaker, raise the test volume, raise the mic's input level in Windows (Sound settings > Input > Properties > Levels), or check that this speaker is on and turned up.") + capped;
                        var ans = await WaitReady(s, new GuidePrompt(gi + 1, groups.Count, grp.ZoneId, grp.Name, rating, guide, grp.Kind == "dev"), ct);
                        if (ans == "skip" && grp.Kind == "dev") { lock (s.L) s.Skipped.Add(grp.ZoneId); Report(s, phase: "running", step: i += grp.Steps.Count, log: $"{grp.Name}: skipped (delay unchanged)"); skipGroup = true; break; }
                        if (ans == "continue") { Report(s, phase: "running", log: $"{grp.Name}: continuing with a {rating} signal"); break; }
                        Report(s, phase: "running", log: $"{grp.Name}: checking again");
                    }
                    if (skipGroup) continue;
                }
                for (int round = 0; ; round++)
                {
                    int i0 = i, grpHeard = 0; string? lastWhy = null; i = i0;
                    foreach (var st in grp.Steps)
                    {
                        if (ct.IsCancellationRequested || s.Ended) return;
                        Report(s, step: i, label: st.Label);
                        RunResult? res = null;
                        // 0.3.7 L24: up to 3 tries per test sound. A try that was never heard is repeated with a longer lead time (a slow or Bluetooth player, a clock that was
                        // not synced yet) and a Player that says it could not schedule the sound (no clock / too late) is not recorded at all - it is simply tried again.
                        for (int attempt = 0; attempt < 3 && !ct.IsCancellationRequested; attempt++)
                        {
                            var mic = _host.Get(s.MicPlayerId!) ?? throw new InvalidOperationException("the PC with the microphone went offline");
                            var req = Guid.NewGuid().ToString("N")[..12]; broker.ExpectAck(req);
                            var (at, err) = Play(s, st.ZoneId, st.Kind, 0, levelDb, req, LeadUs + attempt * 1_500_000L);
                            if (err != null) { res = new RunResult(st.ZoneId.ToString(), st.Kind, false, null, 0, err); lastWhy = err; break; }
                            var ack = await broker.WaitAck(req, TimeSpan.FromMilliseconds(1200), ct);
                            if (PcMicBroker.AckProblem(ack)) { lastWhy = "its player could not start the sound (" + ack + ")"; res = new RunResult(st.ZoneId.ToString(), st.Kind, false, null, 0, lastWhy); s.Pending.TryRemove($"{st.ZoneId}:{st.Kind}", out _); Report(s, log: $"{st.Label}: {lastWhy} - trying again"); await Task.Delay(700, ct); continue; }
                            long from = at - 500_000, to = at + (long)(new ChirpPattern().LengthMs * 1000) + 1_800_000;
                            var rec = await broker.Record(mic, s.Id, s.MicId!, from, to, st.Label, _clock.NowUs, ct);
                            if (rec.Mono.Length == 0 || WavWiz.Core.Calibration.MicPcm.PeakDb(rec.Mono) <= -90) throw new InvalidOperationException("the microphone is silent - check that it is plugged in, not muted, and allowed in Windows privacy settings");
                            res = Capture(s, st.ZoneId, st.Kind, ToMono48k(rec.Mono, rec.Rate), rec.StartUs);
                            // L25: every attempt is logged with the raw numbers and published for the live meter
                            var line = $"{st.Label}: try {attempt + 1}: {(res.Ok ? "heard" : "not heard")}, snr {res.SnrDb:0.0} dB, mic peak {res.PeakDb:0.0} dBFS, rms {res.RmsDb:0.0} dBFS, quality {CalQuality.Pct(res.Confidence)}%{(ack != null ? ", player " + ack : "")}";
                            lock (s.L) s.Attempts.Add(new { label = st.Label, zoneId = st.ZoneId, attempt = attempt + 1, check = false, ok = res.Ok, snrDb = Math.Round(res.SnrDb, 1), peakDb = Math.Round(res.PeakDb, 1), rmsDb = Math.Round(res.RmsDb, 1), quality = Math.Round(res.Confidence, 2), rating = CalQuality.Rate(res.PeakDb, res.Confidence) });
                            _ev.Publish("calattempt", new { sessionId = s.Id, label = st.Label, ok = res.Ok, snrDb = res.SnrDb, peakDb = res.PeakDb, rmsDb = res.RmsDb, quality = res.Confidence, rating = CalQuality.Rate(res.PeakDb, res.Confidence) });
                            Report(s, log: line);
                            if (res.Ok && res.Confidence >= 0.4) break;
                            lastWhy = res.Ok ? "the test sound was too weak at the microphone" : res.Note;
                            if (res.Ok && attempt >= 1) break;                 // heard but weak: one more try is enough
                            if (attempt < 2) Report(s, log: $"{st.Label}: {(res.Ok ? "not clear enough" : res.Note)} - trying again");
                            await Task.Delay(400, ct);
                        }
                        i++;
                        if (res is { Ok: true }) { heard++; grpHeard++; if (st.Kind == "ref") refHeard++; Report(s, step: i, log: $"{st.Label}: heard it ({CalQuality.Pct(res.Confidence)}% sure)"); }
                        else Report(s, step: i, log: $"{st.Label}: {res?.Note ?? "not heard"}");
                        await Task.Delay(300, ct);
                    }
                    if (grp.Kind != "dev" || grpHeard > 0) break;
                    // 0.3.7 L24: a speaker that stayed silent is NAMED, never skipped over silently.
                    var why = $"{grp.Name} was silent: no test sound was heard after {grp.Steps.Count * 3} tries{(lastWhy != null ? " (" + lastWhy + ")" : "")}. Check that it is on, connected (a Bluetooth speaker may have gone to sleep) and turned up, then retry.";
                    lock (s.L) { if (!s.Silent.Contains(grp.Name)) s.Silent.Add(grp.Name); s.Notes.Add(why); }
                    Report(s, log: "SILENT: " + why);
                    if (!s.Guided || round >= 2) { Report(s, phase: "failed", error: why); return; }
                    var ans = await WaitReady(s, new GuidePrompt(gi + 1, groups.Count, grp.ZoneId, grp.Name, "silent", why, true), ct);
                    if (ans == "skip") { lock (s.L) s.Skipped.Add(grp.ZoneId); Report(s, log: $"{grp.Name}: skipped (delay unchanged)"); break; }
                    lock (s.L) s.Silent.Remove(grp.Name); Report(s, phase: "running", log: $"{grp.Name}: trying again");
                }
            }
            if (!retry && refHeard == 0) { Report(s, phase: "failed", error: "The reference was not heard. Turn it up, move the microphone closer to the listening spot, or check that the right mic is chosen."); return; }
            var (props, msgs) = Finish(s); lock (s.L) { s.Proposals = props; s.Notes.Clear(); s.Notes.AddRange(msgs); }
            Report(s, phase: "done", step: plan.Count, label: $"Measured {props.Count} device" + (props.Count == 1 ? "" : "s"), log: $"{heard} of {plan.Count} test sounds heard");
        }
        catch (OperationCanceledException) { Report(s, phase: "canceled", label: "Canceled"); }
        catch (Exception e) { Report(s, phase: "failed", error: e.Message, log: "stopped: " + e.Message); }
        finally { meterCts.Cancel(); if (micPs != null && s.MicId != null) { try { broker.Level(micPs, s.MicId, false); } catch { } } }
    }

    /// <summary>One test sound on one speaker, recorded and analysed (used by the L22 pre-check). The result carries the raw SNR / level numbers.</summary>
    private async Task<(RunResult Res, string? Ack)> TryOnce(CalSession s, PcMicBroker broker, PlanStep st, string kind, double levelDb, long leadUs, string label, CancellationToken ct)
    {
        var mic = _host.Get(s.MicPlayerId!) ?? throw new InvalidOperationException("the PC with the microphone went offline");
        var req = Guid.NewGuid().ToString("N")[..12]; broker.ExpectAck(req);
        var (at, err) = Play(s, st.ZoneId, kind, 0, levelDb, req, leadUs);
        if (err != null) return (new RunResult(st.ZoneId.ToString(), kind, false, null, 0, err), null);
        var ack = await broker.WaitAck(req, TimeSpan.FromMilliseconds(1200), ct);
        if (PcMicBroker.AckProblem(ack)) { s.Pending.TryRemove($"{st.ZoneId}:{kind}", out _); return (new RunResult(st.ZoneId.ToString(), kind, false, null, 0, "its player could not start the sound (" + ack + ")"), ack); }
        long from = at - 500_000, to = at + (long)(new ChirpPattern().LengthMs * 1000) + 1_800_000;
        var rec = await broker.Record(mic, s.Id, s.MicId!, from, to, label, _clock.NowUs, ct);
        if (rec.Mono.Length == 0 || WavWiz.Core.Calibration.MicPcm.PeakDb(rec.Mono) <= -90) throw new InvalidOperationException("the microphone is silent - check that it is plugged in, not muted, and allowed in Windows privacy settings");
        var res = Capture(s, st.ZoneId, kind, ToMono48k(rec.Mono, rec.Rate), rec.StartUs);
        var rating = res.Ok ? CalQuality.Rate(res.PeakDb, res.Confidence) : "quiet";
        lock (s.L) s.Attempts.Add(new { label, zoneId = st.ZoneId, attempt = 0, check = true, ok = res.Ok, snrDb = Math.Round(res.SnrDb, 1), peakDb = Math.Round(res.PeakDb, 1), rmsDb = Math.Round(res.RmsDb, 1), quality = Math.Round(res.Confidence, 2), rating });
        _ev.Publish("calattempt", new { sessionId = s.Id, label, check = true, ok = res.Ok, snrDb = res.SnrDb, peakDb = res.PeakDb, rmsDb = res.RmsDb, quality = res.Confidence, rating });
        return (res, ack);
    }

    /// <summary>0.3.1 B3: one group per speaker visit: consecutive plan steps on the same speaker and kind (reference, each speaker, the reference again).</summary>
    public static List<(long ZoneId, string Name, string Kind, List<PlanStep> Steps)> GuideGroups(List<PlanStep> plan)
    {
        var groups = new List<(long, string, string, List<PlanStep>)>();
        foreach (var st in plan)
        {
            if (groups.Count > 0 && groups[^1].Item1 == st.ZoneId && groups[^1].Item3 == st.Kind) { groups[^1].Item4.Add(st); continue; }
            var name = st.Label; var cut = name.IndexOf(" (", StringComparison.Ordinal); if (cut > 0) name = name[..cut]; if (name.EndsWith(" again", StringComparison.Ordinal)) name = name[..^6];
            groups.Add((st.ZoneId, name, st.Kind, new List<PlanStep> { st }));
        }
        return groups;
    }
    public static string GuideText(string name) => $"Walk to {name}, hold the mic about 3 ft in front of it, then tap Ready";

    /// <summary>B3: park the run until the page answers "ready" or "skip" (POST .../guide). No test sound plays while waiting.</summary>
    private async Task<string> WaitReady(CalSession s, GuidePrompt prompt, CancellationToken ct)
    {
        var tcs = new TaskCompletionSource<string>(TaskCreationOptions.RunContinuationsAsynchronously);
        lock (s.L) { s.Gate = tcs; s.Prompt = prompt; }
        Report(s, phase: "waiting", step: s.Step, label: $"Step {prompt.Step} of {prompt.Steps}: {prompt.Name}");
        using var reg = ct.Register(() => tcs.TrySetCanceled());
        try { return await tcs.Task; } finally { lock (s.L) { if (s.Gate == tcs) s.Gate = null; s.Prompt = null; } }
    }
    /// <summary>B3: the page's answer to the waiting prompt. Phone runs (no server gate) report a skip so the summary lists it.</summary>
    public string? Guide(CalSession s, string action, long? zoneId)
    {
        if (action is not ("ready" or "skip" or "continue")) return "action must be ready, skip or continue";
        TaskCompletionSource<string>? g; GuidePrompt? p; lock (s.L) { g = s.Gate; p = s.Prompt; }
        if (g != null)
        {
            if (action == "skip" && p is { CanSkip: false }) return "the reference cannot be skipped";
            g.TrySetResult(action); return null;
        }
        if (action == "skip" && zoneId is long z) { if (z == s.ReferenceZoneId) return "the reference cannot be skipped"; lock (s.L) s.Skipped.Add(z); Push(s); return null; }
        return action == "ready" ? null : "nothing is waiting";
    }
    /// <summary>B3: Retry one speaker - forget only its measurements; a PC-mic run measures it again (with its Ready prompt), a phone re-runs it itself.</summary>
    public string? Retry(CalSession s, long zoneId)
    {
        if (zoneId == s.ReferenceZoneId) return "retry measures one speaker - the reference is measured with every run";
        if (s.OnlyZoneId != null && zoneId != s.OnlyZoneId) return "you can only measure your own speaker";
        List<PlanStep>? plan;
        lock (s.L)
        {
            if (s.Phase is "running" or "waiting") return "wait until the current measurement has finished";
            s.Runs.RemoveAll(r => r.Zone == zoneId && r.Kind == "dev"); s.Skipped.Remove(zoneId); s.Proposals = null;
            plan = s.Plan?.Where(p => p.ZoneId == zoneId && p.Kind == "dev").ToList();
        }
        if (s.Mode == "pc-mic")
        {
            if (plan is not { Count: > 0 }) return "that speaker was not part of this calibration";
            _ = Task.Run(() => RunPcMic(s, plan, s.LevelDb, retry: true));
        }
        else Report(s, phase: "running", label: "Measuring again");
        return null;
    }

    public (CalSession? S, string? Error) Start(string mode, long referenceZoneId, string? micSource, string? micProcessing, long? onlyZoneId = null, IEnumerable<long>? targetZoneIds = null)
    {
        if (mode is not ("phone" or "same-recording" or "ear" or "pc-mic")) return (null, "mode must be pc-mic, phone, same-recording or ear");
        if (referenceZoneId == 0) referenceZoneId = onlyZoneId is long oz ? _zones.ReferenceFor(oz) : _zones.ReferenceZoneId;   // 0.6.8-#15: a zone measures against its own reference
        var z = _zones.Zone(referenceZoneId);
        if (z == null) { var e = referenceZoneId == 0 ? "choose a reference first" : "reference zone not found"; Log?.Invoke($"[cal] start failed (mode={mode}): {e}"); return (null, e); }
        if (!z.Connected) { var e = $"the reference \"{z.Name}\" is offline - start its player first, or pick another reference"; Log?.Invoke($"[cal] start failed (mode={mode}): {e}"); return (null, e); }
        if (z.ActiveDeviceId == null) { var e = $"the reference \"{z.Name}\" has no active output"; Log?.Invoke($"[cal] start failed (mode={mode}): {e}"); return (null, e); }
        var s = new CalSession { Mode = mode, ReferenceZoneId = referenceZoneId, MicSource = micSource ?? "phone", MicProcessing = micProcessing ?? "unknown", OnlyZoneId = onlyZoneId };
        if (targetZoneIds != null) s.TargetZoneIds.AddRange(targetZoneIds.Distinct());
        _sessions[s.Id] = s;
        Log?.Invoke($"[cal] session {s.Id}: started (mode={mode}, ref={z.Name} (#{referenceZoneId}), targets=[{string.Join(",", s.TargetZoneIds)}])");
        Quiet(s); return (s, null);
    }

    private (PlayerSession? Ps, string? AirPlayKey, string? Error) ResolveZoneTarget(long zoneId)
    {
        var pid = _zones.ZonePlayer(zoneId); if (pid == null) return (null, null, "zone not found");
        if (pid.StartsWith("airplay:", StringComparison.Ordinal))
        {
            var key = pid[8..];
            var outs = AirPlayOutputsProvider?.Invoke();
            if (outs == null || !outs.IsConnected(key)) return (null, null, "that AirPlay/Sonos speaker is offline - reconnect it in Zones & speakers and try again");
            return (null, key, null);
        }
        var ps = _host.Get(pid); if (ps == null) return (null, null, "that zone's player is offline");
        if (ps.Outputs.FirstOrDefault(o => o.Active) == null) return (null, null, "that zone has no active output");
        return (ps, null, null);
    }

    private string? DispatchChirp(CalSession s, long zoneId, PlayerSession? ps, string? apKey, string sessionId, long atUs, double levelDb, string kind, string? req = null)
    {
        var tv = EffectiveTestVolume(s, zoneId);
        if (ps != null)
        {
            ps.SendJson(MsgType.CalCmd, new CalCmd("play-pattern", sessionId, atUs, levelDb, kind, Req: req, TestVolume: tv));
            Log?.Invoke($"[cal] session {s.Id}: play {kind} on zone #{zoneId} ({ps.Id}) at {atUs}us (testVol={tv:0}%)");
            return null;
        }
        if (apKey != null)
        {
            var outs = AirPlayOutputsProvider?.Invoke();
            string? apErr = null; int savedVol = 0, frameCount = 0; bool wasSub = false;
            if (outs == null || !outs.ScheduleCalibrationChirp(apKey, atUs, levelDb, (int)Math.Round(tv), out savedVol, out wasSub, out frameCount, out apErr))
            {
                var err = apErr ?? "that AirPlay/Sonos speaker is offline - reconnect it in Zones & speakers and try again";
                Log?.Invoke($"[cal] session {s.Id}: airplay chirp failed for {apKey} (zone #{zoneId}): {err}");
                return err;
            }
            lock (s.L) { if (!s.AirPlaySaved.ContainsKey(apKey)) s.AirPlaySaved[apKey] = (savedVol, wasSub); }
            if (req != null) Mics?.CompleteAck(req, "ok;airplay");
            Log?.Invoke($"[cal] session {s.Id}: airplay chirp scheduled on {apKey} (zone #{zoneId}, kind={kind}, at={atUs}us, msgs={frameCount}, savedVol={savedVol}%, testVol={tv:0}%)");
            return null;
        }
        return "zone not found";
    }

    /// <summary>Schedule the pattern on one zone (regular Player or server-driven AirPlay/Sonos speaker). Returns the DAC time T (server clock) so the phone can mark it.</summary>
    public (long AtUs, string? Error) Play(CalSession s, long zoneId, string kind, double distanceM, double levelDb = -20, string? req = null, long leadUs = 0)
    {
        var (ps, apKey, err) = ResolveZoneTarget(zoneId);
        if (err != null) { Log?.Invoke($"[cal] session {s.Id}: play {kind} on zone #{zoneId} failed: {err}"); return (0, err); }
        long at = _clock.NowUs + (leadUs > 0 ? leadUs : LeadUs);
        long run = Interlocked.Increment(ref s.RunSeq);
        s.Pending[$"{zoneId}:{kind}"] = (zoneId, at, distanceM, kind, run);
        Quiet(s);      // after Pending: ensures this zone's playback group is paused even if it wasn't in TargetZoneIds
        var derr = DispatchChirp(s, zoneId, ps, apKey, s.Id, at, levelDb, kind, req);
        if (derr != null) { s.Pending.TryRemove($"{zoneId}:{kind}", out _); return (0, derr); }
        return (at, null);
    }

    /// <summary>0.3.7 L20 / 0.4.9 F71: the volume the test sound plays at on this zone: the session's test volume (full by default). The speaker's
    /// max-volume cap and the zone / master volume do NOT limit it (a low cap made the sound inaudible to the mic); the stored cap is untouched and
    /// the player restores its own volume afterwards. Marks the zone for the restore.</summary>
    public double EffectiveTestVolume(CalSession s, long zoneId)
    {
        Mark(s, zoneId);
        return TestVolumeFor(s.TestVolume);
    }
    public static double TestVolumeFor(double want) => double.IsFinite(want) ? Math.Clamp(want, 0, 100) : 100;

    /// <summary>Same-recording mode: reference at T, device at T + gap, one recording.</summary>
    public (long AtUs, double GapSec, string? Error) PlayPair(CalSession s, long deviceZoneId, double levelDb = -20)
    {
        var (rp, rAp, e1) = ResolveZoneTarget(s.ReferenceZoneId); if (e1 != null) { Log?.Invoke($"[cal] session {s.Id}: play-pair reference #{s.ReferenceZoneId} failed: {e1}"); return (0, 0, "reference: " + e1); }
        var (dp, dAp, e2) = ResolveZoneTarget(deviceZoneId); if (e2 != null) { Log?.Invoke($"[cal] session {s.Id}: play-pair zone #{deviceZoneId} failed: {e2}"); return (0, 0, e2); }
        long at = _clock.NowUs + LeadUs;
        s.Pending[$"{deviceZoneId}:pair"] = (deviceZoneId, at, 0, "pair", Interlocked.Increment(ref s.RunSeq));
        Quiet(s);
        var err1 = DispatchChirp(s, s.ReferenceZoneId, rp, rAp, s.Id, at, levelDb, "reference"); if (err1 != null) return (0, 0, "reference: " + err1);
        var err2 = DispatchChirp(s, deviceZoneId, dp, dAp, s.Id, at + (long)(PairGapSec * 1e6), levelDb, "device"); if (err2 != null) return (0, 0, err2);
        return (at, PairGapSec, null);
    }

    // ---------------- 0.7.2 D: acoustic zone-to-zone timing check ----------------
    public const string ZoneCheckKind = "zonecheck";
    /// <summary>The "against" zone's speaker plays the pattern at T, the checked zone's speaker at T + gap - each scheduled exactly like music
    /// (T minus the delay the speaker plays music with, so its saved delay and its zone's "vs house" offset are included). One recording where
    /// both are heard then tells how much later the checked zone sounds than the other one at that spot.</summary>
    public (long AtUs, double GapSec, string? Error) PlayZoneCheck(CalSession s, long againstSpeaker, double againstDelayMs, long zoneSpeaker, double zoneDelayMs, double levelDb = -20)
    {
        var (rp, rAp, e1) = ResolveZoneTarget(againstSpeaker); if (e1 != null) { Log?.Invoke($"[cal] session {s.Id}: zone-check against #{againstSpeaker} failed: {e1}"); return (0, 0, "the other zone's speaker: " + e1); }
        var (dp, dAp, e2) = ResolveZoneTarget(zoneSpeaker); if (e2 != null) { Log?.Invoke($"[cal] session {s.Id}: zone-check zone #{zoneSpeaker} failed: {e2}"); return (0, 0, e2); }
        long at = _clock.NowUs + LeadUs;
        s.Pending[$"{zoneSpeaker}:{ZoneCheckKind}"] = (zoneSpeaker, at, 0, ZoneCheckKind, Interlocked.Increment(ref s.RunSeq));
        Quiet(s);      // after Pending: both zones' music pauses (the session's reference is the other zone's speaker)
        var err1 = DispatchChirp(s, againstSpeaker, rp, rAp, s.Id, at - (long)Math.Round(againstDelayMs * 1000), levelDb, "reference"); if (err1 != null) return (0, 0, "the other zone's speaker: " + err1);
        var err2 = DispatchChirp(s, zoneSpeaker, dp, dAp, s.Id, at + (long)(PairGapSec * 1e6) - (long)Math.Round(zoneDelayMs * 1000), levelDb, "device"); if (err2 != null) return (0, 0, err2);
        return (at, PairGapSec, null);
    }

    /// <summary>Finds both patterns in the recording. Returns how many ms LATER the checked zone sounds than the other one (negative = earlier).
    /// Never adds to the calibration runs (nothing is saved as a speaker delay).</summary>
    public (double? LaterMs, double Quality, string? Error) CaptureZoneCheck(CalSession s, long zoneSpeaker, float[] mono48k)
    {
        if (!s.Pending.TryRemove($"{zoneSpeaker}:{ZoneCheckKind}", out _)) return (null, 0, "no test sound is pending - start the check again");
        if (mono48k.Length < 48000) return (null, 0, "the recording is too short");
        var (a, b) = _det.FindTwo(mono48k, PairGapSec);
        if (!a.Found) return (null, 0, $"could not hear the other zone ({a.ChirpsFound}/8 chirps) - stand where you hear both zones, or turn it up");
        if (!b.Found) return (null, 0, $"heard the other zone but not this one ({b.ChirpsFound}/8 chirps) - stand where you hear both zones, or turn it up");
        return (LatencyMath.SameRecordingOffsetMs(a.StartSec, b.StartSec, PairGapSec), Math.Min(a.Quality, b.Quality), null);
    }

    /// <summary>By-ear helper: the device's pattern is played <paramref name="candidateMs"/> EARLIER than the reference's, so when the candidate equals the real extra delay they sound together.</summary>
    public (long AtUs, string? Error) PlayEar(long referenceZoneId, long deviceZoneId, double candidateMs, double levelDb = -20, CalSession? session = null)
    {
        if (session != null) Quiet(session);
        var (rp, rAp, e1) = ResolveZoneTarget(referenceZoneId); if (e1 != null) { Log?.Invoke($"[cal] ear play reference #{referenceZoneId} failed: {e1}"); return (0, "reference: " + e1); }
        var (dp, dAp, e2) = ResolveZoneTarget(deviceZoneId); if (e2 != null) { Log?.Invoke($"[cal] ear play zone #{deviceZoneId} failed: {e2}"); return (0, e2); }
        candidateMs = Math.Clamp(candidateMs, 0, 1500);
        long at = _clock.NowUs + LeadUs;
        var ev = session ?? new CalSession();
        var err1 = DispatchChirp(ev, referenceZoneId, rp, rAp, "ear", at, levelDb, "reference"); if (err1 != null) return (0, "reference: " + err1);
        var err2 = DispatchChirp(ev, deviceZoneId, dp, dAp, "ear", at - (long)(candidateMs * 1000), levelDb, "device"); if (err2 != null) return (0, err2);
        return (at, null);
    }

    public static float[] ToMono48k(float[] samples, int rate)
    {
        if (rate == ChirpPattern.SampleRate) return samples;
        int n = (int)((long)samples.Length * ChirpPattern.SampleRate / rate); var o = new float[n];
        for (int i = 0; i < n; i++) { double src = i * (double)rate / ChirpPattern.SampleRate; int j = (int)src; double f = src - j; o[i] = j + 1 < samples.Length ? (float)(samples[j] * (1 - f) + samples[j + 1] * f) : samples[Math.Min(j, samples.Length - 1)]; }
        return o;
    }

    /// <summary>Analyze an uploaded recording. <paramref name="startServerUs"/> = server time of its first sample (phone clock sync); ignored in same-recording mode.</summary>
    public RunResult Capture(CalSession s, long zoneId, string kind, float[] mono48k, double startServerUs)
    {
        if (!s.Pending.TryRemove($"{zoneId}:{kind}", out var p)) return new RunResult(zoneId.ToString(), kind, false, null, 0, "no test sound is pending for that speaker - play it again");
        if (mono48k.Length < 48000) return new RunResult(zoneId.ToString(), kind, false, null, 0, "the recording is too short");
        if (kind == "pair")
        {
            var (a, b) = _det.FindTwo(mono48k, PairGapSec);
            if (!a.Found) return Fail(s, zoneId, kind, $"could not hear the reference ({a.ChirpsFound}/8 chirps){(a.Warning != null ? ": " + a.Warning : "")}");
            if (!b.Found) return Fail(s, zoneId, kind, $"heard the reference but not the speaker being measured ({b.ChirpsFound}/8 chirps) - turn it up or move the phone closer");
            double off = LatencyMath.SameRecordingOffsetMs(a.StartSec, b.StartSec, PairGapSec);
            double pq = Math.Min(a.Quality, b.Quality);
            lock (s.L) s.Runs.Add((zoneId, "pair", off, pq));
            return new RunResult(zoneId.ToString(), kind, true, off, pq, null, Math.Min(a.SnrDb, b.SnrDb), Math.Min(a.PeakDb, b.PeakDb), Math.Min(a.RmsDb, b.RmsDb));
        }
        var hit = _det.Find(mono48k);
        if (!hit.Found) return Fail(s, zoneId, kind, hit, $"could not hear the test sound ({hit.ChirpsFound}/8 chirps){(hit.Warning != null ? ": " + hit.Warning : "")} - turn the speaker up, move the phone closer, or quieten the room");
        double arrival = startServerUs + hit.StartSec * 1e6;
        double raw = LatencyMath.RawLatencyMs(arrival, p.AtUs, p.Distance);
        lock (s.L) s.Runs.Add((zoneId, kind, raw, hit.Quality));
        return new RunResult(zoneId.ToString(), kind, true, raw, hit.Quality, hit.Warning, hit.SnrDb, hit.PeakDb, hit.RmsDb);
    }

    private RunResult Fail(CalSession s, long zoneId, string kind, string note) { lock (s.L) s.Notes.Add(note); return new RunResult(zoneId.ToString(), kind, false, null, 0, note); }
    private RunResult Fail(CalSession s, long zoneId, string kind, PatternHit hit, string note) { lock (s.L) s.Notes.Add(note); return new RunResult(zoneId.ToString(), kind, false, null, 0, note, hit.SnrDb, hit.PeakDb, hit.RmsDb); }

    /// <summary>Median of the runs per speaker, offsets relative to the reference, reference drift check (spec 8.6).</summary>
    public (List<Proposal> Proposals, List<string> Messages) Finish(CalSession s)
    {
        var msgs = new List<string>(); var props = new List<Proposal>();
        List<(long Zone, string Kind, double Raw, double Conf)> runs; lock (s.L) runs = s.Runs.ToList();
        var refZone = _zones.Zone(s.ReferenceZoneId);
        double refLatency = refZone?.Outputs.FirstOrDefault(o => o.Active)?.LatencyMs ?? 0;
        var raw = new List<(long Zone, double Offset, double Spread, double Conf, string? Warn)>();

        if (s.Mode == "same-recording")
        {
            foreach (var g in runs.Where(r => r.Kind == "pair").GroupBy(r => r.Zone))
            {
                var m = LatencyMath.Median(g.Select(r => r.Raw).ToList());
                if (m.Verdict == MeasureVerdict.NotFound) { msgs.Add($"zone {g.Key}: {m.Note}"); continue; }
                raw.Add((g.Key, m.RawLatencyMs, m.SpreadMs, Math.Clamp(1 - m.SpreadMs / 10.0, 0.2, 1.0), m.Verdict == MeasureVerdict.Noisy ? m.Note : null));
            }
        }
        else
        {
            var refStart = runs.Where(r => r.Zone == s.ReferenceZoneId && r.Kind == "ref").Select(r => r.Raw).ToList();
            var refEnd = runs.Where(r => r.Zone == s.ReferenceZoneId && r.Kind == "ref-end").Select(r => r.Raw).ToList();
            var rm = LatencyMath.Median(refStart);
            if (rm.Verdict == MeasureVerdict.NotFound) { msgs.Add("the reference was not heard - nothing can be calibrated without it"); return (props, msgs); }
            if (rm.Verdict == MeasureVerdict.Noisy) msgs.Add("reference: " + rm.Note);
            double refEndMs = refEnd.Count > 0 ? LatencyMath.Median(refEnd).RawLatencyMs : rm.RawLatencyMs;
            if (refEnd.Count == 0 && !s.Quick) msgs.Add("the reference was not re-checked at the end of the session; phone timing drift could not be ruled out");
            foreach (var g in runs.Where(r => r.Kind == "dev").GroupBy(r => r.Zone))
            {
                var m = LatencyMath.Median(g.Select(r => r.Raw).ToList());
                if (m.Verdict == MeasureVerdict.NotFound) { msgs.Add($"zone {g.Key}: {m.Note}"); continue; }
                var sess = LatencyMath.Session(LatencyMath.Offset(m.RawLatencyMs, rm.RawLatencyMs), rm.RawLatencyMs, refEndMs, Math.Max(m.SpreadMs, rm.SpreadMs));
                raw.Add((g.Key, sess.OffsetMs, m.SpreadMs, sess.Confidence, sess.Warning ?? (m.Verdict == MeasureVerdict.Noisy ? m.Note : null)));
            }
        }

        // 0.3.1 B3: skipped speakers keep their delay; say so in the summary
        long[] skipped; lock (s.L) skipped = s.Skipped.ToArray();
        foreach (var z in skipped) msgs.Add($"Skipped {_zones.Zone(z)?.Name ?? "a speaker"}: its delay is unchanged");
        // absolute = reference's applied delay + offset. 0.7.1: the reference keeps its delay (0 ms for a new one) and is never re-measured or shifted.
        // A speaker that sounds EARLIER than the reference is said so and offered as the reference instead (its delay is clamped at 0 meanwhile).
        const double FasterTol = 1.0;
        foreach (var r in raw)
        {
            var z = _zones.Zone(r.Zone); if (z == null) continue;
            var act = z.Outputs.FirstOrDefault(o => o.Active); if (act == null) continue;
            double prop = Math.Round(Math.Clamp(refLatency + r.Offset, 0, 2000), 1);
            double? faster = r.Offset < -FasterTol ? Math.Round(-r.Offset, 1) : null;
            if (faster is double fm) msgs.Add(refLatency + r.Offset < 0
                ? $"{z.Name} sounds {fm:0} ms EARLIER than the reference {refZone?.Name}, so it cannot be lined up by adding delay (its delay is set to 0). Make {z.Name} the reference, then calibrate again."
                : $"{z.Name} sounds {fm:0} ms earlier than the reference {refZone?.Name}. It may make a better reference.");
            {
                var zr = runs.Where(x => x.Zone == r.Zone).ToList(); double q = zr.Count == 0 ? 0 : zr.Average(x => CalQuality.Clamp01(x.Conf));   // per-test qualities are 0..1 (L26)
                double overall = CalQuality.Clamp01(r.Conf * (0.4 + 0.6 * q));      // overall = timing agreement x signal quality: a quiet recording can no longer look 92% sure
                string? why = r.Warn;
                if (overall < 0.4 && why == null) why = q >= 0.5 ? $"The test sound was loud and clear, but its timing varied by {r.Spread:0} ms between the runs, so the delay is uncertain. A wired PC mic can have uneven capture timing; try again with the mic nearer and the room quiet."
                    : "The test sound was weak at the microphone - turn the speaker or the mic's Windows input level up, or move the mic closer.";
                props.Add(new Proposal(z.Id, z.Name, act.DeviceId, Math.Round(r.Offset, 1), prop, Math.Round(r.Spread, 1), Math.Round(overall, 2), why, overall >= 0.4, faster));
            }
        }
        return (props, msgs);
    }

    /// <summary>Save accepted proposals. Old values stay in the table (is_current = 0) so a result can be rolled back.</summary>
    public string? Commit(CalSession s, IEnumerable<long> zoneIds, List<Proposal> proposals)
    {
        foreach (var id in zoneIds.Distinct())
        {
            var p = proposals.FirstOrDefault(x => x.ZoneId == id); if (p == null) continue;
            var z = _zones.Zone(id); if (z == null) continue; var act = z.Outputs.FirstOrDefault(o => o.Active); if (act == null) continue;
            Save(act.DeviceId, z.PlayerId, p.ProposedLatencyMs, s.Mode == "same-recording" ? "mic" : "mic", p.Confidence, act, s, p.OffsetMs, s.Quick ? "quick" : "thorough");   // 0.4.3 #8: the speaker page shows Quick / Thorough
        }
        return null;
    }

    public void Save(string deviceKey, string playerId, double latencyMs, string method, double confidence, OutputDto? act = null, CalSession? s = null, double? rawOffset = null, string? notes = null)
    {
        _db.Exec("UPDATE calibration SET is_current=0 WHERE output_device_id=$d AND player_id=$p", ("$d", deviceKey), ("$p", playerId));
        _db.Insert("INSERT INTO calibration(output_device_id,player_id,latency_ms,raw_latency_ms,reference_device_id,method,mic_source,mic_processing,same_recording,confidence,win_reported_latency_ms,codec,dsp_latency_ms,measured_at,is_current,notes) " +
                   "VALUES($d,$p,$l,$r,$ref,$m,$ms,$mp,$sr,$c,$w,$codec,0,$t,1,$n)",
            ("$d", deviceKey), ("$p", playerId), ("$l", Math.Clamp(latencyMs, 0, 2000)), ("$r", rawOffset), ("$ref", s == null ? null : _zones.ZoneActiveDevice(s.ReferenceZoneId)),
            ("$m", method), ("$ms", s?.MicSource), ("$mp", s?.MicProcessing), ("$sr", s?.Mode == "same-recording" ? 1 : 0), ("$c", confidence), ("$w", act?.WinLatencyMs), ("$codec", act?.Codec),
            ("$t", DateTimeOffset.UtcNow.ToString("O")), ("$n", notes));
        _zones.RefreshLatency(deviceKey);
    }

    /// <summary>0.0.8: live slider edits. If the current entry for this output is a by-hand one made in the last 10 minutes, update it in place
    /// (so dragging the slider does not add dozens of history rows). Returns false when a new entry should be saved instead.</summary>
    public bool UpdateLive(string deviceKey, string playerId, double latencyMs, string method)
    {
        var cur = _db.Query("SELECT id,method,measured_at FROM calibration WHERE output_device_id=$d AND player_id=$p AND is_current=1 ORDER BY id DESC LIMIT 1",
            r => (Id: r.GetInt64(0), M: r.GetString(1), T: r.GetString(2)), ("$d", deviceKey), ("$p", playerId)).FirstOrDefault();
        if (cur == default || cur.M != method || !DateTimeOffset.TryParse(cur.T, out var t) || DateTimeOffset.UtcNow - t > TimeSpan.FromMinutes(10)) return false;
        _db.Exec("UPDATE calibration SET latency_ms=$l, measured_at=$t WHERE id=$i", ("$l", Math.Clamp(latencyMs, 0, 2000)), ("$t", DateTimeOffset.UtcNow.ToString("O")), ("$i", cur.Id));
        _zones.RefreshLatency(deviceKey); return true;
    }

    public List<object> History(string deviceKey) => _db.Query("SELECT id,player_id,latency_ms,raw_latency_ms,method,confidence,measured_at,is_current,codec,notes FROM calibration WHERE output_device_id=$d ORDER BY id DESC LIMIT 50",
        r => (object)new { id = r.GetInt64(0), playerId = r.IsDBNull(1) ? null : r.GetString(1), latencyMs = r.GetDouble(2), rawMs = r.IsDBNull(3) ? (double?)null : r.GetDouble(3), method = r.GetString(4), confidence = r.IsDBNull(5) ? (double?)null : r.GetDouble(5), measuredAt = r.GetString(6), current = r.GetInt32(7) != 0, codec = r.IsDBNull(8) ? null : r.GetString(8), notes = r.IsDBNull(9) ? null : r.GetString(9) }, ("$d", deviceKey));

    public string? Restore(long calibrationId)
    {
        var row = _db.Query("SELECT output_device_id,player_id FROM calibration WHERE id=$i", r => (D: r.GetString(0), P: r.IsDBNull(1) ? null : r.GetString(1)), ("$i", calibrationId)).FirstOrDefault();
        if (row == default) return "not found";
        _db.Exec("UPDATE calibration SET is_current=0 WHERE output_device_id=$d AND player_id IS $p", ("$d", row.D), ("$p", row.P));
        _db.Exec("UPDATE calibration SET is_current=1 WHERE id=$i", ("$i", calibrationId));
        _zones.RefreshLatency(row.D); return null;
    }
}
