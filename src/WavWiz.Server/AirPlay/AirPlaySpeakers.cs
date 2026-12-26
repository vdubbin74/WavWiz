using System.Net;
using System.Text.Json;
using WavWiz.Server.Api;

namespace WavWiz.Server.AirPlay;

/// <summary>
/// F170 (0.6.0): an added AirPlay output is a real Speaker. A successful connect writes a player row + zone row ("airplay:&lt;key&gt;",
/// no zone group = Unassigned) and an output device/endpoint so the speaker card's delay works; the zone layout then routes it like any
/// Player (ZoneLinks.Apply). Speaker card volume / mute / on-off reach the sink through ZoneManager.External*; Forget disconnects it.
/// Added speakers are remembered in setting "airplay.speakers" and reconnected after a restart (retrying while the speaker is away).
/// A failed connect writes nothing, so there is no orphan row.
/// </summary>
public static class AirPlaySpeakers
{
    public const string Key = "airplay.speakers";
    public sealed record Saved(string Key, string? Endpoint, string Name);

    internal static string? KeyOf(string playerId) => playerId.StartsWith("airplay:") ? playerId["airplay:".Length..] : null;
    static List<Saved> Load(Services s) { try { return JsonSerializer.Deserialize<List<Saved>>(s.Db.Setting(Key) ?? "[]") ?? new(); } catch { return new(); } }
    static void Store(Services s, List<Saved> l) => s.Db.SetSetting(Key, JsonSerializer.Serialize(l));

    /// <summary>Wires ZoneManager to the AirPlay outputs and starts reconnecting saved speakers in the background.</summary>
    public static void Attach(Services s, Action<string>? log)
    {
        var z = s.Zones;
        z.ExternalOnline = pid => KeyOf(pid) is string k && s.AirPlayOut?.IsConnected(k) == true;
        z.ExternalTestSound = pid =>
        {
            if (KeyOf(pid) is not string k || s.AirPlayOut?.IsConnected(k) != true) return false;
            _ = s.AirPlayOut.TestToneAsync(k);
            return true;
        };
        z.ExternalPatched = pid => { if (KeyOf(pid) != null) LatestWins.Shared.Run("airplay-push:" + pid, () => Push(s, pid), e => log?.Invoke($"airplay {pid}: push {e.Message}")); };   // HWMP-31: per speaker, latest wins, off the request
        z.ExternalDsp = (devKey, preview, bypass) => { if (KeyOf(devKey) != null) PushDsp(s, devKey, preview, bypass); };
        z.ExternalRemoved = pid =>
        {
            if (KeyOf(pid) is not string k) return;
            lock (Gate) Store(s, Load(s).Where(x => x.Key != k).ToList());
            s.Db.Exec("DELETE FROM output_device WHERE id=$d", ("$d", pid));
            if (s.AirPlayOut != null) _ = s.AirPlayOut.DisconnectAsync(k);
        };
        // Dec 14 2026 (Trevor: the Sonos Era 100 "Kitchen" was unplugged and plugged back in and never rejoined, even after stop + play and ~20 min):
        // the startup reconnect gave up after 40 rounds, and a speaker whose session died (keep-alive timeout) stayed in the outputs as "connected",
        // so nothing ever retried it. A watcher now runs for the life of the server: every few seconds it reconnects saved speakers that are missing,
        // and replaces a dead session (health "error") once the speaker is heard again on the network (mDNS), re-resolving its current IP / port.
        StartWatcher(s, log);
        SonosSync.Start(s, log);                                  // Premium 0.1.4: two-way volume with a Sonos's own volume
        SpeakerButtons.Start(s, log);                             // Premium 0.1.6: a Sonos's own play / pause (UPnP transport) and the AirPlay 2 event channel
        if (Load(s).Count > 0) DacpRemote.EnsureStarted(s, log);   // Premium 0.1.4: the speakers' own play / pause / skip buttons
        // Dec 23 2026 (Trevor: after the Pi server was restarted, the AirPlay speakers stayed offline until he removed and added them again):
        // a speaker added from the app is saved without an address, and the watcher only reconnects it once discovery has seen it. Discovery used to
        // start only when someone opened Add speaker, so after a restart nothing ever saw it. With saved AirPlay speakers, start discovery now (like Cast).
        if (Load(s).Count > 0) { try { AirPlaySenderApi.Ensure(s); } catch (Exception e) { log?.Invoke("airplay: discovery could not start at server start: " + e.Message); } }
    }

