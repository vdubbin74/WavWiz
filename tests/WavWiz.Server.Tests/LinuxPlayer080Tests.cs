using WavWiz.Core.Discovery;
using WavWiz.PlayerCore.Linux;
namespace WavWiz.Server.Tests;

/// <summary>0.8.0 batch 1: the headless Linux / Raspberry Pi Player (wavwiz-player) and Linux capture inputs. Real /proc/asound samples; ALSA "file"
/// plugin as the speaker (no sound card on the box). NOT proven here: a real jack/HDMI/USB DAC, real capture hardware, PipeWire's monitor source.</summary>
[Collection("serial")]
public class LinuxPlayer080Tests
{
    const string X64Cards = " 0 [PCH            ]: HDA-Intel - HDA Intel PCH\n                      HDA Intel PCH at 0xf7f10000 irq 32\n 1 [Loopback       ]: Loopback - Loopback\n                      Loopback 1\n 2 [U192k          ]: USB-Audio - UMC202HD 192k\n                      BEHRINGER UMC202HD 192k at usb-0000:00:14.0-2, high speed\n";
    const string X64Pcm = "00-00: ALC892 Analog : ALC892 Analog : playback 1 : capture 1\n00-01: ALC892 Digital : ALC892 Digital : playback 1\n00-02: ALC892 Alt Analog : ALC892 Alt Analog : capture 1\n01-00: Loopback PCM : Loopback PCM : playback 8 : capture 8\n02-00: USB Audio : USB Audio : playback 1 : capture 1\n";

    [Fact]
    public void Capture_devices_come_from_proc_asound_capture_lines_and_skip_loopbacks()
    {
        var d = LinuxCaptureDevices.ParseAlsa(X64Cards, X64Pcm, i => i == 2);
        Assert.Equal(new[] { "alsa:plughw:CARD=PCH,DEV=0", "alsa:plughw:CARD=PCH,DEV=2", "alsa:plughw:CARD=U192k,DEV=0" }, d.Select(x => x.Id));
        Assert.Equal("HDA Intel PCH - ALC892 Analog", d[0].Name);
        Assert.True(d[2].Usb); Assert.False(d[0].Usb);
        var all = LinuxCaptureDevices.Build(d, pulse: true);
        Assert.Equal(LinuxCaptureDevices.PulseMonitorId, all[0].Id); Assert.True(all[0].Loopback); Assert.Equal("loopback", all[0].Kind);
        Assert.Equal(5, all.Count);
        Assert.Equal(3, LinuxCaptureDevices.Build(d, pulse: false).Count);
        Assert.Equal("monitor", LinuxCaptureDevices.ToInput(all[0], false).Note);
        Assert.Equal("interface", LinuxCaptureDevices.ToMic(d[2], false).Kind);   // UMC202HD = Behringer audio interface
    }

    [Fact]
    public void Echo_guard_refuses_the_monitor_while_WavWiz_plays_on_the_default_output()
    {
        Assert.NotNull(LinuxCaptureDevices.EchoRefusal(LinuxCaptureDevices.PulseMonitorId, AlsaDevices.DefaultEndpoint));
        Assert.NotNull(LinuxCaptureDevices.EchoRefusal(LinuxCaptureDevices.PulseMonitorId, null));
        Assert.Null(LinuxCaptureDevices.EchoRefusal(LinuxCaptureDevices.PulseMonitorId, "alsa:hw:PCH,0"));
        Assert.Null(LinuxCaptureDevices.EchoRefusal("alsa:plughw:CARD=PCH,DEV=0", AlsaDevices.DefaultEndpoint));
    }

    [Fact]
    public void First_frame_time_backs_off_the_block_and_the_queued_frames()
    {
        Assert.Equal(1_000_000 - 20_000 - 10_000, LinuxCaptureDevices.FirstFrameUs(1_000_000, 960, 480, 48000));
        Assert.Equal(1_000_000 - 20_000, LinuxCaptureDevices.FirstFrameUs(1_000_000, 960, -5, 48000));
        Assert.True(PulseNative.ServerLikely(null, "/run/user/1000", p => p == "/run/user/1000/pulse/native"));
        Assert.False(PulseNative.ServerLikely(null, null, _ => true));
        Assert.True(PulseNative.ServerLikely("tcp:1.2.3.4", null, _ => false));
    }

    [Fact]
    public void Command_line_parses_and_rejects_bad_input()
    {
        Assert.Equal("run", LinuxPlayer.Parse(Array.Empty<string>()).Verb);
        var p = LinuxPlayer.Parse(new[] { "pair", "123 456", "--server", "192.168.1.20:47900", "--name", "Kitchen Pi" });
        Assert.Equal(("pair", "123456", "192.168.1.20", 47900, "Kitchen Pi"), (p.Verb, p.Code, p.Server, p.Port, p.Name));
        Assert.NotNull(LinuxPlayer.Parse(new[] { "pair", "12" }).Error);
        Assert.NotNull(LinuxPlayer.Parse(new[] { "bogus" }).Error);
        Assert.NotNull(LinuxPlayer.Parse(new[] { "request", "--server" }).Error);
        Assert.Equal(("fe80::1", (int?)47800), LinuxPlayer.SplitHost("[fe80::1]:47800"));
        Assert.Equal(("pi.local", (int?)null), LinuxPlayer.SplitHost("http://pi.local/"));
        Assert.Equal(((string?)null, (int?)null), LinuxPlayer.SplitHost("host:99999"));
    }

