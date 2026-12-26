using System.Collections.Concurrent;
using WavWiz.Core.AirPlay;
using WavWiz.Server.Api;
using WavWiz.Server.Media;
using WavWiz.Server.Playback;

namespace WavWiz.Server.AirPlay;

public enum SpeakerAct { Pause, Resume, Next, Prev }

/// <summary>The WavWiz zone a speaker plays (a view the button logic needs; production wraps the zone's playback group, tests use a fake).</summary>
public interface IButtonZone
{
    string ZoneName { get; }
    string GroupId { get; }
    /// <summary>"playing" | "paused" | "stopped"</summary>
    string State { get; }
    string? Title { get; }
    /// <summary>Changes when the zone's own track changes (never counts as a skip).</summary>
    long TrackKey { get; }
    void Do(SpeakerAct act);
    /// <summary>The zone's current item is a radio station.</summary>
    bool IsRadio => false;
    /// <summary>Radio only: the song title the station is reporting right now (ICY StreamTitle), if known.</summary>
    string? LiveTitle => null;
    /// <summary>Radio only: switch to the next (+1) or previous (-1) station. Returns false when there is no other station.</summary>
    bool StepStation(int dir) => false;
}

/// <summary>Premium 0.1.6 (Trevor: the Sonos Era 100's own play / pause / skip buttons do nothing while WavWiz streams to it over AirPlay 2). The Era 100 never calls the sender back with DACP in
/// AirPlay 2 (confirmed on real hardware: DacpRemote listens, the firewall is open, nobody connects). Two signals are used, and either one is enough:
///  1. The AirPlay 2 EVENT channel (the session's own TCP connection): the speaker reports its buttons as MediaRemote commands, "sendMediaRemoteCommand" paus / play / plps / nitm / pitm
///     (see <see cref="Ap2Events"/>; this is how OwnTone controls itself from a HomePod). Explicit, so this is the only signal that can mean next / previous.
///  2. The speaker's UPnP AVTransport (the same :1400 SOAP path SonosSync already uses for volume): TransportState PLAYING &lt;-&gt; PAUSED_PLAYBACK / STOPPED, polled about once a second. A change that
///     holds for ~1.5 s while WavWiz is the speaker's AirPlay source and WavWiz did not just change that zone itself is "the speaker's button" -> pause / resume the zone's playback group.
/// Echo safety: the zone's own state / track changes (and every action taken here) stamp the group; a transport change inside the echo window counts as ours and does nothing. Track changes
/// in the zone never produce a skip (a skip only comes from an explicit nitm / pitm). Nothing happens unless the speaker's AVTransport URI is an AirPlay source (x-sonos-vli:...,airplay:...)
/// and it is not another sender's stream (title check). One info line per transport change and per action, so a real-hardware log shows exactly what the speaker did.</summary>
public sealed class SpeakerButtons
{
    public static TimeSpan Debounce = TimeSpan.FromSeconds(0.6), EchoWindow = TimeSpan.FromSeconds(6), TitleTrust = TimeSpan.FromSeconds(30);

    /// <summary>"airplay" for x-sonos-vli:...,airplay:..., "none" when nothing is loaded, "other:&lt;scheme&gt;" for anything else (Sonos app, Spotify, line-in, queue), "unknown" when unreadable.</summary>
    public static string Classify(string? uri, string? trackUri)
    {
        if (uri == null && trackUri == null) return "unknown";
        foreach (var x in new[] { uri, trackUri })
            if (!string.IsNullOrWhiteSpace(x) && System.Text.RegularExpressions.Regex.IsMatch(x, @"^x-sonos-vli:.*,airplay:|(^|[,:])airplay:", System.Text.RegularExpressions.RegexOptions.IgnoreCase)) return "airplay";
        var u = string.IsNullOrWhiteSpace(uri) ? trackUri : uri;
        if (string.IsNullOrWhiteSpace(u)) return "none";
        var i = u.IndexOf(':'); return "other:" + (i > 0 ? u[..i] : u);
    }

    public static string Norm(string? state) => (state ?? "").Trim().ToUpperInvariant() switch { "PLAYING" => "PLAYING", "PAUSED_PLAYBACK" or "PAUSED" => "PAUSED_PLAYBACK", "STOPPED" or "NO_MEDIA_PRESENT" => "STOPPED", "TRANSITIONING" => "TRANSITIONING", var x => x.Length == 0 ? "UNKNOWN" : x };

