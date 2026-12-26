using System.Diagnostics;
using System.Net;
using System.Net.Sockets;
using WavWiz.Core;
namespace WavWiz.Server.Api;

public sealed record DiagCheck(string Id, string Title, string Status, string Detail, string? Fix);

/// <summary>
/// Diagnostics (0.0.2): every check says ok / warn / fail / unknown and, when it is not ok, what to do about it in plain English.
/// "unknown" is used when a check could not run (for example the firewall query on a non-Windows host); it is never reported as ok.
/// </summary>
public static class DiagnosticsApi
{
    /// <summary>0.8.0: a missing receiver helper - the Windows installer (antivirus may have blocked it), or on Linux the 0.8.0+ tarball / .deb / Docker image, which carry them.</summary>
    public static string ReinstallHint => WavWiz.Server.Receivers.HelperHints.AntivirusFix(OperatingSystem.IsWindows());
    public const string FirewallRule = "WavWiz Server (web, audio, clock)";
    public const string AirPlayPtpFirewallRule = "WavWiz AirPlay speakers (PTP)";

    public static void Map(RouteGroupBuilder g, Services s)
    {
        g.MapGet("/diagnostics", async () => Results.Json(await Run(s))).Req(Role.Control);
        // Devices cards on Settings > This server > Diagnostics: each speaker with its type, status, IP address and the one action an admin can take
        // (Revoke for a speaker that signs in with a paired token, Forget for AirPlay / Cast / DLNA speakers and leftovers with no token). Admin only.
        g.MapGet("/diagnostics/devices", () => Results.Json(DeviceCards(s))).Req(Role.Admin);

        g.MapGet("/checklist", (bool? fresh) => Results.Json(Checklist(s, fresh == true))).Req(Role.View);   // F273: ?fresh=true = Check again (re-reads the network type)
    }

    static string? NormIp(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;
        raw = raw.Trim();
        return IPAddress.TryParse(raw, out var a) ? AuthService.ClientIp(a) : raw;
    }

    internal static List<object> DeviceCards(Services s)
    {
        var zones = s.Zones.Zones();
        var machine = s.Db.Query("SELECT id,machine_name FROM player", r => (Id: r.GetString(0), M: r.IsDBNull(1) ? null : r.GetString(1))).ToDictionary(x => x.Id, x => x.M);
        var owners = s.Db.Query("SELECT id,owner_token_id FROM player WHERE owner_token_id IS NOT NULL", r => (Id: r.GetString(0), T: r.GetInt64(1))).ToDictionary(x => x.Id, x => x.T);
        var toks = s.Db.Query("SELECT id,name,player_id,last_ip FROM api_token WHERE revoked=0 ORDER BY id", r => (Id: r.GetInt64(0), Name: r.GetString(1), Player: r.IsDBNull(2) ? null : r.GetString(2), Ip: r.IsDBNull(3) ? null : r.GetString(3))).ToList();
        var byId = toks.ToDictionary(t => t.Id);
        var list = new List<object>();
        foreach (var z in zones)
        {
            var pid = z.PlayerId;
            bool ext = pid.StartsWith("airplay:", StringComparison.Ordinal) || pid.StartsWith("cast:", StringComparison.Ordinal) || pid.StartsWith("dlna:", StringComparison.Ordinal);
            string type = ext ? (pid.StartsWith("airplay:") ? "AirPlay" : pid.StartsWith("cast:") ? "Cast" : "DLNA") : z.IsWeb ? "Browser" : "WavWiz Player";
            // the paired token this speaker signs in with: a player's own token (api_token.player_id), else the browser session that opened a browser speaker (player.owner_token_id)
            var own = toks.LastOrDefault(t => t.Player == pid);
            long? ownerId = owners.TryGetValue(pid, out var o) && byId.ContainsKey(o) ? o : null;
            var tok = own.Id != 0 ? own : ownerId != null ? byId[ownerId.Value] : default;
            bool hasTok = tok.Id != 0;
            // IP: live connection, else the address remembered for an offline browser speaker, else the address saved with an AirPlay / Cast / DLNA speaker,
            // else the last address the paired token was used from
            string? ip = NormIp(z.RemoteIp);
            if (ip == null && z.IsWeb) ip = NormIp(s.Zones.LastWebIp(pid));
            if (ip == null && ext && machine.GetValueOrDefault(pid) is { } m)
            {
                var sp = m.IndexOf(' ');
                if (sp > 0) ip = NormIp(m[(sp + 1)..]);
            }
            if (ip == null && hasTok) ip = NormIp(tok.Ip);
            string? action = ext ? "forget" : hasTok ? "revoke" : "forget";
            list.Add(new { zoneId = z.Id, playerId = pid, name = z.Name, type, connected = z.Connected, state = z.Room?.State ?? (z.Connected ? "online" : "offline"), externalState = z.ExternalState,
                ip, action, tokenId = action == "revoke" ? tok.Id : (long?)null, tokenName = action == "revoke" ? tok.Name : null, isWeb = z.IsWeb });
        }
        return list;
    }

