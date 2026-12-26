using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using WavWiz.Server.Host;
namespace WavWiz.Server.Tests;

/// <summary>Premium 0.1.0: dropping a speaker into a zone on Zones &amp; speakers. The shipped Premium UI POSTed /groups/{id} {addDevice},
/// which is not a route, so the server answered 404 ("Unexpected answer from the server (404).") even for an admin. The fix uses the real
/// edit route, PATCH /groups/{id} {name, deviceIds}. Covers the server PC's own speaker (the Player on the server PC, "This device")
/// on a fresh database, the tray ("Not in a zone"), and the old POST that must stay a 404 (so nobody brings it back).</summary>
public class PremiumZoneDropTests
{
    private static async Task<long> DeviceId(HttpClient c, string playerId)
    {
        var zs = await c.GetJson("/api/v1/zones");
        for (int i = 0; i < 100 && !zs.EnumerateArray().Any(z => z.GetProperty("playerId").GetString() == playerId); i++) { await Task.Delay(50); zs = await c.GetJson("/api/v1/zones"); }
        return zs.EnumerateArray().First(z => z.GetProperty("playerId").GetString() == playerId).GetProperty("id").GetInt64();
    }
    private static async Task<List<long>> Members(HttpClient c, long gid) =>
        (await c.GetJson("/api/v1/groups")).EnumerateArray().First(g => g.GetProperty("id").GetInt64() == gid).GetProperty("deviceIds").EnumerateArray().Select(x => x.GetInt64()).ToList();

    [Fact]
    public async Task Server_pc_speaker_dropped_from_tray_into_a_zone_on_a_fresh_db()
    {
        await using var f = await ServerFixture.StartAsync(); await f.SetupAdmin(); var admin = f.As(f.Token(Role.Admin, "admin"));
        await using var pc = await FakePc.StartAsync(f, "pcboxv2-local", "PCBOXV2"); await pc.WaitConnected();
        var dev = await DeviceId(admin, "pcboxv2-local");
        // Fresh install: one zone "Basement", the server's own speaker not in any zone (tray).
        var basement = (await (await admin.PostAsJsonAsync("/api/v1/groups", new { name = "Basement" })).Json()).GetProperty("id").GetInt64();
        Assert.DoesNotContain(dev, await Members(admin, basement));

        // The old Premium drop call: no such route.
        var old = await admin.PostAsJsonAsync($"/api/v1/groups/{basement}", new { addDevice = dev.ToString() });
        Assert.Equal(HttpStatusCode.NotFound, old.StatusCode);

        // The fixed call (moveSpeaker): PATCH the target zone with its members plus the speaker.
        var cur = await Members(admin, basement);
        var r = await admin.PatchAsJsonAsync($"/api/v1/groups/{basement}", new { name = "Basement", deviceIds = cur.Append(dev).ToList() });
        Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        Assert.Contains(dev, await Members(admin, basement));

        // Move to another zone takes it out of Basement; dropping on the tray takes it out of its zone.
        var office = (await (await admin.PostAsJsonAsync("/api/v1/groups", new { name = "Office" })).Json()).GetProperty("id").GetInt64();
        (await admin.PatchAsJsonAsync($"/api/v1/groups/{office}", new { name = "Office", deviceIds = new[] { dev } })).EnsureSuccessStatusCode();
        Assert.Contains(dev, await Members(admin, office)); Assert.DoesNotContain(dev, await Members(admin, basement));
        (await admin.PatchAsJsonAsync($"/api/v1/groups/{office}", new { name = "Office", deviceIds = Array.Empty<long>() })).EnsureSuccessStatusCode();
        Assert.DoesNotContain(dev, await Members(admin, office));
    }
}
