using System.Net;
using System.Net.Http.Json;
using WavWiz.Server.Playback;
using WavWiz.Server.Receivers;
namespace WavWiz.Server.Tests;

/// <summary>HWMP-162: a phone AirPlays to "WavWiz Premium – Everywhere". Under Queue-first the speakers listen to the queue they are checked
/// onto, so the AirPlay session must start by itself on that queue (not on the Main Queue conductor, which may be closed or have no speakers),
/// and when it ends the queue it took over plays again if it was playing before.</summary>
public class Hwmp162AirPlayActiveQueueTests
{
    private static async Task<long> MakeZone(HttpClient admin, string name, params long[] devs)
        => (await (await admin.PostAsJsonAsync("/api/v1/groups", new { name, deviceIds = devs })).Json()).GetProperty("id").GetInt64();

    private sealed class Rig : IAsyncDisposable
    {
        public ServerFixture F = null!; public HttpClient Admin = null!; public WavWiz.Server.Api.Services S => F.Server.S;
        public FakePc A = null!, B = null!; public Dictionary<string, long> Devs = new();
        public static async Task<Rig> Start()
        {
            var r = new Rig(); r.F = await ServerFixture.StartAsync(); r.Admin = r.F.As(r.F.Token(Role.Admin));
            r.A = await FakePc.StartAsync(r.F, "pc-a", "Kitchen"); r.B = await FakePc.StartAsync(r.F, "pc-b", "Bathroom");
            await r.A.WaitConnected(); await r.B.WaitConnected(); for (int i = 0; i < 100 && r.S.Zones.Zones().Count < 2; i++) await Task.Delay(50);
            r.Devs = (await r.Admin.GetJson("/api/v1/zones")).EnumerateArray().ToDictionary(z => z.GetProperty("playerId").GetString()!, z => z.GetProperty("id").GetInt64());
            return r;
        }
        public async Task<string> NewQueue(string name, params long[] devs)
            => (await (await Admin.PostAsJsonAsync("/api/v1/queues", new { name, deviceIds = devs })).Json()).GetProperty("queue").GetProperty("id").GetString()!;
        public string GroupOf(string player) => S.Registry.GroupOf(player);
        public Conductor Heard(string player) => S.Registry.Get(GroupOf(player))!;
        public async ValueTask DisposeAsync() { await A.DisposeAsync(); await B.DisposeAsync(); await F.DisposeAsync(); }
    }

    private static async Task<long[]> AddTracks(ServerFixture f, HttpClient admin, int n)
    {
        var ids = new List<long>(); for (int i = 0; i < n; i++) ids.Add(await E2ETests.AddClickTrack(f, admin)); return ids.ToArray();
    }
    private static async Task PlayQueue(HttpClient admin, string q, long[] tracks)
    {
        Assert.Equal(HttpStatusCode.OK, (await admin.PostAsJsonAsync($"/api/v1/queue/add?zoneId={q}", new { kind = "tracks", ids = tracks })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await admin.PostAsJsonAsync($"/api/v1/stream/jump?zoneId={q}", new { index = 0 })).StatusCode);
    }

    [Fact]
    public async Task House_airplay_starts_on_the_queue_the_speakers_are_on_when_main_queue_is_closed()
    {
        await using var r = await Rig.Start(); var S = r.S;
        var kz = await MakeZone(r.Admin, "Kitchen", r.Devs["pc-a"], r.Devs["pc-b"]);
        Assert.Equal(HttpStatusCode.OK, (await r.Admin.PostAsJsonAsync("/api/v1/queues/default/zone", new { zoneId = kz, assigned = true })).StatusCode);
        var q2 = await r.NewQueue("Living", r.Devs["pc-a"], r.Devs["pc-b"]);
        Assert.Equal(HttpStatusCode.OK, (await r.Admin.DeleteAsync("/api/v1/queues/default")).StatusCode);
        Assert.Equal(q2, r.GroupOf("pc-a")); Assert.Equal(q2, r.GroupOf("pc-b"));

        var hr = new AirPlayReceiver(S, null) { NoAudioAfterMs = 60000 }; S.AirPlay = hr;
        hr.OnLine("INIT 0 2 44100"); hr.Feed.WriteS16(new byte[17640], 44100);
        Assert.Equal("airplay", r.Heard("pc-a").Queue().FirstOrDefault()?.Kind);
        Assert.Equal(PlayState.Playing, r.Heard("pc-a").State);
        Assert.Equal("airplay", r.Heard("pc-b").Queue().FirstOrDefault()?.Kind);
        Assert.NotEqual("airplay", S.Registry.Default.Queue().FirstOrDefault()?.Kind);   // not on the closed Main Queue
        hr.OnLine("META " + Convert.ToBase64String(DmapBytes("Song", "Band")));
        Assert.Equal("Song", r.Heard("pc-a").Queue().First().Title);
        hr.OnLine("STOP");
        Assert.False(hr.InSession);
        Assert.Equal(q2, r.GroupOf("pc-a")); Assert.Equal(q2, r.GroupOf("pc-b"));
        Assert.DoesNotContain(S.Registry.Get(q2)!.Queue(), x => x.Kind == "airplay");
        hr.Dispose();
    }

