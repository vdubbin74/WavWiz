using WavWiz.Server.Api;
using WavWiz.Server.Playback;

namespace WavWiz.Server.Announce;

/// <summary>
/// 0.7.2 Announce (hold-to-talk). Anyone with Control rights holds the Announce button on a PC or a phone (the phone over HTTPS: browsers only open
/// the microphone on a secure page) and talks; the page streams its microphone here and every speaker in the chosen zone (or Everywhere) hears a
/// chime (on by default, setting <c>announce.chime</c>) and then the voice, with the music turned down 12 dB - never paused or skipped - and faded
/// back up after the talker lets go. One talker at a time. The voice rides the house stream, so all rooms hear it together, a buffer behind the talker.
/// </summary>
public sealed class AnnounceService : IDisposable
{
    public const string ChimeKey = "announce.chime";
    /// <summary>0.8.2: dB offset from "as loud as the music" (-12 .. +6, default 0).</summary>
    public const string LevelKey = "announce.levelDb";
    public const string Everywhere = "everywhere";
    /// <summary>No audio for this long = the page went away without saying so: end the announcement.</summary>
    public const int IdleEndMs = 4000;
    /// <summary>0.8.1 (t2743u-t2745u): no announcement lasts longer than this, even while the page keeps sending audio (a stuck microphone). The page stops itself at 60 s.</summary>
    public const int MaxSessionMs = 90_000;
    public const string BusyText = "Someone else is announcing right now";
    public const string NoSpeakersText = "No speaker is playing in that zone";

    public sealed class Session
    {
        public required string Id; public required string By; public required string? Zone;
        public required List<(Conductor Cond, AnnounceMixer Mix)> Mixers;
        public long LastDataMs, StartMs; public bool Ended; public string? EndReason;
        /// <summary>Cancelled when the session ends for any reason, so the socket loop that serves it stops waiting and the page is told.</summary>
        public readonly CancellationTokenSource Stopped = new();
        public bool Done => Mixers.All(m => m.Mix.Done);
    }

    private readonly Services _s; private readonly object _l = new(); private Session? _cur; private readonly Timer _tick; private int _seq;
    public Func<long> NowMs { get; set; } = () => Environment.TickCount64;

    public AnnounceService(Services s) { _s = s; _tick = new Timer(_ => { try { Tick(); } catch (Exception e) { _s.Log?.Invoke("announce: " + e.Message); } }, null, 500, 500); }

    /// <summary>Saved setting; anything but an explicit <c>false</c> means on.</summary>
    public bool ChimeDefault() { try { return _s.Db.Setting(ChimeKey)?.Trim() != "false"; } catch { return true; } }

    /// <summary>Saved loudness offset, clamped; anything unreadable means 0 (the same loudness as the music).</summary>
    public double LevelDb() { try { return double.TryParse(_s.Db.Setting(LevelKey), System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out var v) ? Math.Clamp(v, -12, 6) : 0; } catch { return 0; } }

    /// <summary>The groups a target means: "everywhere" = every group a speaker is listening to; "g:&lt;zone id&gt;" / a group id = that zone's group;
    /// null = the house group. Groups nobody listens to are left out.</summary>
    public List<Conductor> Targets(string? zone)
    {
        // HWMP-102: a zone ("g:<id>", sent by Premium) means the queues its own speakers are checked onto. The old lookup below turns it into the
        // zone's old playback group, which under queue-first is usually "default" - so it announced to whoever is on the Main Queue, not to that zone.
        if (zone != null && zone != Everywhere && (zone.StartsWith("g:") || zone.StartsWith("zg:")))
        {
            var qf = QueueFirstTargets(zone);
            if (qf.Count > 0) return qf;
        }
        IEnumerable<Conductor> list;
        if (zone == Everywhere) list = _s.Registry.Live();
        else if (zone == null) list = new[] { _s.Conductor };
        else { var gid = _s.Links.ResolveZone(zone, forPlay: false); if (gid == null) return new(); list = _s.Registry.Get(gid) is { } c ? new[] { c } : Array.Empty<Conductor>(); }
        var found = list.Distinct().Where(c => c.Subscribers().Count > 0).ToList();
        // HWMP-102: queue-first playback. Speakers listen to the queue they are checked onto ("default", "q:<id>", "jukebox"), not to their zone's old
        // playback group, so the old lookup above often finds an empty group ("No speaker is playing in that zone"). When it does, look the target up by
        // queue membership instead: a zone = the queues its speakers are checked onto, a queue = that queue, the house = the Main Queue (else every queue).
        if (found.Count == 0 && zone != Everywhere) found = QueueFirstTargets(zone);
        return found;
    }

