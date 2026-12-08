using WavWiz.Server;
using WavWiz.Server.Library;
namespace WavWiz.Server.Tests;

/// <summary>0.8.3 (Trevor: "Hollywood" had no length in the station queue): MP3s whose first "frame" after the tag is a false Layer I header.</summary>
public class Mp3Probe083Tests
{
    // ID3v2 tag (64 bytes of padding), then junk that looks like an MPEG-1 Layer I header (what TagLib# syncs on), then 300 real
    // MPEG-1 Layer III 128 kbit/s 44.1 kHz frames (417 bytes each), then an ID3v1 tag.
    internal static void FalseSyncMp3(string path, int frames = 300, bool xing = false)
    {
        using var f = File.Create(path);
        f.Write(new byte[] { (byte)'I', (byte)'D', (byte)'3', 3, 0, 0, 0, 0, 0, 64 }); f.Write(new byte[64]);
        f.Write(new byte[] { 0xFF, 0xFF, 0x10, 0x00 }); f.Write(new byte[200]);          // false Layer I sync + junk
        for (int i = 0; i < frames; i++)
        {
            var fr = new byte[417]; fr[0] = 0xFF; fr[1] = 0xFB; fr[2] = 0x90; fr[3] = 0x00;
            if (xing && i == 0) { var x = 4 + 32; "Xing"u8.ToArray().CopyTo(fr, x); fr[x + 7] = 1; var n = frames - 1; fr[x + 8] = (byte)(n >> 24); fr[x + 9] = (byte)(n >> 16); fr[x + 10] = (byte)(n >> 8); fr[x + 11] = (byte)n; }
            f.Write(fr);
        }
        var v1 = new byte[128]; "TAG"u8.ToArray().CopyTo(v1, 0); f.Write(v1);
    }

    [Fact]
    public void Probe_skips_a_false_layer_1_header_and_measures_the_real_frames()
    {
        using var t = new TempDir(); var p = t.File("hollywood.mp3"); FalseSyncMp3(p);
        var r = Mp3Probe.Probe(p);
        Assert.NotNull(r); Assert.InRange(r!.DurationMs, 7700, 7950);   // 300 x 1152 / 44100 = 7.84 s
        Assert.Equal(128, r.BitrateKbps); Assert.Equal(44100, r.SampleRate); Assert.Equal("MPEG Version 1 Audio, Layer 3", r.Codec);
    }

    [Fact]
    public void Probe_uses_the_xing_frame_count_when_there_is_one()
    {
        using var t = new TempDir(); var p = t.File("vbr.mp3"); FalseSyncMp3(p, 300, xing: true);
        var r = Mp3Probe.Probe(p);
        Assert.NotNull(r); Assert.Equal(299L * 1152 * 1000 / 44100, r!.DurationMs);
    }

    [Fact]
    public void Probe_returns_null_for_a_file_with_no_audio_frames()
    {
        using var t = new TempDir(); var p = t.File("junk.mp3"); File.WriteAllBytes(p, new byte[] { 0xFF, 0xFF, 0x10, 0x00 }.Concat(new byte[5000]).ToArray());
        Assert.Null(Mp3Probe.Probe(p));
    }

    [Fact]
    public void A_song_stored_with_no_length_is_re_read_once_and_gets_its_length()
    {
        using var t = new TempDir(); var db = new Db(t.File("u.db")); db.Migrate(); var lib = new LibraryService(db);
        var music = Directory.CreateDirectory(t.File("music")).FullName; var p = Path.Combine(music, "Madonna - Hollywood.mp3"); FalseSyncMp3(p);
        lib.AddRoot(music); var r1 = lib.Scan();
        var d1 = Convert.ToInt64(db.Scalar("SELECT duration_ms FROM track WHERE path=$p", ("$p", p)) ?? 0L);
        Assert.InRange(d1, 7700, 7950);                                    // read right the first time (TagLib# alone stored 0)
        db.Exec("UPDATE track SET duration_ms=0, bitrate=0 WHERE path=$p", ("$p", p)); db.DeleteSetting("library.durread");   // a row from an older build
        lib.Scan();
        Assert.InRange(Convert.ToInt64(db.Scalar("SELECT duration_ms FROM track WHERE path=$p", ("$p", p)) ?? 0L), 7700, 7950);
        Assert.Equal("true", db.Setting("library.durread"));
    }

    /// <summary>Opt-in: WW_MP3_PROBE = a folder of real MP3s; prints TagLib# and Mp3Probe lengths side by side.</summary>
    [Fact]
    public void Real_files_side_by_side()
    {
        if (Environment.GetEnvironmentVariable("WW_MP3_PROBE") is not { Length: > 0 } dir || !Directory.Exists(dir)) return;
        foreach (var f in Directory.GetFiles(dir, "*.mp3"))
        {
            using var tf = TagLib.File.Create(f, TagLib.ReadStyle.Average); var r = Mp3Probe.Probe(f);
            Console.WriteLine($"PROBE {Path.GetFileName(f)} taglib={(long)tf.Properties.Duration.TotalMilliseconds}ms {tf.Properties.Description} {tf.Properties.AudioBitrate}k | probe={r}");
        }
    }
}