    public sealed record Ctx(string Prev, string Cur, string Source, string GroupState, bool Ours, bool TitleOk, bool SessionHealthy);

    /// <summary>The mapping, pure: a held transport change -> the zone action (or null and why not).</summary>
    public static (SpeakerAct? Act, string Why) Decide(Ctx c)
    {
        if (c.Prev == c.Cur) return (null, "no change");
        if (c.Source != "airplay") return (null, "not WavWiz's AirPlay source (" + c.Source + ")");
        if (!c.SessionHealthy) return (null, "WavWiz's session to the speaker is not healthy");
        if (!c.TitleOk) return (null, "the speaker is showing a different title, another AirPlay sender");
        if (c.Ours) return (null, "ours=yes, WavWiz changed the zone just now");
        bool wasOn = c.Prev is "PLAYING" or "TRANSITIONING", off = c.Cur is "PAUSED_PLAYBACK" or "STOPPED", on = c.Cur == "PLAYING";
        if (off && wasOn) return c.GroupState == "playing" ? (SpeakerAct.Pause, "speaker stopped") : (null, "the zone is not playing");
        if (on && !wasOn) return c.GroupState == "paused" ? (SpeakerAct.Resume, "speaker started") : (null, "the zone is not paused");
        return (null, "nothing to map");
    }

    /// <summary>Normalised title match (either contains the other); true when either side has no title.</summary>
    public static bool TitleMatches(string? speaker, string? zone)
    {
        static string N(string? s) => new string((s ?? "").ToLowerInvariant().Where(char.IsLetterOrDigit).ToArray());
        var a = N(speaker); var b = N(zone); return a.Length == 0 || b.Length == 0 || a.Contains(b) || b.Contains(a);
    }

    /// <summary>Premium 0.1.6 fix (Dec 16 2026, 2:26 AM: the Kitchen started playing by itself). After a dropout / reconnect / session restart the speaker goes
    /// STOPPED -> PLAYING on its own when WavWiz's AirPlay session comes back, and that was read as the speaker's play button. From the first sign of trouble until the
    /// session is healthy again and the transport has been steady for <see cref="Settle"/>, transport changes only move the baseline and never act on the zone.</summary>
    public static TimeSpan Settle = TimeSpan.FromSeconds(5), PollGap = TimeSpan.FromSeconds(15);   // longer than the 5 s idle poll, so a normal quiet spell is not a dropout

    sealed class Sp
    {
        public string? Raw, Stable, Source, Title; public bool Healthy = true; public DateTimeOffset LastTick = DateTimeOffset.MinValue;
        public bool Disrupted; public DateTimeOffset CalmSince = DateTimeOffset.MinValue;   // settling after a dropout / reconnect
        public (string State, DateTimeOffset Since)? Cand; public DateTimeOffset MatchedAt = DateTimeOffset.MinValue;
        public readonly Dictionary<SpeakerAct, DateTimeOffset> LastAct = new();
    }
    sealed class Grp { public string State = ""; public long Track; public DateTimeOffset Own = DateTimeOffset.MinValue; }
    readonly ConcurrentDictionary<string, Sp> _sp = new(); readonly ConcurrentDictionary<string, Grp> _grp = new();
    readonly Func<DateTimeOffset> _now; readonly Action<string>? _log; readonly Func<string, IButtonZone?> _zone;
    public SpeakerButtons(Func<string, IButtonZone?> zoneOf, Action<string>? log, Func<DateTimeOffset>? now = null) { _zone = zoneOf; _log = log; _now = now ?? (() => DateTimeOffset.UtcNow); }
    Sp Of(string pid) => _sp.GetOrAdd(pid, _ => new Sp());

    /// <summary>The zone's own state / track just changed (or we changed it): a speaker transport change that follows is an echo.</summary>
    void NoteOwn(IButtonZone z, DateTimeOffset now, bool force = false)
    {
        var g = _grp.GetOrAdd(z.GroupId, _ => new Grp { State = z.State, Track = z.TrackKey });
        if (force || g.State != z.State || g.Track != z.TrackKey) { g.Own = now; g.State = z.State; g.Track = z.TrackKey; }
    }
    void Disrupt(Sp sp) { sp.Disrupted = true; sp.CalmSince = DateTimeOffset.MinValue; }

    /// <summary>True while the speaker is settling after a dropout / reconnect: inferred or reported button events are not acted on.</summary>
    bool Settling(Sp sp, DateTimeOffset now)
    {
        if (!sp.Disrupted) return false;
        if (sp.CalmSince == DateTimeOffset.MinValue || now - sp.CalmSince < Settle) return true;
        sp.Disrupted = false; return false;
    }

