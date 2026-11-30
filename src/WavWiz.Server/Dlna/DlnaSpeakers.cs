using System.Collections.Concurrent;
using System.Text.Json;
using WavWiz.Core.Dlna;
using WavWiz.Server.Api;
namespace WavWiz.Server.Dlna;

/// <summary>
/// 0.8.0: DLNA renderers as regular Speakers (player "dlna:&lt;udn&gt;", link_type 'dlna'), the same model as CastSpeakers: a successful add writes
/// the player / zone / output rows, the speaker card's volume, mute, on/off and delay reach the sink, Forget disconnects, and added renderers are
/// remembered in setting "dlna.speakers" (with their description URL) and reconnected after a restart or a drop. ZoneManager's External* hooks are chained.
/// A saved speaker that answers HTTP/SOAP but is not connected (e.g. Play 705 Transport is locked) is "standby". SSDP ssdp:alive on a
/// saved, assigned, disconnected renderer triggers an immediate reconnect; the 30 s / 60 s retry stays as a fallback.
/// Unassigned speakers are parked: no 60 s reconnect, no ssdp:alive reconnect, no eISCP wake, and the live stream is disconnected.
/// Their presence is still shown (standby / offline) from a cheap description GET every ~60 s and from SSDP alive/byebye.
/// Moving a parked speaker into a zone (or turning that zone on) resumes connect / SSDP / eISCP immediately.
/// </summary>
public static class DlnaSpeakers
{
    public const string Key = "dlna.speakers", WakePrefix = "dlna.wake.";
    public sealed record Saved(string Key, string Location, string Name);
    /// <summary>Ignore repeated ssdp:alive bursts from the same renderer for this long.</summary>
    public static TimeSpan AliveDebounce { get; set; } = TimeSpan.FromSeconds(3);
    /// <summary>Cheap presence probe (description GET only) for unassigned saved speakers.</summary>
    public static TimeSpan ProbeInterval { get; set; } = TimeSpan.FromSeconds(60);
    /// <summary>Minimum gap between eISCP wake bursts for one renderer.</summary>
    public static TimeSpan WakeDebounce { get; set; } = TimeSpan.FromSeconds(15);
    /// <summary>Tests override assignment (true = in a zone) so park / SSDP / wake can be tested without a full Services graph.</summary>
    public static Func<Services, string, bool>? AssignedCheck { get; set; }

    public static string? KeyOf(string playerId) => playerId.StartsWith("dlna:") ? playerId["dlna:".Length..] : null;
    internal static List<Saved> Load(Services s) { try { return JsonSerializer.Deserialize<List<Saved>>(s.Db.Setting(Key) ?? "[]") ?? new(); } catch { return new(); } }
    static void Store(Services s, List<Saved> l) => s.Db.SetSetting(Key, JsonSerializer.Serialize(l));
    static readonly object Gate = new();
    static readonly Dictionary<string, DateTimeOffset> LastAlive = new(StringComparer.OrdinalIgnoreCase);
    static readonly Dictionary<string, DateTimeOffset> LastWake = new(StringComparer.OrdinalIgnoreCase);
    static readonly Dictionary<string, string> Reachability = new(StringComparer.OrdinalIgnoreCase);   // "standby" | "offline" for saved keys not in _outs
    static readonly ConcurrentDictionary<string, SemaphoreSlim> WakeLocks = new(StringComparer.OrdinalIgnoreCase);

    /// <summary>True when the speaker has no zone_group_member row (Unassigned, or its zone was deleted).</summary>
    public static bool IsParked(Services s, string key)
    {
        if (AssignedCheck != null) return !AssignedCheck(s, key);
        return s.Zones.PlayerIsAssigned(DlnaOutputs.PlayerId(key)) != true;
    }

    /// <summary>connected (live sink), standby (renderer answers but is not connected), or offline (no answer / unknown).</summary>
    public static string StateOf(Services s, string key)
    {
        if (s.DlnaOut?.IsConnected(key) == true) return "connected";
        lock (Gate) return Reachability.TryGetValue(key, out var v) ? v : "offline";
    }

