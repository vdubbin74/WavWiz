using System.Net;
using System.Text.Json;
using WavWiz.Server.Api;
using WavWiz.Server.Media;
using WavWiz.Server.Playback;
using WavWiz.Server.Zones;
namespace WavWiz.Server.Tests;

/// <summary>Phase 2: Queue-first model, simplified per-speaker volume + Volume Lock,
/// Zone Lock, Jukebox dedicated queue, and Scene recipes.</summary>
public class QueueFirstPhase2Tests
{
    private static async Task<long> MakeZone(HttpClient admin, string name, params long[] devs)
        => (await (await admin.PostAsJsonAsync("/api/v1/groups", new { name, deviceIds = devs })).Json()).GetProperty("id").GetInt64();

    [Fact]
    public void VolumeLockMath_caps_at_locked_ceilings_and_scales_proportionally()
    {
        var ceilings = VolumeLockMath.CaptureCeilings(new (long, double)[] { (1, 60), (2, 40), (3, 80) });
        Assert.Equal(60, ceilings[1]);
        Assert.Equal(40, ceilings[2]);
        Assert.Equal(80, ceilings[3]);

        // At 100%, every speaker is at its locked ceiling and NEVER louder
        Assert.Equal(60, VolumeLockMath.LockedTarget(ceilings[1], 100));
        Assert.Equal(40, VolumeLockMath.LockedTarget(ceilings[2], 100));
        Assert.Equal(80, VolumeLockMath.LockedTarget(ceilings[3], 100));
        Assert.Equal(60, VolumeLockMath.LockedTarget(ceilings[1], 150));

        // At 50%, every speaker halves proportionally
        Assert.Equal(30, VolumeLockMath.LockedTarget(ceilings[1], 50));
        Assert.Equal(20, VolumeLockMath.LockedTarget(ceilings[2], 50));
        Assert.Equal(40, VolumeLockMath.LockedTarget(ceilings[3], 50));

        // At 0%, silent
        Assert.Equal(0, VolumeLockMath.LockedTarget(ceilings[1], 0));

        // Unlocked scaling brings max speaker to target slider while keeping ratio
        Assert.Equal(100, VolumeLockMath.UnlockedTarget(80, 80, 100));
        Assert.Equal(75, VolumeLockMath.UnlockedTarget(60, 80, 100));
        Assert.Equal(50, VolumeLockMath.UnlockedTarget(40, 80, 100));
    }