    /// <summary>F273: the "phone-open" step is done once any other device on the home network has opened WavWiz (setting, stored once).</summary>
    public const string LanClientSeenKey = "ui.lanClientSeen";
    /// <summary>F274 3.3 copy: why a phone would want the secure connection.</summary>
    public const string SecureWhy = "Only needed to use your phone's microphone: calibrating speakers, Announce and Check with phone. Everything else already works.";
    /// <summary>F273, pure: does this request prove another LAN device reached the server? Not loopback, not this PC's own address.</summary>
    public static bool IsOtherLanClient(System.Net.IPAddress? ip, Func<System.Net.IPAddress, bool> isThisMachine)
    {
        if (ip == null) return false;
        if (ip.IsIPv4MappedToIPv6) ip = ip.MapToIPv4();
        return !System.Net.IPAddress.IsLoopback(ip) && !ip.Equals(System.Net.IPAddress.Any) && !isThisMachine(ip);
    }
    /// <summary>F273: the request middleware calls this; one DB write the first time, then a cached flag (no per-request work).</summary>
    public static void NoteClient(Services s, System.Net.IPAddress? ip)
    {
        if (s.LanClientSeen ??= s.Db.Setting(LanClientSeenKey) == "true") return;
        if (!IsOtherLanClient(ip, AuthService.IsThisMachine)) return;
        s.LanClientSeen = true; try { s.Db.SetSetting(LanClientSeenKey, "true"); } catch { s.LanClientSeen = null; }
    }
    /// <summary>F273 3.4: the "Check your network" step (Windows only; Linux/Docker: null = no step). done = the deciding adapter is Private.</summary>
    public static object? NetworkItem(Services s, bool fresh)
    {
        if (!Net.NetworkHelper.IsWindows) return null;
        Net.NetworkHelper.NetState n; try { n = Net.NetworkHelper.Check(s.Cfg, fresh).Net ?? Net.NetworkHelper.StateOf(null); } catch { n = Net.NetworkHelper.StateOf(null); }
        string detail = n.State switch
        {
            "private" => $"Your network \"{n.Network}\" is Private. Phones can connect.",
            "public" => $"Your network \"{n.Network}\" is set to Public, so phones and other devices can't find WavWiz.",
            "domain" => "This PC is on a work (domain) network, so phones may not find WavWiz. Ask whoever manages this PC.",
            _ => "Couldn't check your network type. If your phone can't connect, make sure Windows has it set to Private.",
        };
        // required only when the person can act on it (Public -> Private); Domain / unknown never count as "to go"
        return new { id = "network", title = "Check your network", done = n.State == "private", detail, action = (string?)null, required = n.State is "private" or "public",
            state = n.State, network = n.Network, kind = n.Kind, settingsUri = n.SettingsUri };
    }

