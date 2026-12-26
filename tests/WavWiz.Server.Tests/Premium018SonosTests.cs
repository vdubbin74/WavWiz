using System.Net.Http.Json;
using WavWiz.Server.AirPlay;
using Xunit;
namespace WavWiz.Server.Tests;

/// <summary>Premium 0.1.8 (Trevor: a Sonos came back VERY loud after a reinstall / server start / dropout). MOCK ONLY: fake Sonos + fake RAOP on loopback.
/// A reconnect must not raise the saved volume, even when the new session leaves the speaker loud.</summary>
[Collection("sonos")]
public class Premium018SonosTests
{
    [Fact]
    public async Task Reconnect_does_not_raise_the_saved_volume_even_if_the_speaker_comes_back_loud()
    {
        var son = new SonosDacpTests.FakeSonos(); SonosControl.Port = son.Port;
        var oldGuard = SonosSync.ConnectGuard; var oldRewrite = SonosSync.RewriteAfter;
        SonosSync.Settle = TimeSpan.FromMilliseconds(300); SonosSync.PollPlaying = SonosSync.PollIdle = TimeSpan.FromMilliseconds(400);
        SonosSync.ConnectGuard = TimeSpan.FromSeconds(8); SonosSync.RewriteAfter = TimeSpan.FromMilliseconds(800);
        AirPlaySpeakers.WatchEvery = TimeSpan.FromSeconds(1);
        var f = await ServerFixture.StartAsync(); var admin = f.As(f.Token(Role.Admin));
        int port = AirPlayRejoinTests.FreePort(); var raop = new AirPlayRejoinTests.FakeRaop(port);
        try
        {
            var add = await admin.PostAsJsonAsync("/api/v1/airplay/setup/add", new { key = "kitchen", endpoint = "127.0.0.1:" + port });
            Assert.True(add.IsSuccessStatusCode, await add.Content.ReadAsStringAsync());
            var outs = f.Server.S.AirPlayOut!; var o = outs.Get("kitchen")!;
            var zid = f.Server.S.Zones.Zones().First(z => z.PlayerId == "airplay:kitchen").Id;
            double Card() => f.Server.S.Zones.Zones().First(z => z.Id == zid).Volume;
            await admin.PatchAsJsonAsync("/api/v1/zones/" + zid, new { volume = 21 });
            Assert.True(await AirPlayRejoinTests.WaitFor(() => son.Volume == 21, 6000), "saved volume not written (" + son.Volume + ")");

            // dropout, then the speaker returns; the new session leaves the Sonos loud
            raop.Dispose(); AirPlayRejoinTests.MarkDead(o);
            raop = new AirPlayRejoinTests.FakeRaop(port);
            Assert.True(await AirPlayRejoinTests.WaitFor(() => outs.Get("kitchen") is { } n && !ReferenceEquals(n, o), 20000), "did not reconnect");
            son.Volume = 100;
            await Task.Delay(4000);
            Assert.Equal(21, Math.Round(Card()));                       // the loud speaker level was not adopted
            Assert.True(await AirPlayRejoinTests.WaitFor(() => son.Volume == 21, 6000), "saved volume was not written back (" + son.Volume + ")");
            Assert.Equal(21, Math.Round(Card()));

            // after the settling window a real change on the speaker is still saved
            await Task.Delay(6000);
            son.Volume = 30;
            Assert.True(await AirPlayRejoinTests.WaitFor(() => Math.Round(Card()) == 30, 8000), "a speaker change after the window was not saved (" + Card() + ")");
        }
        finally { raop.Dispose(); son.Dispose(); await f.DisposeAsync(); SonosSync.ConnectGuard = oldGuard; SonosSync.RewriteAfter = oldRewrite; }
    }
}