    static Services? _svc; static Action<string>? _log;
    static readonly System.Collections.Concurrent.ConcurrentDictionary<string, byte> _busy = new();
    static readonly System.Collections.Concurrent.ConcurrentDictionary<string, DateTimeOffset> _lastOk = new(), _lastTry = new();
    public static TimeSpan WatchEvery = TimeSpan.FromSeconds(10);

    static void StartWatcher(Services s, Action<string>? log)
    {
        _svc = s; _log = log;
        // one watcher per server start (tests start several servers in one process)
        _ = Task.Run(async () =>
        {
            try { await Task.Delay(4000, s.Stop.Token); } catch { return; }
            while (!s.Stop.IsCancellationRequested)
            {
                try { await CheckAll(s, log, play: false); } catch (Exception e) { log?.Invoke("airplay watcher: " + e.Message); }
                try { await Task.Delay(WatchEvery, s.Stop.Token); } catch { return; }
            }
        });
    }

    /// <summary>Every play / resume retries offline AirPlay members (dead session or not connected).</summary>
    public static void RetryOnPlay()
    {
        var s = _svc; if (s == null) return;
        _ = Task.Run(async () => { try { await CheckAll(s, _log, play: true); } catch (Exception e) { _log?.Invoke("airplay retry on play: " + e.Message); } });
    }

    /// <summary>Manual "Reconnect now" for one speaker.</summary>
    public static Task<bool> ReconnectNow(string key) => _svc == null ? Task.FromResult(false) : Reconnect(_svc, _log, key, force: true, manual: true);

    /// <summary>Premium 0.1.4: one dot per saved speaker. online (green) = a working session; reconnecting (amber) = saved and switched on but no working session, the watcher is retrying;
    /// offline (gray) = switched off in the zones (not retried). Detail is a short reason for the tooltip, never a long error box.</summary>
    public sealed record SpeakerStatus(string Key, string PlayerId, string Name, string Status, string? Detail, string? HealthState);
    public static List<SpeakerStatus> Statuses(Services s)
    {
        var res = new List<SpeakerStatus>(); var zs = s.Zones.Zones();
        foreach (var sv in Load(s))
        {
            var pid = AirPlayOutputs.PlayerId(sv.Key); var z = zs.FirstOrDefault(x => x.PlayerId == pid); var o = s.AirPlayOut?.Get(sv.Key);
            var h = o?.HealthFn?.Invoke();
            string st; string? d;
            if (z != null && !z.Enabled) { st = "offline"; d = "Switched off"; }
            else if (o == null) { st = "reconnecting"; d = "Not heard on the network yet. WavWiz keeps trying."; }
            else if (Dead(o)) { st = "reconnecting"; d = h?.Detail ?? "The speaker stopped answering."; }
            else if (h?.State == "connecting") { st = "reconnecting"; d = h?.Detail ?? "Connecting"; }
            else { st = "online"; d = h?.State == "error" ? h?.Detail : null; }
            res.Add(new SpeakerStatus(sv.Key, pid, o?.Name ?? sv.Name, st, d, h?.State));
        }
        return res;
    }

    public static DateTimeOffset? LastSeen(string key) => _lastOk.TryGetValue(key, out var t) ? t : null;

    /// <summary>A session that died after working: AirPlay 2 keep-alive stopped ("stopped answering"). Other errors (timing never arrived, firewall) are not retried in a loop.</summary>
    static bool Dead(AirPlayOutputs.Out? o) { var h = o?.HealthFn?.Invoke(); return h != null && h.Value.State == "error" && (h.Value.Detail ?? "").Contains("stopped answering"); }

    static IPEndPoint? Discovered(Services s, string key)
    {
        try
        {
            var d = s.AirPlayBrowse?.State.Devices(DateTimeOffset.UtcNow).FirstOrDefault(x => string.Equals(x.Id, key, StringComparison.OrdinalIgnoreCase)); if (d == null) return null;
            var ip = d.Addresses.Select(IPAddress.Parse).OrderBy(x => x.AddressFamily == System.Net.Sockets.AddressFamily.InterNetwork ? 0 : 1).FirstOrDefault(); if (ip == null) return null;
            return new IPEndPoint(ip, d.AirPlayPort > 0 ? d.AirPlayPort : d.RaopPort);
        }
        catch { return null; }
    }
    static async Task<bool> Reachable(IPEndPoint ep)
    {
        try { using var c = new System.Net.Sockets.TcpClient(); using var cts = new CancellationTokenSource(2000); await c.ConnectAsync(ep, cts.Token); return true; } catch { return false; }
    }

