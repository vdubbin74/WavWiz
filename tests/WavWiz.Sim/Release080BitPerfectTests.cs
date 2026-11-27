using WavWiz.Core.Clock;
using WavWiz.Core.Playback;
using WavWiz.Core.Protocol;
using WavWiz.Core.Stream;
using WavWiz.Sim.Harness;
using Xunit.Abstractions;

namespace WavWiz.Sim;

/// <summary>0.8.0 bit-perfect: the house stream at the music's own rate for a bit-perfect output (exact samples, sync by single-sample slips),
/// and the 48 / 96 kHz copies for every other speaker - all on the same server-time timeline.</summary>
public class Release080BitPerfectTests
{
    private readonly ITestOutputHelper _out;
    public Release080BitPerfectTests(ITestOutputHelper o) { _out = o; }
    private static Link L(int seed) => new(seed) { BaseUs = 400, JitterMeanUs = 150 };

    private static PlayerConfig Cfg(string name, int seed, int outRate, int maxRate, bool bp, double cardPpm, double clockPpm, long start) => new()
    {
        Name = name, MaxRate = maxRate, OutputRate = outRate, PeriodFrames = outRate / 100, NativeMaxRate = bp ? Wire.MaxNativeRate : 0, BitPerfect = bp,
        Clock = new VirtualClock { OffsetUs = 1000 * seed, SkewPpm = clockPpm }, CardSkewPpm = cardPpm,
        Down = L(seed * 3), PingUp = L(seed * 3 + 1), PingDown = L(seed * 3 + 2), StartAtUs = start,
    };

    private SyncAnalysis.PairStats Check(SimPlayer a, SimPlayer b, double fromSec, double toSec)
    {
        var s = SyncAnalysis.CompareSec(a, a.Engine.StreamRate, b, b.Engine.StreamRate, 60_000_000, fromSec, toSec);
        _out.WriteLine($"{a.Id}@{a.Engine.StreamRate} vs {b.Id}@{b.Engine.StreamRate}: points={s.Points} mean={s.MeanMs:F3} max={s.MaxAbsMs:F3} ms; slips={a.Engine.Slips}/{b.Engine.Slips} hard={a.Engine.HardResyncs}/{b.Engine.HardResyncs}");
        Assert.True(s.Points >= (toSec - fromSec) * 0.9, $"only {s.Points} points");
        Assert.True(s.MaxAbsMs <= 2.0, $"max {s.MaxAbsMs:F3} ms");
        return s;
    }

    [Fact]
    public void Native_44k1_bit_perfect_player_is_exact_and_in_sync_with_a_48k_player()
    {
        var k = new SimKernel(); var server = new SimServer(k);
        var a = new SimPlayer(k, server, Cfg("dac", 1, 44100, 96000, true, 60, 37, 1_000_000));
        var b = new SimPlayer(k, server, Cfg("pc", 2, 48000, 48000, false, -45, -80, 1_200_000));
        k.At(500_000, () => server.Stream.Play(new RampSource { Rate = 44100, SharedRate = 48000 }, leadUs: 3_000_000));
        k.RunUntil(5 * 60_000_000L);
        Assert.Equal(44100, server.Stream.Rate); Assert.Equal(48000, server.Stream.SharedRate);
        Assert.Equal(44100, a.Engine.StreamRate); Assert.Equal(48000, b.Engine.StreamRate);
        Check(a, b, 70, 290);
        Assert.Equal(0, a.Engine.HardResyncs); Assert.Equal(0, a.Engine.Underruns);
        Assert.True(a.Engine.Slips > 100, $"slips {a.Engine.Slips}: a 60 ppm card needs about 2.6 per second");
        Assert.True(a.Engine.BitPerfectActive);
        // exact samples: the first sample of every clean block is the ramp value at its (integer) position, through 24-bit PCM unchanged
        var buf = new byte[3]; int checkedN = 0;
        foreach (var bl in a.Log.Where(x => x.Clean && x.AudibleTrueUs > 60_000_000))
        {
            Assert.Equal(Math.Floor(bl.StartPos), bl.StartPos);
            float v = (float)((long)bl.StartPos % RampSource.Mod) / RampSource.Mod;
            Assert.Equal(Pcm24(v), bl.FirstValue); checkedN++;
        }
        Assert.True(checkedN > 10_000, $"{checkedN} blocks checked");
    }

    [Fact]
    public void Native_192k_with_Studio_Max_feeds_192k_96k_and_48k_players_on_one_timeline()
    {
        var k = new SimKernel(); var server = new SimServer(k);
        var a = new SimPlayer(k, server, Cfg("dac", 1, 192000, 96000, true, -30, 20, 1_000_000));
        var b = new SimPlayer(k, server, Cfg("studio", 2, 96000, 96000, false, 25, -40, 1_100_000));
        var c = new SimPlayer(k, server, Cfg("old", 3, 48000, 48000, false, 10, 60, 1_200_000));
        k.At(500_000, () => server.Stream.Play(new RampSource { Rate = 192000, SharedRate = 96000 }, leadUs: 3_000_000));
        k.RunUntil(3 * 60_000_000L);
        Assert.Equal(192000, a.Engine.StreamRate); Assert.Equal(96000, b.Engine.StreamRate); Assert.Equal(48000, c.Engine.StreamRate);
        Check(a, b, 70, 170); Check(a, c, 70, 170); Check(b, c, 70, 170);
        Assert.True(a.Engine.BitPerfectActive); Assert.False(b.Engine.BitPerfectActive);
    }

