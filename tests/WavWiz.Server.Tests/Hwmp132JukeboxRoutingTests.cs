using System.Net;
using System.Text.Json;
using WavWiz.Server;
namespace WavWiz.Server.Tests;

/// <summary>HWMP-132 (Trevor, Dec 21 2026: "The jukebox isn't playing on the zone I selected"): Start Jukebox with picked speakers routes those
/// speakers onto the Jukebox's own conductor (not an old zone conductor), queue changes meanwhile don't take them back, and Stop returns them to their queue.</summary>
public class Hwmp132JukeboxRoutingTests
{
    [Fact]
    public async Task Start_with_speakers_routes_them_to_the_jukebox_conductor_and_stop_returns_them_to_their_queue()
    {
        await using var f = await ServerFixture.StartAsync(); var admin = f.As(f.Token(Role.Admin)); var s = f.Server.S; var reg = s.Registry;
        var a = await FakePc.StartAsync(f, "pc-a", "Basement L"); await using var _a = a;
        var b = await FakePc.StartAsync(f, "pc-b", "Kitchen"); await using var _b = b;
        await a.WaitConnected(); await b.WaitConnected(); for (int i = 0; i < 100 && s.Zones.Zones().Count < 2; i++) await Task.Delay(50);
        var devs = (await admin.GetJson("/api/v1/zones")).EnumerateArray().ToDictionary(z => z.GetProperty("playerId").GetString()!, z => z.GetProperty("id").GetInt64());
        var before = new Dictionary<string, string> { ["pc-a"] = reg.GroupOf("pc-a"), ["pc-b"] = reg.GroupOf("pc-b") };

        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsJsonAsync("/api/v1/jukebox/start", new { speakers = Array.Empty<long>() })).StatusCode);
        var st = await (await admin.PostAsJsonAsync("/api/v1/jukebox/start", new { speakers = new[] { devs["pc-a"] } })).Json();
        Assert.True(st.GetProperty("ok").GetBoolean());
        Assert.Equal("jukebox", reg.GroupOf("pc-a"));
        Assert.Equal(before["pc-b"], reg.GroupOf("pc-b"));
        var j = await admin.GetJson("/api/v1/jukebox");
        Assert.True(j.GetProperty("queueRouted").GetBoolean());
        Assert.Equal(new[] { devs["pc-a"] }, j.GetProperty("speakers").EnumerateArray().Select(x => x.GetInt64()));
        Assert.Equal("jukebox", (await admin.GetJson("/api/v1/jukebox/zone")).GetProperty("playZone").GetString());

        // a routing pass while the Jukebox runs (speaker connects, queue edit) keeps the borrowed speaker on the Jukebox
        s.Queues.ApplyRouting(); s.Links.Apply();
        Assert.Equal("jukebox", reg.GroupOf("pc-a"));

        Assert.Equal(HttpStatusCode.OK, (await admin.PostAsJsonAsync("/api/v1/jukebox/stop", new { })).StatusCode);
        Assert.Equal(before["pc-a"], reg.GroupOf("pc-a"));
        Assert.Equal(before["pc-b"], reg.GroupOf("pc-b"));
        j = await admin.GetJson("/api/v1/jukebox"); Assert.False(j.GetProperty("running").GetBoolean()); Assert.Equal(0, j.GetProperty("speakers").GetArrayLength());
    }
}