    public static object Checklist(Services s, bool fresh = false)
    {
        int roots = Convert.ToInt32(s.Db.Scalar("SELECT COUNT(*) FROM library_root WHERE enabled=1"));
        int tracks = s.Library.TrackCount();
        int players = Convert.ToInt32(s.Db.Scalar("SELECT COUNT(*) FROM player WHERE revoked=0 AND token_hash IS NOT NULL AND id NOT LIKE 'web-%'"));
        int cals = Convert.ToInt32(s.Db.Scalar("SELECT COUNT(*) FROM calibration WHERE is_current=1"));
        bool dismissed = s.Db.Setting("ui.checklistDismissed") == "true";
        int speakers = s.Zones.Zones().Count(z => z.Connected);
        bool firstSound = s.Db.Setting("ui.firstSound") == "true";
        bool lanSeen = s.LanClientSeen ??= s.Db.Setting(LanClientSeenKey) == "true";
        var trusted = Tls.PhoneTrust.List(s.Db);   // F274
        var items = new List<object>
        {
            new { id = "phone-open", title = "Open it on your phone", done = lanSeen, detail = lanSeen ? "A phone or another device has opened WavWiz." : "Scan the QR code with your phone's camera, or type the address in its browser.", action = (string?)null, required = false },   // F273
            new { id = "server", title = "WavWiz server is running", done = true, detail = $"Version {WavWizInfo.Version}, listening on {s.Cfg.BindAddress}.", action = (string?)null, required = true },
            new { id = "library", title = "Add your music folder", done = roots > 0 && tracks > 0, detail = roots == 0 ? "No folder yet. Open Settings > Library and add the folder that holds your music." : tracks == 0 ? (s.Scanning ? "Scanning now - this can take a few minutes the first time." : "The folder has no songs WavWiz can read yet. Run a rescan in Settings > Library.") : $"{tracks:N0} songs found.", action = "settings:library", required = true },
            // 0.2.0 item 24: "a speaker shows up in Devices" - any connected Player OR browser speaker (every browser now joins by itself)
            new { id = "speaker", title = "Check that a speaker shows up in Devices", done = speakers > 0, detail = speakers > 0 ? $"{speakers} speaker(s) online now{(players > 0 ? $", {players} PC player(s) paired" : "")}." : "This browser joins as a speaker by itself (tap once to allow sound). For a PC with speakers, open WavWiz Player there and type the 6-digit code from Settings > Devices > Pair a phone or a PC player (or press Connect and approve it here).", action = "devices", required = true },
            new { id = "test", title = "Play a test song or test sound", done = firstSound, detail = firstSound ? "Sound has gone out to your speakers." : "Pick any song in the Library, or use Test sound on a speaker in Devices.", action = "library", required = true },
            new { id = "calibrate", title = "Calibrate your speakers (optional)", done = cals > 0, detail = cals > 0 ? "At least one speaker has a measured delay." : "Open Devices, pick a speaker and choose Calibrate. Until then the delay is shown as unknown, never zero.", action = "devices", required = false },
            new { id = "phone", title = "Make your phone secure (optional)", done = trusted.Count > 0, detail = trusted.Count > 0 ? Tls.PhoneTrust.Label(trusted) : SecureWhy, action = "settings:phone", required = false, devices = trusted.Select(t => new { name = t.Name, lastSeen = t.LastSeen }).ToArray() },   // F274 3.3: done only when a phone reported Secure ✓
        };
        if (NetworkItem(s, fresh) is { } net) items.Insert(0, net);   // F273: step 1 everywhere
        var req = items.Cast<dynamic>().Where(i => i.required).ToList();
        return new { items, done = req.All(i => (bool)i.done), dismissed, remaining = req.Count(i => !(bool)i.done) };
    }

