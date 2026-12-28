using System.Net;
using System.Text.Json;
namespace WavWiz.Server.Api;

public sealed record RoleRequirement(Role Need, bool Public = false);

public sealed class Services
{
    public required ServerConfig Cfg; public required Db Db; public required AuthService Auth; public required EventHub Events;
    public required Library.LibraryService Library; public required Playback.Conductor Conductor; public required Playback.ConductorRegistry Registry;   // Conductor = the default (house) group; Registry = every playback group (0.4.0)
     public required Net.AudioHost Audio; public required Net.ClockHost Clock;
    public required Zones.ZoneManager Zones; public required Dsp.DspService Dsp; public required Calibration.CalibrationService Cal; public required Tls.LocalCa Ca; public Tls.RemoteCertStore? RemoteTls;   // F261
    public DateTime Started = DateTime.UtcNow; public string FfmpegPath = ""; public Host.HeadlessClaim? Claim;     // F166
    public volatile bool Scanning; public Library.ScanResult? LastScan; public CancellationTokenSource Stop = new();
    public required Library.ArtService Art;
    public Library.LibraryCache LibCache { get; } = new();   // Phase 3: cached Library category lists
    public Library.CategoryArt? CatArt;                          // Phase 3: category tile pictures / collages
    public Playback.VizHubs Vizs = new();      // 0.4.3 #10: one feed per playback group
    public Playback.VizHub Viz => Vizs.Default;
    public string ServerId = ""; public Net.DiscoveryHost? Discovery;
    public PairRequests PairReqs = new();      // 0.6.9 #15: speakers / Player windows waiting for an administrator's approval
    public Zones.ZoneLinks Links = null!;
    public Zones.QueueService Queues = null!;      // 0.4.0 Stage 2: zones <-> playback groups, Jukebox zone
    public Features.SceneService Scenes = null!;
    public Features.ScheduleService Schedules = null!;
    public Features.SleepService Sleep = null!;
    public Features.BackupService Backup = null!;
    public Features.DeviceProfileService Profiles = null!;   // 0.3.6 K6
    public Features.JukeboxService Jukebox = null!;
    public Features.KeepPlayingService Keep = null!;
    public Features.QueueHistoryService QHistory = null!;
    public Features.SmartPlaylistService Smart = null!;
    public Library.PlaylistImportService PlaylistImport = null!;     // 0.8.2 phase 1
    public Features.PlayHistoryService History = null!;   // local play history + optional Last.fm   // rule-based playlists   // queue undo + recent queues   // Keep playing (everyday queue autofill)
    public Features.SpeakerFollowService Speakers = null!;
    public Features.RadioFinderService RadioFinder = null!;
    public Features.TagFixService TagFix = null!;
    public Library.SearchIndex Search = null!;      // 0.8.2: one search box (songs, albums, artists, playlists, radio)
    public Library.LibraryHealth Health = null!;   // 0.8.2: duplicates, missing tags / art, unreadable files, hidden songs
    public Features.CdRipService CdRip = null!;
    public Receivers.AirPlayReceiver? AirPlay; public Receivers.SpotifyReceiver? Spotify; public Receivers.ZoneReceivers? ZoneRecv; public AirPlay.AirPlayBrowser? AirPlayBrowse; public AirPlay.AirPlayOutputs? AirPlayOut;      // 0.5.0 AirPlay sender stage 1 (started on demand by the admin dev card)      // 0.4.0 Stage 4: one name per zone
    public bool? LanClientSeen;
    public string? TlsAutoError;   // F274 3.1: why the automatic secure-connection set-up failed (tls state "error")      // F273: cached ui.lanClientSeen (null = not read yet)
    public Inputs.InputService? Inputs;
    public Announce.AnnounceService? Announce;   // 0.7.2 hold-to-talk announcements      // 0.7.2 audio inputs of the WavWiz Player on the server PC
    public Host.LocalAudioHost? LocalAudio;      // 0.7.0 Linux/Pi: this machine's ALSA outputs as a speaker
    public Cast.CastBrowser? CastBrowse; public Cast.CastOutputs? CastOut; public Action<string>? Log;      // 0.7.0 F169 Google Cast speakers (browser started on demand); 0.6.9 #22b: also the AirPlay browse started on demand
    /// <summary>0.7.0 item 5b: Cast devices typed in by IP address on the Cast card (not seen by mDNS), until added or the server restarts.</summary>
    public readonly System.Collections.Concurrent.ConcurrentDictionary<string, CastApi.Manual> CastManual = new();
    public Dlna.DlnaOutputs? DlnaOut;   // 0.8.0 DLNA / UPnP speakers
    public readonly System.Collections.Concurrent.ConcurrentDictionary<string, WavWiz.Core.Dlna.DlnaDevice> DlnaFound = new();
    public Library.NasLogon? Nas;      // 0.1.3
    public Library.RemoteLibraryHub? Remote;     // F164 / Jellyfin remote libraries (Subsonic + Jellyfin hub)
    public Features.JellyfinPlayReporter? JfPlay;
    public WavWiz.Core.Discovery.ServerBeacon Beacon()
    {
        var raw = Cfg.BindAddress.Trim('[', ']');
        string host = "";
        if (System.Net.IPAddress.TryParse(raw, out var ip) && !System.Net.IPAddress.IsLoopback(ip))
            host = (ip.Equals(System.Net.IPAddress.Any) || ip.Equals(System.Net.IPAddress.IPv6Any) ? Net.NetworkHelper.AdvertiseAddress(ip) : ip).ToString();
        if (host.Length > 0 && Net.NetworkHelper.ConfiguredAdvertise(Cfg) is { } adv) host = adv.ToString();     // 0.7.1 t2069u: Docker bridge (a loopback-only server advertises nothing)
        if (host is "0.0.0.0" or "::" or "::1" or "127.0.0.1") host = "";
        return new(ServerId, DisplayName, host, Cfg.HttpPort, Cfg.HttpsPort, Audio.Port, WavWiz.Core.WavWizInfo.Version);
    }
    public string? ServerName => Db.Setting("server.name") is string s ? JsonSerializer.Deserialize<string>(s) : null;
    /// <summary>0.7.1 t2069u: the admin's server name, else WAVWIZ_SERVER_NAME, else the computer name ("WavWiz (Docker)" for a bare container id).</summary>
    public string DisplayName => ServerName is { Length: > 0 } n ? n : Net.NetworkHelper.DefaultServerName(Cfg, Environment.MachineName, Net.NetworkHelper.InContainer());
}