    private static byte[] DmapBytes(string title, string artist)
    {
        byte[] Item(string tag, string v) { var b = System.Text.Encoding.UTF8.GetBytes(v); var o = new byte[8 + b.Length]; System.Text.Encoding.ASCII.GetBytes(tag).CopyTo(o, 0); System.Buffers.Binary.BinaryPrimitives.WriteUInt32BigEndian(o.AsSpan(4), (uint)b.Length); b.CopyTo(o, 8); return o; }
        return Item("minm", title).Concat(Item("asar", artist)).ToArray();
    }

    [Fact]
    public async Task House_airplay_on_main_queue_is_unchanged_and_the_playing_queue_resumes_where_it_was()
    {
        await using var r = await Rig.Start(); var S = r.S;
        var kz = await MakeZone(r.Admin, "Kitchen", r.Devs["pc-a"], r.Devs["pc-b"]);
        Assert.Equal(HttpStatusCode.OK, (await r.Admin.PostAsJsonAsync("/api/v1/queues/default/zone", new { zoneId = kz, assigned = true })).StatusCode);
        Assert.Equal(Conductor.DefaultGroupId, r.GroupOf("pc-a"));
        var tracks = await AddTracks(r.F, r.Admin, 2);
        await PlayQueue(r.Admin, "default", tracks);
        var dc = S.Registry.Default;
        for (int i = 0; i < 100 && dc.Now().PositionMs < 1500; i++) await Task.Delay(50);
        Assert.Equal(PlayState.Playing, dc.State); long pos = dc.Now().PositionMs; Assert.True(pos >= 1000, "pos " + pos);

        var hr = new AirPlayReceiver(S, null) { NoAudioAfterMs = 60000 }; S.AirPlay = hr;
        hr.OnLine("INIT 0 2 44100");
        Assert.Equal("airplay", dc.Queue().Single().Kind); Assert.Equal(PlayState.Playing, dc.State);
        Assert.Equal(Conductor.DefaultGroupId, r.GroupOf("pc-a"));
        await Task.Delay(700);
        hr.OnLine("STOP");
        Assert.Equal(2, dc.Queue().Count); Assert.Equal(PlayState.Playing, dc.State);          // was playing: plays again
        long back = dc.Now().PositionMs; Assert.True(back >= pos - 300 && back < pos + 1500, $"resumed at {back}, was {pos}");
        hr.Dispose();
    }