    static bool Seen(Services s, string key) => s.AirPlayBrowse?.State.Devices(DateTimeOffset.UtcNow).Any(d => string.Equals(d.Id, key, StringComparison.OrdinalIgnoreCase)) == true;

    static async Task CheckAll(Services s, Action<string>? log, bool play)
    {
        foreach (var sv in Load(s))
        {
            var o = s.AirPlayOut?.Get(sv.Key);
            var h = o?.HealthFn?.Invoke().State;
            if (o != null && !Dead(o)) { if (h == "ok" || h == null) _lastOk[sv.Key] = DateTimeOffset.UtcNow; continue; }
            if (o != null && !play && !Seen(s, sv.Key) && sv.Endpoint == null) continue;   // dead and not heard on the network yet: wait for it to come back
            if (o == null && !play && sv.Endpoint == null && !Seen(s, sv.Key)) continue;
            if (!play && _lastTry.TryGetValue(sv.Key, out var lt) && DateTimeOffset.UtcNow - lt < TimeSpan.FromSeconds(8)) continue;
            await Reconnect(s, log, sv.Key, force: play);
        }
    }

    static async Task<bool> Reconnect(Services s, Action<string>? log, string key, bool force, bool manual = false)
    {
        if (!_busy.TryAdd(key, 0)) return false;
        try
        {
            _lastTry[key] = DateTimeOffset.UtcNow;
            var sv = Load(s).FirstOrDefault(x => x.Key == key); if (sv == null) return false;
            AirPlaySenderApi.Ensure(s);
            var outs = AirPlaySenderApi.Outs(s);
            var o = outs.Get(key);
            // "Reconnect now" (manual) also restarts a session that is stuck in error / connecting, not only a dead one
            if (o != null && !Dead(o) && !(manual && o.HealthFn?.Invoke().State is "error" or "connecting")) return true;
            // prefer the current mDNS address / port (it may have changed after a reboot); fall back to the saved endpoint
            string? endpoint = Seen(s, key) ? null : sv.Endpoint;
            if (endpoint == null && !Seen(s, key)) return false;
            if (o != null)
            {
                // reach the speaker first: a dead session is only dropped once the speaker accepts a connection again, so it stays listed (offline) meanwhile
                var target = endpoint != null ? IPEndPoint.Parse(endpoint) : Discovered(s, key);
                if (target == null || !await Reachable(target)) return false;
                log?.Invoke($"airplay {key}: {o.Name}: session is dead ({o.HealthFn?.Invoke().Detail}); restarting it");
                await outs.DisconnectAsync(key);
            }
            var n = await outs.ConnectAsync(key, endpoint, 0, 0); // 0.1.8: start quiet (a Sonos could take 50 as its own volume); Push below sets the saved volume
            Register(s, n, sv.Endpoint);
            _lastOk[key] = DateTimeOffset.UtcNow;
            log?.Invoke($"airplay {key}: rejoined at {n.Address}");
            s.Events.Publish("zones");
            return true;
        }
        catch (Exception e) { log?.Invoke($"airplay {key}: rejoin failed ({e.Message}), will retry"); return false; }
        finally { _busy.TryRemove(key, out _); }
    }

    static readonly object Gate = new();
    static readonly System.Collections.Concurrent.ConcurrentDictionary<string, AirPlayOutputs.Out> _sonosSess = new();   // 0.1.8: the session last seen per Sonos

    /// <summary>Called after a successful connect: create/update the speaker rows, remember it, route it and apply the card's volume/mute/on-off.</summary>
    public static void Register(Services s, AirPlayOutputs.Out o, string? endpoint)
    {
        var pid = AirPlayOutputs.PlayerId(o.Key); var now = DateTimeOffset.UtcNow.ToString("O"); var db = s.Db;
        db.Exec("INSERT INTO player(id,name,machine_name,app_version,last_seen_at,link_type) VALUES($i,$n,$m,$v,$t,'airplay') ON CONFLICT(id) DO UPDATE SET machine_name=$m,app_version=$v,last_seen_at=$t,link_type='airplay'",
            ("$i", pid), ("$n", o.Name), ("$m", "AirPlay " + o.Address), ("$v", o.Kind), ("$t", now));
        bool isNew = Convert.ToInt32(db.Scalar("SELECT COUNT(*) FROM zone WHERE player_id=$p", ("$p", pid))) == 0;
        if (isNew) db.Insert("INSERT INTO zone(name,player_id,sort,volume,active_output_device_id) VALUES($n,$p,(SELECT COALESCE(MAX(sort),0)+1 FROM zone),$v,$p)", ("$n", o.Name), ("$p", pid), ("$v", (double)o.Volume));   // 0.7.1 t2078u: a new speaker starts in Unassigned (no automatic "Everywhere" zone)
        db.Exec("INSERT INTO output_device(id,kind,friendly_name) VALUES($d,'other',$n) ON CONFLICT(id) DO UPDATE SET friendly_name=$n", ("$d", pid), ("$n", o.Name));
        db.Exec("INSERT INTO output_endpoint(output_device_id,player_id,win_endpoint_id,last_seen_at,connected) VALUES($d,$d,'airplay',$t,1) ON CONFLICT(player_id,win_endpoint_id) DO UPDATE SET last_seen_at=$t,connected=1", ("$d", pid), ("$t", now));
        lock (Gate) { var l = Load(s).Where(x => x.Key != o.Key).ToList(); l.Add(new Saved(o.Key, endpoint, o.Name)); Store(s, l); }
        DacpRemote.EnsureStarted(s, _log);
        s.Links?.Apply(pid);
        _ = Push(s, pid);
        s.Events.Publish("zones");
    }