    /// <summary>The AirPlay session to this speaker dropped, closed or was restarted (called from AirPlayOutputs for every session event).</summary>
    public void NoteSessionEvent(string playerId, string kind)
    {
        if (kind is "event-closed" or "rtsp-closed" or "feedback-failed") Disrupt(Of(playerId));
    }

    bool OursNow(IButtonZone? z, DateTimeOffset now) => z != null && _grp.TryGetValue(z.GroupId, out var g) && now - g.Own < EchoWindow;
    static string Verb(SpeakerAct a) => a switch { SpeakerAct.Pause => "pause", SpeakerAct.Resume => "resume", SpeakerAct.Next => "next", _ => "previous" };

    /// <summary>One reading of one speaker's AVTransport (the poller calls this about once a second; public for tests).</summary>
    public void Tick(string playerId, string name, SonosControl.Reading r, bool sessionHealthy = true)
    {
        var z = _zone(playerId); var sp = Of(playerId); var now = _now();
        if (z != null) NoteOwn(z, now);
        // dropout / reconnect detection: the poll skipped this speaker for a while (unreachable), the session is not healthy (keep-alive lost, or a new session still connecting),
        // the session came back to healthy, or the speaker lost the AirPlay source and got it again
        if (sp.LastTick != DateTimeOffset.MinValue && now - sp.LastTick > PollGap) Disrupt(sp);
        sp.LastTick = now;
        if (!sessionHealthy || (!sp.Healthy && sessionHealthy)) Disrupt(sp);
        sp.Healthy = sessionHealthy;
        var src = Classify(r.Uri, r.TrackUri);
        if (sp.Source == "airplay" && src != "airplay" && src != "unknown") Disrupt(sp);
        if (sp.Source != null && sp.Source != "airplay" && sp.Source != "unknown" && src == "airplay") Disrupt(sp);
        var ours = OursNow(z, now); var raw = Norm(r.State);
        if (sp.Source != null && sp.Source != src) _log?.Invoke($"sonos {name}: source {sp.Source} -> {src}");
        sp.Source = src;
        if (src == "airplay" && z != null && TitleMatches(r.Title, z.Title)) sp.MatchedAt = now;
        if (src == "airplay" && !string.IsNullOrEmpty(r.Title) && r.Title != sp.Title) _log?.Invoke($"sonos {name}: speaker shows '{r.Title}' (zone {z?.ZoneName ?? "?"} is on '{z?.Title ?? "nothing"}')");
        sp.Title = r.Title;
        if (sp.Raw == null) { sp.Raw = raw; if (raw != "TRANSITIONING") sp.Stable = raw; _log?.Invoke($"sonos {name}: transport {raw} (source {src}, first reading)"); return; }
        if (raw != sp.Raw) { _log?.Invoke($"sonos {name}: transport {sp.Raw} -> {raw} (source {src}, ours={(ours ? "yes" : "no")})"); sp.Raw = raw; }
        if (raw == "TRANSITIONING") return;                       // a blip between two states, never a button
        if (sp.Disrupted)
        {
            // settling: follow the speaker without acting; the calm timer runs only while healthy, on AirPlay, and steady
            bool calm = sessionHealthy && src == "airplay" && raw == sp.Stable;
            if (!calm) sp.CalmSince = DateTimeOffset.MinValue; else if (sp.CalmSince == DateTimeOffset.MinValue) sp.CalmSince = now;
        }
        if (raw == sp.Stable) { sp.Cand = null; Settling(sp, now); return; }
        if (sp.Cand is not { } c || c.State != raw) { sp.Cand = (raw, now); return; }
        if (now - c.Since < Debounce) return;                     // the debounce: the new state has to hold
        var prev = sp.Stable ?? raw; sp.Stable = raw; sp.Cand = null;
        var titleOk = TitleMatches(r.Title, z?.Title) || now - sp.MatchedAt < TitleTrust || RadioTitleOk(z, r.Title);
        if (Settling(sp, now)) { _log?.Invoke($"sonos {name}: transport {prev} -> {raw} held {Debounce.TotalSeconds:0.#} s: no action (settling after a dropout / reconnect, not a button press)"); return; }
        var (act, why) = Decide(new Ctx(prev, raw, src, z?.State ?? "none", ours, titleOk, sessionHealthy));
        if (act == null || z == null) { _log?.Invoke($"sonos {name}: transport {prev} -> {raw} held {Debounce.TotalSeconds:0.#} s: no action ({(z == null ? "no zone" : why)})"); return; }
        Perform(playerId, name, z, act.Value, "upnp transport", now);
    }