    [Fact]
    public void Server_choice_prefers_flag_then_saved_then_the_only_one_found()
    {
        var s = new LinuxPlayerSettings();
        var one = new List<ServerBeacon> { new("id1", "Den", "10.0.0.5", 47800, 0, 47801, "0.8.0") };
        Assert.Equal("10.0.0.5", LinuxPlayer.PickServer(new("pair"), s, one).Host);
        Assert.Equal("10.0.0.9", LinuxPlayer.PickServer(new("pair", Server: "10.0.0.9"), s, one).Host);
        s.ServerHost = "10.0.0.7"; Assert.Equal("10.0.0.7", LinuxPlayer.PickServer(new("pair"), s, one).Host);
        s.ServerHost = ""; Assert.Contains("Several", LinuxPlayer.PickServer(new("pair"), s, one.Append(one[0] with { Host = "10.0.0.6" }).ToList()).Error);
        Assert.Contains("No WavWiz server", LinuxPlayer.PickServer(new("pair"), s, new List<ServerBeacon>()).Error);
    }

    [Fact]
    public void Settings_folder_link_kind_and_token_file_permissions()
    {
        Assert.Equal("/var/lib/wavwiz-player", LinuxPlayerSettings.ResolveDir("/var/lib/wavwiz-player", "/x", "/home/a"));
        Assert.Equal("/x/wavwiz-player", LinuxPlayerSettings.ResolveDir(null, "/x", "/home/a"));
        Assert.Equal("/home/a/.config/wavwiz-player", LinuxPlayerSettings.ResolveDir(null, null, "/home/a"));
        Assert.Equal("wifi", LinuxPlayerSettings.LinkKind("wlan0", false)); Assert.Equal("ethernet", LinuxPlayerSettings.LinkKind("eth0", false));
        using var d = new TempDir(); var dir = Path.Combine(d.Path, "p");
        var s = LinuxPlayerSettings.Load(dir); Assert.Equal(32, s.PlayerId.Length);
        Assert.Equal(s.PlayerId, LinuxPlayerSettings.Load(dir).PlayerId);
        var sec = new FileSecretStore(dir); sec.Save("token", "abc"); Assert.Equal("abc", sec.Load("token"));
        if (!OperatingSystem.IsWindows())
        {
            Assert.Equal(UnixFileMode.UserRead | UnixFileMode.UserWrite, File.GetUnixFileMode(Path.Combine(dir, "token.secret")));
            Assert.Equal(UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute, File.GetUnixFileMode(dir));
        }
        sec.Delete("token"); Assert.Null(sec.Load("token"));
    }

    [Fact]
    public async Task Linux_player_pairs_then_plays_as_an_ordinary_zone()
    {
        if (!AlsaSink.LibraryAvailable) return;
        await using var f = await ServerFixture.StartAsync(c => c.LocalAudio = "off");
        using var d = new TempDir(); var dir = Path.Combine(d.Path, "player");
        var port = new Uri(f.Base).Port;
        var o = new StringWriter();
        Assert.Equal(3, await LinuxPlayer.RunAsync(dir, o));   // not paired: exit 3, systemd does not restart it
        // pairing from this machine needs no code (server-PC rule); a real Pi passes the 6-digit code the same way
        Assert.Equal(0, await LinuxPlayer.PairAsync(new LinuxPlayerCommand("pair", Server: "127.0.0.1", Port: port, Name: "Pi Speaker"), dir, o));
        Assert.NotNull(new FileSecretStore(dir).Load("token"));
        var s = LinuxPlayerSettings.Load(dir); Assert.Equal("127.0.0.1", s.ServerHost); Assert.Equal("Pi Speaker", s.Name);
        var raw = Path.Combine(d.Path, "jack.raw"); s.AlsaDevices = new[] { $"file:'{raw}',raw" }; s.Save(dir);
        using var cts = new CancellationTokenSource();
        WavWiz.PlayerCore.PlayerClient? client = null;
        var run = LinuxPlayer.RunAsync(dir, o, cts.Token, Path.Combine(d.Path, "none"), c => client = c);
        try
        {
            var sw = System.Diagnostics.Stopwatch.StartNew();
            while (sw.ElapsedMilliseconds < 15000 && !(client?.State.Connected == true && f.Server.S.Zones.Zones().Any(z => z.PlayerId == s.PlayerId && z.Outputs.Count > 0))) await Task.Delay(50);
            Assert.True(client?.State.Connected == true, "linux player connected\n" + o);
            Assert.Contains(f.Server.S.Zones.Zones(), z => z.PlayerId == s.PlayerId && z.Name == "Pi Speaker");
            sw.Restart(); while (sw.ElapsedMilliseconds < 10000 && !(File.Exists(raw) && new FileInfo(raw).Length > 48000)) await Task.Delay(50);
            Assert.True(File.Exists(raw) && new FileInfo(raw).Length > 48000, "ALSA output running");
        }
        finally { cts.Cancel(); Assert.Equal(0, await run.WaitAsync(TimeSpan.FromSeconds(10))); }
    }
}
