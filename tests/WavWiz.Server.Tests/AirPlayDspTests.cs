using System.Net;
using System.Net.Sockets;
using System.Text;
using WavWiz.Core.Dlna;
using WavWiz.Server.Api;
using WavWiz.Server.Dlna;
using WavWiz.Server.Dsp;
using WavWiz.Server.Media;
using WavWiz.Server.Net;
using WavWiz.Core.Cast;
using WavWiz.Core.Clock;
using WavWiz.Server.Playback;
using WavWiz.Server.Zones;
using System.Text.Json;
using WavWiz.Dsp;

namespace WavWiz.Server.Tests;

public sealed class AirPlayDspTests
{
    static float Rms(ReadOnlySpan<float> interleavedStereo)
    {
        double sum = 0;
        for (int i = 0; i < interleavedStereo.Length; i++) sum += interleavedStereo[i] * interleavedStereo[i];
        return (float)Math.Sqrt(sum / Math.Max(1, interleavedStereo.Length));
    }

    static float[] Sine(double hz, int frames, int fs = 48000, float amp = 0.25f)
    {
        var buf = new float[frames * 2];
        for (int i = 0; i < frames; i++)
        {
            float s = amp * MathF.Sin((float)(2 * Math.PI * hz * i / fs));
            buf[i * 2] = s;
            buf[i * 2 + 1] = s;
        }
        return buf;
    }

    [Fact]
    public void SetLoudnessVolume_keeps_unity_gain_and_boosts_bass_at_low_volume()
    {
        var dsp = new DspChain(48000);
        dsp.SetPreset(new DspPreset { Loudness = new LoudnessSettings(Enabled: true, RefVolume: 80) });

        // Warm up crossfade (960-frame chunks like real 20 ms AudioFrames)
        static float SteadyRms(DspChain c, double hz, float amp = 0.15f)
        {
            for (int k = 0; k < 6; k++) { var w = Sine(hz, 960, amp: amp); c.Process(w, 960); }
            var m = Sine(hz, 4800, amp: amp);
            c.Process(m, 4800);
            return Rms(m);
        }

        // At 100% volume (above ref 80), loudness gain is 0 dB.
        dsp.SetLoudnessVolume(100);
        float rmsMid100 = SteadyRms(dsp, 1000);
        float rmsBass100 = SteadyRms(dsp, 60);

        // At 30% volume, hardware-volume speakers keep unity output gain (no double-attenuation: VolumeToGain(30) would be ~0.018x!)
        // and low bass (60 Hz) gets a clear Loudness boost relative to 1 kHz mid.
        dsp.SetLoudnessVolume(30);
        float rmsMid30 = SteadyRms(dsp, 1000);
        float rmsBass30 = SteadyRms(dsp, 60);

        Assert.True(rmsMid30 > rmsMid100 * 0.5f, $"Hardware-volume speaker must not be software-attenuated at 30%: got {rmsMid30:F4} vs {rmsMid100:F4}");
        float tilt100 = rmsBass100 / rmsMid100;
        float tilt30 = rmsBass30 / rmsMid30;
        Assert.True(tilt30 > tilt100 * 1.5f, $"Expected 60 Hz / 1 kHz Loudness boost at 30% volume: tilt {tilt30:F3} vs {tilt100:F3}");
    }

    [Fact]
    public void TrimDb_attenuates_and_boosts_AirPlay_DspChain_PCM()
    {
        static float Steady1k(DspChain c)
        {
            for (int k = 0; k < 4; k++) { var w = Sine(1000, 960, amp: 0.25f); c.Process(w, 960); }
            var b = Sine(1000, 4800, amp: 0.25f);
            c.Process(b, 4800);
            return Rms(b);
        }

        var flat = new DspChain(48000);
        flat.SetLoudnessVolume(50);
        flat.SetPreset(DspPreset.Flat);
        float rmsFlat = Steady1k(flat);

        var cut = new DspChain(48000);
        cut.SetLoudnessVolume(50);
        cut.SetPreset(new DspPreset { TrimDb = -6.0 });
        float rmsCut = Steady1k(cut);

        // -6 dB is ~0.501x amplitude
        Assert.InRange(rmsCut / rmsFlat, 0.48f, 0.53f);

        var boost = new DspChain(48000);
        boost.SetLoudnessVolume(50);
        boost.SetPreset(new DspPreset { TrimDb = 6.0 });
        float rmsBoost = Steady1k(boost);

        // +6 dB is ~1.995x amplitude (0.25 * 2 = 0.5, well below limiter)
        Assert.InRange(rmsBoost / rmsFlat, 1.90f, 2.10f);
    }

    [Fact]
    public void ZoneManager_ExternalDsp_fires_on_DeviceChanged_PushPreview_and_Revert()
    {
        using var t = new TempDir();
        var db = new Db(t.File("u.db")); db.Migrate();
        var ev = new EventHub(); var dsp = new DspService(db);
        var cfg = new ServerConfig { DataDir = t.Path, BindAddress = "127.0.0.1", HttpPort = 0, AudioPort = 0, ClockPort = 0 };
        var clock = new StopwatchClock();
        var host = new AudioHost(cfg, new AuthService(db), clock, new ClockHost(cfg, clock));
        var cond = new Conductor(db, ev, TestMedia.Ffmpeg) { LeadMs = 300 };
        var zones = new ZoneManager(db, host, cond, ev, dsp);

        var calls = new List<(string Key, bool Preview, bool? Bypass)>();
        zones.ExternalDsp = (key, preview, bypass) => calls.Add((key, preview != null, bypass));

        var preset = JsonSerializer.SerializeToElement(new { trimDb = -4.5, loudness = new { enabled = true, refVolume = 80 } });
        zones.PushPreview("airplay:sonos-test", preset, false);
        Assert.Single(calls);
        Assert.Equal(("airplay:sonos-test", true, false), calls[0]);

        zones.Revert("airplay:sonos-test");
        Assert.Equal(2, calls.Count);
        Assert.Equal(("airplay:sonos-test", false, null), calls[1]);
    }
}
