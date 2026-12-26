using System.Text.Json;
using WavWiz.Measure;
using WavWiz.Server.Dlna;
namespace WavWiz.Server.Api;

public static class ZoneApi
{
    public static void Map(RouteGroupBuilder g, Services s)
    {
        // 0.2.0: each device says whether it is the caller's own ("mine": this browser's speaker, or the Player on the same PC) and which is the house reference
        g.MapGet("/zones", (HttpContext c, int? all) => { var rm = JukeboxApi.RemoteZones(s); var zs = s.Zones.Speakers(c.Who(), c.Connection.RemoteIpAddress);   return Results.Json(all == 1 || rm.Count == 0 ? zs : zs.Where(z => !rm.Contains(z.Id)).ToList()); }).Req(Role.View);   // 0.3.0 §2: a remote-only device is no speaker card

        g.MapPatch("/zones/{id:long}", async (long id, HttpContext c) =>
        {
            var b = await c.Request.Body();
            if (b.Str("name") != null && !IsAdmin(c)) return Ext.Bad(AdminOnly("rename a device"), 403);      // item 28: rename = admin; volume/mute/on-off = everyone with Control
            var reqVol = b.Num("volume");
            if (reqVol is double rv && s.Queues.VolumeCeilingOf(id) is double ceil && rv > ceil) reqVol = ceil;
            var err = s.Zones.Patch(id, b.Str("name"), reqVol, b.Bool("muted"), b.Bool("enabled"));
            if (err == null && b.Bool("eiscpWake") is bool wake)
            {
                var z0 = s.Zones.Zone(id);
                if (z0 != null && DlnaSpeakers.KeyOf(z0.PlayerId) is string k) DlnaSpeakers.SetWake(s, k, wake);
            }
            return err != null ? Ext.Bad(err, err.Contains("not found") ? 404 : 400) : Results.Json(s.Zones.Zones(c.Who(), c.Connection.RemoteIpAddress).FirstOrDefault(z => z.Id == id));
        }).Req(Role.Control);

        // 0.8.1 item 12 Stereo pair: Both / Left / Right for one speaker (the same people who may change its sound: its own owner or an admin)
        g.MapPut("/zones/{id:long}/channel", async (long id, HttpContext c) =>
        {
            var b = await c.Request.Body(); var z = s.Zones.Zone(id); if (z == null) return Ext.Bad("speaker not found", 404);
            if (!IsAdmin(c) && !MineByPlayer(s, c, z.PlayerId)) return Ext.Bad(AdminOnly("change the channel of another device"), 403);
            var err = s.Zones.SetChannel(id, b.Str("channel"));
            return err != null ? Ext.Bad(err, err.Contains("not found") ? 404 : 400) : Results.Json(new { ok = true, channel = s.Zones.ChannelOf(id) });
        }).Req(Role.Control);

        g.MapGet("/zones/{id:long}/health", (long id) =>
        {
            var z = s.Zones.Zone(id); if (z == null) return Ext.Bad("zone not found", 404);
            return Results.Json(new { room = z.Room, link = z.Link, remoteIp = z.RemoteIp, isWeb = z.IsWeb, events = s.Zones.Rooms.Events(z.PlayerId).Take(40).Select(e => new { at = e.At.ToLocalTime().ToString("yyyy-MM-dd HH:mm:ss"), kind = e.Kind, text = e.Text }) });
        }).Req(Role.View);

        g.MapPost("/zones/{id:long}/test-sound", (long id) => { var err = s.Zones.TestSound(id); if (err == null) PlaybackApi.MarkFirstSound(s); return err != null ? Ext.Bad(err, err.Contains("not found") ? 404 : 409) : Results.Json(new { ok = true }); }).Req(Role.Control);

        // 0.2.0 item 10: skips speakers that are off, never changes mute, keeps the balance (see ZoneManager.Master). Body: {delta} | {scale} | {set}.
        g.MapPut("/zones/{id:long}/volcap", async (long id, HttpContext c) => { var b = await c.Request.Body(); var err = s.Zones.SetVolCap(id, b.Num("cap"), b.Bool("locked")); return err != null ? Ext.Bad(err, err.Contains("not found") ? 404 : 400) : Results.Json(new { ok = true, cap = s.Zones.VolCapOf(id) }); }).Req(Role.Admin);   // 0.3.2 F18: admin-only
        g.MapPut("/groups/{id:long}/volcap", async (long id, HttpContext c) => { var b = await c.Request.Body(); var err = s.Zones.SetGroupCap(id, b.Num("cap"), b.Bool("locked")); return err != null ? Ext.Bad(err, err.Contains("not found") ? 404 : 400) : Results.Json(new { ok = true, cap = s.Zones.GroupCapOf(id) }); }).Req(Role.Admin);   // Premium 0.1.4: the zone's own max volume (the lower of zone and speaker cap wins, server-side)
        g.MapPost("/zones/master", async (HttpContext c) => { var b = await c.Request.Body(); s.Zones.Master(b.Num("delta"), b.Num("scale"), b.Num("set")); return Results.Json(s.Zones.Zones(c.Who(), c.Connection.RemoteIpAddress)); }).Req(Role.Control);
        // 0.2.1 F17: Mute all / Unmute all from the master strip. Body: {muted: true|false}. Unmute all restores only what Mute all muted.
        g.MapPost("/zones/mute-all", async (HttpContext c) => { var b = await c.Request.Body(); var on = b.Bool("muted") ?? true; var n = s.Zones.MuteAll(on); return Results.Json(new { ok = true, changed = n, zones = s.Zones.Zones(c.Who(), c.Connection.RemoteIpAddress) }); }).Req(Role.Control);
        g.MapGet("/zones/master", () => Results.Json(new { level = s.Zones.MasterLevel() })).Req(Role.View);

        g.MapPost("/zones/{id:long}/output", async (long id, HttpContext c) =>
        {
            if (!IsAdmin(c) && !s.Zones.IsMine(id, c.Who(), c.Connection.RemoteIpAddress)) return Ext.Bad(AdminOnly("switch the output of another device"), 403);
            var b = await c.Request.Body(); var ep = b.Long("endpointId"); if (ep == null) return Ext.Bad("endpointId is required");
            var err = s.Zones.SetActiveOutput(id, ep.Value); return err != null ? Ext.Bad(err) : Results.Json(new { ok = true });
        }).Req(Role.Control);

        g.MapPost("/outputs/{endpointId:long}/link", async (long endpointId, HttpContext c) =>
        {
            var b = await c.Request.Body(); var err = s.Zones.LinkEndpoint(endpointId, b.Str("btAddress") ?? ""); return err != null ? Ext.Bad(err) : Results.Json(new { ok = true });
        }).Req(Role.Admin);

        g.MapGet("/players", () => Results.Json(s.Db.Query("SELECT id,name,machine_name,app_version,last_seen_at,link_type FROM player ORDER BY name COLLATE NOCASE",
            r => new { id = r.GetString(0), name = r.GetString(1), machine = r.IsDBNull(2) ? null : r.GetString(2), appVersion = r.IsDBNull(3) ? null : r.GetString(3), lastSeenAt = r.IsDBNull(4) ? null : r.GetString(4), link = r.IsDBNull(5) ? null : r.GetString(5), connected = s.Audio.Get(r.GetString(0)) != null }))).Req(Role.View);
        g.MapDelete("/players/{id}", (string id) => { s.Zones.RemovePlayer(id); return Results.Json(new { ok = true }); }).Req(Role.Admin);
        g.MapPost("/players/{id}/forget", (string id) => { s.Zones.RemovePlayer(id); return Results.Json(new { ok = true }); }).Req(Role.Admin);

        // ---- zones = optional groups of devices (0.0.3) ----
        g.MapGet("/groups", () => Results.Json(s.Links.Decorate(s.Zones.Groups()))).Req(Role.View);
        // 0.6.9 #12: the Devices card order (zones, Jukebox, Unassigned, AirPlay) lives on the server: same for every client, survives a restart.
        // Reading it is View; changing it is Admin (like renaming or creating zones). "zones" is published so every open Devices list follows.
        g.MapGet("/zones/order", () => Results.Json(new { order = WavWiz.Server.Zones.ZoneOrder.Load(s.Db) })).Req(Role.View);
        g.MapPut("/zones/order", async (HttpContext c) =>
        {
            var b = await c.Request.Body();
            if (b.ValueKind != JsonValueKind.Object || !b.TryGetProperty("order", out var o)) return Ext.Bad("expected { order: [card keys] }");
            var list = WavWiz.Server.Zones.ZoneOrder.Normalize(o);
            if (list == null) return Ext.Bad($"order must be a list of up to {WavWiz.Server.Zones.ZoneOrder.MaxEntries} card keys (g:<zone id>, jukebox, unassigned, airplay, cast)");
            WavWiz.Server.Zones.ZoneOrder.Save(s.Db, list); s.Events.Publish("zones");
            return Results.Json(new { ok = true, order = list });
        }).Req(Role.Admin);
        // Dec 14 2026 (Trevor): zone order can be changed (Home pencil edit mode, Move up / Move down). The order is zone_group.sort,
        // which every list of zones already sorts by (ORDER BY sort,id), so Home, Settings > Zones, the queue zone picker and classic all match.
        // Body { ids: [zone ids in the new order] }. Zones left out keep their relative order after the listed ones. Admin, like creating zones.
        g.MapPost("/groups/order", async (HttpContext c) =>
        {
            var b = await c.Request.Body(); var ids = b.LongList("ids");
            if (ids == null) return Ext.Bad("expected { ids: [zone ids] }");
            var all = new List<long>();
            using (var cn = s.Db.Open())
            {
                using (var cmd = cn.CreateCommand()) { cmd.CommandText = "SELECT id FROM zone_group ORDER BY sort,id"; using var rd = cmd.ExecuteReader(); while (rd.Read()) all.Add(rd.GetInt64(0)); }
                var order = ids.Where(all.Contains).Distinct().ToList();
                order.AddRange(all.Where(x => !order.Contains(x)));
                using var tx = cn.BeginTransaction();
                for (int i = 0; i < order.Count; i++) Db.Exec(cn, "UPDATE zone_group SET sort=$s WHERE id=$i", tx, ("$s", i + 1), ("$i", order[i]));
                tx.Commit();
            }
            s.Events.Publish("zones");
            return Results.Json(s.Links.Decorate(s.Zones.Groups()));
        }).Req(Role.Admin);
        // 0.4.0 Stage 2: link zones (they play the same music) / split a zone off (its own music) / link all. Control, like switching zones; the jukebox picker is admin-only.
        g.MapPost("/groups/{id:long}/link", async (long id, HttpContext c) => { var b = await c.Request.Body(); var w = b.Long("with"); if (w == null) return Ext.Bad("with (the zone to link with) is required"); var err = s.Links.Link(id, w.Value); return err != null ? Ext.Bad(err, err.Contains("not found") ? 404 : 400) : Results.Json(s.Links.Decorate(s.Zones.Groups())); }).Req(Role.Control);
        g.MapPost("/groups/{id:long}/split", (long id) => { var note = s.Links.SplitNote(id); if (note != null) return Ext.Bad(note, 409); var err = s.Links.SplitOff(id); return err != null ? Ext.Bad(err, 404) : Results.Json(s.Links.Decorate(s.Zones.Groups())); }).Req(Role.Control);
        g.MapPost("/groups/link-all", async (HttpContext c) => { var b = await c.Request.Body(); s.Links.LinkAll(b.Long("into")); return Results.Json(s.Links.Decorate(s.Zones.Groups())); }).Req(Role.Control);
        g.MapGet("/jukebox/zone", () => Results.Json(JbView(s))).Req(Role.View);
        g.MapPost("/jukebox/zone/volume", async (HttpContext c) => { var b = await c.Request.Body(); var (lvl, err) = s.Zones.DevicesVolume(-1, s.Links.JukeboxDeviceIds(), b.Num("set") ?? double.NaN); return err != null ? Ext.Bad(err) : Results.Json(new { ok = true, level = lvl }); }).Req(Role.Control);
        g.MapPost("/jukebox/zone/mute", async (HttpContext c) => { var b = await c.Request.Body(); s.Zones.DevicesMute(s.Links.JukeboxDeviceIds(), b.Bool("muted") ?? true); return Results.Json(new { ok = true }); }).Req(Role.Control);
        g.MapPut("/jukebox/zone", async (HttpContext c) => { var b = await c.Request.Body(); var err = PutJukeboxSpeakers(s, b.LongList("deviceIds") ?? new()); return err != null ? Ext.Bad(err) : Results.Json(JbView(s)); }).Req(Role.Admin);
        g.MapPost("/groups", async (HttpContext c) =>
        {
            var b = await c.Request.Body(); var (id, err) = s.Zones.CreateGroup(b.Str("name"), b.LongList("deviceIds"));
            // Dec 13 2026 (Trevor): a zone made in Premium starts on its own, never following another zone (classic createZone splits right after);
            // opt-in with "own": true so the API's existing behaviour (new zones start linked) stays the same for classic and older clients.
            if (err == null && b.Bool("own") == true) s.Links.SplitOff(id);
            return err != null ? Ext.Bad(err) : Results.Json(s.Zones.Groups().First(x => x.Id == id));
        }).Req(Role.Admin);      // 0.2.0 item 28: creating/editing zones is admin-only (switching zones stays Control)
        g.MapPatch("/groups/{id:long}", async (long id, HttpContext c) =>
        {
            var b = await c.Request.Body(); var err = s.Zones.UpdateGroup(id, b.Str("name"), b.LongList("deviceIds"));
            return err != null ? Ext.Bad(err, err.Contains("not found") ? 404 : 400) : Results.Json(s.Zones.Groups().First(x => x.Id == id));
        }).Req(Role.Admin);
        g.MapDelete("/groups/{id:long}", (long id) => { var err = s.Zones.DeleteGroup(id); return err != null ? Ext.Bad(err, 404) : Results.Json(new { ok = true }); }).Req(Role.Admin);
        // 0.3.2 F4: zone volume (keeps the members' offsets) and zone mute. Control, like device volume / mute.
        g.MapPost("/groups/{id:long}/volume", async (long id, HttpContext c) => { var b = await c.Request.Body(); var (lvl, err) = s.Zones.GroupVolume(id, b.Num("set") ?? double.NaN); return err != null ? Ext.Bad(err, err.Contains("not found") ? 404 : 400) : Results.Json(new { ok = true, level = lvl, groups = s.Zones.Groups() }); }).Req(Role.Control);
        g.MapPost("/groups/{id:long}/mute", async (long id, HttpContext c) => { var b = await c.Request.Body(); var err = s.Zones.GroupMute(id, b.Bool("muted") ?? true); return err != null ? Ext.Bad(err, 404) : Results.Json(new { ok = true, groups = s.Zones.Groups() }); }).Req(Role.Control);
        // 0.6.9 t1897: a zone's ON / OFF pill switches every speaker in ONE call and ONE "zones" event (the client used to PATCH each speaker, one event each).
        g.MapPost("/groups/{id:long}/enabled", async (long id, HttpContext c) => { var b = await c.Request.Body(); if (b.Bool("enabled") is not bool on) return Ext.Bad("enabled must be true or false"); var err = s.Zones.GroupEnable(id, on); return err != null ? Ext.Bad(err, 404) : Results.Json(new { ok = true, zones = s.Zones.Zones(c.Who(), c.Connection.RemoteIpAddress) }); }).Req(Role.Control);
        g.MapPost("/groups/{id:long}/activate", (long id) => { var err = s.Zones.ActivateGroup(id); return err != null ? Ext.Bad(err, err.Contains("not found") ? 404 : 400) : Results.Json(s.Links.Decorate(s.Zones.Groups())); }).Req(Role.Control);

        // ---- manual / by-ear delay ----
        g.MapPut("/outputs/{deviceId}/latency", async (string deviceId, HttpContext c) =>
        {
            var b = await c.Request.Body(); var ms = b.Num("latencyMs"); var pid = b.Str("playerId");
            if (ms == null || !double.IsFinite(ms.Value) || ms < 0 || ms > 2000) return Ext.Bad("latencyMs must be between 0 and 2000");
            if (pid == null || Convert.ToInt32(s.Db.Scalar("SELECT COUNT(*) FROM output_endpoint WHERE player_id=$p AND output_device_id=$d", ("$p", pid), ("$d", deviceId))) == 0) return Ext.Bad("playerId must be a PC that has this output");
            if (!IsAdmin(c) && !MineByPlayer(s, c, pid)) return Ext.Bad(AdminOnly("change the delay of another device"), 403);      // item 28: own device only
            var method = b.Str("method") == "ear" ? "ear" : "manual";
            // 0.0.8: the delay slider adjusts live; "live" edits fold into the current by-hand entry instead of filling the history
            if (b.Bool("live") == true && s.Cal.UpdateLive(deviceId, pid, ms.Value, method)) { if (pid.StartsWith("airplay:")) await AirPlay.AirPlaySpeakers.Push(s, pid); if (pid.StartsWith("cast:")) await Cast.CastSpeakers.Push(s, pid); if (pid.StartsWith("dlna:")) await Dlna.DlnaSpeakers.Push(s, pid); return Results.Json(new { ok = true, live = true }); }
            s.Cal.Save(deviceId, pid, ms.Value, method, method == "ear" ? 0.5 : 1.0, notes: b.Str("note"));
            if (pid.StartsWith("airplay:")) await AirPlay.AirPlaySpeakers.Push(s, pid);   // F170: card delay -> AirPlay sink
            if (pid.StartsWith("cast:")) await Cast.CastSpeakers.Push(s, pid);   // 0.7.0 F169: card delay -> Cast sink
            if (pid.StartsWith("dlna:")) await Dlna.DlnaSpeakers.Push(s, pid);   // HWMP-138: card delay -> DLNA sink
            return Results.Json(new { ok = true });
        }).Req(Role.Control);

        // ---- 0.8.0 per-output bit-perfect (exclusive / hw at the music's own rate) ----
        g.MapPut("/outputs/{deviceId}/bitperfect", async (string deviceId, HttpContext c) =>
        {
            var b = await c.Request.Body(); var on = b.Bool("on"); var vol = b.Str("volume");
            if (on == null) return Ext.Bad("on must be true or false");
            var pid = s.Db.Query("SELECT player_id FROM output_endpoint WHERE output_device_id=$d", r => r.GetString(0), ("$d", deviceId)).FirstOrDefault();
            if (pid == null) return Ext.Bad("output not found", 404);
            if (!IsAdmin(c) && !MineByPlayer(s, c, pid)) return Ext.Bad(AdminOnly("change bit-perfect on another device"), 403);
            var err = s.Zones.SetBitPerfect(deviceId, on.Value, vol);
            return err != null ? Ext.Bad(err, err == "output not found" ? 404 : 400) : Results.Json(new { ok = true, on, volume = vol });
        }).Req(Role.Control);
        g.MapGet("/outputs/{deviceId}/calibrations", (string deviceId) => Results.Json(s.Cal.History(deviceId))).Req(Role.View);
        g.MapPost("/calibrations/{id:long}/restore", (long id, HttpContext c) =>
        {
            var pid = s.Db.Scalar("SELECT player_id FROM calibration WHERE id=$i", ("$i", id)) as string;
            if (!IsAdmin(c) && (pid == null || !MineByPlayer(s, c, pid))) return Ext.Bad(AdminOnly("restore the delay of another device"), 403);
            var e = s.Cal.Restore(id); return e != null ? Ext.Bad(e, 404) : Results.Json(new { ok = true });
        }).Req(Role.Control);

        // ---- DSP ----
        g.MapGet("/dsp/presets", () => Results.Json(s.Dsp.Presets())).Req(Role.View);
        g.MapPost("/dsp/presets", async (HttpContext c) =>
        {
            var b = await c.Request.Body(); var (id, err) = s.Dsp.Create(b.Str("name") ?? "", b.Prop("preset") ?? default);
            return err != null ? Ext.Bad(err) : Results.Json(new { id });
        }).Req(Role.Control);
        g.MapPut("/dsp/presets/{id:long}", async (long id, HttpContext c) =>
        {
            var b = await c.Request.Body(); var err = s.Dsp.Update(id, b.Str("name"), b.Prop("preset")); return err != null ? Ext.Bad(err, err == "not found" ? 404 : 400) : Results.Json(new { ok = true });
        }).Req(Role.Control);
        g.MapDelete("/dsp/presets/{id:long}", (long id) => { var err = s.Dsp.Delete(id); return err != null ? Ext.Bad(err, err == "not found" ? 404 : 400) : Results.Json(new { ok = true }); }).Req(Role.Control);

        g.MapPost("/dsp/response", async (HttpContext c) =>
        {
            var b = await c.Request.Body(); var (p, err) = Dsp.DspService.Parse(b.Prop("preset") ?? default); return p == null ? Ext.Bad(err ?? "bad preset") : Results.Json(s.Dsp.ResponseFor(p));   // 0.8.0: + fir info
        }).Req(Role.View);
        // 0.8.0 batch 6: imports. REW / Equalizer APO filter text -> room correction bands; an FIR file (WAV / text, raw body) -> the FIR store
        g.MapPost("/dsp/import/rew", async (HttpContext c) =>
        {
            var b = await c.Request.Body(); var text = b.Str("text") ?? ""; if (text.Length > 200_000) return Ext.Bad("file is too large");
            return Results.Json(Dsp.DspService.ImportRew(text, b.Str("name")));
        }).Req(Role.Control);
        g.MapPost("/dsp/import/fir", async (HttpContext c) =>
        {
            if (c.Request.ContentLength is > 8_000_000) return Ext.Bad("file is too large (8 MB at most)");
            using var ms = new MemoryStream(); await c.Request.Body.CopyToAsync(ms); if (ms.Length > 8_000_000) return Ext.Bad("file is too large (8 MB at most)");
            var (fir, err, trimmed) = s.Dsp.ImportFir(ms.ToArray(), c.Request.Query["name"]);
            return fir == null ? Ext.Bad(err ?? "not an FIR file") : Results.Json(new { ok = true, fir, trimmedFrom = trimmed });
        }).Req(Role.Control);

        g.MapGet("/dsp/assignments/{deviceId}", (string deviceId) => Results.Json(s.Dsp.AssignmentFor(deviceId))).Req(Role.View);
        g.MapPut("/dsp/assignments/{deviceId}", async (string deviceId, HttpContext c) =>
        {
            var b = await c.Request.Body(); var err = s.Dsp.Assign(deviceId, b.Long("presetId"), b.Bool("enabled") ?? true, b.Bool("bypass") ?? false);
            return err != null ? Ext.Bad(err) : Results.Json(new { ok = true });
        }).Req(Role.Control);
        g.MapPost("/dsp/preview", async (HttpContext c) =>
        {
            var b = await c.Request.Body(); var dev = b.Str("deviceId") ?? ""; var (p, err) = Dsp.DspService.Parse(b.Prop("preset") ?? default); if (p == null) return Ext.Bad(err ?? "bad preset");
            s.Zones.PushPreview(dev, JsonSerializer.SerializeToElement(p, Dsp.DspService.J), b.Bool("bypass") ?? false); return Results.Json(new { ok = true });
        }).Req(Role.Control);
        g.MapPost("/dsp/revert", async (HttpContext c) => { var b = await c.Request.Body(); s.Zones.Revert(b.Str("deviceId") ?? ""); return Results.Json(new { ok = true }); }).Req(Role.Control);

        // ---- calibration (phone mic) ----
        g.MapGet("/calibration/pattern", () => Results.Json(new { patternMs = new ChirpPattern().LengthMs, chirps = ChirpPattern.OffsetsMs.Length, lowHz = ChirpPattern.F0, highHz = ChirpPattern.F1, pairGapSec = Calibration.CalibrationService.PairGapSec, runsPerSpeaker = 3 })).Req(Role.View);

        g.MapPost("/calibration/sessions", async (HttpContext c) =>
        {
            var b = await c.Request.Body(); long refId = b.Long("referenceZoneId") ?? 0; long? only = null;
            var mode = b.Str("mode") ?? "phone";
            // 0.2.5: the phone's mic-only page comes with the QR code's one-time link code (no sign-in): an admin's link calibrates like the admin,
            // a regular user's link only that user's own speaker. 0.2.2 T9: a signed-in phone may still name the link in the body.
            var link = CalPhoneApi.LinkOf(c) ?? CalPhoneApi.Valid(b.Str("linkToken"), DateTimeOffset.UtcNow);
            if (CalPhoneApi.LinkOf(c) is { } ml && mode is not ("phone" or "same-recording")) return Ext.Bad("a phone calibration link can only be used for a phone measurement", 403);
            bool viaAdminLink = link is { ByAdmin: true };
            if (CalPhoneApi.LinkOf(c) is { ByAdmin: false } own)
            {
                if (own.OwnerZoneId == null) return Ext.Bad("This QR code was made by someone without a speaker of their own, so there is nothing it may calibrate. Ask an administrator to make the QR code.", 409);
                long house = s.Zones.ReferenceFor(own.OwnerZoneId.Value); if (house != 0) refId = house; only = own.OwnerZoneId;   // 0.6.8-#15: its zone's reference
            }
            else if (!IsAdmin(c) && !viaAdminLink)
            {
                // item 28/30 (Wiz B): a regular user calibrates ONLY their own device, against the house reference; the result saves only to their device
                var mine = s.Zones.Zones(c.Who(), c.Connection.RemoteIpAddress).FirstOrDefault(z => z.Mine);
                if (mine == null) return Ext.Bad("This browser is not playing as a speaker yet, so there is no device of yours to calibrate. Only an administrator can calibrate other devices (File > Sign in as admin).", 409);
                long house = s.Zones.ReferenceFor(mine.Id);   // 0.6.8-#15: a speaker is measured against its own zone's reference
                if (house != 0 && refId != 0 && refId != house) return Ext.Bad(AdminOnly("change the reference"), 403);
                if (house != 0) refId = house;
                only = mine.Id;
            }
            // 0.2.5 PC-mic: which Player PC listens, with which mic; a regular user may only use the mic of the PC they are on
            Net.PlayerSession? micPc = null; WavWiz.Core.Protocol.MicInfo? mic = null;
            if (mode == "pc-mic")
            {
                var pid = b.Str("micPlayerId") ?? ""; micPc = s.Audio.Get(pid);
                if (micPc == null || micPc.IsWeb) return Ext.Bad("That PC is not connected. Start WavWiz Player on the PC with the microphone.", 409);
                if (!IsAdmin(c) && !Zones.ZoneManager.IsMine(micPc.Id, null, micPc, c.Who(), c.Connection.RemoteIpAddress)) return Ext.Bad(AdminOnly("use the microphone of another PC"), 403);
                mic = micPc.Mics.FirstOrDefault(m => m.Id == b.Str("micId")) ?? (micPc.Mics.Length == 0 ? null : WavWiz.Core.Calibration.MicKinds.Choose(micPc.Mics, b.Str("micId")));
                if (mic == null) return Ext.Bad("No microphone found on this PC. Plug in a USB or headset mic (or use your phone instead).", 409);
            }
            var requestedTargets = b.LongList("zoneIds");
            var (sess, err) = s.Cal.Start(mode, refId, mode == "pc-mic" ? "pc" : b.Str("micSource"), mode == "pc-mic" ? "raw" : b.Str("micProcessing"), only, requestedTargets);
            if (sess == null) return Ext.Bad(err!, err!.Contains("offline") ? 409 : 400);
            if (b.Num("testVolume") is double initTv) sess.TestVolume = Math.Clamp(initTv, 0, 100);
            if (link != null && CalPhoneApi.LinkOf(c) != null) { sess.LinkToken = link.Token; sess.MicDevice = link.Device; link.SessionId = sess.Id; s.Events.Publish("calmics"); if (link.State == "left") { s.Cal.End(sess, "left"); return Ext.Bad("The calibration page was closed.", 409); } }   // F260-A: a create that lands after the page left is ended at once
            if (micPc != null && mic != null)
            {
                sess.MicPlayerId = micPc.Id; sess.MicId = mic.Id; sess.MicName = mic.Name; sess.MicBluetooth = mic.Bluetooth; sess.MicSource = "pc:" + mic.Kind;
                s.Db.SetSetting("calibration.pcMic." + micPc.Id, System.Text.Json.JsonSerializer.Serialize(mic.Id));       // remembered for next time
                var all = s.Zones.Zones(c.Who(), c.Connection.RemoteIpAddress).Where(z => z.Connected && z.Outputs.Any(o => o.Active)).ToList();
                var want = b.LongList("zoneIds");
                var picked = all.Where(z => z.Id != sess.ReferenceZoneId && (only == null ? (want == null || want.Contains(z.Id)) : z.Id == only)).Select(z => (z.Id, z.Name)).ToList();
                if (picked.Count == 0) { s.Cal.End(sess, "nothing to measure"); return Ext.Bad("Choose at least one speaker to calibrate (the reference is the one the others are measured against).", 400); }
                var refName = s.Zones.Zone(sess.ReferenceZoneId)?.Name ?? "Reference";
                var qual = b.Str("quality"); bool quick = qual == "quick" || (qual == null && b.Long("runs") == null); sess.Quick = quick;       // 0.4.1: Quick = one test per speaker (default); Thorough = 3 tests per speaker + drift check
                var plan = Calibration.CalPlan.Build(sess.ReferenceZoneId, refName, picked, quick ? 1 : (int)Math.Clamp(b.Long("runs") ?? 3, 1, 3), driftCheck: !quick);
                s.Events.Publish("calmics");
                if (b.Num("testVolume") is double tv) sess.TestVolume = Math.Clamp(tv, 0, 100);
                _ = Task.Run(() => s.Cal.RunPcMic(sess, plan, Math.Clamp(b.Num("levelDb") ?? Calibration.CalibrationService.DefaultLevelDb, -40, -6)));
            }
            return Results.Json(new { id = sess.Id, mode = sess.Mode, secure = c.Request.IsHttps, referenceZoneId = sess.ReferenceZoneId, onlyZoneId = sess.OnlyZoneId, micName = sess.MicName, micBluetooth = sess.MicBluetooth, bluetoothWarning = sess.MicBluetooth ? WavWiz.Core.Calibration.MicKinds.BluetoothWarning : null });
        }).Req(Role.Control);

        // 0.2.5: live progress of a measurement (the PC-mic run, or a phone reporting its own steps) and, when done, the results
        g.MapGet("/calibration/sessions/{id}", (string id) => { var sess = s.Cal.Get(id); return sess == null ? Ext.Bad("session expired - start again", 404) : Results.Json(s.Cal.Progress(sess)); }).Req(Role.View);
        g.MapPost("/calibration/sessions/{id}/progress", async (string id, HttpContext c) =>
        {
            var sess = s.Cal.Get(id); if (sess == null) return Ext.Bad("session expired - start again", 404);
            var b = await c.Request.Body(); var lg = b.Str("log"); if (lg is { Length: > 200 }) lg = lg[..200];
            var ph = b.Str("phase"); if (ph is not (null or "running" or "failed")) ph = null;
            s.Cal.Report(sess, phase: ph, step: (int?)b.Long("step"), steps: (int?)b.Long("steps"), label: b.Str("label") is { } l ? (l.Length > 80 ? l[..80] : l) : null, log: lg, error: ph == "failed" ? b.Str("error") : null);
            return Results.Json(new { ok = true });
        }).Req(Role.Control);

        // 0.2.5 PC-mic: the Player PCs with microphones (a regular user sees only the PC they are on), each with the remembered mic and a Bluetooth flag
        g.MapGet("/calibration/pc-mics", (HttpContext c) =>
        {
            bool admin = IsAdmin(c);
            var zs = s.Zones.Zones(c.Who(), c.Connection.RemoteIpAddress);
            var list = s.Audio.Sessions.Where(p => !p.IsWeb && !p.Dead).Select(p => new { p, z = zs.FirstOrDefault(z => z.PlayerId == p.Id), mine = Zones.ZoneManager.IsMine(p.Id, null, p, c.Who(), c.Connection.RemoteIpAddress) })
                .Where(x => admin || x.mine).Select(x =>
                {
                    var rem = s.Db.Setting("calibration.pcMic." + x.p.Id) is string j ? System.Text.Json.JsonSerializer.Deserialize<string>(j) : null;
                    var pick = WavWiz.Core.Calibration.MicKinds.Choose(x.p.Mics, rem);
                    return new { playerId = x.p.Id, name = x.z?.Name ?? x.p.Hello.Name, zoneId = x.z?.Id, mine = x.mine, supportsMic = Version.TryParse(new string(x.p.Hello.AppVersion.TakeWhile(ch => char.IsDigit(ch) || ch == '.').ToArray()), out var v) && v >= new Version(0, 2, 5),
                        mics = x.p.Mics.Select(m => new { id = m.Id, name = m.Name, kind = m.Kind, bluetooth = m.Bluetooth, isDefault = m.Default, label = WavWiz.Core.Calibration.MicKinds.Describe(m) }), selected = pick?.Id };
                }).OrderByDescending(x => x.mine).ToList();
            return Results.Json(new { pcs = list, bluetoothWarning = WavWiz.Core.Calibration.MicKinds.BluetoothWarning });
        }).Req(Role.View);
        g.MapPost("/calibration/pc-mics/level", async (HttpContext c) =>
        {
            var b = await c.Request.Body(); var p = s.Audio.Get(b.Str("playerId") ?? ""); if (p == null || p.IsWeb) return Ext.Bad("That PC is not connected.", 409);
            if (!IsAdmin(c) && !Zones.ZoneManager.IsMine(p.Id, null, p, c.Who(), c.Connection.RemoteIpAddress)) return Ext.Bad(AdminOnly("use the microphone of another PC"), 403);
            var mic = b.Str("micId"); if (mic == null || !p.Mics.Any(m => m.Id == mic)) return Ext.Bad("That microphone is not connected.", 409);
            s.Cal.Mics!.Level(p, mic, b.Bool("on") ?? true);
            if (b.Bool("remember") == true) s.Db.SetSetting("calibration.pcMic." + p.Id, System.Text.Json.JsonSerializer.Serialize(mic));
            return Results.Json(new { ok = true });
        }).Req(Role.Control);
        g.MapPost("/calibration/pc-mics/refresh", async (HttpContext c) => { var b = await c.Request.Body(); if (s.Audio.Get(b.Str("playerId") ?? "") is { IsWeb: false } p) s.Cal.Mics!.RefreshList(p); return Results.Json(new { ok = true }); }).Req(Role.Control);

        g.MapPost("/calibration/sessions/{id}/play", async (string id, HttpContext c) =>
        {
            var sess = s.Cal.Get(id); if (sess == null) return Ext.Bad("session expired - start again", 404);
            var b = await c.Request.Body(); var kind = b.Str("kind") ?? "dev"; if (kind is not ("ref" or "dev" or "ref-end")) return Ext.Bad("kind must be ref, dev or ref-end");
            long zone = kind is "ref" or "ref-end" ? sess.ReferenceZoneId : b.Long("zoneId") ?? 0;
            if (kind == "dev" && sess.OnlyZoneId != null && zone != sess.OnlyZoneId) return Ext.Bad(AdminOnly("measure another device"), 403);
            var (at, err) = s.Cal.Play(sess, zone, kind, Math.Clamp(b.Num("distanceM") ?? 0, 0, 20), Math.Clamp(b.Num("levelDb") ?? Calibration.CalibrationService.DefaultLevelDb, -40, -6));
            return err != null ? Ext.Bad(err, 409) : Results.Json(new { atUs = at, zoneId = zone, kind, patternMs = new ChirpPattern().LengthMs });
        }).Req(Role.Control);

        g.MapPost("/calibration/sessions/{id}/play-pair", async (string id, HttpContext c) =>
        {
            var sess = s.Cal.Get(id); if (sess == null) return Ext.Bad("session expired - start again", 404);
            var b = await c.Request.Body();
            if (sess.OnlyZoneId != null && (b.Long("zoneId") ?? 0) != sess.OnlyZoneId) return Ext.Bad(AdminOnly("measure another device"), 403);
            var (at, gap, err) = s.Cal.PlayPair(sess, b.Long("zoneId") ?? 0, Math.Clamp(b.Num("levelDb") ?? Calibration.CalibrationService.DefaultLevelDb, -40, -6));
            return err != null ? Ext.Bad(err, 409) : Results.Json(new { atUs = at, gapSec = gap, patternMs = new ChirpPattern().LengthMs });
        }).Req(Role.Control);

        g.MapPost("/calibration/sessions/{id}/capture", async (string id, HttpContext c) =>
        {
            var sess = s.Cal.Get(id); if (sess == null) return Ext.Bad("session expired - start again", 404);
            var q = c.Request.Query; long zone = long.TryParse(q["zoneId"], out var z) ? z : 0; var kind = q["kind"].ToString();
            int rate = int.TryParse(q["rate"], out var r) ? r : 48000; double start = double.TryParse(q["startServerUs"], System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out var st) ? st : 0;
            if (rate is < 8000 or > 192000) return Ext.Bad("bad sample rate");
            c.Features.Get<Microsoft.AspNetCore.Http.Features.IHttpMaxRequestBodySizeFeature>()!.MaxRequestBodySize = 32 * 1024 * 1024;
            using var ms = new MemoryStream(); await c.Request.Body.CopyToAsync(ms); var bytes = ms.ToArray();
            if (bytes.Length < 4 || bytes.Length % 4 != 0) return Ext.Bad("the recording must be 32-bit float samples");
            var samples = new float[bytes.Length / 4]; Buffer.BlockCopy(bytes, 0, samples, 0, bytes.Length);
            if (samples.Any(x => !float.IsFinite(x))) return Ext.Bad("the recording contains invalid samples");
            var res = s.Cal.Capture(sess, zone, kind, Calibration.CalibrationService.ToMono48k(samples, rate), start);
            return Results.Json(res);
        }).Req(Role.Control);

        // 0.3.7 L20: the calibration test sound's own volume (the speaker's max-volume lock still caps it); live while a run waits at a pre-check
        g.MapPut("/calibration/sessions/{id}/testvolume", async (string id, HttpContext c) => { var sess = s.Cal.Get(id); if (sess == null) return Ext.Bad("session expired - start again", 404); var b = await c.Request.Body(); sess.TestVolume = Math.Clamp(b.Num("testVolume") ?? sess.TestVolume, 0, 100); return Results.Json(new { ok = true, testVolume = sess.TestVolume }); }).Req(Role.Control);
        // 0.3.1 B3: guided calibration - Ready / Skip for the waiting speaker, Retry one speaker
        g.MapPost("/calibration/sessions/{id}/guide", async (string id, HttpContext c) =>
        {
            var sess = s.Cal.Get(id); if (sess == null) return Ext.Bad("session expired - start again", 404);
            if (CalPhoneApi.LinkOf(c) is { } ml && sess.LinkToken != ml.Token) return Ext.Bad("not this phone's calibration", 403);
            var b = await c.Request.Body(); var err = s.Cal.Guide(sess, b.Str("action") ?? "", b.Long("zoneId"));
            return err != null ? Ext.Bad(err, 409) : Results.Json(new { ok = true });
        }).Req(Role.Control);
        g.MapPost("/calibration/sessions/{id}/retry", async (string id, HttpContext c) =>
        {
            var sess = s.Cal.Get(id); if (sess == null) return Ext.Bad("session expired - start again", 404);
            if (CalPhoneApi.LinkOf(c) is { } ml && sess.LinkToken != ml.Token) return Ext.Bad("not this phone's calibration", 403);
            var b = await c.Request.Body(); var err = s.Cal.Retry(sess, b.Long("zoneId") ?? 0);
            return err != null ? Ext.Bad(err, 409) : Results.Json(new { ok = true });
        }).Req(Role.Control);

        g.MapPost("/calibration/sessions/{id}/finish", (string id) =>
        {
            var sess = s.Cal.Get(id); if (sess == null) return Ext.Bad("session expired - start again", 404);
            var (props, msgs) = s.Cal.Finish(sess); sess.Notes.Clear(); sess.Notes.AddRange(msgs); sess.Proposals = props; s.Cal.Report(sess, phase: "done");    // 0.2.5: the PC page watching a phone shows the results
            return Results.Json(new { proposals = props, messages = msgs });
        }).Req(Role.Control);

        g.MapPost("/calibration/sessions/{id}/commit", async (string id, HttpContext c) =>
        {
            var sess = s.Cal.Get(id); if (sess == null || sess.Proposals is not { } props) return Ext.Bad("nothing to save - finish the measurement first", 404);
            var b = await c.Request.Body(); var ids = b.Prop("zoneIds") is JsonElement a && a.ValueKind == JsonValueKind.Array ? a.EnumerateArray().Select(x => x.GetInt64()).ToList() : props.Where(p => p.Commit).Select(p => p.ZoneId).ToList();
            int skipped = 0;
            if (sess.OnlyZoneId != null) { skipped = ids.Count(x => x != sess.OnlyZoneId); ids = ids.Where(x => x == sess.OnlyZoneId).ToList(); }    // regular user: own device only
            s.Cal.Commit(sess, ids, props); var resumed = s.Cal.End(sess, "saved"); s.Events.Publish("zones"); return Results.Json(new { ok = true, saved = ids.Count, skipped, resumed, canResume = false, resumedGroups = sess.ResumedGroupIds, resumeGroups = sess.ResumeGroupIds });
        }).Req(Role.Control);

        // 0.2.0 item 29 + Phase 3: end (finish, cancel or failure) - restores speaker volumes and auto-resumes any music calibration paused
        g.MapPost("/calibration/sessions/{id}/end", (string id, HttpContext c) =>
        {
            var sess = s.Cal.Get(id); if (sess == null) return Results.Json(new { ok = true, resumed = false, canResume = false, resumedGroups = Array.Empty<string>() });
            if (CalPhoneApi.LinkOf(c) is { } ml && sess.LinkToken != ml.Token) return Ext.Bad("not this phone's calibration", 403);
            var resumed = s.Cal.End(sess, "ended"); return Results.Json(new { ok = true, resumed, canResume = false, resumedGroups = sess.ResumedGroupIds, resumeGroups = sess.ResumeGroupIds });
        }).Req(Role.Control);

        // 0.2.0 item 30: the house reference speaker (setting calibration.referenceZoneId). Everyone can read it; only an admin can change it.
        // House reference only. A speaker already in a zone is set as THAT zone's reference (0.6.8-#15) and does not change the house setting;
        // GET still reports the house reference (0 / unnamed when none is set), so it stays consistent with ReferenceZoneId.
        g.MapGet("/calibration/reference", () => { var id = s.Zones.ReferenceZoneId; var z = id == 0 ? null : s.Zones.Zone(id); return Results.Json(new { zoneId = z?.Id ?? 0, name = z?.Name, connected = z?.Connected ?? false }); }).Req(Role.View);
        g.MapPut("/calibration/reference", async (HttpContext c) =>
        {
            var b = await c.Request.Body(); var id = b.Long("zoneId") ?? 0;
            if (id != 0 && s.Zones.Zone(id) == null) return Ext.Bad("device not found", 404);
            // 0.6.8-#15: "Set as reference" on a speaker in a zone makes it THAT zone's reference; a speaker in no zone becomes the house reference
            if (id != 0 && s.Zones.GroupOfSpeaker(id) is long gid) { var e = s.Zones.SetZoneReference(gid, id); return e != null ? Ext.Bad(e, 409) : Results.Json(new { ok = true, zoneId = id, groupId = gid }); }
            s.Zones.ReferenceZoneId = id; s.Events.Publish("zones"); return Results.Json(new { ok = true, zoneId = id });
        }).Req(Role.Admin);
        // 0.6.8-#15: per-zone reference (any speaker of the zone), and dismissing the quiet "Reference changed, re-check timing" note
        g.MapPut("/groups/{id:long}/reference", async (long id, HttpContext c) =>
        {
            var b = await c.Request.Body(); var sp = b.Long("zoneId") ?? 0; var e = s.Zones.SetZoneReference(id, sp);
            return e != null ? Ext.Bad(e, e.Contains("not found") ? 404 : 409) : Results.Json(new { ok = true, groupId = id, zoneId = sp });
        }).Req(Role.Admin);
        // 0.7.1: reference candidates ranked best first with a one-line reason (a zone's speakers, or every speaker for "Whole house").
        // defaultId = the reference Calibrate starts from: the zone's own (or, for the whole house, the internal house reference) when online, else the recommended one.
        g.MapGet("/calibration/ranking", (long? groupId) =>
        {
            var rk = s.Zones.RefRanking(groupId);
            long cur = groupId is long gg ? (s.Zones.ZoneReferenceMap().TryGetValue(gg, out var r) ? r : 0) : s.Zones.ReferenceZoneId;
            var rec = rk.FirstOrDefault(x => x.Connected);
            long? def = rk.Any(x => x.Id == cur && x.Connected) ? cur : groupId == null && rec.Id != 0 ? rec.Id : null;
            return Results.Json(new { groupId, referenceId = groupId == null ? (long?)null : cur == 0 ? null : cur, recommendedId = rec.Id == 0 ? (long?)null : rec.Id, defaultId = def,
                ranking = rk.Select(x => new { id = x.Id, name = x.Name, connected = x.Connected, reason = x.Reason, warn = x.Warn }) });
        }).Req(Role.View);
        // 0.7.1: "Keep it and recalibrate" - the reference's current output becomes its new baseline (clears the "Reference output changed" flag)
        g.MapPost("/groups/{id:long}/reference-output", (long id) => { var e = s.Zones.AcceptRefOutput(id); return e != null ? Ext.Bad(e, 409) : Results.Json(new { ok = true }); }).Req(Role.Admin);
        // 0.7.1: a zone's "vs house" fine-tune (ms, -200..+200; + = this zone plays later). Applied at playback; saved delays are untouched.
        g.MapPut("/groups/{id:long}/house-offset", async (long id, HttpContext c) =>
        {
            var b = await c.Request.Body(); var ms = b.Num("ms"); if (ms == null) return Ext.Bad("ms is required");
            var e = s.Zones.SetHouseOffset(id, ms.Value); return e != null ? Ext.Bad(e, e.Contains("not found") ? 404 : 400) : Results.Json(new { ok = true, groupId = id, ms = s.Zones.HouseOffsets().GetValueOrDefault(id) });
        }).Req(Role.Admin);
        g.MapDelete("/groups/{id:long}/reference-note", (long id) => { s.Zones.SetRefNote(id, false); s.Events.Publish("zones"); return Results.Json(new { ok = true }); }).Req(Role.Control);

        g.MapPost("/calibration/ear/play", async (HttpContext c) =>
        {
            var b = await c.Request.Body(); long refId = b.Long("referenceZoneId") ?? 0, dev = b.Long("deviceZoneId") ?? 0;
            var sess = b.Str("sessionId") is { } sid ? s.Cal.Get(sid) : null;
            if (!IsAdmin(c))
            {
                if (!s.Zones.IsMine(dev, c.Who(), c.Connection.RemoteIpAddress)) return Ext.Bad(AdminOnly("tune the delay of another device"), 403);
                long house = s.Zones.ReferenceFor(dev); if (house != 0) refId = house;   // 0.6.8-#15
            }
            var (at, err) = s.Cal.PlayEar(refId, dev, b.Num("candidateMs") ?? 0, -20, sess);
            return err != null ? Ext.Bad(err, 409) : Results.Json(new { atUs = at });
        }).Req(Role.Control);
    }

