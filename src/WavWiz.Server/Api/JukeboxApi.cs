using System.Text.Json;
using WavWiz.Server.Media;
namespace WavWiz.Server.Api;

/// <summary>0.3.0 §1 Jukebox (beta) and §2 Remote mode endpoints.</summary>
public static class JukeboxApi
{
    public static void Map(RouteGroupBuilder g, Services s)
    {
        var jb = s.Jukebox;
        g.MapGet("/jukebox/config", (HttpContext c) => Results.Json(jb.CfgDto((c.Items["auth"] as AuthInfo)?.Role == Role.Admin))).Req(Role.View);
        g.MapPut("/jukebox/config", async (HttpContext c) => { var b = await c.Request.Body(); if (b.ValueKind != JsonValueKind.Object) return Ext.Bad("expected an object"); var err = jb.Update(b); return err != null ? Ext.Bad(err) : Results.Json(jb.CfgDto(true)); }).Req(Role.Admin);
        g.MapGet("/jukebox", () => Results.Json(jb.State())).Req(Role.View);
        g.MapPost("/jukebox/start", async (HttpContext c) => { var b = await c.Request.Body();
            // 0.4.9 F76 fix: borrow the speakers picked in Start Jukebox (deviceIds), else the saved default speakers, for this session only
            // Premium (Dec 16 2026): zoneId "g:<zone id>" = play guests' songs in that normal zone until Stop; no speakers are borrowed.
            // Without zoneId (classic / TV start) nothing changes: the picked or default speakers are borrowed into the Jukebox zone.
            var zk = b.ValueKind == JsonValueKind.Object ? b.Str("zoneId") : null; zk = string.IsNullOrWhiteSpace(zk) ? null : zk.Trim();
            if (zk != null && !(zk.StartsWith("g:") && long.TryParse(zk.AsSpan(2), out var zid) && s.Zones.Groups().Any(z => z.Id == zid))) return Ext.Bad("Pick a zone for the Jukebox.", 404);
            var ids = zk != null ? null : b.ValueKind == JsonValueKind.Object ? (b.LongList("speakers") ?? b.LongList("deviceIds")) : null; ids ??= zk != null ? null : jb.Cfg().DefaultSpeakers is { } dflt ? s.Links.KnownDevices(dflt) : null;   // t2038u: removed defaults are skipped
            // HWMP-132: "speakers" (or a zoneId, resolved to that zone's speakers) routes those speakers onto the Jukebox's own conductor while it runs.
            // An older caller that sends only zoneId keeps working: the zone's speakers are the ones that play the Jukebox.
            var picked = b.ValueKind == JsonValueKind.Object ? b.LongList("speakers") : null;
            bool routed = false;
            if (picked != null) { ids = s.Links.KnownDevices(picked); routed = true; if (ids.Count == 0) return Ext.Bad("Pick at least one speaker for the Jukebox."); }
            else if (zk != null) { ids = s.Links.KnownDevices(s.Links.DevicesOf(zk) ?? new List<long>()); routed = true; }
            // deviceIds alone (classic / TV start, saved defaults) keeps the classic Jukebox zone borrow, including its OFF / ON switch.
            if (ids != null && !routed) { var e0 = s.Links.CheckDevices(ids); if (e0 != null) return Ext.Bad(e0); }
            var code = jb.Start(b.ValueKind == JsonValueKind.Object && b.TryGetProperty("theme", out var th) ? th : null, ids, zk, routed);
            jb.HostTokenId = (c.Items["auth"] as AuthInfo)?.TokenId ?? 0;   // 0.8.0 (review): this session is the big screen (Wi-Fi QR access)
            return Results.Json(new { ok = true, code, zoneKey = jb.ZoneKey, speakers = jb.Speakers }); }).Req(Role.Admin);
        // leaving the kiosk: admin, or the host PIN typed on the locked screen
        g.MapPost("/jukebox/stop", async (HttpContext c) =>
        {
            var b = await c.Request.Body(); var who = c.Items["auth"] as AuthInfo;
            if (who?.Role != Role.Admin && !jb.CheckPin(b.Str("pin"))) return Ext.Bad("That PIN isn't right.", 403);
            jb.Stop(); return Results.Json(new { ok = true });
        }).Req(Role.Control);
        g.MapPost("/jukebox/unlock", async (HttpContext c) => { var b = await c.Request.Body(); return jb.CheckPin(b.Str("pin")) ? Results.Json(new { ok = true }) : Ext.Bad("That PIN isn't right.", 403); }).Req(Role.Control);
        g.MapPost("/jukebox/lock", async (HttpContext c) => { var b = await c.Request.Body(); jb.SetLocked(b.Bool("locked") ?? true); return Results.Json(jb.State()); }).Req(Role.Control);
        g.MapPost("/jukebox/ban", async (HttpContext c) => { var b = await c.Request.Body(); var gId = b.Str("guest"); if (string.IsNullOrEmpty(gId)) return Ext.Bad("guest missing"); jb.Ban(gId); return Results.Json(new { ok = true }); }).Req(Role.Control);
        g.MapGet("/jukebox/board", () => Results.Json(jb.Board(true))).Req(Role.View);
        // 0.6.9 J3: host "Reset guests" - lifts bans and gives every guest (phone / network address) their full allowance again
        g.MapPost("/jukebox/guests/reset", () => { jb.ResetGuests(); return Results.Json(new { ok = true }); }).Req(Role.Control);
        // 0.6.9 J1: big-screen cover for a queued song - its own picture, else its album's cover (same rule as the Library album tile); 204 = none
        g.MapGet("/jukebox/art/{id:long}", async (long id, int? size, HttpContext c) => await JbCover(c, id, size)).Req(Role.View);
        // join QR for the big screen: the guest page with this session's code
        g.MapGet("/jukebox/qr.svg", (HttpContext c) => { c.Response.Headers.CacheControl = "no-store"; return jb.Running ? Results.Content(SystemApi.QrSvg(JoinUrl(c)), "image/svg+xml") : Results.NotFound(); }).Req(Role.View);
        // 0.8.0 t2311u: WIFI: join QR for the big screen. Password is not returned as JSON; do not log the payload.
        // 0.8.0 (review): the QR holds the Wi-Fi password, so only an administrator or the session that started the Jukebox (the big screen) gets it; 403 for anyone else.
        g.MapGet("/jukebox/wifi-qr.svg", (HttpContext c) => { c.Response.Headers.CacheControl = "no-store"; var who = c.Items["auth"] as AuthInfo;
            if (who == null || !jb.MayGetWifiQr(who.Role, who.TokenId)) return Ext.Bad("Only an administrator or the Jukebox screen can show the Wi-Fi QR.", 403);
            var p = jb.WifiQrPayload(); return p != null ? Results.Content(SystemApi.QrSvg(p), "image/svg+xml") : Results.NotFound(); }).Req(Role.View);
        // 0.6.8-#6d: the view-only TV page (guest code, no sign-in) shows the same join QR
        g.MapGet("/jukebox/guest/qr.svg", (HttpContext c) => { c.Response.Headers.CacheControl = "no-store"; return jb.Guest(c) ? Results.Content(SystemApi.QrSvg(JoinUrl(c)), "image/svg+xml") : Results.NotFound(); }).Anon();
        g.MapGet("/jukebox/join", (HttpContext c) => jb.Running ? Results.Json(new { url = JoinUrl(c) }) : Results.NotFound()).Req(Role.View);
        async Task<IResult> JbCover(HttpContext c, long id, int? size)
        {
            var t = s.Library.Track(id); if (t == null) return LibraryApi.Send(c, null, 120);
            var jpg = await s.Art.GetAsync(t, size ?? 192, c.RequestAborted);
            if (jpg == null && jb.AlbumArtTrack(id) is long aid && aid != id && s.Library.Track(aid) is { } at) jpg = await s.Art.GetAsync(at, size ?? 192, c.RequestAborted);
            return LibraryApi.Send(c, jpg, 120);
        }
        // ---- 0.6.9 #28 (t1878): Remote libraries in the Jukebox ----
        async Task<List<(QueueItem, string)>?> RemoteSongs(string q, CancellationToken ct)
        {
            var rs = s.Remote; if (rs == null || string.IsNullOrWhiteSpace(q) || !jb.RemoteOk()) return null;
            var labels = rs.Labels();
            var asks = rs.Ids().Select(async sid =>
            {
                using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct); cts.CancelAfter(TimeSpan.FromSeconds(3));
                try { return (await rs.SearchSongItems(sid, q.Trim(), 30, cts.Token)).Select(x => (x, labels.GetValueOrDefault(sid, "Remote"))).ToList(); }
                catch { return new List<(QueueItem, string)>(); }   // offline / slow server: Local results still come back
            }).ToList();
            return (await Task.WhenAll(asks)).SelectMany(x => x).ToList();
        }
        async Task<QueueItem?> RemoteSong(string rid, CancellationToken ct)
        {
            var i = rid.IndexOf(':'); if (s.Remote == null || i <= 0 || i == rid.Length - 1) return null;
            try { using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct); cts.CancelAfter(TimeSpan.FromSeconds(5)); return await s.Remote.SongItem(rid[..i], rid[(i + 1)..], cts.Token); }
            catch { return null; }
        }
        async Task<byte[]?> RemoteCover(string sid, string id, int size, CancellationToken ct)
        {
            try { return await s.Remote!.Cover(sid, id, Math.Clamp(size, 32, 512), ct); } catch { return null; }
        }
        string JoinUrl(HttpContext c) => $"http://{PhoneApi.PhoneHost(c, s)}:{s.Cfg.HttpPort}/jukebox.html?j={jb.Code}";

        // ---- guests: no sign-in, the session code only ----
        IResult Guard(HttpContext c, Func<IResult> f) => jb.Guest(c) ? f() : Results.Json(new { error = "This Jukebox link has ended. Scan the QR code on the big screen again." }, statusCode: 403);
        g.MapGet("/jukebox/guest/board", (HttpContext c, string? g) => Guard(c, () => Results.Json(jb.Board(false, g, jb.NetKey(c.Connection.RemoteIpAddress))))).Anon();   // 0.3.4: ?g=<guest id> marks this phone's picks
        // 0.6.9 #28 (t1878): Remote library songs are merged into Songs (Local first, the same song once); a slow or offline server is skipped
        g.MapGet("/jukebox/guest/search", async (HttpContext c, string? q) => !jb.Guest(c) ? Guard(c, () => Results.Ok()) : Results.Json(jb.Search(q ?? "", await RemoteSongs(q ?? "", c.RequestAborted)))).Anon();
        g.MapGet("/jukebox/guest/picks", (HttpContext c, int? n) => Guard(c, () => Results.Json(jb.Picks(n ?? 5)))).Anon();   // 0.3.4 H4: Retro CD B1-B5
        g.MapGet("/jukebox/guest/artist", (HttpContext c, string name) => Guard(c, () => Results.Json(jb.ArtistSongs(name)))).Anon();
        g.MapGet("/jukebox/guest/album", (HttpContext c, string artist, string album) => Guard(c, () => Results.Json(jb.AlbumSongs(artist, album)))).Anon();
        // cover art for guests: only songs from the allowed music
        // 0.6.9 J1: a song with no picture of its own gets its album's cover (the album's song that has one), like the big screen
        // 0.6.9 #28: the cover of a Remote library song for guests (search rows, Now playing, Up next) - only while Remote songs are allowed
        g.MapGet("/jukebox/guest/rart/{sid}/{id}", async (string sid, string id, int? size, HttpContext c) =>
            jb.Guest(c) && jb.RemoteOk() && s.Remote != null ? LibraryApi.Send(c, await RemoteCover(sid, id, size ?? 128, c.RequestAborted), 120) : Results.NotFound()).Anon();
        g.MapGet("/jukebox/guest/art/{id:long}", async (long id, int? size, HttpContext c) => jb.Guest(c) && jb.IsAllowed(id) ? await JbCover(c, id, size) : Results.NotFound()).Anon();
        g.MapPost("/jukebox/guest/add", async (HttpContext c) =>
        {
            if (!jb.Guest(c)) return Results.Json(new { error = "This Jukebox link has ended. Scan the QR code on the big screen again." }, statusCode: 403);
            var b = await c.Request.Body(); var gid = (b.Str("guest") ?? "").Trim(); var id = b.Long("trackId"); var rid = b.Str("rid");
            if (gid.Length is < 8 or > 64 || id == null && string.IsNullOrEmpty(rid)) return Ext.Bad("Something went wrong. Reload the page.");
            // 0.6.9 #28: a Remote library song ("server:song" from the search) is looked up on its server - title, artist and stream never come from the phone
            var (err, pos) = id != null ? jb.AddAt(gid, b.Str("name") ?? "", id.Value, jb.NetKey(c.Connection.RemoteIpAddress))
                : jb.AddRemoteAt(gid, b.Str("name") ?? "", jb.RemoteOk() ? await RemoteSong(rid!, c.RequestAborted) : null, jb.NetKey(c.Connection.RemoteIpAddress));
            return err != null ? Results.Json(new { error = err }, statusCode: 409) : Results.Json(new { ok = true, position = pos });
        }).Anon();
        // 0.6.9 J4: a guest removes one of their own picks that has not started yet
        g.MapPost("/jukebox/guest/remove", async (HttpContext c) =>
        {
            if (!jb.Guest(c)) return Results.Json(new { error = "This Jukebox link has ended. Scan the QR code on the big screen again." }, statusCode: 403);
            var b = await c.Request.Body(); var gid = (b.Str("guest") ?? "").Trim(); var id = b.Long("id");
            if (gid.Length is < 8 or > 64 || id == null) return Ext.Bad("Something went wrong. Reload the page.");
            var err = jb.RemovePick(gid, id.Value, jb.NetKey(c.Connection.RemoteIpAddress)); return err != null ? Results.Json(new { error = err }, statusCode: 409) : Results.Json(new { ok = true });
        }).Anon();
        g.MapPost("/jukebox/guest/vote", async (HttpContext c) =>
        {
            if (!jb.Guest(c)) return Results.Json(new { error = "This Jukebox link has ended." }, statusCode: 403);
            var b = await c.Request.Body(); var gid = (b.Str("guest") ?? "").Trim(); if (gid.Length is < 8 or > 64) return Ext.Bad("Something went wrong. Reload the page.");
            var (v, n, sk, err) = jb.Vote(gid, jb.NetKey(c.Connection.RemoteIpAddress)); return err != null ? Results.Json(new { error = err }, statusCode: 409) : Results.Json(new { votes = v, needed = n, skipped = sk });
        }).Anon();

        // ---- §2 remote mode: this device controls playback but plays nothing and is not a speaker card ----
        g.MapPut("/zones/{id:long}/remote", async (long id, HttpContext c) =>
        {
            var b = await c.Request.Body(); var on = b.Bool("remote") ?? true;
            var set = RemoteZones(s); if (on) set.Add(id); else set.Remove(id);
            s.Db.SetSetting("remote.zones", JsonSerializer.Serialize(set.OrderBy(x => x)));
            s.Zones.Patch(id, null, null, null, !on);
            s.Events.Publish("zones"); return Results.Json(new { ok = true, remote = on });
        }).Req(Role.Control);
    }
    public static HashSet<long> RemoteZones(Services s) { try { var j = s.Db.Setting("remote.zones"); return j == null ? new() : JsonSerializer.Deserialize<HashSet<long>>(j) ?? new(); } catch { return new(); } }
}
