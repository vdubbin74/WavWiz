using System.Net;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using WavWiz.Core;
namespace WavWiz.Server.Api;

public static class SystemApi
{
    private static readonly Dictionary<string, (double Min, double Max)> NumericSettings = new()
    {
        ["bt.defaultLatencyMs"] = (0, 1000), ["wired.defaultLatencyMs"] = (0, 1000), ["airplay.defaultLatencyMs"] = (0, 1000), ["dlna.defaultLatencyMs"] = (0, 1000), ["calibration.recheckDays"] = (1, 365), ["calibration.winLatencyChangeMs"] = (1, 500), ["library.rescanHours"] = (0, 168),
        ["airplay.levelDb"] = (0, 6), [Announce.AnnounceService.LevelKey] = (-12, 6), ["spotify.levelDb"] = (0, 6), ["playback.crossfadeSec"] = (0, 12), ["calibration.testLevelDb"] = (-40, -6),
    };
    private static readonly HashSet<string> BoolSettings = new() { "tls.redirect", "ui.checklistDismissed", "spotify.enabled", "airplay.enabled", "library.onlineArt", Media.LiveLimiter.SettingKey, Announce.AnnounceService.ChimeKey };   // 0.7.2: live.limiter, announce.chime
    private static readonly HashSet<string> StringSettings = new() { "server.name", "acoustid.apiKey" };
    private static readonly Dictionary<string, string[]> ChoiceSettings = new() { ["playback.replayGain"] = Media.Loudness.Modes, ["calibration.micDefault"] = new[] { "pc", "phone", "ear" }, ["playback.streamRate"] = new[] { "48000", "96000" } };     // 0.4.9 F77     // 0.1.3

    public static object StatusDto(Services s, bool admin = false) => new
    {
        appVersion = WavWizInfo.Version, artCv = Library.ArtService.UrlVersion, channel = WavWizInfo.Channel, display = WavWizInfo.DisplayName, beta = true,
        uptimeSec = (long)(DateTime.UtcNow - s.Started).TotalSeconds, bind = s.Cfg.BindAddress, listen = Net.NetworkHelper.Listening(s.Cfg),   // 0.6.8-#9
        ports = new { http = s.Cfg.HttpPort, https = s.Cfg.HttpsPort, audio = s.Audio.Port, clock = s.Clock.Port },
        ffmpeg = new { ok = File.Exists(s.FfmpegPath) || s.FfmpegPath == "ffmpeg", path = s.FfmpegPath },
        tls = new { enabled = s.Ca.Enabled, state = TlsState(s), error = s.Ca.Enabled ? null : s.TlsAutoError, trustedDevices = Tls.PhoneTrust.List(s.Db), rootSha256 = s.Ca.RootSha256, expires = s.Ca.ServerCertExpires, renewalError = s.Ca.LastRenewalError, remote = admin ? s.RemoteTls?.Status() : s.RemoteTls?.PublicStatus() },   // F261-A L4: host name and errors for admins only
        library = new { tracks = s.Library.TrackCount(), scanning = s.Scanning, progress = s.Library.Progress is { } p ? new { done = p.Done, total = p.Total, root = p.Root } : null },
        playersConnected = s.Audio.Sessions.Count, state = s.Conductor.State.ToString().ToLowerInvariant(),
        warnings = Warnings(s),
    };

    /// <summary>F274: "on", "error" (the automatic set-up failed) or "off" (manual: loopback / Docker bridge without an advertise address).</summary>
    public static string TlsState(Services s) => s.Ca.Enabled ? "on" : s.TlsAutoError != null ? "error" : "off";

    private static List<string> Warnings(Services s)
    {
        var w = new List<string>();
        if (!File.Exists(s.FfmpegPath) && s.FfmpegPath != "ffmpeg") w.Add("ffmpeg was not found - playback and library scanning will not work. Re-run the installer (Repair).");
        if (Convert.ToInt32(s.Db.Scalar("SELECT COUNT(*) FROM library_root")) == 0) w.Add("No music folders yet - add one in Settings > Library.");
        if (s.Audio.Sessions.Count == 0) w.Add("No player is connected - start WavWiz Player on a PC with speakers.");
        // F274 W2: not a warning any more (it is on by default); only a failed automatic set-up is shown, and it says music is fine
        if (!s.Ca.Enabled && s.TlsAutoError != null) w.Add($"Secure connection for phones couldn't be set up: {s.TlsAutoError}. Music works normally. Settings > Devices > Phone & HTTPS > Set up secure connection.");
        return w;
    }

