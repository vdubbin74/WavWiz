using System.Collections.Concurrent;
using System.Net;
using System.Text.Json;
using WavWiz.Core.Dlna;
using WavWiz.Server.Api;
namespace WavWiz.Server.Dlna;

/// <summary>
/// 0.8.0: DLNA renderers as regular Speakers (player "dlna:&lt;udn&gt;", link_type 'dlna'), the same model as CastSpeakers: a successful add writes
/// the player / zone / output rows, the speaker card's volume, mute, on/off and delay reach the sink, Forget disconnects, and added renderers are
/// remembered in setting "dlna.speakers" (with their description URL) and reconnected after a restart or a drop. ZoneManager's External* hooks are chained.
/// A saved speaker that answers HTTP (even a DIAL / non-renderer description, as LG webOS does after Stop) is "standby".
/// SSDP ssdp:alive on a saved, assigned, disconnected renderer triggers an immediate reconnect; the 30 s / 60 s retry stays as a fallback.
/// Unassigned speakers are parked: no 60 s reconnect, no ssdp:alive reconnect, no wake, and the live stream is dropped without sending Stop
/// (Stop makes some TVs, notably LG webOS, leave the MediaRenderer so a later Play cannot find it).
/// Moving a parked speaker into a zone (or turning that zone on) runs the same Connect path as Add (fresh SetAVTransportURI + Play),
/// using the saved AVTransport URL when the description is no longer a MediaRenderer. eISCP wakes Onkyo-family receivers; other
/// renderers can be woken with a Wake-on-LAN magic packet (default on for LG / Samsung / Sony TVs).
/// </summary>
public static class DlnaSpeakers
{
    public const string Key = "dlna.speakers", WakePrefix = "dlna.wake.";
    public sealed record Saved(string Key, string Location, string Name, string? AvTransportUrl = null, string? RenderingControlUrl = null, string? Mac = null, string? Manufacturer = null, string? Model = null);
    /// <summary>Ignore repeated ssdp:alive bursts from the same renderer for this long.</summary>
    public static TimeSpan AliveDebounce { get; set; } = TimeSpan.FromSeconds(3);
    /// <summary>Cheap presence probe (description GET only) for unassigned saved speakers.</summary>
    public static TimeSpan ProbeInterval { get; set; } = TimeSpan.FromSeconds(60);
    /// <summary>Minimum gap between eISCP / Wake-on-LAN bursts for one renderer.</summary>
    public static TimeSpan WakeDebounce { get; set; } = TimeSpan.FromSeconds(15);
    /// <summary>After a wake of an offline speaker, wait this long for a description or SSDP before Play. Zero in tests.</summary>
    public static TimeSpan WakeWait { get; set; } = TimeSpan.FromSeconds(20);
    /// <summary>When the saved description is not a MediaRenderer and no AVTransport URL is stored, M-SEARCH for the UDN. Tests may disable this.</summary>
    public static bool AutoRediscover { get; set; } = true;
    /// <summary>Tests inject a UDN search. Production uses <see cref="Upnp.SearchAsync"/>.</summary>
    public static Func<Services, string, CancellationToken, Task<DlnaDevice?>>? SearchForKey { get; set; }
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
        var online = z.ExternalOnline; var patched = z.ExternalPatched; var removed = z.ExternalRemoved; var test = z.ExternalTestSound; var dsp = z.ExternalDsp;
        var state = z.ExternalState; var wake = z.ExternalWake; var wakeKind = z.ExternalWakeKind; var layout = z.ExternalLayoutChanged;
        z.ExternalOnline = pid => KeyOf(pid) is string k ? s.DlnaOut?.IsConnected(k) == true : online?.Invoke(pid) == true;
        z.ExternalState = pid => KeyOf(pid) is string k ? StateOf(s, k) : state?.Invoke(pid);
        z.ExternalWake = pid => KeyOf(pid) is string k ? WakeDto(s, k) : wake?.Invoke(pid);
        z.ExternalWakeKind = pid => KeyOf(pid) is string k ? WakeKindOf(s, k) : wakeKind?.Invoke(pid);
        z.ExternalLayoutChanged = () => { layout?.Invoke(); SyncAssignment(s, log); };
        z.ExternalPatched = pid =>
        {
            if (KeyOf(pid) is not string k) { patched?.Invoke(pid); return; }
            // HWMP-31: the volume PATCH answers first. The push to the renderer (4 s SetVolume limit) and the reconnect attempt run per speaker,
            // latest wins: a dead Onkyo / TV holds only its own slot, and a slider drag cannot start a reconnect per tick.
            LatestWins.Shared.Run("dlna-push:" + pid, () => Push(s, pid), e => log?.Invoke($"dlna {k}: push {e.Message}"));
            LatestWins.Shared.Run("dlna-conn:" + k, async () =>
            {
                var row = s.Zones.Zones().FirstOrDefault(x => x.PlayerId == pid);
                if (row == null || !row.Enabled || IsParked(s, k) || s.DlnaOut?.IsConnected(k) == true) return;
                if (LatestWins.Shared.TooSoon("dlna-conn-try:" + k, TimeSpan.FromSeconds(10))) return;
                await ConnectNowAsync(s, log, k);
            }, e => log?.Invoke($"dlna {k}: connect-now {e.Message}"));
        };
        z.ExternalDsp = (devKey, preview, bypass) => { if (KeyOf(devKey) != null) PushDsp(s, devKey, preview, bypass); else dsp?.Invoke(devKey, preview, bypass); };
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
                    log?.Invoke($"dlna {sv.Key}: unassigned, disconnecting (no retry, no wake, no Stop)");
                    // Do not send Stop: LG webOS TVs drop the MediaRenderer (the add URL starts answering DIAL) and later Play cannot find it.
                    _ = s.DlnaOut.DisconnectAsync(sv.Key, stop: false);
                }
            }
            else
            {
                var z = s.Zones.Zones().FirstOrDefault(x => x.PlayerId == DlnaOutputs.PlayerId(sv.Key));
                if (z != null && z.Enabled && s.DlnaOut?.IsConnected(sv.Key) != true)
                {
                    log?.Invoke($"dlna {sv.Key}: assigned to a zone, connecting");
                    _ = ConnectNowAsync(s, log, sv.Key);
                    Reconnect(s, log, new() { sv.Key }, firstDelayMs: 5000);
                }
            }
        }
    }

    static async Task ConnectNowAsync(Services s, Action<string>? log, string key)
    {
        try
        {
            var was = StateOf(s, key);
            bool woke = await MaybeWakeAsync(s, key, log, s.Stop.Token);
            if (woke && was == "offline" && WakeWait > TimeSpan.Zero)
                await WaitForRendererAsync(s, log, key, s.Stop.Token);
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
        var d = await ResolveDeviceAsync(s, sv, log, ct);
        if (d == null)
        {
            log?.Invoke($"dlna {key}: reconnect failed (not a media renderer any more)");
            return false;
        }
        try
        {
            await MaybeWakeAsync(s, key, log, ct);
            // Same path as Add: a fresh ConnectAsync does SetAVTransportURI + Play on a new stream session.
            var o = await DlnaApi.Outs(s).ConnectAsync(d, 0, 50, ct, subscribe: false);
            Register(s, o, d.Location); await Push(s, o.Sink.Id);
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
            var xml = await Upnp.FetchDescriptionAsync(DlnaApi.Http, sv.Location, timeout.Token);
            DlnaDevice? d = null;
            try { d = Upnp.ParseDescription(xml, sv.Location); } catch { }
            // HTTP succeeded: the device is on the network (LG webOS often answers DIAL here after leaving the renderer).
            NoteReach(s, sv.Key, "standby");
            RememberMac(s, sv.Key, Upnp.LocationHost(sv.Location));
            if (d != null) RememberDevice(s, d, sv);
            log?.Invoke(d != null
                ? $"dlna {sv.Key}: unassigned, reachable (standby)"
                : $"dlna {sv.Key}: unassigned, reachable (standby, not a media renderer right now)");
        }
        catch
        {
            NoteReach(s, sv.Key, "offline");
            log?.Invoke($"dlna {sv.Key}: unassigned, unreachable (offline)");
        }
    }


    /// <summary>Build the device Add used: prefer a live MediaRenderer description, else the saved AVTransport URL (LG often leaves DIAL at the description URL after Stop; SetAVTransportURI + Play still switches the TV into DLNA).</summary>
    public static async Task<DlnaDevice?> ResolveDeviceAsync(Services s, Saved sv, Action<string>? log, CancellationToken ct)
    {
        try
        {
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
            timeout.CancelAfter(TimeSpan.FromSeconds(4));
            var xml = await Upnp.FetchDescriptionAsync(DlnaApi.Http, sv.Location, timeout.Token);
            NoteReach(s, sv.Key, "standby");
            RememberMac(s, sv.Key, Upnp.LocationHost(sv.Location));
            DlnaDevice? live = null;
            try { live = Upnp.ParseDescription(xml, sv.Location); } catch { }
            if (live != null)
            {
                RememberDevice(s, live, sv);
                if (string.Equals(live.Key, sv.Key, StringComparison.OrdinalIgnoreCase)) return live;
            }
        }
        catch { /* description unreachable; fall through to saved AVTransport or a search */ }

        var saved = DeviceFromSaved(Load(s).FirstOrDefault(x => x.Key == sv.Key) ?? sv);
        if (saved != null) return saved;

        if (AutoRediscover)
        {
            log?.Invoke($"dlna {sv.Key}: searching for the renderer again");
            var found = SearchForKey != null ? await SearchForKey(s, sv.Key, ct) : await SearchForKeyCore(s, sv.Key, ct);
            if (found != null) { RememberDevice(s, found, Load(s).FirstOrDefault(x => x.Key == sv.Key) ?? sv); return found; }
        }
        return null;
    }

    public static DlnaDevice? DeviceFromSaved(Saved sv)
    {
        if (string.IsNullOrWhiteSpace(sv.AvTransportUrl)) return null;
        var host = Upnp.LocationHost(sv.AvTransportUrl) ?? Upnp.LocationHost(sv.Location);
        if (string.IsNullOrWhiteSpace(host)) return null;
        var udn = sv.Key.StartsWith("uuid:", StringComparison.OrdinalIgnoreCase) ? sv.Key : "uuid:" + sv.Key;
        return new DlnaDevice(udn, sv.Name, sv.Manufacturer ?? "", sv.Model ?? "", sv.Location, host, sv.AvTransportUrl, sv.RenderingControlUrl);
    }

    static async Task<DlnaDevice?> SearchForKeyCore(Services s, string key, CancellationToken ct)
    {
        try
        {
            var bind = s.Cfg != null && IPAddress.TryParse((s.Cfg.BindAddress ?? "").Trim('[', ']'), out var ip) ? ip : IPAddress.Any;
            if (IPAddress.IsLoopback(bind)) bind = IPAddress.Loopback;
            var wait = TimeSpan.FromSeconds(Math.Clamp(DlnaApi.SearchSeconds, 0.2, 5));
            var found = await Upnp.SearchAsync(bind.Equals(IPAddress.IPv6Any) ? IPAddress.Any : bind, wait, DlnaApi.Http, s.Log, ct);
            return found.FirstOrDefault(d => string.Equals(d.Key, key, StringComparison.OrdinalIgnoreCase));
        }
        catch (Exception e) { s.Log?.Invoke($"dlna {key}: rediscover {e.Message}"); return null; }
    }

    static async Task WaitForRendererAsync(Services s, Action<string>? log, string key, CancellationToken ct)
    {
        var until = DateTimeOffset.UtcNow + WakeWait;
        while (DateTimeOffset.UtcNow < until && !ct.IsCancellationRequested)
        {
            var sv = Load(s).FirstOrDefault(x => x.Key == key);
            if (sv != null && await ResolveDeviceAsync(s, sv, log, ct) != null) return;
            try { await Task.Delay(1000, ct); } catch { return; }
        }
    }

    static void RememberDevice(Services s, DlnaDevice d, Saved prev)
    {
        lock (Gate)
        {
            var cur = Load(s).FirstOrDefault(x => x.Key == prev.Key) ?? prev;
            var l = Load(s).Where(x => x.Key != prev.Key).ToList();
            l.Add(cur with
            {
                Location = d.Location,
                AvTransportUrl = d.AvTransportUrl,
                RenderingControlUrl = d.RenderingControlUrl ?? cur.RenderingControlUrl,
                Manufacturer = string.IsNullOrWhiteSpace(d.Manufacturer) ? cur.Manufacturer : d.Manufacturer,
                Model = string.IsNullOrWhiteSpace(d.Model) ? cur.Model : d.Model
            });
            Store(s, l);
        }
    }

    static void RememberMac(Services s, string key, string? host)
    {
        if (string.IsNullOrWhiteSpace(host)) return;
        var mac = Wol.LookupMac(host);
        if (mac == null) return;
        lock (Gate)
        {
            var cur = Load(s).FirstOrDefault(x => x.Key == key);
            if (cur == null || string.Equals(cur.Mac, mac, StringComparison.OrdinalIgnoreCase)) return;
            var l = Load(s).Where(x => x.Key != key).ToList();
            l.Add(cur with { Mac = mac });
            Store(s, l);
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

    public static bool IsTvFor(Services s, string key)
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
        return Wol.IsTvBrand(sv?.Manufacturer ?? o?.Kind, model: sv?.Model, name: name ?? o?.Name, kind: kind ?? o?.Kind);
    }

    /// <summary>Default for the wake toggle: on for Onkyo-family eISCP and for LG / Samsung / Sony TVs; off for other DLNA speakers.</summary>
    public static bool WakeDefault(Services s, string key) => IsFamilyFor(s, key) || IsTvFor(s, key);

    /// <summary>"receiver" (eISCP), "tv" or "speaker" — the Speaker Settings toggle label.</summary>
    public static string WakeKindOf(Services s, string key) => IsFamilyFor(s, key) ? "receiver" : IsTvFor(s, key) ? "tv" : "speaker";

    public static bool WakeEnabled(Services s, string key, bool @default)
    {
        var raw = s.Db.Setting(WakePrefix + key);
        if (raw is "1" or "true") return true;
        if (raw is "0" or "false") return false;
        return @default;
    }

    /// <summary>On/off for every saved DLNA speaker (the toggle is always shown). Default on for Onkyo-family and LG / Samsung / Sony TVs.</summary>
    public static bool? WakeDto(Services s, string key) => WakeEnabled(s, key, WakeDefault(s, key));

    public static void SetWake(Services s, string key, bool on) => s.Db.SetSetting(WakePrefix + key, on ? "1" : "0");

    /// <summary>eISCP (Onkyo-family) or a Wake-on-LAN magic packet, if the speaker is assigned and the wake setting is on. Never PWR00. Debounced. Returns whether a wake was sent.</summary>
    public static async Task<bool> MaybeWakeAsync(Services s, string key, Action<string>? log, CancellationToken ct)
    {
        if (IsParked(s, key)) return false;
        if (!WakeEnabled(s, key, WakeDefault(s, key))) return false;
        var sv = Load(s).FirstOrDefault(x => x.Key == key);
        var host = s.DlnaOut?.Get(key)?.Address ?? Upnp.LocationHost(sv?.Location);
        if (string.IsNullOrWhiteSpace(host)) return false;
        bool family = IsFamilyFor(s, key);
        var mac = sv?.Mac;
        if (!family && string.IsNullOrWhiteSpace(mac))
        {
            RememberMac(s, key, host);
            mac = Load(s).FirstOrDefault(x => x.Key == key)?.Mac;
            if (string.IsNullOrWhiteSpace(mac)) return false;
        }
        lock (Gate)
        {
            if (LastWake.TryGetValue(key, out var t) && DateTimeOffset.UtcNow - t < WakeDebounce) return false;
            LastWake[key] = DateTimeOffset.UtcNow;
        }
        var gate = WakeLocks.GetOrAdd(key, _ => new SemaphoreSlim(1, 1));
        await gate.WaitAsync(ct);
        var control = s.DlnaOut?.Get(key)?.Control;
        if (control != null) await control.WaitAsync(ct);
        try
        {
            if (family)
            {
                log?.Invoke($"dlna {key}: eISCP wake PWR01 + SLI2B (NET) to {host}:{Eiscp.Port}");
                await Eiscp.SendWakeAsync(host, ct, m => log?.Invoke($"dlna {key}: {m}"));
            }
            else
            {
                log?.Invoke($"dlna {key}: Wake-on-LAN to {mac} ({host})");
                await Wol.SendAsync(mac!, host, ct, m => log?.Invoke($"dlna {key}: {m}"));
            }
            return true;
        }
        catch (Exception e) { log?.Invoke($"dlna {key}: {(family ? "eISCP" : "Wake-on-LAN")} wake failed ({e.Message})"); return false; }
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
        var mac = Wol.LookupMac(o.Address);
        lock (Gate)
        {
            var prev = Load(s).FirstOrDefault(x => x.Key == o.Key);
            var l = Load(s).Where(x => x.Key != o.Key).ToList();
            var dev = o.Renderer.Device;
            l.Add(new Saved(o.Key, string.IsNullOrWhiteSpace(dev.Location) ? location : dev.Location, o.Name,
                dev.AvTransportUrl, dev.RenderingControlUrl, mac ?? prev?.Mac, dev.Manufacturer, dev.Model));
            Store(s, l); Reachability.Remove(o.Key);
        }
        s.Links?.Apply(pid);
        _ = Push(s, pid);
        s.Events.Publish("zones");
    }

    /// <summary>Card state -> sink: on/off, volume (0 when muted), delay (saved manual/ear calibration minus the zone's "vs house" offset).</summary>
    public static async Task Push(Services s, string pid)
    {
        if (KeyOf(pid) is not string k || s.DlnaOut is not { } outs || !outs.IsConnected(k) || s.Zones is not { } zones) return;
        var z = zones.Zones().FirstOrDefault(x => x.PlayerId == pid); if (z == null) return;
        outs.SetEnabled(k, z.Enabled);
        await outs.SetVolumeAsync(k, z.Muted ? 0 : (int)Math.Round(z.Volume));
        var o = z.Outputs.FirstOrDefault(); if (o != null && (!o.NotCalibrated || z.HouseOffsetMs != 0 || o.LatencyMs != 0) && double.IsFinite(o.LatencyMs))
        // HWMP-108: an uncalibrated speaker also gets its default delay (AirPlay / DLNA default, 0 = as before)
        outs.SetDelay(k, (int)Math.Round(o.LatencyMs - z.HouseOffsetMs));
        PushDsp(s, pid);
    }

    /// <summary>Pushes the speaker's assigned (or preview) DspPreset + Loudness reference volume into its in-process DLNA DspChain.</summary>
    public static void PushDsp(Services s, string pid, JsonElement? preview = null, bool? previewBypass = null)
    {
        if (KeyOf(pid) is not string k || s.DlnaOut is not { } outs || !outs.IsConnected(k) || s.Zones is not { } zones) return;
        var z = zones.Zones().FirstOrDefault(x => x.PlayerId == pid);
        double vol = z == null ? 100 : (z.Muted ? 0 : Math.Min(z.Volume, zones.EffectiveCap(z.Id)));
        JsonElement? raw; bool bypass;
        if (preview != null) { raw = preview; bypass = previewBypass ?? false; }
        else { var (_, bp, p) = s.Dsp.Effective(pid); raw = s.Dsp.ForPlayer(p); bypass = bp; }
        if (z != null) raw = Zones.ZoneManager.WithChannel(raw, zones.ChannelOf(z.Id));
        var parsed = raw is { ValueKind: JsonValueKind.Object } je ? Dsp.DspService.Parse(je).Preset : null;
        var preset = (parsed ?? WavWiz.Dsp.DspPreset.Flat) with { Bypass = bypass };
        outs.SetDsp(k, preset, vol);
    }
}
