using System.Text.Json;
using WavWiz.Dsp;
namespace WavWiz.Dsp.Tests;

/// <summary>0.8.0 batch 6: parametric EQ, room correction (REW / APO import), FIR convolution (WAV / text import, resampling, latency) and loudness curves.</summary>
public class Eq080Tests
{
    private const int Fs = 48000;

    [Fact]
    public void Fft_round_trips()
    {
        var f = new Fft(512); var rnd = new Random(1); var re = new double[512]; var im = new double[512]; var o = new double[512];
        for (int i = 0; i < 512; i++) o[i] = re[i] = rnd.NextDouble() - 0.5;
        f.Run(re, im, false); f.Run(re, im, true);
        for (int i = 0; i < 512; i++) { Assert.InRange(re[i] - o[i], -1e-12, 1e-12); Assert.InRange(im[i], -1e-12, 1e-12); }
    }

    [Theory]
    [InlineData(1, false)]
    [InlineData(700, false)]
    [InlineData(5000, true)]
    public void Fir_convolver_equals_direct_convolution_one_block_later(int taps, bool stereo)
    {
        var rnd = new Random(taps);
        var h = Enumerable.Range(0, stereo ? 2 : 1).Select(_ => Enumerable.Range(0, taps).Select(_ => (float)(rnd.NextDouble() - 0.5) * 0.1f).ToArray()).ToArray();
        int n = 6000; var x = new float[n * 2]; for (int i = 0; i < x.Length; i++) x[i] = (float)(rnd.NextDouble() - 0.5);
        var conv = new FirConvolver(h, Fs); var y = (float[])x.Clone();
        for (int at = 0; at < n;) { int m = Math.Min(n - at, rnd.Next(1, 700)); conv.Process(y.AsSpan(at * 2, m * 2), m); at += m; }
        double maxErr = 0;
        for (int i = FirConvolver.Block; i < n; i++)
            for (int c = 0; c < 2; c++)
            {
                var hc = h[Math.Min(c, h.Length - 1)]; double acc = 0; int k0 = i - FirConvolver.Block;
                for (int k = 0; k < hc.Length && k <= k0; k++) acc += hc[k] * x[(k0 - k) * 2 + c];
                maxErr = Math.Max(maxErr, Math.Abs(acc - y[i * 2 + c]));
            }
        Assert.True(maxErr < 1e-5, $"max error {maxErr}");
        for (int i = 0; i < FirConvolver.Block; i++) Assert.Equal(0f, y[i * 2]);           // the first block is the latency
    }

    [Fact]
    public void Fir_latency_is_one_block_plus_its_peak_and_the_chain_reports_it()
    {
        var lin = new float[2001]; lin[1000] = 1f; lin[999] = lin[1001] = 0.2f;              // "linear phase": the peak in the middle
        var c = new FirConvolver(new[] { lin }, Fs);
        Assert.Equal(1000, c.DelaySamples); Assert.Equal((256 + 1000) * 1_000_000L / Fs, c.LatencyUs);
        var chain = new DspChain(Fs); Assert.Equal(0, chain.LatencyUs);
        var half = new float[64]; half[0] = 0.5f;
        chain.SetPreset(DspPreset.Flat with { Fir = new FirSettings(true, "half", 48000, 1, FirSettings.Encode(new[] { half })), Limiter = new(false) });
        var buf = new float[2048 * 2]; buf[0] = buf[1] = 0.8f; chain.Process(buf, 2048);
        Assert.Equal(256 * 1_000_000L / Fs, chain.LatencyUs);
        Assert.Equal(0.4f, buf[256 * 2], 4); Assert.Equal(0f, buf[0]);
        var r = DspChain.Response(chain.Preset, Fs, new[] { 1000.0 }); Assert.InRange(r[0], -6.1, -5.9);   // the graph shows the FIR's -6 dB
        chain.SetPreset(chain.Preset with { Bypass = true }); chain.Process(buf, 2048); Assert.Equal(0, chain.LatencyUs);   // bypass: no FIR
    }

    [Fact]
    public void Fir_taps_resample_to_the_player_rate_keeping_gain_and_shape()
    {
        var rnd = new Random(3); var t = new float[2048];
        for (int i = 0; i < 400; i++) t[i] = (float)(Math.Exp(-i / 60.0) * (rnd.NextDouble() - 0.5));
        t[0] += 1;
        var up = FirConvolver.Resample(t, 48000, 96000);
        Assert.Equal((2048 + 48) * 2, up.Length);
        foreach (var hz in new[] { 100.0, 1000, 5000, 15000 })
            Assert.InRange(FirConvolver.MagnitudeDb(up, hz, 96000) - FirConvolver.MagnitudeDb(t, hz, 48000), -0.25, 0.25);
        Assert.Same(t, FirConvolver.Resample(t, 48000, 48000));
        var down = FirConvolver.Resample(up, 96000, 48000);
        Assert.InRange(FirConvolver.MagnitudeDb(down, 1000, 48000) - FirConvolver.MagnitudeDb(t, 1000, 48000), -0.25, 0.25);
    }

