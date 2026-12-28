using System.Text.Json;
namespace WavWiz.Server.Api;

/// <summary>Tag-based library browsing, search, cleanup and album covers (0.0.2).</summary>
public static class LibraryApi
{
    public static void Map(RouteGroupBuilder g, Services s)
    {
        var L = s.Library;
        g.MapGet("/library/artists", (string? q, HttpContext c) => string.IsNullOrWhiteSpace(q) ? s.LibCache.Serve(c, "artists", () => L.Artists(q)) : Results.Json(L.Artists(q))).Req(Role.View);
        g.MapGet("/library/albums", (string? artist, string? genre, int? year, string? q, string? sort, int? limit, int? offset, HttpContext c) => s.LibCache.Serve(c, $"albums|{artist}|{genre}|{year}|{q}|{sort ?? "artist"}|{limit ?? 3000}|{offset ?? 0}", () => L.Albums(artist, genre, year, q, sort ?? "artist", limit ?? 3000, offset ?? 0))).Req(Role.View);
        g.MapGet("/library/genres", (HttpContext c) => s.LibCache.Serve(c, "genres", () => L.Genres())).Req(Role.View);
        // 0.2.0 item 14: favorites (hearts) on the server. Anyone can see them; hearting needs Control (same as playlists).
        g.MapGet("/favorites", () => Results.Json(L.Favorites().Select(f => new { kind = f.Kind, @ref = f.Ref }))).Req(Role.View);
        g.MapGet("/favorites/items", (HttpContext c) => s.LibCache.Serve(c, "favitems", () => { var (t, a) = L.FavoriteItems(); return new { tracks = t, albums = a }; })).Req(Role.View);
        g.MapPut("/favorites", async (HttpContext c) =>
        {
            var b = await c.Request.Body();
            var kind = b.Str("kind"); var rf = b.Str("ref"); var on = b.Bool("on") ?? true;
            if (kind == "remote" && Library.JellyfinService.ParseLocation(rf) is { } jfLoc && s.Remote?.Jellyfin != null)
            {
                await s.Remote.Jellyfin.SetRemoteFavorite(jfLoc.ServerId, jfLoc.ItemId, b.Str("itemKind") ?? "Audio", on, b.Prop("meta"), c.RequestAborted);
                s.Events.Publish("favorites");
                return Results.Json(new { ok = true });
            }
            var err = L.SetFavorite(kind, rf, on);
            if (err != null) return Ext.Bad(err);
            s.Events.Publish("favorites");
            return Results.Json(new { ok = true });
        }).Req(Role.Control);
        g.MapGet("/library/years", (HttpContext c) => s.LibCache.Serve(c, "years", () => L.Years())).Req(Role.View);
        g.MapGet("/library/recent", (int? limit, HttpContext c) => { var n = Math.Clamp(limit ?? 60, 1, 500); return s.LibCache.Serve(c, "recent|" + n, () => L.Albums(sort: "recent", limit: n)); }).Req(Role.View);
        g.MapGet("/library/tracks", (string? artist, string? album, string? genre, int? year) => Results.Json(L.Tracks(artist, album, genre, year))).Req(Role.View);
        g.MapGet("/library/folders", (string? path) => Results.Json(L.Folders(path))).Req(Role.View);
        // ---- 0.8.2 library look: Home shelves, the artist page and the artist bio (online, cached; null when offline / not found) ----
        // HWMP-111: ?limit= sets albums per shelf (default 16 as before, 1-60); Premium Home asks for 32 so every See all can show up to 32
        g.MapGet("/library/home", (int? limit) => Results.Json(L.Home(s.Smart.Resolve(Library.LibraryService.RediscoverRules(), 5000), Math.Clamp(limit ?? 16, 1, 60)))).Req(Role.View);
        g.MapGet("/library/artist", (string name) => Results.Json(L.ArtistPageOf(name ?? ""))).Req(Role.View);
        g.MapGet("/library/artist-bio", (string name) =>
        {
            var (bio, pending) = s.Art.Online?.ArtistBio(name ?? "") ?? (null, false);
            return Results.Json(new { bio, pending, online = s.Art.Online?.Enabled ?? false });
        }).Req(Role.View);
        g.MapGet("/library/find", (string? q) => { var r = L.Find(q ?? ""); return Results.Json(new { tracks = r.Tracks, albums = r.Albums, artists = r.Artists }); }).Req(Role.View);
        // 0.8.2: one search box - songs, albums, artists, playlists (and smart playlists) and radio stations, typo-tolerant, grouped
        g.MapGet("/library/searchall", (string? q, int? limit) => Results.Json(Search(s, q, limit ?? 30))).Req(Role.View);   // (/library/search stays the flat song list older tools use)

        // ---- 0.8.2 Library health (files are never deleted or moved; Hide is a reversible WavWiz list) ----
        g.MapGet("/library/health", () => Results.Json(s.Health.Report())).Req(Role.Control);
        g.MapGet("/library/health.csv", (HttpContext c) =>
        {
            c.Response.Headers.ContentDisposition = "attachment; filename=\"wavwiz-library-health.csv\"";
            return Results.Text(s.Health.Csv(), "text/csv; charset=utf-8");
        }).Req(Role.Control);
        g.MapPost("/library/hide", async (HttpContext c) =>
        {
            var b = await c.Request.Body();
            var ids = b.Prop("ids") is JsonElement a && a.ValueKind == JsonValueKind.Array ? a.EnumerateArray().Where(x => x.ValueKind == JsonValueKind.Number).Select(x => x.GetInt64()).ToList() : new();
            var paths = b.Prop("paths") is JsonElement p && p.ValueKind == JsonValueKind.Array ? p.EnumerateArray().Select(x => x.GetString() ?? "").ToList() : new();
            if (ids.Count + paths.Count == 0) return Ext.Bad("Pick at least one song.");
            var n = s.Health.Hide(ids, paths, (b.Str("reason") ?? "").Trim() is { Length: > 0 and <= 40 } r ? r : "hidden");
            s.Events.Publish("library"); return Results.Json(new { ok = true, hidden = n });
        }).Req(Role.Admin);
        g.MapPost("/library/unhide", async (HttpContext c) =>
        {
            var b = await c.Request.Body();
            var paths = b.Prop("paths") is JsonElement p && p.ValueKind == JsonValueKind.Array ? p.EnumerateArray().Select(x => x.GetString() ?? "").Where(x => x.Length > 0).ToList() : new();
            if (paths.Count == 0) return Ext.Bad("Pick at least one song.");
            var n = s.Health.Unhide(paths); s.Events.Publish("library"); return Results.Json(new { ok = true, shown = n });
        }).Req(Role.Admin);

        g.MapGet("/library/cleanup", () => Results.Json(L.Cleanup())).Req(Role.Control);
        g.MapGet("/library/aliases", () => Results.Json(L.Aliases().Select(a => new { from = a.Key, to = a.Value }))).Req(Role.Control);
        g.MapPost("/library/aliases", async (HttpContext c) =>
        {
            var b = await c.Request.Body(); var err = L.AddAlias(b.Str("from") ?? "", b.Str("to") ?? "");
            if (err == null) s.Events.Publish("library"); return err != null ? Ext.Bad(err) : Results.Json(new { ok = true });
        }).Req(Role.Admin);
        g.MapPost("/library/aliases/remove", async (HttpContext c) => { var b = await c.Request.Body(); L.RemoveAlias(b.Str("from") ?? ""); s.Events.Publish("library"); return Results.Json(new { ok = true }); }).Req(Role.Admin);

        MapCovers(g, s);
    }