    [Fact]
    public async Task Paused_or_stopped_queue_comes_back_paused_or_stopped_after_airplay()
    {
        await using var r = await Rig.Start(); var S = r.S;
        var kz = await MakeZone(r.Admin, "Kitchen", r.Devs["pc-a"], r.Devs["pc-b"]);
        Assert.Equal(HttpStatusCode.OK, (await r.Admin.PostAsJsonAsync("/api/v1/queues/default/zone", new { zoneId = kz, assigned = true })).StatusCode);
        var q2 = await r.NewQueue("Living", r.Devs["pc-a"], r.Devs["pc-b"]);
        var tracks = await AddTracks(r.F, r.Admin, 2);
        await PlayQueue(r.Admin, q2, tracks);
        var qc = S.Registry.Get(q2)!;
        for (int i = 0; i < 100 && qc.Now().PositionMs < 1200; i++) await Task.Delay(50);
        Assert.Equal(HttpStatusCode.OK, (await r.Admin.PostAsJsonAsync($"/api/v1/stream/pause?zoneId={q2}", new { })).StatusCode);
        Assert.Equal(PlayState.Paused, qc.State); long paused = qc.Now().PositionMs;

        var hr = new AirPlayReceiver(S, null) { NoAudioAfterMs = 60000 }; S.AirPlay = hr;
        hr.OnLine("INIT 0 2 44100");
        Assert.Equal("airplay", r.Heard("pc-a").Queue().Single().Kind); Assert.Equal(q2, r.GroupOf("pc-a"));
        hr.OnLine("STOP");
        Assert.Equal(2, qc.Queue().Count); Assert.Equal(PlayState.Paused, qc.State);
        Assert.InRange(qc.Now().PositionMs, paused - 50, paused + 50);

        // stopped: stays stopped
        Assert.Equal(HttpStatusCode.OK, (await r.Admin.PostAsJsonAsync($"/api/v1/stream/stop?zoneId={q2}", new { })).StatusCode);
        Assert.Equal(PlayState.Stopped, qc.State);
        hr.OnLine("INIT 0 2 44100"); Assert.Equal("airplay", qc.Queue().Single().Kind);
        hr.OnLine("STOP");
        Assert.Equal(2, qc.Queue().Count); Assert.Equal(PlayState.Stopped, qc.State);
        hr.Dispose();
    }

    [Fact]
    public async Task Speakers_split_over_two_queues_all_hear_everywhere_and_go_back_afterwards()
    {
        await using var r = await Rig.Start(); var S = r.S;
        var kz = await MakeZone(r.Admin, "Kitchen", r.Devs["pc-a"], r.Devs["pc-b"]);
        Assert.Equal(HttpStatusCode.OK, (await r.Admin.PostAsJsonAsync("/api/v1/queues/default/zone", new { zoneId = kz, assigned = true })).StatusCode);
        // pc-a stays on Main Queue, pc-b goes to "Living"; tie on speaker count -> the playing queue wins
        var q2 = await r.NewQueue("Living", r.Devs["pc-b"]);
        Assert.Equal(Conductor.DefaultGroupId, r.GroupOf("pc-a")); Assert.Equal(q2, r.GroupOf("pc-b"));
        var tracks = await AddTracks(r.F, r.Admin, 1);
        await PlayQueue(r.Admin, q2, tracks);
        var qc = S.Registry.Get(q2)!;
        for (int i = 0; i < 100 && qc.State != PlayState.Playing; i++) await Task.Delay(50);

        var hr = new AirPlayReceiver(S, null) { NoAudioAfterMs = 60000 }; S.AirPlay = hr;
        hr.OnLine("INIT 0 2 44100");
        Assert.Equal(q2, r.GroupOf("pc-a")); Assert.Equal(q2, r.GroupOf("pc-b"));
        Assert.Equal("airplay", qc.Queue().Single().Kind);
        // saved checkboxes are untouched
        var st = S.Queues.State(); Assert.Contains(r.Devs["pc-a"], st.Queues.Single(q => q.Id == "default").DeviceIds);
        hr.OnLine("STOP");
        Assert.Equal(Conductor.DefaultGroupId, r.GroupOf("pc-a")); Assert.Equal(q2, r.GroupOf("pc-b"));
        Assert.Equal(PlayState.Playing, qc.State); Assert.Single(qc.Queue());                 // Living was playing: plays again
        hr.Dispose();
    }

