using WavWiz.Core.Clock;
using WavWiz.Core.Protocol;
using WavWiz.Core.Stream;
using WavWiz.Server.AirPlay;
using WavWiz.Server.Api;
using WavWiz.Server.Calibration;
using WavWiz.Server.Media;
using WavWiz.Server.Playback;

namespace WavWiz.Server.Tests;

[Collection("serial")]
public class Phase3CalibrationTests
{
    private sealed class CapturingSink : IStreamSubscriber
    {
        public string Id { get; }
        public int BufferDepthMs => 2000;
        public readonly List<byte[]> Messages = new();
        public CapturingSink(string id) => Id = id;
        public void Send(byte[] message) { lock (Messages) Messages.Add(message); }
    }

    private sealed class NoopDisp : IAsyncDisposable
    {
        public ValueTask DisposeAsync() => ValueTask.CompletedTask;
    }

    private static QueueItem ToneItem(string title, string dir)
    {
        var path = Path.Combine(dir, title.Replace(' ', '_') + ".flac");
        if (!File.Exists(path))
            TestMedia.Run("-f", "lavfi", "-i", "sine=f=440:d=30", "-ac", "2", "-metadata", "title=" + title, "-metadata", "artist=Test", path);
        return new QueueItem(1, "track", path, title, "Test", "Album", 30_000, null);
    }

    private static long RegisterAirPlayZone(Services s, string key, string name, int initialVol, int delayMs, out CapturingSink sink, out List<int> volumeHistory)
    {
        var sinkLocal = new CapturingSink(AirPlayOutputs.PlayerId(key));
        var vols = new List<int>();
        s.AirPlayOut ??= new AirPlayOutputs(s.Registry, () => null, s.Log);
        var o = new AirPlayOutputs.Out
        {
            Key = key,
            Name = name,
            Address = "192.168.1.99:7000",
            Sink = sinkLocal,
            SinkDisp = new NoopDisp(),
            Kind = "airplay2-buffered",
            Volumer = v => { lock (vols) vols.Add(v); return Task.CompletedTask; },
            Teardown = () => Task.CompletedTask,
            Delayer = _ => { },
            Stats = () => new { },
            Volume = initialVol,
            DelayMs = delayMs,
            Subscribed = true,
        };
        s.AirPlayOut.RegisterForTest(o);
        AirPlaySpeakers.Register(s, o, "192.168.1.99:7000");
        var z = s.Zones.Zones().First(x => x.PlayerId == AirPlayOutputs.PlayerId(key));
        sink = sinkLocal;
        volumeHistory = vols;
        return z.Id;
    }

