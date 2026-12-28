using System.Text.Json;
using WavWiz.Core.Calibration;
using WavWiz.Core.Protocol;
using WavWiz.Server.Dsp;
using WavWiz.Server.Net;
using WavWiz.Server.Playback;
namespace WavWiz.Server.Zones;

public sealed record OutputDto(long EndpointDbId, string DeviceId, string EndpointId, string Name, string Kind, string? BtAddress, bool Connected, bool Active,
    double LatencyMs, string LatencySource, string Label, bool NotCalibrated, bool RecheckDue, string? Reason, double? WinLatencyMs, string? Codec, int? DspPresetId, bool DspBypass,
    string? MeasuredWith = null, string? MeasuredAt = null,
    bool BitPerfect = false, string BitPerfectVolume = "dac", string? BitPerfectCannot = null, string? BitPerfectState = null,   // 0.8.0 per-output bit-perfect
    bool Direct = false);   // HWMP-134: this output's assigned sound preset has "Direct (no processing)" on (Speaker card tag)     // 0.2.5: how and when the current delay was set (card note "Measured with … · date")
public sealed record ZoneDto(long Id, string Name, string PlayerId, bool Connected, bool Enabled, double Volume, bool Muted, string? ActiveDeviceId, string? ActiveEndpointId,
    string Badge, string BadgeText, double? SyncErrorMs, double? BufferMs, int? Underruns, int? HardResyncs, double? RatioPpm, string? Link, string? RemoteIp, string? Health, List<OutputDto> Outputs, RoomState? Room = null, bool IsWeb = false, List<long>? GroupIds = null,
    bool Mine = false, bool Reference = false, bool OutputUnavailable = false, string? ChosenDeviceId = null, long? OwnerTokenId = null, string? LastSeen = null, double? VolCap = null, bool VolLocked = false,
    long? TimedBy = null,   // 0.7.1: the speaker this one is calibrated against (its zone's reference, else the internal house reference; null = none)
    double HouseOffsetMs = 0,   // 0.7.1: its zone's "vs house" offset, added at playback (the Outputs' LatencyMs stay the saved delays)
    string? ExternalState = null,   // 0.8.0: DLNA connected | standby | offline (null for a regular player)
    bool? EiscpWake = null,   // 0.8.0: wake toggle on/off (shown for every DLNA speaker; null = hidden)
    string? WakeKind = null,   // 0.8.0: "receiver" | "tv" | "speaker" — Speaker Settings label
    string Channel = "both");  // 0.8.1 item 12 Stereo pair: "both" | "left" | "right" (Speaker Settings > Channel)
/// <summary>HWMP-107: a speaker's /zones row plus PlayerKind = player.app_version. For AirPlay speakers that is the session kind saved when it
/// connected ("AirPlay 1", "AirPlay 1 (RSA)", "AirPlay 2 (buffered AAC)", "AirPlay 2 (realtime ALAC)"), so the UI can tell AirPlay 1 from AirPlay 2 even while offline.</summary>
public sealed record SpeakerDto([property: System.Text.Json.Serialization.JsonIgnore] ZoneDto Z, string? PlayerKind)
{
    // flatten the ZoneDto fields so the JSON stays exactly the old /zones shape plus "playerKind"
    public long Id => Z.Id; public string Name => Z.Name; public string PlayerId => Z.PlayerId; public bool Connected => Z.Connected; public bool Enabled => Z.Enabled;
    public double Volume => Z.Volume; public bool Muted => Z.Muted; public string? ActiveDeviceId => Z.ActiveDeviceId; public string? ActiveEndpointId => Z.ActiveEndpointId;
    public string Badge => Z.Badge; public string BadgeText => Z.BadgeText; public double? SyncErrorMs => Z.SyncErrorMs; public double? BufferMs => Z.BufferMs;
    public int? Underruns => Z.Underruns; public int? HardResyncs => Z.HardResyncs; public double? RatioPpm => Z.RatioPpm; public string? Link => Z.Link; public string? RemoteIp => Z.RemoteIp;
    public string? Health => Z.Health; public List<OutputDto> Outputs => Z.Outputs; public RoomState? Room => Z.Room; public bool IsWeb => Z.IsWeb; public List<long>? GroupIds => Z.GroupIds;
    public bool Mine => Z.Mine; public bool Reference => Z.Reference; public bool OutputUnavailable => Z.OutputUnavailable; public string? ChosenDeviceId => Z.ChosenDeviceId;
    public long? OwnerTokenId => Z.OwnerTokenId; public string? LastSeen => Z.LastSeen; public double? VolCap => Z.VolCap; public bool VolLocked => Z.VolLocked;
    public long? TimedBy => Z.TimedBy; public double HouseOffsetMs => Z.HouseOffsetMs; public string? ExternalState => Z.ExternalState; public bool? EiscpWake => Z.EiscpWake;
    public string? WakeKind => Z.WakeKind; public string Channel => Z.Channel;
}
public sealed record ZoneGroupDto(long Id, string Name, List<long> DeviceIds, int Members, int Online, int Enabled, bool Active, double Volume = 0, bool Muted = false,
    long? ReferenceId = null, string? RefNote = null,   // 0.6.8-#15: the zone's reference speaker + a quiet "Reference changed, re-check timing" note
    long? RecommendedId = null, string? RecommendedReason = null, bool RecommendedWarn = false, RefFlagDto? RefFlag = null,   // 0.7.1: recommendation + flag
    double HouseOffsetMs = 0,   // 0.7.1: the zone's "vs house" fine-tune
    double? VolCap = null, bool VolLocked = false);   // Premium 0.1.4: the ZONE's own max volume (the speakers keep theirs; the lower one wins)
/// <summary>0.7.1: why a zone's reference needs a look. Kind: "left" (the reference left the zone; none is set until the user picks one),
/// "changed" (pre-0.7.1 note), "offline" (the reference is not connected; Calibrate offers a session-only stand-in). Next = the recommended replacement.</summary>
/// "output" (the reference's output or its type changed since it became the reference: switch back / use the next best / keep it and recalibrate).
public sealed record RefFlagDto(string Kind, string Text, long? OldId = null, string? OldName = null, long? NextId = null, string? NextName = null, string? NextReason = null,
    long? RefId = null, string? WasDeviceId = null, string? WasName = null, string? WasKind = null, long? WasEndpointId = null, string? NowName = null, string? NowKind = null);

/// <summary>0.3.2 F4: zone volume math (pure). The zone level = the average of its speakers. Moving the zone slider shifts every member by the
/// same amount from its "virtual" level (which may sit above 100 or below 0), and the real level is that clamped to 0-100 - so clamping at an end
/// never loses the offsets: coming back restores the original balance.</summary>
/// <summary>0.3.2 F18: per-room max-volume cap. Locked: nothing can raise the room above Cap; lowering is always allowed. Pure.</summary>
public sealed record VolumeCap(double? Cap, bool Locked)
{
    public static readonly VolumeCap None = new(null, false);
    public static double Apply(double v, VolumeCap c) => c.Locked && c.Cap is double cap && v > cap ? cap : v;
}

public static class ZoneVolume
{
    /// <summary>Dec 15 2026 (Trevor): the zone volume is ALWAYS a whole number 0-100. A speaker's Max volume is its own ceiling and SCALES its output:
    /// zone 100 = every speaker at its own max, zone 50 = every speaker at 50 % of its max. So the zone level is the average of the speakers' RELATIVE levels
    /// (own level / own max, 0-100), never of the raw levels, and lowering one speaker's max (which rescales that speaker) leaves it where it was.</summary>
    public static double Level(IReadOnlyList<double> relative) => relative.Count == 0 ? 0 : Math.Clamp(Math.Round(relative.Average(), MidpointRounding.AwayFromZero), 0, 100);
    /// <summary>The speaker's relative level: its own level as a percentage of its own max (max 100 = unscaled).</summary>
    public static double Relative(double level, double max) => max <= 0 ? 0 : Math.Clamp(level * 100 / max, 0, 100);
    /// <summary>The speaker's output for a zone level: zone x max / 100.</summary>
    public static double Output(double zone, double max) => Math.Round(Math.Clamp(zone, 0, 100) * Math.Clamp(max, 0, 100) / 100, 2);
}

/// <summary>
/// 1 player = 1 zone for the beta (spec 12). Keeps the zone rows, resolves each output's delay through <see cref="CalibrationLookup"/> and pushes
/// ZONE_UPDATE / DSP_CONFIG to the player whenever anything that affects it changes. "Unknown is never zero": an uncalibrated output is flagged, not silently 0.
/// </summary>
public sealed class ZoneManager
{
    private readonly Db _db; private readonly AudioHost _host; private readonly ConductorRegistry _reg; private readonly EventHub _ev; private readonly DspService _dsp;
    private readonly object _l = new();
    private readonly Dictionary<string, string> _lastHealth = new();
    public Action<string>? Log { get => _log; set { _log = value; Rooms.Log = value; } }
    public Action? AfterOutputsChanged;
    /// <summary>F170: devices that are not player sessions (AirPlay outputs "airplay:&lt;key&gt;"). Online = live sink; Patched = zone volume/mute/on-off changed; Removed = Forget.
    /// ExternalTestSound starts the speaker-settings Test sound chime on a connected external sink (DLNA / Cast / AirPlay) and returns whether it started.</summary>
    public Func<string, bool>? ExternalOnline; public Action<string>? ExternalPatched; public Action<string>? ExternalRemoved;
    public Func<string, bool>? ExternalTestSound;
    /// <summary>HWMP-151: a speaker was forgotten and its zone row deleted (RemovePlayer / RemoveOwnedBy). QueueService drops it from every queue.</summary>
    public Action? SpeakerForgotten;
    /// <summary>Per-speaker DSP updates for in-process external sinks (AirPlay / Sonos): (deviceKey, previewPresetOrNull, previewBypassOrNull).</summary>
    public Action<string, JsonElement?, bool?>? ExternalDsp;
    /// <summary>0.8.0: for a DLNA (or other external) speaker, "connected" | "standby" | "offline". Null for a regular player session.</summary>
    public Func<string, string?>? ExternalState;
    /// <summary>0.8.0: null = hide the eISCP wake toggle; true/false = show it (Onkyo / Pioneer / Integra only).</summary>
    public Func<string, bool?>? ExternalWake;
    public Func<string, string?>? ExternalWakeKind;
    /// <summary>0.8.0: a speaker moved into or out of a zone, or a zone was deleted.</summary>
    public Action? ExternalLayoutChanged;
    /// <summary>0.4.0 Stage 2: maps zones to playback groups (set by the host after construction).</summary>
    public ZoneLinks? Links;
    private Action<string>? _log;
    public readonly RoomHealth Rooms = new();

    /// <summary>Tests and single-group hosts: one Conductor = the default playback group.</summary>
    public ZoneManager(Db db, AudioHost host, Conductor cond, EventHub ev, DspService dsp) : this(db, host, ConductorRegistry.Single(cond), ev, dsp) { }

    public ZoneManager(Db db, AudioHost host, ConductorRegistry reg, EventHub ev, DspService dsp)
    {
        _db = db; _host = host; _reg = reg; _ev = ev; _dsp = dsp;
        host.OnConnected = OnConnected; host.OnDisconnected = OnDisconnected; host.OnOutputs = OnOutputs; host.OnStatus = OnStatus;
        dsp.DeviceChanged += key => { foreach (var s in _host.Sessions) if (ActiveDeviceKey(s) == key) PushDsp(s); ExternalDsp?.Invoke(key, null, null); _ev.Publish("zones"); };
    }

    // ---------------- options ----------------
    public CalibrationOptions Options() => new()
    {
        BtDefaultLatencyMs = SettingD("bt.defaultLatencyMs", 200), WiredDefaultLatencyMs = SettingD("wired.defaultLatencyMs", 0),
        AirPlayDefaultLatencyMs = SettingD("airplay.defaultLatencyMs", 0), DlnaDefaultLatencyMs = SettingD("dlna.defaultLatencyMs", 0),   // HWMP-108
        RecheckAfterDays = (int)SettingD("calibration.recheckDays", 30), WinLatencyChangeMs = SettingD("calibration.winLatencyChangeMs", 15),
    };
    private double SettingD(string k, double d) { var s = _db.Setting(k); return s != null && double.TryParse(s, System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out var v) ? v : d; }

    private static OutputKind ParseKind(string? k) => Enum.TryParse<OutputKind>(k, true, out var r) ? r : OutputKind.Other;
    private static string KindName(OutputKind k) => k.ToString().ToLowerInvariant();

    public IEnumerable<CalibrationRecord> Calibrations(string deviceKey) => _db.Query(
        "SELECT output_device_id,player_id,latency_ms,method,measured_at,COALESCE(confidence,0.5),is_current,codec,win_reported_latency_ms FROM calibration WHERE output_device_id=$d",
        r => new CalibrationRecord(r.GetString(0), r.IsDBNull(1) ? null : r.GetString(1), r.GetDouble(2), r.GetString(3), DateTimeOffset.Parse(r.GetString(4)), r.GetDouble(5), r.GetInt32(6) != 0,
            r.IsDBNull(7) ? null : r.GetString(7), r.IsDBNull(8) ? null : r.GetDouble(8)), ("$d", deviceKey));

