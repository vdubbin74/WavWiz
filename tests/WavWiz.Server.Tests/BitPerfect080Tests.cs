using WavWiz.Core.Protocol;
using WavWiz.Core.Stream;
using WavWiz.Server;
using WavWiz.Server.Media;
using WavWiz.Server.Playback;
using WavWiz.Server.Zones;

namespace WavWiz.Server.Tests;

/// <summary>0.8.0 per-output bit-perfect on the server: the setting, the per-track native rate, the rate-change boundary and the re-subscribe.</summary>
public class BitPerfect080Tests
{
    private sealed class Sub(string id, int native) : IStreamSubscriber
    {
        public string Id => id; public int BufferDepthMs => 3000; public int MaxRate => 48000; public int NativeMaxRate { get; set; } = native;
        public readonly List<byte[]> Got = new(); public void Send(byte[] m) { lock (Got) Got.Add(m); }
        public List<int> EpochRates() { lock (Got) return Got.Where(m => Wire.TryReadHeader(m, out var h, out _) && h.Type == MsgType.Epoch).Select(m => { Wire.TryReadHeader(m, out var h, out _); Wire.TryDecodeEpoch(m.AsSpan(Wire.HeaderSize, (int)h.PayloadLen), out _, out _, out var r); return r; }).ToList(); }
    }
    private sealed class Tone(int frames) : IPcmDecoder
    {
        private int _left = frames;
        public int Read(Span<float> dst, int n) { n = Math.Min(n, _left); dst[..(n * 2)].Fill(0.25f); _left -= n; return n; }
        public bool Finished => _left == 0; public string? Error => null; public void Dispose() { }
    }

    [Fact]
    public void Prefs_parse_serialize_and_who_can_be_bit_perfect()
    {
        var d = BitPerfect.Parse("{\"usb:1\":{\"volume\":\"fixed\"},\"usb:2\":{},\"x\":{\"volume\":\"loud\"}}");
        Assert.Equal("fixed", d["usb:1"].Volume); Assert.Equal("dac", d["usb:2"].Volume); Assert.Equal("dac", d["x"].Volume);
        Assert.Equal(d.Keys.OrderBy(k => k), BitPerfect.Parse(BitPerfect.Serialize(d)).Keys.OrderBy(k => k));
        Assert.Empty(BitPerfect.Parse("not json")); Assert.Empty(BitPerfect.Parse("[1]")); Assert.Empty(BitPerfect.Parse(null));
        Assert.Null(BitPerfect.CannotReason("usb", "pc-1", true));
        Assert.Contains("Bluetooth", BitPerfect.CannotReason("bluetooth", "pc-1", true));
        Assert.Contains("Update WavWiz Player", BitPerfect.CannotReason("usb", "pc-1", false));
        foreach (var p in new[] { "airplay:a", "cast:b", "dlna:c" }) Assert.NotNull(BitPerfect.CannotReason("other", p, true));
        Assert.Equal("Bit-perfect 44.1 kHz (exclusive)", BitPerfect.Describe("on:44100:exclusive"));
        Assert.Equal("Bit-perfect 192 kHz (hw:1,0)", BitPerfect.Describe("on:192000:hw:1,0"));
        Assert.Equal("Bit-perfect not active: the DAC is in use by another app", BitPerfect.Describe("off:the DAC is in use by another app"));
        Assert.Null(BitPerfect.Describe(null));
    }

    [Fact]
    public void Open_rate_is_the_files_own_rate_only_when_a_bit_perfect_output_listens()
    {
        Assert.Equal(44100, Conductor.OpenRateFor(44100, 48000, 192000));
        Assert.Equal(48000, Conductor.OpenRateFor(44100, 48000, 0));
        Assert.Equal(96000, Conductor.OpenRateFor(192000, 96000, 96000));   // the output tops out below the file: the shared rate
        Assert.Equal(48000, Conductor.OpenRateFor(0, 48000, 192000));       // unknown rate (or not a file)
        Assert.Equal(Loudness.ValidFrames(new TrackTags(null, null, null, null, 44100, 44100), 0, 44100), 44100);
        Assert.Equal(Loudness.ValidFrames(new TrackTags(null, null, null, null, 44100, 44100), 0), 48000);
        Assert.Equal(Loudness.ValidFrames(new TrackTags(null, null, null, null, 96000, 96000), 500, 96000), 48000);
    }

