using System.Text.Json;
using WavWiz.Server.Features;
namespace WavWiz.Server.Api;

public static class FeaturesApi
{
    public static void Map(RouteGroupBuilder g, Services s)
    {
        // ---- B1/B2 speaker profiles + follow ----
        g.MapGet("/speakers/profiles", () => Results.Json(s.Speakers.Profiles())).Req(Role.View);
        g.MapPost("/speakers/profiles", async (HttpContext c) => { var b = await c.Request.Body(); var (id, err) = s.Speakers.Upsert(b); return err != null ? Ext.Bad(err) : Results.Json(new { id }); }).Req(Role.Control);
        g.MapDelete("/speakers/profiles/{id:long}", (long id) => { s.Speakers.Delete(id); return Results.Json(new { ok = true }); }).Req(Role.Control);
        g.MapPost("/speakers/profiles/capture", async (HttpContext c) =>
        {
            var b = await c.Request.Body(); var zid = b.Long("deviceId") ?? b.Long("zoneId"); if (zid == null) return Ext.Bad("deviceId required");
            var (id, err) = s.Speakers.CaptureFromDevice(zid.Value, b.Str("name"), b.Bool("follow") == true);
            return err != null ? Ext.Bad(err) : Results.Json(new { id });
        }).Req(Role.Control);

        // ---- 0.3.6 K6 speaker settings profiles ----
        g.MapGet("/profiles", () => Results.Json(s.Profiles.List().Select(p => new { id = p.Id, name = p.Name, data = p.Data, updatedAt = p.UpdatedAt }))).Req(Role.View);
        g.MapGet("/profiles/for/{zoneId:long}", (long zoneId) => { var id = s.Profiles.LoadedOn(zoneId); return Results.Json(new { profileId = id, modified = id is long i && s.Profiles.Modified(zoneId, i) }); }).Req(Role.View);
        g.MapPost("/profiles", async (HttpContext c) => { var b = await c.Request.Body(); var zid = b.Long("zoneId") ?? b.Long("deviceId"); if (zid == null) return Ext.Bad("zoneId required");
            var (id, err) = s.Profiles.Save(b.Str("name"), b.Long("id"), zid.Value); return err != null ? Ext.Bad(err) : Results.Json(new { id }); }).Req(Role.Admin);
        g.MapDelete("/profiles/{id:long}", (long id) => { s.Profiles.Delete(id); return Results.Json(new { ok = true }); }).Req(Role.Admin);
        g.MapPost("/profiles/{id:long}/apply", async (long id, HttpContext c) => { var b = await c.Request.Body(); var zid = b.Long("zoneId") ?? b.Long("deviceId"); if (zid == null) return Ext.Bad("zoneId required");
            if (!ZoneApi.IsAdmin(c) && !s.Zones.IsMine(zid.Value, c.Who(), c.Connection.RemoteIpAddress)) return Ext.Bad("Only an administrator can load a profile onto another person's device.", 403);
            var (err, skipped) = s.Profiles.Apply(id, zid.Value, withCap: ZoneApi.IsAdmin(c)); return err != null ? Ext.Bad(err, 404) : Results.Json(new { ok = true, skipped }); }).Req(Role.Control);

        // ---- B3 scenes ----
        g.MapGet("/scenes", () => Results.Json(s.Scenes.List())).Req(Role.View);
        g.MapPost("/scenes", async (HttpContext c) =>
        {
            var b = await c.Request.Body();
            var members = ParseMembers(b);
            var (id, err) = s.Scenes.Create(b.Str("name"), b.Str("icon"), members);
            if (err == null && ParseRecipe(b) is { } rec) s.Scenes.SetRecipe(id, rec);
            return err != null ? Ext.Bad(err) : Results.Json(new { id });
        }).Req(Role.Admin);
        g.MapPost("/scenes/capture", async (HttpContext c) => { var b = await c.Request.Body(); var (id, err) = s.Scenes.Capture(b.Str("name"), b.Long("id")); return err != null ? Ext.Bad(err) : Results.Json(new { id }); }).Req(Role.Admin);
        g.MapPut("/scenes/{id:long}", async (long id, HttpContext c) => { var b = await c.Request.Body(); var err = s.Scenes.Update(id, b.Str("name"), b.Str("icon"), ParseMembers(b)); if (err == null && b.Prop("recipe") != null) s.Scenes.SetRecipe(id, ParseRecipe(b)); return err != null ? Ext.Bad(err, err.Contains("not found") ? 404 : 400) : Results.Json(new { ok = true }); }).Req(Role.Admin);
        g.MapDelete("/scenes/{id:long}", (long id, bool? force) =>
        {   // 0.3.0: a scene used by schedules is not deleted silently (409 + their names) unless forced
            var users = s.Schedules.UsingScene(id);
            if (users.Count > 0 && force != true) return Results.Json(new { error = "This scene is used by: " + string.Join(", ", users) + ".", schedules = users }, statusCode: 409);
            s.Scenes.Delete(id); return Results.Json(new { ok = true });
        }).Req(Role.Admin);
        g.MapGet("/scenes/active", () => Results.Json(new { activeSceneId = s.Scenes.ActiveSceneId() })).Req(Role.View);
        g.MapPost("/scenes/{id:long}/apply", (long id) => { var err = s.Scenes.Apply(id); return err != null ? Ext.Bad(err, err.Contains("locked", StringComparison.OrdinalIgnoreCase) ? 409 : 404) : Results.Json(new { ok = true }); }).Req(Role.Control);

        // ---- B4 schedules ----
        g.MapGet("/schedules", () => Results.Json(s.Schedules.List())).Req(Role.View);
        g.MapPost("/schedules", async (HttpContext c) => { var b = await c.Request.Body(); var (id, err) = s.Schedules.Create(b); return err != null ? Ext.Bad(err) : Results.Json(new { id }); }).Req(Role.Admin);
        g.MapPut("/schedules/{id:long}", async (long id, HttpContext c) => { var b = await c.Request.Body(); var err = s.Schedules.Update(id, b); return err != null ? Ext.Bad(err, err.Contains("not found") ? 404 : 400) : Results.Json(new { ok = true }); }).Req(Role.Admin);
        g.MapDelete("/schedules/{id:long}", (long id) => { s.Schedules.Delete(id); return Results.Json(new { ok = true }); }).Req(Role.Admin);
        // ---- 0.3.0 §7.1 backup and restore (admin only) ----
        g.MapGet("/backup", () => Results.File(s.Backup.Export(WavWiz.Core.WavWizInfo.Version), "application/octet-stream", $"WavWiz-{DateTime.Now:yyyy-MM-dd}.wavwizbackup")).Req(Role.Admin);
        g.MapPost("/backup/preview", async (HttpContext c) => { var p = Features.BackupService.Read(await ReadAll(c)); return p.Error != null ? Ext.Bad(p.Error) : Results.Json(s.Backup.Preview(p.Root)); }).Req(Role.Admin);
        g.MapPost("/backup/import", async (HttpContext c) => { var p = Features.BackupService.Read(await ReadAll(c)); if (p.Error != null) return Ext.Bad(p.Error); var undo = s.Backup.SaveSnapshot(WavWiz.Core.WavWizInfo.Version, true); var (n, miss) = s.Backup.Import(p.Root); var classic = Features.ClassicQueueImport.IsClassicBackup(p.Root); /* HWMP-175 */ if (classic) { try { Features.ClassicQueueImport.Convert(s.Db); } catch { } } try { s.Queues.ReloadAfterImport(); } catch { } try { s.Links?.Apply(); } catch { } return Results.Json(new { ok = true, rows = n, songsNotInLibrary = miss, undo = undo.Name }); }).Req(Role.Admin);
        // ---- 0.3.6 K20: Back up now (a snapshot on the server), the saved list, restore from one (with an automatic "before restore" snapshot for Undo) ----
        g.MapPost("/backup/now", () => { try { return Results.Json(s.Backup.SaveSnapshot(WavWiz.Core.WavWizInfo.Version)); } catch (Exception e) { return Ext.Bad("Could not save a backup. " + e.Message, 500); } }).Req(Role.Admin);
        g.MapGet("/backup/list", () => Results.Json(s.Backup.ListSnapshots())).Req(Role.Admin);
        g.MapPost("/backup/preview-saved", async (HttpContext c) => { var b = await c.Request.Body(); var raw = s.Backup.ReadSnapshot(b.Str("name") ?? ""); if (raw == null) return Ext.Bad("That backup is not on this server any more.", 404); var p = Features.BackupService.Read(raw); return p.Error != null ? Ext.Bad(p.Error) : Results.Json(s.Backup.Preview(p.Root)); }).Req(Role.Admin);
        g.MapPost("/backup/restore-saved", async (HttpContext c) => { var b = await c.Request.Body(); var raw = s.Backup.ReadSnapshot(b.Str("name") ?? ""); if (raw == null) return Ext.Bad("That backup is not on this server any more.", 404); var p = Features.BackupService.Read(raw); if (p.Error != null) return Ext.Bad(p.Error);
            var undo = s.Backup.SaveSnapshot(WavWiz.Core.WavWizInfo.Version, true); var (n, miss) = s.Backup.Import(p.Root); var classic = Features.ClassicQueueImport.IsClassicBackup(p.Root); /* HWMP-175 */ if (classic) { try { Features.ClassicQueueImport.Convert(s.Db); } catch { } } try { s.Queues.ReloadAfterImport(); } catch { } try { s.Links?.Apply(); } catch { } return Results.Json(new { ok = true, rows = n, songsNotInLibrary = miss, undo = undo.Name }); }).Req(Role.Admin);
        // ---- 0.3.0 alarms + sleep timer ----
        g.MapGet("/schedules/clock", () => Results.Json(s.Schedules.ClockDto())).Req(Role.View);
        g.MapPost("/schedules/{id:long}/run", (long id, double? testFadeSec) => { var err = s.Schedules.RunNow(id, testFadeSec); return err != null ? Ext.Bad(err, 404) : Results.Json(new { ok = true }); }).Req(Role.Control);
        g.MapPost("/schedules/{id:long}/skip", (long id) => { var (sk, err) = s.Schedules.Skip(id); return err != null ? Ext.Bad(err, err.Contains("not found") ? 404 : 400) : Results.Json(new { ok = true, skipped = sk }); }).Req(Role.Control);
        g.MapGet("/alarm", () => Results.Json(new { alarm = s.Schedules.Active == null ? null : s.Schedules.AlarmState() })).Req(Role.View);
        g.MapPost("/alarm/snooze", () => { var err = s.Schedules.Snooze(); return err != null ? Ext.Bad(err, 409) : Results.Json(s.Schedules.AlarmState()); }).Req(Role.Control);
        g.MapPost("/alarm/stop", () => { var err = s.Schedules.StopAlarm(); return err != null ? Ext.Bad(err, 409) : Results.Json(new { ok = true }); }).Req(Role.Control);
        g.MapGet("/sleep", () => Results.Json(s.Sleep.State())).Req(Role.View);
        g.MapPost("/sleep", async (HttpContext c) => { var b = await c.Request.Body(); var err = s.Sleep.Set(b.Str("mode"), b.Num("minutes"), b.LongList("zoneIds"), b.Str("zoneKey"), SleepKeys(b), b.Str("queueId")); return err != null ? Ext.Bad(err) : Results.Json(s.Sleep.State()); }).Req(Role.Control);

        // ---- B6 radio finder ----
        g.MapGet("/radio/finder/search", async (string? name, string? tag, string? country, int? limit) =>
        {
            try { return Results.Json(await s.RadioFinder.SearchAsync(name, tag, country, limit ?? 40)); }
            catch (Exception e) { return Ext.Bad(e.Message, 502); }
        }).Req(Role.View);
        g.MapGet("/radio/finder/countries", async () => { try { return Results.Json(await s.RadioFinder.CountriesAsync()); } catch (Exception e) { return Ext.Bad(e.Message, 502); } }).Req(Role.View);
        g.MapGet("/radio/finder/tags", async (int? limit) => { try { return Results.Json(await s.RadioFinder.TagsAsync(limit ?? 80)); } catch (Exception e) { return Ext.Bad(e.Message, 502); } }).Req(Role.View);
        g.MapGet("/radio/finder/favorites", () => Results.Json(s.RadioFinder.Favorites())).Req(Role.View);
        g.MapPost("/radio/finder/favorites", async (HttpContext c) => { var b = await c.Request.Body(); var err = s.RadioFinder.AddFavorite(b); return err != null ? Ext.Bad(err) : Results.Json(new { ok = true }); }).Req(Role.Control);
        g.MapDelete("/radio/finder/favorites/{uuid}", (string uuid) => { s.RadioFinder.RemoveFavorite(uuid); return Results.Json(new { ok = true }); }).Req(Role.Control);
        g.MapPost("/radio/finder/save", async (HttpContext c) => { var b = await c.Request.Body(); return Results.Json(new { id = s.RadioFinder.SaveToLibrary(b) }); }).Req(Role.Control);
        g.MapGet("/podcasts", () => Results.Json(s.RadioFinder.Podcasts())).Req(Role.View);
        g.MapPost("/podcasts", async (HttpContext c) => { var b = await c.Request.Body(); var (id, err) = await s.RadioFinder.AddPodcastAsync(b.Str("url")); return err != null ? Ext.Bad(err) : Results.Json(new { id }); }).Req(Role.Control);
        g.MapDelete("/podcasts/{id:long}", (long id) => { s.RadioFinder.RemovePodcast(id); return Results.Json(new { ok = true }); }).Req(Role.Control);
        g.MapGet("/podcasts/{id:long}/episodes", async (long id, int? limit) =>
        {
            try { var r = await s.RadioFinder.PodcastEpisodesAsync(id, limit ?? 30); return r == null ? Ext.Bad("not found", 404) : Results.Json(r); }
            catch (Exception e) { return Ext.Bad(e.Message, 502); }
        }).Req(Role.View);

        // ---- B7 remote / Tailscale ----
        g.MapGet("/remote", () => Results.Json(RemoteAccess.Status(s.Cfg, s.Db))).Req(Role.View);
        g.MapPut("/remote", async (HttpContext c) =>
        {
            var b = await c.Request.Body();
            if (b.Bool("preferTailscale") is bool p) s.Db.SetSetting("remote.preferTailscale", JsonSerializer.Serialize(p));
            return Results.Json(RemoteAccess.Status(s.Cfg, s.Db));
        }).Req(Role.Admin);

        // ---- B8 CD ripper ----
        g.MapGet("/rip/drives", () => Results.Json(s.CdRip.Drives())).Req(Role.View);
        g.MapGet("/rip/formats", () => Results.Json(s.CdRip.Formats())).Req(Role.View);
        g.MapGet("/rip/jobs", () => Results.Json(s.CdRip.Jobs())).Req(Role.View);
        g.MapPost("/rip/start", async (HttpContext c) => { if (s.Cfg.TestTreatAllClientsAsRemote || !AuthService.IsThisMachine(c.Connection.RemoteIpAddress)) return Ext.Bad("CD ripping is only available in the WavWiz app on the PC.", 403); /* 0.4.8 F57 */ var b = await c.Request.Body(); var (id, err) = s.CdRip.Start(b); return err != null ? Ext.Bad(err) : Results.Json(new { id }); }).Req(Role.Admin);
        g.MapGet("/rip/disc", async (HttpContext c, string? drive, CancellationToken ct) => Results.Json(await s.CdRip.DiscAsync(drive, CdRipService.ParseQueryFlag(c.Request.Query["refresh"]), ct))).Req(Role.View);
        g.MapPost("/rip/jobs/{id:long}/cancel", (long id) => { var (ok, err) = s.CdRip.Cancel(id); return err != null ? Ext.Bad(err) : Results.Json(new { ok }); }).Req(Role.Admin);
        g.MapGet("/rip/cover/{mbid}", async (string mbid, CancellationToken ct) => { var (bytes, typ, err) = await s.CdRip.CoverAsync(mbid, ct); return bytes == null ? Ext.Bad(err ?? "no cover", 404) : Results.File(bytes, typ ?? "image/jpeg"); }).Req(Role.View);

        // ---- B9 tag / cover auto-fill ----
        g.MapGet("/tags/status", () => Results.Json(s.TagFix.Status())).Req(Role.View);
        g.MapGet("/tags/jobs", () => Results.Json(s.TagFix.Jobs())).Req(Role.Control);
        g.MapGet("/tags/jobs/{id:long}", (long id) => { var j = s.TagFix.Job(id); return j == null ? Ext.Bad("not found", 404) : Results.Json(j); }).Req(Role.Control);
        g.MapPost("/tags/scan", async (HttpContext c) =>
        {
            var b = await c.Request.Body();
            try { return Results.Json(await s.TagFix.ScanAsync((int)(b.Long("limit") ?? 40), b.Bool("writeFiles") == true)); }
            catch (Exception e) { return Ext.Bad(e.Message, 502); }
        }).Req(Role.Admin);      // 0.2.0 item 28: tag lookups/approval, scenes and schedules editing are admin-only (running a scene stays Control)
        g.MapPost("/tags/jobs/{id:long}/approvals", async (long id, HttpContext c) => { var b = await c.Request.Body(); var err = s.TagFix.SetApprovals(id, b); return err != null ? Ext.Bad(err) : Results.Json(new { ok = true }); }).Req(Role.Admin);
        g.MapPost("/tags/jobs/{id:long}/apply", async (long id) => { var err = await s.TagFix.ApplyAsync(id); return err != null ? Ext.Bad(err) : Results.Json(new { ok = true }); }).Req(Role.Admin);
        g.MapPost("/tags/jobs/{id:long}/undo", (long id) => { var err = s.TagFix.Undo(id); return err != null ? Ext.Bad(err) : Results.Json(new { ok = true }); }).Req(Role.Admin);
        // ---- 0.8.2 tag & art editor (extends Tag & cover fix: same jobs, same Undo) ----
        static List<long> Ids(string? csv) => (csv ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries).Select(x => long.TryParse(x, out var v) ? v : -1).Where(v => v > 0).Take(2000).ToList();
        g.MapGet("/tags/edit", (string? ids) => { var l = Ids(ids); return l.Count == 0 ? Ext.Bad("Pick at least one song.") : Results.Json(s.TagFix.EditInfo(l)); }).Req(Role.Control);
        g.MapPost("/tags/edit", async (HttpContext c) =>
        {
            var b = await c.Request.Body();
            var changes = new Dictionary<long, Dictionary<string, string?>>();
            var ids = b.Prop("ids") is JsonElement ia && ia.ValueKind == JsonValueKind.Array ? ia.EnumerateArray().Where(x => x.ValueKind == JsonValueKind.Number).Select(x => x.GetInt64()).Take(2000).ToList() : new();
            var common = new Dictionary<string, string?>();
            if (b.Prop("fields") is JsonElement fe && fe.ValueKind == JsonValueKind.Object) foreach (var p in fe.EnumerateObject()) common[p.Name] = p.Value.ValueKind == JsonValueKind.Null ? "" : p.Value.ToString();
            foreach (var id in ids) changes[id] = new Dictionary<string, string?>(common);
            // per-song values (Look it up proposals: each song its own title / track number)
            if (b.Prop("tracks") is JsonElement ta && ta.ValueKind == JsonValueKind.Array)
                foreach (var t in ta.EnumerateArray())
                {
                    if (t.Long("id") is not long tid) continue;
                    if (!changes.TryGetValue(tid, out var d)) changes[tid] = d = new Dictionary<string, string?>(common);
                    if (t.Prop("fields") is JsonElement tf && tf.ValueKind == JsonValueKind.Object) foreach (var p in tf.EnumerateObject()) d[p.Name] = p.Value.ValueKind == JsonValueKind.Null ? "" : p.Value.ToString();
                }
            if (changes.Count == 0) return Ext.Bad("Pick at least one song.");
            Features.TagFixService.CoverChange? cover = null;
            if (b.Str("coverData") is { Length: > 0 } cdat)
            {
                byte[] bytes; try { bytes = Convert.FromBase64String(cdat.Contains(',') ? cdat[(cdat.IndexOf(',') + 1)..] : cdat); } catch { return Ext.Bad("That picture could not be read."); }
                if (bytes.Length > 12_000_000) return Ext.Bad("That picture is too big (12 MB at most).");
                cover = new(bytes, null);
            }
            else if (b.Str("coverUrl") is { Length: > 0 } cu)
            {
                if (!cu.StartsWith("https://coverartarchive.org/", StringComparison.Ordinal)) return Ext.Bad("Covers come from the Cover Art Archive or a file.");
                cover = new(null, cu);
            }
            string? err = null;
            var r = await s.TagFix.EditAsync(changes, cover, b.Bool("writeFiles") != false, e => err = e);
            return r == null ? Ext.Bad(err ?? "Nothing was saved.") : Results.Json(new { ok = true, jobId = r.Value.JobId, summary = r.Value.Summary, files = r.Value.Files, db = r.Value.Db, failed = r.Value.Failed });
        }).Req(Role.Admin);
        g.MapPost("/tags/lookup", async (HttpContext c) =>
        {
            var b = await c.Request.Body();
            var ids = b.Prop("ids") is JsonElement ia && ia.ValueKind == JsonValueKind.Array ? ia.EnumerateArray().Where(x => x.ValueKind == JsonValueKind.Number).Select(x => x.GetInt64()).Take(200).ToList() : new();
            if (ids.Count == 0) return Ext.Bad("Pick at least one song.");
            return Results.Json(await s.TagFix.LookupAsync(ids, c.RequestAborted));
        }).Req(Role.Admin);
        g.MapGet("/tags/edit/last", () => Results.Json(new { jobId = s.TagFix.LastEditJob() })).Req(Role.Control);
    }

