using System.Net;
using System.Text.Json;
namespace WavWiz.Server.Tests;

/// <summary>HWMP-133 (Trevor, Dec 21 2026: after stopping the PC loopback input, the zone still showed the previous radio station,
/// but pressing Play said "no tracks given"). The Play button on a stopped queue sends a bare POST /stream/play {}.
/// With something still in the queue that now restarts it; an empty queue still answers "no tracks given".</summary>
public class Hwmp133PlayAfterLoopbackTests
{
    [Fact]
    public async Task Bare_play_after_a_live_input_ends_restarts_the_radio_station_left_in_the_queue()
    {
        await using var f = await ServerFixture.StartAsync(); var a = f.As(f.Token(Role.Admin)); var cd = f.Server.S.Conductor;
        long st = f.Server.S.Db.Insert("INSERT INTO radio_station(name,url) VALUES($n,$u)", ("$n", "Lofi 24/7"), ("$u", "http://127.0.0.1:9/stream"));
        (await a.PostAsJsonAsync("/api/v1/stream/play", new { kind = "radio", id = st })).EnsureSuccessStatusCode();
        Assert.Equal("radio", cd.Now().Item?.Kind);

        // loopback input takes over, then stops: the previous queue (the radio station) comes back stopped
        cd.RegisterFeed("input", new WavWiz.Server.Media.LiveFeed { TargetMs = 100 }, "input:test");
        cd.BeginLive("input", "PC loopback", "", "Audio input", key: "input:test");
        cd.EndLive("input", "input:test");
        Assert.Single(cd.Queue()); Assert.Equal("radio", cd.Queue()[0].Kind); Assert.Equal(st, cd.Queue()[0].RefId);
        Assert.Equal("stopped", cd.Now().State);

        var r = await a.PostAsJsonAsync("/api/v1/stream/play", new { });
        Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        var j = JsonDocument.Parse(await r.Content.ReadAsStringAsync()).RootElement;
        Assert.True(j.GetProperty("resumed").GetBoolean());
        Assert.Equal("radio", cd.Now().Item?.Kind); Assert.Equal(st, cd.Now().Item?.RefId);
        Assert.Equal("playing", cd.Now().State);
    }

    [Fact]
    public async Task Bare_play_on_an_empty_queue_still_says_no_tracks_given()
    {
        await using var f = await ServerFixture.StartAsync(); var a = f.As(f.Token(Role.Admin));
        var r = await a.PostAsJsonAsync("/api/v1/stream/play", new { });
        Assert.Equal(HttpStatusCode.BadRequest, r.StatusCode);
        Assert.Contains("no tracks given", await r.Content.ReadAsStringAsync());
    }
}