    public ResolvedLatency Resolve(string deviceKey, OutputKind kind, string playerId, bool justReconnected = false, string? codec = null, double? winLatency = null)
        => CalibrationLookup.Resolve(deviceKey, kind, playerId, Calibrations(deviceKey), DateTimeOffset.UtcNow, Options(), new DeviceState(justReconnected, codec, winLatency));

    private static string SourceName(LatencySource s) => s switch { LatencySource.Measured => "measured", LatencySource.Manual => "manual", LatencySource.EstimatedFromOtherPc => "estimated", _ => "default-guess" };

    // ---------------- player lifecycle ----------------
    private Task OnConnected(PlayerSession s)
    {
        var now = DateTimeOffset.UtcNow.ToString("O");
        _db.Exec("INSERT INTO player(id,name,machine_name,app_version,last_seen_at,link_type) VALUES($i,$n,$m,$v,$t,$l) ON CONFLICT(id) DO UPDATE SET name=$n,machine_name=$m,app_version=$v,last_seen_at=$t,link_type=$l",
            ("$i", s.Id), ("$n", string.IsNullOrWhiteSpace(s.Hello.Name) ? s.Hello.MachineName : s.Hello.Name), ("$m", s.Hello.MachineName), ("$v", s.Hello.AppVersion), ("$t", now), ("$l", s.Hello.LinkType));
        bool isNew = Convert.ToInt32(_db.Scalar("SELECT COUNT(*) FROM zone WHERE player_id=$p", ("$p", s.Id))) == 0;
        if (isNew && s.IsWeb) isNew = !MergeWebTwin(s);   // 0.6.8-#11e
        // 0.7.0 (t1915u): a restore keeps speakers as placeholders (old player ids, no pairing). When this PC pairs again, take over the matching row instead of adding a twin.
        if (isNew) isNew = !WavWiz.Server.Features.BackupService.TryAdoptPlaceholder(_db, s.Id, string.IsNullOrWhiteSpace(s.Hello.Name) ? s.Hello.MachineName : s.Hello.Name, s.Hello.MachineName);
        if (s.IsWeb) lock (_webIp) _webIp[s.Id] = s.Remote.ToString();
        if (isNew)
        {
            int sort = Convert.ToInt32(_db.Scalar("SELECT COALESCE(MAX(sort),0)+1 FROM zone"));
            _db.Insert("INSERT INTO zone(name,player_id,sort) VALUES($n,$p,$s)", ("$n", string.IsNullOrWhiteSpace(s.Hello.Name) ? s.Hello.MachineName : s.Hello.Name), ("$p", s.Id), ("$s", sort));   // 0.7.1 t2078u: starts in Unassigned
            AutoFirstZone(s.Id, s.IsWeb);
        }
        if (s.OwnerTokenId != null) _db.Exec("UPDATE player SET owner_token_id=$o WHERE id=$i", ("$o", s.OwnerTokenId), ("$i", s.Id));
        Rooms.Connected(s.Id, string.IsNullOrWhiteSpace(s.Hello.Name) ? s.Hello.MachineName : s.Hello.Name, s.Hello.LinkType, s.Remote.ToString());
        var z = ZoneRow(s.Id)!;
        PushZone(s); PushDsp(s);
        Links?.Apply(s.Id);
        if (z.Enabled) _reg.Subscribe(s);      // the device listens to its zone's playback group (a device in no zone stays silent)
        _ev.Publish("zones");
        return Task.CompletedTask;
    }

    // ---- 0.6.8-#11e: one device per phone. iOS gives every Home Screen install (and Safari) its own storage, so a new install can come up with a
    // new "web-…" id and the phone shows twice. The Home Screen start address carries the id (a2hs.js); when it still arrives as a NEW id, the
    // server re-keys the phone's existing entry to it instead of adding a twin: same phone name, same address, the old one offline. The zone row
    // (id, name, volume, groups) and its calibration + outputs move over; nothing is deleted. In-memory addresses only (cheap; after a server
    // restart the first reconnect simply adds the device as before).
    private readonly Dictionary<string, string> _webIp = new();
    /// <summary>The address a browser speaker last connected from since the server started (kept while it is offline), or null.</summary>
    public string? LastWebIp(string playerId) { lock (_webIp) return _webIp.GetValueOrDefault(playerId); }
    private static readonly HashSet<string> PhoneNames = new(StringComparer.Ordinal) { "iPhone", "iPad", "Android phone", "Android tablet" };
    /// <summary>Pure: which offline web device a newly seen phone id replaces, or null.</summary>
    public static string? WebTwin(string newId, string name, string ip, IEnumerable<(string Id, string Name, string? Ip, bool Online)> known)
    {
        if (!PhoneNames.Contains(name)) return null;
        var c = known.Where(k => k.Id != newId && k.Id.StartsWith("web-", StringComparison.Ordinal) && !k.Online && k.Name == name && k.Ip == ip).Select(k => k.Id).ToList();
        return c.Count == 1 ? c[0] : null;   // two candidates = ambiguous, leave both
    }
    private bool MergeWebTwin(PlayerSession s)
    {
        try
        {
            var name = string.IsNullOrWhiteSpace(s.Hello.Name) ? s.Hello.MachineName : s.Hello.Name;
            Dictionary<string, string> ips; lock (_webIp) ips = new(_webIp);
            var online = _host.Sessions.Select(x => x.Id).ToHashSet();
            var known = _db.Query("SELECT p.id,p.name FROM player p JOIN zone z ON z.player_id=p.id WHERE p.id LIKE 'web-%'", r => (Id: r.GetString(0), Name: r.GetString(1)))
                .Select(k => (k.Id, k.Name, ips.TryGetValue(k.Id, out var ip) ? ip : null, online.Contains(k.Id))).ToList();
            var old = WebTwin(s.Id, name ?? "", s.Remote.ToString(), known);
            if (old == null) return false;
            _db.Exec("UPDATE zone SET player_id=$n WHERE player_id=$o", ("$n", s.Id), ("$o", old));
            _db.Exec("UPDATE output_endpoint SET player_id=$n WHERE player_id=$o", ("$n", s.Id), ("$o", old));
            _db.Exec("UPDATE calibration SET player_id=$n WHERE player_id=$o", ("$n", s.Id), ("$o", old));
            _db.Exec("DELETE FROM player WHERE id=$o", ("$o", old));
            lock (_webIp) _webIp.Remove(old);
            _reg.Rekey(old, s.Id); Rooms.Forget(old); _lastHealth.Remove(old);
            _log?.Invoke($"web device {s.Id} ({name}) is the same phone as {old} (new Home Screen install) - kept one entry");
            return true;
        }
        catch (Exception e) { _log?.Invoke("web twin merge: " + e.Message); return false; }
    }

    private void OnDisconnected(PlayerSession s)
    {
        Rooms.Disconnected(s.Id, string.IsNullOrWhiteSpace(s.Hello.Name) ? s.Hello.MachineName : s.Hello.Name, s.EndReason ?? "connection closed");
        _reg.Disconnected(s.Id);
        _db.Exec("UPDATE output_endpoint SET connected=0 WHERE player_id=$p", ("$p", s.Id));
        _db.Exec("UPDATE player SET last_seen_at=$t WHERE id=$p", ("$t", DateTimeOffset.UtcNow.ToString("O")), ("$p", s.Id));
        _ev.Publish("zones");
    }

    private void OnStatus(PlayerSession s, PlayerStatus st)
    {
        // health transitions are events; the 1 Hz status itself is not broadcast (the UI polls /zones every 2 s while visible)
        Rooms.Status(s.Id, string.IsNullOrWhiteSpace(s.Hello.Name) ? s.Hello.MachineName : s.Hello.Name, st, StreamPlayingFor(s.Id));
        string h = Health(s) + Rooms.State(s.Id, true, st, StreamPlayingFor(s.Id), StreamAgeMsFor(s.Id)).State;
        if (!_lastHealth.TryGetValue(s.Id, out var prev) || prev != h) { _lastHealth[s.Id] = h; _ev.Publish("zones"); }
    }

    /// <summary>The device's own playback group is streaming (a split-off device is judged by its group, not by the house stream).</summary>
    public bool StreamPlayingFor(string playerId) => _reg.Playing(playerId);
    public long StreamAgeMsFor(string playerId) => _reg.StreamAgeMs(playerId);

    public static string Health(PlayerSession s)
    {
        var st = s.Status; if (st == null) return "connecting";
        if (st.Underruns > 0 && st.BufferMs < 200) return "starved";
        if (!s.IsWeb && Math.Abs(st.SyncErrorMs) > 3) return "drifting";
        return "ok";
    }

    private void OnOutputs(PlayerSession s, OutputsMsg m)
    {
        lock (_l)
        {
            var z = ZoneRow(s.Id); if (z == null) return;
            var now = DateTimeOffset.UtcNow.ToString("O");
            var keys = new Dictionary<string, string>();   // endpointId -> device key
            foreach (var o in m.Outputs)
            {
                var kind = ParseKind(o.Kind);
                // an endpoint the user linked by hand to a Bluetooth identity keeps that identity
                var linked = _db.Scalar("SELECT output_device_id FROM output_endpoint WHERE player_id=$p AND win_endpoint_id=$e", ("$p", s.Id), ("$e", o.EndpointId)) as string;
                var key = linked != null && linked.StartsWith("bt:") ? linked : CalibrationLookup.DeviceKey(kind, o.BtAddress, s.Id, o.EndpointId);
                keys[o.EndpointId] = key;
                _db.Exec("INSERT INTO output_device(id,kind,bt_address,friendly_name) VALUES($i,$k,$b,$n) ON CONFLICT(id) DO UPDATE SET friendly_name=$n,kind=$k,bt_address=COALESCE($b,bt_address)",
                    ("$i", key), ("$k", KindName(kind)), ("$b", o.BtAddress), ("$n", o.Name));
                _db.Exec("INSERT INTO output_endpoint(output_device_id,player_id,win_endpoint_id,last_seen_at,connected) VALUES($d,$p,$e,$t,$c) ON CONFLICT(player_id,win_endpoint_id) DO UPDATE SET output_device_id=$d,last_seen_at=$t,connected=$c",
                    ("$d", key), ("$p", s.Id), ("$e", o.EndpointId), ("$t", now), ("$c", o.Connected ? 1 : 0));
            }
            foreach (var gone in _db.Query("SELECT id,win_endpoint_id FROM output_endpoint WHERE player_id=$p", r => (Id: r.GetInt64(0), Ep: r.GetString(1)), ("$p", s.Id)))
                if (!keys.ContainsKey(gone.Ep)) _db.Exec("UPDATE output_endpoint SET connected=0 WHERE id=$i", ("$i", gone.Id));

            var active = m.Outputs.FirstOrDefault(o => o.Active);
            var wanted = z.ActiveDevice;
            bool serverWins = m.Reason is "connect" or "devices" or null;
            if (wanted != null && serverWins)
            {
                var wantedEp = m.Outputs.FirstOrDefault(o => o.Connected && keys[o.EndpointId] == wanted);
                if (wantedEp != null && (active == null || keys[active.EndpointId] != wanted)) { PushZone(s, wantedEp.EndpointId); return; }     // switch back to the user's choice
            }
            // 0.2.0 item 26: if the output the user chose is gone (unplugged HDMI, Bluetooth off), keep that choice saved and show "Output unavailable";
            // never silently adopt whatever Windows fell back to. A switch the person makes on the player itself (reason "user") is still adopted.
            bool wantedGone = wanted != null && !m.Outputs.Any(o => o.Connected && keys[o.EndpointId] == wanted);
            if (active != null && !(wantedGone && serverWins)) { _db.Exec("UPDATE zone SET active_output_device_id=$d WHERE player_id=$p", ("$d", keys[active.EndpointId]), ("$p", s.Id)); }
            PushZone(s); PushDsp(s);
            _ev.Publish("zones");
            AfterOutputsChanged?.Invoke();
        }
    }

    // ---------------- push to players ----------------
    private string? ActiveDeviceKey(PlayerSession s)
    {
        var act = s.Outputs.FirstOrDefault(o => o.Active); if (act == null) return null;
        return _db.Scalar("SELECT output_device_id FROM output_endpoint WHERE player_id=$p AND win_endpoint_id=$e", ("$p", s.Id), ("$e", act.EndpointId)) as string;
    }

    public void PushZone(PlayerSession s, string? forceEndpoint = null)
    {
        var z = ZoneRow(s.Id); if (z == null) return;
        var d = DelayOf(s, z.Id, forceEndpoint, record: true);
        var bp = BitPerfectFor(s, d.EpId);
        s.SendJson(MsgType.ZoneUpdate, new ZoneUpdate(z.Volume, z.Muted, z.Enabled, d.EpId, d.Lat, d.Src, d.Rev, d.NotCal, d.Recheck, bp != null, bp?.Volume));
        int want = bp != null ? WavWiz.Core.Protocol.Wire.MaxNativeRate : 0;
        if (s.NativeMaxRate != want) { s.NativeMaxRate = want; _reg.Resubscribe(s); }   // 0.8.0: a fresh EPOCH at the new rate (and the zone's rate follows)
    }

