using System.Net;
using System.Text.Json;
using WavWiz.Server.Playback;
using WavWiz.Server.Zones;
namespace WavWiz.Server.Tests;

/// <summary>Premium r5 (Trevor: no audio at all on the first Premium build). On a fresh install the first WavWiz Player speaker lands in an
/// "Everywhere" zone, so pressing Play after adding music is heard right away: audio frames reach the player end to end.</summary>
public class PremiumFirstSoundTests
{
    static async Task Until(Func<bool> ok, string what) { for (int i = 0; i < 100 && !ok(); i++) await Task.Delay(50); Assert.True(ok(), what); }

    [Fact]
    public async Task Fresh_install_first_player_gets_a_zone_and_plays_audio_end_to_end()
    {
        await using var f = await ServerFixture.StartAsync(); var admin = f.As(f.Token(Role.Admin)); var S = f.Server.S; var reg = S.Registry;
        S.Db.DeleteSetting(ZoneManager.FirstZoneKey);                       // the fixture turns this off for the classic zone tests
        Assert.Equal(0, Convert.ToInt32(S.Db.Scalar("SELECT COUNT(*) FROM zone_group")));
        await using var a = await FakePc.StartAsync(f, "pc-server", "PCBOXV2"); await a.WaitConnected(); await Until(() => S.Zones.Zones().Count == 1, "first speaker");
        var groups = (await admin.GetJson("/api/v1/groups")).EnumerateArray().ToList();
        Assert.Single(groups); Assert.Equal(ZoneManager.EverywhereName, groups[0].GetProperty("name").GetString());
        Assert.False(reg.IsSilent("pc-server"));
        // a second speaker waits in Unassigned as before (only the very first one is placed)
        await using var b = await FakePc.StartAsync(f, "pc-b", "Kitchen"); await b.WaitConnected(); await Until(() => S.Zones.Zones().Count == 2, "second speaker");
        Assert.True(reg.IsSilent("pc-b")); Assert.Single((await admin.GetJson("/api/v1/groups")).EnumerateArray());
        // music folder with a song, then Play: the player receives audio
        long tid = await E2ETests.AddClickTrack(f, admin, 20); long mark = reg.Clock.NowUs;
        Assert.Equal(HttpStatusCode.OK, (await admin.PostAsJsonAsync("/api/v1/stream/play", new { kind = "tracks", ids = new[] { tid } })).StatusCode);
        for (int i = 0; i < 100 && a.Clicks(mark).Count < 4; i++) await Task.Delay(100);
        Assert.True(a.Clicks(mark).Count >= 4, "the first speaker plays the song");
        Assert.Empty(b.Clicks(mark));
        // runs once: deleting the zone does not bring it back on the next connect
        Assert.Equal("skipped", S.Zones.AutoFirstZone("pc-c", false));
    }

    [Fact]
    public async Task No_auto_zone_when_zones_already_exist_or_for_a_browser_tab()
    {
        await using var f = await ServerFixture.StartAsync(); var S = f.Server.S;
        S.Db.DeleteSetting(ZoneManager.FirstZoneKey);
        Assert.Equal("skipped", S.Zones.AutoFirstZone("web-1", true));
        S.Zones.CreateGroup("Living room", Array.Empty<long>());
        Assert.Equal("kept", S.Zones.AutoFirstZone("pc-x", false));
        Assert.Single(S.Zones.Groups());
    }
}