    public static void Map(RouteGroupBuilder g, WebApplication app, Services s)
    {
        g.MapGet("/status", (HttpContext c) => Results.Json(StatusDto(s, ZoneApi.IsAdmin(c)))).Req(Role.View);

        // ---- library ----
        g.MapGet("/library/roots", () => Results.Json(s.Library.Roots())).Req(Role.View);
        g.MapPost("/library/roots", async (HttpContext c) =>
        {
            var b = await c.Request.Body(); var path = (b.Str("path") ?? "").Trim();
            var nasErr = s.Nas?.EnsureFor(path, true);       // 0.1.3: connect a password-protected share first
            var problem = Library.LibraryService.RootProblem(path); if (problem != null && nasErr != null) problem = nasErr; if (problem != null) return Ext.Bad(problem);
            try { var id = s.Library.AddRoot(path); StartScan(s); return Results.Json(new { id }); }
            catch (Exception e) when (e is InvalidOperationException or Microsoft.Data.Sqlite.SqliteException) { return Ext.Bad(e.Message.Contains("UNIQUE") ? "That folder is already in the library." : e.Message, 409); }
        }).Req(Role.Admin);
        g.MapDelete("/library/roots/{id:long}", (long id) => { s.Library.RemoveRoot(id); s.Events.Publish("library"); return Results.Json(new { ok = true }); }).Req(Role.Admin);
        g.MapPost("/library/rescan", () => { StartScan(s); return Results.Json(new { ok = true }); }).Req(Role.Control);
        g.MapGet("/library/status", () => Results.Json(new { scanning = s.Scanning, tracks = s.Library.TrackCount(), progress = s.Library.Progress is { } p ? new { done = p.Done, total = p.Total, root = p.Root } : null, last = s.LastScan })).Req(Role.View);
        g.MapGet("/library/tree", (string? node) => Results.Json(s.Library.Tree(node))).Req(Role.View);
        g.MapGet("/library/search", (string? q, int? limit) => Results.Json(s.Library.Search(q ?? "", limit ?? 50))).Req(Role.View);

        // ---- 0.1.3: logins for password-protected network shares (NAS) ----
        g.MapGet("/library/nas", () => Results.Json(new { available = s.Nas?.Available ?? false, shares = s.Nas?.List() ?? new() })).Req(Role.Admin);
        g.MapPost("/library/nas", async (HttpContext c) =>
        {
            var b = await c.Request.Body(); if (s.Nas == null) return Ext.Bad("not available", 409);
            var err = s.Nas.Save(b.Str("share") ?? "", b.Str("user") ?? "", b.Str("password") ?? "");
            if (err != null) return Ext.Bad(err);
            s.Events.Publish("library"); return Results.Json(new { ok = true, message = "Connected and saved. You can add folders from this share now." });
        }).Req(Role.Admin);
        g.MapPost("/library/nas/remove", async (HttpContext c) => { var b = await c.Request.Body(); return Results.Json(new { ok = s.Nas?.Remove(b.Str("share") ?? "") ?? false }); }).Req(Role.Admin);
        g.MapPost("/library/nas/test", async (HttpContext c) => { var b = await c.Request.Body(); var err = s.Nas?.EnsureFor(b.Str("share") ?? "", true); return Results.Json(new { ok = err == null, error = err }); }).Req(Role.Admin);

        // ---- settings ----
        g.MapGet("/settings", () => Results.Json(s.Db.Query("SELECT key,value_json FROM setting WHERE key NOT LIKE 'admin.%' ORDER BY key", r => (K: r.GetString(0), V: r.GetString(1))).Select(x => (x.K, V: TryJson(x.V))).Where(x => x.V.HasValue).ToDictionary(x => x.K, x => x.V!.Value))).Req(Role.View);
        g.MapPut("/settings", async (HttpContext c) =>
        {
            var b = await c.Request.Body(); if (b.ValueKind != JsonValueKind.Object) return Ext.Bad("expected an object of settings");
            foreach (var p in b.EnumerateObject())
            {
                if (NumericSettings.TryGetValue(p.Name, out var rng)) { if (p.Value.ValueKind != JsonValueKind.Number || p.Value.GetDouble() < rng.Min || p.Value.GetDouble() > rng.Max) return Ext.Bad($"{p.Name} must be a number between {rng.Min} and {rng.Max}"); }
                else if (BoolSettings.Contains(p.Name)) { if (p.Value.ValueKind is not (JsonValueKind.True or JsonValueKind.False)) return Ext.Bad($"{p.Name} must be true or false"); }
                else if (ChoiceSettings.TryGetValue(p.Name, out var ch)) { if (p.Value.ValueKind != JsonValueKind.String || !ch.Contains(p.Value.GetString())) return Ext.Bad($"{p.Name} must be one of: {string.Join(", ", ch)}"); }
                else if (StringSettings.Contains(p.Name)) { var max = p.Name == "acoustid.apiKey" ? 80 : 60; if (p.Value.ValueKind != JsonValueKind.String || p.Value.GetString()!.Length > max) return Ext.Bad($"{p.Name} must be text up to {max} characters"); }
                else return Ext.Bad($"unknown setting {p.Name}");
            }
            foreach (var p in b.EnumerateObject()) s.Db.SetSetting(p.Name, p.Value.GetRawText());
            if (b.TryGetProperty("spotify.enabled", out _)) s.Spotify?.Apply();
            if (b.TryGetProperty(Receivers.AirPlayReceiver.EnabledKey, out _)) { if (s.ZoneRecv != null) s.ZoneRecv.Sync(); else if (s.AirPlay is { } apS) { if (apS.HouseEnabled) apS.Start(); else apS.Stop(); } s.Discovery?.AnnounceSoon(); }   // HWMP-156: AirPlay switch stops/starts the house receiver now
            if (b.TryGetProperty("airplay.levelDb", out var apLv) && apLv.ValueKind == JsonValueKind.Number) s.AirPlay?.SetLevelDb(apLv.GetDouble());
            if (b.TryGetProperty("spotify.levelDb", out var spLv) && spLv.ValueKind == JsonValueKind.Number) s.Spotify?.SetLevelDb(spLv.GetDouble());
            if (b.TryGetProperty("airplay.levelDb", out _) || b.TryGetProperty("spotify.levelDb", out _)) s.ZoneRecv?.ApplyLevels();   // 0.7.1 t2075: each zone's own name too, live
            if (b.TryGetProperty(Media.LiveLimiter.SettingKey, out _)) { s.AirPlay?.ApplyLevelGain(); s.Spotify?.ApplyLevelGain(); s.ZoneRecv?.ApplyLevels(); s.Inputs?.ApplyLevels(); }   // 0.7.2: limiter on/off, live
            s.Events.Publish("settings"); foreach (var z in s.Zones.Zones()) if (s.Audio.Get(z.PlayerId) is { } ps) s.Zones.PushZone(ps);
            // HWMP-108: a changed AirPlay / DLNA default delay reaches those speakers now (they are not player sessions, so PushZone above skips them)
            if (b.TryGetProperty("airplay.defaultLatencyMs", out _) || b.TryGetProperty("dlna.defaultLatencyMs", out _))
                foreach (var z in s.Zones.Zones()) if (z.PlayerId.StartsWith("airplay:", StringComparison.Ordinal) || z.PlayerId.StartsWith("dlna:", StringComparison.Ordinal)) s.Zones.ExternalPatched?.Invoke(z.PlayerId);
            return Results.Json(new { ok = true });
        }).Req(Role.Admin);

        // ---- 0.1.1: AirPlay / Spotify Connect ----
        g.MapGet("/receivers", () => Results.Json(ReceiversDto(s))).Req(Role.View);
        // 0.4.9 F78: the Devices "Casting" bar - a phone is sending to "WavWiz – Everywhere" (house AirPlay or Spotify Connect); Stop ends it
        g.MapGet("/cast", () => Results.Json(CastDto(s))).Req(Role.View);
        g.MapPost("/cast/stop", () => { s.AirPlay?.StopCast(); s.Spotify?.StopCast(); s.Events.Publish("zones"); return Results.Json(CastDto(s)); }).Req(Role.Control);
        // 0.4.0 Stage 4: one AirPlay / Spotify Connect name per zone ("WavWiz – <zone>"); off by default per zone
        g.MapGet("/receivers/zones", () => Results.Json(new { zones = s.ZoneRecv?.View() ?? new List<object>() })).Req(Role.View);
        g.MapPut("/receivers/zones/{id:long}", async (long id, HttpContext c) =>
        {
            if (s.ZoneRecv == null) return Ext.Bad("receivers are not available", 409);
            var b = await c.Request.Body();
            bool? Flag(string k) => b.TryGetProperty(k, out var v) && v.ValueKind is JsonValueKind.True or JsonValueKind.False ? v.GetBoolean() : null;
            var err = s.ZoneRecv.Set(id, Flag("airplay"), Flag("spotify")); if (err != null) return Ext.Bad(err, 404);
            return Results.Json(new { ok = true, zones = s.ZoneRecv.View() });
        }).Req(Role.Admin);
        g.MapGet("/live/art/{kind}", (string kind) =>
        {
            var a = kind == "airplay" ? s.AirPlay?.Art : kind == "spotify" ? s.Spotify?.Art : s.ZoneRecv?.ArtOf(kind);
            return a is { } x ? Results.Bytes(x.Bytes, x.Type) : Results.NotFound();
        }).Req(Role.View);

        // ---- TLS ----
        g.MapPost("/tls/enable", async (HttpContext c) =>
        {
            var b = await c.Request.Body();
            if (!IPAddress.TryParse(s.Cfg.BindAddress, out var ip) || IPAddress.IsLoopback(ip) && b.Bool("allowLoopback") != true)
                return Ext.Bad("Choose the PC's LAN address first (installer or server.json 'bindAddress'); a certificate for 127.0.0.1 is useless on a phone.", 409);
            try { s.Ca.Enable(ip, b.Bool("recreate") == true); } catch (Exception e) { return Ext.Bad("Could not create the certificate: " + e.Message, 500); }
            s.TlsAutoError = null;
            if (b.Bool("recreate") == true) Tls.PhoneTrust.Clear(s.Db);   // F274 3.7: a new CA = every phone sets up again
            return Results.Json(new { ok = true, rootSha256 = s.Ca.RootSha256, setupUrl = $"http://{PhoneApi.PhoneHost(c, s)}:{s.Cfg.HttpPort}/tls/setup", note = "HTTPS uses the new certificate for new connections; restart the WavWiz service to apply it to the HTTPS port immediately." });
        }).Req(Role.Admin);

        // F274 3.5: "Secure connection ✓" reported by a phone. Anonymous, but only over HTTPS (which proves the phone trusts the CA) from a
        // home-network / Tailscale address, 10 a minute per address, 20 devices kept. It stores a label and a date and grants nothing.
        g.MapPost("/tls/trusted", async (HttpContext c) =>
        {
            c.Response.Headers["Access-Control-Allow-Origin"] = "*";
            var ip = c.Connection.RemoteIpAddress;
            if (!Tls.PhoneTrust.AcceptsSource(c.Request.IsHttps, ip, s.Cfg.ExtraAllowedSubnets)) return Ext.Bad("Only a phone on the secure address can report this.", 403);
            if (!Tls.PhoneTrust.Allow(ip!.ToString())) return Ext.Bad("Too many reports. Try again in a minute.", 429);
            var b = await c.Request.Body();
            Tls.PhoneTrust.Record(s.Db, b.ValueKind == System.Text.Json.JsonValueKind.Object && b.TryGetProperty("device", out var d) && d.ValueKind == System.Text.Json.JsonValueKind.String ? d.GetString() : null);
            return Results.Json(new { ok = true });
        }).Anon();

        // F261: remote HTTPS identity (default off). Tailscale needs the one-time Certificate Transparency acknowledgement; the PFX password is DPAPI-protected, never in server.json or logs.
        g.MapPost("/tls/remote", async (HttpContext c) =>
        {
            var b = await c.Request.Body(); var rt = s.RemoteTls; if (rt == null) return Ext.Bad("Remote HTTPS is unavailable.", 503);
            var mode = (b.Str("mode") ?? "off").Trim().ToLowerInvariant();
            if (mode is not ("off" or "tailscale" or "pfx")) return Ext.Bad("mode must be off, tailscale or pfx", 400);
            if (mode == "tailscale" && string.IsNullOrWhiteSpace(s.Cfg.RemoteCertCtAcknowledgedAt))
            {
                if (b.Bool("acknowledgeCt") != true) return Results.Json(new { ok = false, needsAck = true, error = "Acknowledge the Certificate Transparency disclosure first.", disclosure = Tls.RemoteCertStore.CtDisclosure }, statusCode: 409);
                s.Cfg.RemoteCertCtAcknowledgedAt = DateTimeOffset.UtcNow.ToString("o");
            }
            if (b.Str("host") is { } host) s.Cfg.RemoteHost = Tls.RemoteCertStore.NormalizeHost(host);
            if (b.Str("certPath") is { } cp) s.Cfg.RemoteCertPath = string.IsNullOrWhiteSpace(cp) ? null : cp.Trim();
            if (b.Str("pfxPassword") is { } pw) { try { rt.SetPfxPassword(pw); } catch (InvalidOperationException e) { return Ext.Bad(e.Message, 409); } }
            s.Cfg.RemoteCertMode = mode; try { s.Cfg.SaveRemoteCertKeys(); } catch (InvalidOperationException e) { return Ext.Bad(e.Message, 500); }   // F261-A M1: never cfg.Save()
            await rt.RefreshAsync();
            return Results.Json(new { ok = true, remote = rt.Status() });
        }).Req(Role.Admin);

        PhoneApi.Map(app, s);

        app.MapGet("/tls/root-ca.crt", () => s.Ca.RootDer is { } d ? Results.File(d, "application/x-x509-ca-cert", Tls.LocalCa.CaFileName) : Results.NotFound()).Anon();
        app.MapGet("/tls/root-ca.mobileconfig", (HttpContext c) => s.Ca.Enabled ? Results.File(Encoding.UTF8.GetBytes(s.Ca.MobileConfig(PhoneApi.PhoneHost(c, s))), "application/x-apple-aspen-config", Tls.LocalCa.MobileConfigFileName) : Results.NotFound()).Anon();

        // ---- WebSocket: UI events ----
        app.Map("/ws", async (HttpContext c) =>
        {
            if (!c.WebSockets.IsWebSocketRequest) return Results.StatusCode(400);
            using var ws = await c.WebSockets.AcceptWebSocketAsync();
            var (id, reader) = s.Events.Subscribe();
            // 0.2.3 U11: a revoked session loses its live event feed at once (its reconnect is refused, so the page goes back to sign-in/pairing)
            using var cut = CancellationTokenSource.CreateLinkedTokenSource(c.RequestAborted); var me = c.Who()?.TokenId;
            Action<long> onRevoke = t => { if (t == me) try { cut.Cancel(); } catch { } };
            s.Auth.Revoked += onRevoke;
            try
            {
                await Send(ws, JsonSerializer.Serialize(new { type = "hello", data = new { appVersion = WavWizInfo.Version, channel = WavWizInfo.Channel } }));
                var recv = Task.Run(async () => { var buf = new byte[1024]; try { while (ws.State == WebSocketState.Open) { var r = await ws.ReceiveAsync(buf, cut.Token); if (r.MessageType == WebSocketMessageType.Close) break; } } catch { } });
                await foreach (var m in reader.ReadAllAsync(cut.Token)) { await Send(ws, m); if (recv.IsCompleted) break; }
            }
            catch (OperationCanceledException) { }
            catch (WebSocketException) { }
            finally { s.Auth.Revoked -= onRevoke; s.Events.Unsubscribe(id); if (cut.IsCancellationRequested && !c.RequestAborted.IsCancellationRequested) try { ws.Abort(); } catch { } }
            return Results.Empty;
        }).Req(Role.View);

        // ---- WebSocket: phone clock sync for calibration (NTP-style) ----
        app.Map("/ws/clock", async (HttpContext c) =>
        {
            if (!c.WebSockets.IsWebSocketRequest) return Results.StatusCode(400);
            using var ws = await c.WebSockets.AcceptWebSocketAsync(); var buf = new byte[512];
            try
            {
                while (ws.State == WebSocketState.Open)
                {
                    var r = await ws.ReceiveAsync(buf, c.RequestAborted); if (r.MessageType == WebSocketMessageType.Close) break;
                    long t1 = s.Conductor.Clock.NowUs;
                    using var d = JsonDocument.Parse(buf.AsMemory(0, r.Count)); var root = d.RootElement;
                    await Send(ws, JsonSerializer.Serialize(new { type = "clock.pong", seq = root.Long("seq") ?? 0, t0 = root.Num("t0") ?? 0, t1, t2 = s.Conductor.Clock.NowUs }));
                }
            }
            catch { }
            return Results.Empty;
        }).Req(Role.Control);
    }