    /// <summary>Card state -> sink: on/off (group membership), volume (0 when muted), delay (saved manual/ear calibration).</summary>
    public static async Task Push(Services s, string pid)
    {
        if (KeyOf(pid) is not string k || s.AirPlayOut is not { } outs || !outs.IsConnected(k)) return;
        var z = s.Zones.Zones().FirstOrDefault(x => x.PlayerId == pid); if (z == null) return;
        outs.SetEnabled(k, z.Enabled);
        var o0 = outs.Get(k);
        // Premium 0.1.4: a Sonos has its OWN volume next to the AirPlay stream volume. Its own volume follows the card (the speaker's output = zone level x its own max / 100, never above EffectiveCap);
        // the AirPlay stream volume stays fixed so the two cannot add up (that was the "way too loud" Kitchen).
        if (o0 != null && await SonosSync.IsSonos(o0))
        {
            if (!ReferenceEquals(_sonosSess.GetValueOrDefault(k), o0)) { _sonosSess[k] = o0; SonosSync.Connected(o0, "connect"); }   // 0.1.8: a new session starts the settling window
            if (o0.Volume != SonosSync.FixedAirPlayVolume) await outs.SetVolumeAsync(k, SonosSync.FixedAirPlayVolume);
            await SonosSync.Apply(o0, z.Muted ? 0 : (int)Math.Round(Math.Min(z.Volume, s.Zones.EffectiveCap(z.Id))), SonosSync.InGuard(k) ? "saved volume after connect" : "card", force: SonosSync.InGuard(k));
        }
        else await outs.SetVolumeAsync(k, z.Muted ? 0 : (int)Math.Round(z.Volume));
        // 0.7.1: minus the zone's "vs house" offset (+ = the zone sounds later; 0 = the saved delay as before)
        var o = z.Outputs.FirstOrDefault(); if (o != null && (!o.NotCalibrated || z.HouseOffsetMs != 0 || o.LatencyMs != 0) && double.IsFinite(o.LatencyMs))
        // HWMP-108: an uncalibrated speaker also gets its default delay (AirPlay / DLNA default, 0 = as before)
        outs.SetDelay(k, (int)Math.Round(o.LatencyMs - z.HouseOffsetMs));
        PushDsp(s, pid);
    }

    /// <summary>Pushes the speaker's assigned (or preview) DspPreset + Loudness reference volume into its in-process AirPlay DspChain.</summary>
    public static void PushDsp(Services s, string pid, JsonElement? preview = null, bool? previewBypass = null)
    {
        if (KeyOf(pid) is not string k || s.AirPlayOut is not { } outs || !outs.IsConnected(k)) return;
        var z = s.Zones.Zones().FirstOrDefault(x => x.PlayerId == pid);
        double vol = z == null ? 100 : (z.Muted ? 0 : Math.Min(z.Volume, s.Zones.EffectiveCap(z.Id)));
        JsonElement? raw; bool bypass;
        if (preview != null) { raw = preview; bypass = previewBypass ?? false; }
        else { var (_, bp, p) = s.Dsp.Effective(pid); raw = s.Dsp.ForPlayer(p); bypass = bp; }
        if (z != null) raw = Zones.ZoneManager.WithChannel(raw, s.Zones.ChannelOf(z.Id));
        var parsed = raw is { ValueKind: JsonValueKind.Object } je ? Dsp.DspService.Parse(je).Preset : null;
        var preset = (parsed ?? WavWiz.Dsp.DspPreset.Flat) with { Bypass = bypass };
        outs.SetDsp(k, preset, vol);
    }
}
