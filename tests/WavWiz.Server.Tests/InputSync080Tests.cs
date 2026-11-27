using System.Net.Http.Json;
using System.Text.Json;
using WavWiz.PlayerCore;
using WavWiz.PlayerCore.Linux;
using WavWiz.Server.Media;
namespace WavWiz.Server.Tests;

/// <summary>0.8.0 batch 5: INPUT_AUDIO timestamp sync (jitter / drift / lost audio) and t2300u inputs from any PC (USB line-in on Linux / Pi).</summary>
public class InputSync080Tests
{
    /// <summary>A sound card at <paramref name="ppm"/> (+ = slow) sending 100 ms blocks, each delivered 0-<paramref name="jitterMs"/> late.</summary>
    private static (InputClock C, List<(InputClock.Kind K, int S)> R) Run(double ppm, double jitterMs, int seconds, int rate = 44100, Func<int, bool>? lose = null, int seed = 7)
    {
        var c = new InputClock(); var rnd = new Random(seed); var res = new List<(InputClock.Kind, int)>();
        int block = rate / 10; long t0 = 5_000_000_000;
        for (int i = 0; i < seconds * 10; i++)
        {
            if (lose?.Invoke(i) == true) continue;                                         // a lost block: its time passes, its audio never comes
            double trueUs = i * block * 1e6 / rate * (1 + ppm * 1e-6);
            double late = jitterMs * 1000 * Math.Pow(rnd.NextDouble(), 3);                  // mostly small, sometimes the whole jitter
            res.Add(c.Observe(t0 + (long)(trueUs + late), block, rate));
        }
        return (c, res);
    }

    [Theory]
    [InlineData(0, 30)]
    [InlineData(150, 30)]
    [InlineData(-400, 40)]
    [InlineData(800, 5)]
    public void Drift_is_measured_through_delivery_jitter(double ppm, double jitter)
    {
        var (c, r) = Run(ppm, jitter, 120);
        Assert.True(c.Locked);
        Assert.InRange(c.DriftPpm, ppm - 8, ppm + 8);
        Assert.Equal(0, c.Gaps); Assert.Equal(0, c.Resets);                                 // jitter is never taken for lost audio
        Assert.All(r, x => Assert.Equal(InputClock.Kind.Ok, x.K));
        Assert.InRange(c.JitterMs, 0.1, jitter + 1);
        Assert.InRange(c.Ratio, 1 / (1 + (ppm + 8) * 1e-6), 1 / (1 + (ppm - 8) * 1e-6));
    }

    [Fact]
    public void Lost_audio_is_filled_with_the_same_length_of_silence_once()
    {
        var (c, r) = Run(100, 20, 60, 48000, i => i is 300 or 301);                         // 200 ms lost at 30 s
        Assert.Equal(1, c.Gaps);
        var g = r.Single(x => x.K == InputClock.Kind.Gap);
        Assert.InRange(g.S, 48000 * 180 / 1000, 48000 * 202 / 1000);                       // ~200 ms (the smallest lateness of the 3 confirming blocks)
        Assert.InRange(c.GapMsFilled, 180, 202);
        Assert.InRange(c.DriftPpm, 90, 110);                                                // the fill keeps the line straight
    }

    [Fact]
    public void A_stamp_going_back_or_jumping_far_rebases_and_no_stamp_means_no_correction()
    {
        var c = new InputClock();
        for (int i = 0; i < 100; i++) c.Observe(1_000_000 + i * 100_000L, 4800, 48000);
        Assert.Equal(InputClock.Kind.Reset, c.Observe(1_000_000, 4800, 48000).Kind);       // capture restarted
        Assert.Equal(1, c.Resets);
        for (int i = 1; i < 10; i++) Assert.Equal(InputClock.Kind.Ok, c.Observe(1_000_000 + i * 100_000L, 4800, 48000).Kind);
        Assert.Equal(InputClock.Kind.Reset, c.Observe(60_000_000, 4800, 48000).Kind);      // 59 s ahead
        Assert.Equal(InputClock.Kind.Reset, c.Observe(60_100_000, 4410, 44100).Kind);      // the rate changed
        var none = new InputClock();
        for (int i = 0; i < 300; i++) Assert.Equal((InputClock.Kind.Ok, 0), none.Observe(0, 4800, 48000));
        Assert.False(none.Locked); Assert.Equal(1.0, none.Ratio);
    }

    [Fact]
    public void Servo_pulls_the_buffer_to_its_target_at_most_300_ppm()
    {
        Assert.Equal(1.0, InputClock.Servo(1.0, 800, 800));
        Assert.Equal(1.0001, InputClock.Servo(1.0, 900, 800), 9);
        Assert.Equal(1 - 300e-6, InputClock.Servo(1.0, 0, 800), 9);
        Assert.Equal(1.0003, InputClock.Servo(1.0, 5000, 800), 9);
    }