    internal static bool IsAdmin(HttpContext c) => c.Who()?.IsAdmin == true;
    internal static string AdminOnly(string what) => $"Only an administrator can {what}. Use File > Sign in as admin.";
    private static bool MineByPlayer(Services s, HttpContext c, string playerId)
    {
        var z = s.Zones.Zones(c.Who(), c.Connection.RemoteIpAddress).FirstOrDefault(x => x.PlayerId == playerId); return z?.Mine == true;
    }
    /// <summary>0.4.9 F76 fix: while the Jukebox runs, the picked speakers are borrowed now; otherwise they only become its default speakers
    /// (borrowed at the next Start), so an idle Jukebox never holds a speaker away from its zone.</summary>
    public static string? PutJukeboxSpeakers(Services s, List<long> ids)
    {
        ids = ids.Distinct().ToList(); var err = s.Links.CheckDevices(ids); if (err != null) return err;
        if (s.Jukebox.Running) { var e = s.Links.SetJukeboxDevices(ids); Features.JukeboxPower.Apply(s); return e; }
        using var d = System.Text.Json.JsonDocument.Parse(System.Text.Json.JsonSerializer.Serialize(new { defaultSpeakers = ids })); return s.Jukebox.Update(d.RootElement.Clone());
    }
    /// <summary>0.4.9 F76: the Jukebox zone + whether Devices shows it (Settings > Jukebox switch; always while the Jukebox runs) and its default speakers.</summary>
    public static System.Text.Json.Nodes.JsonObject JbView(Services s)
    {
        var n = System.Text.Json.JsonSerializer.SerializeToNode(s.Links.JukeboxView(), new System.Text.Json.JsonSerializerOptions(System.Text.Json.JsonSerializerDefaults.Web))!.AsObject(); var c = s.Jukebox.Cfg();
        n["running"] = s.Jukebox.Running; n["showInDevices"] = c.ShowInDevices; n["zoneOn"] = c.ZoneOn; n["perGuest"] = c.PerGuest; n["voteSkip"] = c.VoteSkip;   /* 0.6.9 #19: the Jukebox zone panel's saved settings */ var jk = s.Jukebox.ZoneKey; if (s.Jukebox.QueueRouted) jk = "jukebox";   // HWMP-132: a Jukebox started on picked speakers plays in its own conductor
        n["playZone"] = jk; n["playZoneName"] = jk == null ? null : jk == "jukebox" ? "Jukebox" : s.Links.KeyName(jk);   // Premium: the normal zone the running Jukebox plays in (big screen follows it)
        n["defaultSpeakers"] = c.DefaultSpeakers == null ? null : new System.Text.Json.Nodes.JsonArray(c.DefaultSpeakers.Select(x => (System.Text.Json.Nodes.JsonNode?)x).ToArray());
        return n;
    }
}
