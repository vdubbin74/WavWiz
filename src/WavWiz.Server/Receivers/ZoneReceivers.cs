using System.Text.Json;
using System.Security.Cryptography;
using WavWiz.Core.Discovery;
using WavWiz.Server.Api;
using WavWiz.Server.Playback;
namespace WavWiz.Server.Receivers;

/// <summary>Where one zone's receiver plays: its name, ports and the playback group it feeds RIGHT NOW (the zone's group changes when it is linked or split).</summary>
public sealed record ZoneReceiverTarget(long Id, string Key, string Name, int Port, string? HwAddr, Func<Conductor> Cond, Func<bool> Enabled);

/// <summary>
/// 0.4.0 Stage 4: ONE name per zone. A zone that has "AirPlay" and/or "Spotify Connect" switched on shows up on phones as "WavWiz – &lt;zone name&gt;" (the same
/// name for both), and what a phone sends plays in THAT zone's playback group (its linked zones too), never in another zone. Off by default per zone: an
/// idle zone with no receiver costs nothing, an enabled one costs one small child process per protocol (shairplay = AirPlay 1 / RAOP, librespot).
/// The house "WavWiz – Everywhere" receivers play in the house group and link every named zone into it for the session (ZoneLinks.EverywhereBegin).
/// 0.7.1 t2078u: they show on phones only while a speaker IN A ZONE is online (an Unassigned speaker is silent, so it does not count), and a zone
/// named "Everywhere" gets "WavWiz – Everywhere zone" for its own receiver so two names never clash (<see cref="NameOf"/>).
/// Settings: receivers.zones = { "&lt;zone id&gt;": { airplay, spotify } }, receivers.ports and receivers.hw (stable per-zone ports and AirPlay hardware addresses).
/// </summary>
public sealed class ZoneReceivers : IDisposable
{
    public const string CfgKey = "receivers.zones", PortsKey = "receivers.ports", HwKey = "receivers.hw";
    public const string Prefix = WavWiz.Core.WavWizInfo.ProductName + " – ";
    private readonly Services _s; private readonly Action<string>? _log; private readonly object _l = new();
    private readonly Dictionary<long, AirPlayReceiver> _ap = new(); private readonly Dictionary<long, SpotifyReceiver> _sp = new();
    private bool _disposed; private string? _gateSig;
    /// <summary>Zone ids (playback groups) with at least one active speaker right now; null = no gate (tests / early start).</summary>
    public Func<HashSet<long>>? ActiveZones;
    /// <summary>True when the house "Everywhere" receiver has a speaker to play to: an active speaker in a named zone (<see cref="AnyActiveSpeaker"/>).</summary>
    public Func<bool>? AnyActive;

    /// <summary>Active speaker: online like Devices (live player session, or a connected AirPlay-out sink), and its chosen output not unavailable. Muted / volume 0 still counts.</summary>
    public static bool IsActive(Zones.ZoneDto d) => d.Connected && !d.OutputUnavailable;
    /// <summary>Zone ids that have at least one active speaker as a member. Unassigned speakers belong to no zone.</summary>
    public static HashSet<long> ActiveZoneIds(IEnumerable<Zones.ZoneDto> devices) => devices.Where(IsActive).SelectMany(d => d.GroupIds ?? new()).ToHashSet();
    /// <summary>Everywhere links every named zone into the house group. Unassigned speakers are silent (0.6.8 zone fix, ZoneLinks.Apply), so only an
    /// active speaker that is IN a zone counts. 0.7.1 t2078u: was any active speaker, so "WavWiz – Everywhere" showed on phones and played nowhere when
    /// every speaker was Unassigned (no zones yet, or the "Everywhere" zone deleted).</summary>
    public static bool AnyActiveSpeaker(IEnumerable<Zones.ZoneDto> devices) => devices.Any(d => IsActive(d) && d.GroupIds is { Count: > 0 });
    /// <summary>Queue-first: the house "WavWiz – Everywhere" receiver plays the speakers checked onto a queue (QueueService.SpeakersOnQueues),
    /// not the speakers of an old saved zone. A connected speaker that is on a queue counts, even when it is in no old zone. A speaker that is
    /// only in an old zone, or on no queue, is silent, so it does not count. Offline speakers and a chosen output that is unavailable do not count.</summary>
    public static bool AnyActiveSpeakerOnQueue(IEnumerable<Zones.ZoneDto> devices, IReadOnlySet<long> onQueue)
        => devices.Any(d => IsActive(d) && onQueue.Contains(d.Id));
    /// <summary>Should a zone's receiver run: toggle on AND (no gate wired, or the zone has an active speaker).</summary>
    public static bool ZoneGate(bool toggle, long zoneId, HashSet<long>? active) => toggle && (active == null || active.Contains(zoneId));
    public ZoneReceivers(Services s, Action<string>? log) { _s = s; _log = log; }