    const string Rew = "Filter Settings file\n\nRoom EQ V5.31\nDated: 27-Nov-2026 08:00:00\n\nNotes:Kitchen\n\nEqualiser: Generic\nNov 27\nFilter  1: ON  PK       Fc   63.50 Hz  Gain  -6.50 dB  Q  5.000\nFilter  2: ON  LS 12dB   Fc   100.0 Hz  Gain   3.0 dB\nFilter  3: ON  HSQ      Fc   8.000 kHz Gain  -2.0 dB  Q  0.710\nFilter  4: OFF PK       Fc   250 Hz  Gain  -3 dB  Q 2\nFilter  5: ON  None\nFilter  6: ON  AP       Fc   300 Hz  Q 1\nFilter  7: ON  HP       Fc   25 Hz\nFilter  8: ON  NO       Fc   50 Hz\n";

    [Fact]
    public void Rew_filter_settings_import()
    {
        var r = RewImport.Parse(Rew);
        Assert.Equal("Generic", r.Equaliser);
        Assert.Equal(new[] { "peak", "lowshelf", "highshelf", "peak", "highpass", "notch" }, r.Bands.Select(b => b.Type));
        Assert.Equal(63.5, r.Bands[0].Hz); Assert.Equal(-6.5, r.Bands[0].GainDb); Assert.Equal(5.0, r.Bands[0].Q);
        Assert.Equal(0.707, r.Bands[1].Q); Assert.Equal(8000, r.Bands[2].Hz); Assert.Equal(0.71, r.Bands[2].Q);
        Assert.False(r.Bands[3].On); Assert.Equal(30, r.Bands[5].Q);
        Assert.Contains(r.Notes, n => n.Contains("AP"));
    }

    [Fact]
    public void Equalizer_apo_config_import()
    {
        var r = RewImport.Parse("Preamp: -4,5 dB\r\nFilter: ON PK Fc 120 Hz Gain -7,0 dB BW Oct 0.5\r\nFilter: ON LSC 6 dB Fc 80 Hz Gain 4 dB\r\nFilter 3: ON HSC Fc 10000 Hz Gain 1.5 dB Q 0.9\r\n");
        Assert.Equal(-4.5, r.PreampDb);
        Assert.Equal(3, r.Bands.Length); Assert.Equal(-7, r.Bands[0].GainDb); Assert.InRange(r.Bands[0].Q, 2.86, 2.88);
        Assert.Equal(0.5, r.Bands[1].Q); Assert.Equal(0.9, r.Bands[2].Q);
        Assert.Empty(RewImport.Parse("hello\nnothing here").Bands);
    }

    private static byte[] Wav(float[][] ch, int rate, int bits, int fmt = 1)
    {
        int n = ch[0].Length, c = ch.Length, bps = bits / 8; var ms = new MemoryStream(); var w = new BinaryWriter(ms);
        w.Write("RIFF"u8); w.Write(36 + n * c * bps); w.Write("WAVE"u8); w.Write("fmt "u8); w.Write(16); w.Write((short)fmt); w.Write((short)c); w.Write(rate); w.Write(rate * c * bps); w.Write((short)(c * bps)); w.Write((short)bits);
        w.Write("LIST"u8); w.Write(4); w.Write("INFO"u8);
        w.Write("data"u8); w.Write(n * c * bps);
        for (int i = 0; i < n; i++) for (int k = 0; k < c; k++)
            {
                var v = ch[k][i];
                if (fmt == 3) w.Write(v); else if (bits == 16) w.Write((short)Math.Round(v * 32767)); else if (bits == 24) { int x = (int)Math.Round(v * 8388607); w.Write((byte)x); w.Write((byte)(x >> 8)); w.Write((byte)(x >> 16)); } else w.Write((int)Math.Round(v * 2147483647.0));
            }
        return ms.ToArray();
    }

    [Fact]
    public void Fir_import_wav_and_text_trims_silence_and_refuses_too_long()
    {
        var l = new float[3000]; var r = new float[3000]; l[100] = 0.9f; l[101] = -0.3f; r[102] = 0.5f;   // 100 silent taps in front, a long silent tail
        var w = FirImport.Parse(Wav(new[] { l, r }, 96000, 24));
        Assert.Null(w.Error); Assert.Equal(96000, w.Rate); Assert.Equal(2, w.Taps!.Length); Assert.Equal(3, w.Taps[0].Length); Assert.Equal(0.9f, w.Taps[0][0], 4); Assert.Equal(0.5f, w.Taps[1][2], 4); Assert.Equal(3000, w.TrimmedFrom);
        Assert.Equal(0.9f, FirImport.Parse(Wav(new[] { l }, 48000, 32, 3)).Taps![0][0]);
        Assert.Equal(0.9f, FirImport.Parse(Wav(new[] { l }, 48000, 16)).Taps![0][0], 3);
        var t = FirImport.Parse("* Impulse Response data saved by REW\n* Sample rate: 44100\n0.0\n1.0e-1\n-0.25, 0.5\n"u8.ToArray());
        Assert.Null(t.Error); Assert.Equal(44100, t.Rate); Assert.Equal(new[] { 0.1f, -0.25f, 0.5f }, t.Taps![0]);
        var big = new float[FirSettings.MaxTaps + 10]; big[0] = 1; big[^1] = 1;
        Assert.Contains("16,384", FirImport.Parse(Wav(new[] { big }, 48000, 32, 3)).Error);
        Assert.Contains("abc", FirImport.Parse("0.1\n7abc\n"u8.ToArray()).Error);
        Assert.Contains("all zeros", FirImport.Parse("0\n0\n"u8.ToArray()).Error);
        Assert.Contains("channels", FirImport.Parse(Wav(new[] { l, r, l }, 48000, 16)).Error);
    }

