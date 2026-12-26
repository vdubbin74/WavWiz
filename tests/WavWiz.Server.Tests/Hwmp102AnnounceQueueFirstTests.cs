using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using WavWiz.Server.Announce;
using WavWiz.Server.Api;
namespace WavWiz.Server.Tests;

/// <summary>HWMP-102: Announce / hold-to-talk under queue-first playback. Speakers listen to the queue they are checked onto ("default", "q:&lt;id&gt;", "jukebox"),
/// not to their zone's old playback group, so announcing to a zone ("g:&lt;id&gt;", or the old playbackId "default" Premium used to send) found an empty group and
/// answered "No speaker is playing in that zone" - or announced to the Main Queue instead of that zone.</summary>
public class Hwmp102AnnounceQueueFirstTests
{
    private static async Task<long> MakeZone(HttpClient admin, string name, params long[] devs)
        => (await (await admin.PostAsJsonAsync("/api/v1/groups", new { name, deviceIds = devs })).Json()).GetProperty("id").GetInt64();
    private static Uri Ws(ServerFixture f, string path) => new(f.Base.Replace("http", "ws") + path);
    private static async Task<JsonElement> Recv(ClientWebSocket ws)
    {
        var buf = new byte[4096]; using var to = new CancellationTokenSource(5000);
        var r = await ws.ReceiveAsync(buf, to.Token); return JsonDocument.Parse(Encoding.UTF8.GetString(buf, 0, r.Count)).RootElement.Clone();
    }
    private static async Task<ClientWebSocket> Talk(ServerFixture f, string q)
    {
        var ws = new ClientWebSocket(); ws.Options.SetRequestHeader("Authorization", "Bearer " + f.Token(Role.Control, "Dad"));
        await ws.ConnectAsync(Ws(f, "/ws/announce" + q), CancellationToken.None); return ws;
    }
    private static byte[] Pcm16Tone(int n, double f = 500, double amp = 0.5)
    { var b = new byte[n * 2]; for (int i = 0; i < n; i++) { short s = (short)(amp * 32767 * Math.Sin(2 * Math.PI * f * i / 48000)); b[i * 2] = (byte)s; b[i * 2 + 1] = (byte)(s >> 8); } return b; }
    private static async Task Until(Func<bool> ok, string why, int ms = 8000) { var sw = System.Diagnostics.Stopwatch.StartNew(); while (!ok() && sw.ElapsedMilliseconds < ms) await Task.Delay(50); Assert.True(ok(), why); }

    /// <summary>Starts an announcement to <paramref name="q"/>, returns the server's first answer, and ends it again.</summary>
    private static async Task<JsonElement> Begin(ServerFixture f, string q, bool sendVoice = false)
    {
        var ws = await Talk(f, q);
        var first = await Recv(ws);
        if (first.GetProperty("type").GetString() == "ready" && sendVoice)
            for (int i = 0; i < 40; i++) { await ws.SendAsync(Pcm16Tone(960), WebSocketMessageType.Binary, true, CancellationToken.None); await Task.Delay(20); }
        try { await ws.SendAsync(Encoding.UTF8.GetBytes("end"), WebSocketMessageType.Text, true, CancellationToken.None); } catch { }
        ws.Abort();
        await Until(() => f.Server.S.Registry.Live().All(c => !c.Announcing), "the announcement did not finish", 15000);
        await Task.Delay(200);
        return first;
    }
    private static string Type(JsonElement e) => e.GetProperty("type").GetString()!;