    [Fact]
    public void QueueSource_ends_at_a_rate_change_and_names_the_next_index()
    {
        var items = new[] { new QueueItem(1, "track", "a", "A", "", "", 1000, 1), new QueueItem(2, "track", "b", "B", "", "", 1000, 2), new QueueItem(3, "track", "c", "C", "", "", 1000, 3) };
        int[] rates = { 44100, 44100, 96000 };
        var src = new QueueSource(items, 0, 0, RepeatMode.Off, (it, _) => new Tone(1000)) { Rate = 44100, SharedRate = 48000, RateOf = it => rates[it.Id - 1] };
        var buf = new float[10_000 * 2]; int got = 0;
        for (int i = 0; i < 10 && !src.Ended; i++) got += src.Read(buf.AsSpan(got * 2), 500);
        Assert.Equal(2000, got);                       // A and B join gaplessly (same rate); C does not
        Assert.True(src.Ended); Assert.Equal(2, src.RateBreakIndex); Assert.Equal(48000, src.SharedRate);
        var plain = new QueueSource(items, 0, 0, RepeatMode.Off, (it, _) => new Tone(1000)) { Rate = 48000 };
        got = 0; for (int i = 0; i < 10 && !plain.Ended; i++) got += plain.Read(buf.AsSpan(got * 2), 500);
        Assert.Equal(3000, got); Assert.Null(plain.RateBreakIndex); Assert.Equal(48000, plain.SharedRate);
    }

    [Fact]
    public void A_bit_perfect_listener_makes_the_zone_play_the_files_rate_and_leaving_or_toggling_restores_48k()
    {
        using var t = new TempDir(); var db = new Db(t.File("u.db")); db.Migrate();
        using var c = new Conductor(db, new EventHub(), "ffmpeg") { LeadMs = 300 };
        c.OpenOverride = (it, ms) => new Tone(44100 * 60);
        c.NativeRateOverride = it => it.Title == "Hi" ? 192000 : 44100;
        var pc = new Sub("pc", 0); c.Subscribe(pc);
        c.PlayItems(new[] { new QueueItem(0, "track", "/x/a.flac", "CD", "X", "Y", 60_000, 1), new QueueItem(0, "track", "/x/b.flac", "Hi", "X", "Y", 60_000, 2) });
        Assert.Equal(48000, c.Engine.Rate);
        var dac = new Sub("dac", 192000); c.Subscribe(dac);       // joins: the zone restarts at the file's own rate
        Assert.Equal(44100, c.Engine.Rate); Assert.Equal(48000, c.Engine.SharedRate);
        Assert.Equal(44100, dac.EpochRates().Last()); Assert.Equal(48000, pc.EpochRates().Last());
        dac.NativeMaxRate = 0; c.Resubscribe(dac);                 // switched off on its card
        Assert.Equal(48000, c.Engine.Rate); Assert.Equal(48000, dac.EpochRates().Last());
        dac.NativeMaxRate = 192000; c.Resubscribe(dac); Assert.Equal(44100, c.Engine.Rate);
        c.Unsubscribe("dac"); Assert.Equal(48000, c.Engine.Rate);  // the last bit-perfect listener left
        c.Subscribe(dac); c.Next(); Assert.Equal(192000, c.Engine.Rate); Assert.Equal(192000, dac.EpochRates().Last()); Assert.Equal(48000, pc.EpochRates().Last());
    }
}