    [Fact]
    public void LiveFeed_takes_the_ratio_out_even_at_48k_and_fills_silence()
    {
        var f = new LiveFeed(); var one = new float[48000 * 2];
        f.WriteFloat(one, 48000); Assert.Equal(48000, f.BufferedMs * 48);
        var g = new LiveFeed { }; g.RateRatio = 1.001;                                       // the card runs fast: 1 s of its audio is 0.999 s here
        for (int i = 0; i < 10; i++) g.WriteFloat(new float[4800 * 2], 48000);
        Assert.InRange(g.BufferedMs, 997, 1000);
        g.RateRatio = 5; Assert.Equal(1.0, g.RateRatio);                                     // nonsense is ignored
        var s = new LiveFeed(); s.WriteSilence(9600, 48000); Assert.Equal(200, s.BufferedMs);
    }

    [Fact]
    public void Usb_line_ins_and_interfaces_are_Aux_in_and_mics_stay_mics()
    {
        Assert.Equal("aux", InputRules.Classify("USB Audio CODEC", 10));
        Assert.Equal("aux", InputRules.Classify("Line (Scarlett 2i2 USB)", 10));
        Assert.Equal("aux", InputRules.Classify("Analogue 1 + 2 (Focusrite USB Audio)", 10));
        Assert.Equal("aux", InputRules.Classify("Elgato Cam Link - USB Capture", 10));
        Assert.Equal("mic", InputRules.Classify("HD Pro Webcam C920", 10));
        Assert.Equal("mic", InputRules.Classify("Microphone (USB Audio CODEC)", 10));          // a mic port on a codec is a mic
        Assert.Equal("mic", InputRules.Classify("HyperX QuadCast", 10));
        Assert.Equal("mic", InputRules.Classify("Headline Speakers", 10));                     // "line" only as a word
        Assert.Equal("aux", InputRules.ClassifyUsbCapture("UMC202HD 192k - USB Audio", "mic"));
        Assert.Equal("mic", InputRules.ClassifyUsbCapture("Yeti Stereo Microphone", "mic"));
        Assert.Equal("mic", InputRules.ClassifyUsbCapture("HyperX QuadCast", "mic"));
        const string cards = " 0 [PCH            ]: HDA-Intel - HDA Intel PCH\n 1 [CODEC          ]: USB-Audio - USB Audio CODEC\n 2 [Q              ]: USB-Audio - HyperX QuadCast\n";
        const string pcm = "00-00: ALC892 Analog : ALC892 Analog : playback 1 : capture 1\n01-00: USB Audio : USB Audio : playback 1 : capture 1\n02-00: USB Audio : USB Audio : capture 1\n";
        var d = LinuxCaptureDevices.ParseAlsa(cards, pcm, i => i > 0);
        Assert.Equal(new[] { "mic", "aux", "mic" }, d.Select(x => x.Kind));                    // the built-in jack stays a mic (privacy gate); the dongle is Aux in
    }

    [Fact]
    public async Task A_player_on_another_PC_offers_its_inputs_and_they_play()
    {
        var f = await ServerFixture.StartAsync(); await using var _f = f;
        f.Server.S.Inputs!.IsServerPc = _ => false;                                            // this player is NOT on the server PC
        var admin = f.As(f.Token(WavWiz.Server.Role.Admin, "a"));
        var syn = new SynthInputProvider();
        await using var pc = await FakePc.StartAsync(f, "pc-remote", "Den PC", inputs: syn); await pc.WaitConnected();
        var sw = System.Diagnostics.Stopwatch.StartNew(); JsonElement v = default;
        while (sw.ElapsedMilliseconds < 10_000) { v = await admin.GetJson("/api/v1/inputs"); if (v.GetProperty("inputs").GetArrayLength() == 4) break; await Task.Delay(50); }
        Assert.Equal(4, v.GetProperty("inputs").GetArrayLength());
        Assert.True(v.GetProperty("available").GetBoolean());
        var aux = v.GetProperty("inputs").EnumerateArray().First(x => x.GetProperty("kind").GetString() == "aux");
        Assert.EndsWith(" · Aux in", aux.GetProperty("source").GetString());
        var id = aux.GetProperty("id").GetString();
        await admin.PutAsJsonAsync($"/api/v1/inputs/{id}", new { enabled = true });
        syn.Level["in-aux-1"] = 0.3f;
        Assert.Equal(System.Net.HttpStatusCode.OK, (await admin.PostAsJsonAsync($"/api/v1/inputs/{id}/play", new { })).StatusCode);
        sw.Restart(); while (sw.ElapsedMilliseconds < 10_000 && syn.Started == 0) await Task.Delay(50);
        Assert.Equal(1, syn.Started);
        Assert.Equal("input", f.Server.S.Conductor.Now().Item!.Kind);
    }
}