    public static async Task<object> Run(Services s)
    {
        var checks = new List<DiagCheck>();
        checks.Add(new("server", "WavWiz server", "ok", $"Version {WavWizInfo.Version}, up {FormatSpan(DateTime.UtcNow - s.Started)}.", null));

        // --- address ---
        bool bindOk = IPAddress.TryParse(s.Cfg.BindAddress, out var bind);
        if (!bindOk) checks.Add(new("address", "Network address", "fail", $"'{s.Cfg.BindAddress}' is not a valid address.", "Open server.json and set bindAddress to this PC's home-network address, then restart the WavWiz service."));
        else if ((bind!.Equals(IPAddress.Any) || bind.Equals(IPAddress.IPv6Any)) && s.Cfg.AllowAllInterfaces) checks.Add(new("address", "Network address", "ok", $"Listening on all interfaces ({bind}); only home-network traffic is accepted.", null));     // F166: Docker / Linux default
        else if (IPAddress.IsLoopback(bind!)) checks.Add(new("address", "Network address", "warn", "WavWiz only listens on this PC (127.0.0.1). Other PCs and phones cannot reach it.", "Set bindAddress in server.json to this PC's home-network address (for example 192.168.1.10) and restart the WavWiz service, or run the installer's repair."));
        else if (!AuthService.IsPrivateSource(bind, s.Cfg.ExtraAllowedSubnets)) checks.Add(new("address", "Network address", "warn", $"{bind} is not a home-network (private) address.", "WavWiz only accepts local-network traffic. Check that the PC is on your home router."));
        else checks.Add(new("address", "Network address", "ok", $"Listening on {bind} (home network only).", null));

        // --- ports (TCP self-connect, UDP bound) ---
        if (bindOk)
        {
            // 0.6.8-#7: a wildcard bind (0.0.0.0 / ::) is probed on a real address of the server PC, not 0.0.0.0 (Windows refuses that) or a vague "this PC"
            var probe = ProbeAddress(bind!); var where = $"{ServerLabel(s)} ({probe})";
            foreach (var (id, name, port) in new[] { ("http", "Web page (HTTP)", s.Cfg.HttpPort), ("https", "Secure web page (HTTPS)", s.Cfg.HttpsPort), ("audio", "Audio port", s.Audio.Port) })
            {
                if (port == 0) continue;
                var ok = await TcpOpen(probe, port);
                checks.Add(new($"port-{id}", name, ok ? "ok" : "fail", ok ? $"TCP {port} accepts connections on the server, {where}." : $"TCP {port} did not answer on the server, {where}.", ok ? null : "Another program may be using the port. Restart the WavWiz service; if it persists, change the port in server.json."));
            }
            checks.Add(new("port-clock", "Clock port", s.Clock.Port > 0 ? "ok" : "fail", s.Clock.Port > 0 ? $"UDP {s.Clock.Port} is open for time sync." : "The clock port could not be opened.", s.Clock.Port > 0 ? null : "Restart the WavWiz service. Without the clock, speakers cannot stay in sync."));
        }
        checks.Add(s.Discovery is { UdpPort: > 0 } d
            ? new DiagCheck("discovery", "Automatic finding of the server", d.Problem == null ? "ok" : "warn", d.Problem == null ? $"UDP {d.UdpPort} answers 'where is WavWiz?'; mDNS (Bonjour) is {(d.MdnsActive ? "on" : "off")}." : d.Problem, d.Problem == null ? null : "Players can still connect if you type the PC's address once.")
            : new DiagCheck("discovery", "Automatic finding of the server", s.Cfg.Discovery ? "warn" : "ok", s.Cfg.Discovery ? "Discovery could not start." : "Switched off in server.json (discovery: false).", s.Cfg.Discovery ? "Players can still connect if you type the PC's address once." : null));

        // --- 0.1.1: AirPlay / Spotify Connect receivers ---
        var win = OperatingSystem.IsWindows();
        var baseDir = AppContext.BaseDirectory;
        if (s.AirPlay is { } ap)
        {
            var apPath = ap.ExePath;
            if (!s.Cfg.AirPlay) checks.Add(new DiagCheck("airplay", "AirPlay speaker", "ok", "Switched off in server.json (airPlay: false).", null));
            else if (!ap.HouseEnabled) checks.Add(new DiagCheck("airplay", "AirPlay speaker", "ok", "Switched off in Settings > Devices & zones (AirPlay switch).", null));   // HWMP-156
            else if (!ap.Installed) checks.Add(new DiagCheck("airplay", "AirPlay speaker", "warn", WavWiz.Server.Receivers.HelperHints.MissingDetail("The AirPlay receiver", apPath), ReinstallHint));
            else if (!ap.Running && s.ZoneRecv is { HouseAllowed: false }) checks.Add(new DiagCheck("airplay", "AirPlay speaker", "ok", $"\"{Receivers.AirPlayReceiver.Name}\" is hidden on phones until a connected speaker is checked onto a queue.", null));   // 0.7.1 t2078u
            else if (ap.Running && ap.Ready) checks.Add(new DiagCheck("airplay", "AirPlay speaker", "ok", $"\"{Receivers.AirPlayReceiver.Name}\" is listening on TCP {s.Cfg.AirPlayPort}{(ap.InSession ? " and is playing from a phone or Mac" + (ap.Title != null ? $" ({ap.Title})" : "") : "")}; mDNS (Bonjour) is {(s.Discovery?.MdnsActive == true ? "on" : "off")}.", s.Discovery?.MdnsActive == true ? null : "Without mDNS iPhones cannot see the speaker; check that UDP 5353 is allowed on the private network."));
            else if (WavWiz.Server.Receivers.HelperHints.LooksBlocked(ap.LastError)) checks.Add(new DiagCheck("airplay", "AirPlay speaker", "fail", WavWiz.Server.Receivers.HelperHints.BlockedDetail(apPath, ap.LastError), ReinstallHint));
            else checks.Add(new DiagCheck("airplay", "AirPlay speaker", "fail", "The AirPlay receiver is not running" + (ap.LastError != null ? $" ({ap.LastError})" : "") + ".", $"Another program may be using TCP {s.Cfg.AirPlayPort}. Restart the WavWiz service."));
        }
        if (s.Spotify is { } sp)
        {
            var spPath = sp.ExePath;
            if (!sp.Enabled) checks.Add(new DiagCheck("spotify", "Spotify Connect", "ok", "Off (optional add-on; turn it on in Settings > Network).", null));
            else if (!sp.Installed) checks.Add(new DiagCheck("spotify", "Spotify Connect", "warn", WavWiz.Server.Receivers.HelperHints.MissingDetail("librespot", spPath), ReinstallHint));
            else if (!sp.Running && s.ZoneRecv is { HouseAllowed: false }) checks.Add(new DiagCheck("spotify", "Spotify Connect", "ok", $"\"{Receivers.SpotifyReceiver.Name}\" is hidden in the Spotify app until a connected speaker is checked onto a queue.", null));   // 0.7.1 t2078u
            else if (sp.Running) checks.Add(new DiagCheck("spotify", "Spotify Connect", "ok", $"\"{Receivers.SpotifyReceiver.Name}\" is available in the Spotify app on this network (zeroconf TCP {s.Cfg.SpotifyPort}{(sp.ZeroconfFallback ? ", advertised by WavWiz" : "")}){(sp.SessionActive ? "; playing" + (sp.Title != null ? $" {sp.Title}" : "") : "")}. Requires Spotify Premium.", null));
            else if (WavWiz.Server.Receivers.HelperHints.LooksBlocked(sp.LastError)) checks.Add(new DiagCheck("spotify", "Spotify Connect", "fail", WavWiz.Server.Receivers.HelperHints.BlockedDetail(spPath, sp.LastError), ReinstallHint));
            else checks.Add(new DiagCheck("spotify", "Spotify Connect", "fail", "librespot is not running" + (sp.LastError != null ? $" ({sp.LastError})" : "") + ".", "Turn Spotify Connect off and on again, or restart the WavWiz service."));
            if (sp.Enabled && !sp.HookInstalled)
                checks.Add(new DiagCheck("spotify-hook", "Spotify track titles", "warn", WavWiz.Server.Receivers.HelperHints.MissingDetail("wavwiz-hook", sp.HookPath), ReinstallHint));
        }

        // --- firewall (Windows only, best effort) ---
        checks.Add(await Firewall());
        if (s.Cfg.AirPlay2Experimental && OperatingSystem.IsWindows())
            checks.Add(await AirPlayPtpFirewall());

        // --- certificate ---
        if (!s.Ca.Enabled) checks.Add(new("tls", "Secure connection for phones", s.TlsAutoError != null ? "warn" : "unknown", s.TlsAutoError != null ? $"Couldn't be set up: {s.TlsAutoError}. Music works. Phones need it only for the microphone." : "Off. Music works. Phones need it only for the microphone.", "Settings > Devices > Phone & HTTPS > Set up secure connection."));
        else
        {
            var exp = s.Ca.ServerCertExpires; var days = exp == null ? (double?)null : (exp.Value - DateTimeOffset.UtcNow).TotalDays;
            checks.Add(new("tls", "Secure connection for phones", days is null ? "warn" : days < 0 ? "fail" : days < 30 ? "warn" : "ok",
                days is null ? "The server certificate could not be read." : days < 0 ? "The server certificate has expired." : $"On, renews by itself (valid {days:0} more days).",
                days is null or < 30 ? "Settings > Devices > Phone & HTTPS > Set up secure connection again (this keeps the phone's trusted profile)." : null));
            var tr = Tls.PhoneTrust.List(s.Db);   // F274 3.5: phones report Secure ✓ themselves
            checks.Add(new("tls-phone", "Phones with a secure connection", tr.Count > 0 ? "ok" : "unknown", tr.Count > 0 ? Tls.PhoneTrust.Label(tr) : "No phone has reported a secure connection yet.", tr.Count > 0 ? null : "On the phone scan the Make your phone secure QR code (Getting started or Settings > Devices > Phone & HTTPS)."));
        }

        // --- ffmpeg ---
        var ff = File.Exists(s.FfmpegPath) || s.FfmpegPath == "ffmpeg";
        if (!OperatingSystem.IsWindows())
        {
            // F166: Linux/Docker checks
            bool dataOk; try { var t = Path.Combine(s.Cfg.DataDir, ".write-test"); File.WriteAllText(t, "x"); File.Delete(t); dataOk = true; } catch { dataOk = false; }
            checks.Add(new("data-dir", "Data folder", dataOk ? "ok" : "fail", dataOk ? $"{s.Cfg.DataDir} is writable." : $"{s.Cfg.DataDir} is not writable.", dataOk ? null : "Docker: mount a writable volume at /data owned by the container user (uid 10001). Linux: chown the data folder to the service user."));
            if (Directory.Exists("/music"))
            {
                bool musicOk; try { musicOk = Directory.EnumerateFileSystemEntries("/music").Take(1).Any() || true; } catch { musicOk = false; }
                checks.Add(new("music-mount", "Music folder (/music)", musicOk ? "ok" : "fail", musicOk ? "/music is readable. Add it under Settings > Library if it is not listed yet." : "/music exists but cannot be read.", musicOk ? null : "Check the bind mount and its permissions (read access for uid 10001)."));
            }
            checks.Add(new("platform", "Linux server", "ok", "Headless Linux server. CD ripping is Windows-only; the AirPlay receiver (AirPlay 1) and Spotify Connect run from the receivers folder (included from 0.8.0).", null));
            // 0.7.0: this machine's own speakers (ALSA)
            var la = s.LocalAudio; var laOuts = la?.Outputs.List() ?? Array.Empty<WavWiz.Core.Protocol.OutputInfo>();
            bool laOff = la == null && (Host.LocalAudioHost.LastDecision ?? "").Contains("switched off");
            checks.Add(new("local-audio", "This machine's speakers (ALSA)", laOff ? "ok" : la == null ? "warn" : laOuts.Count == 0 ? "warn" : la.Client.State.Connected ? "ok" : "warn",
                la == null ? (Host.LocalAudioHost.LastDecision ?? "Local audio output is not running.")
                           : laOuts.Count == 0 ? "No ALSA playback devices were found." : $"{(la.Client.State.Connected ? "Connected" : "Connecting")}; outputs: {string.Join(", ", laOuts.Select(o => $"{o.Name} ({o.Kind})"))}.",
                laOff ? null : la == null ? "Docker: run with --device /dev/snd and --group-add audio (or the host's audio group id). Linux service: the wavwiz user must be in the 'audio' group (install.sh does this)." : laOuts.Count == 0 ? "Check `aplay -l` on this machine and that the wavwiz user is in the 'audio' group." : null));
        }
        var ffPath = string.IsNullOrWhiteSpace(s.FfmpegPath) || s.FfmpegPath == "ffmpeg" ? WavWiz.Server.Receivers.HelperHints.FfmpegDefaultPath(baseDir, win) : s.FfmpegPath;
        checks.Add(new("ffmpeg", "Audio decoder (ffmpeg)", ff ? "ok" : "fail", ff ? s.FfmpegPath : WavWiz.Server.Receivers.HelperHints.MissingDetail("ffmpeg", ffPath), ff ? null : WavWiz.Server.Receivers.HelperHints.FfmpegFix(win)));
        // 0.8.0 t2309u: optional CD helper (Windows only in practice)
        if (win)
        {
            var cdda = WavWiz.Server.Receivers.HelperHints.CddaDefaultPath(baseDir, true);
            if (!File.Exists(cdda))
                checks.Add(new("cdda", "CD ripper helper", "warn", WavWiz.Server.Receivers.HelperHints.MissingDetail("wavwiz-cdda", cdda), WavWiz.Server.Receivers.HelperHints.CddaFix(true)));
        }


        // --- 0.7.0 item 3: the service account (Local Service on new installs) must read the music folders and write CD rips ---
        if (OperatingSystem.IsWindows())
        {
            try
            {
                var paths = s.Db.Query("SELECT path FROM library_root WHERE enabled=1 ORDER BY id", r => r.GetString(0));
                string who = System.Security.Principal.WindowsIdentity.GetCurrent().Name;
                checks.Add(Host.ServiceAccess.Check(who, Microsoft.Extensions.Hosting.WindowsServices.WindowsServiceHelpers.IsWindowsService(), Host.ServiceAccess.ProbeAll(paths)));
            }
            catch (Exception e) { checks.Add(new("service-access", "Service account folder access", "unknown", "Could not check: " + e.Message, null)); }
        }

        // --- library ---
        int tracks = s.Library.TrackCount(); int roots = Convert.ToInt32(s.Db.Scalar("SELECT COUNT(*) FROM library_root WHERE enabled=1"));
        var lastErr = s.Db.Query("SELECT path,last_error FROM library_root WHERE last_error IS NOT NULL AND last_error<>''", r => r.GetString(0) + ": " + r.GetString(1));
        checks.Add(new("library", "Music library", roots == 0 ? "warn" : lastErr.Count > 0 ? "warn" : tracks == 0 ? "warn" : "ok",
            roots == 0 ? "No music folder added." : lastErr.Count > 0 ? string.Join("; ", lastErr.Take(3)) : $"{tracks:N0} songs in {roots} folder(s).",
            roots == 0 ? "Settings > Library > Add folder." : lastErr.Count > 0 ? "The WavWiz service runs as a limited account (LocalService). Network shares need permission for that account - save the share's login under Settings > Library > Network share logins (NAS)." : tracks == 0 ? "Run a rescan." : null));

        // --- 0.1.3 network / bind address ---
        try
        {
            var nr = Net.NetworkHelper.Check(s.Cfg);
            var mine = nr.Adapters.FirstOrDefault(a => a.IsBind);
            checks.Add(new("network", "Network address", nr.Status, nr.Problems.Count > 0 ? string.Join(" ", nr.Problems) : $"Listening on {nr.Bind}" + (mine != null ? $" ({mine.Kind}, {(mine.Profile == "Unknown" ? "network type not reported" : mine.Profile + " network")})." : "."),
                nr.Fixes.Count > 0 ? string.Join(" ", nr.Fixes) + " (See Network below.)" : null));
        }
        catch (Exception e) { checks.Add(new("network", "Network address", "unknown", "Could not read the network adapters: " + e.Message, null)); }

        // --- devices ---
        var zones = s.Zones.Zones(); var devices = new List<object>();
        foreach (var z in zones)
        {
            var ev = s.Zones.Rooms.Events(z.PlayerId).Take(12).Select(e => new { at = e.At.ToLocalTime().ToString("yyyy-MM-dd HH:mm:ss"), kind = e.Kind, text = e.Text }).ToList();
            var st = z.Room;
            devices.Add(new { zoneId = z.Id, name = z.Name, playerId = z.PlayerId, isWeb = z.IsWeb, state = st?.State ?? "offline", text = st?.Text, detail = st?.Detail, link = z.Link, remoteIp = z.RemoteIp, drops = st?.Drops ?? 0, reconnects = st?.Reconnects ?? 0, underrunEvents = st?.UnderrunEvents ?? 0, syncErrorMs = z.SyncErrorMs, bufferMs = z.BufferMs, events = ev });
            if (z.Link is "wifi" && !z.IsWeb && (st?.Drops ?? 0) > 0)
                checks.Add(new($"device-{z.Id}", $"Device: {z.Name}", "warn", $"Connected over Wi-Fi and has dropped {st!.Drops} time(s) since the server started.", "Wi-Fi is the usual cause of dropouts. Plug this PC into the router with a network cable, or move it closer to the access point; WavWiz keeps a larger buffer on Wi-Fi to ride out short gaps."));
            else if (st is { State: "dropped" or "reconnecting" or "offline" } && z.Enabled)
                checks.Add(new($"device-{z.Id}", $"Device: {z.Name}", st.State == "offline" ? "warn" : "fail", st.Text ?? st.State, "Check that the PC is on and WavWiz Player is running (tray icon). WavWiz reconnects by itself as soon as the network is back."));
            else if (z.Link != null) checks.Add(new($"device-{z.Id}", $"Device: {z.Name}", "ok", $"{st?.Text ?? "Connected"} ({z.Link}).", null));
        }
        // --- clock/sync ---
        var syncs = zones.Where(z => z.Connected && z.SyncErrorMs.HasValue).ToList();
        if (syncs.Count == 0) checks.Add(new("sync", "Speaker sync", "unknown", "No player has reported its sync error yet (nothing playing, or no player connected).", null));
        else
        {
            var worst = syncs.OrderByDescending(z => Math.Abs(z.SyncErrorMs!.Value)).First();
            var w = Math.Abs(worst.SyncErrorMs!.Value);
            checks.Add(new("sync", "Speaker sync", w < 2 ? "ok" : w < 10 ? "warn" : "fail", $"Largest error: {w:0.0} ms ({worst.Name}).", w < 2 ? null : "Let the music play for a minute, then re-check. If it stays high, that PC's network may be unstable."));
        }
        return new
        {
            generatedAt = DateTimeOffset.Now.ToString("yyyy-MM-dd HH:mm:ss zzz"), version = WavWizInfo.Version, channel = WavWizInfo.Channel, os = System.Runtime.InteropServices.RuntimeInformation.OSDescription, checks, devices,
            worst = checks.Any(c => c.Status == "fail") ? "fail" : checks.Any(c => c.Status == "warn") ? "warn" : "ok",
            // 0.6.8-#7: the browser/player runs its own checks against THIS server (the one it is connected to), so it needs the ports + name
            server = new { name = ServerLabel(s), httpPort = s.Cfg.HttpPort, httpsPort = s.Ca.Enabled ? s.Cfg.HttpsPort : 0 },
        };
    }