    /// <summary>Pure: whether this ssdp:alive should start a reconnect, given the last-handled time for the key.</summary>
    public static bool ShouldHandleAlive(string key, DateTimeOffset now, IDictionary<string, DateTimeOffset> last, TimeSpan debounce)
    {
        if (last.TryGetValue(key, out var t) && now - t < debounce) return false;
        last[key] = now;
        return true;
    }

    public static void NoteReach(Services s, string key, string state, bool publish = true)
    {
        if (state is not ("standby" or "offline")) return;
        lock (Gate)
        {
            if (Reachability.TryGetValue(key, out var cur) && cur == state) { publish = false; }
            else Reachability[key] = state;
        }
        if (publish) s.Events.Publish("zones");
    }

    public static void Attach(Services s, Action<string>? log)
    {
        var z = s.Zones;
        var online = z.ExternalOnline; var patched = z.ExternalPatched; var removed = z.ExternalRemoved; var test = z.ExternalTestSound;
        var state = z.ExternalState; var wake = z.ExternalWake; var layout = z.ExternalLayoutChanged;
        z.ExternalOnline = pid => KeyOf(pid) is string k ? s.DlnaOut?.IsConnected(k) == true : online?.Invoke(pid) == true;
        z.ExternalState = pid => KeyOf(pid) is string k ? StateOf(s, k) : state?.Invoke(pid);
        z.ExternalWake = pid => KeyOf(pid) is string k ? WakeDto(s, k) : wake?.Invoke(pid);
        z.ExternalLayoutChanged = () => { layout?.Invoke(); SyncAssignment(s, log); };
        z.ExternalPatched = pid =>
        {
            if (KeyOf(pid) is not string k) { patched?.Invoke(pid); return; }
            _ = Push(s, pid);
            var row = s.Zones.Zones().FirstOrDefault(x => x.PlayerId == pid);
            if (row != null && row.Enabled && !IsParked(s, k) && s.DlnaOut?.IsConnected(k) != true)
                _ = ConnectNowAsync(s, log, k);
        };
        z.ExternalRemoved = pid =>
        {
            if (KeyOf(pid) is not string k) { removed?.Invoke(pid); return; }
            lock (Gate) { Store(s, Load(s).Where(x => x.Key != k).ToList()); Reachability.Remove(k); LastAlive.Remove(k); LastWake.Remove(k); }
            s.Db.Exec("DELETE FROM output_device WHERE id=$d", ("$d", pid));
            if (s.DlnaOut != null) _ = s.DlnaOut.DisconnectAsync(k);
        };
        z.ExternalTestSound = pid =>
        {
            if (KeyOf(pid) is string k)
            {
                if (IsParked(s, k)) return false;   // unassigned: presence only, no stream / wake / reconnect
                if (s.DlnaOut?.IsConnected(k) == true || StateOf(s, k) == "standby")
                { _ = TestOrConnectAsync(s, k, log); return true; }
                return false;
            }
            return test?.Invoke(pid) == true;
        };
        s.Registry.UserStartedPlaying = c => _ = WakeGroupAsync(s, c.GroupId, log);
        var assigned = Load(s).Where(x => !IsParked(s, x.Key)).Select(x => x.Key).ToList();
        if (assigned.Count > 0) Reconnect(s, log, assigned, firstDelayMs: 4000);
        _ = ListenAlive(s, log);
        _ = ProbeUnassignedLoop(s, log);
    }

    /// <summary>Park unassigned speakers (stop retry / disconnect the stream) and immediately connect ones just moved into an enabled zone.</summary>
    public static void SyncAssignment(Services s, Action<string>? log)
    {
        foreach (var sv in Load(s))
        {
            if (IsParked(s, sv.Key))
            {
                if (s.DlnaOut?.IsConnected(sv.Key) == true)
                {
                    log?.Invoke($"dlna {sv.Key}: unassigned, disconnecting (no retry, no wake)");
                    _ = s.DlnaOut.DisconnectAsync(sv.Key, stop: true);
                }
            }
            else
            {
                var z = s.Zones.Zones().FirstOrDefault(x => x.PlayerId == DlnaOutputs.PlayerId(sv.Key));
                if (z != null && z.Enabled && s.DlnaOut?.IsConnected(sv.Key) != true)
                {
                    log?.Invoke($"dlna {sv.Key}: assigned to a zone, connecting");
                    _ = ConnectNowAsync(s, log, sv.Key);
                }
            }
        }
    }

