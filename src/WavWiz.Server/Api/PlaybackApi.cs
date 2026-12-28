using Microsoft.Data.Sqlite;
using System.Text.Json;
using WavWiz.Server.Media;
using WavWiz.Server.Playback;
namespace WavWiz.Server.Api;

public static class PlaybackApi
{
    /// <summary>0.8.2: songs a new station queues up front (Keep playing adds one at a time after that).</summary>
    public const int StationPicks = 20;   // 0.8.3: aim for a 20-song opening queue
    private static object QueueDto(Services s, Conductor cond)
    {
        var q = cond.Queue(); var now = cond.Now(); Dictionary<string, string>? labels = null;
        // F176: source pill per row: local / remote (server display name; removed server -> "Remote") / radio. serverId only, never the stream URL / Location.
        (string Src, string Label, string? Sid) Source(QueueItem x)
        {
            if (x.Origin == Features.KeepPlayingService.Origin) return ("keep", Features.KeepPlayingService.Label, x.Kind == "remote" ? Library.RemoteLibraryHub.ServerIdOf(x.Location) : null);   // Keep playing added it
            if (x.Kind == "radio") return ("radio", "Radio", null);
            if (x.Kind != "remote") return ("local", "Local", null);
            var sid = Library.RemoteLibraryHub.ServerIdOf(x.Location);
            labels ??= s.Remote?.Labels() ?? new();
            return ("remote", sid != null && labels.TryGetValue(sid, out var l) && !string.IsNullOrWhiteSpace(l) ? l : "Remote", sid);
        }
        return new { items = q.Select((x, i) => { var src = Source(x); return new { id = x.Id, index = i, kind = x.Kind, title = x.Title, artist = x.Artist, album = x.Album, genre = x.Genre, year = x.Year, trackNo = x.TrackNo, durationMs = x.DurationMs, refId = x.RefId, artUrl = x.ArtUrl, source = src.Src, sourceLabel = src.Label, serverId = src.Sid }; }), index = now.Index, keepPlaying = s.Keep?.Get(cond.GroupId), playlist = LinkDto(s, cond) };
    }

    /// <summary>0.8.3 playlist save upgrade: the queue's source playlist for the page (current name from the database; a deleted playlist can only be saved as new).</summary>
    internal static object? LinkDto(Services s, Conductor cond)
    {
        if (cond.Link is not { } l) return null;
        string? name = l.Kind == "smart" ? s.Smart.Get(l.Id)?.Name : s.Db.Scalar("SELECT name FROM playlist WHERE id=$i", ("$i", l.Id)) as string;
        string kind = name == null && l.Kind == "playlist" ? "mixed" : l.Kind;
        return new { id = l.Id, name = name ?? l.Name, kind, edited = l.Edited, canSave = kind == "playlist" };
    }
    /// <summary>0.8.3: after Play now / Add to an empty queue from a playlist or smart playlist, remember it; adding another one on top makes the queue "mixed".</summary>
    internal static void LinkAfterPlay(Services s, Conductor cd, JsonElement b, bool replaced)
    {
        var kind = b.Str("kind"); if (kind is not ("playlist" or "smart")) return;
        var id = b.Long("id") ?? 0;
        string? name = kind == "smart" ? s.Smart.Get(id)?.Name : s.Db.Scalar("SELECT name FROM playlist WHERE id=$i", ("$i", id)) as string;
        if (name == null) return;
        if (replaced) cd.SetLink(new Conductor.PlaylistLink(id, name, kind, false));
        else if (cd.Link is { } l && !(l.Kind == kind && l.Id == id)) cd.SetLink(l with { Kind = "mixed", Edited = true });
    }

    public static List<QueueItem> ResolveItems(Services s, JsonElement b, out string? error)
    {
        error = null; var kind = b.Str("kind") ?? "tracks";
        switch (kind)
        {
            case "tracks":
                {
                    var ids = b.Prop("ids") is JsonElement a && a.ValueKind == JsonValueKind.Array ? a.EnumerateArray().Where(x => x.ValueKind == JsonValueKind.Number).Select(x => x.GetInt64()).Take(5000).ToList() : new();
                    if (ids.Count == 0) { error = "no tracks given"; return new(); }
                    return s.Conductor.TracksToItems(ids);
                }
            case "node":
                {
                    var node = b.Str("node") ?? ""; List<Library.TrackRow> rows;
                    if (node.StartsWith("album:")) { var p = node[6..].Split('\u001f'); rows = p.Length == 2 ? s.Library.ByAlbum(p[0], p[1]) : new(); }
                    else if (node.StartsWith("artist:")) rows = s.Library.ByArtist(node[7..]);
                    else if (node.StartsWith("genre:")) rows = s.Library.ByGenre(node[6..]);
                    else if (node.StartsWith("year:") && int.TryParse(node[5..], out var yr)) rows = s.Library.ByYear(yr);
                    else if (node.StartsWith("decade:") && int.TryParse(node[7..].TrimEnd('s'), out var dec)) rows = s.Library.ByDecade(dec);   // 0.3.5 J10: "decade:1990s"
                    else if (node.StartsWith("folder:")) rows = s.Library.TracksInFolderTree(node[7..]);
                    else if (node == "recent") rows = s.Library.Recent(); else { error = "unknown node"; return new(); }
                    return s.Conductor.TracksToItems(rows.Select(r => r.Id));
                }
            case "radio":
                {
                    var id = b.Long("id"); var it = id == null ? null : s.Conductor.StationToItem(id.Value);
                    if (it == null) { error = "station not found"; return new(); }
                    return new() { it };
                }
            case "url":
                {
                    var url = b.Str("url") ?? "";
                    if (!Uri.TryCreate(url, UriKind.Absolute, out var u) || u.Scheme is not ("http" or "https")) { error = "the address must start with http:// or https://"; return new(); }
                    return new() { Conductor.UrlItem(url, b.Str("name") ?? "") };
                }
            case "remote":
                {   // F164/F175: {kind:"remote", server, album} | {kind:"remote", server, artist} | {kind:"remote", server, songs:[...]}
                    var sid = b.Str("server") ?? ""; if (s.Remote == null || sid == "") { error = "no remote library given"; return new(); }
                    if (b.Str("album") is { Length: > 0 } alb) { try { return s.Remote.AlbumItems(sid, alb).GetAwaiter().GetResult(); } catch (Exception e) { error = e.Message; return new(); } }
                    if (b.Str("artist") is { Length: > 0 } art) { try { return s.Remote.ArtistItems(sid, art).GetAwaiter().GetResult(); } catch (Exception e) { error = e.Message; return new(); } }
                    var list = new List<QueueItem>();
                    if (b.Prop("songs") is JsonElement arr && arr.ValueKind == JsonValueKind.Array)
                        foreach (var x in arr.EnumerateArray().Take(5000)) if (x.Str("id") is { Length: > 0 } sgid)
                            list.Add(s.Remote.MakeItem(sid, sgid, x.Str("title") ?? "", x.Str("artist") ?? "", x.Str("album") ?? "", x.Long("durationMs") ?? 0, x.Str("coverArt"), (int?)x.Long("trackNo"), (int?)x.Long("year"), x.Str("genre")));
                    if (list.Count == 0) error = "no songs given";
                    return list;
                }
            case "smart":
                {   // a smart playlist: the same rule resolver as Keep playing -> Smart
                    var id = b.Long("id") ?? 0; if (s.Smart.Get(id) == null) { error = "smart playlist not found"; return new(); }
                    var ids = s.Smart.Resolve(id); if (ids.Count == 0) { error = "No songs match these rules yet."; return new(); }
                    return s.Conductor.TracksToItems(ids);
                }
            case "playlist":
                {
                    var id = b.Long("id") ?? 0; return PlaylistItems(s, id);
                }
        }
        error = "unknown kind"; return new();
    }

