using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using WavWiz.Server.AirPlay;
using Xunit;
namespace WavWiz.Server.Tests;

/// <summary>Premium 0.1.8. Jukebox Stop puts back what the chosen zone had before Start (queue, song, position, playing / paused / stopped).
/// Modern / Retro CD is saved in the Jukebox config and shows on the board the big screen reads.</summary>
public class Premium018JukeboxTests
{
    static string Wav(string dir, string name, int seconds)
    {
        int rate = 44100, n = rate * seconds; var path = Path.Combine(dir, name + ".wav");
        using var w = new BinaryWriter(File.Create(path));
        w.Write("RIFF"u8); w.Write(36 + n * 4); w.Write("WAVE"u8); w.Write("fmt "u8); w.Write(16); w.Write((short)1); w.Write((short)2); w.Write(rate); w.Write(rate * 4); w.Write((short)4); w.Write((short)16);
        w.Write("data"u8); w.Write(n * 4); for (int i = 0; i < n; i++) { short v = (short)(3000 * Math.Sin(2 * Math.PI * 440 * i / rate)); w.Write(v); w.Write(v); }
        return path;
    }
    static long Track(Db db, string path, string t) => db.Insert("INSERT INTO track(path,root_id,size,mtime,title,artist,album_artist,album,duration_ms,genre,year,added_at,search) VALUES($p,1,1,1,$t,'A','A','Al',60000,'g',2000,$d,$t)",
        ("$p", path), ("$t", t), ("$d", DateTimeOffset.UtcNow.ToString("O")));
    static async Task<JsonElement> Now(HttpClient c, string zone) => (await c.GetJson("/api/v1/stream?zoneId=" + zone)).GetProperty("now");
    static async Task<string[]> Queue(HttpClient c, string zone) => (await c.GetJson("/api/v1/stream?zoneId=" + zone)).GetProperty("queue").GetProperty("items").EnumerateArray().Select(x => x.GetProperty("title").GetString()!).ToArray();

    async Task<(ServerFixture f, HttpClient admin, string zone, long guest)> Setup(string dir)
    {
        var f = await ServerFixture.StartAsync(); var admin = f.As(f.Token(Role.Admin)); var s = f.Server.S;
        var pc = await FakePc.StartAsync(f, "pc-a", "PCBOXV2"); await pc.WaitConnected();
        var bath = (await (await admin.PostAsJsonAsync("/api/v1/groups", new { name = "Bathroom", own = true })).Json()).GetProperty("id").GetInt64();
        var ids = new[] { Track(s.Db, Wav(dir, "a", 60), "Before one"), Track(s.Db, Wav(dir, "b", 60), "Before two"), Track(s.Db, Wav(dir, "c", 60), "Before three") };
        var guest = Track(s.Db, Wav(dir, "g", 60), "Guest song");
        var r = await admin.PostAsJsonAsync("/api/v1/stream/play?zoneId=g:" + bath, new { ids, index = 1 });
        Assert.True(r.IsSuccessStatusCode, await r.Content.ReadAsStringAsync());
        return (f, admin, "g:" + bath, guest);
    }

    [Fact]
    public async Task Stop_puts_back_the_paused_song_at_its_position()
    {
        var dir = Directory.CreateTempSubdirectory("ww018").FullName;
        var (f, admin, zone, guest) = await Setup(dir); await using var _f = f;
        await admin.PostAsJsonAsync("/api/v1/stream/seek?zoneId=" + zone, new { ms = 20000 });
        await admin.PostAsJsonAsync("/api/v1/stream/pause?zoneId=" + zone, new { });
        Assert.True(await AirPlayRejoinTests.WaitFor(() => Now(admin, zone).Result.GetProperty("state").GetString() == "paused", 5000));
        var before = await Now(admin, zone); long pos = before.GetProperty("positionMs").GetInt64();
        Assert.Equal("Before two", before.GetProperty("item").GetProperty("title").GetString());

        Assert.Equal(HttpStatusCode.OK, (await admin.PostAsJsonAsync("/api/v1/jukebox/start", new { zoneId = zone })).StatusCode);
        Assert.Null(f.Server.S.Jukebox.Add("guest-aaaa-1", "Sam", guest));
        // HWMP-132: the Jukebox plays guests' songs in its own conductor (the zone's speakers are routed there); the zone's own queue is left paused as it was
        Assert.True(await AirPlayRejoinTests.WaitFor(() => Now(admin, "jukebox").Result.GetProperty("item").ValueKind == JsonValueKind.Object && Now(admin, "jukebox").Result.GetProperty("item").GetProperty("title").GetString() == "Guest song", 8000), "guest song did not play");
        Assert.Equal("paused", (await Now(admin, zone)).GetProperty("state").GetString());

        Assert.Equal(HttpStatusCode.OK, (await admin.PostAsJsonAsync("/api/v1/jukebox/stop", new { })).StatusCode);
        Assert.Equal(new[] { "Before one", "Before two", "Before three" }, await Queue(admin, zone));
        var after = await Now(admin, zone);
        Assert.Equal("Before two", after.GetProperty("item").GetProperty("title").GetString());
        Assert.Equal("paused", after.GetProperty("state").GetString());
        Assert.InRange(after.GetProperty("positionMs").GetInt64(), pos - 1500, pos + 1500);
    }