    static async Task ConnectNowAsync(Services s, Action<string>? log, string key)
    {
        try
        {
            await MaybeWakeAsync(s, key, log, s.Stop.Token);
            await TryReconnectAsync(s, log, key, s.Stop.Token);
        }
        catch (Exception e) { log?.Invoke($"dlna {key}: connect-now {e.Message}"); }
    }

    static async Task TestOrConnectAsync(Services s, string key, Action<string>? log)
    {
        try
        {
            if (IsParked(s, key)) return;
            await MaybeWakeAsync(s, key, log, s.Stop.Token);
            if (s.DlnaOut?.IsConnected(key) == true) { await s.DlnaOut.TestToneAsync(key); return; }
            if (await TryReconnectAsync(s, log, key, s.Stop.Token) && s.DlnaOut?.IsConnected(key) == true)
                await s.DlnaOut.TestToneAsync(key);
            else log?.Invoke($"dlna {key}: Test sound could not connect");
        }
        catch (Exception e) { log?.Invoke($"dlna {key}: Test sound {e.Message}"); }
    }

    static async Task WakeGroupAsync(Services s, string groupId, Action<string>? log)
    {
        foreach (var sv in Load(s))
        {
            if (IsParked(s, sv.Key)) continue;
            var z = s.Zones.Zones().FirstOrDefault(x => x.PlayerId == DlnaOutputs.PlayerId(sv.Key));
            if (z == null || !z.Enabled) continue;
            try { await MaybeWakeAsync(s, sv.Key, log, s.Stop.Token); }
            catch (Exception e) { log?.Invoke($"dlna {sv.Key}: eISCP wake {e.Message}"); }
        }
        if (s.DlnaOut is { } outs) await outs.EnsurePlayingForGroupAsync(groupId, force: true);
        foreach (var sv in Load(s))
        {
            if (IsParked(s, sv.Key) || s.DlnaOut?.IsConnected(sv.Key) == true) continue;
            var z = s.Zones.Zones().FirstOrDefault(x => x.PlayerId == DlnaOutputs.PlayerId(sv.Key));
            if (z == null || !z.Enabled) continue;
            try
            {
                if (await TryReconnectAsync(s, log, sv.Key, s.Stop.Token) && s.DlnaOut?.IsConnected(sv.Key) == true)
                    await s.DlnaOut.EnsurePlayingAsync(sv.Key, force: true);
            }
            catch (Exception e) { log?.Invoke($"dlna {sv.Key}: Play wake {e.Message}"); }
        }
    }

    static async Task ListenAlive(Services s, Action<string>? log)
    {
        var raw = (s.Cfg.BindAddress ?? "0.0.0.0").Trim('[', ']');
        var bind = System.Net.IPAddress.TryParse(raw, out var ip) ? ip : System.Net.IPAddress.Any;
        if (System.Net.IPAddress.IsLoopback(bind)) bind = System.Net.IPAddress.Loopback;
        if (bind.Equals(System.Net.IPAddress.IPv6Any)) bind = System.Net.IPAddress.Any;
        log?.Invoke("dlna: listening for SSDP NOTIFY (ssdp:alive) on UDP 1900; periodic reconnect stays as a fallback");
        await Upnp.ListenNotifyAsync(bind, (h, from) => OnNotify(s, log, h, from), s.Stop.Token, log);
    }

