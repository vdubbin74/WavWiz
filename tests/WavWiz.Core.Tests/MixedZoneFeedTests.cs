using System.Net;
using WavWiz.Core.AirPlay;
using WavWiz.Core.Clock;
using WavWiz.Core.Protocol;
using WavWiz.Core.Stream;
namespace WavWiz.Core.Tests;

/// <summary>Premium 0.1.2 (Trevor, Dec 13 2026): a Sonos Era 100 in a mixed zone (PC speakers + Sonos) stayed silent while the PC speakers played.
/// Root cause: every zone patch (volume, max volume, delay) pushed the AirPlay card, which re-subscribed the already-playing sink; the house stream
/// rewound that sink to "now - 60 ms" and re-sent ~3 s it already had, so the AirPlay 2 sender restarted its AAC encoder on a timeline that jumped
/// backwards without a new SETRATEANCHORTIME, and the speaker dropped it. These tests pin both halves of the fix.</summary>
public class MixedZoneFeedTests
{
    sealed class Clock : IMonotonicClock { public long NowUs { get; set; } = 10_000_000; }
    sealed class Rec : IStreamSubscriber
    {
        public string Id => "airplay:test"; public int BufferDepthMs => 3000; public readonly List<long> PlayAts = new();
        public void Send(byte[] m) { if (Wire.TryReadHeader(m, out var h, out _) && h.Type == MsgType.Audio && Wire.TryDecodeAudio(m.AsSpan(Wire.HeaderSize, (int)h.PayloadLen), out var f, out _) && f != null) PlayAts.Add(f.PlayAtUs); }
    }
    sealed class Tone : ISampleSource { public bool Ended => false; public int Read(Span<float> b, int frames) { b[..(frames * 2)].Fill(0.1f); return frames; } }

    [Fact]
    public void Same_subscriber_subscribing_again_does_not_rewind_its_feed()
    {
        var c = new Clock(); var e = new StreamEngine(c); var r = new Rec();
        e.Subscribe(r); e.Play(new Tone(), 200_000);
        for (int i = 0; i < 100; i++) { e.Pump(); c.NowUs += 20_000; }      // 2 s of playback, 3 s buffered ahead
        int before = r.PlayAts.Count;
        e.Subscribe(r);                                                       // card push on a volume change
        for (int i = 0; i < 5; i++) { e.Pump(); c.NowUs += 20_000; }
        var after = r.PlayAts.Skip(before).ToList();
        Assert.True(after.Count is > 0 and < 10, $"frames after re-subscribe: {after.Count}");
        Assert.All(after, t => Assert.True(t > r.PlayAts[before - 1], "a frame already sent was sent again"));
        Assert.Equal(r.PlayAts.Count, r.PlayAts.Distinct().Count());
    }

    [Fact]
    public void A_reconnected_subscriber_still_starts_at_the_current_position()
    {
        var c = new Clock(); var e = new StreamEngine(c); var r = new Rec();
        e.Subscribe(r); e.Play(new Tone(), 200_000);
        for (int i = 0; i < 50; i++) { e.Pump(); c.NowUs += 20_000; }
        var r2 = new Rec(); e.Subscribe(r2); e.Pump();                         // same id, new object = reconnect
        Assert.NotEmpty(r2.PlayAts); Assert.True(r2.PlayAts[0] <= c.NowUs, "a reconnect starts at now - 60 ms (spec 7.6)");
    }

    static async Task<Ap2Sink> Sink(bool buffered, List<string> log)
    {
        var s = new Ap2Session(new Ap2Options { Endpoint = new IPEndPoint(IPAddress.Loopback, 7000), Timing = Ap2Timing.Ntp, Buffered = buffered }, null);
        var ptp = new PtpMaster(1UL);
        var k = new Ap2Sink("airplay:t", s, ptp, new StopwatchClock(), buffered, buffered ? "/usr/bin/ffmpeg" : null) { Log = m => { lock (log) log.Add(m); } };
        await Task.CompletedTask; return k;
    }
    static void Frames(Ap2Sink k, long start, int from, int to) { var f = new float[960 * 2]; for (int n = from; n < to; n++) k.Send(Wire.EncodeAudio((uint)n, start + n * 20_000L, 1, f)); }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Rewound_feed_is_dropped_as_duplicates_not_a_new_segment(bool buffered)
    {
        if (buffered && !File.Exists("/usr/bin/ffmpeg")) return;
        var log = new List<string>(); await using var k = await Sink(buffered, log);
        long start = 50_000_000; k.Send(Wire.EncodeEpoch(1, 1, start));
        Frames(k, start, 0, 150);          // 3 s ahead
        long seg = k.Segments;
        Frames(k, start, 3, 160);          // the old bug: re-subscribe re-sends from now - 60 ms
        Assert.Equal(seg, k.Segments);
        Assert.Equal(0, k.Flushes);
        Assert.Equal(147, k.Dups);
        Assert.Equal(160, k.FramesIn);
    }

    [Fact]
    public async Task Buffered_timeline_jump_flushes_and_re_anchors()
    {
        if (!File.Exists("/usr/bin/ffmpeg")) return;
        var log = new List<string>(); await using var k = await Sink(true, log);
        long start = 50_000_000; k.Send(Wire.EncodeEpoch(1, 1, start));
        Frames(k, start, 0, 50);
        k.DelayMs = 120;                   // zone delay / house offset changed while playing
        Frames(k, start, 50, 60);
        Assert.Equal(1, k.Jumps); Assert.Equal(1, k.Flushes); Assert.Equal(2, k.Segments);
        lock (log) Assert.Contains(log, l => l.Contains("timeline jump") && l.Contains("re-anchor"));
    }
}

/// <summary>Premium 0.1.2 (Trevor may remove and re-add the Sonos): the PTP peer list is reference-counted per session, so a slow teardown of the
/// removed session cannot drop the re-added session's clock peer.</summary>
public class PtpPeerRefTests
{
    [Fact]
    public void Removing_an_old_session_keeps_the_re_added_sessions_peer()
    {
        var m = new PtpMaster(1UL); var ip = IPAddress.Parse("192.168.1.64");
        m.AddPeer(ip);            // old session
        m.AddPeer(ip);            // re-added session (connected before the old teardown finished)
        m.RemovePeer(ip);         // old teardown
        Assert.Equal(1, m.PeerRefs(ip));
        m.RemovePeer(ip);
        Assert.Equal(0, m.PeerRefs(ip));
        m.RemovePeer(ip);         // extra removes are harmless
        Assert.Equal(0, m.PeerRefs(ip));
    }
}
