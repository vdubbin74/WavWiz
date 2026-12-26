using System.Text.Json;
using WavWiz.Server.Api;
namespace WavWiz.Server.Tests;

/// <summary>Dec 16 2026 (Trevor, iPhone lock screen next / previous): /stream/next and /stream/prev on a radio station step through My stations, exactly like the
/// Sonos speaker buttons (shared Features.RadioStations.StepStation); songs keep the normal queue Next / Prev.</summary>
public class RadioStreamSkipTests
{
    static long Station(ServerFixture f, string name, string url = "http://127.0.0.1:9/stream") =>
        f.Server.S.Db.Insert("INSERT INTO radio_station(name,url) VALUES($n,$u)", ("$n", name), ("$u", url));
    static long? NowRef(ServerFixture f) => f.Server.S.Conductor.Now().Item?.RefId;
    static string? NowKind(ServerFixture f) => f.Server.S.Conductor.Now().Item?.Kind;

    [Fact]
    public async Task Next_and_prev_on_radio_step_through_My_stations_in_the_saved_order_and_wrap()
    {
        await using var f = await ServerFixture.StartAsync(); var a = f.As(f.Token(Role.Admin));
        long alpha = Station(f, "Alpha FM"), bravo = Station(f, "Bravo FM"), charlie = Station(f, "Charlie FM");
        // My stations order differs from A-Z: Charlie, Alpha, Bravo
        (await a.PutAsJsonAsync("/api/v1/radio/order", new { order = new[] { charlie, alpha, bravo } })).EnsureSuccessStatusCode();
        (await a.PostAsJsonAsync("/api/v1/stream/play", new { kind = "radio", id = charlie })).EnsureSuccessStatusCode();
        Assert.Equal("radio", NowKind(f)); Assert.Equal(charlie, NowRef(f));

        var seen = new List<long?>();
        for (int i = 0; i < 4; i++) { (await a.PostAsJsonAsync("/api/v1/stream/next", new { })).EnsureSuccessStatusCode(); seen.Add(NowRef(f)); }
        Assert.Equal(new long?[] { alpha, bravo, charlie, alpha }, seen);   // wraps after the last station

        seen.Clear();
        for (int i = 0; i < 3; i++) { (await a.PostAsJsonAsync("/api/v1/stream/prev", new { })).EnsureSuccessStatusCode(); seen.Add(NowRef(f)); }
        Assert.Equal(new long?[] { charlie, bravo, alpha }, seen);          // previous wraps backwards too
        Assert.Equal("radio", NowKind(f));
    }

    [Fact]
    public async Task Next_on_radio_matches_the_shared_helper_used_by_the_Sonos_buttons()
    {
        await using var f = await ServerFixture.StartAsync(); var a = f.As(f.Token(Role.Admin)); var S = f.Server.S;
        long s1 = Station(f, "One"), s2 = Station(f, "Two"), s3 = Station(f, "Three");
        (await a.PutAsJsonAsync("/api/v1/radio/order", new { order = new[] { s2, s3, s1 } })).EnsureSuccessStatusCode();
        (await a.PostAsJsonAsync("/api/v1/stream/play", new { kind = "radio", id = s2 })).EnsureSuccessStatusCode();
        (await a.PostAsJsonAsync("/api/v1/stream/next", new { })).EnsureSuccessStatusCode();
        var viaApi = NowRef(f);
        (await a.PostAsJsonAsync("/api/v1/stream/play", new { kind = "radio", id = s2 })).EnsureSuccessStatusCode();
        Assert.True(Features.RadioStations.StepStation(S.Db, S.Conductor, 1));
        Assert.Equal(s3, viaApi); Assert.Equal(viaApi, NowRef(f));
    }

    [Fact]
    public async Task A_single_saved_station_stays_put_and_songs_still_use_the_queue()
    {
        await using var f = await ServerFixture.StartAsync(); var a = f.As(f.Token(Role.Admin)); var S = f.Server.S;
        long only = Station(f, "Only FM");
        (await a.PostAsJsonAsync("/api/v1/stream/play", new { kind = "radio", id = only })).EnsureSuccessStatusCode();
        (await a.PostAsJsonAsync("/api/v1/stream/next", new { })).EnsureSuccessStatusCode();
        Assert.Equal("radio", NowKind(f)); Assert.Equal(only, NowRef(f));

        long t1 = KeepPlayingTests.Track(S.Db, "A", "X", "G"), t2 = KeepPlayingTests.Track(S.Db, "B", "X", "G"), t3 = KeepPlayingTests.Track(S.Db, "C", "X", "G");
        (await a.PostAsJsonAsync("/api/v1/stream/play", new { kind = "tracks", ids = new[] { t1, t2, t3 }, index = 0 })).EnsureSuccessStatusCode();
        Assert.Equal(t1, NowRef(f));
        (await a.PostAsJsonAsync("/api/v1/stream/next", new { })).EnsureSuccessStatusCode(); Assert.Equal(t2, NowRef(f));
        (await a.PostAsJsonAsync("/api/v1/stream/next", new { })).EnsureSuccessStatusCode(); Assert.Equal(t3, NowRef(f));
        S.Conductor.Seek(5000);
        (await a.PostAsJsonAsync("/api/v1/stream/prev", new { })).EnsureSuccessStatusCode();
        Assert.Equal("track", NowKind(f) ?? "track"); Assert.NotEqual("radio", NowKind(f));
        Assert.Contains(NowRef(f), new long?[] { t2, t3 });   // Prev on a song: restart / previous song, never a station
    }
}