    public sealed record ZoneCfg(bool AirPlay, bool Spotify);
    /// <summary>A zone's own AirPlay / Spotify name. 0.7.1 t2078u: a zone called "Everywhere" (0.6.8-0.7.0 made one on a fresh setup) would show the same
    /// "WavWiz – Everywhere" as the house receiver - two identical names on the phone, one playing everywhere, one in that zone. That zone's own name
    /// gets " zone" instead: the house name that phones and the Spotify app already know stays as it is, and no zone name is refused.</summary>
    public static string NameOf(string zoneName)
    {
        var n = Prefix + zoneName.Trim();
        return string.Equals(n, AirPlayReceiver.Name, StringComparison.OrdinalIgnoreCase) || string.Equals(n, SpotifyReceiver.Name, StringComparison.OrdinalIgnoreCase) ? n + " zone" : n;
    }
    /// <summary>0.7.1 t2078u: the house receivers' gate right now (Settings / Diagnostics say why "WavWiz – Everywhere" is hidden).</summary>
    public bool HouseAllowed { get { try { return AnyActive?.Invoke() ?? true; } catch { return true; } } }

    public Dictionary<long, ZoneCfg> Config()
    {
        try
        {
            var raw = _s.Db.Setting(CfgKey); if (string.IsNullOrWhiteSpace(raw)) return new();
            var d = JsonSerializer.Deserialize<Dictionary<string, JsonElement>>(raw) ?? new(); var r = new Dictionary<long, ZoneCfg>();
            foreach (var (k, v) in d) if (long.TryParse(k, out var id))
                r[id] = new ZoneCfg(v.TryGetProperty("airplay", out var a) && a.ValueKind == JsonValueKind.True, v.TryGetProperty("spotify", out var sp) && sp.ValueKind == JsonValueKind.True);
            return r;
        }
        catch { return new(); }
    }
    private void SaveConfig(Dictionary<long, ZoneCfg> c) => _s.Db.SetSetting(CfgKey, JsonSerializer.Serialize(c.Where(kv => kv.Value.AirPlay || kv.Value.Spotify).ToDictionary(kv => kv.Key.ToString(), kv => new { airplay = kv.Value.AirPlay, spotify = kv.Value.Spotify })));

    private Dictionary<string, int> Ports() { try { var raw = _s.Db.Setting(PortsKey); return string.IsNullOrWhiteSpace(raw) ? new() : JsonSerializer.Deserialize<Dictionary<string, int>>(raw) ?? new(); } catch { return new(); } }
    /// <summary>A port per (protocol, zone), kept for good so phones that remember the speaker still find it. Starts above the house receivers' ports.</summary>
    public int PortFor(string kind, long zoneId)
    {
        lock (_l)
        {
            var m = Ports(); var key = kind + ":" + zoneId; if (m.TryGetValue(key, out var p)) return p;
            int next = Math.Max(Math.Max(_s.Cfg.AirPlayPort, _s.Cfg.SpotifyPort), m.Values.DefaultIfEmpty(0).Max()) + 1; if (next < _s.Cfg.AirPlayPort + 6) next = _s.Cfg.AirPlayPort + 6;
            m[key] = next; _s.Db.SetSetting(PortsKey, JsonSerializer.Serialize(m)); return next;
        }
    }
    private string HwFor(long zoneId)
    {
        lock (_l)
        {
            Dictionary<string, string> m; try { var raw = _s.Db.Setting(HwKey); m = string.IsNullOrWhiteSpace(raw) ? new() : JsonSerializer.Deserialize<Dictionary<string, string>>(raw) ?? new(); } catch { m = new(); }
            if (m.TryGetValue(zoneId.ToString(), out var h)) return h;
            var b = RandomNumberGenerator.GetBytes(6); b[0] = (byte)((b[0] & 0xFC) | 0x02);
            h = string.Join(":", b.Select(x => x.ToString("X2"))); m[zoneId.ToString()] = h; _s.Db.SetSetting(HwKey, JsonSerializer.Serialize(m)); return h;
        }
    }

    /// <summary>Switch a zone's AirPlay and/or Spotify Connect name on or off. Null = leave as is. Error text or null.</summary>
    public string? Set(long zoneId, bool? airplay, bool? spotify)
    {
        var zone = _s.Links.ZoneList().FirstOrDefault(z => z.Id == zoneId); if (zone.Id == 0) return "zone not found";
        lock (_l)
        {
            var c = Config(); c.TryGetValue(zoneId, out var cur); cur ??= new ZoneCfg(false, false);
            c[zoneId] = new ZoneCfg(airplay ?? cur.AirPlay, spotify ?? cur.Spotify); SaveConfig(c);
        }
        Sync(); _s.Events.Publish("receivers"); return null;
    }

