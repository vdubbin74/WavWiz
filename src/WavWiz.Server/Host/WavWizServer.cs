using System.Net;
using System.Security.Cryptography.X509Certificates;
using Microsoft.AspNetCore.Server.Kestrel.Core;
using Microsoft.AspNetCore.Server.Kestrel.Https;
using Microsoft.Extensions.FileProviders;
using WavWiz.Core;
using WavWiz.Server.Api;
namespace WavWiz.Server.Host;

/// <summary>Composition root: everything is wired here so the same code runs as the Windows service, from the console and inside tests.</summary>
public sealed class WavWizServer : IAsyncDisposable
{
    public Services S { get; private set; } = null!;
    public WebApplication App { get; private set; } = null!;
    public string HttpUrl { get; private set; } = ""; public string? HttpsUrl { get; private set; }
    private Timer? _tick; private Timer? _rescan; private FileLog _log = null!;

    public static async Task<WavWizServer> StartAsync(ServerConfig cfg, string[]? args = null, bool windowsService = false)
    {
        cfg.Validate();
        Directory.CreateDirectory(cfg.DataDir);
        var u = new WavWizServer(); u._log = new FileLog(Path.Combine(cfg.DataDir, "logs"));
        u._log.Write($"WavWiz server {WavWizInfo.DisplayName} starting; data {cfg.DataDir}; bind {cfg.BindAddress}");

        var classicUpgrade = Features.ClassicUpgrade.PrepareFromClassic(cfg, u._log.Write);
        var db = new Db(cfg.DbPath); db.Migrate();
        Features.ClassicUpgrade.CompleteMigration(db, cfg, classicUpgrade, u._log.Write);
        var ffmpeg = cfg.ResolveFfmpeg();
        var events = new EventHub(); var auth = new AuthService(db);
        var lib = new Library.LibraryService(db);
        Func<Playback.Conductor, bool>? liveRefused = null;   // 0.6.9 #27: set once the Jukebox service exists (below)
        var cond = new Playback.Conductor(db, events, ffmpeg) { LeadMs = cfg.LeadMs, LiveRefused = c => liveRefused?.Invoke(c) == true };
        // 0.4.0: playback groups. "default" is the house group = this Conductor (today's behavior); split-off groups are created lazily and share its clock. Last queues (0.3.7 L15) are saved per group.
        // 0.4.3 #10: every group's engine feeds its own visualizer hub (0.4.1 moved zones into their own groups, which were never tapped)
        var viz = new Playback.VizHubs(); viz.Attach(cond);
        var registry = new Playback.ConductorRegistry(cond, gid => viz.Attach(new Playback.Conductor(db, events, ffmpeg, cond.Clock, gid) { LeadMs = cfg.LeadMs, LiveRefused = c => liveRefused?.Invoke(c) == true }), db, events); registry.EnablePersistence();
        var clockHost = new Net.ClockHost(cfg, cond.Clock); clockHost.Start();
        var audio = new Net.AudioHost(cfg, auth, cond.Clock, clockHost) { Log = u._log.Write, StreamRate = cond.StreamRateSetting }; audio.Start();
        var dsp = new Dsp.DspService(db);
        var zones = new Zones.ZoneManager(db, audio, registry, events, dsp) { Log = u._log.Write };
        var cal = new Calibration.CalibrationService(db, cond.Clock, zones, audio, events, cond);
        cal.Registry = registry;      // 0.4.0 Stage 4: calibration pauses only the groups it measures
        cal.Mics = new Calibration.PcMicBroker(events); audio.OnCalResult = cal.Mics.OnCalResult;      // 0.2.5 PC-mic calibration
        cal.Log = u._log.Write;
        var ca = new Tls.LocalCa(cfg.DataDir);
        var s = new Services { Cfg = cfg, Db = db, Auth = auth, Events = events, Library = lib, Conductor = cond, Registry = registry, Audio = audio, Clock = clockHost, Zones = zones, Dsp = dsp, Cal = cal, Ca = ca, Art = new Library.ArtService(lib, cfg.DataDir, ffmpeg), FfmpegPath = ffmpeg, Log = u._log.Write };
        s.RemoteTls = new Tls.RemoteCertStore(cfg, Library.SecretProtectors.For(cfg.DataDir), null, u._log.Write);   // F261: default off
        if (s.RemoteTls.Active) _ = Task.Run(() => s.RemoteTls.RefreshAsync());
        s.TlsAutoError = Tls.TlsAuto.Run(cfg, ca, u._log.Write);   // F274 D1: phones' secure connection on by default when there is a home address
        s.Claim = new HeadlessClaim(cfg.DataDir, cfg.Headless, auth.SetupRequired, u._log.Write);     // F166: claim.txt + 15-min LAN window (Linux/Docker)
        s.Art.Online = new Library.OnlineArt(cfg.DataDir, () => cfg.OnlineArt && db.Setting("library.onlineArt") != "false");      // 0.2.1 F13
        s.Art.Online.Arrived += (kind, a, b) => events.Publish("art", new { kind, artist = a, album = b });
        s.CatArt = new Library.CategoryArt(lib, s.Art, cfg.DataDir, ffmpeg); s.LibCache.Cats = s.CatArt; s.LibCache.Attach(events, s.Art);   // Phase 3: library category cache + collages follow library / art changes                     // 0.2.2 T4b: tiles swap live
        u.S = s; s.Vizs = viz;
        s.Scenes = new Features.SceneService(db, zones, events);
        s.Schedules = new Features.ScheduleService(db, zones, cond, events);
        s.Schedules.Resolve = q => Api.PlaybackApi.ResolveItems(s, q, out _);      // 0.3.0: alarms play a playlist/album/song/radio
        s.Sleep = new Features.SleepService(zones, cond, events);
        s.Profiles = new Features.DeviceProfileService(db, zones, dsp, cal, events);
        s.Scenes.Profiles = s.Profiles;
        s.Backup = new Features.BackupService(db, events, Path.Combine(cfg.DataDir, "backups"));
        s.Queues = new Zones.QueueService(db, zones, registry, events); { var movedCaps = s.Queues.MigrateOldSpeakerCaps(); if (movedCaps > 0) u._log.Write($"Moved {movedCaps} older speaker Max volume limit(s) onto the speaker Volume Lock"); } s.Scenes.Queues = s.Queues; zones.SpeakerForgotten = () => s.Queues.SpeakerRemoved();   // HWMP-151: a forgotten speaker leaves every queue
        s.Links = new Zones.ZoneLinks(db, zones, registry, events); zones.Links = s.Links; s.Scenes.Links = s.Links; zones.MigrateSingleMembership(); zones.MigrateEverywhere(); s.Links.Apply(); s.Links.EverywhereEnd(); AirPlay.AirPlaySpeakers.Attach(s, u._log.Write); s.Log = u._log.Write; Cast.CastSpeakers.Attach(s, u._log.Write); Dlna.DlnaSpeakers.Attach(s, u._log.Write);   /* 0.8.0 DLNA speakers */   /* 0.7.0 F169: Cast devices as Speakers + reconnect */   // F170: AirPlay outputs as Speakers + reconnect      // 0.4.9: a phone session cut short by a restart: put the zone layout back      // 0.4.0 Stage 2
        s.Schedules.CondFor = s.Links.CondFor; s.Schedules.DevicesOf = s.Links.DevicesOf; s.Schedules.KeyName = s.Links.KeyName; s.Schedules.StopAll = s.Links.StopAll; s.Schedules.Queues = s.Queues; s.Schedules.QueueCond = q => registry.Get(q);   // HWMP-124: multi-zone alarms / schedules reach the queues their speakers listen to      // 0.4.0 Stage 3: alarms / sleep timer target a zone
        s.Sleep.CondFor = s.Links.CondFor; s.Sleep.DevicesOf = s.Links.DevicesOf; s.Sleep.Queues = s.Queues; s.Sleep.QueueCond = q => registry.Get(q); s.Sleep.AllConds = () => registry.Live(); s.Sleep.RoutedJukebox = () => s.Jukebox.QueueRouted ? s.Jukebox.Owns : null; s.Sleep.RoutedJukeboxSpeakers = () => s.Jukebox.Speakers;   // HWMP-130: multi-zone sleep timer stops the queues the picked zones' speakers listen to
        s.Jukebox = new Features.JukeboxService(db, cond, events) { Zone = s.Links.JukeboxConductor, ZoneOf = k => s.Links.CondFor(k), QueueCond = () => { registry.Ensure(Zones.QueueService.JukeboxQueueId, "Jukebox"); return registry.Get(Zones.QueueService.JukeboxQueueId); }, Route = () => { try { s.Queues.ApplyRouting(); } catch { } } }; s.Queues.JukeboxSpeakers = () => s.Jukebox.Speakers;   // HWMP-132: the running Jukebox's picked speakers listen to its own conductor
        // 0.4.9 F76 fix: the Jukebox only borrows speakers while it runs; on exit (and here at startup, when it never runs) they go back to their zones
        s.QHistory = new Features.QueueHistoryService(db, events);
        s.Smart = new Features.SmartPlaylistService(db);
        s.PlaylistImport = new Library.PlaylistImportService(db);
        s.History = new Features.PlayHistoryService(db, s.Registry, events, cfg.LastFmHandler) { ZoneName = gid => s.Registry.NameOf(gid) };
        s.History.RemoteScrobble = async loc => { if (s.Remote == null || Library.SubsonicService.ServerIdOf(loc) is not { } sid) return; var song = loc[(Library.SubsonicService.Scheme.Length + sid.Length + 1)..]; await s.Remote.CallSubsonic(sid, "scrobble", "id=" + Uri.EscapeDataString(song) + "&submission=true"); };
        s.Keep = new Features.KeepPlayingService(db, s.Registry, events) { JukeboxOwns = () => s.Jukebox.Owns };
        liveRefused = cd => ReferenceEquals(s.Jukebox?.Owns, cd);   // 0.6.9 #27 (t1877): no radio in the running Jukebox's queue (backstop for every path)
        s.Keep.Pools["smart"] = id => s.Smart.Resolve(id); s.Keep.PoolNames["smart"] = id => s.Smart.Get(id)?.Name;
        s.Links.JukeboxRunning = () => s.Jukebox.Active; s.Jukebox.Borrow = ids => { s.Links.SetJukeboxDevices(ids); Features.JukeboxPower.Apply(s); }; s.Jukebox.Saved = () => Features.JukeboxPower.Apply(s); s.Jukebox.Release = () => { var jc = s.Links.JukeboxConductor(); s.Links.Apply(); Features.JukeboxPower.Apply(s); try { jc?.Stop(); } catch { } events.Publish("zones"); }; s.Links.Apply(); Features.JukeboxPower.Apply(s); s.Links.AfterApply = p => { try { s.Queues.ApplyRouting(p); } catch { } }; s.Queues.ApplyRouting();   // Queue-first: checked speakers listen to their queue, not the old per-zone groups   // 0.6.9 #19: a speaker the Jukebox switched off before a restart gets switched back on
        s.Speakers = new Features.SpeakerFollowService(db, zones, dsp, events) { Log = u._log.Write };
        s.RadioFinder = new Features.RadioFinderService(db);
        s.TagFix = new Features.TagFixService(db, lib, s.Art, events, ffmpeg);
        s.TagFix.DataDir = cfg.DataDir;      // 0.8.2 tag editor: backups for Undo live in <data>/tag-backups
        s.Search = new Library.SearchIndex(db, () => s.Smart.All().Select(x => (x.Id, x.Name)));
        lib.Changed += s.Search.Invalidate;
        events.Published += t => { if (t is "library" or "playlists" or "radio" or "smart") s.Search.Invalidate(); };
        _ = Task.Run(() => { try { s.Search.Warm(); } catch { } });
        s.Health = new Library.LibraryHealth(db, lib, s.Art);
        s.CdRip = new Features.CdRipService(db, cfg, lib, events, ffmpeg) { Log = u._log.Write };
        zones.AfterOutputsChanged = () => s.Speakers.OnOutputsChanged();
        s.ServerId = db.Setting("server.id") is string sid0 && sid0.Length > 4 ? System.Text.Json.JsonSerializer.Deserialize<string>(sid0)! : NewServerId(db);
        s.Discovery = new Net.DiscoveryHost(cfg, () => s.Beacon(), u._log.Write);
        // 0.1.1: AirPlay (always on) + Spotify Connect (admin add-on, off by default), both advertised by our own mDNS responder where needed
        s.Nas = new Library.NasLogon(db); _ = Task.Run(() => { try { s.Nas.EnsureAll(true); } catch { } });     // 0.1.3: connect saved NAS shares early
        var subSvc = new Library.SubsonicService(db, cfg.DataDir); var jfSvc = new Library.JellyfinService(db, cfg.DataDir); jfSvc.OnFavoritesChanged = () => events.Publish("favorites"); s.Remote = new Library.RemoteLibraryHub(subSvc, jfSvc); s.JfPlay = new Features.JellyfinPlayReporter(s.Registry, jfSvc); Playback.Conductor.RemoteStreamResolver = s.Remote.Stream; Playback.Conductor.RemoteResolver = s.Remote.StreamUrl; Playback.Conductor.RemoteFailureReason = s.Remote.StreamFailureReason;     // F164 + Jellyfin
        s.AirPlay = new Receivers.AirPlayReceiver(s, u._log.Write); s.Spotify = new Receivers.SpotifyReceiver(s, u._log.Write);
        s.ZoneRecv = new Receivers.ZoneReceivers(s, u._log.Write); s.Links.Applied += () => s.ZoneRecv.Sync();
        s.Inputs = new Inputs.InputService(s);   // 0.7.2 audio inputs (Aux in / Turntable, S/PDIF in, mics, this PC's sound) from the Player on the server PC
        s.Announce = new Announce.AnnounceService(s);   // 0.7.2 hold-to-talk announcements (duck the music, chime, voice, fade back)
        s.Links.Applied += () => s.Zones.RepushDelays();   // 0.7.1: a speaker that changed zone gets its new zone's "vs house" offset
        s.Zones.ExternalDelayChanged = pid => _ = pid.StartsWith("cast:", StringComparison.Ordinal) ? Cast.CastSpeakers.Push(s, pid) : AirPlay.AirPlaySpeakers.Push(s, pid);
        s.Cal.AirPlayOutputsProvider = () => s.AirPlayOut;
        s.Cal.AirPlayRestoreHandler = pid => _ = AirPlay.AirPlaySpeakers.Push(s, pid);
        s.ZoneRecv.ActiveZones = () => Receivers.ZoneReceivers.ActiveZoneIds(s.Zones.Zones()); s.ZoneRecv.AnyActive = () => Receivers.ZoneReceivers.AnyActiveSpeakerOnQueue(s.Zones.Zones(), s.Queues.SpeakersOnQueues().Select(x => x.Device).ToHashSet());   // house AirPlay / Spotify show while a connected speaker is checked onto a queue
        s.Spotify.HouseGate = () => s.ZoneRecv.HouseAllowed;   // 0.7.1 t2078u
        s.Discovery.Extra = (host, ip) => new[] { s.AirPlay is { Running: true } ap ? ap.MdnsRecords(host, ip) : null, s.Spotify?.MdnsRecords(host, ip), AirPlay.DacpRemote.MdnsRecords(host, ip) }.Where(g => g != null).Select(g => g!).Concat(s.ZoneRecv.MdnsGroups(host, ip).Select(g => g.ToList()));
        s.Discovery.Start();
        if (Net.NetworkHelper.DockerHint(cfg) is { } dockerHint) u._log.Write(dockerHint);     // 0.7.1 t2069u: Docker bridge mode without WAVWIZ_ADVERTISE_ADDRESS (or a bad one)
        if (!System.Net.IPAddress.IsLoopback(System.Net.IPAddress.Parse(cfg.BindAddress.Trim('[', ']'))) || cfg.TestTreatAllClientsAsRemote) { s.Spotify.Apply(); s.ZoneRecv.Sync(); }   // Sync starts house AirPlay too, once a speaker is live
        _ = Task.Run(async () => { for (int i = 0; i < 20 && !(s.AirPlay?.Ready ?? true); i++) await Task.Delay(500); if (s.AirPlay?.Ready == true) s.Discovery?.AnnounceSoon(); });

        var builder = WebApplication.CreateBuilder(new WebApplicationOptions { Args = args ?? Array.Empty<string>(), ContentRootPath = AppContext.BaseDirectory });
        if (windowsService && OperatingSystem.IsWindows()) builder.Host.UseWindowsService(o => o.ServiceName = WavWizInfo.ServiceName);
        builder.Logging.ClearProviders(); builder.Logging.AddProvider(u._log.Provider); builder.Logging.SetMinimumLevel(LogLevel.Warning);
        var bindIp = IPAddress.Parse(cfg.BindAddress);
        builder.WebHost.ConfigureKestrel(k =>
        {
            k.AddServerHeader = false; k.Limits.MaxRequestBodySize = 16 * 1024 * 1024; k.Limits.KeepAliveTimeout = TimeSpan.FromMinutes(2);
            k.Listen(bindIp, cfg.HttpPort);
            var localCtx = new Tls.CertContextCache();
            // F261-A2: exact SNI -> remote leaf + its supplied intermediates (prebuilt context, no I/O here); anything else -> local-CA leaf
            k.Listen(bindIp, cfg.HttpsPort, o => o.UseHttps(new TlsHandshakeCallbackOptions { OnConnection = ctx => ValueTask.FromResult(new System.Net.Security.SslServerAuthenticationOptions
            {
                ServerCertificateContext = s.RemoteTls?.SelectContext(ctx.ClientHelloInfo.ServerName) ?? (ca.CurrentServerCert(bindIp) is { } leaf ? localCtx.For(leaf) : null),
                EnabledSslProtocols = System.Security.Authentication.SslProtocols.Tls12 | System.Security.Authentication.SslProtocols.Tls13,
                ApplicationProtocols = new() { System.Net.Security.SslApplicationProtocol.Http2, System.Net.Security.SslApplicationProtocol.Http11 },
            }) }));
        });
        var app = builder.Build(); u.App = app;

        // ---- pipeline ----
        // Premium 0.1.2: Kestrel's "unhandled exception" line names only the connection, not the endpoint (Trevor's 21:37 / 22:00 / 22:06
        // UnauthorizedAccessException). Log method + path + the first stack frame, then let Kestrel answer 500 as before.
        app.Use(async (c, next) =>
        {
            try { await next(); }
            catch (Exception e) when (e is not OperationCanceledException)
            {
                var at = e.StackTrace?.Split('\n').Select(l => l.Trim()).FirstOrDefault(l => l.Contains("WavWiz")) ?? "";
                s.Log?.Invoke($"[Error] {c.Request.Method} {c.Request.Path}{(c.Request.Path.StartsWithSegments("/api") ? c.Request.QueryString.ToString() : "")} failed: {e.GetType().Name}: {e.Message} {at}");
                throw;
            }
        });
        app.Use(async (c, next) =>
        {
            // spec 13: only LAN sources, even if a port were reachable some other way
            if (!AuthService.IsPrivateSource(c.Connection.RemoteIpAddress, cfg.ExtraAllowedSubnets)) { c.Response.StatusCode = 403; return; }
            if (s.LanClientSeen != true) DiagnosticsApi.NoteClient(s, c.Connection.RemoteIpAddress);   // F273: Getting started "Open it on your phone"
            var h = c.Response.Headers;
            h["X-Content-Type-Options"] = "nosniff"; h["X-Frame-Options"] = JbPreview(c.Request) ? "SAMEORIGIN" : "DENY";
            h["Referrer-Policy"] = "no-referrer"; h["Cache-Control"] = c.Request.Path.StartsWithSegments("/api") ? "no-store" : h["Cache-Control"];
            // 0.0.7: no 'unsafe-eval' any more (it was only needed by the MilkDrop/butterchurn preset compiler, which was removed). Inline scripts stay blocked; LAN-only.
            h["Content-Security-Policy"] = c.Request.Path.Equals("/calmic.html", StringComparison.OrdinalIgnoreCase)
                ? "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self' ws: wss: http: https:; worker-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"      // 0.2.5 mic page: may check the https address from http
                : c.Request.Path.StartsWithSegments("/tls") ? "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self' http: https:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'" : JbPreview(c.Request) ? "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self' ws: wss:; media-src 'self' blob:; worker-src 'self' blob:; frame-ancestors 'self'; base-uri 'none'; form-action 'self'"   // HWMP-98: the Jukebox Screen preview iframe (/?jukebox=tv&preview=1) may be framed by WavWiz itself only
                : "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self' ws: wss:; media-src 'self' blob:; worker-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";
            if (RedirectPolicy.ShouldRedirect(c.Request.Method, c.Request.Path.Value ?? "/", c.Request.IsHttps, s.Db.Setting("tls.redirect") == "true", ca.Enabled, (!s.Cfg.TestTreatAllClientsAsRemote && AuthService.IsThisMachine(c.Connection.RemoteIpAddress)), c.Request.Headers.UserAgent.ToString()))
            { c.Response.Redirect($"https://{c.Request.Host.Host}:{cfg.HttpsPort}{c.Request.Path}{c.Request.QueryString}", false); return; }
            await next();
        });

        var web = string.IsNullOrWhiteSpace(cfg.WebRoot) ? Path.Combine(AppContext.BaseDirectory, "wwwroot") : cfg.WebRoot;
        if (Directory.Exists(web))
        {
            var fp = new PhysicalFileProvider(web);
            app.UseDefaultFiles(new DefaultFilesOptions { FileProvider = fp });
            app.UseStaticFiles(new StaticFileOptions { FileProvider = fp, OnPrepareResponse = ctx => ctx.Context.Response.Headers.CacheControl = "no-cache" });
        }
        app.UseWebSockets(new WebSocketOptions { KeepAliveInterval = TimeSpan.FromSeconds(20) });
        app.UseRouting();
        app.Use(async (c, next) =>
        {
            var ep = c.GetEndpoint(); var need = ep?.Metadata.GetMetadata<RoleRequirement>();
            string path = c.Request.Path.Value ?? "";
            bool guarded = path.StartsWith("/api/") || path == "/ws" || path.StartsWith("/ws/");
            if (need is { Public: true }) { Authenticate(c, s, null); await next(); return; }
            if (!guarded && need == null) { await next(); return; }
            if (need == null) { c.Response.StatusCode = 404; return; }            // fail closed: an endpoint without a declared role is unreachable
            bool viaCookie = Authenticate(c, s, need.Need);
            var who = c.Who();
            if (who == null) { c.Response.StatusCode = 401; await c.Response.WriteAsJsonAsync(new { error = "sign in required" }); return; }
            if (!AuthService.Allows(who.Role, need.Need)) { c.Response.StatusCode = 403; await c.Response.WriteAsJsonAsync(new { error = "your access level does not allow this" }); return; }
            // Premium r5: a User account limited to some zones may not change any other zone (group writes here; playback/queue in PlaybackApi.Zone)
            if (!HttpMethods.IsGet(c.Request.Method) && who.Zones is { Length: > 0 } && System.Text.RegularExpressions.Regex.Match(path, @"^/api/v1/groups/(\d+)(/|$)") is { Success: true } gm && !AuthService.AllowsZone(who, gm.Groups[1].Value))
            { c.Response.StatusCode = 403; await c.Response.WriteAsJsonAsync(new { error = "your account can't control this zone" }); return; }
            // cookie-authenticated browsers: block cross-site writes and WebSocket hijacking
            if (viaCookie && (!HttpMethods.IsGet(c.Request.Method) && !HttpMethods.IsHead(c.Request.Method) || c.WebSockets.IsWebSocketRequest))
            {
                var origin = c.Request.Headers.Origin.ToString();
                if (origin.Length == 0 && !c.WebSockets.IsWebSocketRequest || origin.Length > 0 && (!Uri.TryCreate(origin, UriKind.Absolute, out var ou) || !string.Equals(ou.Authority, c.Request.Host.Value, StringComparison.OrdinalIgnoreCase)))
                { c.Response.StatusCode = 403; await c.Response.WriteAsJsonAsync(new { error = "cross-site request refused" }); return; }
            }
            await next();
        });
        app.UseEndpoints(_ => { });
        var api = app.MapGroup("/api/v1");
        AuthApi.Map(api, s); UsersApi.Map(api, s); InputsApi.Map(api, s); AnnounceApi.Map(api, app, s); ZoneCheckApi.Map(api, s); PlaybackApi.Map(api, s); ZoneApi.Map(api, s); QueueApi.Map(api, s); CalPhoneApi.Map(api, app, s); SystemApi.Map(api, app, s); LibraryApi.Map(api, s); DiagnosticsApi.Map(api, s); AirPlaySenderApi.Map(api, s); CastApi.Map(api, s); DlnaApi.Map(api, s); FeaturesApi.Map(api, s); JukeboxApi.Map(api, s); HealthApi.Map(api, s); RemoteLibraryApi.Map(api, s); HomeAssistantApi.Map(api, s);
        if (Directory.Exists(web)) app.MapFallback(async c => { c.Response.StatusCode = 404; await c.Response.WriteAsync("Not found"); }).Anon();

        await app.StartAsync();
        var addrs = app.Urls; u.HttpUrl = $"http://{cfg.BindAddress}:{PortOf(app, false, cfg)}"; u.HttpsUrl = $"https://{cfg.BindAddress}:{PortOf(app, true, cfg)}";
        if (cfg.HttpPort == 0) cfg.HttpPort = PortOf(app, false, cfg); if (cfg.HttpsPort == 0) cfg.HttpsPort = PortOf(app, true, cfg);      // ephemeral ports (tests): every page and the discovery answer must say the real port
        int nasTick = 0;
        u._tick = new Timer(_ => { if (++nasTick % 300 == 0 && s.Nas != null) _ = Task.Run(() => { try { s.Nas.EnsureAll(); } catch { } }); if (events.Count > 0) events.Publish("tick"); try { s.Schedules.Tick(DateTimeOffset.Now); } catch (Exception ex) { u._log.Write("schedule: " + ex.Message); } try { s.Sleep.Tick(); } catch (Exception ex) { u._log.Write("sleep: " + ex.Message); } try { s.Jukebox.Tick(); } catch (Exception ex) { u._log.Write("jukebox: " + ex.Message); } try { s.Keep.Tick(); } catch (Exception ex) { u._log.Write("keep playing: " + ex.Message); } try { s.History.Tick(); } catch (Exception ex) { u._log.Write("history: " + ex.Message); } try { s.JfPlay?.Tick(); } catch (Exception ex) { u._log.Write("jellyfin-play: " + ex.Message); } try { s.CdRip?.Tick(); } catch (Exception ex) { u._log.Write("rip: " + ex.Message); } if (nasTick % 2 == 0) try { s.ZoneRecv?.Tick(); } catch (Exception ex) { u._log.Write("receivers: " + ex.Message); } }, null, 1000, 1000);
        if ((lib.TrackCount() == 0 || lib.NeedsUpgradeScan()) && Convert.ToInt32(db.Scalar("SELECT COUNT(*) FROM library_root")) > 0) SystemApi.StartScan(s);
        else Library.OnlineArtLookup.AfterScan(s.Art, lib);   // Phase 3: startup lookup for libraries that are not rescanned at start
        u._rescan = new Timer(_ =>
        {
            var h = db.Setting("library.rescanHours"); if (h != null && double.TryParse(h, System.Globalization.CultureInfo.InvariantCulture, out var hrs) && hrs > 0 && !s.Scanning) SystemApi.StartScan(s);
        }, null, TimeSpan.FromHours(1), TimeSpan.FromHours(1));
        u._log.Write($"listening on {u.HttpUrl} and {u.HttpsUrl}; audio {audio.Port}; clock {clockHost.Port}");
        try { s.LocalAudio = LocalAudioHost.TryStart(s, u._log.Write); } catch (Exception ex) { u._log.Write("local audio: could not start: " + ex.Message); }   // 0.7.0 Linux/Pi ALSA output
        return u;
    }

