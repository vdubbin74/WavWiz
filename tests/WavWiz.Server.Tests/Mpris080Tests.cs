using System.Diagnostics;
using System.Text.Json;
using WavWiz.PlayerCore.Linux;
namespace WavWiz.Server.Tests;

/// <summary>0.8.0 batch 1: MPRIS media keys for the Linux Player. The D-Bus wire code is checked against the reference tools (a private
/// dbus-daemon + dbus-send from the dbus package) when they are installed. NOT proven here: GNOME / KDE media keys and lock-screen widgets.</summary>
[Collection("serial")]
public class Mpris080Tests
{
    sealed class FakeBackend : IMprisBackend
    {
        public MprisState S = new("Paused", "Song A", "Band", "Album", 180_000_000, 5_000_000, null, 0.4, true, "/org/wavwiz/track/7");
        public readonly List<string> Actions = new(); public double? Vol;
        public Task<MprisState> StateAsync(CancellationToken ct) => Task.FromResult(S);
        public Task ActAsync(string a, MprisState cur, CancellationToken ct) { lock (Actions) Actions.Add(a); if (a == "playpause") S = S with { Status = cur.Status == "Playing" ? "Paused" : "Playing" }; return Task.CompletedTask; }
        public Task SetVolumeAsync(double v, CancellationToken ct) { Vol = v; S = S with { Volume = v }; return Task.CompletedTask; }
        public void Raise() { }
    }

    [Fact]
    public void Wire_format_round_trips_and_matches_the_spec_layout()
    {
        var m = new DBusMessage { Type = DBusMessage.Signal, Serial = 9, Path = "/org/mpris/MediaPlayer2", Interface = "org.freedesktop.DBus.Properties", Member = "PropertiesChanged" };
        m.Body.Add("org.mpris.MediaPlayer2.Player");
        m.Body.Add(new Dictionary<string, object> { ["PlaybackStatus"] = "Playing", ["Volume"] = 0.5, ["Metadata"] = MprisService.Metadata(new FakeBackend().S) });
        m.Body.Add(Array.Empty<string>());
        var b = DBusWire.Encode(m);
        Assert.Equal((byte)'l', b[0]); Assert.Equal(4, b[1]); Assert.Equal(1, b[3]);
        Assert.Equal(b.Length, DBusWire.TotalLength(b.AsSpan(0, 16)));
        var d = DBusWire.Decode(b);
        Assert.Equal("sa{sv}as", d.Signature); Assert.Equal("/org/mpris/MediaPlayer2", d.Path); Assert.Equal(9u, d.Serial);
        var props = (Dictionary<string, object>)d.Body[1];
        Assert.Equal("Playing", props["PlaybackStatus"]); Assert.Equal(0.5, props["Volume"]);
        var md = (Dictionary<string, object>)props["Metadata"];
        Assert.Equal("Song A", md["xesam:title"]); Assert.Equal(new[] { "Band" }, (string[])md["xesam:artist"]); Assert.Equal(180_000_000L, md["mpris:length"]);
        Assert.Equal("/org/wavwiz/track/7", ((DBusObjectPath)md["mpris:trackid"]).Path);
        Assert.Equal(new[] { "s", "a{sv}", "as", "(ii)", "v" }, DBusWire.SplitSignature("sa{sv}as(ii)v"));
        Assert.Equal(("/run/user/1000/bus", false), DBusWire.ParseAddress("unix:path=/run/user/1000/bus")!.Value);
        Assert.Equal(("/tmp/dbus-x", true), DBusWire.ParseAddress("tcp:host=a;unix:abstract=/tmp/dbus-x,guid=12")!.Value);
        Assert.Null(DBusWire.ParseAddress(null));
    }

    [Fact]
    public void Server_state_routes_and_diffs()
    {
        var j = JsonDocument.Parse("""{"zoneId":"house","now":{"state":"playing","positionMs":1500,"durationMs":200000,"item":{"id":42,"title":"T","artist":"A","album":"B","artUrl":"/art/track/42"}}}""").RootElement;
        var s = ServerMprisBackend.FromStream(j, "http://10.0.0.5:47800", 0.37);
        Assert.Equal(("Playing", "T", "A", "B", 200_000_000L, 1_500_000L), (s.Status, s.Title, s.Artist, s.Album, s.LengthUs, s.PositionUs));
        Assert.Equal("http://10.0.0.5:47800/art/track/42", s.ArtUrl); Assert.Equal("/org/wavwiz/track/42", s.TrackId);
        var radio = ServerMprisBackend.FromStream(JsonDocument.Parse("""{"now":{"state":"paused","liveTitle":"KEXP","liveArtist":"Artist","liveSong":"Song","item":{"id":0,"title":"KEXP"}}}""").RootElement, "http://h:1", 2);
        Assert.Equal(("Paused", "Song", "Artist", 1.0), (radio.Status, radio.Title, radio.Artist, radio.Volume));
        Assert.Equal("/stream/pause", ServerMprisBackend.Route("playpause", s).Path);
        Assert.Equal("/stream/play", ServerMprisBackend.Route("playpause", s with { Status = "Paused" }).Path);
        Assert.Equal("/stream/prev", ServerMprisBackend.Route("prev", s).Path);
        Assert.Equal("prev", MprisService.ActionFor("Previous")); Assert.Null(MprisService.ActionFor("Seek"));
        var diff = MprisService.Diff(s, s with { PositionUs = 9_000_000 }); Assert.Empty(diff);   // Position is never signalled
        diff = MprisService.Diff(s, s with { Status = "Paused", Title = "U" });
        Assert.Equal(new[] { "Metadata", "PlaybackStatus" }, diff.Keys.Order());
    }