    /// <summary>0.8.2 search response: groups in the shapes the Library already draws (TrackRow / AlbumRow / ArtistRow), plus playlists and stations.</summary>
    public static object Search(Services s, string? q, int limit)
    {
        // Dec 13 2026 (Trevor): the Enter search-results page asks for every match (limit up to 10000); the dropdown keeps its small limit.
        limit = Math.Clamp(limit, 1, 10000);
        var r = s.Search.Search(q, limit);
        var tracks = s.Library.TracksByIds(r.Tracks.Select(x => x.E.Id).ToList());
        var albums = s.Library.AlbumsByKeys(r.Albums.Select(x => { var k = x.E.Key.Split('\u001f'); return (k[0], k.Length > 1 ? k[1] : ""); }).ToList());
        var artists = r.Artists.Select(x => new Library.ArtistRow(x.E.Name, x.E.Year ?? 0, x.E.Count, x.E.ArtId, null, x.E.ArtId > 0 ? new[] { x.E.ArtId } : null)).ToList();
        var playlists = r.Playlists.Select(x => new { id = x.E.Id, name = x.E.Name, count = x.E.Kind == Library.SearchIndex.Kind.Smart ? (int?)null : x.E.Count, smart = x.E.Kind == Library.SearchIndex.Kind.Smart }).ToList();
        var radio = r.Radio.Select(x => new { id = x.E.Id, name = x.E.Name, genre = x.E.Sub }).ToList();
        object? top = r.Top is { } t ? new { kind = t.E.Kind.ToString().ToLowerInvariant(), name = t.E.Name, id = t.E.Id, key = t.E.Key } : null;
        return new { q = q ?? "", tookMs = r.Ms, total = r.Total, top, tracks, albums, artists, playlists, radio };
    }