    // ---------------- 0.8.0 per-output bit-perfect ----------------
    /// <summary>HWMP-134: true when the output's assigned, enabled sound preset has Direct (no processing) on. Assignment changes publish "zones", so cards update live.</summary>
    private bool DirectOn(Assignment? a)
    {
        if (a?.PresetId is not long pid || !a.Enabled) return false;
        var row = _dsp.Get(pid);
        return row != null && row.Json.ValueKind == System.Text.Json.JsonValueKind.Object && row.Json.TryGetProperty("direct", out var dv) && dv.ValueKind == System.Text.Json.JsonValueKind.True;
    }
    public Dictionary<string, BitPerfect.Pref> BitPerfectPrefs() { try { return BitPerfect.Parse(_db.Setting(BitPerfect.Key)); } catch { return new(); } }
    /// <summary>The bit-perfect setting of the output this player plays on (null = off, or the player / output cannot do it).</summary>
    private BitPerfect.Pref? BitPerfectFor(PlayerSession s, string? epId)
    {
        if (!s.SpeaksBitPerfect || epId == null) return null;
        var key = _db.Scalar("SELECT output_device_id FROM output_endpoint WHERE player_id=$p AND win_endpoint_id=$e", ("$p", s.Id), ("$e", epId)) as string;
        var info = s.Outputs.FirstOrDefault(o => o.EndpointId == epId);
        if (key == null || BitPerfect.CannotReason(info?.Kind ?? "", s.Id, true) != null) return null;
        return BitPerfectPrefs().TryGetValue(key, out var p) ? p : null;
    }
    /// <summary>0.8.1 HWMP-36: true while this player plays bit-perfect at a FIXED 100 % (the "Fixed 100 %" choice, or a DAC with no volume control): its saved
    /// level means nothing to the sound, so zone / group / Master moves leave it alone (the level is kept and comes back when bit-perfect goes off).
    /// Only when the player reports it is really playing exclusive ("on:..."): a refused device plays normally and is scaled like any speaker.</summary>
    public bool IsFixedBitPerfect(string playerId)
    {
        var s = _host.Get(playerId); if (s == null) return false;
        var st = s.Status?.BitPerfect; if (string.IsNullOrEmpty(st) || !st.StartsWith("on:", StringComparison.Ordinal)) return false;
        var pref = BitPerfectFor(s, s.Outputs.FirstOrDefault(o => o.Active)?.EndpointId);
        return pref != null && (pref.Volume == "fixed" || st.Contains("fixed at 100 %", StringComparison.Ordinal));
    }

    /// <summary>Turn bit-perfect on / off for an output (deviceId = output_device id) and push it to every player that has it.</summary>
    public string? SetBitPerfect(string deviceId, bool on, string? volume)
    {
        var dev = _db.Query("SELECT kind FROM output_device WHERE id=$d", r => r.GetString(0), ("$d", deviceId)).FirstOrDefault();
        if (dev == null) return "output not found";
        if (volume != null && Array.IndexOf(BitPerfect.Volumes, volume) < 0) return "volume must be dac or fixed";
        var pids = _db.Query("SELECT player_id FROM output_endpoint WHERE output_device_id=$d", r => r.GetString(0), ("$d", deviceId)).ToList();
        if (on)
        {
            var why = pids.Select(p => BitPerfect.CannotReason(dev, p, _host.Get(p)?.SpeaksBitPerfect ?? true)).FirstOrDefault(r => r != null);
            if (why != null) return why;
        }
        lock (_l)
        {
            var d = BitPerfectPrefs();
            if (on) d[deviceId] = new BitPerfect.Pref(volume ?? (d.TryGetValue(deviceId, out var old) ? old.Volume : "dac")); else d.Remove(deviceId);
            _db.SetSetting(BitPerfect.Key, BitPerfect.Serialize(d));
        }
        foreach (var p in pids) if (_host.Get(p) is { } s) { PushZone(s); PushDsp(s); }
        _ev.Publish("zones"); return null;
    }

    /// <summary>0.7.2 D: the delay a speaker plays music with right now (ms, the engine plays that much early): its saved / estimated delay minus its
    /// zone's "vs house" offset - exactly what <see cref="PushZone"/> sends. Null when the speaker is not in the zone table.</summary>
    public double? PlaybackDelayMs(PlayerSession s) { var z = ZoneRow(s.Id); return z == null ? null : DelayOf(s, z.Id, null, record: false).Lat; }

    private (string? EpId, double Lat, string Src, bool NotCal, bool Recheck, long? Rev) DelayOf(PlayerSession s, long zoneId, string? forceEndpoint, bool record)
    {
        string? epId = forceEndpoint ?? s.Outputs.FirstOrDefault(o => o.Active)?.EndpointId;
        double lat = 0; string src = "none"; bool notCal = false, recheck = false; long? rev = null;
        if (epId != null)
        {
            var info = s.Outputs.FirstOrDefault(o => o.EndpointId == epId);
            var key = _db.Scalar("SELECT output_device_id FROM output_endpoint WHERE player_id=$p AND win_endpoint_id=$e", ("$p", s.Id), ("$e", epId)) as string;
            if (key != null && info != null)
            {
                var prevConnected = false;
                var r = Resolve(key, ParseKind(info.Kind), s.Id, prevConnected, info.Codec, info.WinLatencyMs);
                lat = r.LatencyMs; src = SourceName(r.Source); notCal = r.NotCalibrated; recheck = r.RecheckDue;
                rev = _dsp.Effective(key).Revision;
                // 0.7.1: its zone's "vs house" offset (0 = exactly the saved delay, so an upgrade plays as before). The delay is how late the output
                // is (the engine plays that much EARLY), so a zone that should sound N ms later gets N ms less.
                var off = HouseOffsetOfSpeaker(zoneId); if (record) _pushedOff[s.Id] = off; if (off != 0) lat -= off;
            }
        }
        return (epId, lat, src, notCal, recheck, rev);
    }

    // ---------------- 0.7.1: each zone's always-on "vs house" offset (ms, + = the zone sounds later). Added to every speaker of the zone at playback; the saved
    // (calibrated) delays are never changed by it. Starts at 0: the players already schedule audio by the delay their output REPORTS
    // (WASAPI stream latency / ALSA delay), so the zone references' reported delays are already lined up - seeding the offset from their
    // difference would count it twice. The fine-tune is for what no output reports (amps, DSP, a TV's sound mode, AirPlay / Cast buffers).
    public const string HouseOffKey = "zones.houseOffsetMs";
    public const double HouseOffMaxMs = 200;
    private readonly System.Collections.Concurrent.ConcurrentDictionary<string, double> _pushedOff = new(), _extOff = new();
    /// <summary>Called for an AirPlay / Cast speaker whose zone offset changed (wired to AirPlaySpeakers.Push / CastSpeakers.Push).</summary>
    public Action<string>? ExternalDelayChanged;
    public Dictionary<long, double> HouseOffsets()
    {
        try { return JsonSerializer.Deserialize<Dictionary<string, double>>(_db.Setting(HouseOffKey) ?? "{}")!.Where(kv => long.TryParse(kv.Key, out _) && double.IsFinite(kv.Value)).ToDictionary(kv => long.Parse(kv.Key), kv => kv.Value); }
        catch { return new(); }
    }
    public double HouseOffsetOfSpeaker(long speakerId) => GroupOfSpeaker(speakerId) is long g && HouseOffsets().TryGetValue(g, out var v) ? v : 0;
    public string? SetHouseOffset(long groupId, double ms)
    {
        if (!double.IsFinite(ms)) return "the offset must be a number";
        if (Convert.ToInt32(_db.Scalar("SELECT COUNT(*) FROM zone_group WHERE id=$i", ("$i", groupId))) == 0) return "zone not found";
        var m = HouseOffsets(); ms = Math.Round(Math.Clamp(ms, -HouseOffMaxMs, HouseOffMaxMs), 1);
        if (ms == 0) m.Remove(groupId); else m[groupId] = ms;
        SaveHouseOffsets(m); RepushDelays(); _ev.Publish("zones"); return null;
    }
    void SaveHouseOffsets(Dictionary<long, double> m) => _db.SetSetting(HouseOffKey, JsonSerializer.Serialize(m.ToDictionary(kv => kv.Key.ToString(System.Globalization.CultureInfo.InvariantCulture), kv => kv.Value)));
    /// <summary>Re-send the delay of every speaker whose zone offset changed (offset edited, a speaker moved, a zone deleted).</summary>
    public void RepushDelays()
    {
        foreach (var s in _host.Sessions)
        {
            var z = ZoneRow(s.Id); if (z == null) continue;
            if (_pushedOff.GetValueOrDefault(s.Id) != HouseOffsetOfSpeaker(z.Id)) PushZone(s);
        }
        foreach (var (id, pid) in _db.Query("SELECT id,player_id FROM zone WHERE player_id LIKE 'airplay:%' OR player_id LIKE 'cast:%'", r => (r.GetInt64(0), r.GetString(1))))
        {
            var off = HouseOffsetOfSpeaker(id); if (_extOff.GetValueOrDefault(pid) == off) continue;
            _extOff[pid] = off; try { ExternalDelayChanged?.Invoke(pid); } catch { }
        }
    }

    public void PushDsp(PlayerSession s)
    {
        var key = ActiveDeviceKey(s); if (key == null) return;
        var (rev, bypass, preset) = _dsp.Effective(key);
        s.SendJson(MsgType.DspConfig, new DspConfig(key, rev, bypass, WithChannel(_dsp.ForPlayer(preset), SideOf(s))));   // 0.8.0: FIR taps inlined; 0.8.1: + the speaker's side
    }

    public void PushPreview(string deviceKey, JsonElement? preset, bool bypass)
    {
        var full = _dsp.ForPlayer(preset);   // 0.8.0: FIR taps inlined
        foreach (var s in _host.Sessions) if (ActiveDeviceKey(s) == deviceKey) s.SendJson(MsgType.DspConfig, new DspConfig(deviceKey, -1, bypass, WithChannel(full, SideOf(s)), Preview: true));
        ExternalDsp?.Invoke(deviceKey, full, bypass);
    }

    // ---- 0.8.1 item 12 Stereo pair: each speaker plays Both (the full mix), Left or Right. The side belongs to the SPEAKER (a setting per zone row),
    // not to an EQ preset - presets are shared and swapped, profiles are loaded onto any speaker - so picking a preset or loading a profile never
    // changes a side. It reaches the player inside the DspConfig preset JSON ("channel"); no protocol change: older players ignore the field and
    // play the full mix. DspChain / the web speaker map it first (before EQ, room correction, Trim), and it stays on with Direct / Bypass.
    public const string ChannelKey = "spk.channel.";
    public string ChannelOf(long zoneId) => WavWiz.Dsp.DspPreset.NormChannel(_db.Setting(ChannelKey + zoneId)?.Trim('"'));
    private string SideOf(PlayerSession s) => ZoneRow(s.Id) is { } z ? ChannelOf(z.Id) : "both";
    public string? SetChannel(long zoneId, string? channel)
    {
        var raw = (channel ?? "").Trim().ToLowerInvariant();
        if (raw is not ("both" or "left" or "right")) return "channel must be both, left or right";
        var z = ZoneRow(zoneId); if (z == null) return "speaker not found";
        _db.SetSetting(ChannelKey + zoneId, JsonSerializer.Serialize(raw));
        if (_host.Get(z.PlayerId) is { } s) PushDsp(s);
        else ExternalDsp?.Invoke(z.PlayerId, null, null);
        _ev.Publish("zones"); return null;
    }
    /// <summary>The preset JSON a player gets, with "channel" set to the speaker's side (a missing preset = Flat + the side; Both + no preset stays null).</summary>
    public static JsonElement? WithChannel(JsonElement? preset, string side)
    {
        side = WavWiz.Dsp.DspPreset.NormChannel(side);
        if (preset is not { ValueKind: JsonValueKind.Object } p) return side == "both" ? preset : JsonSerializer.SerializeToElement(new System.Text.Json.Nodes.JsonObject { ["channel"] = side });
        var o = System.Text.Json.Nodes.JsonNode.Parse(p.GetRawText())!.AsObject(); o.Remove("Channel"); o["channel"] = side;
        return JsonSerializer.SerializeToElement(o);
    }

    public void Revert(string deviceKey) { foreach (var s in _host.Sessions) if (ActiveDeviceKey(s) == deviceKey) PushDsp(s); ExternalDsp?.Invoke(deviceKey, null, null); }

    public void RefreshLatency(string deviceKey)
    {
        foreach (var s in _host.Sessions) if (ActiveDeviceKey(s) == deviceKey) PushZone(s);
        _ev.Publish("zones");
    }