    /// <summary>HWMP-102: the queue id a speaker is checked onto, or null when it is on no queue (silent) or unknown.</summary>
    private string? QueueOf(string playerId)
    {
        if (_s.Registry.IsSilent(playerId)) return null;
        var g = _s.Registry.GroupOf(playerId);
        return g == ConductorRegistry.SilentGroupId ? null : g;
    }

    private List<Conductor> Listening(IEnumerable<string> queueIds)
        => queueIds.Distinct().Select(id => _s.Registry.Get(id)).Where(c => c != null && c.Subscribers().Count > 0).Select(c => c!).Distinct().ToList();

    /// <summary>HWMP-102: queue-first lookup of the streams an announcement should play on (see <see cref="Targets"/>).</summary>
    public List<Conductor> QueueFirstTargets(string? zone)
    {
        try
        {
            var devs = _s.Zones.Zones();
            if (zone == null || zone == Conductor.DefaultGroupId)
            {
                var main = Listening(new[] { Conductor.DefaultGroupId });
                if (main.Count > 0 || zone != null) return main;
                // no zone given and the Main Queue has nobody listening: every queue someone is listening to
                return Listening(devs.Select(d => QueueOf(d.PlayerId)).Where(q => q != null).Select(q => q!));
            }
            List<long>? members = null;
            if (zone.StartsWith("g:") && long.TryParse(zone.AsSpan(2), out var zid)) members = _s.Zones.Groups().FirstOrDefault(g => g.Id == zid)?.DeviceIds;
            else if (zone.StartsWith("zg:") && long.TryParse(zone[3..].Split('#')[0], out var oid)) members = _s.Zones.Groups().FirstOrDefault(g => g.Id == oid)?.DeviceIds;
            if (members != null)
            {
                var set = members.ToHashSet();
                return Listening(devs.Where(d => set.Contains(d.Id)).Select(d => QueueOf(d.PlayerId)).Where(q => q != null).Select(q => q!));
            }
            if (_s.Registry.Exists(zone)) return Listening(new[] { zone });   // a queue id ("q:<id>", "jukebox")
            return new();
        }
        catch (Exception e) { try { _s.Log?.Invoke("announce: queue lookup failed: " + e.Message); } catch { } return new(); }
    }

    /// <summary>HWMP-102: a target exists when it is an old playback group / queue the registry knows, or a zone ("g:&lt;id&gt;", "zg:&lt;id&gt;").
    /// Unlike <c>ResolveZone(forPlay: true)</c> this never claims a zone, so announcing to a smaller zone no longer splits it off its larger zone.</summary>
    public bool KnownTarget(string zone)
    {
        try
        {
            if (_s.Links.ResolveZone(zone, forPlay: false) != null) return true;
            string? n = zone.StartsWith("g:") ? zone[2..] : zone.StartsWith("zg:") ? zone[3..].Split('#')[0] : null;
            return n != null && long.TryParse(n, out var id) && _s.Zones.Groups().Any(g => g.Id == id);
        }
        catch { return false; }
    }