    internal static string ServerLabel(Services s) => s.DisplayName;
    /// <summary>0.6.8-#7: the address a self-check connects to: the bind address, or for a wildcard bind the PC's first private LAN IPv4 (loopback if none).</summary>
    internal static IPAddress ProbeAddress(IPAddress bind)
    {
        if (!bind.Equals(IPAddress.Any) && !bind.Equals(IPAddress.IPv6Any)) return bind;
        try
        {
            foreach (var ni in System.Net.NetworkInformation.NetworkInterface.GetAllNetworkInterfaces())
            {
                if (ni.OperationalStatus != System.Net.NetworkInformation.OperationalStatus.Up || ni.NetworkInterfaceType == System.Net.NetworkInformation.NetworkInterfaceType.Loopback) continue;
                foreach (var u in ni.GetIPProperties().UnicastAddresses)
                    if (u.Address.AddressFamily == System.Net.Sockets.AddressFamily.InterNetwork && !IPAddress.IsLoopback(u.Address) && AuthService.IsPrivateSource(u.Address, null)) return u.Address;
            }
        }
        catch { }
        return IPAddress.Loopback;
    }

    private static async Task<bool> TcpOpen(IPAddress ip, int port)
    {
        try { using var c = new TcpClient(); using var cts = new CancellationTokenSource(1500); await c.ConnectAsync(ip, port, cts.Token); return true; } catch { return false; }
    }