    // ---------------- zone rows ----------------
    private sealed record ZRow(long Id, string Name, string PlayerId, bool Enabled, double Volume, bool Muted, string? ActiveDevice, int Sort);
    private ZRow? ZoneRow(string playerId) => _db.Query("SELECT id,name,player_id,enabled,volume,muted,active_output_device_id,sort FROM zone WHERE player_id=$p",
        r => new ZRow(r.GetInt64(0), r.GetString(1), r.GetString(2), r.GetInt32(3) != 0, r.GetDouble(4), r.GetInt32(5) != 0, r.IsDBNull(6) ? null : r.GetString(6), r.GetInt32(7)), ("$p", playerId)).FirstOrDefault();
    private ZRow? ZoneRow(long id) => _db.Query("SELECT id,name,player_id,enabled,volume,muted,active_output_device_id,sort FROM zone WHERE id=$i",
        r => new ZRow(r.GetInt64(0), r.GetString(1), r.GetString(2), r.GetInt32(3) != 0, r.GetDouble(4), r.GetInt32(5) != 0, r.IsDBNull(6) ? null : r.GetString(6), r.GetInt32(7)), ("$i", id)).FirstOrDefault();

    /// <summary>0.2.0: the house reference speaker for calibration (setting calibration.referenceZoneId; 0 = none chosen).</summary>
    public long ReferenceZoneId
    {
        get { var j = _db.Setting("calibration.referenceZoneId"); return j != null && long.TryParse(j, out var v) ? v : 0; }
        set => _db.SetSetting("calibration.referenceZoneId", value.ToString(System.Globalization.CultureInfo.InvariantCulture));
    }

    /// <summary>
    /// 0.2.0 item 28: is this device "the one the person is using"? A web speaker belongs to the browser session (api_token) that opened it;
    /// a Windows Player belongs to whoever browses from the same PC (same remote address, or both on the server PC itself).
    /// </summary>
    public static bool IsMine(string playerId, long? ownerTokenId, PlayerSession? live, AuthInfo? who, System.Net.IPAddress? remote)
    {
        if (who == null) return false;
        if (playerId.StartsWith("web-", StringComparison.Ordinal)) return ownerTokenId != null && ownerTokenId == who.TokenId;
        if (live == null || remote == null) return false;
        static System.Net.IPAddress N(System.Net.IPAddress a) => a.IsIPv4MappedToIPv6 ? a.MapToIPv4() : a;
        var a = N(live.Remote); var b = N(remote);
        if (a.Equals(b)) return true;
        return AuthService.IsThisMachine(a) && AuthService.IsThisMachine(b);
    }

    // ---------------- 0.6.8-#15: one reference speaker per zone ----------------
    private readonly object _refLock = new();
    /// <summary>Each zone's reference speaker (zone group id -> speaker id), normalized against the current membership. 0.7.1: a zone whose reference
    /// left gets none and a "left" flag (the UI offers the recommended one; switching re-bases the offsets). First run migrates the
    /// house reference (<see cref="ReferenceZoneId"/>) to its zone. 0.6.8 zone fix: a zone that never had a reference gets none (no auto-REF).</summary>
    public Dictionary<long, long> ZoneReferenceMap()
    {
        lock (_refLock)
        {
            var members = _db.Query("SELECT group_id,device_id FROM zone_group_member", r => (G: r.GetInt64(0), D: r.GetInt64(1)))
                .GroupBy(x => x.G).ToDictionary(x => x.Key, x => x.Select(y => y.D).OrderBy(d => d).ToList());
            var stored = ZoneRefs.ParseMap(_db.Setting(ZoneRefs.MapKey));
            var (map, changes) = ZoneRefs.Normalize(stored, members, RefCand, ReferenceZoneId);
            if (stored == null || stored.Count != map.Count || map.Any(kv => !stored.TryGetValue(kv.Key, out var v) || v != kv.Value)) _db.SetSetting(ZoneRefs.MapKey, ZoneRefs.MapJson(map));
            foreach (var c in changes) SetRefLeft(c.Group, c.Old);   // 0.7.1: flagged with the recommended replacement; nothing re-based until the user switches
            return map;
        }
    }
    ZoneRefs.Cand RefCand(long id)
    {
        var row = _db.Query("SELECT z.player_id, COALESCE(d.kind,''), z.active_output_device_id, d.bt_address FROM zone z LEFT JOIN output_device d ON d.id=z.active_output_device_id WHERE z.id=$i",
            r => (P: r.GetString(0), K: r.GetString(1), D: r.IsDBNull(2) ? null : r.GetString(2), Bt: !r.IsDBNull(3)), ("$i", id)).FirstOrDefault();
        if (row.P == null) return new(id, false, false, double.MaxValue);
        var s = _host.Get(row.P); var st = s?.Status;
        bool web = s?.IsWeb ?? row.P.StartsWith("web-", StringComparison.Ordinal);
        bool wired = ZoneRefs.IsWiredKind(row.K) && !web && !row.P.StartsWith("airplay:", StringComparison.Ordinal) && !row.P.StartsWith("cast:", StringComparison.Ordinal);
        // 0.7.1: tier + delay for the recommendation (measured delay of the chosen output, else what the output reports)
        bool onServer = row.P.StartsWith("local-", StringComparison.Ordinal) || (s != null && !web && AuthService.IsThisMachine(s.Remote.IsIPv4MappedToIPv6 ? s.Remote.MapToIPv4() : s.Remote));
        double? delay = row.D == null ? null : _db.Query("SELECT latency_ms FROM calibration WHERE output_device_id=$d AND is_current=1 ORDER BY measured_at DESC LIMIT 1", r => (double?)r.GetDouble(0), ("$d", row.D)).FirstOrDefault();
        delay ??= s?.Outputs.FirstOrDefault(o => o.Active)?.WinLatencyMs;
        return new(id, wired, s != null || ExternalOnline?.Invoke(row.P) == true, st == null ? 1e6 : st.Underruns + st.HardResyncs + Math.Abs(st.SyncErrorMs),
            ZoneRefs.TierOf(row.P, row.K, web, onServer, row.Bt), delay, onServer);
    }
    /// <summary>0.7.1: the speakers of a zone (or, with null, every speaker) ranked as reference candidates, best first, with the one-line reason.</summary>
    public List<(long Id, string Name, bool Connected, string Reason, bool Warn)> RefRanking(long? groupId)
    {
        var ids = groupId is long g ? _db.Query("SELECT device_id FROM zone_group_member WHERE group_id=$g", r => r.GetInt64(0), ("$g", g)).ToList()
            : _db.Query("SELECT id FROM zone", r => r.GetInt64(0)).ToList();
        var names = _db.Query("SELECT id,name FROM zone", r => (Id: r.GetInt64(0), N: r.GetString(1))).ToDictionary(x => x.Id, x => x.N);
        return ZoneRefs.Rank(ids.Select(RefCand)).Where(c => names.ContainsKey(c.Id)).Select(c => (c.Id, names[c.Id], c.Connected, ZoneRefs.Reason(c), ZoneRefs.Warn(c))).ToList();
    }
    /// <summary>The reference a speaker is calibrated against: its zone's reference, or the house reference for a speaker in no zone (0 = none).</summary>
    public long ReferenceFor(long speakerId)
    {
        var map = ZoneReferenceMap();
        var g = _db.Query("SELECT group_id FROM zone_group_member WHERE device_id=$d", r => r.GetInt64(0), ("$d", speakerId)).FirstOrDefault();
        return g != 0 && map.TryGetValue(g, out var r) ? r : ReferenceZoneId;
    }
    public long? GroupOfSpeaker(long speakerId) { var g = _db.Query("SELECT group_id FROM zone_group_member WHERE device_id=$d", r => r.GetInt64(0), ("$d", speakerId)).FirstOrDefault(); return g == 0 ? null : g; }
    /// <summary>Any speaker of a zone can be made its reference by hand. The saved offsets are re-based on it (no recalibration needed).</summary>
    public string? SetZoneReference(long groupId, long speakerId)
    {
        lock (_refLock)
        {
            var members = _db.Query("SELECT device_id FROM zone_group_member WHERE group_id=$g", r => r.GetInt64(0), ("$g", groupId)).OrderBy(d => d).ToList();
            if (Convert.ToInt32(_db.Scalar("SELECT COUNT(*) FROM zone_group WHERE id=$i", ("$i", groupId))) == 0) return "zone not found";
            if (!members.Contains(speakerId)) return "that speaker is not in this zone";
            var map = ZoneReferenceMap();
            if (!map.TryGetValue(groupId, out var cur) || cur != speakerId)
            {
                map[groupId] = speakerId; _db.SetSetting(ZoneRefs.MapKey, ZoneRefs.MapJson(map));
                RebaseZone(groupId, speakerId, members);
            }
            SetRefNote(groupId, false);
            { var outs = RefOuts(); var now = CurrentOut(speakerId); if (now != null) outs[groupId] = now; else outs.Remove(groupId); SaveRefOuts(outs); }   // 0.7.1: its output now
        }
        _ev.Publish("zones"); return null;
    }
    /// <summary>Delays are absolute (house clock), so they stay; the stored offset of each calibrated speaker is rewritten against the new reference.</summary>
    void RebaseZone(long groupId, long newRef, IReadOnlyList<long> members)
    {
        var lat = new Dictionary<long, double>(); var rowOf = new Dictionary<long, long>(); string? refDev = null;
        foreach (var m in members)
        {
            var dev = _db.Scalar("SELECT active_output_device_id FROM zone WHERE id=$i", ("$i", m)) as string; if (dev == null) continue;
            if (m == newRef) refDev = dev;
            var row = _db.Query("SELECT id,latency_ms FROM calibration WHERE output_device_id=$d AND is_current=1 ORDER BY measured_at DESC LIMIT 1", r => (Id: r.GetInt64(0), L: r.GetDouble(1)), ("$d", dev)).FirstOrDefault();
            if (row.Id != 0) { lat[m] = row.L; rowOf[m] = row.Id; }
        }
        foreach (var (m, off) in ZoneRefs.Rebase(lat, newRef))
            _db.Exec("UPDATE calibration SET raw_latency_ms=$o, reference_device_id=$r WHERE id=$i", ("$o", off), ("$r", refDev), ("$i", rowOf[m]));
    }
    Dictionary<long, string> RefNotes() { try { return System.Text.Json.JsonSerializer.Deserialize<Dictionary<string, string>>(_db.Setting(ZoneRefs.NoteKey) ?? "{}")!.Where(kv => long.TryParse(kv.Key, out _)).ToDictionary(kv => long.Parse(kv.Key), kv => kv.Value); } catch { return new(); } }
    /// <summary>Sets or clears the quiet "Reference changed, re-check timing" note of a zone (0.7.1: also clears a "left" flag).</summary>
    public void SetRefNote(long groupId, bool on)
    {
        var n = RefNotes(); if (on) n[groupId] = DateTimeOffset.UtcNow.ToString("O"); else if (!n.Remove(groupId)) return;
        SaveRefNotes(n);
    }
    void SaveRefNotes(Dictionary<long, string> n) => _db.SetSetting(ZoneRefs.NoteKey, System.Text.Json.JsonSerializer.Serialize(n.ToDictionary(kv => kv.Key.ToString(System.Globalization.CultureInfo.InvariantCulture), kv => kv.Value)));
    /// <summary>0.7.1: the zone's reference left it - remember which one (value "left:&lt;speaker id&gt;"), so the UI can say so and offer the recommended one.</summary>
    void SetRefLeft(long groupId, long oldRef) { var n = RefNotes(); n[groupId] = "left:" + oldRef.ToString(System.Globalization.CultureInfo.InvariantCulture); SaveRefNotes(n); }
    // ---- 0.7.1: the output (and its type) a speaker had when it became its zone's reference
    public const string RefOutKey = "calibration.referenceOutputs";
    public sealed record RefOut(string Dev, string Kind);
    Dictionary<long, RefOut> RefOuts() { try { return System.Text.Json.JsonSerializer.Deserialize<Dictionary<string, RefOut>>(_db.Setting(RefOutKey) ?? "{}")!.Where(kv => long.TryParse(kv.Key, out _) && kv.Value?.Dev != null).ToDictionary(kv => long.Parse(kv.Key), kv => kv.Value); } catch { return new(); } }
    void SaveRefOuts(Dictionary<long, RefOut> m) => _db.SetSetting(RefOutKey, System.Text.Json.JsonSerializer.Serialize(m.ToDictionary(kv => kv.Key.ToString(System.Globalization.CultureInfo.InvariantCulture), kv => kv.Value)));
    RefOut? CurrentOut(long speakerId) => _db.Query("SELECT z.active_output_device_id, COALESCE(d.kind,'') FROM zone z JOIN output_device d ON d.id=z.active_output_device_id WHERE z.id=$i",
        r => new RefOut(r.GetString(0), r.GetString(1)), ("$i", speakerId)).FirstOrDefault();
    /// <summary>Remember the reference's current output as its baseline (when it becomes the reference, or "keep it and recalibrate").</summary>
    public string? AcceptRefOutput(long groupId)
    {
        lock (_refLock)
        {
            if (!ZoneReferenceMap().TryGetValue(groupId, out var r)) return "this zone has no reference";
            var m = RefOuts(); var cur = CurrentOut(r); if (cur == null) { m.Remove(groupId); } else m[groupId] = cur; SaveRefOuts(m);
        }
        _ev.Publish("zones"); return null;
    }
    static string KindLabel(string? k) => k == "bluetooth" ? "Bluetooth" : ZoneRefs.IsWiredKind(k) ? "wired" : "other output";
    string? DeviceName(string dev) => _db.Scalar("SELECT friendly_name FROM output_device WHERE id=$d", ("$d", dev)) as string;
    /// <summary>The "output" flag of a zone's reference, or null. A reference without a remembered output (an upgrade) gets its current one as the
    /// baseline, silently - nothing is flagged on upgrade.</summary>
    RefFlagDto? OutputFlag(long groupId, long refId, Dictionary<long, RefOut> outs, Func<long, string?> nameOf, ZoneRefs.Cand? next)
    {
        var cur = CurrentOut(refId); if (cur == null) return null;
        if (!outs.TryGetValue(groupId, out var was)) { outs[groupId] = cur; SaveRefOuts(outs); return null; }
        if (was.Dev == cur.Dev && was.Kind == cur.Kind) return null;
        var pid = _db.Scalar("SELECT player_id FROM zone WHERE id=$i", ("$i", refId)) as string;
        long? ep = pid == null ? null : _db.Query("SELECT id FROM output_endpoint WHERE player_id=$p AND output_device_id=$d AND connected=1", r => (long?)r.GetInt64(0), ("$p", pid), ("$d", was.Dev)).FirstOrDefault();
        string wn = DeviceName(was.Dev) ?? "its earlier output", nn = DeviceName(cur.Dev) ?? "another output";
        string how = was.Dev == cur.Dev ? $"its output type changed ({KindLabel(was.Kind)} → {KindLabel(cur.Kind)})" : $"it now plays through {nn} ({KindLabel(cur.Kind)}), not {wn} ({KindLabel(was.Kind)})";
        return new RefFlagDto("output", $"Reference output changed: {nameOf(refId)} - {how}. The zone's delays were measured against the old output.",
            null, null, next?.Id, next == null ? null : nameOf(next.Id), next == null ? null : ZoneRefs.Reason(next), refId, was.Dev, wn, was.Kind, ep, nn, cur.Kind);
    }
    /// <summary>0.7.1: the flag of one zone (or null): its reference left, the old note, or the reference is offline.</summary>
    RefFlagDto? FlagOf(long groupId, IReadOnlyCollection<long> members, long? refId, string? note, Func<long, string?> nameOf, ZoneRefs.Cand? rec, Dictionary<long, RefOut> outs)
    {
        if (note != null && note.StartsWith("left:", StringComparison.Ordinal) && long.TryParse(note.AsSpan(5), out var old))
        {
            if (members.Count == 0) return null;
            var on = nameOf(old);
            return new RefFlagDto("left", rec != null ? $"The reference {on ?? "speaker"} left this zone. Recommended: {nameOf(rec.Id)}." : $"The reference {on ?? "speaker"} left this zone. Pick a new one.",
                old, on, rec?.Id, rec == null ? null : nameOf(rec.Id), rec == null ? null : ZoneRefs.Reason(rec));
        }
        if (refId is long ro && OutputFlag(groupId, ro, outs, nameOf, ZoneRefs.Recommend(members.Select(RefCand), except: ro)) is { } of) return of;
        if (note != null) return new RefFlagDto("changed", RefNoteText);
        if (refId is long r && !RefCand(r).Connected)
            return new RefFlagDto("offline", rec != null ? $"The reference {nameOf(r)} is offline. Next best: {nameOf(rec.Id)}." : $"The reference {nameOf(r)} is offline.",
                null, null, rec?.Id, rec == null ? null : nameOf(rec.Id), rec == null ? null : ZoneRefs.Reason(rec));
        return null;
    }
    public const string RefNoteText = "Reference changed, re-check timing";