    [Fact]
    public async Task AirPlay_Sonos_calibration_schedules_chirp_on_server_clock_restores_volume_and_logs()
    {
        await using var f = await ServerFixture.StartAsync();
        await f.SetupAdmin();
        await using var refPc = await FakePc.StartAsync(f, "pc-ref", "PCBOXV3D");
        await refPc.WaitConnected();
        var s = f.Server.S;

        var logs = new List<string>();
        s.Cal.Log = msg => { lock (logs) logs.Add(msg); };

        // Wait for ref PC zone to have active output
        long refId = 0;
        for (int i = 0; i < 60; i++)
        {
            var rz = s.Zones.Zones().FirstOrDefault(z => z.PlayerId == "pc-ref" && z.Connected && z.Outputs.Any(o => o.Active));
            if (rz != null) { refId = rz.Id; break; }
            await Task.Delay(50);
        }
        Assert.True(refId > 0, "Reference PC zone should be connected with an active output");

        long sonosId = RegisterAirPlayZone(s, "sonos-bath", "Bathroom Sonos", initialVol: 42, delayMs: 85, out var sink, out var volHistory);

        var (sess, startErr) = s.Cal.Start("phone", refId, "phone", "raw", targetZoneIds: new[] { sonosId });
        Assert.Null(startErr);
        Assert.NotNull(sess);
        sess!.TestVolume = 88;

        // Play chirp on AirPlay/Sonos speaker — must NOT fail with "that zone's player is offline"
        var (atUs, playErr) = s.Cal.Play(sess, sonosId, "dev", 0, -12);
        Assert.Null(playErr);
        Assert.True(atUs > 0);

        // Verify Epoch + Audio frames + StopAt were sent directly to the AirPlay sink
        int epochCount = 0, audioCount = 0, stopCount = 0;
        long firstAudioPlayAt = 0;
        bool hasNonZeroSignal = false;
        lock (sink.Messages)
        {
            foreach (var m in sink.Messages)
            {
                Assert.True(Wire.TryReadHeader(m, out var h, out _));
                var payload = m.AsSpan(Wire.HeaderSize, (int)h.PayloadLen);
                if (h.Type == MsgType.Epoch) epochCount++;
                else if (h.Type == MsgType.StopAt) stopCount++;
                else if (h.Type == MsgType.Audio)
                {
                    audioCount++;
                    Assert.True(Wire.TryDecodeAudio(payload, out var af, out _));
                    if (firstAudioPlayAt == 0) firstAudioPlayAt = af!.PlayAtUs;
                    if (af!.Samples.Any(v => MathF.Abs(v) > 1e-4f)) hasNonZeroSignal = true;
                }
            }
        }
        Assert.Equal(1, epochCount);
        Assert.True(audioCount >= 180, $"Expected >=180 20ms frames for 3.55s chirp + tail silence, got {audioCount}");
        Assert.Equal(1, stopCount);
        Assert.True(hasNonZeroSignal, "Chirp pattern frames must contain non-zero audio samples");
        // PlayAtUs compensates out the speaker's 85ms delay so RtpAt plays at exact server time atUs
        Assert.Equal(atUs + 85_000L, firstAudioPlayAt);

        // Test volume (88) was applied
        await Task.Delay(50);
        lock (volHistory) Assert.Contains(88, volHistory);

        // End calibration -> restores original volume (42)
        s.Cal.End(sess, "saved");
        await Task.Delay(50);
        lock (volHistory) Assert.Equal(42, volHistory[^1]);

        // Server logs captured session start, airplay chirp schedule, volume restore, and session end
        lock (logs)
        {
            Assert.Contains(logs, l => l.Contains("[cal] session") && l.Contains("started"));
            Assert.Contains(logs, l => l.Contains("airplay chirp scheduled on sonos-bath"));
            Assert.Contains(logs, l => l.Contains("restored AirPlay/Sonos speaker sonos-bath volume -> 42%"));
            Assert.Contains(logs, l => l.Contains("ended (saved)"));
        }

        // Offline AirPlay speaker returns clear error and logs it
        await s.AirPlayOut!.DisconnectAsync("sonos-bath");
        var (sess2, err2) = s.Cal.Start("phone", refId, "phone", "raw");
        Assert.Null(err2);
        var (_, offErr) = s.Cal.Play(sess2!, sonosId, "dev", 0, -12);
        Assert.NotNull(offErr);
        Assert.Contains("offline", offErr!, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("that zone's player is offline", offErr!);
        s.Cal.End(sess2!, "canceled");
        lock (logs) Assert.Contains(logs, l => l.Contains("failed:") && l.Contains("offline"));
    }

    [Fact]
    public async Task Calibration_auto_resumes_playing_zones_on_finish_cancel_and_error_and_leaves_paused_zones_paused()
    {
        await using var f = await ServerFixture.StartAsync();
        await f.SetupAdmin();
        var admin = f.As(f.Token(Role.Admin, "admin"));
        await using var pcA = await FakePc.StartAsync(f, "pc-a", "Basement");
        await using var pcB = await FakePc.StartAsync(f, "pc-b", "Kitchen");
        await pcA.WaitConnected();
        await pcB.WaitConnected();
        var s = f.Server.S;

        long idA = 0, idB = 0;
        for (int i = 0; i < 60; i++)
        {
            var zs = s.Zones.Zones();
            var za = zs.FirstOrDefault(z => z.PlayerId == "pc-a" && z.Connected && z.Outputs.Any(o => o.Active));
            var zb = zs.FirstOrDefault(z => z.PlayerId == "pc-b" && z.Connected && z.Outputs.Any(o => o.Active));
            if (za != null && zb != null) { idA = za.Id; idB = zb.Id; break; }
            await Task.Delay(50);
        }
        Assert.True(idA > 0 && idB > 0);

        // Put Basement and Kitchen in separate playback groups
        long gA = s.Zones.CreateGroup("Basement", new[] { idA }).Id;
        long gB = s.Zones.CreateGroup("Kitchen", new[] { idB }).Id;
        s.Zones.CreateGroup("House", Array.Empty<long>());
        (await admin.PostAsJsonAsync($"/api/v1/groups/{gA}/split", new { })).EnsureSuccessStatusCode();
        (await admin.PostAsJsonAsync($"/api/v1/groups/{gB}/split", new { })).EnsureSuccessStatusCode();
        var condA = s.Registry.Get($"zg:{gA}")!;
        var condB = s.Registry.Get($"zg:{gB}")!;

        var mediaDir = Directory.CreateDirectory(Path.Combine(f.Dir.Path, "phase3-media")).FullName;
        var trackA = ToneItem("TrackA", mediaDir);
        var trackB = ToneItem("TrackB", mediaDir);

        // Case 1: Finish (commit/end) — Basement playing, Kitchen paused -> only Basement resumes
        condA.PlayItems(new List<QueueItem> { trackA });
        condB.PlayItems(new List<QueueItem> { trackB });
        condB.Pause();
        Assert.Equal(PlayState.Playing, condA.State);
        Assert.Equal(PlayState.Paused, condB.State);

        var (s1, e1) = s.Cal.Start("phone", idA, "phone", "raw", targetZoneIds: new[] { idB });
        Assert.Null(e1);
        Assert.Equal(PlayState.Paused, condA.State);
        Assert.Equal(PlayState.Paused, condB.State);
        Assert.Single(s1!.PausedSnapshots);
        Assert.Equal(condA.GroupId, s1.PausedSnapshots[0].GroupId);

        Assert.True(s.Cal.End(s1, "saved"));
        Assert.Equal(PlayState.Playing, condA.State);
        Assert.Equal(PlayState.Paused, condB.State); // previously paused stays paused!
        Assert.False(s.Cal.End(s1, "saved"));        // idempotent: never double-resumes

        // Case 2: Cancel — both playing -> both resume
        condB.Resume();
        Assert.Equal(PlayState.Playing, condA.State);
        Assert.Equal(PlayState.Playing, condB.State);

        var (s2, e2) = s.Cal.Start("phone", idA, "phone", "raw", targetZoneIds: new[] { idB });
        Assert.Null(e2);
        Assert.Equal(PlayState.Paused, condA.State);
        Assert.Equal(PlayState.Paused, condB.State);

        Assert.True(s.Cal.End(s2!, "canceled"));
        Assert.Equal(PlayState.Playing, condA.State);
        Assert.Equal(PlayState.Playing, condB.State);

        // Case 3: Failure (Report phase="failed") — Basement playing, Kitchen stopped -> Basement auto-resumes, Kitchen stays stopped
        condB.Stop();
        Assert.Equal(PlayState.Playing, condA.State);
        Assert.Equal(PlayState.Stopped, condB.State);

        var (s3, e3) = s.Cal.Start("pc-mic", idA, "pc", "raw", targetZoneIds: new[] { idB });
        Assert.Null(e3);
        Assert.Equal(PlayState.Paused, condA.State);
        Assert.Equal(PlayState.Stopped, condB.State);

        s.Cal.Report(s3!, phase: "failed", error: "microphone disconnected");
        Assert.Equal(PlayState.Playing, condA.State);
        Assert.Equal(PlayState.Stopped, condB.State); // stopped stays stopped!
        s.Cal.End(s3!, "failed");
    }
}
