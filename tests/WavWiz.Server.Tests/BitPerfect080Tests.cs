using WavWiz.Core.Protocol;
using WavWiz.Core.Stream;
using WavWiz.Server;
using WavWiz.Server.Media;
using WavWiz.Server.Playback;
using WavWiz.Server.Zones;
using WavWiz.PlayerCore;
using WavWiz.PlayerCore.Linux;
using WavWiz.Core.Clock;
using System.Net.Http.Json;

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

    // ---------------- player side ----------------
    internal sealed class ExactSink(SinkRender r, IMonotonicClock c, int rate, bool hw) : IAudioSink, IExactSink
    {
        private readonly CaptureSink _inner = new(r, c, rate);
        public int MixRate => rate; public double ReportedLatencyMs => 5; public string How => "test-exclusive"; public bool HasHardwareVolume => hw;
        public double? HwVol; public bool? HwMute;
        public void SetHardwareVolume(double p, bool m) { HwVol = p; HwMute = m; }
        public void Start() => _inner.Start(); public void Dispose() => _inner.Dispose();
        public event Action<string>? Faulted { add { } remove { } }
    }
    internal sealed class ExactOutputs(bool hw, string? refuse = null) : IOutputProvider, IExactOutputs
    {
        private readonly CaptureOutputProvider _cap = new();
        public List<OutputInfo> Outputs => _cap.Outputs; public ExactSink? Last; public List<int> Rates = new();
        public IReadOnlyList<OutputInfo> List() => _cap.List(); public string? DefaultEndpointId => _cap.DefaultEndpointId;
        public IAudioSink Open(string id, SinkRender r) => _cap.Open(id, r);
        public IAudioSink OpenExact(string id, int rate, SinkRender r) { if (refuse != null) throw new BitPerfectUnavailableException(refuse); Rates.Add(rate); return Last = new ExactSink(r, new StopwatchClock(), rate, hw); }
    }
    static async Task Until(Func<bool> c, string what, int ms = 10000) { var sw = System.Diagnostics.Stopwatch.StartNew(); while (!c() && sw.ElapsedMilliseconds < ms) await Task.Delay(50); Assert.True(c(), "timed out: " + what); }

    [Theory]
    [InlineData(true, null)]
    [InlineData(false, null)]
    [InlineData(true, "another app is using this DAC in exclusive mode")]
    public async Task Turning_bit_perfect_on_reopens_the_output_exclusively_and_the_card_shows_what_it_does(bool hw, string? refuse)
    {
        await using var f = await ServerFixture.StartAsync();
        var r = await f.Http.PostAsJsonAsync("/api/v1/auth/pair-player", new { playerId = "pc-bp", name = "pc-bp" }); r.EnsureSuccessStatusCode();
        var tok = (await r.Json()).GetProperty("token").GetString()!;
        var outs = new ExactOutputs(hw, refuse); outs.Outputs.Clear(); outs.Outputs.Add(new OutputInfo("ep-dac", "USB DAC", "usb", null, true, true)); outs.Outputs.Add(new OutputInfo("ep-bt", "BT", "bluetooth", "AA:BB:CC:DD:EE:FF", true, false));
        var client = new PlayerClient(new PlayerClientOptions { Host = "127.0.0.1", AudioPort = f.Server.S.Audio.Port, PlayerId = "pc-bp", Name = "pc-bp", Token = () => tok, Outputs = outs });
        using var cts = new CancellationTokenSource(); var run = Task.Run(() => client.RunAsync(cts.Token));
        try
        {
            await Until(() => f.Server.S.Zones.Zones().Any(z => z.PlayerId == "pc-bp" && z.Connected && z.Outputs.Any(o => o.Active)), "connected with an active output");
            var sess = f.Server.S.Audio.Get("pc-bp")!; Assert.True(sess.SpeaksBitPerfect);
            var dac = f.Server.S.Zones.Zones().First(z => z.PlayerId == "pc-bp").Outputs.First(o => o.EndpointId == "ep-dac");
            var bt = f.Server.S.Zones.Zones().First(z => z.PlayerId == "pc-bp").Outputs.First(o => o.EndpointId == "ep-bt");
            Assert.Null(dac.BitPerfectCannot); Assert.Contains("Bluetooth", bt.BitPerfectCannot); Assert.False(dac.BitPerfect);
            Assert.Contains("Bluetooth", f.Server.S.Zones.SetBitPerfect(bt.DeviceId, true, null));
            Assert.Equal("volume must be dac or fixed", f.Server.S.Zones.SetBitPerfect(dac.DeviceId, true, "loud"));
            Assert.Null(f.Server.S.Zones.SetBitPerfect(dac.DeviceId, true, "dac"));
            if (refuse != null)
            {
                await Until(() => client.BitPerfectStatus?.StartsWith("off:") == true, "refused");
                Assert.Equal("off:" + refuse, client.BitPerfectStatus); Assert.False(client.Engine.BitPerfect);
                await Until(() => f.Server.S.Zones.Zones().First(z => z.PlayerId == "pc-bp").Outputs.First(o => o.EndpointId == "ep-dac").BitPerfectState?.Contains("not active") == true, "card says why");
                return;
            }
            await Until(() => client.BitPerfectStatus?.StartsWith("on:48000:test-exclusive") == true, "exclusive at the idle stream rate");
            Assert.True(client.Engine.BitPerfect); Assert.Equal(48000, outs.Rates.Last()); Assert.Equal(192000, sess.NativeMaxRate);
            if (hw) { await Until(() => outs.Last!.HwVol != null, "DAC volume set"); Assert.DoesNotContain(PlayerClient.NoDacVol, client.BitPerfectStatus); }
            else Assert.Contains(PlayerClient.NoDacVol, client.BitPerfectStatus);
            await Until(() => f.Server.S.Zones.Zones().First(z => z.PlayerId == "pc-bp").Outputs.First(o => o.EndpointId == "ep-dac").BitPerfectState?.StartsWith("Bit-perfect 48 kHz") == true, "card shows it");
            using var admin = f.As(f.Token(Role.Admin));
            var put = await admin.PutAsJsonAsync($"/api/v1/outputs/{Uri.EscapeDataString(dac.DeviceId)}/bitperfect", new { on = false }); put.EnsureSuccessStatusCode();
            await Until(() => client.BitPerfectStatus == null && !client.Engine.BitPerfect, "off again");
            Assert.Equal(0, sess.NativeMaxRate);
            Assert.Equal(404, (int)(await admin.PutAsJsonAsync("/api/v1/outputs/nope/bitperfect", new { on = true })).StatusCode);
            Assert.Equal(400, (int)(await admin.PutAsJsonAsync($"/api/v1/outputs/{Uri.EscapeDataString(dac.DeviceId)}/bitperfect", new { })).StatusCode);
        }
        finally { cts.Cancel(); try { await run; } catch { } }
    }

    [Fact]
    public void Exact_sample_packing_keeps_the_24_bit_value()
    {
        int[] vals = { 0, 1, -1, 4194304, 8388607, -8388608, 123456, -654321 };
        var fl = vals.Select(v => v / 8388608f).ToArray();
        var b32 = new byte[fl.Length * 4]; AlsaSink.ExactPack(fl, 10, b32);
        var b24 = new byte[fl.Length * 3]; AlsaSink.ExactPack(fl, 32, b24);
        var b16 = new byte[fl.Length * 2]; AlsaSink.ExactPack(fl, 2, b16);
        for (int i = 0; i < vals.Length; i++)
        {
            Assert.Equal(vals[i] << 8, BitConverter.ToInt32(b32, i * 4));
            int v24 = b24[i * 3] | b24[i * 3 + 1] << 8 | (sbyte)b24[i * 3 + 2] << 16; Assert.Equal(vals[i], v24);
            Assert.Equal((short)(vals[i] >> 8), BitConverter.ToInt16(b16, i * 2));
        }
        // the wire itself is exact now: 24-bit values survive encode / decode (was off by one LSB in the top half)
        var m = Wire.EncodeAudio(0, 0, 1, fl); Wire.TryReadHeader(m, out var h, out _); Wire.TryDecodeAudio(m.AsSpan(Wire.HeaderSize, (int)h.PayloadLen), out var fr, out _);
        Assert.Equal(fl, fr!.Samples.Take(fl.Length).ToArray());
        Assert.Equal(-1, AlsaMixer.Pick(Array.Empty<string>())); Assert.Equal(1, AlsaMixer.Pick(new[] { "Mic", "PCM" })); Assert.Equal(0, AlsaMixer.Pick(new[] { "Weird" }));
        Assert.Equal(0, AlsaMixer.ValueFor(100, true, -10239, 400)); Assert.Equal(-2500, AlsaMixer.ValueFor(50, true, -10239, 0)); Assert.Equal(-10239, AlsaMixer.ValueFor(0, true, -10239, 0));
        Assert.Equal(64, AlsaMixer.ValueFor(50, false, 0, 127)); Assert.Equal("hw:CARD=Device,DEV=0", AlsaOutputProvider.HwName(new AlsaDevice("alsa:hw:Device,0", "plughw:CARD=Device,DEV=0", "USB", "usb", 1, 0, "Device")));
        Assert.Null(AlsaOutputProvider.HwName(new AlsaDevice("alsa:default", "default", "Default", "other")));
    }
}