    public bool IsMine(long zoneId, AuthInfo? who, System.Net.IPAddress? remote) => Zones(who, remote).FirstOrDefault(z => z.Id == zoneId)?.Mine ?? false;

    /// <summary>HWMP-107: /zones rows with PlayerKind (see SpeakerDto).</summary>
    public List<SpeakerDto> Speakers(AuthInfo? who = null, System.Net.IPAddress? remote = null)
    {
        var kinds = _db.Query("SELECT id,app_version FROM player", r => (Id: r.GetString(0), V: r.IsDBNull(1) ? null : r.GetString(1))).ToDictionary(x => x.Id, x => x.V);
        return Zones(who, remote).Select(z => new SpeakerDto(z, kinds.GetValueOrDefault(z.PlayerId))).ToList();
    }

    public List<ZoneDto> Zones(AuthInfo? who = null, System.Net.IPAddress? remote = null)
    {
        var res = new List<ZoneDto>();
        long house = ReferenceZoneId; var zref = ZoneReferenceMap(); var refSet = zref.Values.ToHashSet();   // 0.6.8-#15
        var owners = _db.Query("SELECT id,owner_token_id FROM player", r => (Id: r.GetString(0), Owner: r.IsDBNull(1) ? (long?)null : r.GetInt64(1))).ToDictionary(x => x.Id, x => x.Owner);
        var seen = _db.Query("SELECT id,last_seen_at FROM player WHERE last_seen_at IS NOT NULL", r => (Id: r.GetString(0), At: r.GetString(1))).ToDictionary(x => x.Id, x => x.At);
        var rows = _db.Query("SELECT id,name,player_id,enabled,volume,muted,active_output_device_id,sort FROM zone ORDER BY sort,id",
            r => new ZRow(r.GetInt64(0), r.GetString(1), r.GetString(2), r.GetInt32(3) != 0, r.GetDouble(4), r.GetInt32(5) != 0, r.IsDBNull(6) ? null : r.GetString(6), r.GetInt32(7)));
        var memberships = _db.Query("SELECT device_id,group_id FROM zone_group_member", r => (Dev: r.GetInt64(0), Grp: r.GetInt64(1))).ToLookup(x => x.Dev, x => x.Grp);
        long? TimedBy(long id) { var g = memberships[id].FirstOrDefault(); return g != 0 && zref.TryGetValue(g, out var r) ? r : house != 0 ? house : (long?)null; }   // same rule as ReferenceFor
        bool IsRef(long id) => refSet.Contains(id);   // 0.7.1: the house reference (a speaker in no zone) is internal only - no REF tag in the UI
        foreach (var z in rows)
        {
            var s = _host.Get(z.PlayerId); var st = s?.Status;
            bool ext = s == null && ExternalOnline?.Invoke(z.PlayerId) == true;   // F170: a connected AirPlay output counts as online
            var eps = _db.Query("SELECT e.id,e.output_device_id,e.win_endpoint_id,d.friendly_name,d.kind,d.bt_address,e.connected FROM output_endpoint e JOIN output_device d ON d.id=e.output_device_id WHERE e.player_id=$p ORDER BY d.friendly_name",
                r => (Id: r.GetInt64(0), Dev: r.GetString(1), Ep: r.GetString(2), Name: r.GetString(3), Kind: r.GetString(4), Bt: r.IsDBNull(5) ? null : r.GetString(5), Conn: r.GetInt32(6) != 0), ("$p", z.PlayerId));
            var activeEp = s?.Outputs.FirstOrDefault(o => o.Active)?.EndpointId;
            var outs = new List<OutputDto>(); var bpPrefs = BitPerfectPrefs();
            foreach (var e in eps)
            {
                var live = s?.Outputs.FirstOrDefault(o => o.EndpointId == e.Ep);
                var r = Resolve(e.Dev, ParseKind(e.Kind), z.PlayerId, false, live?.Codec, live?.WinLatencyMs);
                var a = _dsp.AssignmentFor(e.Dev);
                var how = r.NotCalibrated ? default : _db.Query("SELECT method,mic_source,measured_at FROM calibration WHERE output_device_id=$d AND is_current=1 AND (player_id=$p OR player_id IS NULL) ORDER BY measured_at DESC LIMIT 1",
                    q => (M: q.GetString(0), Src: q.IsDBNull(1) ? null : q.GetString(1), At: q.GetString(2)), ("$d", e.Dev), ("$p", z.PlayerId)).FirstOrDefault();
                outs.Add(new OutputDto(e.Id, e.Dev, e.Ep, e.Name, e.Kind, e.Bt, ext || (s != null && (live?.Connected ?? false)), ext || e.Ep == activeEp, r.LatencyMs, SourceName(r.Source), r.Label, r.NotCalibrated, r.RecheckDue, r.Reason, live?.WinLatencyMs, live?.Codec, (int?)a?.PresetId, a?.Bypass ?? false,
                    how.M == null ? null : how.Src == null ? how.M : how.M + ":" + how.Src, how.At,
                    bpPrefs.TryGetValue(e.Dev, out var bpp), bpp?.Volume ?? "dac", BitPerfect.CannotReason(e.Kind, z.PlayerId, s?.SpeaksBitPerfect ?? true),
                    e.Ep == activeEp && bpPrefs.ContainsKey(e.Dev) ? BitPerfect.Describe(st?.BitPerfect) : null,
                    DirectOn(a)));   // HWMP-134
            }
            var act = outs.FirstOrDefault(o => o.Active);
            string badge, text;
            var extState = ExternalState?.Invoke(z.PlayerId);
            if (ext) { badge = "synced"; text = z.PlayerId.StartsWith("cast:", StringComparison.Ordinal) ? "CAST" : z.PlayerId.StartsWith("dlna:", StringComparison.Ordinal) ? "DLNA" : "AIRPLAY"; }   // 0.7.0 F169 / 0.8.0 DLNA
            else if (extState == "standby") { badge = "standby"; text = "STANDBY"; }
            else if (s == null) { badge = "offline"; text = "OFFLINE"; }
            else if (act == null) { badge = "nooutput"; text = "NO OUTPUT"; }
            else if (act.NotCalibrated) { badge = "uncalibrated"; text = "NOT CALIBRATED"; }
            else if (act.RecheckDue) { badge = "recheck"; text = "RE-CHECK DUE"; }
            else if (st != null && !(s?.IsWeb ?? false) && Math.Abs(st.SyncErrorMs) > 3) { badge = "drifting"; text = "RESYNCING"; }
            else { badge = "synced"; text = "SYNCED"; }
            owners.TryGetValue(z.PlayerId, out var owner);
            // chosen output known but not connected right now -> amber "Output unavailable" (only meaningful while the PC itself is online)
            bool unavailable = s != null && z.ActiveDevice != null && !outs.Any(o => o.DeviceId == z.ActiveDevice && o.Connected);
            var extLink = z.PlayerId.StartsWith("airplay:", StringComparison.Ordinal) ? "AirPlay" : z.PlayerId.StartsWith("dlna:", StringComparison.Ordinal) ? "DLNA" : z.PlayerId.StartsWith("cast:", StringComparison.Ordinal) ? "Cast" : null;
            res.Add(new ZoneDto(z.Id, z.Name, z.PlayerId, s != null || ext, z.Enabled, z.Volume, z.Muted, act?.DeviceId ?? z.ActiveDevice, act?.EndpointId, badge, text,
                (s?.IsWeb ?? false) ? null : st?.SyncErrorMs, st?.BufferMs, st?.Underruns, st?.HardResyncs, st?.RatioPpm, s?.LinkType ?? extLink, s?.Remote.ToString(), s != null ? Health(s) : ext ? "green" : null, outs, Rooms.State(z.PlayerId, s != null || ext, st, StreamPlayingFor(z.PlayerId), StreamAgeMsFor(z.PlayerId)), s?.IsWeb ?? z.PlayerId.StartsWith("web-"), memberships[z.Id].OrderBy(x => x).ToList(),
                IsMine(z.PlayerId, s?.OwnerTokenId ?? owner, s, who, remote), IsRef(z.Id), unavailable, z.ActiveDevice, null, seen.GetValueOrDefault(z.PlayerId), VolCapOf(z.Id).Cap, VolCapOf(z.Id).Locked,
                TimedBy(z.Id), HouseOffsetOfSpeaker(z.Id), extState ?? (ext ? "connected" : null), ExternalWake?.Invoke(z.PlayerId), ExternalWakeKind?.Invoke(z.PlayerId), ChannelOf(z.Id)));
        }
        return res;
    }

    public ZoneDto? Zone(long id) => Zones().FirstOrDefault(z => z.Id == id);