    /// <summary>0.8.2: per playlist, song ids for its cover mosaic - its first songs, preferring different albums (one query for all playlists). 0.8.3: up to 8 candidates; the page shows the first four whose cover actually loads (a song with no art is skipped).</summary>
    public static Dictionary<long, List<long>> PlaylistArt(Db db)
    {
        var rows = db.Query(@"SELECT x.playlist_id, x.track_id, t.album_artist || char(31) || t.album FROM
                (SELECT playlist_id, track_id, ROW_NUMBER() OVER (PARTITION BY playlist_id ORDER BY position) rn FROM playlist_item WHERE track_id IS NOT NULL) x
                JOIN track t ON t.id=x.track_id AND t.missing=0 WHERE x.rn<=40 ORDER BY x.playlist_id, x.rn",
            r => (P: r.GetInt64(0), T: r.GetInt64(1), A: r.IsDBNull(2) ? "" : r.GetString(2)));
        var res = new Dictionary<long, List<long>>();
        foreach (var g in rows.GroupBy(x => x.P))
        {
            var pick = g.GroupBy(x => x.A).Select(a => a.First().T).Take(8).ToList();          // different albums first
            foreach (var t in g.Select(x => x.T)) { if (pick.Count >= 8) break; if (!pick.Contains(t)) pick.Add(t); }
            res[g.Key] = pick;
        }
        return res;
    }

    public static List<QueueItem> PlaylistItems(Services s, long id)
    {
        var res = new List<QueueItem>();
        foreach (var r in PlaylistRefs(s, id))
        {
            if (r.Kind == "track" && r.Ref != null) res.AddRange(s.Conductor.TracksToItems(new[] { r.Ref.Value }));
            else if (r.Kind == "radio" && r.Ref != null && s.Conductor.StationToItem(r.Ref.Value) is { } st) res.Add(st);
            else if (r.Kind == "remote" && PlRow.RemoteItem(r.Remote) is { } rem) res.Add(rem);   // 0.8.3: remote (Subsonic / Navidrome) song saved in the playlist
        }
        return res;
    }

    /// <summary>0.4.0: every playback/queue call takes an optional zoneId (query string or JSON body). Omitted = the default (house) group, so old clients and the Remote behave exactly as before.</summary>
    public static IResult? Zone(Services s, HttpContext c, JsonElement body, out Conductor cond)
    {
        var zid = c.Request.Query["zoneId"].FirstOrDefault() ?? body.Str("zoneId");
        // Premium r5: zone limit of a User account (house group = no zone = not allowed for a limited account); reads stay open
        if (c.Request.Method != "GET" && !AuthService.AllowsZone(c.Who(), zid)) { cond = s.Conductor; return Ext.Bad("your account can't control this zone", 403); }
        // 0.4.1: "g:<zone id>" names a zone (play inside a smaller zone claims its devices automatically); an unknown zone only falls back to the house group for reads
        bool play = c.Request.Method != "GET" && (c.Request.Path.Value!.EndsWith("/stream/play") || c.Request.Path.Value!.EndsWith("/stream/resume"));
        var gid = s.Links != null && !string.IsNullOrWhiteSpace(zid) ? s.Links.ResolveZone(zid, play) : (s.Registry.Exists(zid) ? zid : null);
        // 0.4.2: pause / stop / next / previous / clear for a zone that does not exist must NOT touch the house group (a stale client would silence the house).
        // 0.6.8 zone fix: the same for EVERY change (play, add to queue, ...): a deleted zone is gone - its songs never land in the house group under its old name.
        // Reads (GET) still answer with the house group and the fallback header, so a stale client can notice and re-pick its zone.
        if (gid == null && !string.IsNullOrWhiteSpace(zid) && !ConductorRegistry.IsDefault(zid) && c.Request.Method != "GET") { cond = s.Conductor; return Ext.Bad("no such zone", 404); }
        var cd = s.Registry.Get(gid); cond = cd ?? s.Conductor;
        if (gid == null && !string.IsNullOrWhiteSpace(zid) && !ConductorRegistry.IsDefault(zid)) c.Response.Headers["X-WavWiz-Zone-Fallback"] = "1";
        return null;
    }
    /// <summary>0.6.9 #27 (t1877): radio / live streams never go into the running Jukebox's queue (any path: add, play next, drop, play now, send).</summary>
    internal static IResult? NoLiveInJukebox(Services s, Playback.Conductor cd, IEnumerable<QueueItem> items) =>
        s.Jukebox != null && ReferenceEquals(s.Jukebox.Owns, cd) && items.Any(x => Playback.Conductor.IsLive(x.Kind)) ? Ext.Bad(Playback.Conductor.LiveRefusedText, 409) : null;
    private static object Groups(Services s) => new { zones = s.Registry.Groups().Select(g => new { id = g.Id, name = g.Name, isDefault = g.IsDefault, state = g.State, queueCount = g.QueueCount, idle = g.Idle, deviceIds = g.PlayerIds }) };