    /// <summary>Handle one SSDP NOTIFY. byebye updates presence to offline (no disconnect of a live stream).
    /// alive on an unassigned speaker only updates standby; on an assigned, disconnected speaker it starts a reconnect (debounced).</summary>
    public static void OnNotify(Services s, Action<string>? log, IReadOnlyDictionary<string, string> headers, System.Net.IPEndPoint? from = null)
    {
        var nts = Upnp.NotifyNts(headers);
        var saved = Load(s);
        var match = saved.FirstOrDefault(x => Upnp.NotifyMatchesSaved(headers, x.Key, x.Location));
        if (match == null) return;
        if (string.Equals(nts, "ssdp:byebye", StringComparison.OrdinalIgnoreCase))
        {
            log?.Invoke($"dlna {match.Key}: SSDP byebye");
            if (s.DlnaOut?.IsConnected(match.Key) != true) NoteReach(s, match.Key, "offline");
            return;
        }
        if (!string.Equals(nts, "ssdp:alive", StringComparison.OrdinalIgnoreCase)) return;
        if (headers.TryGetValue("LOCATION", out var loc) && loc.Length > 0 && from != null && !Upnp.LocationMatches(loc, from.Address))
        { log?.Invoke($"dlna {match.Key}: ignored SSDP LOCATION {loc} from {from.Address} (not that device)"); return; }
        bool go;
        lock (Gate) go = ShouldHandleAlive(match.Key, DateTimeOffset.UtcNow, LastAlive, AliveDebounce);
        if (!go) return;
        if (headers.TryGetValue("LOCATION", out var fresh) && fresh.Length > 0 && !string.Equals(fresh, match.Location, StringComparison.OrdinalIgnoreCase)
            && (from == null || Upnp.LocationMatches(fresh, from.Address)))
        {
            lock (Gate)
            {
                var l = Load(s).Where(x => x.Key != match.Key).ToList();
                l.Add(new Saved(match.Key, fresh, match.Name));
                Store(s, l);
            }
        }
        if (s.DlnaOut?.IsConnected(match.Key) == true) return;
        NoteReach(s, match.Key, "standby");
        if (IsParked(s, match.Key))
        { log?.Invoke($"dlna {match.Key}: SSDP alive (unassigned, presence only)"); return; }
        log?.Invoke($"dlna {match.Key}: SSDP alive, reconnecting");
        _ = TryReconnectAsync(s, log, match.Key, s.Stop.Token);
    }

    /// <summary>Delay before reconnect round (0-based). Rounds 1-39 are 30 s apart (~20 min); after that, 60 s, until the speaker is forgotten or connected.</summary>
    public static int ReconnectDelayMs(int round, int firstDelayMs = 5000) =>
        round <= 0 ? Math.Max(0, firstDelayMs) : round < 40 ? 30_000 : 60_000;

    /// <summary>One reconnect attempt: fetch the saved description, Connect, and record standby (reachable, Play/connect failed) or offline (no answer).</summary>
    public static async Task<bool> TryReconnectAsync(Services s, Action<string>? log, string key, CancellationToken ct)
    {
        var sv = Load(s).FirstOrDefault(x => x.Key == key); if (sv == null) return false;
        if (IsParked(s, key)) return false;
        if (DlnaApi.Outs(s).IsConnected(key)) return true;
        try
        {
            var d = Upnp.ParseDescription(await Upnp.FetchDescriptionAsync(DlnaApi.Http, sv.Location, ct), sv.Location) ?? throw new InvalidOperationException("not a media renderer any more");
            try
            {
                await MaybeWakeAsync(s, key, log, ct);
                var o = await DlnaApi.Outs(s).ConnectAsync(d, 0, 50, ct, subscribe: false);
                Register(s, o, sv.Location); await Push(s, o.Sink.Id);
                lock (Gate) Reachability.Remove(key);
                log?.Invoke($"dlna {key}: reconnected");
                s.Events.Publish("zones");
                return true;
            }
            catch (Exception e)
            {
                NoteReach(s, key, "standby");
                log?.Invoke($"dlna {key}: reconnect failed ({e.Message}), reachable (standby)");
                return false;
            }
        }
        catch (Exception e)
        {
            NoteReach(s, key, "offline");
            log?.Invoke($"dlna {key}: reconnect failed ({e.Message})");
            return false;
        }
    }

    /// <summary>Background reconnect (startup or after a drop): re-reads the saved description URL every 30 s for 20 min, then every 60 s, until forgotten or connected. SSDP alive can also call <see cref="TryReconnectAsync"/> immediately. Unassigned (parked) keys are skipped, not dropped, so moving them back into a zone can resume immediately.</summary>
    public static void Reconnect(Services s, Action<string>? log, List<string> keys, int firstDelayMs = 5000)
    {
        _ = Task.Run(async () =>
        {
            var left = keys.ToList();
            for (int round = 0; left.Count > 0 && !s.Stop.IsCancellationRequested; round++)
            {
                try { await Task.Delay(ReconnectDelayMs(round, firstDelayMs), s.Stop.Token); } catch { return; }
                if (round == 40) log?.Invoke("dlna: still retrying saved speakers every 60 s");
                foreach (var k in left.ToList())
                {
                    var sv = Load(s).FirstOrDefault(x => x.Key == k); if (sv == null) { left.Remove(k); continue; }
                    if (IsParked(s, k)) continue;
                    if (DlnaApi.Outs(s).IsConnected(k)) { left.Remove(k); continue; }
                    if (await TryReconnectAsync(s, log, k, s.Stop.Token)) left.Remove(k);
                    else if (round == 0 || round == 40) { /* TryReconnect already logged */ }
                }
            }
        });
    }