    // ---------------- user actions ----------------
    /// <summary>0.3.2 F18: the room's max-volume cap (setting "volcap.{id}"), persisted across restarts.</summary>
    public VolumeCap VolCapOf(long id) { var j = _db.Setting("volcap." + id); if (j == null) return VolumeCap.None; try { return System.Text.Json.JsonSerializer.Deserialize<VolumeCap>(j) ?? VolumeCap.None; } catch { return VolumeCap.None; } }
    /// <summary>Premium 0.1.4: the zone's (playback group's) own max volume, setting "gvolcap.{groupId}": the highest the ZONE slider may go (a speaker's own max never limits the zone slider, it scales that speaker).</summary>
    public VolumeCap GroupCapOf(long groupId) { var j = _db.Setting("gvolcap." + groupId); if (j == null) return VolumeCap.None; try { return System.Text.Json.JsonSerializer.Deserialize<VolumeCap>(j) ?? VolumeCap.None; } catch { return VolumeCap.None; } }
    /// <summary>Dec 15 2026: a speaker's own max volume (its 100 %): its locked cap, else 100. It SCALES the speaker's output (zone x max / 100); it never clips the zone slider.</summary>
    public double MaxOf(long deviceId) { var own = VolCapOf(deviceId); if (own.Locked && own.Cap is double zc && zc <= 0) return 100; /* 0.1.9: a saved max of 0 % pinned the speaker (iPhone 13 / Credenza) at volume 0 forever; the slider minimum is 10 %, so 0 is never a real choice */ return own.Locked && own.Cap is double oc ? Math.Clamp(oc, 0, 100) : 100; }
    public string? SetGroupCap(long groupId, double? cap, bool? locked)
    {
        var members = _db.Query("SELECT device_id FROM zone_group_member WHERE group_id=$g", r => r.GetInt64(0), ("$g", groupId)).ToList();
        if (_db.Scalar("SELECT COUNT(*) FROM zone_group WHERE id=$g", ("$g", groupId)) is { } n && Convert.ToInt32(n) == 0) return "zone not found";
        var cur = GroupCapOf(groupId); var c = cap ?? cur.Cap ?? 100; if (!double.IsFinite(c) || c < 0 || c > 100) return "cap must be 0-100";
        _db.SetSetting("gvolcap." + groupId, System.Text.Json.JsonSerializer.Serialize(new VolumeCap(Math.Round(c, 1), locked ?? cur.Locked)));
        ZonesBatch(() => { foreach (var id in members) { var z = ZoneRow(id); var eff = EffectiveCap(id); if (z != null && z.Volume > eff) Patch(id, null, eff, null, null); } return 0; });   // a lower zone cap brings the zone (and so each speaker, in proportion) down to it
        _ev.Publish("zones"); return null;
    }
    /// <summary>The highest zone level the zone's own locked cap allows (100 when none).</summary>
    public double ZoneCeiling(long groupId) { var gc = GroupCapOf(groupId); return gc.Locked && gc.Cap is double c && c > 0 ? Math.Clamp(Math.Floor(c), 0, 100) : 100; }
    /// <summary>Dec 15 2026: the output ceiling for one speaker = its own max x the lowest locked zone cap it is in (both are scales: zone cap 50 and max 70 = 35).
    /// 100 when none applies. Every volume write passes it (Patch).</summary>
    public double EffectiveCap(long deviceId)
    {
        double zc = 100;
        foreach (var gid in _db.Query("SELECT group_id FROM zone_group_member WHERE device_id=$d", r => r.GetInt64(0), ("$d", deviceId)).ToList()) zc = Math.Min(zc, ZoneCeiling(gid));
        double cap = Math.Round(MaxOf(deviceId) * zc / 100, 2);
        // Dec 27 2026: the visible per-speaker Volume Lock (spkvollock.{id}) is a hard ceiling on the saved volume too, so zone / queue /
        // scene writes cannot raise a locked speaker past the level where its lock was set. Unlocking that lock removes this ceiling.
        if (SpeakerLockCeiling(deviceId) is double lk) cap = Math.Min(cap, lk);
        return cap;
    }
    /// <summary>The speaker's own Volume Lock ceiling (setting "spkvollock.{id}") when that lock is on; null when it is off.</summary>
    public double? SpeakerLockCeiling(long deviceId)
    {
        var j = _db.Setting("spkvollock." + deviceId); if (string.IsNullOrWhiteSpace(j)) return null;
        try
        {
            var st = System.Text.Json.JsonSerializer.Deserialize<SpeakerVolumeLockState>(j);
            return st is { Locked: true } ? Math.Clamp(Math.Round(st.Ceiling, MidpointRounding.AwayFromZero), 0, 100) : null;
        }
        catch { return null; }
    }
    public string? SetVolCap(long id, double? cap, bool? locked)
    {
        var z = ZoneRow(id); if (z == null) return "zone not found";
        var cur = VolCapOf(id); var c = cap ?? cur.Cap ?? 100; if (!double.IsFinite(c) || c < 0 || c > 100) return "cap must be 0-100";
        var oldMax = MaxOf(id);
        var n = new VolumeCap(Math.Round(c, 1), locked ?? cur.Locked);
        _db.SetSetting("volcap." + id, System.Text.Json.JsonSerializer.Serialize(n));
        // Dec 15 2026: the max SCALES the speaker. Its relative level (own level / own max) stays where it was, so the zone volume does not move:
        // max 50 -> 25 at zone 60 takes the speaker from 30 to 15. (A max of 0 has no relative level to keep: the speaker stays at 0.)
        var newMax = MaxOf(id);
        if (Math.Abs(newMax - oldMax) > 0.001 && oldMax > 0) return Patch(id, null, Math.Round(z.Volume * newMax / oldMax, 2), null, null);
        _ev.Publish("zones"); return null;
    }
    public string? Patch(long id, string? name, double? volume, bool? muted, bool? enabled)
    {
        var z = ZoneRow(id); if (z == null) return "zone not found";
        if (name != null) { name = name.Trim(); if (name.Length is 0 or > 60) return "name must be 1-60 characters"; _db.Exec("UPDATE zone SET name=$n WHERE id=$i", ("$n", name), ("$i", id)); }
        if (volume != null) { if (!double.IsFinite(volume.Value)) return "volume must be a number"; _db.Exec("UPDATE zone SET volume=$v WHERE id=$i", ("$v", Math.Min(Math.Clamp(volume.Value, 0, 100), EffectiveCap(id))), ("$i", id)); }   // 0.3.2 F18: every volume write (master, zone, scenes, schedules, alarms, mini player, API) passes the room cap
        if (muted != null) _db.Exec("UPDATE zone SET muted=$m WHERE id=$i", ("$m", muted.Value ? 1 : 0), ("$i", id));
        if (enabled != null) _db.Exec("UPDATE zone SET enabled=$e WHERE id=$i", ("$e", enabled.Value ? 1 : 0), ("$i", id));
        var s = _host.Get(z.PlayerId);
        if (s != null)
        {
            PushZone(s);
            if (enabled == true) _reg.Subscribe(s); else if (enabled == false) _reg.Unsubscribe(s.Id);
        }
        else ExternalPatched?.Invoke(z.PlayerId);
        if (Volatile.Read(ref _quietZones) == 0) _ev.Publish("zones"); return null;
    }
    // 0.6.9 t1894: a zone / master mute patches every member; each Patch used to publish its own "zones" event, so a client could
    // refresh between them and paint a half-muted zone (the zone button flipped back, then on again). A batch publishes ONE event at the end.
    private int _quietZones;
    private T ZonesBatch<T>(Func<T> f) { Interlocked.Increment(ref _quietZones); try { return f(); } finally { Interlocked.Decrement(ref _quietZones); _ev.Publish("zones"); } }

    /// <summary>
    /// Master volume (0.2.0 item 10). Rules:
    ///  1. Speakers that are switched OFF are skipped (their level is not touched).
    ///  2. Mute is never changed: a muted speaker stays muted (its level still follows, so it comes back in balance when un-muted).
    ///  3. Balance is kept by scaling EVERY on-speaker by the SAME factor, based on the loudest one ("the master level" = the loudest on-speaker):
    ///     delta: loudest' = clamp(loudest + delta, 0, 100); scale: loudest' = clamp(loudest * scale, 0, 100); set: loudest' = clamp(set, 0, 100).
    ///     factor = loudest' / loudest. Because the loudest speaker reaches 100 first, raising stops there and no other room is ever squashed
    ///     against the cap (so the ratios between rooms are exactly preserved). If every on-speaker is at 0 there is no ratio to keep: they all get loudest'.
    /// Returns the new master level (the loudest on-speaker), or null when no speaker is on.
    /// </summary>
    public double? Master(double? delta, double? scale, double? set)
    {
        var on = Zones().Where(z => z.Enabled && !IsFixedBitPerfect(z.PlayerId)).ToList();   // 0.8.1 HWMP-36: a fixed 100 % bit-perfect speaker is not scaled
        if (on.Count == 0) return null;
        double loud = on.Max(z => z.Volume), target = loud;
        if (delta != null && double.IsFinite(delta.Value)) target = loud + delta.Value;
        else if (scale != null && double.IsFinite(scale.Value)) target = loud * Math.Max(0, scale.Value);
        else if (set != null && double.IsFinite(set.Value)) target = set.Value;
        target = Math.Clamp(target, 0, 100);
        ZonesBatch(() =>   // 0.8.1 HWMP-31: ONE "zones" event for the whole move (it was one per speaker: every open UI then refetched N times per slider tick)
        {
            foreach (var z in on)
            {
                double v = loud <= 0.0001 ? target : z.Volume * (target / loud);
                v = Math.Round(Math.Clamp(v, 0, 100), 2);
                if (Math.Abs(v - z.Volume) > 0.001) Patch(z.Id, null, v, null, null);   // muted: null = never touched
            }
            return 0;
        });
        return target;
    }

    /// <summary>0.2.1 F17: Mute all (master strip). Mutes every device and remembers which ones it muted; Unmute all un-mutes only those, so a
    /// device you had muted on its own stays muted (per-device mute stays separate). The list is kept in the settings table across restarts.
    /// Returns the number of devices changed.</summary>
    public int MuteAll(bool on) => ZonesBatch(() => MuteAllCore(on));
    private int MuteAllCore(bool on)
    {
        var zs = Zones(); int n = 0;
        if (on)
        {
            var mine = zs.Where(z => !z.Muted).Select(z => z.Id).ToList();
            var prev = MutedByAll(); _db.SetSetting("zones.mutedByAll", JsonSerializer.Serialize(prev.Union(mine).Distinct().ToList()));
            foreach (var id in mine) { Patch(id, null, null, true, null); n++; }
        }
        else
        {
            var ids = MutedByAll(); var list = ids.Count > 0 ? zs.Where(z => z.Muted && ids.Contains(z.Id)).ToList() : zs.Where(z => z.Muted).ToList();
            _db.SetSetting("zones.mutedByAll", "[]");
            foreach (var z in list) { Patch(z.Id, null, null, false, null); n++; }
        }
        return n;
    }
    private HashSet<long> MutedByAll() { try { return JsonSerializer.Deserialize<List<long>>(_db.Setting("zones.mutedByAll") ?? "[]")?.ToHashSet() ?? new(); } catch { return new(); } }

    /// <summary>The level the master slider shows: the loudest speaker that is on (0 when none).</summary>
    public double MasterLevel() { var on = Zones().Where(z => z.Enabled && !IsFixedBitPerfect(z.PlayerId)).ToList(); return on.Count == 0 ? 0 : on.Max(z => z.Volume); }

    public string? SetActiveOutput(long zoneId, long endpointDbId)
    {
        var z = ZoneRow(zoneId); if (z == null) return "zone not found";
        var ep = _db.Query("SELECT output_device_id,win_endpoint_id FROM output_endpoint WHERE id=$i AND player_id=$p", r => (Dev: r.GetString(0), Ep: r.GetString(1)), ("$i", endpointDbId), ("$p", z.PlayerId)).FirstOrDefault();
        if (ep == default) return "that output belongs to a different PC";
        _db.Exec("UPDATE zone SET active_output_device_id=$d WHERE id=$i", ("$d", ep.Dev), ("$i", zoneId));
        var s = _host.Get(z.PlayerId);
        if (s != null) { PushZone(s, ep.Ep); }
        _ev.Publish("zones"); return null;
    }

    /// <summary>
    /// Bluetooth identity fallback (unverified on Windows): when the PC cannot tell us a speaker's Bluetooth address, the user can say "this endpoint is that speaker"
    /// and its saved delay is shared by address across PCs.
    /// </summary>
    public string? LinkEndpoint(long endpointDbId, string btAddress)
    {
        var hex = new string((btAddress ?? "").Where(Uri.IsHexDigit).ToArray()).ToLowerInvariant();
        if (hex.Length != 12) return "a Bluetooth address looks like AA:BB:CC:DD:EE:FF";
        var key = "bt:" + hex;
        var old = _db.Query("SELECT output_device_id,player_id FROM output_endpoint WHERE id=$i", r => (Dev: r.GetString(0), P: r.GetString(1)), ("$i", endpointDbId)).FirstOrDefault();
        if (old == default) return "output not found";
        var name = _db.Scalar("SELECT friendly_name FROM output_device WHERE id=$d", ("$d", old.Dev)) as string ?? "Bluetooth speaker";
        _db.Exec("INSERT INTO output_device(id,kind,bt_address,friendly_name) VALUES($i,'bluetooth',$b,$n) ON CONFLICT(id) DO NOTHING", ("$i", key), ("$b", hex), ("$n", name));
        _db.Exec("UPDATE output_endpoint SET output_device_id=$n WHERE id=$i", ("$n", key), ("$i", endpointDbId));
        if (Convert.ToInt32(_db.Scalar("SELECT COUNT(*) FROM calibration WHERE output_device_id=$d", ("$d", key))) == 0)
            _db.Exec("UPDATE calibration SET output_device_id=$n WHERE output_device_id=$o", ("$n", key), ("$o", old.Dev));
        _db.Exec("UPDATE zone SET active_output_device_id=$n WHERE active_output_device_id=$o", ("$n", key), ("$o", old.Dev));
        var s = _host.Get(old.P); if (s != null) { PushZone(s); PushDsp(s); }
        _ev.Publish("zones"); return null;
    }

