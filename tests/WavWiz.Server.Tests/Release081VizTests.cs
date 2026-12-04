using WavWiz.Server.Playback;

namespace WavWiz.Server.Tests;

/// <summary>0.8.1: the visualizer feed carries one L/R correlation byte after the octave bands (Analog needle phase meter).</summary>
public class Release081VizTests
{
    [Fact]
    public void Correlation_reads_mono_as_plus_one_inverted_as_minus_one_and_silence_as_plus_one()
    {
        var l = new float[1024]; var r = new float[1024]; var inv = new float[1024];
        for (int i = 0; i < 1024; i++) { l[i] = (float)Math.Sin(i * 0.05); r[i] = l[i]; inv[i] = -l[i]; }
        Assert.InRange(VizHub.Correlation(l, r), 0.999, 1.0);
        Assert.InRange(VizHub.Correlation(l, inv), -1.0, -0.999);
        Assert.Equal(1.0, VizHub.Correlation(new float[1024], new float[1024]));
        Assert.Equal(255, VizHub.CorrByte(1)); Assert.Equal(0, VizHub.CorrByte(-1)); Assert.InRange(VizHub.CorrByte(0), 127, 128);
    }

    [Fact]
    public void The_feed_ends_with_the_correlation_byte()
    {
        var v = new VizHub(); var st = new float[960 * 2];
        for (int i = 0; i < 960; i++) { st[2 * i] = (float)Math.Sin(i * 0.05) * 0.5f; st[2 * i + 1] = -st[2 * i]; }
        for (int k = 0; k < 3; k++) v.OnFrame(1_000_000 + k * 20_000, st);
        var w = v.At(1_000_000 + 3 * 20_000)!;
        Assert.Equal(VizHub.FrameBytes, w.Length);
        Assert.Equal(VizHub.Window + VizHub.Levels + VizHub.Bands + VizHub.Corr + VizHub.Stereo, w.Length);
        Assert.InRange(w[VizHub.Window + VizHub.Levels + VizHub.Bands], 0, 2);   // left and right inverted -> -1
    }

    [Fact]
    public void The_feed_appends_left_and_right_waveforms_after_the_correlation_byte()
    {
        var v = new VizHub(); var st = new float[1024 * 2];
        for (int i = 0; i < 1024; i++) { st[2 * i] = 0.5f * (float)Math.Sin(i * 0.1); st[2 * i + 1] = 0.4f * (float)Math.Sin(i * 0.23); }
        v.OnFrame(1_000_000, st);
        var w = v.At(1_000_000 + (long)(1024 * 1e6 / 48000.0))!;
        Assert.Equal(VizHub.FrameBytes, w.Length);
        int o = VizHub.Window + VizHub.Extra;
        static byte Enc(float x) { var v = x * 128f + 128f; return (byte)(v < 0 ? 0 : v > 255 ? 255 : v); }
        for (int i = 0; i < 1024; i++)
        {
            Assert.Equal(Enc(st[2 * i]), w[o + i]);
            Assert.Equal(Enc(st[2 * i + 1]), w[o + VizHub.Window + i]);
            Assert.Equal(Enc(0.5f * (st[2 * i] + st[2 * i + 1])), w[i]);
        }
    }
}