    [Fact]
    public async Task Mpris_player_answers_dbus_send_on_a_private_session_bus()
    {
        if (!File.Exists("/usr/bin/dbus-daemon") || !File.Exists("/usr/bin/dbus-send")) return;
        var cfg = Path.Combine(Path.GetTempPath(), $"wwbus-{Guid.NewGuid():N}.conf");
        var sock = Path.Combine(Path.GetTempPath(), $"wwbus-{Guid.NewGuid():N}");
        File.WriteAllText(cfg, $"<!DOCTYPE busconfig PUBLIC \"-//freedesktop//DTD D-Bus Bus Configuration 1.0//EN\" \"http://www.freedesktop.org/standards/dbus/1.0/busconfig.dtd\"><busconfig><type>session</type><listen>unix:path={sock}</listen><auth>EXTERNAL</auth><policy context=\"default\"><allow send_destination=\"*\" eavesdrop=\"true\"/><allow eavesdrop=\"true\"/><allow own=\"*\"/></policy></busconfig>");
        using var daemon = Process.Start(new ProcessStartInfo("/usr/bin/dbus-daemon", $"--config-file={cfg} --nofork --print-address") { RedirectStandardOutput = true, UseShellExecute = false })!;
        try
        {
            var addr = (await daemon.StandardOutput.ReadLineAsync().WaitAsync(TimeSpan.FromSeconds(5)))!.Trim();
            var be = new FakeBackend();
            await using var svc = await MprisService.StartAsync(be, busAddress: addr, pollMs: 200);
            string Send(params string[] a)
            {
                var psi = new ProcessStartInfo("/usr/bin/dbus-send") { RedirectStandardOutput = true, RedirectStandardError = true, UseShellExecute = false };
                foreach (var x in new[] { "--bus=" + addr, "--print-reply", "--dest=" + MprisService.BusName, MprisService.ObjPath }.Concat(a)) psi.ArgumentList.Add(x);
                using var p = Process.Start(psi)!; var o = p.StandardOutput.ReadToEnd() + p.StandardError.ReadToEnd(); p.WaitForExit(5000); return o;
            }
            await Task.Delay(400);
            var st = Send("org.freedesktop.DBus.Properties.Get", "string:org.mpris.MediaPlayer2.Player", "string:PlaybackStatus");
            Assert.Contains("\"Paused\"", st);
            Assert.Contains("Song A", Send("org.freedesktop.DBus.Properties.GetAll", "string:org.mpris.MediaPlayer2.Player"));
            Assert.Contains("WavWiz", Send("org.freedesktop.DBus.Properties.Get", "string:org.mpris.MediaPlayer2", "string:Identity"));
            Assert.Contains("org.mpris.MediaPlayer2.Player", Send("org.freedesktop.DBus.Introspectable.Introspect"));
            Send("org.mpris.MediaPlayer2.Player.PlayPause");
            Send("org.mpris.MediaPlayer2.Player.Next");
            Send("org.freedesktop.DBus.Properties.Set", "string:org.mpris.MediaPlayer2.Player", "string:Volume", "variant:double:0.8");
            var sw = Stopwatch.StartNew(); while (sw.ElapsedMilliseconds < 5000 && (be.Actions.Count < 2 || be.Vol == null)) await Task.Delay(50);
            lock (be.Actions) Assert.Equal(new[] { "playpause", "next" }, be.Actions);
            Assert.Equal(0.8, be.Vol);
            sw.Restart(); while (sw.ElapsedMilliseconds < 3000 && svc.Current.Status != "Playing") await Task.Delay(50);
            Assert.Contains("\"Playing\"", Send("org.freedesktop.DBus.Properties.Get", "string:org.mpris.MediaPlayer2.Player", "string:PlaybackStatus"));
            Assert.Contains("UnknownMethod", Send("org.mpris.MediaPlayer2.Player.Bogus"));
        }
        finally { try { daemon.Kill(); daemon.WaitForExit(3000); } catch { } File.Delete(cfg); try { File.Delete(sock); } catch { } }
    }
}