    /// <summary>0.7.1 t2075: Settings > Network "AirPlay boost" / "Spotify Connect boost" changed - every zone's own receiver applies it at once
    /// (was: only "WavWiz – Everywhere"; a zone's own name kept the old level until the phone volume changed or the next session).</summary>
    public void ApplyLevels()
    {
        List<AirPlayReceiver> ap; List<SpotifyReceiver> sp;
        lock (_l) { ap = _ap.Values.ToList(); sp = _sp.Values.ToList(); }
        foreach (var r in ap) try { r.ApplyLevelGain(); } catch { }
        foreach (var r in sp) try { r.ApplyLevelGain(); } catch { }
    }

    /// <summary>Make the running receivers match the settings and the current zones: start, stop, rename, and move each one to its zone's CURRENT playback group.</summary>
    public void Sync()
    {
        if (_disposed) return;
        lock (_l)
        {
            var cfg = Config(); var zones = _s.Links.ZoneList().ToDictionary(z => z.Id, z => z.Name); bool announce = false;
            HashSet<long>? active = null; try { active = ActiveZones?.Invoke(); } catch { }
            // only while Phone casting is on AND the zone has a live speaker: no speaker -> the name leaves phones (a cast in progress ends cleanly)
            cfg = cfg.ToDictionary(kv => kv.Key, kv => new ZoneCfg(ZoneGate(kv.Value.AirPlay, kv.Key, active), ZoneGate(kv.Value.Spotify, kv.Key, active)));
            foreach (var id in _ap.Keys.Where(k => !zones.ContainsKey(k) || !cfg.TryGetValue(k, out var c) || !c.AirPlay).ToList()) { _ap[id].Stop(); _ap[id].Dispose(); _ap.Remove(id); announce = true; }
            foreach (var id in _sp.Keys.Where(k => !zones.ContainsKey(k) || !cfg.TryGetValue(k, out var c) || !c.Spotify).ToList()) { _sp[id].Apply(); _sp[id].Dispose(); _sp.Remove(id); announce = true; }
            foreach (var (id, c) in cfg)
            {
                if (!zones.TryGetValue(id, out var zn)) continue; var name = NameOf(zn);
                Func<Conductor> cond = () => _s.Links.CondFor("g:" + id);
                if (c.AirPlay)
                {
                    if (!_ap.TryGetValue(id, out var ap))
                    {
                        ap = new AirPlayReceiver(_s, _log, new ZoneReceiverTarget(id, "airplay:" + id, name, PortFor("airplay", id), HwFor(id), cond, () => true)); _ap[id] = ap;
                        if (!IsLoopbackOnly()) ap.Start(); announce = true;
                    }
                    else { if (ap.DisplayName != name) { ap.DisplayName = name; announce = true; } ap.Bind(); }
                }
                if (c.Spotify)
                {
                    if (!_sp.TryGetValue(id, out var sp))
                    {
                        sp = new SpotifyReceiver(_s, _log, new ZoneReceiverTarget(id, "spotify:" + id, name, PortFor("spotify", id), null, cond, () => Config().TryGetValue(id, out var cc) && cc.Spotify)); _sp[id] = sp;
                        if (!IsLoopbackOnly()) sp.Apply(); announce = true;
                    }
                    else { sp.Rename(name); sp.Bind(); }
                }
            }
            if (HouseGate()) announce = true;
            _gateSig = Sig(active);
            if (announce) _s.Discovery?.AnnounceSoon();
        }
    }
    private string Sig(HashSet<long>? active) { bool any; try { any = AnyActive?.Invoke() ?? true; } catch { any = true; } return (any ? "1" : "0") + ":" + (active == null ? "*" : string.Join(",", active.OrderBy(x => x))); }
    /// <summary>House "WavWiz – Everywhere": AirPlay runs only while AirPlay is on in server settings AND a speaker in a zone is active; 0.7.1 t2078u:
    /// Spotify Connect (when switched on) follows the same gate. True when one started/stopped.</summary>
    private bool HouseGate()
    {
        if (IsLoopbackOnly()) return false;
        bool any = HouseAllowed, changed = false;
        var h = _s.AirPlay;
        if (h != null && _s.Cfg.AirPlay)
        {
            if (!h.HouseEnabled) { if (h.Running) { h.Stop(); _log?.Invoke("airplay: switched off in Settings - \"" + AirPlayReceiver.Name + "\" stopped"); changed = true; } }   // HWMP-156
            else if (any && !h.Running) { h.Start(); _ = Task.Run(async () => { for (int i = 0; i < 20 && !h.Ready; i++) await Task.Delay(500); if (h.Ready) _s.Discovery?.AnnounceSoon(); }); changed = true; }
            else if (!any && h.Running) { h.Stop(); _log?.Invoke("airplay: no connected speaker on a queue - \"" + AirPlayReceiver.Name + "\" hidden until one is online"); changed = true; }
        }
        var sp = _s.Spotify;
        if (sp != null && sp.Enabled && sp.Installed && sp.Running != any) { sp.Apply(); changed = true; if (!any) _log?.Invoke("spotify: no connected speaker on a queue - \"" + SpotifyReceiver.Name + "\" hidden until one is online"); }
        return changed;
    }
    /// <summary>Called every couple of seconds: re-Sync only when the set of zones with a live speaker (or "any speaker") changed.</summary>
    public void Tick()
    {
        if (_disposed || ActiveZones == null) return;
        HashSet<long>? a; try { a = ActiveZones(); } catch { return; }
        if (Sig(a) != _gateSig) Sync();
    }
    private bool IsLoopbackOnly() => System.Net.IPAddress.TryParse(_s.Cfg.BindAddress.Trim('[', ']'), out var ip) && System.Net.IPAddress.IsLoopback(ip) && !_s.Cfg.TestTreatAllClientsAsRemote;