    public static void Map(RouteGroupBuilder g, Services s)
    {
        g.MapGet("/stream", (HttpContext c) => Zone(s, c, default, out var cd) ?? Results.Json(new { zoneId = cd.GroupId, now = cd.Now(), queue = QueueDto(s, cd), leadMs = cd.LeadMs })).Req(Role.View);
        g.MapGet("/queue", (HttpContext c) => Zone(s, c, default, out var cd) ?? Results.Json(QueueDto(s, cd))).Req(Role.View);

        // ---- 0.4.0 playback groups (UI word: zones). Link = listen to another group's music; split (unlink) = own music, own queue. ----
        g.MapGet("/stream/zones", () => Results.Json(Groups(s))).Req(Role.View);
        g.MapPost("/stream/zones/split", async (HttpContext c) =>
        {
            var b = await c.Request.Body(); var pid = b.Str("deviceId"); if (string.IsNullOrEmpty(pid)) return Ext.Bad("deviceId is required");
            var id = s.Registry.Split(pid, b.Str("name")); return Results.Json(new { ok = true, zoneId = id });
        }).Req(Role.Control);
        g.MapPost("/stream/zones/link", async (HttpContext c) =>
        {
            var b = await c.Request.Body(); var into = b.Str("into"); var pid = b.Str("deviceId"); var from = b.Str("from");
            try { if (!string.IsNullOrEmpty(pid)) s.Registry.Link(pid, into); else if (!string.IsNullOrEmpty(from)) s.Registry.LinkGroup(from, into); else return Ext.Bad("deviceId or from is required"); }
            catch (ArgumentException e) { return Ext.Bad(e.Message, 404); }
            return Results.Json(new { ok = true });
        }).Req(Role.Control);

        g.MapPost("/stream/play", async (HttpContext c) =>
        {
            var b = await c.Request.Body(); if (Zone(s, c, b, out var cd) is { } bad) return bad;
            // HWMP-133 (Trevor: after stopping a loopback input, the zone still showed the previous radio station, but Play said "no tracks given"):
            // the Play button on a stopped queue sends a bare POST /stream/play {} (no kind). With songs (or a radio station) still in the queue,
            // that means "play what is in the queue": restart it from the current item, like Resume. An empty queue keeps the old answer.
            if ((b.ValueKind != JsonValueKind.Object || b.Str("kind") == null) && cd.Queue().Count > 0)
            {
                AirPlay.AirPlaySpeakers.RetryOnPlay();
                cd.Resume();
                return Results.Json(new { ok = true, resumed = true });
            }
            var items = ResolveItems(s, b, out var err);
            if (err != null) return Ext.Bad(err); if (items.Count == 0) return Ext.Bad("nothing to play");
            if (NoLiveInJukebox(s, cd, items) is { } live) return live;   // 0.6.9 #27
            int index = (int)(b.Long("index") ?? 0); long start = b.Long("startMs") ?? 0;
            if (b.Bool("enqueue") == true) { bool was0 = cd.Queue().Count == 0; cd.Add(items, b.Bool("next") == true); LinkAfterPlay(s, cd, b, was0); return Results.Json(new { ok = true, added = items.Count }); }
            var undo = s.QHistory.Snapshot(cd, "Before Play now");   // Play now replaces the queue: keep what was there for Undo / Recent queues
            AirPlay.AirPlaySpeakers.RetryOnPlay();   // Dec 14 2026: every play retries AirPlay members whose session died (Kitchen never rejoined)
            cd.PlayItems(items, index, start); MarkFirstSound(s); LinkAfterPlay(s, cd, b, true); return Results.Json(new { ok = true, queueUndo = undo });
        }).Req(Role.Control);

        // 0.8.2 / 0.8.3 "Start station" (album / artist / song): a rolling queue seeded from the album, artist or song. There is no separate station engine:
        // it plays the seed's best song (rating, then plays) followed by songs picked by Keep playing's "Similar music" logic (0.8.3: genre first) around
        // that seed, aiming for 20 songs, and turns Keep playing to Similar music for this zone so the queue keeps rolling. The response says what Keep
        // playing was, so the page can tell the user.
        g.MapPost("/stream/station", async (HttpContext c) =>
        {
            var b = await c.Request.Body(); if (Zone(s, c, b, out var cd) is { } bad) return bad;
            var artist = (b.Str("artist") ?? "").Trim(); var album = b.Str("album")?.Trim(); var trackId = b.Long("trackId");
            List<long> seed;
            if (trackId is long tid) seed = s.Library.Track(tid) is { Missing: false } ? new List<long> { tid } : new();   // 0.8.2: Start station from one song (song menu)
            else
            {
                if (artist.Length == 0) return Ext.Bad("artist is required");
                seed = s.Library.StationSeed(artist, string.IsNullOrEmpty(album) ? null : album, 1);
            }
            if (seed.Count == 0) return Ext.Bad("Nothing to start a station from.");
            var items = s.Conductor.TracksToItems(seed).ToList(); if (items.Count == 0) return Ext.Bad("Nothing to start a station from.");
            if (NoLiveInJukebox(s, cd, items) is { } live0) return live0;
            var was = s.Keep.Get(cd.GroupId).Mode;
            if (was != "similar") s.Keep.Set(cd.GroupId, "similar", null);
            s.Keep.MarkStation(cd.GroupId);       // station session
            s.Keep.SetStationSeed(cd.GroupId, items[0]);   // 0.8.3: every later pick is judged against the station's own seed
            for (int i = 0; i < StationPicks; i++)
            {
                var next = s.Keep.SimilarPick(cd.GroupId, items[^1], items); if (next == null) break;     // rolling: each pick is seeded from the one before
                if (items.Any(x => x.Kind == "track" && x.RefId == next)) break;
                var it = s.Conductor.TracksToItems(new[] { next.Value }).FirstOrDefault(); if (it == null) break; items.Add(it);
            }
            var undo = s.QHistory.Snapshot(cd, "Before Start station");
            cd.PlayItems(items, 0, 0); MarkFirstSound(s);
            return Results.Json(new { ok = true, queued = items.Count, keepWas = was, keep = "similar", queueUndo = undo });
        }).Req(Role.Control);

        g.MapPost("/queue/add", async (HttpContext c) =>
        {
            var b = await c.Request.Body(); if (Zone(s, c, b, out var cd) is { } bad) return bad; var items = ResolveItems(s, b, out var err); if (err != null) return Ext.Bad(err);
            if (NoLiveInJukebox(s, cd, items) is { } live) return live;   // 0.6.9 #27
            bool was0 = cd.Queue().Count == 0;
            if (b.Long("at") is long at) cd.Insert(items, (int)at); else cd.Add(items, b.Bool("next") == true);   // 0.3.3 G12: drop position
            LinkAfterPlay(s, cd, b, was0);
            return Results.Json(new { ok = true, added = items.Count });
        }).Req(Role.Control);

        // 0.4.1: send a zone's queue to another zone (copy or move; optionally start playing there). The zone being viewed is zoneId, the target is "to".
        g.MapPost("/queue/send", async (HttpContext c) =>
        {
            var b = await c.Request.Body(); if (Zone(s, c, b, out var src) is { } bad) return bad;
            var to = b.Str("to"); if (string.IsNullOrWhiteSpace(to)) return Ext.Bad("to (the zone to send the queue to) is required");
            bool play = b.Bool("play") == true, move = b.Str("mode") == "move";
            var gid = s.Links.ResolveZone(to, play); if (gid == null && !ConductorRegistry.IsDefault(to)) return Ext.Bad("no such zone", 404);
            var dst = s.Registry.Get(gid); if (dst == null) return Ext.Bad("no such zone", 404);
            if (ReferenceEquals(dst, src)) return Ext.Bad("That is the same queue: these zones play the same music.", 409);
            var items = src.Queue().ToList(); if (items.Count == 0) return Ext.Bad("This queue is empty.", 409);
            if (NoLiveInJukebox(s, dst, items) is { } live) return live;   // 0.6.9 #27
            int idx = src.Now().Index;
            if (play) dst.PlayItems(items, Math.Clamp(idx, 0, items.Count - 1), 0); else dst.Add(items, false);
            string? undo = null; if (move) { undo = s.QHistory.Snapshot(src, "Before move to another zone"); src.Clear(); }
            return Results.Json(new { ok = true, sent = items.Count, moved = move, playing = play, zoneId = dst.GroupId, queueUndo = undo });
        }).Req(Role.Control);

        g.MapDelete("/queue/{index:int}", (int index, HttpContext c) => Zone(s, c, default, out var cd) ?? (cd.Remove(index) ? Results.Json(new { ok = true }) : Ext.Bad("no such queue position", 404))).Req(Role.Control);
        g.MapPost("/queue/manual-order", (HttpContext c) => Zone(s, c, default, out var cd) ?? (cd.HoldManualOrder() ? Results.Json(new { ok = true }) : Results.Json(new { ok = false }))).Req(Role.Control);
        g.MapPost("/queue/move", async (HttpContext c) => { var b = await c.Request.Body(); return Zone(s, c, b, out var cd) ?? (cd.Move((int)(b.Long("from") ?? -1), (int)(b.Long("to") ?? -1)) ? Results.Json(new { ok = true }) : Ext.Bad("bad positions")); }).Req(Role.Control);
        g.MapPost("/queue/clear", async (HttpContext c) => { var b = await c.Request.Body(); if (Zone(s, c, b, out var cd) is { } bad) return bad; var undo = s.QHistory.Snapshot(cd, "Before Clear"); cd.Clear(); return Results.Json(new { ok = true, queueUndo = undo }); }).Req(Role.Control);
        // 0.8.3 playlist save upgrade: "Save changes" writes the queue back over the playlist it came from (Keep playing's own songs left out); edits clear
        g.MapPost("/queue/playlist/save", async (HttpContext c) =>
        {
            var b = await c.Request.Body(); if (Zone(s, c, b, out var cd) is { } bad) return bad;
            if (cd.Link is not { Kind: "playlist" } l || s.Db.Scalar("SELECT name FROM playlist WHERE id=$i", ("$i", l.Id)) is not string name) return Ext.Bad("This queue did not come from a playlist - use Save as new.", 409);
            var items = cd.Queue().Where(x => x.Origin != Features.KeepPlayingService.Origin && x.Kind is "track" or "radio").ToList();
            if (items.Count == 0) return Ext.Bad("The queue is empty.", 409);
            SaveItems(s, l.Id, items); s.Db.Exec("UPDATE playlist SET updated_at=$t WHERE id=$i", ("$t", DateTimeOffset.UtcNow.ToString("O")), ("$i", l.Id));
            cd.SetLink(new Conductor.PlaylistLink(l.Id, name, "playlist", false));
            return Results.Json(new { ok = true, id = l.Id, name, saved = items.Count });
        }).Req(Role.Control);
        // queue undo (one level, Control role like Clear) and Recent queues (10 per playback group)
        g.MapPost("/queue/undo", async (HttpContext c) =>
        {
            var b = await c.Request.Body(); if (Zone(s, c, b, out var cd) is { } bad) return bad;
            var (n, tok, err) = s.QHistory.Undo(cd, b.Str("token")); return err != null && n == 0 ? Ext.Bad(err, 409) : Results.Json(new { ok = true, restored = n, queueUndo = tok });
        }).Req(Role.Control);
        g.MapGet("/queue/recent", (HttpContext c) => Zone(s, c, default, out var cd) ?? Results.Json(s.QHistory.Recent(cd.GroupId).Select(x => new { id = x.Id, at = x.At, reason = x.Reason, count = x.Count, titles = x.Titles }))).Req(Role.View);
        g.MapPost("/queue/recent/restore", async (HttpContext c) =>
        {
            var b = await c.Request.Body(); if (Zone(s, c, b, out var cd) is { } bad) return bad;
            var (n, tok, err) = s.QHistory.Restore(cd, b.Str("id") ?? ""); return err != null && n == 0 ? Ext.Bad(err, 404) : Results.Json(new { ok = true, restored = n, queueUndo = tok });
        }).Req(Role.Control);

        // Keep playing: per playback group (linked boxes share the leader's group, so one setting and one fill)
        g.MapGet("/queue/keep", (HttpContext c) => Zone(s, c, default, out var cd) ?? Results.Json(s.Keep.Get(cd.GroupId))).Req(Role.View);
        g.MapPut("/queue/keep", async (HttpContext c) =>
        {
            var b = await c.Request.Body(); if (Zone(s, c, b, out var cd) is { } bad) return bad;
            var err = s.Keep.Set(cd.GroupId, b.Str("mode"), b.Long("id")); return err != null ? Ext.Bad(err) : Results.Json(s.Keep.Get(cd.GroupId));
        }).Req(Role.Control);

        void Simple(string path, Action<Conductor> act) => g.MapPost(path, async (HttpContext c) => { var b = await c.Request.Body(); if (Zone(s, c, b, out var cd) is { } bad) return bad; act(cd); return Results.Json(new { ok = true }); }).Req(Role.Control);
        Simple("/stream/pause", cd => cd.Pause()); Simple("/stream/resume", cd => { AirPlay.AirPlaySpeakers.RetryOnPlay(); cd.Resume(); }); Simple("/stream/stop", cd => cd.Stop());
        // 0.6.8-#3: Skip works in Keep playing. Dec 16 2026 (Trevor, lock screen next / previous): on a radio station next / previous step through My stations, like the Sonos buttons.
        Simple("/stream/next", cd => { if (cd.Now().Item?.Kind == "radio") { Features.RadioStations.StepStation(s.Db, cd, 1); return; } s.Keep.FillForSkip(cd); cd.Next(); });
        Simple("/stream/prev", cd => { if (cd.Now().Item?.Kind == "radio") { Features.RadioStations.StepStation(s.Db, cd, -1); return; } cd.Prev(); });
        g.MapPost("/stream/jump", async (HttpContext c) => { var b = await c.Request.Body(); if (Zone(s, c, b, out var cd) is { } bad) return bad; cd.Jump((int)(b.Long("index") ?? -1)); return Results.Json(new { ok = true }); }).Req(Role.Control);
        g.MapPost("/stream/seek", async (HttpContext c) =>
        {
            var b = await c.Request.Body(); if (Zone(s, c, b, out var cd) is { } bad) return bad; var ms = b.Long("ms"); if (ms == null) return Ext.Bad("ms is required");
            return cd.Seek(ms.Value) ? Results.Json(new { ok = true }) : Ext.Bad("this item cannot be seeked (live radio or nothing playing)", 409);
        }).Req(Role.Control);
        g.MapPost("/stream/shuffle", async (HttpContext c) => { var b = await c.Request.Body(); if (Zone(s, c, b, out var cd) is { } bad) return bad; cd.SetShuffle(b.Bool("on") ?? !cd.Shuffle); return Results.Json(new { ok = true }); }).Req(Role.Control);
        g.MapPost("/stream/repeat", async (HttpContext c) =>
        {
            var b = await c.Request.Body(); if (Zone(s, c, b, out var cd) is { } bad) return bad; var m = b.Str("mode");
            if (!Enum.TryParse<RepeatMode>(m, true, out var mode)) return Ext.Bad("mode must be off, all or one");
            cd.SetRepeat(mode); return Results.Json(new { ok = true });
        }).Req(Role.Control);

        // ---- playlists ----
        // 0.8.2: imported / toReview / importedFrom feed the "Imported" and "N to review" pills (playlists without a report: imported = false)
        g.MapGet("/playlists", () => { var imp = s.PlaylistImport.Summaries(); var art = PlaylistArt(s.Db); return Results.Json(s.Db.Query("SELECT p.id,p.name,p.updated_at,(SELECT COUNT(*) FROM playlist_item WHERE playlist_id=p.id) FROM playlist p ORDER BY p.name COLLATE NOCASE",
            r => { var id = r.GetInt64(0); var has = imp.TryGetValue(id, out var x); return new { id, name = r.GetString(1), updatedAt = r.GetString(2), count = r.GetInt32(3), imported = has, toReview = has ? x.ToReview : 0, importedFrom = has ? x.FileName : null, artIds = art.GetValueOrDefault(id) ?? new List<long>() }; })); }).Req(Role.View);

        g.MapGet("/playlists/{id:long}", (long id) =>
        {
            var p = s.Db.Query("SELECT id,name FROM playlist WHERE id=$i", r => (Id: r.GetInt64(0), Name: r.GetString(1)), ("$i", id)).FirstOrDefault();
            if (p == default) return Ext.Bad("not found", 404);
            var items = PlaylistItems(s, id);
            var labels = s.Remote?.Labels() ?? new();
            return Results.Json(new { id = p.Id, name = p.Name, items = items.Select((x, i) => {
                string? rsid = x.Kind == "remote" ? Library.RemoteLibraryHub.ServerIdOf(x.Location) : null;
                var (offline, removed) = rsid != null && s.Remote != null ? s.Remote.ServerStatus(rsid) : (false, false);
                string? srcLabel = rsid == null ? null : (labels.TryGetValue(rsid, out var l) && !string.IsNullOrWhiteSpace(l) ? l : (removed ? "Removed" : "Remote"));
                return new { index = i, kind = x.Kind, title = x.Title, artist = x.Artist, album = x.Album, durationMs = x.DurationMs, refId = x.RefId, location = x.Kind == "remote" ? x.Location : null, artUrl = x.Kind == "remote" ? x.ArtUrl : null, source = x.Kind == "remote" ? "remote" : x.Kind == "radio" ? "radio" : "local", sourceLabel = srcLabel, serverId = rsid, serverOffline = offline, serverRemoved = removed };
            }) });
        }).Req(Role.View);

        g.MapPost("/playlists", async (HttpContext c) =>
        {
            var b = await c.Request.Body(); var name = (b.Str("name") ?? "").Trim(); if (name.Length is 0 or > 80) return Ext.Bad("name must be 1-80 characters");
            var now = DateTimeOffset.UtcNow.ToString("O"); var id = s.Db.Insert("INSERT INTO playlist(name,created_at,updated_at) VALUES($n,$t,$t)", ("$n", name), ("$t", now));
            if (b.Bool("fromQueue") == true) { var qd = Zone(s, c, b, out var qc) == null ? qc : s.Conductor; SaveItems(s, id, qd.Queue()); qd.SetLink(new Conductor.PlaylistLink(id, name, "playlist", false)); }   // 0.8.3: Save as new - the queue now belongs to the new playlist
            else if (b.Prop("trackIds") is JsonElement a && a.ValueKind == JsonValueKind.Array) SaveItems(s, id, s.Conductor.TracksToItems(a.EnumerateArray().Select(x => x.GetInt64())));
            return Results.Json(new { id });
        }).Req(Role.Control);

        g.MapPut("/playlists/{id:long}", async (long id, HttpContext c) =>
        {
            var b = await c.Request.Body();
            if (Convert.ToInt32(s.Db.Scalar("SELECT COUNT(*) FROM playlist WHERE id=$i", ("$i", id))) == 0) return Ext.Bad("not found", 404);
            if (b.Str("name") is string n) { n = n.Trim(); if (n.Length is 0 or > 80) return Ext.Bad("name must be 1-80 characters"); s.Db.Exec("UPDATE playlist SET name=$n WHERE id=$i", ("$n", n), ("$i", id)); }
            if (b.Prop("trackIds") is JsonElement a && a.ValueKind == JsonValueKind.Array) SaveItems(s, id, s.Conductor.TracksToItems(a.EnumerateArray().Select(x => x.GetInt64())));
            if (b.Bool("fromQueue") == true) { var qd = Zone(s, c, b, out var qc) == null ? qc : s.Conductor; SaveItems(s, id, qd.Queue()); if (s.Db.Scalar("SELECT name FROM playlist WHERE id=$i", ("$i", id)) is string pn) qd.SetLink(new Conductor.PlaylistLink(id, pn, "playlist", false)); }
            s.Db.Exec("UPDATE playlist SET updated_at=$t WHERE id=$i", ("$t", DateTimeOffset.UtcNow.ToString("O")), ("$i", id)); return Results.Json(new { ok = true });
        }).Req(Role.Control);

        // append (or insert at "position") whatever the queue endpoints understand: tracks, an album/artist/genre/year/folder node, a playlist, a station
        g.MapPost("/playlists/{id:long}/items", async (long id, HttpContext c) =>
        {
            if (Convert.ToInt32(s.Db.Scalar("SELECT COUNT(*) FROM playlist WHERE id=$i", ("$i", id))) == 0) return Ext.Bad("not found", 404);
            var b = await c.Request.Body(); var add = ResolveItems(s, b, out var err); if (err != null) return Ext.Bad(err); if (add.Count == 0) return Ext.Bad("nothing to add");
            var cur = PlaylistRefs(s, id); int pos = (int)Math.Clamp(b.Long("position") ?? cur.Count, 0, cur.Count);
            cur.InsertRange(pos, add.Select(PlRow.From));   // 0.8.3: remote songs are kept too
            SaveRefs(s, id, cur); return Results.Json(new { ok = true, added = add.Count, count = cur.Count });
        }).Req(Role.Control);

        // replace the order/content: items = [{kind:"track"|"radio", refId}] (used for drag-to-reorder and removing songs)
        g.MapPut("/playlists/{id:long}/items", async (long id, HttpContext c) =>
        {
            if (Convert.ToInt32(s.Db.Scalar("SELECT COUNT(*) FROM playlist WHERE id=$i", ("$i", id))) == 0) return Ext.Bad("not found", 404);
            var b = await c.Request.Body(); if (b.Prop("items") is not JsonElement arr || arr.ValueKind != JsonValueKind.Array) return Ext.Bad("items must be a list");
            var list = new List<PlRow>();
            foreach (var e in arr.EnumerateArray())
            {
                var k = e.Str("kind") ?? "track";
                if (k == "remote")   // 0.8.3: {kind:"remote", location, title, artist, album, durationMs, artUrl}
                {
                    var loc = e.Str("location"); if (loc == null || !Library.RemoteLibraryHub.IsRemoteLocation(loc)) return Ext.Bad("a remote item needs its location");
                    list.Add(new PlRow("remote", null, PlRow.RemoteJson(new QueueItem(0, "remote", loc, e.Str("title") ?? "Remote song", e.Str("artist") ?? "", e.Str("album") ?? "", e.Long("durationMs") ?? 0, null, null, null, e.Str("artUrl")))));
                    continue;
                }
                var r = e.Long("refId"); if (r == null || k is not ("track" or "radio")) return Ext.Bad("each item needs kind (track or radio) and refId"); list.Add(new PlRow(k, r, null));
            }
            SaveRefs(s, id, list); return Results.Json(new { ok = true, count = list.Count });
        }).Req(Role.Control);

        g.MapDelete("/playlists/{id:long}/items/{index:int}", (long id, int index) =>
        {
            var cur = PlaylistRefs(s, id); if (index < 0 || index >= cur.Count) return Ext.Bad("no such position", 404);
            cur.RemoveAt(index); SaveRefs(s, id, cur); return Results.Json(new { ok = true, count = cur.Count });
        }).Req(Role.Control);

        g.MapDelete("/playlists/{id:long}", (long id) =>
        {
            s.Db.Exec("DELETE FROM playlist_item WHERE playlist_id=$i", ("$i", id)); s.Db.Exec("DELETE FROM playlist WHERE id=$i", ("$i", id)); s.PlaylistImport.DeleteForPlaylist(id); return Results.Json(new { ok = true });
        }).Req(Role.Control);

        // ---- 0.8.2 phase 1: playlist import (M3U / M3U8 / PLS / XSPF / CSV) with a stored report, and export ----
        // body: { text | base64, fileName?, name?, format? }. base64 = the file's raw bytes (UTF-8 with or without a BOM, UTF-16, or an old ANSI .m3u).
        // Creates a playlist from what matched (stream URLs stay stations) and returns the report. The old fields (id, matched, missing, note) are kept.
        g.MapPost("/playlists/import", async (HttpContext c) =>
        {
            var b = await c.Request.Body(); string text;
            if (b.Str("base64") is { } b64) { try { var bytes = Convert.FromBase64String(b64); if (bytes.Length > 8_000_000) return Ext.Bad("That file is too large."); text = Library.PlaylistFormats.Decode(bytes); } catch (FormatException) { return Ext.Bad("base64 is not valid"); } }
            else text = b.Str("text") ?? "";
            if (text.Length > 8_000_000) return Ext.Bad("That file is too large.");
            var (rep, err) = s.PlaylistImport.Import(text, b.Str("name"), b.Str("fileName"), b.Str("format"));
            if (err != null) return Ext.Bad(err);
            s.Events.Publish("playlists");
            var dto = ReportDto(s, rep!);
            int missing = rep!.Items.Count(x => x.Status == "missing"), loose = rep.Items.Count(x => x.Status == "loose");
            return Results.Json(new { id = rep.PlaylistId, reportId = rep.Id, matched = rep.Items.Count(x => x.Status is "matched" or "radio"), loose, missing,
                note = missing + loose > 0 ? $"{loose} songs need a look and {missing} were not found in your library." : null, report = dto });
        }).Req(Role.Control);
        g.MapGet("/playlists/{id:long}/import-report", (long id) => s.PlaylistImport.ForPlaylist(id) is { } r ? Results.Json(ReportDto(s, r)) : Ext.Bad("This playlist has no import report.", 404)).Req(Role.View);
        g.MapGet("/playlists/imports/{rid:long}", (long rid) => s.PlaylistImport.Get(rid) is { } r ? Results.Json(ReportDto(s, r)) : Ext.Bad("not found", 404)).Req(Role.View);
        // body: { action: "accept" | "pick" | "skip", trackId? (pick) }
        g.MapPost("/playlists/imports/{rid:long}/items/{index:int}", async (long rid, int index, HttpContext c) =>
        {
            var b = await c.Request.Body(); var (it, err, code) = s.PlaylistImport.Resolve(rid, index, b.Str("action"), b.Long("trackId"));
            if (err != null) return Ext.Bad(err, code);
            s.Events.Publish("playlists");
            return Results.Json(new { ok = true, item = ItemDto(s, it!), report = ReportDto(s, s.PlaylistImport.Get(rid)!) });
        }).Req(Role.Control);
        g.MapPost("/playlists/imports/{rid:long}/accept-all", (long rid) =>
        {
            var (n, err, code) = s.PlaylistImport.AcceptAll(rid); if (err != null) return Ext.Bad(err, code);
            s.Events.Publish("playlists"); return Results.Json(new { ok = true, added = n, report = ReportDto(s, s.PlaylistImport.Get(rid)!) });
        }).Req(Role.Control);
        // "Pick another": the closest songs by tags, or a library search when q is given
        g.MapGet("/playlists/imports/{rid:long}/items/{index:int}/candidates", (long rid, int index, string? q, int? limit) =>
        {
            if (!string.IsNullOrWhiteSpace(q)) return Results.Json(s.Library.Search(q, Math.Clamp(limit ?? 20, 1, 50)).Select(t => TrackDto(s, t.Id)).Where(x => x != null));
            var list = s.PlaylistImport.Candidates(rid, index, limit ?? 10); if (list == null) return Ext.Bad("not found", 404);
            return Results.Json(list.Select(x => TrackDto(s, x.Track.Id, Math.Round(x.Score, 3))).Where(x => x != null));
        }).Req(Role.View);
        g.MapGet("/playlists/imports/{rid:long}/missing.csv", (long rid) =>
        {
            var r = s.PlaylistImport.Get(rid); if (r == null) return Ext.Bad("not found", 404);
            return Results.File(System.Text.Encoding.UTF8.GetPreamble().Concat(System.Text.Encoding.UTF8.GetBytes(Library.PlaylistImportService.MissingCsv(r))).ToArray(),
                "text/csv; charset=utf-8", Library.PlaylistImportService.FileName(r.Name + " - not in library", "csv"));
        }).Req(Role.View);
        // format = m3u8 (default; paths relative to the main library root unless paths=absolute) | csv (Title, Artist, Album, Duration, Path)
        g.MapGet("/playlists/{id:long}/export", (long id, string? format, string? paths) =>
        {
            var x = s.PlaylistImport.ExportRows(id); if (x == null) return Ext.Bad("not found", 404);
            var (name, rows, roots) = x.Value; var f = (format ?? "m3u8").ToLowerInvariant();
            if (f == "csv") return Results.File(System.Text.Encoding.UTF8.GetPreamble().Concat(System.Text.Encoding.UTF8.GetBytes(Library.PlaylistExport.Csv(rows))).ToArray(), "text/csv; charset=utf-8", Library.PlaylistImportService.FileName(name, "csv"));
            if (f is not ("m3u8" or "m3u")) return Ext.Bad("format must be m3u8 or csv");
            return Results.File(System.Text.Encoding.UTF8.GetBytes(Library.PlaylistExport.M3u8(name, rows, roots, paths != "absolute")), "audio/x-mpegurl; charset=utf-8", Library.PlaylistImportService.FileName(name, "m3u8"));
        }).Req(Role.View);

        // ---- smart playlists (rules over the local library) ----
        static Features.SmartPlaylistService.Rules Rules(JsonElement b) { try { return b.Prop("rules") is JsonElement r && r.ValueKind == JsonValueKind.Object ? r.Deserialize<Features.SmartPlaylistService.Rules>(new JsonSerializerOptions(JsonSerializerDefaults.Web)) ?? new() : new(); } catch { return new(); } }
        g.MapGet("/smart", () => Results.Json(s.Smart.All().Select(x => new { id = x.Id, name = x.Name, rules = x.Rules, count = s.Smart.Resolve(x.Rules).Count, smart = true }))).Req(Role.View);
        g.MapPost("/smart/preview", async (HttpContext c) => { var b = await c.Request.Body(); var r = Rules(b); var err = Features.SmartPlaylistService.Clean(r);
            return err != null ? Results.Json(new { count = 0, total = 0, durationMs = 0, sample = Array.Empty<string>(), rows = Array.Empty<object>(), error = err, localOnly = true }) : Results.Json(s.Smart.Preview(r)); }).Req(Role.View);
        g.MapPost("/smart", async (HttpContext c) => { var b = await c.Request.Body(); var (sp, err) = s.Smart.Save(null, b.Str("name"), Rules(b)); return err != null ? Ext.Bad(err) : Results.Json(new { id = sp!.Id }); }).Req(Role.Control);
        g.MapPut("/smart/{id:long}", async (long id, HttpContext c) => { var b = await c.Request.Body(); var (sp, err) = s.Smart.Save(id, b.Str("name"), Rules(b)); return err != null ? Ext.Bad(err) : Results.Json(new { id = sp!.Id }); }).Req(Role.Control);
        g.MapDelete("/smart/{id:long}", (long id) => s.Smart.Delete(id) ? Results.Json(new { ok = true }) : Ext.Bad("not found", 404)).Req(Role.Control);

        // ---- 0.8.2 phase 2: star ratings (0-5; 0 clears) and lifetime play stats ----
        g.MapGet("/ratings", () => Results.Json(Features.TrackStats.Ratings(s.Db).Select(x => new { trackId = x.TrackId, stars = x.Stars }))).Req(Role.View);
        g.MapPut("/ratings", async (HttpContext c) =>
        {
            var b = await c.Request.Body(); if (b.Long("trackId") is not long tid) return Ext.Bad("trackId is needed");
            var err = Features.TrackStats.Rate(s.Db, tid, (int)(b.Long("stars") ?? -1)); if (err != null) return Ext.Bad(err);
            s.Events.Publish("ratings"); return Results.Json(new { ok = true, trackId = tid, stars = (int)(b.Long("stars") ?? 0) });
        }).Req(Role.Control);
        g.MapGet("/tracks/{id:long}/stats", (long id) => { var x = Features.TrackStats.Get(s.Db, id); return Results.Json(new { trackId = x.TrackId, playCount = x.PlayCount, skipCount = x.SkipCount, lastPlayed = x.LastPlayed, rating = x.Rating }); }).Req(Role.View);

        // ---- play history (local) + Last.fm (opt-in; the secret and session key never leave the server) ----
        g.MapGet("/history", (HttpContext c) =>
        {
            string? gid = null; if (!string.IsNullOrWhiteSpace(c.Request.Query["zoneId"].FirstOrDefault())) { if (Zone(s, c, default, out var cd) is { } bad) return bad; gid = cd.GroupId; }
            return Results.Json(s.History.Recent(gid, int.TryParse(c.Request.Query["limit"].FirstOrDefault(), out var l) ? l : 100));
        }).Req(Role.View);
        g.MapDelete("/history", () => { s.History.ClearAll(); return Results.Json(new { ok = true }); }).Req(Role.Admin);
        g.MapGet("/lastfm", () => Results.Json(s.History.LastFm.Status())).Req(Role.Admin);
        g.MapPut("/lastfm", async (HttpContext c) =>
        {
            var b = await c.Request.Body(); s.History.LastFm.SetKeys(b.Str("apiKey"), b.Str("secret"));
            if (b.Bool("enabled") is bool on) s.History.LastFm.SetEnabled(on);
            return Results.Json(s.History.LastFm.Status());
        }).Req(Role.Admin);
        g.MapPost("/lastfm/connect", async () => { var (url, err) = await s.History.LastFm.Begin(); return err != null ? Ext.Bad(err) : Results.Json(new { url }); }).Req(Role.Admin);
        g.MapPost("/lastfm/finish", async () => { var err = await s.History.LastFm.Finish(); return err != null ? Ext.Bad(err, 409) : Results.Json(s.History.LastFm.Status()); }).Req(Role.Admin);
        g.MapPost("/lastfm/disconnect", () => { s.History.LastFm.Disconnect(); return Results.Json(s.History.LastFm.Status()); }).Req(Role.Admin);

        // ---- radio ----
        // 0.8.1 t2732u: My stations can be reordered; the saved id list lives on the server (same for every client, survives a restart).
        // With no list yet, the original order is used (favorites first, then A–Z).
        g.MapGet("/radio", () => Results.Json(ListRadio(s))).Req(Role.View);
        g.MapGet("/radio/order", () => Results.Json(new { order = Features.RadioOrder.Load(s.Db) })).Req(Role.View);
        g.MapPut("/radio/order", async (HttpContext c) =>
        {
            var b = await c.Request.Body();
            if (b.ValueKind != JsonValueKind.Object || !b.TryGetProperty("order", out var o)) return Ext.Bad("expected { order: [station ids] }");
            var list = Features.RadioOrder.Normalize(o, Features.RadioOrder.KnownIds(s.Db));
            if (list == null) return Ext.Bad($"order must be a list of up to {Features.RadioOrder.MaxEntries} station ids");
            Features.RadioOrder.Save(s.Db, list); s.Events.Publish("radio");
            return Results.Json(new { ok = true, order = list });
        }).Req(Role.Control);

        g.MapPost("/radio", async (HttpContext c) =>
        {
            var b = await c.Request.Body(); var name = (b.Str("name") ?? "").Trim(); var url = (b.Str("url") ?? "").Trim();
            if (name.Length is 0 or > 80) return Ext.Bad("name must be 1-80 characters");
            if (!Uri.TryCreate(url, UriKind.Absolute, out var u) || u.Scheme is not ("http" or "https")) return Ext.Bad("the stream address must start with http:// or https://");
            return Results.Json(new { id = s.Db.Insert("INSERT INTO radio_station(name,url,genre,favorite) VALUES($n,$u,$g,$f)", ("$n", name), ("$u", url), ("$g", b.Str("genre")), ("$f", b.Bool("favorite") == true ? 1 : 0)) });
        }).Req(Role.Control);

        g.MapPut("/radio/{id:long}", async (long id, HttpContext c) =>
        {
            var b = await c.Request.Body();
            if (b.Str("name") is string n) s.Db.Exec("UPDATE radio_station SET name=$n WHERE id=$i", ("$n", n.Trim()), ("$i", id));
            if (b.Str("url") is string url) { if (!Uri.TryCreate(url, UriKind.Absolute, out var u) || u.Scheme is not ("http" or "https")) return Ext.Bad("the stream address must start with http:// or https://"); s.Db.Exec("UPDATE radio_station SET url=$u WHERE id=$i", ("$u", url), ("$i", id)); }
            if (b.Bool("favorite") is bool f) s.Db.Exec("UPDATE radio_station SET favorite=$f WHERE id=$i", ("$f", f ? 1 : 0), ("$i", id));
            return Results.Json(new { ok = true });
        }).Req(Role.Control);

        g.MapDelete("/radio/{id:long}", (long id) => { s.Db.Exec("DELETE FROM playlist_item WHERE radio_id=$i", ("$i", id)); s.Db.Exec("DELETE FROM radio_station WHERE id=$i", ("$i", id)); return Results.Json(new { ok = true }); }).Req(Role.Control);
    }

