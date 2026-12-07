using System.Net;
using System.Net.Http.Json;
using WavWiz.Server.Announce;
namespace WavWiz.Server.Tests;

/// <summary>0.8.2: an announcement lands at about the loudness of the music it plays over (RMS match + LevelDb offset, soft-clipped peaks), and a cold zone gets a lead-in.</summary>
public class AnnounceLevel082Tests
{
    const int Rate = 48000, Frame = 480;   // 10 ms
    static double Db(double x) => 20 * Math.Log10(Math.Max(1e-9, x));
    /// <summary>A sine "voice" at the given RMS (dBFS), in 20 ms-friendly blocks.</summary>
    static float[] Tone(double rmsDb, double seconds, double hz = 220)
    {
        var a = Math.Pow(10, rmsDb / 20) * Math.Sqrt(2); var x = new float[(int)(Rate * seconds)];
        for (int i = 0; i < x.Length; i++) x[i] = (float)(a * Math.Sin(2 * Math.PI * hz * i / Rate)); return x;
    }
    /// <summary>Run the mixer over music of the given RMS for a while before it starts, push the voice, and return (voice RMS in the output, mixer).</summary>
    static (double voiceDb, AnnounceMixer m) Run(double musicDb, double voiceDb, double levelDb = 0, bool chime = false)
    {
        var m = new AnnounceMixer(chime) { LevelDb = levelDb, StartAtUs = 2_000_000, MatchLevel = true };
        var mus = Tone(musicDb, 0.01, 330); var buf = new float[Frame * 2];
        long t = 0;
        for (; t < 2_000_000; t += 10_000) { for (int i = 0; i < Frame; i++) buf[i * 2] = buf[i * 2 + 1] = mus[i % mus.Length]; m.Mix(buf, Frame, Rate, t); }   // music passes untouched until the start
        m.Push(Tone(voiceDb, 2)); m.End();
        double e = 0; long n = 0;
        // silent music from here, so the output is the voice alone
        for (int k = 0; k < 220; k++) { Array.Clear(buf); m.Mix(buf, Frame, Rate, t); t += 10_000; if (k > 30 && k < 190) { for (int i = 0; i < Frame; i++) { e += buf[i * 2] * (double)buf[i * 2]; n++; } } }
        return (10 * Math.Log10(e / n), m);
    }

    [Fact]
    public void A_hot_phone_voice_is_brought_down_to_the_music_level()
    {
        var (v, m) = Run(musicDb: -14, voiceDb: -8);
        Assert.InRange(v, -15.5, -12.5);                       // music RMS -14 dBFS: the voice lands within 1.5 dB of it (was -8, +6 dB over the music)
        Assert.InRange(Db(m.VoiceGain), -7, -5);
        Assert.InRange(m.MusicRmsDb, -14.5, -13.5);
    }

    [Fact]
    public void A_quiet_voice_is_brought_up_to_the_music_level_and_the_offset_moves_it()
    {
        var (v0, _) = Run(-14, -20);
        Assert.InRange(v0, -15.5, -12.5);
        var (vq, _) = Run(-14, -20, levelDb: -6);
        var (vl, _) = Run(-14, -20, levelDb: +3);
        Assert.InRange(vq - v0, -6.7, -5.3); Assert.InRange(vl - v0, 2.3, 3.7);
        var (vfar, mfar) = Run(-14, -40);                      // a whisper is lifted by at most 12 dB, not blown up
        Assert.InRange(Db(mfar.VoiceGain), 11.9, 12.1); Assert.InRange(vfar, -29, -27);
    }

    [Fact]
    public void The_gain_is_limited_and_peaks_never_pass_the_soft_clip()
    {
        var (_, loud) = Run(-3, -40);                        // very loud music: the target is capped (-11 dB) and the gain at most +12 dB
        Assert.True(Db(loud.VoiceGain) <= AnnounceMixer.MaxVoiceGainDb + 0.01);
        Assert.Equal(0.95f, AnnounceMixer.SoftClip(10f), 2); Assert.Equal(-0.95f, AnnounceMixer.SoftClip(-10f), 2); Assert.Equal(0.5f, AnnounceMixer.SoftClip(0.5f));
    }

    [Fact]
    public void No_music_playing_uses_the_default_reference_and_the_chime_is_never_louder_than_before()
    {
        var m = new AnnounceMixer(true) { StartAtUs = 0, MatchLevel = true }; var buf = new float[Frame * 2];
        m.Push(Tone(-10, 1)); m.End();
        for (int k = 0; k < 20; k++) { Array.Clear(buf); m.Mix(buf, Frame, Rate); }
        Assert.Equal(AnnounceMixer.DefaultMusicRmsDb, m.MusicRmsDb);
        Assert.True(m.ChimeGain <= 1.0 && m.ChimeGain > 0.2);
    }

    [Fact]
    public void Without_MatchLevel_the_voice_is_mixed_as_sent()
    {
        var m = new AnnounceMixer(false); var v = new float[4800]; Array.Fill(v, 0.9f); m.Push(v); m.End();
        var buf = new float[Frame * 2]; Array.Clear(buf); m.Mix(buf, Frame, Rate);
        Assert.Equal(0.9f, buf[10], 3);                           // unity, no soft clip: the pre-0.8.2 behaviour for any caller that does not ask for matching
    }

    [Fact]
    public void A_cold_zone_gets_silence_before_the_chime_and_a_warm_one_does_not()
    {
        var cold = new AnnounceMixer(true); cold.SetPreRoll(AnnounceMixer.ColdPreRollMs);
        var warm = new AnnounceMixer(true);
        Assert.Equal(AnnounceMixer.ColdPreRollMs * Rate / 1000, cold.PreRollSamples); Assert.Equal(0, warm.PreRollSamples);
        Assert.Equal(warm.Queued + cold.PreRollSamples, cold.Queued);
        var buf = new float[Frame * 2]; double peak = 0;
        for (int k = 0; k < 100; k++) { Array.Clear(buf); cold.Mix(buf, Frame, Rate); foreach (var x in buf) peak = Math.Max(peak, Math.Abs(x)); }   // first 1.0 s: still the lead-in
        Assert.Equal(0, peak);
        for (int k = 0; k < 60; k++) { Array.Clear(buf); cold.Mix(buf, Frame, Rate); foreach (var x in buf) peak = Math.Max(peak, Math.Abs(x)); }   // then the chime
        Assert.True(peak > 0.05);
        cold.SetPreRoll(500); Assert.Equal(AnnounceMixer.ColdPreRollMs * Rate / 1000, cold.PreRollSamples);   // once only
    }

    [Fact]
    public async Task The_loudness_offset_setting_is_a_number_from_minus_12_to_plus_6_and_defaults_to_0()
    {
        await using var f = await ServerFixture.StartAsync();
        var admin = f.As(f.Token(Role.Admin, "a"));
        Assert.Equal(0, f.Server.S.Announce!.LevelDb());
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PutAsJsonAsync("/api/v1/settings", new Dictionary<string, object> { ["announce.levelDb"] = 20 })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PutAsJsonAsync("/api/v1/settings", new Dictionary<string, object> { ["announce.levelDb"] = -13 })).StatusCode);
        (await admin.PutAsJsonAsync("/api/v1/settings", new Dictionary<string, object> { ["announce.levelDb"] = -3 })).EnsureSuccessStatusCode();
        Assert.Equal(-3, f.Server.S.Announce!.LevelDb());
    }
}