    /// <summary>Starts an announcement. Returns the session, or an error for the page.</summary>
    public (Session? Session, string? Error) Begin(string by, string? zone, bool? chime = null)
    {
        lock (_l)
        {
            if (_cur is { Ended: false } busy && NowMs() - busy.LastDataMs < IdleEndMs) return (null, $"{BusyText} ({busy.By})");
            if (zone != null && zone != Everywhere && !KnownTarget(zone)) return (null, "no such zone");
            var targets = Targets(zone); if (targets.Count == 0) return (null, NoSpeakersText);
            _cur?.Mixers.ForEach(m => m.Mix.End());
            bool ch = chime ?? ChimeDefault();
            long startAt = CommonStartUs(targets); double lvl = LevelDb();
            var ses = new Session { Id = "a" + Interlocked.Increment(ref _seq), By = by, Zone = zone, Mixers = targets.Select(c => (c, new AnnounceMixer(ch) { StartAtUs = startAt, LevelDb = lvl, MatchLevel = true })).ToList(), LastDataMs = NowMs(), StartMs = NowMs() };
            // 0.8.2: one log line per announcement so the first (cold) and the next (warm) can be compared: which groups started cold (and got the lead-in), when it is heard
            try { _s.Log?.Invoke($"announce: begin {ses.Id} zone={zone ?? "house"} groups={targets.Count} cold={targets.Count(c => c.AnnounceCold)} preRollMs={AnnounceMixer.ColdPreRollMs} startInMs={Math.Max(0, (startAt - targets[0].Clock.NowUs) / 1000)} levelDb={lvl:0.#}"); } catch { /* logging never blocks an announcement */ }
            foreach (var (c, m) in ses.Mixers) c.BeginAnnounce(m);
            _cur = ses;
            Publish(ses, true);
            return (ses, null);
        }
    }

    /// <summary>0.8.1 (t2775u): THE time every zone's announcement starts to be heard. A playing zone has already made its next 3 - 4.5 s of music (its deepest speaker's buffer), so
    /// the voice can only go in behind that; a stopped zone could start in 0.6 s. Left alone, the stopped zone spoke seconds before the playing ones. Now all of them wait for
    /// the slowest zone's earliest moment (plus a small margin for the frames made while this runs); per-speaker output delays (AirPlay / Cast / DLNA) then line the speakers up
    /// exactly as they do for music.</summary>
    public const long StartMarginUs = 200_000, MaxStartAheadUs = 8_000_000;
    public static long CommonStartUs(IReadOnlyList<Conductor> targets)
    {
        if (targets.Count == 0) return 0;
        long now = targets[0].Clock.NowUs, t = 0;
        foreach (var c in targets) t = Math.Max(t, c.AnnounceEarliestUs());
        return Math.Min(t + StartMarginUs, now + MaxStartAheadUs);
    }

    /// <summary>Microphone audio from the page: 16-bit mono PCM at <paramref name="rate"/>.</summary>
    public void Push(Session ses, ReadOnlySpan<byte> pcm16, int rate)
    {
        if (ses.Ended || pcm16.Length < 2) return;
        var x = AnnounceMixer.FromPcm16(pcm16, rate);
        ses.LastDataMs = NowMs();
        foreach (var (_, m) in ses.Mixers) m.Push(x);
    }

    /// <summary>The talker let go (or the page left): the voice plays out, then the music fades back.</summary>
    public void End(Session ses, string? reason = null)
    {
        lock (_l)
        {
            if (ses.Ended) return; ses.Ended = true; ses.EndReason = reason;
            try { ses.Stopped.Cancel(); } catch { /* disposed */ }
            foreach (var (_, m) in ses.Mixers) m.End();
            if (ReferenceEquals(_cur, ses)) Publish(ses, false);
        }
    }

    public object Status()
    {
        lock (_l) { var c = _cur; bool on = c is { Ended: false };
            return new { active = on, by = on ? c!.By : null, zone = on ? c!.Zone : null, chime = ChimeDefault(), duckDb = AnnounceMixer.DefaultDuckDb, maxSeconds = AnnounceMixer.MaxVoiceSeconds }; }
    }

    /// <summary>One sweep (every 500 ms): an announcement whose page went quiet (<see cref="IdleEndMs"/>) or ran past <see cref="MaxSessionMs"/> is ended, which
    /// ends its mixers: the voice plays out and the zone's music comes back up from the -12 dB duck. Public so tests can drive it with a fake clock.</summary>
    public void Tick()
    {
        Session? stale = null; string? why = null;
        lock (_l)
        {
            if (_cur is { Ended: false } c) { long now = NowMs(); if (now - c.LastDataMs > IdleEndMs) { stale = c; why = "idle"; } else if (now - c.StartMs > MaxSessionMs) { stale = c; why = "timeout"; } }
            if (_cur is { Ended: true } d && d.Done) _cur = null;
        }
        if (stale != null) End(stale, why);
    }

    private void Publish(Session ses, bool active) => _s.Events.Publish("announce", new { active, by = ses.By, zone = ses.Zone });

    public void Dispose() { _tick.Dispose(); lock (_l) _cur?.Mixers.ForEach(m => m.Mix.End()); }
}