    [Fact]
    public async Task Stop_puts_back_a_playing_song_and_keeps_playing_and_an_idle_zone_stops()
    {
        var dir = Directory.CreateTempSubdirectory("ww018").FullName;
        var (f, admin, zone, guest) = await Setup(dir); await using var _f = f;
        Assert.True(await AirPlayRejoinTests.WaitFor(() => Now(admin, zone).Result.GetProperty("state").GetString() == "playing", 8000), "zone did not start playing");
        await admin.PostAsJsonAsync("/api/v1/jukebox/start", new { zoneId = zone });
        Assert.Null(f.Server.S.Jukebox.Add("guest-aaaa-1", "Sam", guest));
        await admin.PostAsJsonAsync("/api/v1/jukebox/stop", new { });
        var after = await Now(admin, zone);
        Assert.Equal(new[] { "Before one", "Before two", "Before three" }, await Queue(admin, zone));
        Assert.Equal("Before two", after.GetProperty("item").GetProperty("title").GetString());
        Assert.Equal("playing", after.GetProperty("state").GetString());

        // idle zone: stopped, with its queue kept, stays stopped after the Jukebox
        await admin.PostAsJsonAsync("/api/v1/stream/stop?zoneId=" + zone, new { });
        await admin.PostAsJsonAsync("/api/v1/jukebox/start", new { zoneId = zone });
        Assert.Null(f.Server.S.Jukebox.Add("guest-aaaa-2", "Sam", guest));
        await admin.PostAsJsonAsync("/api/v1/jukebox/stop", new { });
        Assert.Equal(new[] { "Before one", "Before two", "Before three" }, await Queue(admin, zone));
        Assert.NotEqual("playing", (await Now(admin, zone)).GetProperty("state").GetString());
    }

    [Fact]
    public async Task Modern_or_Retro_is_saved_and_reaches_the_big_screen_board()
    {
        await using var f = await ServerFixture.StartAsync(); var admin = f.As(f.Token(Role.Admin));
        Assert.Equal(HttpStatusCode.OK, (await admin.PutAsJsonAsync("/api/v1/jukebox/config", new { style = "retro" })).StatusCode);
        Assert.Equal("retro", (await admin.GetJson("/api/v1/jukebox/config")).GetProperty("style").GetString());
        Assert.Equal("retro", (await admin.GetJson("/api/v1/jukebox")).GetProperty("style").GetString());
        await admin.PostAsJsonAsync("/api/v1/jukebox/start", new { });
        var code = (await admin.GetJson("/api/v1/jukebox")).GetProperty("code").GetString();
        Assert.Equal("retro", (await admin.GetJson("/api/v1/jukebox/board")).GetProperty("style").GetString());
        var anon = admin;
        Assert.Equal("retro", (await anon.GetJson("/api/v1/jukebox/guest/board?j=" + code)).GetProperty("style").GetString());
        await admin.PutAsJsonAsync("/api/v1/jukebox/config", new { style = "modern" });
        Assert.Equal("modern", (await anon.GetJson("/api/v1/jukebox/guest/board?j=" + code)).GetProperty("style").GetString());
    }
}
