using System.Net.Http.Json;
using WavWiz.Server.Media;
namespace WavWiz.Server.Tests;

/// <summary>0.8.3: the "LIVE · 128 kbps AAC" line - the stream's own rate and codec (ICY headers, HLS master, ffmpeg's probe line), exposed on the now-playing payload.</summary>
public class Radio083LiveFormatTests
{
    [Theory]
    [InlineData("audio/mpeg", "MP3")] [InlineData("audio/aacp", "AAC")] [InlineData("audio/aac", "AAC")] [InlineData("audio/mp4", "AAC")] [InlineData("audio/ogg; codecs=vorbis", "Ogg")]
    [InlineData("audio/opus", "Opus")] [InlineData("audio/flac", "FLAC")] [InlineData("AUDIO/MPEG", "MP3")]
    public void Content_type_names_the_codec(string ct, string codec) => Assert.Equal(codec, RadioStreamInfo.CodecFromContentType(ct));

    [Theory] [InlineData(null)] [InlineData("")] [InlineData("text/html")] [InlineData("audio/x-scpls")]
    public void An_unknown_content_type_names_no_codec(string? ct) => Assert.Null(RadioStreamInfo.CodecFromContentType(ct));

    [Fact]
    public void Icy_headers_give_rate_and_codec_and_ignore_nonsense()
    {
        var h = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase) { ["icy-br"] = "128", ["Content-Type"] = "audio/aacp" };
        Assert.Equal(new RadioStreamInfo(128, "AAC"), RadioStreamInfo.FromHeaders(h));
        h["icy-br"] = "96,96"; Assert.Equal(96, RadioStreamInfo.FromHeaders(h).Kbps);          // some servers list every mount's rate
        h["icy-br"] = "0"; Assert.Null(RadioStreamInfo.FromHeaders(h).Kbps); h["icy-br"] = "abc"; Assert.Null(RadioStreamInfo.FromHeaders(h).Kbps); h["icy-br"] = "99999"; Assert.Null(RadioStreamInfo.FromHeaders(h).Kbps);
        Assert.Equal(new RadioStreamInfo(null, null), RadioStreamInfo.FromHeaders(new Dictionary<string, string>()));
    }

    [Fact]
    public void An_hls_master_playlist_gives_bandwidth_and_codecs()
    {
        var m = "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=65000,CODECS=\"mp4a.40.5\"\nlow.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=130000,CODECS=\"mp4a.40.2\"\nhigh.m3u8\n";
        Assert.Equal(new RadioStreamInfo(65, "AAC"), RadioStreamInfo.FromHlsMaster(m));         // the first variant is the one the decoder follows
        Assert.Equal(new RadioStreamInfo(64, "AAC"), RadioStreamInfo.FromHlsMaster("#EXT-X-STREAM-INF:BANDWIDTH=70000,AVERAGE-BANDWIDTH=64000,CODECS=\"avc1.4d401f,mp4a.40.2\"\nx.m3u8"));
        Assert.Equal("MP3", RadioStreamInfo.FromHlsMaster("#EXT-X-STREAM-INF:BANDWIDTH=128000,CODECS=\"mp4a.40.34\"\nx.m3u8")!.Codec);
        Assert.Null(RadioStreamInfo.FromHlsMaster("#EXTM3U\n#EXT-X-TARGETDURATION:10\n#EXTINF:10.0,Artist - Title\nseg1.aac\n"));   // a media playlist says nothing
    }

    [Fact]
    public void Ffmpegs_probe_line_is_the_fallback()
    {
        Assert.Equal(new RadioStreamInfo(128, "AAC"), RadioStreamInfo.FromFfmpegLine("  Stream #0:0: Audio: aac (LC), 44100 Hz, stereo, fltp, 128 kb/s"));
        Assert.Equal(new RadioStreamInfo(64, "MP3"), RadioStreamInfo.FromFfmpegLine("  Stream #0:0: Audio: mp3 (mp3float), 44100 Hz, stereo, fltp, 64 kb/s"));
        Assert.Equal(new RadioStreamInfo(null, "HE-AAC"), RadioStreamInfo.FromFfmpegLine("  Stream #0:0: Audio: aac (HE-AAC), 44100 Hz, stereo, fltp"));
        Assert.Equal("HE-AAC", RadioStreamInfo.FromFfmpegLine("Stream #0:0: Audio: aac (HE-AACv2), 48000 Hz, stereo, fltp")!.Codec);
        Assert.Null(RadioStreamInfo.FromFfmpegLine("Input #0, mp3, from 'pipe:0':")); Assert.Null(RadioStreamInfo.FromFfmpegLine("  Stream #0:0: Video: mjpeg, yuvj444p, 300x300, 90k tbr"));
    }

    [Fact]
    public void The_ffmpeg_fallback_reads_the_input_stream_only_not_the_f32le_output_wavwiz_asks_for()
    {
        var log = "Input #0, mp3, from 'pipe:0':\n  Duration: N/A, start: 0.000000, bitrate: 64 kb/s\n  Stream #0:0: Audio: mp3 (mp3float), 44100 Hz, stereo, fltp, 64 kb/s\nStream mapping:\n  Stream #0:0 -> #0:0 (mp3float (native) -> pcm_f32le (native))\nOutput #0, f32le, to 'pipe:':\n  Stream #0:0: Audio: pcm_f32le, 48000 Hz, stereo, flt, 3072 kb/s\n";
        Assert.Equal(new RadioStreamInfo(64, "MP3"), RadioStreamInfo.FromFfmpegInput(log));
        Assert.Null(RadioStreamInfo.FromFfmpegInput("Output #0, f32le, to 'pipe:':\n  Stream #0:0: Audio: pcm_f32le, 48000 Hz, stereo, flt, 3072 kb/s\n"));   // no input block
        Assert.Null(RadioStreamInfo.FromFfmpegInput(""));
    }

    private static byte[] Mp3(TempDir t) { TestMedia.Run("-f", "lavfi", "-i", "sine=frequency=500:sample_rate=44100:duration=20", "-ac", "2", "-b:a", "64k", t.File("r.mp3")); return File.ReadAllBytes(t.File("r.mp3")); }

    [Fact]
    public void The_decoder_reads_rate_and_codec_from_the_icy_headers_and_tells_the_server()
    {
        using var t = new TempDir(); using var srv = new FakeIcyServer(Mp3(t)) { IcyBr = "128", ContentType = "audio/aacp" };
        int fired = 0; using var d = new RadioDecoder(TestMedia.Ffmpeg, $"http://127.0.0.1:{srv.Port}/stream") { PrebufferFrames = 48000 / 4 }; d.Format += () => Interlocked.Increment(ref fired);
        var buf = new float[1920]; var sw = System.Diagnostics.Stopwatch.StartNew();
        while (d.StreamKbps == null && sw.Elapsed.TotalSeconds < 15) { d.Read(buf, 960); Thread.Sleep(5); }
        Assert.Equal(128, d.StreamKbps); Assert.Equal("AAC", d.StreamCodec); Assert.True(fired >= 1);
    }

    [Fact]
    public void Without_icy_headers_ffmpegs_probe_fills_in_the_rate_and_codec()
    {
        using var t = new TempDir(); using var srv = new FakeIcyServer(Mp3(t)) { ContentType = "text/plain" };      // no icy-br and a Content-Type that says nothing
        using var d = new RadioDecoder(TestMedia.Ffmpeg, $"http://127.0.0.1:{srv.Port}/stream") { PrebufferFrames = 48000 / 4 };
        var buf = new float[1920]; var sw = System.Diagnostics.Stopwatch.StartNew();
        while ((d.StreamKbps == null || d.StreamCodec == null) && sw.Elapsed.TotalSeconds < 15) { d.Read(buf, 960); Thread.Sleep(5); }
        Assert.Equal("MP3", d.StreamCodec); Assert.Equal(64, d.StreamKbps);
    }

    [Fact]
    public async Task The_now_playing_payload_and_the_zone_now_carry_liveKbps_and_liveCodec_for_radio_only()
    {
        await using var f = await ServerFixture.StartAsync(); var a = f.As(f.Token(Role.Admin));
        using var t = new TempDir(); using var srv = new FakeIcyServer(Mp3(t)) { IcyBr = "128", ContentType = "audio/aacp" };
        await using var pc = await FakePc.StartAsync(f, "pc-lf", "LF"); await pc.WaitConnected();
        long zid = (await a.GetJson("/api/v1/zones")).EnumerateArray().First(z => z.GetProperty("playerId").GetString() == "pc-lf").GetProperty("id").GetInt64();
        (await a.PostAsJsonAsync("/api/v1/groups", new { name = "Kitchen", deviceIds = new[] { zid } })).EnsureSuccessStatusCode();
        var st = await (await a.PostAsJsonAsync("/api/v1/radio", new { name = "Fake FM", url = $"http://127.0.0.1:{srv.Port}/stream" })).Json();
        long rid = st.TryGetProperty("id", out var idp) ? idp.GetInt64() : (await a.GetJson("/api/v1/radio")).EnumerateArray().First().GetProperty("id").GetInt64();
        (await a.PostAsJsonAsync("/api/v1/stream/play", new { kind = "radio", id = rid })).EnsureSuccessStatusCode();
        System.Text.Json.JsonElement now = default; var sw = System.Diagnostics.Stopwatch.StartNew();
        while (sw.ElapsedMilliseconds < 40000)
        {
            var g = await a.GetJson("/api/v1/groups");
            now = g.EnumerateArray().Select(x => x.GetProperty("now")).FirstOrDefault(n => n.ValueKind == System.Text.Json.JsonValueKind.Object && n.TryGetProperty("liveKbps", out var k) && k.ValueKind == System.Text.Json.JsonValueKind.Number);
            if (now.ValueKind == System.Text.Json.JsonValueKind.Object) break; await Task.Delay(200);
        }
        Assert.Equal(System.Text.Json.JsonValueKind.Object, now.ValueKind);
        Assert.Equal(128, now.GetProperty("liveKbps").GetInt32()); Assert.Equal("AAC", now.GetProperty("liveCodec").GetString());
    }
}
