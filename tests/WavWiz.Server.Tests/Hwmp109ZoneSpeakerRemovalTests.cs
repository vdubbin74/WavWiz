using System.Net;
using System.Text.Json;
using WavWiz.Server.Api;
using WavWiz.Server.Media;
using WavWiz.Server.Playback;
namespace WavWiz.Server.Tests;

/// <summary>HWMP-109: Removing one speaker from a playing zone must NEVER stop, pause, or tear down
/// playback on the remaining speaker(s) still playing on that queue (Main Queue or custom queue).</summary>
public class Hwmp109ZoneSpeakerRemovalTests
{
    private static async Task<long> MakeZone(HttpClient admin, string name, params long[] devs)
        => (await (await admin.PostAsJsonAsync("/api/v1/groups", new { name, deviceIds = devs, own = true })).Json()).GetProperty("id").GetInt64();

    [Fact]
    public async Task Removing_one_speaker_from_playing_zone_keeps_remaining_speaker_queue_playing()
    {
        await using var f = await ServerFixture.StartAsync();
        var admin = f.As(f.Token(Role.Admin));
        await using var pc = await FakePc.StartAsync(f, "pc-v2", "PCBOXV2");
        await using var phone = await FakePc.StartAsync(f, "ph-18", "iPhone 18");
        await pc.WaitConnected();
        await phone.WaitConnected();
        for (int i = 0; i < 100 && f.Server.S.Zones.Zones().Count < 2; i++) await Task.Delay(50);

        var devs = (await admin.GetJson("/api/v1/zones")).EnumerateArray()
            .ToDictionary(z => z.GetProperty("playerId").GetString()!, z => z.GetProperty("id").GetInt64());
        long pcId = devs["pc-v2"];
        long phoneId = devs["ph-18"];

        // Create a zone with both speakers (own = true, just like Premium does)
        long zoneId = await MakeZone(admin, "Living Room", pcId, phoneId);

        // Create a custom queue and assign the zone to it (also verifies non-default q:* queue doesn't auto-pause!)
        var created = await (await admin.PostAsJsonAsync("/api/v1/queues", new { name = "House Party", zoneIds = new[] { zoneId } })).Json();
        string qid = created.GetProperty("queue").GetProperty("id").GetString()!;

        // Start real playback on the custom queue
        string wav = f.Dir.File("hwmp109-tone.flac");
        TestMedia.Tone(wav, 30);
        var cond = f.Server.S.Registry.Get(qid)!;
        cond.PlayItems(new[] { new QueueItem(0, "track", wav, "Keep Playing", "Test Artist", "Test Album", 30_000, null) }, 0);
        Assert.Equal(PlayState.Playing, cond.State);
        Assert.Equal(qid, f.Server.S.Registry.GroupOf("pc-v2"));
        Assert.Contains(cond.Subscribers(), s => s.Id == "pc-v2");

        // Remove iPhone 18 from the zone via PATCH /api/v1/groups/{id} (exact call Premium moveSpeaker makes)
        var patchRes = await admin.PatchAsJsonAsync($"/api/v1/groups/{zoneId}", new { name = "Living Room", deviceIds = new[] { pcId } });
        Assert.Equal(HttpStatusCode.OK, patchRes.StatusCode);

        // Queue MUST still be Playing and PCBOXV2 MUST still be subscribed to it!
        Assert.Equal(PlayState.Playing, cond.State);
        Assert.Equal(qid, f.Server.S.Registry.GroupOf("pc-v2"));
        Assert.Contains(cond.Subscribers(), s => s.Id == "pc-v2");

        // Also verify Main Queue ("default") stays Playing when removing a speaker from a second zone
        long zone2 = await MakeZone(admin, "Office", pcId, phoneId);
        (await admin.PostAsJsonAsync("/api/v1/queues/default/zone", new { zoneId = zone2, assigned = true })).EnsureSuccessStatusCode();
        var defCond = f.Server.S.Registry.Default;
        defCond.PlayItems(new[] { new QueueItem(0, "track", wav, "Main Track", "Test Artist", "Test Album", 30_000, null) }, 0);
        Assert.Equal(PlayState.Playing, defCond.State);

        var patchRes2 = await admin.PatchAsJsonAsync($"/api/v1/groups/{zone2}", new { name = "Office", deviceIds = new[] { pcId } });
        Assert.Equal(HttpStatusCode.OK, patchRes2.StatusCode);
        Assert.Equal(PlayState.Playing, defCond.State);
        Assert.Equal(Conductor.DefaultGroupId, f.Server.S.Registry.GroupOf("pc-v2"));
        Assert.Contains(defCond.Subscribers(), s => s.Id == "pc-v2");

        // Verify PauseAll / PlayAll toggle round-trip
        var pauseRes = await (await admin.PostAsJsonAsync("/api/v1/queues/pause-all", new { })).Json();
        Assert.Equal(PlayState.Paused, defCond.State);
        Assert.Contains("default", pauseRes.GetProperty("pausedIds").EnumerateArray().Select(x => x.GetString()));

        var playRes = await (await admin.PostAsJsonAsync("/api/v1/queues/play-all", new { })).Json();
        Assert.Equal(PlayState.Playing, defCond.State);
        Assert.Contains("default", playRes.GetProperty("resumedIds").EnumerateArray().Select(x => x.GetString()));

        // Verify Volume Lock exposes volumeCeiling and clamps direct speaker PATCH above ceiling
        (await admin.PatchAsJsonAsync($"/api/v1/zones/{pcId}", new { volume = 60 })).EnsureSuccessStatusCode();
        (await admin.PutAsJsonAsync($"/api/v1/groups/{zone2}/volumelock", new { locked = true })).EnsureSuccessStatusCode();
        var qState = await admin.GetJson("/api/v1/queues");
        var pcDto = qState.GetProperty("speakers").EnumerateArray().First(s => s.GetProperty("id").GetInt64() == pcId);
        Assert.Equal(60, pcDto.GetProperty("volumeCeiling").GetDouble());

        var clamped = await (await admin.PatchAsJsonAsync($"/api/v1/zones/{pcId}", new { volume = 95 })).Json();
        Assert.Equal(60, Math.Round(clamped.GetProperty("volume").GetDouble()));
    }
}