    private static string NewServerId(Db db) { var id = Guid.NewGuid().ToString("N"); db.SetSetting("server.id", System.Text.Json.JsonSerializer.Serialize(id)); return id; }

    private static int PortOf(WebApplication app, bool https, ServerConfig cfg)
    {
        var feature = app.Services.GetService<Microsoft.AspNetCore.Hosting.Server.IServer>()?.Features.Get<Microsoft.AspNetCore.Hosting.Server.Features.IServerAddressesFeature>();
        var addr = feature?.Addresses.Select(a => new Uri(a.Replace("[::]", "localhost"))).FirstOrDefault(a => (a.Scheme == "https") == https);
        return addr?.Port ?? (https ? cfg.HttpsPort : cfg.HttpPort);
    }

    /// <summary>Returns true when the identity came from the session cookie (then CSRF/Origin rules apply).</summary>
    private static bool Authenticate(HttpContext c, Services s, Role? need)
    {
        string? token = null; bool cookie = false;
        var h = c.Request.Headers.Authorization.ToString();
        if (h.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase)) token = h[7..].Trim();
        else if (c.Request.Cookies.TryGetValue(WavWiz.Core.WavWizInfo.SessionCookie, out var ck)) { token = ck; cookie = true; }
        var info = s.Auth.Validate(token, c.Connection.RemoteIpAddress);   // HWMP-164: note the address this device is used from
        // 0.2.5: the phone's mic-only calibration page has no sign-in; the QR code's one-time link code authorizes calibration calls only
        // (header X-WavWiz-Cal, or ?cal= on the clock WebSocket) - never the rest of the app. It is not a cookie, so no cross-site write can carry it.
        if (info == null && Api.CalPhoneApi.LinkIdentity(c) is { } calWho) { c.Items["auth"] = calWho; return false; }
        if (info == null && c.WebSockets.IsWebSocketRequest && c.Request.Query["ticket"].ToString() is { Length: > 0 } tk && s.Auth.RedeemWsTicket(tk) is { } ti)
        { c.Items["auth"] = ti; return true; }      // ticket came from a cookie-authenticated fetch: the same Origin rule applies
        if (info != null) c.Items["auth"] = info;
        return cookie && info != null;
    }

    public async ValueTask DisposeAsync()
    {
        _tick?.Dispose(); _rescan?.Dispose(); S.Stop.Cancel();
        try { S.CdRip?.Shutdown(); } catch (Exception ex) { try { _log.Write("rip shutdown: " + ex.Message); } catch { } }
        if (S.LocalAudio != null) { try { await S.LocalAudio.DisposeAsync(); } catch { } }
        S.Announce?.Dispose(); S.Inputs?.Dispose(); S.Discovery?.Dispose(); S.AirPlay?.Dispose(); S.Spotify?.Dispose(); S.ZoneRecv?.Dispose(); S.AirPlayBrowse?.Dispose(); if (S.AirPlayOut != null) await S.AirPlayOut.DisposeAsync(); S.CastBrowse?.Dispose(); if (S.CastOut != null) await S.CastOut.DisposeAsync(); if (S.DlnaOut != null) await S.DlnaOut.DisposeAsync();
        try { await App.StopAsync(TimeSpan.FromSeconds(3)); } catch { }
        await S.Audio.DisposeAsync(); S.Clock.Dispose(); S.Registry.Dispose(); S.Art.Online?.Dispose();
        await App.DisposeAsync(); _log.Dispose();
    }

    /// <summary>HWMP-98: the Premium Jukebox page's live Screen preview loads the classic big screen in an iframe
    /// (/?jukebox=tv&amp;preview=1). Only that page may be framed, and only by WavWiz itself (SAMEORIGIN / frame-ancestors 'self').</summary>
    internal static bool JbPreview(HttpRequest r) =>
        (r.Path == "/" || r.Path.Equals("/index.html", StringComparison.OrdinalIgnoreCase)) && r.Query["jukebox"] == "tv" && r.Query["preview"] == "1";
}