    static void MapCovers(RouteGroupBuilder g, Services s)
    {
        var L = s.Library;
        // ---- covers ----
        g.MapGet("/art/track/{id:long}", async (long id, int? size, HttpContext c) =>
        {
            var t = L.Track(id); return await Cover(c, s, t, size);
        }).Req(Role.View);
        g.MapGet("/art/album", async (string artist, string album, int? size, HttpContext c) => await Cover(c, s, L.FirstTrackOfAlbum(artist, album), size)).Req(Role.View);
        // Phase 3: one picture for a Years / Genres / Folders tile: a collage of its distinct album covers (2-4), the single cover, or 204
        // (the page then draws the generated category cover with the full year / genre name). Local pictures only - never an online lookup.
        g.MapGet("/art/category", async (string kind, string name, int? size, HttpContext c) =>
        {
            if (kind is not ("year" or "genre" or "folder") || string.IsNullOrEmpty(name) || s.CatArt == null) return Results.StatusCode(404);
            byte[]? jpg = await s.CatArt.GetAsync(kind, name, size ?? 384, c.RequestAborted);
            return Send(c, jpg, 120);
        }).Req(Role.View);
        // 0.2.1 F13: artist photo (online, cached) - 204 means "none yet": the UI draws a generated portrait
        g.MapGet("/art/artist", async (string name, int? size, HttpContext c) =>
        {
            byte[]? jpg = await s.Art.ArtistAsync(name, size ?? 384, c.RequestAborted);
            return Send(c, jpg, 120);
        }).Req(Role.View);
        // 0.2.2 T4e: Settings > Library "Online art" status (found / not found / pending) and "Retry missing photos"
        g.MapGet("/library/online-art", () => Results.Json(s.Art.Online?.Status())).Req(Role.View);
        g.MapPost("/library/online-art/retry", () =>
        {
            var oa = s.Art.Online; if (oa == null || !oa.Enabled) return Ext.Bad("Online art is off (Settings > Library).");
            // Phase 3: the manual lookup covers missing album covers as well as artist photos (browsing no longer looks anything up)
            var n = oa.RetryMissing(L.Artists().Select(a => a.Name), albumsToo: true) + Library.OnlineArtLookup.QueueMissingAlbums(s.Art, L);
            return Results.Json(new { ok = true, queued = n });
        }).Req(Role.Admin);
        // 0.4.4 F24: Settings > Library "Rebuild album art" (admin): clears the cover cache and rebuilds it; browsers get new picture URLs
        g.MapPost("/library/art/rebuild", () =>
        {
            var removed = s.Art.Rebuild(); s.Events.Publish("art", new { kind = "rebuild", cv = Library.ArtService.UrlVersion });
            return Results.Json(new { ok = true, removed, artCv = Library.ArtService.UrlVersion });
        }).Req(Role.Admin);
        g.MapGet("/library/art/rebuild", () => Results.Json(new { rebuilding = s.Art.Rebuilding, artCv = Library.ArtService.UrlVersion })).Req(Role.View);
        // Unsaved Radio Browser hits have no radio_station id. Proxy their favicon through GetRemoteAsync so the tile can load it under img-src 'self'.
        // The client sends only an opaque hash the server issued when it returned the finder result — never a URL from the request (same rule as /art/radio/{id}/live).
        g.MapGet("/art/remote/{hash}", async (string hash, int? size, HttpContext c) =>
        {
            if (!s.RadioFinder.TryFavicon(hash, out var url)) return Results.StatusCode(404);
            byte[]? jpg = await s.Art.GetRemoteAsync(url, size ?? 192, c.RequestAborted);
            return Send(c, jpg, 300);
        }).Req(Role.View);
        // 0.6.8-#8: the current song's picture from the station's metadata (amgArtworkURL), fetched by the server (CSP keeps the page on 'self');
        // only a URL a playing conductor got from that station is ever fetched - never one from the request. Falls back to the station logo.
        g.MapGet("/art/radio/{id:long}/live", async (long id, int? size, HttpContext c) =>
        {
            var u = s.Registry.Live().Select(cd => cd.LiveArtUrl(id)).FirstOrDefault(x => x != null);
            byte[]? jpg = u == null ? null : await s.Art.GetRemoteAsync(u, size ?? 192, c.RequestAborted);
            jpg ??= await s.Art.GetRemoteAsync(s.Db.Scalar("SELECT logo_url FROM radio_station WHERE id=$i", ("$i", id)) as string, size ?? 192, c.RequestAborted);
            return Send(c, jpg, 60);
        }).Req(Role.View);
        g.MapGet("/art/radio/{id:long}", async (long id, int? size, HttpContext c) =>
        {
            var logo = s.Db.Scalar("SELECT logo_url FROM radio_station WHERE id=$i", ("$i", id)) as string;
            byte[]? jpg = await s.Art.GetRemoteAsync(logo, size ?? 192, c.RequestAborted);
            return Send(c, jpg, 300);
        }).Req(Role.View);
    }