    private static object ListRadio(Services s)
    {
        // HWMP-180: playCount / lastPlayedAt (saved stations only) ride along for the Home "Recent radio stations" row; the list order is unchanged.
        var rows = s.Db.Query("SELECT id,name,url,genre,favorite,logo_url,play_count,last_played_at FROM radio_station ORDER BY favorite DESC, name COLLATE NOCASE, id",
            r => new { id = r.GetInt64(0), name = r.GetString(1), url = r.GetString(2), genre = r.IsDBNull(3) ? null : r.GetString(3), favorite = r.GetInt32(4) != 0, logoUrl = r.IsDBNull(5) ? null : r.GetString(5),
                playCount = r.IsDBNull(6) ? 0 : r.GetInt64(6), lastPlayedAt = r.IsDBNull(7) ? null : r.GetString(7) });
        return Features.RadioOrder.Apply(rows, Features.RadioOrder.Load(s.Db), r => r.id);
    }

    /// <summary>0.8.3: one saved playlist row. Kind track | radio (Ref = its id) or remote (Remote = JSON with the location and tags).</summary>
    internal sealed record PlRow(string Kind, long? Ref, string? Remote)
    {
        public static PlRow From(QueueItem x) => x.Kind == "remote" ? new("remote", null, RemoteJson(x)) : new(x.Kind, x.RefId, null);
        public static string RemoteJson(QueueItem q) => JsonSerializer.Serialize(new { u = q.Location, t = q.Title, ar = q.Artist, al = q.Album, d = q.DurationMs, img = q.ArtUrl, n = q.TrackNo, g = q.Genre, y = q.Year });
        public static QueueItem? RemoteItem(string? json)
        {
            if (string.IsNullOrEmpty(json)) return null;
            try
            {
                using var doc = JsonDocument.Parse(json); var e = doc.RootElement;
                string? P(string n) => e.TryGetProperty(n, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
                int? I(string n) => e.TryGetProperty(n, out var v) && v.ValueKind == JsonValueKind.Number && v.TryGetInt32(out var i) ? i : null;
                var u = P("u"); if (u == null || !Library.RemoteLibraryHub.IsRemoteLocation(u)) return null;
                return new QueueItem(0, "remote", u, P("t") ?? "Remote song", P("ar") ?? "", P("al") ?? "", e.TryGetProperty("d", out var dv) && dv.ValueKind == JsonValueKind.Number && dv.TryGetInt64(out var dl) ? dl : 0, null, P("g"), I("y"), P("img"), I("n"));
            }
            catch (JsonException) { return null; }
        }
    }