    static async Task ProbeUnassignedLoop(Services s, Action<string>? log)
    {
        try { await ProbeUnassignedAsync(s, log, s.Stop.Token); } catch (OperationCanceledException) { return; } catch (Exception e) { log?.Invoke("dlna: unassigned probe " + e.Message); }
        while (!s.Stop.IsCancellationRequested)
        {
            try { await Task.Delay(ProbeInterval, s.Stop.Token); } catch { return; }
            try { await ProbeUnassignedAsync(s, log, s.Stop.Token); } catch (OperationCanceledException) { return; } catch (Exception e) { log?.Invoke("dlna: unassigned probe " + e.Message); }
        }
    }

    /// <summary>Cheap presence only: GET the device description. Never Play, never eISCP, never Connect.</summary>
    public static async Task ProbeUnassignedAsync(Services s, Action<string>? log, CancellationToken ct)
    {
        foreach (var sv in Load(s))
        {
            if (!IsParked(s, sv.Key) || s.DlnaOut?.IsConnected(sv.Key) == true) continue;
            await ProbeReachAsync(s, log, sv, ct);
        }
    }

    public static async Task ProbeReachAsync(Services s, Action<string>? log, Saved sv, CancellationToken ct)
    {
        try
        {
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
            timeout.CancelAfter(TimeSpan.FromSeconds(4));
            var d = Upnp.ParseDescription(await Upnp.FetchDescriptionAsync(DlnaApi.Http, sv.Location, timeout.Token), sv.Location);
            if (d != null) { NoteReach(s, sv.Key, "standby"); log?.Invoke($"dlna {sv.Key}: unassigned, reachable (standby)"); }
            else { NoteReach(s, sv.Key, "offline"); log?.Invoke($"dlna {sv.Key}: unassigned, not a media renderer (offline)"); }
        }
        catch
        {
            NoteReach(s, sv.Key, "offline");
            log?.Invoke($"dlna {sv.Key}: unassigned, unreachable (offline)");
        }
    }

    public static bool IsFamilyFor(Services s, string key)
    {
        var sv = Load(s).FirstOrDefault(x => x.Key == key);
        var pid = DlnaOutputs.PlayerId(key);
        string? kind = null, name = sv?.Name;
        try
        {
            kind = s.Db.Scalar("SELECT app_version FROM player WHERE id=$i", ("$i", pid)) as string;
            name ??= s.Db.Scalar("SELECT name FROM player WHERE id=$i", ("$i", pid)) as string;
        }
        catch { }
        var o = s.DlnaOut?.Get(key);
        return Eiscp.IsFamily(o?.Kind, name: name ?? o?.Name, kind: kind ?? o?.Kind);
    }

    public static bool WakeEnabled(Services s, string key, bool family)
    {
        var raw = s.Db.Setting(WakePrefix + key);
        if (raw is "1" or "true") return true;
        if (raw is "0" or "false") return false;
        return family;
    }

    /// <summary>null = hide the toggle (not an Onkyo / Pioneer / Integra family renderer); otherwise the current on/off value (default on).</summary>
    public static bool? WakeDto(Services s, string key) => IsFamilyFor(s, key) ? WakeEnabled(s, key, true) : null;

    public static void SetWake(Services s, string key, bool on) => s.Db.SetSetting(WakePrefix + key, on ? "1" : "0");