    /// <summary>0.3.2 F10: pictures carry an ETag (content hash + art version). With the versioned URL (&amp;cv=) they may be cached for a week;
    /// without it (old pages, kiosk) the browser must revalidate (no-cache), so a stale picture from an older build is never shown.</summary>
    public static IResult Send(HttpContext c, byte[]? jpg, int noneSec)
    {
        if (jpg == null) { c.Response.Headers.CacheControl = $"private, max-age={noneSec}"; return Results.StatusCode(204); }
        var tag = "\"" + Library.ArtService.UrlVersion + "-" + Convert.ToHexString(System.Security.Cryptography.SHA1.HashData(jpg))[..16] + "\"";
        c.Response.Headers.ETag = tag;
        c.Response.Headers.CacheControl = c.Request.Query["cv"] == Library.ArtService.UrlVersion ? "private, max-age=604800" : "private, no-cache";
        if (c.Request.Headers.IfNoneMatch.ToString() == tag) return Results.StatusCode(304);
        return Results.File(jpg, "image/jpeg");
    }

    internal static async Task<IResult> Cover(HttpContext c, Services s, Library.TrackRow? t, int? size)
    {
        byte[]? jpg = t == null ? null : await s.Art.GetAsync(t, size ?? 192, c.RequestAborted);
        return Send(c, jpg, 120);   // 204 = no cover: not an error, so browsers do not log one for every song without art
    }
}
