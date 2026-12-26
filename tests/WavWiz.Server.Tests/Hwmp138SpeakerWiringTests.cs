using System.Buffers.Binary;
using System.Net;
using System.Text;
using WavWiz.Core.Cast;
using WavWiz.Core.Clock;
using WavWiz.Core.Dlna;
using WavWiz.Core.Protocol;
using WavWiz.Dsp;
using WavWiz.Server.Api;
using WavWiz.Server.Dlna;
using WavWiz.Server.Dsp;
using WavWiz.Server.Net;
using WavWiz.Server.Playback;
using WavWiz.Server.Zones;

namespace WavWiz.Server.Tests;

public class Hwmp138SpeakerWiringTests
{
    private sealed class FakeClock : IMonotonicClock
    {
        public long NowUs { get; set; } = 1_000_000;
    }

    private sealed class StubHttpHandler : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
            => Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent("<s:Envelope xmlns:s=\"http://schemas.xmlsoap.org/soap/envelope/\"><s:Body></s:Body></s:Envelope>", Encoding.UTF8, "text/xml")
            });
    }

    private static byte[] MakeAudioFrame(uint epoch, long playAtUs, float left, float right)
    {
        var samples = new float[CastSink.FrameSamples * 2];
        for (int i = 0; i < CastSink.FrameSamples; i++) { samples[i * 2] = left; samples[i * 2 + 1] = right; }
        return Wire.EncodeAudio(epoch, playAtUs, 0, samples);
    }

    private static (double rmsL, double rmsR) RmsStereo(byte[] pcm)
    {
        double sumL = 0, sumR = 0; int n = pcm.Length / 4;
        for (int i = 0; i < n; i++)
        {
            double l = BinaryPrimitives.ReadInt16LittleEndian(pcm.AsSpan(i * 4)) / 32767.0;
            double r = BinaryPrimitives.ReadInt16LittleEndian(pcm.AsSpan(i * 4 + 2)) / 32767.0;
            sumL += l * l; sumR += r * r;
        }
        return (Math.Sqrt(sumL / n), Math.Sqrt(sumR / n));
    }

    [Fact]
    public async Task CastSink_PcmTransform_applies_DspChain_trim_channel_and_direct()
    {
        var clock = new FakeClock();
        await using var sink = new CastSink("dlna:test", clock) { LatencyMs = 0, DelayMs = 0 };
        var dsp = new DspChain(CastSink.Rate);
        sink.PcmTransform = (pcm, frames) => dsp.Process(pcm, frames);

        // 1. Trim -6 dB + Channel = Left (copies L to both channels, attenuates by ~0.5); feed 3 frames so anti-click ramp settles
        dsp.SetPreset(DspPreset.Flat with { TrimDb = -6.0, Channel = "left" });
        sink.Send(Wire.EncodeEpoch(1, 0, 1_000_000));
        byte[] pcmLeft = Array.Empty<byte>();
        for (int i = 0; i < 3; i++) { long t = 2_000_000 + i * 20_000L; sink.Send(MakeAudioFrame(1, t, 0.8f, 0.0f)); pcmLeft = sink.Slot(t); }
        var (l1, r1) = RmsStereo(pcmLeft);
        Assert.InRange(l1, 0.35, 0.45);
        Assert.InRange(r1, 0.35, 0.45);

        // 2. Direct = true bypasses Trim (-6 dB) so level returns near 0.8
        dsp.SetPreset(DspPreset.Flat with { TrimDb = -6.0, Channel = "both", Direct = true });
        byte[] pcmDirect = Array.Empty<byte>();
        for (int i = 0; i < 3; i++) { long t = 2_100_000 + i * 20_000L; sink.Send(MakeAudioFrame(1, t, 0.8f, 0.0f)); pcmDirect = sink.Slot(t); }
        var (l2, r2) = RmsStereo(pcmDirect);
        Assert.InRange(l2, 0.75, 0.85);
        Assert.InRange(r2, 0.0, 0.02);
    }

    [Fact]
    public async Task DlnaOutputs_wires_PcmTransform_and_SetDsp_and_live_delay()
    {
        var dbPath = Path.Combine(Path.GetTempPath(), "hwmp138-dlna-" + Guid.NewGuid().ToString("N") + ".db");
        try
        {
            var db = new Db(dbPath); db.Migrate();
            var ev = new EventHub();
            var clock = new FakeClock();
            using var cond = new Conductor(db, ev, TestMedia.Ffmpeg, clock);
            using var reg = ConductorRegistry.Single(cond);
            using var http = new HttpClient(new StubHttpHandler());
            await using var outs = new DlnaOutputs(reg, http) { BindAddress = () => "127.0.0.1", WatchMs = 60_000, LatencyMs = 0 };
            var dev = new DlnaDevice("uuid:tv-1", "Living Room TV", "LG", "OLED", "http://127.0.0.1:9999/desc.xml",
                "127.0.0.1", "http://127.0.0.1:9999/av", "http://127.0.0.1:9999/rc");

            var o = await outs.ConnectAsync(dev, delayMs: 25, volume: 60, subscribe: false);
            Assert.NotNull(o.Sink.PcmTransform);

            // SetDsp applies Trim -12 dB (~0.25x) to the DLNA sink's audio
            Assert.True(outs.SetDsp("tv-1", DspPreset.Flat with { TrimDb = -12.0 }, 60));
            o.Sink.Send(Wire.EncodeEpoch(1, 0, 1_000_000));
            byte[] pcm = Array.Empty<byte>();
            for (int i = 0; i < 3; i++) { long t = 3_000_000 + i * 20_000L; o.Sink.Send(MakeAudioFrame(1, t + 25_000, 0.8f, 0.8f)); pcm = o.Sink.Slot(t); }
            var (l, r) = RmsStereo(pcm);
            Assert.InRange(l, 0.17, 0.24);
            Assert.InRange(r, 0.17, 0.24);

            // Live delay update changes Sink.DelayMs immediately
            Assert.True(outs.SetDelay("tv-1", 145));
            Assert.Equal(145, o.DelayMs);
            Assert.Equal(145, o.Sink.DelayMs);
        }
        finally
        {
            try { File.Delete(dbPath); } catch { }
        }
    }

    [Fact]
    public async Task External_speakers_report_online_health_and_link_type()
    {
        var dbPath = Path.Combine(Path.GetTempPath(), "hwmp138-health-" + Guid.NewGuid().ToString("N") + ".db");
        try
        {
            var db = new Db(dbPath); db.Migrate();
            var ev = new EventHub();
            var dsp = new DspService(db);
            var clock = new FakeClock();
            using var cond = new Conductor(db, ev, TestMedia.Ffmpeg, clock);
            var cfg = new ServerConfig { DataDir = Path.GetTempPath(), BindAddress = "127.0.0.1", AudioPort = 0, ClockPort = 0, HttpPort = 0 };
            var auth = new AuthService(db);
            using var ch = new ClockHost(cfg, clock);
            await using var host = new AudioHost(cfg, auth, clock, ch);
            var zm = new ZoneManager(db, host, cond, ev, dsp);
            zm.ExternalOnline = pid => pid is "airplay:sonos1" or "dlna:tv1" or "cast:nest1";

            foreach (var (pid, name) in new[] { ("airplay:sonos1", "Sonos"), ("dlna:tv1", "LG TV"), ("cast:nest1", "Nest") })
            {
                db.Exec("INSERT INTO player(id,name,machine_name,app_version,last_seen_at,link_type) VALUES($i,$n,'ext','1','2026-01-01T00:00:00Z','ext')", ("$i", pid), ("$n", name));
                db.Insert("INSERT INTO zone(name,player_id,sort,volume,active_output_device_id) VALUES($n,$p,1,50,$p)", ("$n", name), ("$p", pid));
                db.Exec("INSERT INTO output_device(id,kind,friendly_name) VALUES($d,'other',$n)", ("$d", pid), ("$n", name));
                db.Exec("INSERT INTO output_endpoint(output_device_id,player_id,win_endpoint_id,last_seen_at,connected) VALUES($d,$d,'ext','2026-01-01T00:00:00Z',1)", ("$d", pid));
            }

            var zones = zm.Zones();
            var ap = zones.Single(z => z.PlayerId == "airplay:sonos1");
            var dl = zones.Single(z => z.PlayerId == "dlna:tv1");
            var ca = zones.Single(z => z.PlayerId == "cast:nest1");

            Assert.Equal("AirPlay", ap.Link);
            Assert.Equal("DLNA", dl.Link);
            Assert.Equal("Cast", ca.Link);
            Assert.Equal("green", ap.Health);
            Assert.Equal("green", dl.Health);
            Assert.Equal("green", ca.Health);
            Assert.NotNull(ap.Room);
            Assert.NotNull(dl.Room);
            Assert.NotNull(ca.Room);
            Assert.NotEqual("offline", ap.Room!.State);
            Assert.NotEqual("offline", dl.Room!.State);
            Assert.NotEqual("offline", ca.Room!.State);
            Assert.Equal("READY", ap.Room.Text);
            Assert.Equal("READY", dl.Room.Text);
            Assert.Equal("READY", ca.Room.Text);
        }
        finally
        {
            try { File.Delete(dbPath); } catch { }
        }
    }

    [Fact]
    public void Browser_speaker_BitPerfect_CannotReason_reports_browser_message()
    {
        var msg = BitPerfect.CannotReason("web", "web-browser-123", playerSpeaks: false);
        Assert.Equal("Browser speakers can't use bit-perfect output.", msg);
        Assert.DoesNotContain("0.8.0", msg);

        // Non-browser older PC player still gets the update message
        var oldPc = BitPerfect.CannotReason("usb", "pc-1", playerSpeaks: false);
        Assert.Contains("0.8.0", oldPc);
    }
}