    /// <summary>Radio: the speaker shows the station's current song (e.g. 'Perfect Man'), not the station name the zone is on, so the plain title
    /// check called our own radio "another AirPlay sender" and refused the play. For a radio item accept the song title the station reports, or any
    /// title while the station has not reported one yet. Normal tracks keep the strict check.</summary>
    static bool RadioTitleOk(IButtonZone? z, string? speakerTitle)
    {
        if (z == null || !z.IsRadio) return false;
        var live = z.LiveTitle;
        return string.IsNullOrWhiteSpace(live) || string.IsNullOrWhiteSpace(speakerTitle) || TitleMatches(speakerTitle, live);
    }

    void Perform(string playerId, string name, IButtonZone z, SpeakerAct act, string via, DateTimeOffset now)
    {
        var sp = Of(playerId);
        if (sp.LastAct.TryGetValue(act, out var last) && now - last < Debounce) { _log?.Invoke($"sonos {name}: speaker button {Verb(act)} ignored (debounced, {(now - last).TotalSeconds:0.0} s after the last one)"); return; }
        sp.LastAct[act] = now;
        if (act is SpeakerAct.Next or SpeakerAct.Prev && z.IsRadio)
        {
            // radio: next / previous switch stations (My stations order), never move inside a playlist queue that happens to hold the station
            _log?.Invoke($"sonos {name}: speaker button -> zone {z.ZoneName} {(act == SpeakerAct.Next ? "next" : "previous")} station (via {via})");
            try { if (!z.StepStation(act == SpeakerAct.Next ? 1 : -1)) _log?.Invoke($"sonos {name}: no other saved station to switch to"); }
            catch (Exception e) { _log?.Invoke($"sonos {name}: zone {z.ZoneName} station switch failed: {e.Message}"); }
            NoteOwn(z, now, force: true); return;
        }
        _log?.Invoke($"sonos {name}: speaker button -> zone {z.ZoneName} {Verb(act)} (via {via})");
        try { z.Do(act); } catch (Exception e) { _log?.Invoke($"sonos {name}: zone {z.ZoneName} {Verb(act)} failed: {e.Message}"); }
        NoteOwn(z, now, force: true);                             // what we just did must not bounce back as another button press
    }

    /// <summary>A MediaRemote command from the speaker over the AirPlay 2 event channel (paus / play / plps / nitm / pitm / dvlc).</summary>
    public void OnCommand(string playerId, string name, string command)
    {
        var z = _zone(playerId); var sp = Of(playerId); var now = _now();
        if (z == null) { _log?.Invoke($"sonos {name}: speaker command '{command}' ignored (no zone plays on this speaker)"); return; }
        if (sp.Source != null && sp.Source != "airplay" && sp.Source != "unknown") { _log?.Invoke($"sonos {name}: speaker command '{command}' ignored (not WavWiz's source: {sp.Source})"); return; }
        if (command is "paus" or "play" or "plps" or "nitm" or "pitm" && Settling(sp, now))
        { _log?.Invoke($"sonos {name}: speaker command '{command}' ignored (settling after a dropout / reconnect)"); return; }
        SpeakerAct? act = command switch
        {
            // radio: a paused Era 100 sends 'paus' again when its play button is pressed (seen Dec 15 21:01:40 / 21:02:05), so on paused radio that means resume
            "paus" => z.State == "playing" ? SpeakerAct.Pause : z.State == "paused" && z.IsRadio ? SpeakerAct.Resume : null,
            "play" => z.State == "paused" ? SpeakerAct.Resume : null,
            "plps" => z.State == "playing" ? SpeakerAct.Pause : z.State == "paused" ? SpeakerAct.Resume : null,
            "nitm" => z.State == "stopped" ? null : SpeakerAct.Next,
            "pitm" => z.State == "stopped" ? null : SpeakerAct.Prev,
            _ => null,
        };
        if (act == null) { _log?.Invoke($"sonos {name}: speaker command '{command}': no action (zone {z.ZoneName} is {z.State})"); return; }
        Perform(playerId, name, z, act.Value, "AirPlay event " + command, now);
    }