/// <summary>Small rolling file log (5 MB x 3). Never logs tokens, passwords or request bodies.</summary>
public sealed class FileLog : IDisposable
{
    private readonly string _dir; private readonly object _l = new(); private StreamWriter? _w; private long _size;
    public ILoggerProvider Provider { get; }
    public FileLog(string dir) { _dir = dir; Directory.CreateDirectory(dir); Provider = new P(this); }
    private string Path_ => System.IO.Path.Combine(_dir, "wavwiz-server.log");

    public void Write(string line)
    {
        lock (_l)
        {
            try
            {
                if (_w == null) { _w = new StreamWriter(new FileStream(Path_, FileMode.Append, FileAccess.Write, FileShare.ReadWrite), new System.Text.UTF8Encoding(false)) { AutoFlush = true }; _size = new FileInfo(Path_).Length; }
                var text = $"{DateTimeOffset.Now:yyyy-MM-dd HH:mm:ss.fff zzz} {line}";
                _w.WriteLine(text); _size += text.Length + 2;
                if (_size > 5_000_000) Roll();
            }
            catch { }
        }
    }

    private void Roll()
    {
        _w?.Dispose(); _w = null;
        for (int i = 2; i >= 1; i--) { var from = i == 1 ? Path_ : Path_ + "." + (i - 1); var to = Path_ + "." + i; try { if (File.Exists(to)) File.Delete(to); if (File.Exists(from)) File.Move(from, to); } catch { } }
    }

    public void Dispose() { lock (_l) { _w?.Dispose(); _w = null; } }

    private sealed class P : ILoggerProvider
    {
        private readonly FileLog _f; public P(FileLog f) { _f = f; }
        public ILogger CreateLogger(string category) => new L(_f, category);
        public void Dispose() { }
        private sealed class L : ILogger
        {
            private readonly FileLog _f; private readonly string _c; public L(FileLog f, string c) { _f = f; _c = c; }
            public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;
            public bool IsEnabled(LogLevel l) => l >= LogLevel.Warning;
            public void Log<TState>(LogLevel l, EventId id, TState st, Exception? ex, Func<TState, Exception?, string> f) => _f.Write($"[{l}] {_c}: {f(st, ex)}{(ex != null ? " | " + ex.GetType().Name + ": " + ex.Message : "")}");
        }
    }
}
