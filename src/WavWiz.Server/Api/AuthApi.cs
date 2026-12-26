using System.Text.Json;
using WavWiz.Core;
namespace WavWiz.Server.Api;

public static class AuthApi
{
    public static void Map(RouteGroupBuilder g, Services s)
    {
        g.MapGet("/ping", (HttpContext c) => { c.Response.Headers["Access-Control-Allow-Origin"] = "*"; return Results.Json(new { ok = true, app = "wavwiz", version = WavWizInfo.Version, https = c.Request.IsHttps }); }).Anon();
        g.MapGet("/discover", (HttpContext c) => { c.Response.Headers["Access-Control-Allow-Origin"] = "*"; var b = s.Beacon(); return Results.Json(new { app = "wavwiz", id = b.Id, name = b.Name, host = string.IsNullOrEmpty(b.Host) ? c.Connection.LocalIpAddress?.ToString() : b.Host, httpPort = b.HttpPort, httpsPort = b.HttpsPort, audioPort = b.AudioPort, version = b.Version }); }).Anon();

        g.MapPost("/auth/ws-ticket", (HttpContext c) => Results.Json(new { ticket = s.Auth.IssueWsTicket(c.Who()!) })).Req(Role.View);

        g.MapGet("/auth/state", (HttpContext c) =>
        {
            var w = c.Who();
            // Premium r5: name the device and the person, not the IP ("Trevor · Admin", "Chrome on PCBOXV3D")
            var devName = w?.Name;
            if (w != null && w.PlayerId == null && Ext.IsRawDeviceName(w.Name)) { devName = c.DeviceName(); s.Db.Exec("UPDATE api_token SET name=$n WHERE id=$i", ("$n", devName), ("$i", w.TokenId)); }
            var who = w?.UserName ?? (w != null && w.PlayerId == null && (w.Elevated ? w.BaseRole : w.Role) == Role.Admin ? s.Auth.Users().FirstOrDefault(u => u.Owner)?.Name : null);
            return Results.Json(new
            {
                appVersion = WavWizInfo.Version, artCv = Library.ArtService.UrlVersion, channel = WavWizInfo.Channel, display = WavWizInfo.DisplayName, beta = true,
                setupRequired = s.Auth.SetupRequired, thisMachine = AuthService.IsThisMachine(c.Connection.RemoteIpAddress),
                machineName = AuthService.IsThisMachine(c.Connection.RemoteIpAddress) ? Environment.MachineName : null,   // 0.7.3: pcname.js shows "This PC" for this PC's own inputs
                headless = s.Cfg.Headless, serverOs = OperatingSystem.IsWindows() ? "windows" : OperatingSystem.IsLinux() ? "linux" : "other",
                claim = s.Auth.SetupRequired && s.Claim is { Enabled: true } cl ? new { windowSecondsLeft = cl.WindowSecondsLeft, codeRequired = !cl.WindowOpen, file = cl.FilePath } : null,
                authenticated = w != null && w.Role != Role.Player, role = w?.Role.ToString().ToLowerInvariant(), name = devName, deviceName = devName,
                elevated = w?.Elevated ?? false, baseRole = w == null ? null : (w.Elevated ? w.BaseRole : w.Role).ToString().ToLowerInvariant(),
                userId = w?.UserId, userName = who, zones = w?.Zones, https = c.Request.IsHttps, tlsEnabled = s.Ca.Enabled, serverName = s.DisplayName, serverId = s.ServerId,
            });
        }).Anon();

        // First run: ONLY from the PC running the server, and only while no password exists. Nothing secret is generated or displayed by the installer.
        g.MapPost("/auth/setup", async (HttpContext c) =>
        {
            if (!s.Auth.SetupRequired) return Ext.Bad("Setup is already done.", 409);
            var b = await c.Request.Body();
            bool local = AuthService.IsThisMachine(c.Connection.RemoteIpAddress);
            // F166: headless (Linux/Docker): any home-network browser during the 15-min window, or with the code from claim.txt afterwards (LAN-only is enforced by the pipeline)
            if (!local && !(s.Claim?.Allows(b.Str("claimCode")) ?? false))
            {
                if (s.Claim is { Enabled: true }) { var ip = c.Client(); if (s.Auth.IsLimited(ip)) return Ext.Bad("Too many attempts. Wait a minute and try again.", 429); if (!string.IsNullOrWhiteSpace(b.Str("claimCode"))) s.Auth.NoteFailure(ip); return Ext.Bad($"The 15-minute setup window has closed. Enter the claim code from {s.Claim.FilePath} on the server (or restart it to reopen the window).", 403); }
                return Ext.Bad("First-time setup can only be done on the PC that runs the WavWiz server. Open WavWiz there and set the password.", 403);
            }
            var err = s.Auth.SetPassword(b.Str("password") ?? ""); if (err != null) return Ext.Bad(err);
            s.Claim?.Done();
            c.SetSession(s.Auth.CreateOwnerToken(c.DeviceName()));
            return Results.Json(new { ok = true });
        }).Anon();

        g.MapPost("/auth/login", async (HttpContext c) =>
        {
            var ip = c.Client();
            if (s.Auth.IsLimited(ip)) return Ext.Bad("Too many attempts. Wait a minute and try again.", 429);
            var b = await c.Request.Body();
            if (s.Auth.SetupRequired) return Ext.Bad("Set the password first (on the server PC).", 409);
            if (!s.Auth.CheckPassword(b.Str("password") ?? "")) { s.Auth.NoteFailure(ip); return Ext.Bad("That password is not right.", 401); }
            var tok = s.Auth.CreateOwnerToken(c.DeviceName()); c.SetSession(tok);
            return Results.Json(new { ok = true, token = b.Bool("wantToken") == true ? tok : null });
        }).Anon();

        // 0.2.0 item 31: "Sign in as admin…" / "Leave admin mode" on the CURRENT token (no sign-out, no new pairing code, the speaker identity stays)
        g.MapPost("/auth/elevate", async (HttpContext c) =>
        {
            var ip = c.Client(); if (s.Auth.IsLimited(ip)) return Ext.Bad("Too many attempts. Wait a minute and try again.", 429);
            var w = c.Who()!; var b = await c.Request.Body();
            var err = s.Auth.Elevate(w, b.Str("password") ?? "");
            if (err != null) { s.Auth.NoteFailure(ip); return Ext.Bad(err, 401); }
            return Results.Json(new { ok = true, role = "admin", elevated = !w.IsAdmin || w.Elevated });
        }).Req(Role.View);
        g.MapPost("/auth/leave-admin", (HttpContext c) =>
        {
            var w = c.Who()!; var err = s.Auth.LeaveAdmin(w);
            return err != null ? Ext.Bad(err, 409) : Results.Json(new { ok = true, role = w.BaseRole.ToString().ToLowerInvariant() });
        }).Req(Role.View);

        g.MapPost("/auth/logout", (HttpContext c) =>
        {
            var w = c.Who(); if (w != null && c.Request.Cookies.ContainsKey(WavWiz.Core.WavWizInfo.SessionCookie)) s.Auth.Revoke(w.TokenId);
            c.Response.Cookies.Delete(WavWiz.Core.WavWizInfo.SessionCookie, new CookieOptions { Path = "/" }); return Results.Json(new { ok = true });
        }).Req(Role.View);

        g.MapPost("/pairing/code", () => { var (code, exp) = s.Auth.NewPairingCode(); return Results.Json(new { code, expires = exp }); }).Req(Role.Admin);

        g.MapPost("/auth/pair", async (HttpContext c) =>
        {
            var ip = c.Client(); if (s.Auth.IsLimited(ip)) return Ext.Bad("Too many attempts. Wait a minute and try again.", 429);
            var b = await c.Request.Body(); var code = (b.Str("code") ?? "").Trim();
            if (!s.Auth.ConsumePairingCode(code)) { s.Auth.NoteFailure(ip); return Ext.Bad("That code is wrong or has expired. Ask for a new one.", 401); }
            var name = (b.Str("name") ?? "Phone"); if (name.Length > 40) name = name[..40];
            var tok = s.Auth.CreateToken(name, Role.Control); c.SetSession(tok, 365);
            return Results.Json(new { ok = true, role = "control", token = b.Bool("wantToken") == true ? tok : null });
        }).Anon();

        // A player proves it is on this PC (loopback) or presents a pairing code; it receives a token that can ONLY open the audio connection.
        g.MapPost("/auth/pair-player", async (HttpContext c) =>
        {
            var ip = c.Client(); var b = await c.Request.Body();
            var pid = b.Str("playerId") ?? ""; if (pid.Length is 0 or > 64 || !pid.All(ch => char.IsLetterOrDigit(ch) || ch is '-' or '_')) return Ext.Bad("bad player id");
            bool local = !s.Cfg.TestTreatAllClientsAsRemote && AuthService.IsThisMachine(c.Connection.RemoteIpAddress);
            if (!local)
            {
                if (s.Auth.IsLimited(ip)) return Ext.Bad("Too many attempts. Wait a minute and try again.", 429);
                if (!s.Auth.ConsumePairingCode((b.Str("code") ?? "").Trim())) { s.Auth.NoteFailure(ip); return Ext.Bad("That code is wrong or has expired. Create a new one in Settings > Devices > Pair a phone or a PC player.", 401); }
            }
            s.Db.Exec("UPDATE api_token SET revoked=1 WHERE player_id=$p", ("$p", pid));
            var tok = s.Auth.CreateToken("Player " + (b.Str("name") ?? pid), Role.Player, pid);
            // 0.6.9 #15: a code from an administrator also opens the Player WINDOW (a normal paired Control session, like a phone that typed the code),
            // so the window never lands on the sign-in page. 0.7.1 t2072: pairing on the server PC itself (no code) also gets one once the administrator
            // password exists - a normal NON-admin Control session, like a paired phone (admin still needs the password). Never before setup (the window
            // shows the setup page), never on a headless/Docker server, never from a Docker bridge address, never under TestTreatAllClientsAsRemote.
            var ui = !local || LocalWindowSession(s.Cfg, s.Auth.SetupRequired, c.Connection.RemoteIpAddress, s.Cfg.InContainer)
                ? s.Auth.CreateToken(WindowName(b.Str("name") ?? pid), Role.Control) : null;
            return Results.Json(new { ok = true, token = tok, uiToken = ui, audioPort = s.Audio.Port, clockPort = s.Clock.Port });
        }).Anon();

        // 0.7.1 t2072: a Player that is already paired on the server PC asks for its window session later - on a fresh Server + Player install it pairs
        // BEFORE the admin password exists (so pair-player gave it none), and Players paired before 0.7.1 never got one. Only with the Player's own
        // token (Bearer, Role.Player) and only when LocalWindowSession allows it (this PC, setup done, not headless/container/bridge/test-remote).
        // The answer is a normal NON-admin Control session for the window.
        g.MapPost("/auth/window-session", (HttpContext c) =>
        {
            var w = c.Who()!;
            if (w.Role != Role.Player || string.IsNullOrEmpty(w.PlayerId)) return Ext.Bad("Only the WavWiz Player on this PC can ask for this.", 403);
            if (s.Auth.SetupRequired) return Ext.Bad("Set the administrator password first (in the WavWiz window on this PC).", 409);
            if (!LocalWindowSession(s.Cfg, false, c.Connection.RemoteIpAddress, s.Cfg.InContainer)) return Ext.Bad("Only the WavWiz Player on the server PC itself gets a window session this way. Ask the administrator to approve this PC, or pair with a code.", 403);
            return Results.Json(new { ok = true, uiToken = s.Auth.CreateToken(WindowName(w.Name), Role.Control) });
        }).Req(Role.None);

        // ---- 0.6.9 #15: pairing by approval (no code to type). See PairRequests for the rules. ----
        g.MapPost("/auth/pair-request", async (HttpContext c) =>
        {
            var ip = c.Client(); if (s.Auth.IsLimited(ip)) return Ext.Bad("Too many attempts. Wait a minute and try again.", 429);
            var b = await c.Request.Body();
            var kind = (b.Str("kind") ?? "player") == "window" ? PairRequests.Kind.Window : PairRequests.Kind.Player;
            var pid = b.Str("playerId");
            if (kind == PairRequests.Kind.Player && (pid == null || pid.Length is 0 or > 64 || !pid.All(ch => char.IsLetterOrDigit(ch) || ch is '-' or '_'))) return Ext.Bad("bad player id");
            if (kind == PairRequests.Kind.Window) pid = null;
            var name = (b.Str("name") ?? "").Trim(); if (name.Length == 0) name = kind == PairRequests.Kind.Player ? "PC speaker" : "Player window";
            var (e, secretOrErr) = s.PairReqs.Create(kind, pid, name, b.Str("machine") ?? "", ip);
            if (e == null) return Ext.Bad(secretOrErr!, 429);
            s.Events.Publish("pairing");
            return Results.Json(new { ok = true, id = e.Id, secret = secretOrErr, match = e.Match, expiresIn = (int)PairRequests.Ttl.TotalSeconds });
        }).Anon();

        g.MapPost("/auth/pair-request/{id}/poll", async (string id, HttpContext c) =>
        {
            var b = await c.Request.Body();
            var (st, e) = s.PairReqs.Poll(id, b.Str("secret") ?? "");
            if (e == null) return Results.Json(new { status = "expired" }, statusCode: 404);
            if (st == PairRequests.Status.Pending) return Results.Json(new { status = "pending", match = e.Match });
            if (st == PairRequests.Status.Denied) return Results.Json(new { status = "denied" });
            if (e.Kind == PairRequests.Kind.Window) { c.SetSession(e.UiToken!, 365); return Results.Json(new { status = "approved" }); }   // the page's own cookie; no token in the body
            return Results.Json(new { status = "approved", token = e.PlayerToken, uiToken = e.UiToken, audioPort = s.Audio.Port, clockPort = s.Clock.Port });
        }).Anon();

        g.MapGet("/pairing/requests", () => Results.Json(new
        {
            requests = s.PairReqs.Pending().Select(e => new { id = e.Id, kind = e.Kind == PairRequests.Kind.Player ? "player" : "window", name = e.Name, machine = e.Machine, from = e.Client, match = e.Match, createdAt = e.Created, expiresAt = e.Expires }),
        })).Req(Role.Admin);

        g.MapPost("/pairing/requests/{id}/{decision}", (string id, string decision, HttpContext c) =>
        {
            if (decision is not ("approve" or "deny")) return Ext.Bad("decision must be approve or deny");
            var e = s.PairReqs.Decide(id, decision == "approve", c.Who()?.Name ?? "admin", r =>
            {
                string? p = null;
                if (r.Kind == PairRequests.Kind.Player)
                {
                    s.Db.Exec("UPDATE api_token SET revoked=1 WHERE player_id=$p", ("$p", r.PlayerId!));
                    p = s.Auth.CreateToken("Player " + r.Name, Role.Player, r.PlayerId);
                }
                return (p, s.Auth.CreateToken(WindowName(r.Name), Role.Control));
            });
            if (e == null) return Ext.Bad("That request is no longer waiting (it was answered or it expired).", 404);
            s.Events.Publish("pairing");
            return Results.Json(new { ok = true, status = decision == "approve" ? "approved" : "denied" });
        }).Req(Role.Admin);

        g.MapGet("/tokens", () => Results.Json(s.Db.Query("SELECT id,name,role,created_at,last_used_at,revoked,player_id FROM api_token ORDER BY id DESC LIMIT 200",
            r => new { id = r.GetInt64(0), name = r.GetString(1), role = r.GetString(2), createdAt = r.GetString(3), lastUsedAt = r.IsDBNull(4) ? null : r.GetString(4), revoked = r.GetInt32(5) != 0, playerId = r.IsDBNull(6) ? null : r.GetString(6) }))).Req(Role.Admin);

        g.MapPost("/tokens", async (HttpContext c) =>
        {
            var b = await c.Request.Body(); var role = (b.Str("role") ?? "").ToLowerInvariant();
            if (role is not ("view" or "control" or "admin")) return Ext.Bad("role must be view, control or admin");
            var name = (b.Str("name") ?? "").Trim(); if (name.Length is 0 or > 60) return Ext.Bad("name must be 1-60 characters");
            return Results.Json(new { token = s.Auth.CreateToken(name, Enum.Parse<Role>(role, true)), note = "Copy it now. It cannot be shown again." });
        }).Req(Role.Admin);

        // Revoke a token. For a player token the open connection is also closed with "unauthorized" (the running player shows "not paired"); ?removeFromList=1 also forgets the device.
        g.MapDelete("/tokens/{id:long}", (long id, HttpContext c) =>
        {
            var pid = s.Db.Scalar("SELECT player_id FROM api_token WHERE id=$i", ("$i", id)) as string;
            s.Auth.Revoke(id);           // first: from here on a reconnect (cookie, Bearer or an already issued ws ticket) is refused
            var gone = s.Zones.RemoveOwnedBy(id, pid, c.Request.Query["removeFromList"] == "1");      // 0.2.3 U11: its speakers leave every list at once
            return Results.Json(new { ok = true, removed = gone.Count > 0, players = gone });
        }).Req(Role.Admin);

        g.MapPost("/auth/password", async (HttpContext c) =>
        {
            var b = await c.Request.Body();
            if (!s.Auth.CheckPassword(b.Str("current") ?? "")) { s.Auth.NoteFailure(c.Client()); return Ext.Bad("The current password is not right.", 401); }
            var err = s.Auth.SetPassword(b.Str("password") ?? ""); return err != null ? Ext.Bad(err) : Results.Json(new { ok = true });
        }).Req(Role.Admin);

        // 0.1.2: forgot-password on the server PC only — clears admin.password (library kept) and optionally sets a new one ≥8 chars.
        g.MapPost("/auth/reset-password", async (HttpContext c) =>
        {
            if (!AuthService.IsThisMachine(c.Connection.RemoteIpAddress))
                return Ext.Bad("The admin password can only be reset on the PC that runs the WavWiz server.", 403);
            var b = await c.Request.Body();
            var neu = b.Str("password") ?? "";
            if (neu.Length == 0)
            {
                s.Auth.ClearPassword();
                c.Response.Cookies.Delete(WavWiz.Core.WavWizInfo.SessionCookie, new CookieOptions { Path = "/" });
                return Results.Json(new { ok = true, setupRequired = true });
            }
            var err = s.Auth.SetPassword(neu); if (err != null) return Ext.Bad(err);
            c.SetSession(s.Auth.CreateOwnerToken(c.DeviceName()));
            return Results.Json(new { ok = true, setupRequired = false });
        }).Anon();
    }

    /// <summary>0.7.1 t2072: may a Player that paired on the server PC itself (no code) also get a window session? Only after the admin password exists,
    /// only on a Windows-style server with a real "this PC" (not headless, not in a container), only when the caller is not on a Docker bridge address
    /// (172.17-31: a container NATed to the host must never count as this PC) and never under TestTreatAllClientsAsRemote. The session is Role.Control.</summary>
    internal static bool LocalWindowSession(ServerConfig cfg, bool setupRequired, System.Net.IPAddress? remote, bool inContainer)
    {
        if (setupRequired || cfg.TestTreatAllClientsAsRemote || cfg.Headless || inContainer || remote == null) return false;
        var ip = remote.IsIPv4MappedToIPv6 ? remote.MapToIPv4() : remote;
        if (Net.NetworkHelper.IsDockerBridgeAddress(ip)) return false;
        return AuthService.IsThisMachine(ip);
    }

    /// <summary>0.6.9 #15: the token name the Players list shows for a Player window session.</summary>
    internal static string WindowName(string name) { var n = (name ?? "").Trim(); if (n.StartsWith("Player ", StringComparison.Ordinal)) n = n[7..]; if (n.Length > 40) n = n[..40]; return n + " (Player window)"; }
}