    public IEnumerable<IEnumerable<DnsWire.Record>> MdnsGroups(string host, System.Net.IPAddress ip)
    {
        List<AirPlayReceiver> aps; List<SpotifyReceiver> sps; lock (_l) { aps = _ap.Values.ToList(); sps = _sp.Values.ToList(); }
        foreach (var a in aps) if (a.Running) yield return a.MdnsRecords(host, ip);
        foreach (var p in sps) if (p.MdnsRecords(host, ip) is { } g) yield return g;
    }

    /// <summary>RAOP ports this server is advertising (house + per-zone), for recognising our own receivers.</summary>
    public IReadOnlyCollection<int> AirPlayPorts()
    {
        var p = new HashSet<int>();
        if (_s.AirPlay is { Port: > 0 } h) p.Add(h.Port);
        lock (_l) foreach (var a in _ap.Values) if (a.Port > 0) p.Add(a.Port);
        return p;
    }
    public AirPlayReceiver? AirPlayOf(long zoneId) { lock (_l) return _ap.GetValueOrDefault(zoneId); }
    public SpotifyReceiver? SpotifyOf(long zoneId) { lock (_l) return _sp.GetValueOrDefault(zoneId); }
    /// <summary>Artwork of a zone receiver ("airplay:3" / "spotify:3").</summary>
    public (byte[] Bytes, string Type)? ArtOf(string key)
    {
        var p = key.Split(':'); if (p.Length != 2 || !long.TryParse(p[1], out var id)) return null;
        return p[0] == "airplay" ? AirPlayOf(id)?.Art : p[0] == "spotify" ? SpotifyOf(id)?.Art : null;
    }

    /// <summary>One row per zone for the UI.</summary>
    public object View()
    {
        var cfg = Config();
        return _s.Links.ZoneList().Select(z =>
        {
            cfg.TryGetValue(z.Id, out var c); var ap = AirPlayOf(z.Id); var sp = SpotifyOf(z.Id);
            var win = OperatingSystem.IsWindows();
            var apPath = ap?.ExePath ?? _s.AirPlay?.ExePath ?? HelperHints.ReceiverPath(AppContext.BaseDirectory, "wavwiz-airplay", win);
            var spPath = sp?.ExePath ?? _s.Spotify?.ExePath ?? HelperHints.ReceiverPath(AppContext.BaseDirectory, "librespot", win);
            var apInst = ap?.Installed ?? _s.AirPlay?.Installed ?? false;
            var spInst = sp?.Installed ?? _s.Spotify?.Installed ?? false;
            var apSt = HelperHints.Status(apInst, apPath, ap?.LastError, win);
            var spSt = HelperHints.Status(spInst, spPath, sp?.LastError, win);
            return new
            {
                zoneId = z.Id, key = "g:" + z.Id, zone = z.Name, name = NameOf(z.Name),
                airplay = new { enabled = c?.AirPlay ?? false, running = ap?.Running ?? false, ready = ap?.Ready ?? false, inSession = ap?.InSession ?? false, port = ap?.Port, installed = apInst, error = ap?.LastError, path = apPath, hint = apSt.Hint, shortHint = apSt.ShortHint },
                spotify = new { enabled = c?.Spotify ?? false, running = sp?.Running ?? false, inSession = sp?.SessionActive ?? false, port = sp?.Port, installed = spInst, error = sp?.LastError, path = spPath, hint = spSt.Hint, shortHint = spSt.ShortHint },
            };
        }).ToList();
    }

    public void Dispose()
    {
        _disposed = true;
        lock (_l) { foreach (var a in _ap.Values) a.Dispose(); foreach (var p in _sp.Values) p.Dispose(); _ap.Clear(); _sp.Clear(); }
    }
}