    [Fact]
    public async Task Announcing_to_a_zone_a_queue_or_everywhere_finds_the_speakers_checked_onto_their_queues()
    {
        await using var f = await ServerFixture.StartAsync();
        var admin = f.As(f.Token(Role.Admin));
        await using var b = await FakePc.StartAsync(f, "pc-b1", "PCBOXV3D");
        await using var k = await FakePc.StartAsync(f, "pc-k1", "Kitchen Sonos");
        await b.WaitConnected(); await k.WaitConnected();
        for (int i = 0; i < 100 && f.Server.S.Zones.Zones().Count < 2; i++) await Task.Delay(50);
        var devs = (await admin.GetJson("/api/v1/zones")).EnumerateArray().ToDictionary(z => z.GetProperty("playerId").GetString()!, z => z.GetProperty("id").GetInt64());
        long basement = await MakeZone(admin, "Basement", devs["pc-b1"]);
        long kitchen = await MakeZone(admin, "Kitchen", devs["pc-k1"]);
        var reg = f.Server.S.Registry;

        // Basement plays its own queue, Kitchen plays the Main Queue (both idle / stopped, but connected and checked on)
        var cr = await admin.PostAsJsonAsync("/api/v1/queues", new { name = "Rock", zoneIds = new[] { basement } }); cr.EnsureSuccessStatusCode();
        var q2 = (await cr.Json()).GetProperty("queue").GetProperty("id").GetString()!;
        (await admin.PostAsJsonAsync("/api/v1/queues/default/zone", new { zoneId = kitchen, assigned = true })).EnsureSuccessStatusCode();
        await Until(() => reg.GroupOf("pc-b1") == q2 && reg.GroupOf("pc-k1") == "default" && reg.Get(q2)!.Subscribers().Count == 1 && f.Server.S.Conductor.Subscribers().Count == 1, "queue routing");

        // zone on a non-default queue: used to be "No speaker is playing in that zone" whenever the Main Queue was empty
        Assert.Equal("ready", Type(await Begin(f, $"?zone=g:{basement}")));
        Assert.Equal("ready", Type(await Begin(f, $"?zone=g:{kitchen}")));
        Assert.Equal("ready", Type(await Begin(f, "?zone=" + q2)));            // a queue
        Assert.Equal("ready", Type(await Begin(f, "?zone=default")));         // the Main Queue
        Assert.Equal("ready", Type(await Begin(f, "?zone=everywhere")));
        Assert.Equal("ready", Type(await Begin(f, "")));

        // targets: the zone resolves to the queue its speakers listen to, not to its old playback group
        Assert.Equal(new[] { q2 }, f.Server.S.Announce!.Targets("g:" + basement).Select(c => c.GroupId).ToArray());
        Assert.Equal(new[] { "default" }, f.Server.S.Announce!.Targets("g:" + kitchen).Select(c => c.GroupId).ToArray());

        // the voice really reaches the Basement speaker on its own queue
        float before = b.MaxPeak;
        Assert.Equal("ready", Type(await Begin(f, $"?zone=g:{basement}&chime=0", sendVoice: true)));
        await Until(() => b.MaxPeak > before + 0.01f, "the Basement speaker never played the announcement");

        // both zones on the other queue, Main Queue empty: every zone / everywhere / no zone still finds them
        (await admin.PostAsJsonAsync($"/api/v1/queues/{q2}/zone", new { zoneId = kitchen, assigned = true })).EnsureSuccessStatusCode();
        await Until(() => reg.GroupOf("pc-k1") == q2 && f.Server.S.Conductor.Subscribers().Count == 0, "kitchen moved");
        Assert.Equal("ready", Type(await Begin(f, $"?zone=g:{basement}")));
        Assert.Equal("ready", Type(await Begin(f, $"?zone=g:{kitchen}")));
        Assert.Equal("ready", Type(await Begin(f, "?zone=everywhere")));
        Assert.Equal("ready", Type(await Begin(f, "")));
        var none = await Begin(f, "?zone=default");                              // the Main Queue itself has nobody: still refused
        Assert.Equal("error", Type(none)); Assert.Equal(AnnounceService.NoSpeakersText, none.GetProperty("message").GetString());

        // unknown targets are still refused
        var bad = await Begin(f, "?zone=g:999");
        Assert.Equal("error", Type(bad)); Assert.Equal("no such zone", bad.GetProperty("message").GetString());
    }

    [Fact]
    public async Task A_zone_whose_speakers_are_on_no_queue_is_still_told_there_is_no_speaker()
    {
        await using var f = await ServerFixture.StartAsync();
        var admin = f.As(f.Token(Role.Admin));
        await using var b = await FakePc.StartAsync(f, "pc-b1", "PCBOXV3D"); await b.WaitConnected();
        for (int i = 0; i < 100 && f.Server.S.Zones.Zones().Count < 1; i++) await Task.Delay(50);
        var dev = (await admin.GetJson("/api/v1/zones")).EnumerateArray().First().GetProperty("id").GetInt64();
        long basement = await MakeZone(admin, "Basement", dev);
        (await admin.PostAsJsonAsync("/api/v1/queues/default/zone", new { zoneId = basement, assigned = false })).EnsureSuccessStatusCode();
        await Until(() => f.Server.S.Registry.IsSilent("pc-b1"), "unchecked speaker is silent");
        var e = await Begin(f, $"?zone=g:{basement}");
        Assert.Equal("error", Type(e)); Assert.Equal(AnnounceService.NoSpeakersText, e.GetProperty("message").GetString());
    }
}