    private static SceneService.SceneRecipe? ParseRecipe(JsonElement b)
    {
        if (b.Prop("recipe") is not JsonElement r || r.ValueKind != JsonValueKind.Object) return null;
        try { return JsonSerializer.Deserialize<SceneService.SceneRecipe>(r.GetRawText(), new JsonSerializerOptions { PropertyNameCaseInsensitive = true }); }
        catch { return null; }
    }

    private static List<(long, double, bool, long?)>? ParseMembers(JsonElement b)
    {
        if (b.Prop("members") is not JsonElement arr || arr.ValueKind != JsonValueKind.Array) return null;
        var list = new List<(long, double, bool, long?)>();
        foreach (var e in arr.EnumerateArray())
        {
            var id = e.Long("deviceId") ?? e.Long("id"); if (id == null) continue;
            list.Add((id.Value, e.Num("volume") ?? 60, e.Bool("enabled") != false, e.Long("profileId")));
        }
        return list;
    }
    /// <summary>HWMP-130: "zoneKeys" (array of zone keys) on POST /sleep; null when absent so single-zone / everywhere requests behave as before.</summary>
    private static List<string>? SleepKeys(JsonElement b) => b.ValueKind == JsonValueKind.Object && b.TryGetProperty("zoneKeys", out var v) && v.ValueKind == JsonValueKind.Array
        ? v.EnumerateArray().Where(x => x.ValueKind == JsonValueKind.String).Select(x => x.GetString()!).ToList() : null;
    private static async Task<byte[]> ReadAll(HttpContext c) { using var ms = new MemoryStream(); await c.Request.Body.CopyToAsync(ms); if (ms.Length > 50_000_000) throw new BadHttpRequestException("too big"); return ms.ToArray(); }
}