    private static async Task<DiagCheck> Firewall()
    {
        if (!OperatingSystem.IsWindows()) return new("firewall", "Windows Firewall", "unknown", "Not a Windows PC, so the firewall was not checked.", null);
        try
        {
            var prof = await Netsh("advfirewall show currentprofile");
            if (prof == null) return new("firewall", "Windows Firewall", "unknown", "Could not ask Windows about the firewall (no permission or netsh not available).", "Open Windows Security > Firewall & network protection and make sure your home network is 'Private'.");
            string? name = prof.Split('\n').Select(l => l.Trim()).FirstOrDefault(l => l.Contains("Profile Settings", StringComparison.OrdinalIgnoreCase));
            var rule = await Netsh($"advfirewall firewall show rule name=\"{FirewallRule}\"");
            bool ruleOk = rule != null && rule.Contains("Enabled", StringComparison.OrdinalIgnoreCase) && !rule.Contains("No rules match", StringComparison.OrdinalIgnoreCase);
            bool isPublic = name != null && name.StartsWith("Public", StringComparison.OrdinalIgnoreCase);
            if (!ruleOk) return new("firewall", "Windows Firewall", "fail", "WavWiz's firewall rule was not found.", "Run the WavWiz installer again (it adds a rule for the home network only), or in Windows Defender Firewall allow wavwiz-server.exe on Private networks.");
            if (isPublic) return new("firewall", "Windows Firewall", "fail", "Windows thinks this network is 'Public'. WavWiz's rule only applies to Private networks, so other PCs cannot connect.", "Settings > Network & internet > Wi-Fi (or Ethernet) > your network > set Network profile type to Private.");
            return new("firewall", "Windows Firewall", "ok", $"Rule present; active profile: {name?.Replace(" Settings:", "") ?? "unknown"}.", null);
        }
        catch (Exception e) { return new("firewall", "Windows Firewall", "unknown", "The firewall check failed: " + e.Message, null); }
    }