    /// <summary>PWR01 then SLI2B to the renderer IP, if the speaker is assigned, the wake setting is on, and it looks like an Onkyo-family receiver. Never PWR00. Debounced; takes a per-device lock.</summary>
    public static async Task MaybeWakeAsync(Services s, string key, Action<string>? log, CancellationToken ct)
    {
        if (IsParked(s, key)) return;
        if (!IsFamilyFor(s, key) || !WakeEnabled(s, key, true)) return;
        var sv = Load(s).FirstOrDefault(x => x.Key == key);
        var host = s.DlnaOut?.Get(key)?.Address ?? Upnp.LocationHost(sv?.Location);
        if (string.IsNullOrWhiteSpace(host)) return;
        lock (Gate)
        {
            if (LastWake.TryGetValue(key, out var t) && DateTimeOffset.UtcNow - t < WakeDebounce) return;
            LastWake[key] = DateTimeOffset.UtcNow;
        }
        var gate = WakeLocks.GetOrAdd(key, _ => new SemaphoreSlim(1, 1));
        await gate.WaitAsync(ct);
        var control = s.DlnaOut?.Get(key)?.Control;
        if (control != null) await control.WaitAsync(ct);
        try
        {
            log?.Invoke($"dlna {key}: eISCP wake PWR01 + SLI2B (NET) to {host}:{Eiscp.Port}");
            await Eiscp.SendWakeAsync(host, ct, m => log?.Invoke($"dlna {key}: {m}"));
        }
        catch (Exception e) { log?.Invoke($"dlna {key}: eISCP wake failed ({e.Message})"); }
        finally
        {
            if (control != null) control.Release();
            gate.Release();
        }
    }

    public static void Register(Services s, DlnaOutputs.Out o, string location)
    {
        var pid = DlnaOutputs.PlayerId(o.Key); var now = DateTimeOffset.UtcNow.ToString("O"); var db = s.Db;
        db.Exec("INSERT INTO player(id,name,machine_name,app_version,last_seen_at,link_type) VALUES($i,$n,$m,$v,$t,'dlna') ON CONFLICT(id) DO UPDATE SET machine_name=$m,app_version=$v,last_seen_at=$t,link_type='dlna'",
            ("$i", pid), ("$n", o.Name), ("$m", "DLNA " + o.Address), ("$v", o.Kind), ("$t", now));
        bool isNew = Convert.ToInt32(db.Scalar("SELECT COUNT(*) FROM zone WHERE player_id=$p", ("$p", pid))) == 0;
        if (isNew) db.Insert("INSERT INTO zone(name,player_id,sort,volume,active_output_device_id) VALUES($n,$p,(SELECT COALESCE(MAX(sort),0)+1 FROM zone),$v,$p)", ("$n", o.Name), ("$p", pid), ("$v", (double)o.Volume));
        db.Exec("INSERT INTO output_device(id,kind,friendly_name) VALUES($d,'other',$n) ON CONFLICT(id) DO UPDATE SET friendly_name=$n", ("$d", pid), ("$n", o.Name));
        db.Exec("INSERT INTO output_endpoint(output_device_id,player_id,win_endpoint_id,last_seen_at,connected) VALUES($d,$d,'dlna',$t,1) ON CONFLICT(player_id,win_endpoint_id) DO UPDATE SET last_seen_at=$t,connected=1", ("$d", pid), ("$t", now));
        lock (Gate) { var l = Load(s).Where(x => x.Key != o.Key).ToList(); l.Add(new Saved(o.Key, location, o.Name)); Store(s, l); Reachability.Remove(o.Key); }
        s.Links?.Apply(pid);
        _ = Push(s, pid);
        s.Events.Publish("zones");
    }

    /// <summary>Card state -> sink: on/off, volume (0 when muted), delay (saved manual/ear calibration minus the zone's "vs house" offset).</summary>
    public static async Task Push(Services s, string pid)
    {
        if (KeyOf(pid) is not string k || s.DlnaOut is not { } outs || !outs.IsConnected(k)) return;
        var z = s.Zones.Zones().FirstOrDefault(x => x.PlayerId == pid); if (z == null) return;
        outs.SetEnabled(k, z.Enabled);
        await outs.SetVolumeAsync(k, z.Muted ? 0 : (int)Math.Round(z.Volume));
        var o = z.Outputs.FirstOrDefault(); if (o != null && (!o.NotCalibrated || z.HouseOffsetMs != 0) && double.IsFinite(o.LatencyMs)) outs.SetDelay(k, (int)Math.Round(o.LatencyMs - z.HouseOffsetMs));
    }
}
