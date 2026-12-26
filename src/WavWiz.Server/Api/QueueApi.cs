using WavWiz.Server.Zones;
namespace WavWiz.Server.Api;

public static class QueueApi
{
    public static void Map(RouteGroupBuilder g, Services s)
    {
        g.MapGet("/queues", () => Results.Json(s.Queues.State())).Req(Role.View);

        g.MapPost("/queues", async (HttpContext c) =>
        {
            var b = await c.Request.Body();
            var zids = b.LongList("zoneIds");
            var dids = b.LongList("deviceIds");
            var (q, err, st) = s.Queues.CreateQueue(b.Str("name"), zids, dids, isJukebox: false, locked: b.Bool("locked") == true);
            return err != null ? Ext.Bad(err, st) : Results.Json(new { ok = true, queue = q, state = s.Queues.State() });
        }).Req(Role.Control);

        g.MapPatch("/queues/{id}", async (string id, HttpContext c) =>
        {
            var b = await c.Request.Body();
            var (err, st) = s.Queues.UpdateQueue(id, b.Str("name"), b.Bool("locked"));
            return err != null ? Ext.Bad(err, st) : Results.Json(new { ok = true, state = s.Queues.State() });
        }).Req(Role.Control);

        g.MapDelete("/queues/{id}", (string id) =>
        {
            var (err, st) = s.Queues.CloseQueue(id);
            return err != null ? Ext.Bad(err, st) : Results.Json(new { ok = true, state = s.Queues.State() });
        }).Req(Role.Control);

        g.MapPost("/queues/{id}/zone", async (string id, HttpContext c) =>
        {
            var b = await c.Request.Body();
            var zid = b.Long("zoneId");
            if (zid == null) return Ext.Bad("zoneId required");
            var assigned = b.Bool("assigned") ?? true;
            var (state, err, st) = s.Queues.AssignZone(id, zid.Value, assigned);
            return err != null ? Ext.Bad(err, st) : Results.Json(new { ok = true, state });
        }).Req(Role.Control);

        g.MapPost("/queues/{id}/speaker", async (string id, HttpContext c) =>
        {
            var b = await c.Request.Body();
            var did = b.Long("deviceId");
            if (did == null) return Ext.Bad("deviceId required");
            var assigned = b.Bool("assigned") ?? true;
            var (state, err, st) = s.Queues.AssignSpeaker(id, did.Value, assigned);
            return err != null ? Ext.Bad(err, st) : Results.Json(new { ok = true, state });
        }).Req(Role.Control);

        g.MapPost("/queues/{id}/volume", async (string id, HttpContext c) =>
        {
            var b = await c.Request.Body();
            var lvl = b.Num("level");
            if (lvl == null) return Ext.Bad("level required");
            var (slider, err, st) = s.Queues.SetQueueVolume(id, lvl.Value);
            return err != null ? Ext.Bad(err, st) : Results.Json(new { ok = true, volume = slider });
        }).Req(Role.Control);

        g.MapPut("/queues/{id}/volumelock", async (string id, HttpContext c) =>
        {
            var b = await c.Request.Body();
            var (slider, err, st) = s.Queues.SetQueueVolumeLock(id, b.Bool("locked") ?? false);
            return err != null ? Ext.Bad(err, st) : Results.Json(new { ok = true, volume = slider, volumeLock = b.Bool("locked") ?? false });
        }).Req(Role.Control);

        g.MapPost("/queues/pause-all", () =>
        {
            var paused = s.Queues.PauseAll();
            return Results.Json(new { ok = true, pausedIds = paused });
        }).Req(Role.Control);

        g.MapPost("/queues/play-all", async (HttpContext c) =>
        {
            var b = await c.Request.Body();
            List<string>? ids = null;
            if (b.ValueKind == System.Text.Json.JsonValueKind.Object && b.TryGetProperty("queueIds", out var arr) && arr.ValueKind == System.Text.Json.JsonValueKind.Array)
                ids = arr.EnumerateArray().Select(x => x.GetString()).Where(x => !string.IsNullOrWhiteSpace(x)).Cast<string>().ToList();
            var resumed = s.Queues.PlayAll(ids);
            return Results.Json(new { ok = true, resumedIds = resumed });
        }).Req(Role.Control);

        // Dedicated Jukebox Queue start/stop
        g.MapPost("/queues/jukebox/start", async (HttpContext c) =>
        {
            var b = await c.Request.Body();
            var zids = b.LongList("zoneIds");
            var dids = b.LongList("deviceIds");
            var locked = b.Bool("locked") ?? true;
            var (q, err, st) = s.Queues.StartJukeboxQueue(zids, dids, locked);
            if (err != null) return Ext.Bad(err, st);
            return Results.Json(new { ok = true, queue = q, state = s.Queues.State() });
        }).Req(Role.Control);

        g.MapPost("/queues/jukebox/stop", () =>
        {
            s.Queues.StopJukeboxQueue();
            return Results.Json(new { ok = true, state = s.Queues.State() });
        }).Req(Role.Control);

        // Per-speaker Volume Lock (unified volume model: Volume Lock lives on individual speakers only)
        g.MapPut("/zones/{id:long}/volumelock", async (long id, HttpContext c) =>
        {
            var b = await c.Request.Body();
            var (locked, ceiling, err) = s.Queues.SetSpeakerVolumeLock(id, b.Bool("locked") ?? false, b.Num("ceiling"));
            return err != null ? Ext.Bad(err, 404) : Results.Json(new { ok = true, volumeLock = locked, volumeCeiling = ceiling });
        }).Req(Role.Control);

                // Zone Lock + Simplified Zone Volume Lock
        g.MapPut("/groups/{id:long}/lock", async (long id, HttpContext c) =>
        {
            var b = await c.Request.Body();
            var err = s.Queues.SetZoneLock(id, b.Bool("locked") ?? false);
            return err != null ? Ext.Bad(err, 404) : Results.Json(new { ok = true, locked = b.Bool("locked") ?? false });
        }).Req(Role.Control);

        g.MapPut("/groups/{id:long}/volumelock", async (long id, HttpContext c) =>
        {
            var b = await c.Request.Body();
            var (slider, err) = s.Queues.SetZoneVolumeLock(id, b.Bool("locked") ?? false);
            return err != null ? Ext.Bad(err, 404) : Results.Json(new { ok = true, volume = slider, volumeLock = b.Bool("locked") ?? false });
        }).Req(Role.Control);

        g.MapPost("/groups/{id:long}/volume-lock-level", async (long id, HttpContext c) =>
        {
            var b = await c.Request.Body();
            var lvl = b.Num("level");
            if (lvl == null) return Ext.Bad("level required");
            var (slider, err) = s.Queues.SetZoneVolume(id, lvl.Value);
            return err != null ? Ext.Bad(err, 404) : Results.Json(new { ok = true, volume = slider });
        }).Req(Role.Control);
    }
}