    [Fact]
    public void Parametric_bands_and_room_correction_shape_the_response()
    {
        var p = DspPreset.Flat with { AutoPreamp = false, Peq = new[] { new PeqBand(true, "peak", 1000, -6, 2), new PeqBand(false, "peak", 3000, 6, 2), new PeqBand(true, "highpass", 30, 0, 0.707) } };
        var prog = new DspProgram(p, Fs, 100);
        Assert.InRange(prog.ResponseDb(1000), -6.05, -5.95);
        Assert.InRange(prog.ResponseDb(3000), -0.6, 0.1);                                    // the OFF band does nothing
        Assert.InRange(prog.ResponseDb(30), -3.2, -2.8); Assert.True(prog.ResponseDb(10) < -15);
        var room = new RoomCorrection(true, "Kitchen REW", "rew", -3, new[] { new PeqBand(true, "peak", 63.5, -8, 5) });
        var pr = new DspProgram(p with { Room = room }, Fs, 100);
        Assert.True(pr.RoomOn); Assert.InRange(pr.ResponseDb(63.5) - prog.ResponseDb(63.5), -8.05, -7.95); Assert.Equal(-3, pr.PreGainDb, 6);
        Assert.False(new DspProgram(p with { Room = room with { Enabled = false } }, Fs, 100).RoomOn);
        var by = new DspProgram(p with { Room = room, Bypass = true }, Fs, 100);
        Assert.False(by.RoomOn); Assert.InRange(by.ResponseDb(1000), -0.01, 0.01);
        var many = DspPreset.Flat with { Peq = Enumerable.Range(0, 30).Select(i => new PeqBand(true, "bogus", 1e9, 99, -1)).ToArray() };
        var nm = many.Normalize(); Assert.Equal(PeqBand.Max, nm.Peq.Length); Assert.Equal(("peak", 22000.0, 12.0, 0.1), (nm.Peq[0].Type, nm.Peq[0].Hz, nm.Peq[0].GainDb, nm.Peq[0].Q));
        // auto pre-gain counts the parametric boosts (not the room correction's cuts)
        var boost = new DspProgram(DspPreset.Flat with { Peq = new[] { new PeqBand(true, "peak", 200, 8, 1) } }, Fs, 100);
        Assert.InRange(boost.PreGainDb, -4.1, -3.9);
    }

    [Fact]
    public void Loudness_curves_and_amount()
    {
        Assert.Equal((10.0, 3.0), DspProgram.LoudnessGains(0, 80, "classic", 100));
        Assert.Equal((15.0, 4.0), DspProgram.LoudnessGains(0, 80, "equal", 100));
        Assert.Equal((2.5, 0.75), DspProgram.LoudnessGains(0, 80, "gentle", 50));
        Assert.Equal((0.0, 0.0), DspProgram.LoudnessGains(90, 80, "equal", 150));
        var eq = new DspProgram(DspPreset.Flat with { AutoPreamp = false, Loudness = new LoudnessSettings(true, 80, "equal", 100) }, Fs, 40);
        Assert.True(eq.ResponseDb(31) > eq.ResponseDb(100) && eq.ResponseDb(100) > 3 && Math.Abs(eq.ResponseDb(1000)) < 2.5);
        var n = (DspPreset.Flat with { Loudness = new LoudnessSettings(true, 80, "nope", 999) }).Normalize();
        Assert.Equal(("classic", 150.0), (n.Loudness.Curve, n.Loudness.Amount));
    }

    [Fact]
    public void Old_presets_load_unchanged()
    {
        var o = new JsonSerializerOptions(JsonSerializerDefaults.Web);
        var p = JsonSerializer.Deserialize<DspPreset>("{\"name\":\"Old\",\"graphicDb\":[1,0,0,0,0,0,0,0,0,0],\"loudness\":{\"enabled\":true,\"refVolume\":70}}", o)!.Normalize();
        Assert.Equal(("classic", 100.0), (p.Loudness.Curve, p.Loudness.Amount));
        Assert.Empty(p.Peq); Assert.False(p.Room.Enabled); Assert.False(p.Fir.Enabled);
        var back = JsonSerializer.Deserialize<DspPreset>(JsonSerializer.Serialize(p with { Peq = new[] { new PeqBand(true, "notch", 50, 0, 30) } }, o), o)!;
        Assert.Equal("notch", back.Peq[0].Type);
    }
}