    private static List<PlRow> PlaylistRefs(Services s, long id) => s.Db.Query("SELECT track_id,radio_id,remote_json FROM playlist_item WHERE playlist_id=$p ORDER BY position",
        r => !r.IsDBNull(2) ? new PlRow("remote", null, r.GetString(2)) : !r.IsDBNull(0) ? new PlRow("track", r.GetInt64(0), null) : new PlRow("radio", r.IsDBNull(1) ? null : r.GetInt64(1), null), ("$p", id));

    private static void InsertPlRow(SqliteConnection c, SqliteTransaction? tx, long id, int pos, PlRow x) =>
        Db.Exec(c, "INSERT INTO playlist_item(playlist_id,position,track_id,radio_id,remote_json) VALUES($p,$o,$t,$r,$j)", tx, ("$p", id), ("$o", pos), ("$t", x.Kind == "track" ? x.Ref : null), ("$r", x.Kind == "radio" ? x.Ref : null), ("$j", x.Kind == "remote" ? x.Remote : null));

    private static void SaveRefs(Services s, long id, List<PlRow> refs)
    {
        using var c = s.Db.Open(); using var tx = c.BeginTransaction();
        Db.Exec(c, "DELETE FROM playlist_item WHERE playlist_id=$p", tx, ("$p", id)); int pos = 0;
        foreach (var x in refs) InsertPlRow(c, tx, id, pos++, x);
        Db.Exec(c, "UPDATE playlist SET updated_at=$t WHERE id=$i", tx, ("$t", DateTimeOffset.UtcNow.ToString("O")), ("$i", id));
        tx.Commit();
    }