    public (string? DeviceId, string? PlayerId, string? Kind) DeviceOfEndpoint(long endpointDbId) =>
        _db.Query("SELECT e.output_device_id,e.player_id,d.kind FROM output_endpoint e JOIN output_device d ON d.id=e.output_device_id WHERE e.id=$i", r => (r.GetString(0), (string?)r.GetString(1), (string?)r.GetString(2)), ("$i", endpointDbId)).FirstOrDefault();

    /// <summary>Plays a short chime in ONE room (the house stream is muted there while it plays) so the person can check that speaker.</summary>
    public string? TestSound(long zoneId)
    {
        var z = ZoneRow(zoneId); if (z == null) return "zone not found";
        var s = _host.Get(z.PlayerId);
        if (s == null)
        {
            // DLNA / Cast / AirPlay speakers are not player sessions: Devices shows them online via ExternalOnline,
            // but the test chime has to go to the live sink, not a CalCmd on a PC player.
            var extOn = ExternalOnline?.Invoke(z.PlayerId) == true;
            var extSt = ExternalState?.Invoke(z.PlayerId);
            if ((extOn || extSt is "standby" or "connected") && ExternalTestSound != null)
            {
                if (!z.Enabled) return $"{z.Name} is switched off - switch it on first.";
                if (!ExternalTestSound(z.PlayerId)) return $"{z.Name} is not connected right now.";
                Rooms.Note(z.PlayerId, "test sound requested"); return null;
            }
            return $"{z.Name} is not connected right now.";
        }
        if (!z.Enabled) return $"{z.Name} is switched off - switch it on first.";
        if (s.Outputs.FirstOrDefault(o => o.Active) == null) return $"{z.Name} has no speaker selected - choose an output for it first.";
        s.SendJson(MsgType.CalCmd, new CalCmd("test-tone", "test", _reg.Clock.NowUs + 800_000, -18, z.Name));
        Rooms.Note(z.PlayerId, "test sound requested"); return null;
    }

    public string? ZonePlayer(long zoneId) => ZoneRow(zoneId)?.PlayerId;
    /// <summary>0.8.0: the speaker has a zone_group_member row (it is in a playback zone, not Unassigned).</summary>
    public bool PlayerIsAssigned(string playerId)
    {
        var z = ZoneRow(playerId); return z != null && GroupOfSpeaker(z.Id) != null;
    }
    public bool SpeakerIsAssigned(long zoneId) => GroupOfSpeaker(zoneId) != null;

    public string? ZoneActiveDevice(long zoneId) { var s = ZonePlayer(zoneId) is string p ? _host.Get(p) : null; return s == null ? null : ActiveDeviceKey(s); }

    // ---------------- zones = optional groups of devices (0.0.3) ----------------
    public List<ZoneGroupDto> Groups()
    {
        var devs = _db.Query("SELECT id,player_id,enabled FROM zone", r => (Id: r.GetInt64(0), Player: r.GetString(1), On: r.GetInt32(2) != 0)).ToDictionary(x => x.Id);
        var mem = _db.Query("SELECT group_id,device_id FROM zone_group_member", r => (G: r.GetInt64(0), D: r.GetInt64(1))).ToLookup(x => x.G, x => x.D);
        var res = new List<ZoneGroupDto>(); var zref = ZoneReferenceMap(); var notes = RefNotes(); var outs = RefOuts(); var hoff = HouseOffsets();   // 0.6.8-#15
        var names = _db.Query("SELECT id,name FROM zone", r => (Id: r.GetInt64(0), N: r.GetString(1))).ToDictionary(x => x.Id, x => x.N);
        string? nameOf(long id) => names.TryGetValue(id, out var n) ? n : null;
        foreach (var g in _db.Query("SELECT id,name FROM zone_group ORDER BY sort,id", r => (Id: r.GetInt64(0), Name: r.GetString(1))))
        {
            var ids = mem[g.Id].Where(devs.ContainsKey).OrderBy(x => x).ToList();
            int online = ids.Count(i => _host.Get(devs[i].Player) != null), on = ids.Count(i => devs[i].On);
            // ACTIVE = exactly this group's devices are switched on (every other device is off)
            bool active = ids.Count > 0 && on == ids.Count && devs.Values.Count(d => d.On) == ids.Count;
            var vols = _db.Query("SELECT id,volume,muted FROM zone", r => (Id: r.GetInt64(0), V: r.GetDouble(1), M: r.GetInt32(2) != 0)).Where(x => ids.Contains(x.Id)).ToList();   // V = the speaker's own level
            var levelVols = vols.Where(x => !IsFixedBitPerfect(devs[x.Id].Player)).ToList();   // 0.8.1 HWMP-36: the zone slider ignores a fixed 100 % bit-perfect speaker (all of them: 100)
            long? rid = zref.TryGetValue(g.Id, out var rf) ? rf : null; notes.TryGetValue(g.Id, out var note);
            var rec = ZoneRefs.Recommend(ids.Select(RefCand));   // 0.7.1: best-ranked online speaker (with an offline reference: the next best)
            var flag = FlagOf(g.Id, ids, rid, note, nameOf, rec, outs);
            res.Add(new ZoneGroupDto(g.Id, g.Name, ids, ids.Count, online, on, active, (levelVols.Count == 0 && vols.Count > 0 ? 100 : ZoneVolume.Level(levelVols.Select(x => ZoneVolume.Relative(x.V, MaxOf(x.Id))).ToList())), vols.Count > 0 && vols.All(x => x.M),
                rid, note != null ? (flag?.Text ?? RefNoteText) : null, rec?.Id, rec == null ? null : ZoneRefs.Reason(rec), rec != null && ZoneRefs.Warn(rec), flag,
                hoff.GetValueOrDefault(g.Id), GroupCapOf(g.Id).Cap, GroupCapOf(g.Id).Locked));
        }
        return res;
    }

    /// <summary>0.3.2 F4 / Dec 15 2026: the zone slider. The zone level is a whole number; every member plays at zone x its own max / 100 (zone 100 = each speaker at its max,
    /// 50 = each at half of it). A speaker's max never limits or averages the zone level; only the ZONE's own cap does. Returns the new zone level.</summary>
    public (double? Level, string? Err) GroupVolume(long groupId, double target)
    {
        if (!double.IsFinite(target)) return (null, "volume must be a number");
        var g = Groups().FirstOrDefault(x => x.Id == groupId); if (g == null) return (null, "zone not found");
        return DevicesVolume(groupId, g.DeviceIds, target);
    }
    /// <summary>0.4.0: the zone slider for any set of devices (a zone, or the Jukebox zone with key -1): sets them together, each at zone x its own max / 100.</summary>
    public (double? Level, string? Err) DevicesVolume(long key, IEnumerable<long> deviceIds, double target)
    {
        if (!double.IsFinite(target)) return (null, "volume must be a number");
        var ids = deviceIds.ToArray(); if (ids.Length == 0) return (0, null);
        var vol = _db.Query("SELECT id,volume,player_id FROM zone", r => (Id: r.GetInt64(0), V: r.GetDouble(1), P: r.GetString(2))).ToList();
        var fixedBp = vol.Where(x => IsFixedBitPerfect(x.P)).Select(x => x.Id).ToHashSet();   // 0.8.1 HWMP-36: fixed 100 % bit-perfect speakers keep their saved level
        ids = ids.Where(i => !fixedBp.Contains(i)).ToArray(); if (ids.Length == 0) return (100, null);
        var volById = vol.ToDictionary(x => x.Id, x => x.V);
        var level = Math.Round(Math.Clamp(target, 0, key > 0 ? ZoneCeiling(key) : 100), MidpointRounding.AwayFromZero);   // whole number, never above the zone's own cap
        var real = ids.Select(i => ZoneVolume.Output(level, MaxOf(i))).ToArray();
        ZonesBatch(() => { for (int i = 0; i < ids.Length; i++) if (Math.Abs(real[i] - volById[ids[i]]) > 0.001) Patch(ids[i], null, real[i], null, null); return 0; });   // 0.8.1 HWMP-31: one "zones" event per move, not one per speaker
        return (ZoneVolume.Level(ids.Select(i => ZoneVolume.Relative(Math.Min(real[Array.IndexOf(ids, i)], EffectiveCap(i)), MaxOf(i))).ToList()), null);
    }
    /// <summary>0.3.2 F4: zone mute = every member muted / un-muted. 0.6.9 t1894: works like the master mute (MuteAll), scoped to the zone:
    /// Mute mutes every member that is not muted yet and remembers which ones IT muted; Unmute un-mutes exactly those, so a speaker the user had
    /// muted on its own before stays muted (its own toggle keeps working). Mixed zone (some members muted): the zone shows NOT muted and Mute
    /// mutes the rest. Unmute with no zone mute on record (every speaker was muted one by one) un-mutes every member. A zone mute that found
    /// every member already muted records an EMPTY list: its Unmute changes nothing (a linked set posts each zone; the other zone's record
    /// un-mutes what the press muted, and a speaker muted on its own stays muted).
    /// One "zones" event per press (ZonesBatch), not one per speaker.</summary>
    public string? GroupMute(long groupId, bool muted)
    {
        var g = Groups().FirstOrDefault(x => x.Id == groupId); if (g == null) return "zone not found";
        var key = $"zones.mutedByZone.{groupId}";
        HashSet<long>? Mine() { var v = _db.Setting(key); if (string.IsNullOrEmpty(v)) return null; try { return JsonSerializer.Deserialize<List<long>>(v)?.ToHashSet() ?? new(); } catch { return null; } }
        return ZonesBatch<string?>(() =>
        {
            var ms = Zones().Where(z => g.DeviceIds.Contains(z.Id)).ToList();
            if (muted)
            {
                var now = ms.Where(z => !z.Muted).Select(z => z.Id).ToList();
                _db.SetSetting(key, JsonSerializer.Serialize((Mine() ?? new()).Where(g.DeviceIds.Contains).Union(now).Distinct().ToList()));
                foreach (var id in now) Patch(id, null, null, true, null);
            }
            else
            {
                var mine = Mine(); var list = ms.Where(z => z.Muted && (mine == null || mine.Contains(z.Id))).ToList();
                _db.DeleteSetting(key);
                foreach (var z in list) Patch(z.Id, null, null, false, null);
            }
            return null;
        });
    }
    /// <summary>0.6.9 t1897: a zone's ON / OFF = every member switched on / off (same as each speaker's own PATCH), ONE "zones" event.</summary>
    public string? GroupEnable(long groupId, bool on)
    {
        var g = Groups().FirstOrDefault(x => x.Id == groupId); if (g == null) return "zone not found";
        return ZonesBatch<string?>(() => { foreach (var id in g.DeviceIds) Patch(id, null, null, null, on); return null; });
    }
    public void DevicesMute(IEnumerable<long> deviceIds, bool muted) => ZonesBatch(() => { foreach (var id in deviceIds) Patch(id, null, null, muted, null); return 0; });

    private static string? CheckName(ref string? name)
    {
        name = (name ?? "").Trim(); return name.Length is 0 or > 60 ? "a zone name must be 1-60 characters" : null;
    }

    public (long Id, string? Error) CreateGroup(string? name, IEnumerable<long>? devices)
    {
        var err = CheckName(ref name); if (err != null) return (0, err);
        if (Convert.ToInt32(_db.Scalar("SELECT COUNT(*) FROM zone_group WHERE name=$n COLLATE NOCASE", ("$n", name))) > 0) return (0, "there is already a zone with that name");
        var id = _db.Insert("INSERT INTO zone_group(name,sort,created_at) VALUES($n,(SELECT COALESCE(MAX(sort),0)+1 FROM zone_group),$t)", ("$n", name), ("$t", DateTimeOffset.UtcNow.ToString("O")));
        SetMembers(id, devices); Links?.Apply(); ExternalLayoutChanged?.Invoke(); _ev.Publish("zones"); return (id, null);   // 0.6.8 zone fix: its speakers leave Unassigned (silent) and play in it
    }

    private void SetMembers(long group, IEnumerable<long>? devices)
    {
        if (devices == null) return;
        _db.Exec("DELETE FROM zone_group_member WHERE group_id=$g", ("$g", group));
        foreach (var d in devices.Distinct())
            if (Convert.ToInt32(_db.Scalar("SELECT COUNT(*) FROM zone WHERE id=$i", ("$i", d))) > 0)
            {   // 0.4.2: a speaker belongs to exactly ONE zone: putting it here takes it out of any other zone (it moves)
                _db.Exec("DELETE FROM zone_group_member WHERE device_id=$d AND group_id<>$g", ("$d", d), ("$g", group));
                _db.Exec("INSERT OR IGNORE INTO zone_group_member(group_id,device_id) VALUES($g,$d)", ("$g", group), ("$d", d));
            }
    }