public static class Ext
{
    public static T Req<T>(this T b, Role r) where T : IEndpointConventionBuilder => b.WithMetadata(new RoleRequirement(r));
    public static T Anon<T>(this T b) where T : IEndpointConventionBuilder => b.WithMetadata(new RoleRequirement(Role.None, true));
    public static IResult Bad(string msg, int code = 400) => Results.Json(new { error = msg }, statusCode: code);
    public static AuthInfo? Who(this HttpContext c) => c.Items["auth"] as AuthInfo;
    public static string Client(this HttpContext c) => c.Connection.RemoteIpAddress?.ToString() ?? "unknown";
    /// <summary>Premium r5: a friendly name for a signed-in device from its user agent and hostname ("Chrome on PCBOXV3D", "iPhone (Safari)") instead of "Browser 192.168.1.20".</summary>
    public static string DeviceName(this HttpContext c)
    {
        var ua = c.Request.Headers.UserAgent.ToString();
        string br = ua.Contains("WavWizPlayer/") ? "WavWiz Player" : ua.Contains("Edg/") || ua.Contains("EdgiOS") ? "Edge" : ua.Contains("OPR/") ? "Opera" : ua.Contains("Firefox/") || ua.Contains("FxiOS") ? "Firefox"
            : ua.Contains("CriOS") || ua.Contains("Chrome/") ? "Chrome" : ua.Contains("Safari/") ? "Safari" : "Browser";
        string? dev = ua.Contains("iPhone") ? "iPhone" : ua.Contains("iPad") ? "iPad" : ua.Contains("Android") ? "Android phone" : null;
        if (dev != null) return $"{dev} ({br})";
        string? host = null; var ip = c.Connection.RemoteIpAddress;
        if (AuthService.IsThisMachine(ip)) host = Environment.MachineName;
        else if (ip != null)
        {
            try { var t = System.Net.Dns.GetHostEntryAsync(ip); if (t.Wait(400)) { var h = t.Result.HostName; if (!string.IsNullOrEmpty(h) && h != ip.ToString()) host = h.Split('.')[0].ToUpperInvariant(); } }
            catch { /* no reverse DNS: fall back to the OS */ }
        }
        host ??= ua.Contains("Windows") ? "Windows" : ua.Contains("Mac OS X") ? "Mac" : ua.Contains("Linux") ? "Linux" : null;
        return host != null ? $"{br} on {host}" : br;
    }
    /// <summary>Premium r5: old raw device names ("Browser 127.0.0.1", "Browser on server PC", "Phone") get the friendly name the next time that device opens the app.</summary>
    public static bool IsRawDeviceName(string? n) => n != null && System.Text.RegularExpressions.Regex.IsMatch(n, @"^(Browser( on server PC| [0-9a-fA-F.:]+)?|Phone)$");
    public static string? Str(this JsonElement e, string name) => e.ValueKind == JsonValueKind.Object && e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
    public static double? Num(this JsonElement e, string name) => e.ValueKind == JsonValueKind.Object && e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.Number ? v.GetDouble() : null;
    public static long? Long(this JsonElement e, string name) => e.ValueKind == JsonValueKind.Object && e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.Number && v.TryGetInt64(out var l) ? l : null;
    public static List<long>? LongList(this JsonElement e, string name) => e.ValueKind == JsonValueKind.Object && e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.Array
        ? v.EnumerateArray().Where(x => x.ValueKind == JsonValueKind.Number && x.TryGetInt64(out _)).Select(x => x.GetInt64()).ToList() : null;
    public static bool? Bool(this JsonElement e, string name) => e.ValueKind == JsonValueKind.Object && e.TryGetProperty(name, out var v) && v.ValueKind is JsonValueKind.True or JsonValueKind.False ? v.GetBoolean() : null;
    public static JsonElement? Prop(this JsonElement e, string name) => e.ValueKind == JsonValueKind.Object && e.TryGetProperty(name, out var v) ? v : null;

