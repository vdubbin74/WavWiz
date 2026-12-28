using WavWiz.Server.Library;
namespace WavWiz.Server.Api;

/// <summary>Settings > Music > Remote libraries (Subsonic / OpenSubsonic and Jellyfin) and Library "Remote" browse.</summary>
public static class RemoteLibraryApi
{
    public static void Map(RouteGroupBuilder g, Services s)
    {
        IResult Err(Exception e) => e switch
        {
            SubsonicService.SubsonicError se => Ext.Bad(se.Message, se.Code < 0 ? 502 : 400),
            JellyfinService.JellyfinError je => Ext.Bad(je.Message, je.Code == 401 ? 401 : je.Code < 0 ? 502 : 400),
            _ => Ext.Bad(e.Message, 400)
        };
        async Task<IResult> Do(Func<RemoteLibraryHub, Task<object>> f) { if (s.Remote == null) return Ext.Bad("not available", 409); try { return Results.Json(await f(s.Remote)); } catch (Exception e) { return Err(e); } }

        // settings (admin)
        g.MapGet("/remote/servers", () => Results.Json(new { available = s.Remote?.Available ?? false, servers = s.Remote?.List() ?? new() })).Req(Role.View);
        g.MapPost("/remote/servers", async (HttpContext c) =>
        {
            var b = await c.Request.Body(); if (s.Remote == null) return Ext.Bad("not available", 409);
            var err = await s.Remote.Save(b.Str("url") ?? "", b.Str("user") ?? "", b.Str("password") ?? "", b.Str("label"), b.Str("id"), b.Str("type"));
            if (err == null) s.Events.Publish("library");
            return err == null ? Results.Json(new { ok = true, message = "Connected and saved." }) : Ext.Bad(err);
        }).Req(Role.Admin);
        g.MapPost("/remote/servers/options", async (HttpContext c) =>
        {
            var b = await c.Request.Body(); if (s.Remote?.Jellyfin == null) return Ext.Bad("not available", 409);
            var err = s.Remote.Jellyfin.SetOptions(b.Str("id") ?? "", b.Bool("reportPlays"), b.Bool("syncFavorites"));
            if (err == null) s.Events.Publish("library");
            return err == null ? Results.Json(new { ok = true }) : Ext.Bad(err);
        }).Req(Role.Admin);
        g.MapPost("/remote/servers/signin", async (HttpContext c) =>
        {
            var b = await c.Request.Body(); if (s.Remote?.Jellyfin == null) return Ext.Bad("not available", 409);
            var err = await s.Remote.Jellyfin.SignIn(b.Str("id") ?? "", b.Str("password") ?? "");
            if (err == null) s.Events.Publish("library");
            return err == null ? Results.Json(new { ok = true, message = "Signed in." }) : Ext.Bad(err);
        }).Req(Role.Admin);
        g.MapPost("/remote/servers/remove", async (HttpContext c) => { var b = await c.Request.Body(); var ok = s.Remote?.Remove(b.Str("id") ?? "") ?? false; if (ok) s.Events.Publish("library"); return Results.Json(new { ok }); }).Req(Role.Admin);
        g.MapPost("/remote/servers/test", async (HttpContext c) => { var b = await c.Request.Body(); if (s.Remote == null) return Ext.Bad("not available", 409); var err = await s.Remote.Test(b.Str("id") ?? ""); return Results.Json(new { ok = err == null, error = err }); }).Req(Role.Admin);

        // Home: read-only shelves, separate for each connected remote server.
        g.MapGet("/remote/home", (Delegate)(async (HttpContext c) =>
            Results.Json(new { sections = s.Remote == null ? new List<RemoteHomeSection>() : await s.Remote.HomeShelves(c.RequestAborted) }))).Req(Role.View);

        // browse (view)
        g.MapGet("/remote/{sid}/artists", (string sid, HttpContext c) => Do(r => r.Artists(sid, c.RequestAborted))).Req(Role.View);
        g.MapGet("/remote/{sid}/artist/{id}", (string sid, string id, HttpContext c) => Do(r => r.ArtistAlbums(sid, id, c.RequestAborted))).Req(Role.View);
        g.MapGet("/remote/{sid}/albums", async (string sid, string? type, int? size, int? offset, HttpContext c) =>
        {
            if (s.Remote == null) return Ext.Bad("not available", 409);
            try
            {
                var res = await s.Remote.Albums(sid, type ?? "alphabeticalByName", size ?? 200, offset ?? 0, c.RequestAborted);
                if (s.Remote.LastAlbumTotal(sid) is int total) c.Response.Headers["X-Total-Count"] = total.ToString();
                return Results.Json(res);
            }
            catch (Exception e) { return Err(e); }
        }).Req(Role.View);
        g.MapGet("/remote/{sid}/album/{id}", (string sid, string id, HttpContext c) => Do(r => r.Album(sid, id, c.RequestAborted))).Req(Role.View);
        g.MapGet("/remote/{sid}/search", (string sid, string q, HttpContext c) => Do(r => r.Search(sid, q ?? "", c.RequestAborted))).Req(Role.View);
        g.MapGet("/remote/{sid}/art/{id}", async (string sid, string id, int? size, HttpContext c) =>
            s.Remote == null ? Results.NotFound() : LibraryApi.Send(c, await s.Remote.Cover(sid, id, size ?? 384, c.RequestAborted), 60)).Req(Role.View);

        // Jellyfin playlists & favorites sync backend endpoints
        g.MapGet("/remote/{sid}/playlists", (string sid, HttpContext c) => Do(async r => r.Jellyfin != null && r.Jellyfin.Owns(sid) ? await r.Jellyfin.Playlists(sid, c.RequestAborted) : (object)Array.Empty<object>())).Req(Role.View);
        g.MapGet("/remote/{sid}/playlist/{id}", (string sid, string id, HttpContext c) => Do(async r => r.Jellyfin != null && r.Jellyfin.Owns(sid) ? await r.Jellyfin.Playlist(sid, id, c.RequestAborted) : throw new JellyfinService.JellyfinError(70, "Not found."))).Req(Role.View);
        g.MapGet("/remote/{sid}/favorites", async (string sid, HttpContext c) =>
        {
            if (s.Remote?.Jellyfin == null || !s.Remote.Jellyfin.Owns(sid)) return Results.Json(Array.Empty<object>());
            await s.Remote.Jellyfin.PullFavorites(sid, force: false, c.RequestAborted);
            return Results.Json(s.Remote.Jellyfin.SyncedFavorites(sid));
        }).Req(Role.View);
    }
}