    public const string ModelKey = "zones.model", PreMigrationKey = "zones.premigration.v041";
    /// <summary>0.4.2: flatten the 0.4.1 overlapping zones (one speaker in several zones, "smaller zone wins") to one zone per speaker: a speaker stays in the SMALLEST zone it was in (tie: the first by order); speakers in no zone stay Unassigned. The old memberships and claims are saved in the setting <see cref="PreMigrationKey"/> first. Runs once; returns how many speakers were moved out of extra zones.</summary>
    public int MigrateSingleMembership()
    {
        if (_db.Setting(ModelKey) == "2") return 0;
        var rows = _db.Query("SELECT m.group_id,m.device_id,g.sort FROM zone_group_member m JOIN zone_group g ON g.id=m.group_id", r => (G: r.GetInt64(0), D: r.GetInt64(1), Sort: r.GetInt64(2))).ToList();
        var size = rows.GroupBy(x => x.G).ToDictionary(x => x.Key, x => x.Count()); int moved = 0;
        try { _db.SetSetting(PreMigrationKey, System.Text.Json.JsonSerializer.Serialize(new { members = rows.Select(x => new { group = x.G, device = x.D }), links = _db.Setting("zone.links"), claims = _db.Setting("zone.claims") })); } catch { }
        foreach (var dev in rows.GroupBy(x => x.D).Where(x => x.Count() > 1))
        {
            var keep = dev.OrderBy(x => size[x.G]).ThenBy(x => x.Sort).ThenBy(x => x.G).First().G;
            foreach (var x in dev.Where(x => x.G != keep)) { _db.Exec("DELETE FROM zone_group_member WHERE group_id=$g AND device_id=$d", ("$g", x.G), ("$d", x.D)); moved++; }
        }
        try { _db.DeleteSetting("zone.claims"); } catch { }
        _db.SetSetting(ModelKey, "2"); return moved;
    }

    // ---------------- Premium r5: first sound on a fresh install ----------------
    public const string FirstZoneKey = "premium.firstZone";
    /// <summary>Premium r5 (Trevor: "Wasn't able to get any audio to play at all in first build"). On a fresh install the first WavWiz Player speaker
    /// (the server PC's own player, normally) lands in a new "Everywhere" zone instead of the silent Unassigned tray, so Play works right away.
    /// Runs once per database; never when zones already exist, never for a browser tab speaker, and never again after the user deletes that zone.</summary>
    public string AutoFirstZone(string playerId, bool isWeb)
    {
        if (isWeb || _db.Setting(FirstZoneKey) != null) return "skipped";
        if (Convert.ToInt32(_db.Scalar("SELECT COUNT(*) FROM zone_group")) > 0) { _db.SetSetting(FirstZoneKey, "\"kept\""); return "kept"; }
        var id = _db.Scalar("SELECT id FROM zone WHERE player_id=$p", ("$p", playerId)); if (id == null) return "skipped";
        var (_, err) = CreateGroup(EverywhereName, new List<long> { Convert.ToInt64(id) });
        if (err != null) { _log?.Invoke("first zone: " + err); return "failed"; }
        _db.SetSetting(FirstZoneKey, "\"done\""); _log?.Invoke("zones: first speaker put in \"" + EverywhereName + "\" so it plays right away");
        return "created";
    }

    // ---------------- 0.6.8 zone fix: a real "Everywhere" zone instead of the hidden house fallback (0.7.1: upgrades only) ----------------
    public const string EverywhereKey = "zones.everywhere", EverywhereName = "Everywhere";
    /// <summary>
    /// 0.6.8 zone fix. A speaker in no zone is silent (ZoneLinks.Apply), so a house that used to play everything in the hidden house group needs a real
    /// zone. Runs once per database (setting <see cref="EverywhereKey"/>):
    /// <list type="bullet">
    /// <item>0.7.1 t2078u - fresh setup (no speakers, no zones): NO zone is made. Every new speaker starts in Unassigned and the user creates their
    ///   first zone in Devices (0.6.8-0.7.0 put the first speaker into an automatic "Everywhere" zone; a database still waiting for that first speaker,
    ///   "pending", is treated the same way and simply marked done);</item>
    /// <item>upgrade from before 0.6.8 of a house without any named zone (every speaker played in the hidden house group): "Everywhere" is created with
    ///   all of those speakers. It plays in the house group, so the music and queue carry on exactly as before;</item>
    /// <item>upgrade of a house that already has named zones: nothing changes. Existing zones (an "Everywhere" made by 0.6.8-0.7.0 too) are never touched.</item>
    /// </list>
    /// It also clears a reference speaker that 0.6.8-#15 picked by itself for a one-speaker zone (no speaker is REF until the user picks one).
    /// Returns what it did ("fresh", "created", "kept", "skipped") for the log and the tests.
    /// </summary>
    public string MigrateEverywhere()
    {
        var done = _db.Setting(EverywhereKey);
        if (done == "pending") { _db.SetSetting(EverywhereKey, "done"); return "skipped"; }   // 0.7.1: no longer waits to adopt a first speaker
        if (done == "done") return "skipped";
        DropAutoReferences();
        bool hasZones = Convert.ToInt32(_db.Scalar("SELECT COUNT(*) FROM zone_group")) > 0;
        if (hasZones) { _db.SetSetting(EverywhereKey, "done"); return "kept"; }
        var devs = _db.Query("SELECT id FROM zone ORDER BY sort,id", r => r.GetInt64(0));
        if (devs.Count == 0) { _db.SetSetting(EverywhereKey, "done"); return "fresh"; }
        var (_, err) = CreateGroup(EverywhereName, devs); if (err != null) { _log?.Invoke("everywhere zone: " + err); return "failed"; }
        _db.SetSetting(EverywhereKey, "done"); _log?.Invoke($"zones: created \"{EverywhereName}\" with {devs.Count} speaker(s) that played in the house group"); return "created";
    }
    /// <summary>0.6.8 zone fix: 0.6.8-#15 auto-picked the only speaker of a zone as its reference. Forget those picks once (a reference that is also the
    /// house reference the user chose is kept), so a lone speaker shows NO DELAY instead of REF until the user picks a reference.</summary>
    void DropAutoReferences()
    {
        lock (_refLock)
        {
            var stored = ZoneRefs.ParseMap(_db.Setting(ZoneRefs.MapKey)); if (stored == null || stored.Count == 0) return;
            var members = _db.Query("SELECT group_id,device_id FROM zone_group_member", r => (G: r.GetInt64(0), D: r.GetInt64(1))).ToLookup(x => x.G, x => x.D);
            long house = ReferenceZoneId; var keep = stored.Where(kv => !(members[kv.Key].Count() == 1 && members[kv.Key].First() == kv.Value && kv.Value != house)).ToDictionary(kv => kv.Key, kv => kv.Value);
            if (keep.Count != stored.Count) _db.SetSetting(ZoneRefs.MapKey, ZoneRefs.MapJson(keep));
        }
    }

    public string? UpdateGroup(long id, string? name, IEnumerable<long>? devices)
    {
        if (Convert.ToInt32(_db.Scalar("SELECT COUNT(*) FROM zone_group WHERE id=$i", ("$i", id))) == 0) return "zone not found";
        if (name != null)
        {
            var err = CheckName(ref name); if (err != null) return err;
            if (Convert.ToInt32(_db.Scalar("SELECT COUNT(*) FROM zone_group WHERE name=$n COLLATE NOCASE AND id<>$i", ("$n", name), ("$i", id))) > 0) return "there is already a zone with that name";
            _db.Exec("UPDATE zone_group SET name=$n WHERE id=$i", ("$n", name), ("$i", id));
        }
        SetMembers(id, devices); Links?.Apply(); ExternalLayoutChanged?.Invoke(); _ev.Publish("zones"); return null;
    }

    /// <summary>Removes a zone (the group and its membership list). The devices stay; they move to Unassigned and go silent.
    /// 0.6.8 zone fix: the zone's music goes with it. Its own playback group is dropped (stopped, queue forgotten) by ZoneLinks.Apply; when it played in
    /// the house group and no other zone does any more, the house group is stopped and emptied too - nothing keeps playing for a zone that is gone, and
    /// no queue is left behind under its old name.</summary>
    public string? DeleteGroup(long id)
    {
        var g = Groups().FirstOrDefault(x => x.Id == id); if (g == null) return "zone not found";
        var pid = Links?.PlaybackId(id) ?? Conductor.DefaultGroupId;
        _db.Exec("DELETE FROM zone_group_member WHERE group_id=$g", ("$g", id)); _db.Exec("DELETE FROM zone_group WHERE id=$g", ("$g", id)); Links?.Forget(id); ExternalLayoutChanged?.Invoke();
        { var ho = HouseOffsets(); if (ho.Remove(id)) SaveHouseOffsets(ho); RepushDelays(); }   // 0.7.1: its speakers lose the zone's offset
        bool houseUsed = Links?.ZoneList().Any(z => Links.PlaybackId(z.Id) == Conductor.DefaultGroupId) ?? false;
        if (pid == Conductor.DefaultGroupId && !houseUsed) _reg.Default.Clear();
        else if (Links?.ZoneList().Any(z => Links.PlaybackId(z.Id) == pid) == false) _reg.Get(pid)?.Stop();   // a group only this zone used (Prune normally drops it already)
        _ev.Publish("zones"); return null;
    }

    /// <summary>Plays here: switches on every device of this zone and switches the others off.</summary>
    public string? ActivateGroup(long id)
    {
        var g = Groups().FirstOrDefault(x => x.Id == id); if (g == null) return "zone not found";
        if (g.DeviceIds.Count == 0) return "this zone has no devices yet - add some first";
        foreach (var z in Zones()) Patch(z.Id, null, null, null, g.DeviceIds.Contains(z.Id));
        return null;
    }

    /// <summary>Forget a device: the server stops trusting it (token revoked, open connection closed with "unauthorized" so a still-running player shows "not paired") and it leaves every list and zone.</summary>
    public string? RemovePlayer(string playerId) { RemovePlayerRows(playerId); _ev.Publish("zones"); return null; }

    /// <summary>
    /// 0.2.3 U11: revoking a token takes everything that token owns off the device list at once. Before, only a PLAYER token (player_id set) was handled and
    /// only with ?removeFromList=1; revoking a paired phone/browser (a Control token, player_id null) left its "web-…" speakers (player.owner_token_id) in
    /// every list, still connected and still playing, because a speaker connection is only authorized when it opens. Now: every speaker owned by the token
    /// (by owner_token_id or by a live session it opened) is removed and its connection closed with "unauthorized"; the token's own player is removed too
    /// when <paramref name="removePlayer"/> (else it is signed out and stays listed as offline, as before). One "zones" event tells every open page.
    /// The caller revokes the token first, so a reconnect is refused and the device has to pair again.
    /// </summary>
    public IReadOnlyList<string> RemoveOwnedBy(long tokenId, string? tokenPlayerId, bool removePlayer)
    {
        var ids = _db.Query("SELECT id FROM player WHERE owner_token_id=$t", r => r.GetString(0), ("$t", tokenId)).ToList();
        foreach (var s in _host.Sessions) if (s.OwnerTokenId == tokenId && !ids.Contains(s.Id)) ids.Add(s.Id);
        if (tokenPlayerId != null && removePlayer && !ids.Contains(tokenPlayerId)) ids.Add(tokenPlayerId);
        foreach (var id in ids) RemovePlayerRows(id);
        if (tokenPlayerId != null && !removePlayer) _host.Get(tokenPlayerId)?.CloseUnauthorized();
        _ev.Publish("zones"); return ids;
    }

    private void RemovePlayerRows(string playerId)
    {
        try { ExternalRemoved?.Invoke(playerId); } catch (Exception e) { _log?.Invoke("remove external " + playerId + ": " + e.Message); }
        foreach (var zid in _db.Query("SELECT id FROM zone WHERE player_id=$p", r => r.GetInt64(0), ("$p", playerId))) _db.Exec("DELETE FROM zone_group_member WHERE device_id=$d", ("$d", zid));
        _db.Exec("UPDATE api_token SET revoked=1 WHERE player_id=$p", ("$p", playerId));
        _host.Get(playerId)?.CloseUnauthorized();
        _reg.Forget(playerId);
        _db.Exec("DELETE FROM zone WHERE player_id=$p", ("$p", playerId));
        _db.Exec("UPDATE api_token SET revoked=1 WHERE player_id=$p", ("$p", playerId));
        _db.Exec("DELETE FROM output_endpoint WHERE player_id=$p", ("$p", playerId));
        _db.Exec("DELETE FROM player WHERE id=$p", ("$p", playerId)); Rooms.Forget(playerId); _lastHealth.Remove(playerId);
        try { SpeakerForgotten?.Invoke(); } catch (Exception e) { _log?.Invoke("speaker forgotten " + playerId + ": " + e.Message); }
    }
}