    public static async Task<JsonElement> Body(this HttpRequest r)
    {
        if (r.ContentLength is 0 or null && !r.Headers.ContainsKey("Transfer-Encoding")) return default;
        try { using var d = await JsonDocument.ParseAsync(r.Body); return d.RootElement.Clone(); } catch { return default; }
    }

    /// <summary>0.7.3 t2248u: SameSite=Lax, not Strict. iPhone Safari withholds a Strict cookie from a page that was opened by a cross-site
    /// navigation (the Camera's QR code, a link in Messages or Mail, a Home Screen icon) - also on that page's own fetches and on location.reload() -
    /// so Pair / Administrator succeeded and the reload came back signed out, again and again (seen first on Docker, where phones open the plain-http
    /// QR link directly). Cross-site protection does not rest on SameSite: every cookie-authenticated write and WebSocket must carry a same-host
    /// Origin (WavWizServer pipeline), and Lax still never sends the cookie on cross-site POST / fetch / iframe requests.</summary>
    public static void SetSession(this HttpContext c, string token, int days = 30)
        => c.Response.Cookies.Append(WavWiz.Core.WavWizInfo.SessionCookie, token, new CookieOptions { HttpOnly = true, SameSite = SameSiteMode.Lax, Path = "/", Secure = c.Request.IsHttps, MaxAge = TimeSpan.FromDays(days) });
}