    private static Task Send(WebSocket ws, string text) => ws.SendAsync(Encoding.UTF8.GetBytes(text), WebSocketMessageType.Text, true, CancellationToken.None);

    internal static string QrSvg(string text)
    {
        using var gen = new QRCoder.QRCodeGenerator(); using var data = gen.CreateQrCode(text, QRCoder.QRCodeGenerator.ECCLevel.M);
        return new QRCoder.SvgQRCode(data).GetGraphic(4);
    }

    public static void StartScan(Services s)
    {
        if (s.Scanning) return; s.Scanning = true; s.Events.Publish("library");
        _ = Task.Run(() =>
        {
            try { s.Nas?.EnsureAll(); } catch { /* the scan reports unreachable folders */ }
            try { s.LastScan = s.Library.Scan(s.Stop.Token); }
            catch (Exception e) { s.LastScan = new Library.ScanResult(0, 0, 0, 0, 1, TimeSpan.Zero, new() { e.Message }); }
            finally { s.Scanning = false; s.Events.Publish("library"); }
            if (!s.Stop.IsCancellationRequested) Library.OnlineArtLookup.AfterScan(s.Art, s.Library);   // Phase 3: the lookup runs after the scan, not while browsing
        });
    }

    public static object CastDto(Services s)
    {
        string? kind = s.AirPlay is { InSession: true } ? "airplay" : s.Spotify is { InSession: true } ? "spotify" : null;
        if (kind == null) return new { active = false };
        var sender = kind == "airplay" ? s.AirPlay!.LastSender : null; if (sender != null && System.Text.RegularExpressions.Regex.IsMatch(sender, "^[0-9A-Fa-f]{8,}$")) sender = null;   // a DACP id is not a name
        var (title, artist) = kind == "airplay" ? (s.AirPlay!.Title, s.AirPlay.Artist) : (s.Spotify!.Meta?.Title, s.Spotify.Meta?.Artist);
        var zones = new List<long>(); try { foreach (var (id, _) in s.Links.ZoneList()) if (s.Links.PlaybackId(id) == Playback.Conductor.DefaultGroupId) zones.Add(id); } catch { }
        return new { active = true, kind, name = kind == "airplay" ? Receivers.AirPlayReceiver.Name : Receivers.SpotifyReceiver.Name, sender, title, artist, zones };
    }
    public static object ReceiversDto(Services s)
    {
        var win = OperatingSystem.IsWindows();
        var apPath = s.AirPlay?.ExePath ?? WavWiz.Server.Receivers.HelperHints.ReceiverPath(AppContext.BaseDirectory, "wavwiz-airplay", win);
        var spPath = s.Spotify?.ExePath ?? WavWiz.Server.Receivers.HelperHints.ReceiverPath(AppContext.BaseDirectory, "librespot", win);
        var apSt = WavWiz.Server.Receivers.HelperHints.Status(s.AirPlay?.Installed ?? false, apPath, s.AirPlay?.LastError, win);
        var spSt = WavWiz.Server.Receivers.HelperHints.Status(s.Spotify?.Installed ?? false, spPath, s.Spotify?.LastError, win);
        return new
        {
            airplay = new { name = Receivers.AirPlayReceiver.Name, enabled = s.AirPlay?.HouseEnabled ?? s.Cfg.AirPlay, installed = s.AirPlay?.Installed ?? false, running = s.AirPlay?.Running ?? false, ready = s.AirPlay?.Ready ?? false, port = s.Cfg.AirPlayPort, inSession = s.AirPlay?.InSession ?? false, title = s.AirPlay?.Title, lastSender = s.AirPlay?.LastSender, levelDb = s.AirPlay?.LevelDb ?? 0, lastError = s.AirPlay?.LastError, restarts = s.AirPlay?.Restarts ?? 0, path = apPath, hint = apSt.Hint, shortHint = apSt.ShortHint },
            houseReady = s.ZoneRecv?.HouseAllowed ?? true,   // 0.7.1 t2078u: false = "WavWiz – Everywhere" hidden until a connected speaker is checked onto a queue
            spotify = new { name = Receivers.SpotifyReceiver.Name, enabled = s.Spotify?.Enabled ?? false, installed = s.Spotify?.Installed ?? false, running = s.Spotify?.Running ?? false, port = s.Cfg.SpotifyPort, inSession = s.Spotify?.SessionActive ?? false, title = s.Spotify?.Title, user = s.Spotify?.User, levelDb = s.Spotify?.LevelDb ?? 0, zeroconfFallback = s.Spotify?.ZeroconfFallback ?? false, lastError = s.Spotify?.LastError, restarts = s.Spotify?.Restarts ?? 0, path = spPath, hint = spSt.Hint, shortHint = spSt.ShortHint, hookInstalled = s.Spotify?.HookInstalled ?? false, hookPath = s.Spotify?.HookPath },
        };
    }
    /// <summary>One bad stored value must not break GET /settings.</summary>
    static JsonElement? TryJson(string v) { try { return JsonDocument.Parse(v).RootElement.Clone(); } catch (JsonException) { return null; } }
}