    [Fact]
    public async Task Queues_assign_all_zone_speakers_move_unlocked_reject_locked_and_pause_without_clearing_on_zero()
    {
        await using var f = await ServerFixture.StartAsync();
        var admin = f.As(f.Token(Role.Admin));
        await using var s1 = await FakePc.StartAsync(f, "pc-b1", "PCBOXV3D");
        await using var s2 = await FakePc.StartAsync(f, "pc-b2", "PCBOXV2");
        await using var s3 = await FakePc.StartAsync(f, "pc-b3", "Floor L");
        await using var s4 = await FakePc.StartAsync(f, "pc-k1", "Kitchen Sonos");
        await s1.WaitConnected(); await s2.WaitConnected(); await s3.WaitConnected(); await s4.WaitConnected();
        for (int i = 0; i < 100 && f.Server.S.Zones.Zones().Count < 4; i++) await Task.Delay(50);

        var devs = (await admin.GetJson("/api/v1/zones")).EnumerateArray()
            .ToDictionary(z => z.GetProperty("playerId").GetString()!, z => z.GetProperty("id").GetInt64());

        long basement = await MakeZone(admin, "Basement", devs["pc-b1"], devs["pc-b2"], devs["pc-b3"]);
        long kitchen = await MakeZone(admin, "Kitchen", devs["pc-k1"]);

        // 1. Default House Queue exists and cannot be closed
        var st0 = await admin.GetJson("/api/v1/queues");
        Assert.Contains(st0.GetProperty("queues").EnumerateArray(), q => q.GetProperty("id").GetString() == "default" && q.GetProperty("isDefault").GetBoolean());
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.DeleteAsync("/api/v1/queues/default")).StatusCode);

        // 2. Create a second queue ("Rock Playlist") and assign Basement (all 3 speakers)
        var createRes = await admin.PostAsJsonAsync("/api/v1/queues", new { name = "Rock Playlist", zoneIds = new[] { basement } });
        Assert.Equal(HttpStatusCode.OK, createRes.StatusCode);
        var q2Id = (await createRes.Json()).GetProperty("queue").GetProperty("id").GetString()!;

        // Every speaker in Basement must be routed to q2Id!
        var reg = f.Server.S.Registry;
        Assert.Equal(q2Id, reg.GroupOf("pc-b1"));
        Assert.Equal(q2Id, reg.GroupOf("pc-b2"));
        Assert.Equal(q2Id, reg.GroupOf("pc-b3"));

        // 3. Assign Kitchen to House Queue, then move unlocked Kitchen to q2 -> succeeds
        Assert.Equal(HttpStatusCode.OK, (await admin.PostAsJsonAsync("/api/v1/queues/default/zone", new { zoneId = kitchen, assigned = true })).StatusCode);
        Assert.Equal("default", reg.GroupOf("pc-k1"));
        Assert.Equal(HttpStatusCode.OK, (await admin.PostAsJsonAsync($"/api/v1/queues/{q2Id}/zone", new { zoneId = kitchen, assigned = true })).StatusCode);
        Assert.Equal(q2Id, reg.GroupOf("pc-k1"));

        // 4. Lock Kitchen zone -> House Queue attempting to steal Kitchen must fail with 409 Conflict!
        Assert.Equal(HttpStatusCode.OK, (await admin.PutAsJsonAsync($"/api/v1/groups/{kitchen}/lock", new { locked = true })).StatusCode);
        var stealRes = await admin.PostAsJsonAsync("/api/v1/queues/default/zone", new { zoneId = kitchen, assigned = true });
        Assert.Equal(HttpStatusCode.Conflict, stealRes.StatusCode);
        Assert.Equal(q2Id, reg.GroupOf("pc-k1"));

        // Unlock Kitchen -> House Queue can now move Kitchen back cleanly
        Assert.Equal(HttpStatusCode.OK, (await admin.PutAsJsonAsync($"/api/v1/groups/{kitchen}/lock", new { locked = false })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await admin.PostAsJsonAsync("/api/v1/queues/default/zone", new { zoneId = kitchen, assigned = true })).StatusCode);
        Assert.Equal("default", reg.GroupOf("pc-k1"));

        // 5. Add a radio station to q2, then uncheck Basement (0 speakers left) -> queue MUST remain intact (NOT cleared!)
        var radio = new QueueItem(0, "radio", "http://127.0.0.1:1/house", "House Radio", "Live", "", 0, null);
        reg.Get(q2Id)!.Add(new[] { radio }, false);
        Assert.Single(reg.Get(q2Id)!.Queue());
        Assert.Equal(HttpStatusCode.OK, (await admin.PostAsJsonAsync($"/api/v1/queues/{q2Id}/zone", new { zoneId = basement, assigned = false })).StatusCode);
        Assert.Single(reg.Get(q2Id)!.Queue());
        Assert.Equal("House Radio", reg.Get(q2Id)!.Queue()[0].Title);

        // 6. Close q2 cleanly
        Assert.Equal(HttpStatusCode.OK, (await admin.DeleteAsync($"/api/v1/queues/{q2Id}")).StatusCode);
        var stEnd = await admin.GetJson("/api/v1/queues");
        Assert.DoesNotContain(stEnd.GetProperty("queues").EnumerateArray(), q => q.GetProperty("id").GetString() == q2Id);
    }

    [Fact]
    public async Task Zone_VolumeLock_Jukebox_Queue_and_Scene_Recipes_work_end_to_end()
    {
        await using var f = await ServerFixture.StartAsync();
        var admin = f.As(f.Token(Role.Admin));
        await using var s1 = await FakePc.StartAsync(f, "pc-v1", "Sub");
        await using var s2 = await FakePc.StartAsync(f, "pc-v2", "Main");
        await s1.WaitConnected(); await s2.WaitConnected();
        for (int i = 0; i < 100 && f.Server.S.Zones.Zones().Count < 2; i++) await Task.Delay(50);

        var devs = (await admin.GetJson("/api/v1/zones")).EnumerateArray()
            .ToDictionary(z => z.GetProperty("playerId").GetString()!, z => z.GetProperty("id").GetInt64());
        long sub = devs["pc-v1"], main = devs["pc-v2"];
        long basement = await MakeZone(admin, "Basement", sub, main);

        // Set individual speaker volumes: Sub=60, Main=40
        f.Server.S.Zones.Patch(sub, null, 60, null, true);
        f.Server.S.Zones.Patch(main, null, 40, null, true);

        // Assign Basement to Main Queue and test unified Queue master volume + per-speaker Volume Lock
        Assert.Equal(HttpStatusCode.OK, (await admin.PostAsJsonAsync("/api/v1/queues/default/zone", new { zoneId = basement, assigned = true })).StatusCode);

        // Lock Sub at its current volume (60) and Main at 40 via per-speaker Volume Lock
        var subLk = await (await admin.PutAsJsonAsync($"/api/v1/zones/{sub}/volumelock", new { locked = true })).Json();
        Assert.True(subLk.GetProperty("volumeLock").GetBoolean());
        Assert.Equal(60, subLk.GetProperty("volumeCeiling").GetDouble());
        var mainLk = await (await admin.PutAsJsonAsync($"/api/v1/zones/{main}/volumelock", new { locked = true })).Json();
        Assert.Equal(40, mainLk.GetProperty("volumeCeiling").GetDouble());

        // Direct PATCH above ceiling is clamped to ceiling (60), turning down works
        Assert.Equal(HttpStatusCode.OK, (await admin.PatchAsJsonAsync($"/api/v1/zones/{sub}", new { volume = 90 })).StatusCode);
        Assert.Equal(60, f.Server.S.Zones.Zone(sub)!.Volume);

        // Queue master slider to 30 -> proportional scaling down (Sub=30, Main=20)
        Assert.Equal(HttpStatusCode.OK, (await admin.PostAsJsonAsync("/api/v1/queues/default/volume", new { level = 30 })).StatusCode);
        Assert.Equal(30, f.Server.S.Zones.Zone(sub)!.Volume);
        Assert.Equal(20, f.Server.S.Zones.Zone(main)!.Volume);

        // Queue master slider to 100 -> clamped at per-speaker ceilings (Sub=60, Main=40)
        Assert.Equal(HttpStatusCode.OK, (await admin.PostAsJsonAsync("/api/v1/queues/default/volume", new { level = 100 })).StatusCode);
        Assert.Equal(60, f.Server.S.Zones.Zone(sub)!.Volume);
        Assert.Equal(40, f.Server.S.Zones.Zone(main)!.Volume);

        // Turn per-speaker Volume Lock OFF -> Sub can scale freely up to 100 (and recover from 0)
        Assert.Equal(HttpStatusCode.OK, (await admin.PutAsJsonAsync($"/api/v1/zones/{sub}/volumelock", new { locked = false })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await admin.PatchAsJsonAsync($"/api/v1/zones/{sub}", new { volume = 0 })).StatusCode);
        Assert.Equal(0, f.Server.S.Zones.Zone(sub)!.Volume);
        Assert.Equal(HttpStatusCode.OK, (await admin.PatchAsJsonAsync($"/api/v1/zones/{sub}", new { volume = 75 })).StatusCode);
        Assert.Equal(75, f.Server.S.Zones.Zone(sub)!.Volume);
        Assert.Equal(HttpStatusCode.OK, (await admin.PostAsJsonAsync("/api/v1/queues/default/volume", new { level = 100 })).StatusCode);
        Assert.Equal(100, f.Server.S.Zones.Zone(sub)!.Volume);

        // Jukebox dedicated locked queue
        var jbStart = await admin.PostAsJsonAsync("/api/v1/queues/jukebox/start", new { zoneIds = new[] { basement }, locked = true });
        Assert.Equal(HttpStatusCode.OK, jbStart.StatusCode);
        Assert.Equal("jukebox", f.Server.S.Registry.GroupOf("pc-v1"));
        Assert.Equal("jukebox", f.Server.S.Registry.GroupOf("pc-v2"));
        // Stealing from locked Jukebox fails with 409
        Assert.Equal(HttpStatusCode.Conflict, (await admin.PostAsJsonAsync("/api/v1/queues/default/zone", new { zoneId = basement, assigned = true })).StatusCode);
        // Stop Jukebox cleanly closes queue & frees speakers
        Assert.Equal(HttpStatusCode.OK, (await admin.PostAsJsonAsync("/api/v1/queues/jukebox/stop", new { })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await admin.PostAsJsonAsync("/api/v1/queues/default/zone", new { zoneId = basement, assigned = true })).StatusCode);

        // Scene recipe create + summary + apply
        var scCreate = await admin.PostAsJsonAsync("/api/v1/scenes", new
        {
            name = "Morning House",
            recipe = new
            {
                sourceKind = "radio",
                sourceName = "House Radio",
                zoneIds = new[] { basement },
                volumes = new Dictionary<string, double> { [$"z:{basement}"] = 50 },
                volumeLock = true,
                zoneLock = false,
                fadeInSec = 120,
                sleepMin = 0,
                queueMode = "main"
            }
        });
        Assert.Equal(HttpStatusCode.OK, scCreate.StatusCode);
        var scId = (await scCreate.Json()).GetProperty("id").GetInt64();
        var scenes = await admin.GetJson("/api/v1/scenes");
        var morning = scenes.EnumerateArray().First(x => x.GetProperty("id").GetInt64() == scId);
        Assert.Contains("House Radio", morning.GetProperty("summary").GetString()!);
        Assert.Contains("Basement (50%)", morning.GetProperty("summary").GetString()!);
        Assert.Equal(HttpStatusCode.OK, (await admin.PostAsJsonAsync($"/api/v1/scenes/{scId}/apply", new { })).StatusCode);
        Assert.True(f.Server.S.Queues.ZoneVolumeLockOf(basement).Locked);
    }
}