    [Fact]
    public void Bit_perfect_asked_but_the_output_runs_at_another_rate_falls_back_to_resampling()
    {
        var k = new SimKernel(); var server = new SimServer(k);
        var a = new SimPlayer(k, server, Cfg("dac", 1, 48000, 96000, true, 40, 0, 1_000_000));
        k.At(500_000, () => server.Stream.Play(new RampSource { Rate = 44100 }, leadUs: 3_000_000));
        k.RunUntil(60_000_000L);
        Assert.Equal(44100, a.Engine.StreamRate); Assert.False(a.Engine.BitPerfectActive); Assert.Equal(0, a.Engine.Slips);
        Assert.Equal(0, a.Engine.HardResyncs);
    }

    static float Pcm24(float v) { var f = new[] { v, v }; var m = Wire.EncodeAudio(0, 0, 1, f); Wire.TryReadHeader(m, out var h, out _); Wire.TryDecodeAudio(m.AsSpan(Wire.HeaderSize, (int)h.PayloadLen), out var fr, out _); return fr!.Samples[0]; }

    [Fact]
    public void RateFor_and_epoch_rates()
    {
        Assert.Equal(44100, StreamEngine.RateFor(44100, 48000, 48000, 192000));   // bit-perfect: own rate
        Assert.Equal(48000, StreamEngine.RateFor(44100, 48000, 96000, 0));        // others: the 48 kHz copy
        Assert.Equal(96000, StreamEngine.RateFor(192000, 96000, 96000, 0));       // Studio Max players: the 96 kHz copy
        Assert.Equal(48000, StreamEngine.RateFor(192000, 96000, 48000, 0));
        Assert.Equal(96000, StreamEngine.RateFor(192000, 96000, 96000, 96000));   // a bit-perfect output that tops out below the rate: the 96 kHz copy
        Assert.Equal(96000, StreamEngine.RateFor(96000, 96000, 96000, 0));        // F77 Studio Max unchanged
        Assert.Equal(48000, StreamEngine.RateFor(96000, 48000, 96000, 0));        // native 96k with Studio off: 48k copy
        Assert.Equal(48000, StreamEngine.RateFor(48000, 48000, 96000, 0));
        foreach (var r in Wire.NativeRates) { Assert.True(Wire.TryDecodeEpoch(Wire.EncodeEpoch(1, 7, 99, r).AsSpan(Wire.HeaderSize), out var e, out var st, out var got)); Assert.Equal(r, got); Assert.Equal(7u, e); }
        Assert.False(Wire.TryDecodeEpoch(Wire.EncodeEpoch(1, 7, 99, 22050).AsSpan(Wire.HeaderSize), out _, out _, out _));
        Assert.IsType<HalfbandDecimator>(StreamEngine.Converter(192000, 96000, 3840)); Assert.IsType<FrameResampler>(StreamEngine.Converter(44100, 48000, 882)); Assert.Null(StreamEngine.Converter(48000, 48000, 960));
    }

    [Theory]
    [InlineData(44100, 48000)] [InlineData(88200, 48000)] [InlineData(176400, 96000)] [InlineData(192000, 48000)] [InlineData(48000, 44100)]
    public void FrameResampler_passes_1kHz_cleanly_and_keeps_the_frame_timeline(int fin, int fout)
    {
        var rs = new FrameResampler(fin, fout); int nin = fin / 50, nout = fout / 50; var outs = new List<float>();
        for (int f = 0; f < 50; f++)
        {
            var fr = new float[nin * 2];
            for (int i = 0; i < nin; i++) { double t = (f * nin + i) / (double)fin; fr[2 * i] = fr[2 * i + 1] = (float)(0.5 * Math.Sin(2 * Math.PI * 1000 * t)); }
            var o = rs.Push(fr); if (o != null) { Assert.Equal(nout * 2, o.Length); outs.AddRange(o); }
        }
        // output frame k = input frame k (same 20 ms): compare to the ideal sine at the output rate, away from the start
        double err = 0, sig = 0;
        for (int j = nout * 5; j < outs.Count / 2; j++) { double t = j / (double)fout, ideal = 0.5 * Math.Sin(2 * Math.PI * 1000 * t), d = outs[2 * j] - ideal; err += d * d; sig += ideal * ideal; }
        double snr = 10 * Math.Log10(sig / err);
        _out.WriteLine($"{fin}->{fout}: SNR {snr:F1} dB");
        Assert.True(snr > 80, $"SNR {snr:F1} dB");
    }

    [Fact]
    public void FrameResampler_removes_content_above_the_new_Nyquist()
    {
        var rs = new FrameResampler(88200, 48000); int nin = 1764; double peak = 0;
        for (int f = 0; f < 40; f++)
        {
            var fr = new float[nin * 2];
            for (int i = 0; i < nin; i++) { double t = (f * nin + i) / 88200.0; fr[2 * i] = fr[2 * i + 1] = (float)(0.9 * Math.Sin(2 * Math.PI * 30000 * t)); }
            var o = rs.Push(fr); if (o != null && f > 5) foreach (var v in o) peak = Math.Max(peak, Math.Abs(v));
        }
        double db = 20 * Math.Log10(peak / 0.9); _out.WriteLine($"30 kHz at 88.2k -> 48k: {db:F1} dB"); Assert.True(db < -70, $"{db:F1} dB");
    }
}
