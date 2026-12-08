namespace WavWiz.Server.Library;

/// <summary>
/// 0.8.3 (Trevor: "Hollywood" showed no length in a station queue). Some MP3s carry junk or padding after the ID3v2 tag that happens to
/// look like an MPEG-1 Layer I frame header. TagLib# syncs on that false header, reports "MPEG Version 1 Audio, Layer 1" with bitrate 0, and
/// the song is stored with duration 0 (9 songs in the PCBOXV2 library as of Dec 7 2026). This probe finds the real audio: a frame header
/// that is followed by a second valid header exactly one frame later, then reads the Xing / Info / VBRI frame count (VBR) or falls back to
/// audio bytes / bitrate (CBR). Read-only; never throws.
/// </summary>
public static class Mp3Probe
{
    public sealed record Result(long DurationMs, int BitrateKbps, int SampleRate, int Channels, string Codec);

    static readonly int[,] BrV1 = { { 0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448 },   // layer I
                                    { 0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384 },      // layer II
                                    { 0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320 } };     // layer III
    static readonly int[,] BrV2 = { { 0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256 },
                                    { 0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160 },
                                    { 0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160 } };
    static readonly int[] SrV1 = { 44100, 48000, 32000 };

    record struct Hdr(int Version, int Layer, int Bitrate, int SampleRate, int Length, int Samples, int Channels);   // Version 1, 2 or 25 (2.5)

    static Hdr? Parse(byte[] b, int i)
    {
        if (i + 4 > b.Length || b[i] != 0xFF || (b[i + 1] & 0xE0) != 0xE0) return null;
        int ver = (b[i + 1] >> 3) & 3, lay = (b[i + 1] >> 1) & 3, bri = (b[i + 2] >> 4) & 15, sri = (b[i + 2] >> 2) & 3, pad = (b[i + 2] >> 1) & 1, mode = (b[i + 3] >> 6) & 3;
        if (ver == 1 || lay == 0 || bri == 0 || bri == 15 || sri == 3) return null;
        int version = ver == 3 ? 1 : ver == 2 ? 2 : 25, layer = 4 - lay;
        int br = (version == 1 ? BrV1 : BrV2)[layer - 1, bri], sr = SrV1[sri] / (version == 1 ? 1 : version == 2 ? 2 : 4);
        int samples = layer == 1 ? 384 : layer == 2 || version == 1 ? 1152 : 576;
        int len = layer == 1 ? (12 * br * 1000 / sr + pad) * 4 : samples / 8 * br * 1000 / sr + pad;
        return len < 21 ? null : new Hdr(version, layer, br, sr, len, samples, mode == 3 ? 1 : 2);
    }

    static int Be32(byte[] b, int i) => (b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3];

    /// <summary>Probe an MP3 file. Null when no two consecutive frames are found in the first 1 MB after the tag.</summary>
    public static Result? Probe(string path)
    {
        try
        {
            using var fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            long fileLen = fs.Length; int start = 0;
            var head = new byte[10];
            if (fs.Read(head, 0, 10) == 10 && head[0] == 'I' && head[1] == 'D' && head[2] == '3')
                start = 10 + ((head[6] & 0x7F) << 21 | (head[7] & 0x7F) << 14 | (head[8] & 0x7F) << 7 | (head[9] & 0x7F)) + ((head[5] & 0x10) != 0 ? 10 : 0);
            fs.Position = Math.Min(start, fileLen);
            var buf = new byte[(int)Math.Min(1 << 20, Math.Max(0, fileLen - fs.Position))];
            int got = 0; while (got < buf.Length) { int n = fs.Read(buf, got, buf.Length - got); if (n <= 0) break; got += n; }
            for (int i = 0; i + 4 <= got; i++)
            {
                if (Parse(buf, i) is not Hdr h) continue;
                // a real frame is followed by another header of the same version / layer / sample rate exactly one frame later (twice, to be sure)
                if (Parse(buf, i + h.Length) is not Hdr h2 || h2.Version != h.Version || h2.Layer != h.Layer || h2.SampleRate != h.SampleRate) continue;
                if (i + h.Length + h2.Length + 4 <= got && Parse(buf, i + h.Length + h2.Length) is not Hdr) continue;
                long audioStart = start + i, audioEnd = fileLen;
                fs.Position = Math.Max(0, fileLen - 128); var tail = new byte[3];
                if (fileLen >= 128 && fs.Read(tail, 0, 3) == 3 && tail[0] == 'T' && tail[1] == 'A' && tail[2] == 'G') audioEnd -= 128;   // ID3v1
                long frames = 0;
                if (h.Layer == 3)
                {
                    int side = h.Version == 1 ? (h.Channels == 1 ? 17 : 32) : (h.Channels == 1 ? 9 : 17), x = i + 4 + side;
                    if (x + 12 <= got && ((buf[x] == 'X' && buf[x + 1] == 'i' && buf[x + 2] == 'n' && buf[x + 3] == 'g') || (buf[x] == 'I' && buf[x + 1] == 'n' && buf[x + 2] == 'f' && buf[x + 3] == 'o')) && (Be32(buf, x + 4) & 1) != 0)
                        frames = (uint)Be32(buf, x + 8);
                    else if (i + 36 + 18 <= got && buf[i + 36] == 'V' && buf[i + 37] == 'B' && buf[i + 38] == 'R' && buf[i + 39] == 'I')
                        frames = (uint)Be32(buf, i + 36 + 14);
                }
                long ms; int kbps = h.Bitrate;
                if (frames > 0) { ms = frames * h.Samples * 1000L / h.SampleRate; if (ms > 0) kbps = (int)Math.Round((audioEnd - audioStart) * 8.0 / ms); }
                else ms = (audioEnd - audioStart) * 8L / h.Bitrate;   // CBR: bytes / bitrate (kbit/s = bit/ms)
                if (ms <= 0) return null;
                string v = h.Version == 1 ? "1" : h.Version == 2 ? "2" : "2.5", l = h.Layer == 1 ? "1" : h.Layer == 2 ? "2" : "3";
                return new Result(ms, kbps, h.SampleRate, h.Channels, $"MPEG Version {v} Audio, Layer {l}");
            }
            return null;
        }
        catch { return null; }
    }
}