    // ---------------------------------------------------------------- production wiring
    sealed class ConductorZone : IButtonZone
    {
        readonly Services _s; readonly Conductor _c; readonly string _pid; readonly string _name; readonly string _gid;
        public ConductorZone(Services s, string pid, string name) { _s = s; _pid = pid; _name = name; _gid = s.Registry.GroupOf(pid); _c = s.Registry.ForPlayer(pid); }
        public string ZoneName => _name; public string GroupId => _gid;
        public string State => _c.State switch { PlayState.Playing => "playing", PlayState.Paused => "paused", _ => "stopped" };
        public string? Title => _c.Now().Item?.Title; public long TrackKey => _c.Now().Item?.Id ?? -1;
        public bool IsRadio => _c.Now().Item?.Kind == "radio";
        public string? LiveTitle => _c.Now() is { Item.Kind: "radio" } n ? RadioLive.Parse(n.LiveTitle)?.Title : null;
        public bool StepStation(int dir) => Features.RadioStations.StepStation(_s.Db, _c, dir);   // Dec 16 2026: shared with /stream/next and /stream/prev
        public void Do(SpeakerAct a)
        {
            switch (a)
            {
                case SpeakerAct.Pause: _c.Pause(); break;
                case SpeakerAct.Resume: AirPlaySpeakers.RetryOnPlay(); _c.Resume(); break;
                case SpeakerAct.Next: _s.Keep?.FillForSkip(_c); _c.Next(); break;
                default: _c.Prev(); break;
            }
        }
    }
    public static SpeakerButtons? Instance { get; private set; }
    public static TimeSpan PollActive = TimeSpan.FromMilliseconds(500), PollIdle = TimeSpan.FromSeconds(2);

    static IButtonZone? ZoneOf(Services s, string pid)
    {
        var z = s.Zones.Zones().FirstOrDefault(x => x.PlayerId == pid); if (z == null || s.Registry.IsSilent(pid)) return null;
        return new ConductorZone(s, pid, z.Name);
    }

    public static void Start(Services s, Action<string>? log)
    {
        var inst = Instance = new SpeakerButtons(pid => ZoneOf(s, pid), log);
        _ = Task.Run(async () =>
        {
            try { await Task.Delay(6000, s.Stop.Token); } catch { return; }
            var fullAt = new Dictionary<string, DateTimeOffset>(); var last = new Dictionary<string, SonosControl.Reading>();
            while (!s.Stop.IsCancellationRequested)
            {
                bool active = false;
                try
                {
                    if (s.AirPlayOut is { } outs)
                        foreach (var z in s.Zones.Zones().Where(z => z.PlayerId.StartsWith("airplay:") && z.Enabled).ToList())
                        {
                            var k = AirPlaySpeakers.KeyOf(z.PlayerId); var o = k == null ? null : outs.Get(k); if (o == null || !await SonosSync.IsSonos(o)) continue;
                            var host = SonosControl.HostOf(o.Address); var now = DateTimeOffset.UtcNow;
                            // the transport state is read every poll (1 SOAP call); the source URI + title (2 more) when the state changed and every 4 s
                            var have = last.TryGetValue(z.PlayerId, out var lr); bool full = !have || !fullAt.TryGetValue(z.PlayerId, out var at) || now - at > TimeSpan.FromSeconds(4);
                            var r = await SonosControl.ReadAsync(host, full); if (r == null) continue;
                            if (!full && lr != null && r.State != lr.State) { r = await SonosControl.ReadAsync(host, true); if (r == null) continue; full = true; }
                            if (full) fullAt[z.PlayerId] = now; else r = r with { Uri = lr!.Uri, TrackUri = lr.TrackUri, Title = lr.Title };
                            last[z.PlayerId] = r;
                            var h = o.HealthFn?.Invoke().State; inst.Tick(z.PlayerId, o.Name, r, sessionHealthy: h is null or "ok");
                            if (ZoneOf(s, z.PlayerId) is { State: not "stopped" }) active = true;
                        }
                }
                catch (Exception e) { log?.Invoke("sonos transport poll: " + e.Message); }
                try { await Task.Delay(active ? PollActive : PollIdle, s.Stop.Token); } catch { return; }
            }
        });
    }

    /// <summary>AirPlayOutputs hands every session event here (it has already logged it).</summary>
    public static void OnAirPlayEvent(string key, string name, Ap2Event e)
    {
        Instance?.NoteSessionEvent(AirPlayOutputs.PlayerId(key), e.Kind);
        if (e.Kind == "remote-command" && e.Command != null) Instance?.OnCommand(AirPlayOutputs.PlayerId(key), name, e.Command);
    }
}
