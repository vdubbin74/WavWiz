using System.Net;
using System.Text.Json;
using WavWiz.Server;
namespace WavWiz.Server.Tests;

/// <summary>Premium, Dec 16 2026 (Trevor: "I don't think I want jukebox to be a zone at all anymore"): Start Jukebox with zoneId "g:&lt;zone&gt;"
/// plays guests' songs in that normal zone until Stop, without borrowing speakers into a Jukebox zone. A start without zoneId (classic / TV)
/// still borrows. Old Jukebox zone settings in an existing database are read and ignored.</summary>
public class PremiumJukeboxZonePickTests
{
    static long Track(Db db, string t) => db.Insert("INSERT INTO track(path,root_id,size,mtime,title,artist,album_artist,album,duration_ms,genre,year,added_at,search) VALUES($p,1,1,1,$t,'A','A','Al',200000,'g',2000,$d,$t)",
        ("$p", "/m/" + Guid.NewGuid() + ".flac"), ("$t", t), ("$d", DateTimeOffset.UtcNow.ToString("O")));
    static async Task<string[]> Queue(HttpClient c, string zone) => (await c.GetJson("/api/v1/stream?zoneId=" + zone)).GetProperty("queue").GetProperty("items").EnumerateArray().Select(x => x.GetProperty("title").GetString()!).ToArray();

    [Fact]
    public async Task Start_on_a_chosen_zone_sends_guest_songs_there_and_borrows_no_speakers()
    {
        await using var f = await ServerFixture.StartAsync(); var admin = f.As(f.Token(Role.Admin)); var s = f.Server.S;
        var a = await FakePc.StartAsync(f, "pc-a", "PCBOXV2"); await using var _a = a; await a.WaitConnected();
        var kitchen = (await (await admin.PostAsJsonAsync("/api/v1/groups", new { name = "Kitchen", own = true })).Json()).GetProperty("id").GetInt64();
        var basement = (await (await admin.PostAsJsonAsync("/api/v1/groups", new { name = "Basement", own = true })).Json()).GetProperty("id").GetInt64();
        var t1 = Track(s.Db, "Guest song");
        // old Jukebox zone settings from an earlier install: read, ignored, never an error
        s.Db.SetSetting("jukebox.devices", "[]");
        Assert.Equal(HttpStatusCode.OK, (await admin.PutAsJsonAsync("/api/v1/jukebox/config", new { defaultSpeakers = new[] { 999 }, zoneOn = true })).StatusCode);

        Assert.Equal(HttpStatusCode.NotFound, (await admin.PostAsJsonAsync("/api/v1/jukebox/start", new { zoneId = "g:987654" })).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await admin.PostAsJsonAsync("/api/v1/jukebox/start", new { zoneId = "jukebox" })).StatusCode);
        Assert.False(s.Jukebox.Running);

        var st = await (await admin.PostAsJsonAsync("/api/v1/jukebox/start", new { zoneId = "g:" + basement })).Json();
        Assert.Equal("g:" + basement, st.GetProperty("zoneKey").GetString());
        var j = await admin.GetJson("/api/v1/jukebox"); Assert.True(j.GetProperty("running").GetBoolean()); Assert.Equal("g:" + basement, j.GetProperty("zoneKey").GetString());
        // HWMP-132: an older caller that sends only zoneId still works, but the zone's speakers now play the Jukebox's own conductor
        var z = await admin.GetJson("/api/v1/jukebox/zone"); Assert.Equal("jukebox", z.GetProperty("playZone").GetString());
        Assert.False(z.GetProperty("own").GetBoolean());   // no Jukebox zone of its own
        Assert.NotEqual("jukebox", s.Registry.GroupOf("pc-a"));

        Assert.Null(s.Jukebox.Add("guest-aaaa-1", "Sam", t1));
        Assert.Contains("Guest song", await Queue(admin, "jukebox"));   // HWMP-132: guests' songs go into the Jukebox's own conductor
        Assert.DoesNotContain("Guest song", await Queue(admin, "g:" + kitchen));
        Assert.Equal("Guest song", (await admin.GetJson("/api/v1/jukebox/board")).GetProperty("now").GetProperty("title").GetString());

        Assert.Equal(HttpStatusCode.OK, (await admin.PostAsJsonAsync("/api/v1/jukebox/stop", new { })).StatusCode);
        j = await admin.GetJson("/api/v1/jukebox"); Assert.False(j.GetProperty("running").GetBoolean()); Assert.Equal(JsonValueKind.Null, j.GetProperty("zoneKey").ValueKind);
        Assert.Equal(JsonValueKind.Null, (await admin.GetJson("/api/v1/jukebox/zone")).GetProperty("playZone").ValueKind);
    }

    [Fact]
    public async Task Classic_start_without_a_zone_still_borrows_the_picked_speakers()
    {
        await using var f = await ServerFixture.StartAsync(); var admin = f.As(f.Token(Role.Admin));
        var a = await FakePc.StartAsync(f, "pc-a", "PCBOXV2"); await using var _a = a; await a.WaitConnected(); for (int i = 0; i < 100 && f.Server.S.Zones.Zones().Count < 1; i++) await Task.Delay(50);
        var id = (await admin.GetJson("/api/v1/zones")).EnumerateArray().First(x => x.GetProperty("playerId").GetString() == "pc-a").GetProperty("id").GetInt64();
        await admin.PutAsJsonAsync("/api/v1/jukebox/config", new { zoneOn = true });
        var st = await (await admin.PostAsJsonAsync("/api/v1/jukebox/start", new { deviceIds = new[] { id } })).Json();
        Assert.Equal(JsonValueKind.Null, st.GetProperty("zoneKey").ValueKind);
        Assert.Equal("jukebox", f.Server.S.Registry.GroupOf("pc-a"));
        await admin.PostAsJsonAsync("/api/v1/jukebox/stop", new { });
        Assert.NotEqual("jukebox", f.Server.S.Registry.GroupOf("pc-a"));
    }
}
