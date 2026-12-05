using WavWiz.Core.Stream;
using WavWiz.Core.Protocol;
using WavWiz.Server.Announce;
using WavWiz.Server.Media;
using WavWiz.Server.Playback;
namespace WavWiz.Server.Tests;

/// <summary>0.8.1 (t2775u): every zone's announcement starts to be HEARD at the same moment. Before, the voice was mixed into each zone's NEXT produced frame: a playing zone has
/// already made its next 3 - 4.5 s of music (its deepest speaker's buffer), a stopped zone started a fresh voice-only stream 0.6 s out - so the stopped zone spoke seconds earlier.
/// Now the service picks one start time (the slowest zone's earliest moment plus a margin) and the mixers leave every frame before it untouched.</summary>
public class Release081AnnounceSyncTests
{
    private static float[] Music(int frames, float level = 0.5f) { var b = new float[frames * 2]; Array.Fill(b, level); return b; }

    [Fact]
    public void A_timed_mixer_leaves_every_frame_before_its_start_time_untouched()
    {
        var m = new AnnounceMixer(chime: false) { StartAtUs = 1_000_000 };
        var v = new float[48000]; Array.Fill(v, 0.3f); m.Push(v);
        long t = 900_000;                                            // five 20 ms frames before the start: the music passes through, no duck, nothing queued is used
        for (int i = 0; i < 5; i++, t += 20_000) { var b = Music(960); m.Mix(b, 960, 48000, t); Assert.All(b, x => Assert.Equal(0.5f, x, 6)); }
        Assert.Equal(48000, m.Queued); Assert.Equal(1.0, m.MusicGain, 6);
        var f = Music(960); m.Mix(f, 960, 48000, t);                 // t == StartAtUs: the voice starts in this very frame
        Assert.True(f.Max() > 0.3f, "the voice (plus the ducked music) is heard from the start time"); Assert.True(m.Queued < 48000);
    }

    [Fact]
    public void Without_a_start_time_the_mixer_starts_at_once_as_before()
    {
        var m = new AnnounceMixer(chime: false); var v = new float[4800]; Array.Fill(v, 0.3f); m.Push(v);
        var b = Music(960); m.Mix(b, 960, 48000, 5); Assert.True(b.Max() > 0.3f);
        Assert.False(new AnnounceMixer(chime: false).Waiting(0));
    }

    [Fact]
    public void The_common_start_is_the_slowest_zones_earliest_moment_plus_the_margin_and_never_in_the_past()
    {
        using var t = new TempDir(); var db = new Db(t.File("u.db")); db.Migrate();
        using var idle = new Conductor(db, new EventHub(), TestMedia.Ffmpeg) { LeadMs = 600 };
        long now = idle.Clock.NowUs;
        long s = AnnounceService.CommonStartUs(new[] { idle });
        Assert.InRange(s - now, 600_000 + AnnounceService.StartMarginUs - 50_000, 600_000 + AnnounceService.StartMarginUs + 250_000);
        Assert.Equal(0, AnnounceService.CommonStartUs(Array.Empty<Conductor>()));
    }

    [Fact]
    public async Task A_playing_zone_and_a_stopped_zone_hear_the_voice_at_the_same_server_time()
    {
        using var t = new TempDir(); var db = new Db(t.File("u.db")); db.Migrate();
        using var playing = new Conductor(db, new EventHub(), TestMedia.Ffmpeg, groupId: "g1") { LeadMs = 300 };
        using var idle = new Conductor(db, new EventHub(), TestMedia.Ffmpeg, groupId: "g2") { LeadMs = 300 };
        TestMedia.Tone(t.File("a.flac"), 10, 440, "A");
        var recP = new Recorder(); var recI = new Rec2();
        playing.Subscribe(recP); idle.Subscribe(recI);
        playing.PlayItems(new[] { new QueueItem(0, "track", t.File("a.flac"), "A", "", "", 10000, 1) });
        await Task.Delay(1200);                                      // the playing zone has made its next ~3 s (its Recorder wants 3 s ahead)
        long startAt = AnnounceService.CommonStartUs(new[] { playing, idle });
        Assert.True(startAt - playing.Clock.NowUs > 2_000_000, "a playing zone's earliest moment is seconds ahead");
        var mp = new AnnounceMixer(chime: false) { StartAtUs = startAt }; var mi = new AnnounceMixer(chime: false) { StartAtUs = startAt };
        var v = new float[48000]; Array.Fill(v, 0.6f); mp.Push(v); mi.Push(v); mp.End(); mi.End();
        playing.BeginAnnounce(mp); idle.BeginAnnounce(mi);
        await Until(() => FirstVoice(recP.Messages, 0.55f) != null && FirstVoice(recI.Messages, 0.55f) != null, "both zones sent the voice");
        long a = FirstVoice(recP.Messages, 0.55f)!.Value, b = FirstVoice(recI.Messages, 0.55f)!.Value;
        Assert.InRange(Math.Abs(a - b), 0, 40_000);                  // within two frames of each other
        Assert.InRange(a, startAt - 20_000, startAt + 60_000);       // and at the agreed time, not before it
    }

    /// <summary>Server play time of the first frame whose peak reaches the voice level.</summary>
    private static long? FirstVoice(List<byte[]> msgs, float level)
    {
        List<byte[]> ms; lock (msgs) ms = msgs.ToList();
        foreach (var m in ms) if (m.Length > Wire.HeaderSize && (MsgType)m[5] == MsgType.Audio && Wire.TryDecodeAudio(m.AsSpan(Wire.HeaderSize), out var f, out _) && f!.Samples.Max(Math.Abs) >= level) return f.PlayAtUs;
        return null;
    }
    private sealed class Rec2 : IStreamSubscriber
    {
        public string Id => "rec2"; public int BufferDepthMs => 3000; public readonly List<byte[]> Messages = new();
        public void Send(byte[] m) { lock (Messages) Messages.Add(m); }
    }
    private static async Task Until(Func<bool> ok, string what, int ms = 9000) { var sw = System.Diagnostics.Stopwatch.StartNew(); while (sw.ElapsedMilliseconds < ms) { if (ok()) return; await Task.Delay(20); } Assert.Fail(what); }
}