    [Fact]
    public async Task Zone_airplay_name_reaches_its_zone_without_playing_to_other_speakers_on_the_same_queue()
    {
        await using var r = await Rig.Start(); var S = r.S;
        var kz = await MakeZone(r.Admin, "Kitchen", r.Devs["pc-a"]);
        await MakeZone(r.Admin, "Bathroom", r.Devs["pc-b"]);
        Assert.Equal(HttpStatusCode.OK, (await r.Admin.PostAsJsonAsync("/api/v1/queues/default/zone", new { zoneId = kz, assigned = true })).StatusCode);
        var q2 = await r.NewQueue("Living", r.Devs["pc-a"], r.Devs["pc-b"]);
        Assert.Equal(HttpStatusCode.OK, (await r.Admin.DeleteAsync("/api/v1/queues/default")).StatusCode);
        Assert.Equal(q2, r.GroupOf("pc-a"));

        var zr = new AirPlayReceiver(S, null, new ZoneReceiverTarget(kz, "airplay:" + kz, "WavWiz Premium – Kitchen", 47990, "02:00:00:00:00:09", () => S.Links.CondFor("g:" + kz), () => true));
        zr.OnLine("INIT 0 2 44100");
        Assert.NotEqual(q2, r.GroupOf("pc-a")); Assert.Equal(q2, r.GroupOf("pc-b"));        // Kitchen shares Living with Bathroom: it plays its cast on its own conductor
        Assert.NotEqual("airplay:" + kz, r.Heard("pc-b").Queue().FirstOrDefault()?.Kind);   // Bathroom does not hear Kitchen's cast
        Assert.Equal("airplay", r.Heard("pc-a").Queue().FirstOrDefault()?.Kind);
        Assert.Equal("airplay:" + kz, r.Heard("pc-a").Queue().FirstOrDefault()?.Location);
        Assert.Equal(PlayState.Playing, r.Heard("pc-a").State);
        zr.OnLine("STOP");
        Assert.Equal(q2, r.GroupOf("pc-a")); Assert.Equal(q2, r.GroupOf("pc-b"));
        zr.Dispose();
    }

    /// <summary>HWMP-162: feed the house AirPlay receiver in real time, as a phone does (about 2 s ahead at start), with speakers listening.</summary>
    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Realtime_airplay_feed_does_not_drop_out_with_speakers_listening(bool speakersOnMain)
    {
        await using var r = await Rig.Start(); var S = r.S;
        var kz = await MakeZone(r.Admin, "Kitchen", r.Devs["pc-a"], r.Devs["pc-b"]);
        string? q2 = null;
        if (speakersOnMain) Assert.Equal(HttpStatusCode.OK, (await r.Admin.PostAsJsonAsync("/api/v1/queues/default/zone", new { zoneId = kz, assigned = true })).StatusCode);
        else { q2 = await r.NewQueue("Living", r.Devs["pc-a"], r.Devs["pc-b"]); Assert.Equal(HttpStatusCode.OK, (await r.Admin.DeleteAsync("/api/v1/queues/default")).StatusCode); }
        var hr = new AirPlayReceiver(S, null) { NoAudioAfterMs = 60000 }; S.AirPlay = hr;
        hr.OnLine("INIT 0 2 44100");
        var tone = new byte[441 * 4];
        for (int i = 0; i < 441; i++) { short v = (short)(8000 * Math.Sin(2 * Math.PI * 440 * i / 44100.0)); tone[i * 4] = (byte)v; tone[i * 4 + 1] = (byte)(v >> 8); tone[i * 4 + 2] = (byte)v; tone[i * 4 + 3] = (byte)(v >> 8); }
        var log = new List<string>(); var sw = System.Diagnostics.Stopwatch.StartNew();
        long sent = 0; int lastU = 0, minBuf = int.MaxValue;
        for (int i = 0; i < 200; i++) { hr.Feed.WriteS16(tone, 44100); sent++; }
        while (sw.Elapsed.TotalSeconds < 20)
        {
            long due = 200 + (long)(sw.Elapsed.TotalSeconds * 100);
            while (sent < due) { hr.Feed.WriteS16(tone, 44100); sent++; }
            if (sw.Elapsed.TotalSeconds > 3) minBuf = Math.Min(minBuf, hr.Feed.BufferedMs);
            if (hr.Feed.Underruns != lastU) { lastU = hr.Feed.Underruns; log.Add($"{sw.Elapsed.TotalSeconds:F2}s underruns={lastU} buffered={hr.Feed.BufferedMs}ms"); }
            await Task.Delay(5);
        }
        var heard = S.Registry.Get(r.GroupOf("pc-a"));
        var msg = $"speakersOnMain={speakersOnMain} pc-a on {r.GroupOf("pc-a")} plays {heard?.Queue().FirstOrDefault()?.Kind}; subs={heard?.Subscribers().Count}; underruns={hr.Feed.Underruns}; minBuffered={minBuf}; " + string.Join(" | ", log);
        Console.WriteLine(msg);
        Assert.True(heard != null && heard.Queue().FirstOrDefault()?.Kind == "airplay", msg);
        Assert.True(heard!.Subscribers().Count > 0, msg);
        Assert.True(hr.Feed.Underruns == 0, msg);
        hr.OnLine("STOP"); hr.Dispose();
    }
}