    // 0.8.2 phase 1: import report DTOs (the library file behind a match is shown so the user can judge a loose one: format, bitrate, path)
    private static object ReportDto(Services s, Library.PlaylistImportService.Report r) => new
    {
        id = r.Id, playlistId = r.PlaylistId, name = r.Name, format = r.Format, fileName = r.FileName, createdAt = r.CreatedAt,
        counts = new { total = r.Items.Count, matched = r.Items.Count(x => x.Status is "matched" or "accepted"), radio = r.Items.Count(x => x.Status == "radio"), loose = r.Items.Count(x => x.Status == "loose"),
            missing = r.Items.Count(x => x.Status is "missing" or "skipped") },
        items = r.Items.Select(x => ItemDto(s, x)),
    };
    private static object ItemDto(Services s, Library.PlaylistImportService.Item x) => new
    {
        index = x.Index, status = x.Status, how = x.How, score = x.Score,
        entry = new { title = x.Title, artist = x.Artist, album = x.Album, durationMs = x.DurationMs, location = x.Location, isrc = x.Isrc },
        track = x.TrackId is long t ? TrackDto(s, t) : null, suggested = x.SuggestedId is long g ? TrackDto(s, g) : null, radioId = x.RadioId, was = x.Was,
    };
    private static object? TrackDto(Services s, long id, double? score = null) => s.Db.Query("SELECT id,title,artist,album,duration_ms,path,codec,bitrate,sample_rate FROM track WHERE id=$i",
        r => (object)new { id = r.GetInt64(0), title = r.GetString(1), artist = r.GetString(2), album = r.GetString(3), durationMs = r.GetInt64(4), path = r.GetString(5),
            codec = r.IsDBNull(6) ? null : r.GetString(6), bitrate = r.IsDBNull(7) ? (int?)null : r.GetInt32(7), sampleRate = r.IsDBNull(8) ? (int?)null : r.GetInt32(8), score }, ("$i", id)).FirstOrDefault();

    private static string Esc(string x) => x.Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_");

    private static void SaveItems(Services s, long playlistId, IEnumerable<QueueItem> items)
    {
        s.Db.Exec("DELETE FROM playlist_item WHERE playlist_id=$p", ("$p", playlistId)); int pos = 0;
        foreach (var it in items)
            s.Db.Exec("INSERT INTO playlist_item(playlist_id,position,track_id,radio_id,remote_json) VALUES($p,$o,$t,$r,$j)", ("$p", playlistId), ("$o", pos++), ("$t", it.Kind == "track" ? it.RefId : null), ("$r", it.Kind == "radio" ? it.RefId : null), ("$j", it.Kind == "remote" ? PlRow.RemoteJson(it) : null));
    }
    /** 0.2.0 item 24: the Getting started step "Play a test song or test sound" is done once anything was played or a test sound went out. */
    public static void MarkFirstSound(Services s) { try { if (s.Db.Setting("ui.firstSound") != "true") s.Db.SetSetting("ui.firstSound", "true"); } catch { /* best effort */ } }
}