    /// <summary>0.7.0 t1930: AirPlay 2 needs inbound UDP 319-320 (PTP). The main server UDP rule does not cover those ports,
    /// and the installer only added this rule when "Allow AirPlay speakers through the firewall" was ticked. Pure
    /// <see cref="AirPlayPtpFirewallFrom"/> is unit-tested; this asks netsh the same way as the main firewall check.</summary>
    public static DiagCheck AirPlayPtpFirewallFrom(string? ruleOutput) =>
        ruleOutput != null && ruleOutput.Contains("Enabled", StringComparison.OrdinalIgnoreCase) && !ruleOutput.Contains("No rules match", StringComparison.OrdinalIgnoreCase)
            ? new("airplay-firewall", "AirPlay speakers firewall", "ok", "The PTP rule (UDP 319-320) is present, so AirPlay 2 speakers can share WavWiz's timing clock.", null)
            : new("airplay-firewall", "AirPlay speakers firewall", "warn", "The AirPlay 2 timing rule (UDP 319-320) is missing. A TV or speaker can show the song title but play no audio, with the progress bar stuck at 0.", "Settings > Network > AirPlay speakers has the rules to copy, or re-run WavWiz Setup and tick “Allow AirPlay speakers through the firewall”. Then stop and start the song, or remove and add the speaker again.");

    static async Task<DiagCheck> AirPlayPtpFirewall()
    {
        try
        {
            var rule = await Netsh($"advfirewall firewall show rule name=\"{AirPlayPtpFirewallRule}\"");
            return AirPlayPtpFirewallFrom(rule);
        }
        catch (Exception e) { return new("airplay-firewall", "AirPlay speakers firewall", "unknown", "The AirPlay firewall check failed: " + e.Message, null); }
    }

    private static async Task<string?> Netsh(string args)
    {
        try
        {
            var psi = new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "netsh.exe"), args) { RedirectStandardOutput = true, RedirectStandardError = true, UseShellExecute = false, CreateNoWindow = true };
            using var p = Process.Start(psi)!; using var cts = new CancellationTokenSource(5000);
            var o = await p.StandardOutput.ReadToEndAsync(cts.Token); await p.WaitForExitAsync(cts.Token);
            return o;
        }
        catch { return null; }
    }

    private static string FormatSpan(TimeSpan t) => t.TotalDays >= 1 ? $"{t.TotalDays:0.#} days" : t.TotalHours >= 1 ? $"{t.TotalHours:0.#} hours" : $"{t.TotalMinutes:0} minutes";
}
