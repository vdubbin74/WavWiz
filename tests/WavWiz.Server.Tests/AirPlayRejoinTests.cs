using System.Collections.Concurrent;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Text.Json;
using WavWiz.Server.AirPlay;
using Xunit;
namespace WavWiz.Server.Tests;

/// <summary>Dec 14 2026 (Trevor: the Sonos Era 100 "Kitchen" was unplugged and plugged back in and never rejoined the Basement zone, even after stop + play).
/// A fake AirPlay 1 speaker on a fixed loopback port stands in; its session is marked dead the way an AirPlay 2 keep-alive timeout marks it
/// ("stopped answering"). The server must restart that member's session by itself, and every play must retry an offline member.</summary>
public class AirPlayRejoinTests
{
    internal sealed class FakeRaop : IDisposable
    {
        readonly TcpListener _l; readonly CancellationTokenSource _cts = new();
        public readonly ConcurrentQueue<string> Got = new();
        public int Setups;
        public FakeRaop(int port) : this(IPAddress.Loopback, port) { }
        public FakeRaop(IPAddress ip, int port) { _l = new TcpListener(ip, port); _l.Server.SetSocketOption(SocketOptionLevel.Socket, SocketOptionName.ReuseAddress, true); _l.Start(); _ = Task.Run(Accept); }
        async Task Accept()
        {
            while (!_cts.IsCancellationRequested)
            {
                TcpClient c; try { c = await _l.AcceptTcpClientAsync(_cts.Token); } catch { return; }
                _ = Task.Run(() => Serve(c));
            }
        }
        async Task Serve(TcpClient c)
        {
            using var _ = c; var s = c.GetStream(); var buf = new List<byte>(); var one = new byte[1];
            try
            {
                while (!_cts.IsCancellationRequested)
                {
                    buf.Clear();
                    while (!(buf.Count >= 4 && buf[^4] == 13 && buf[^3] == 10 && buf[^2] == 13 && buf[^1] == 10)) { if (await s.ReadAsync(one, _cts.Token) == 0) return; buf.Add(one[0]); }
                    var head = Encoding.ASCII.GetString(buf.ToArray()); var lines = head.Split("\r\n");
                    var method = lines[0].Split(' ')[0]; string? cseq = null; int len = 0;
                    foreach (var l in lines.Skip(1)) { var i = l.IndexOf(':'); if (i < 0) continue; var k = l[..i].Trim(); var v = l[(i + 1)..].Trim();
                        if (k.Equals("CSeq", StringComparison.OrdinalIgnoreCase)) cseq = v; if (k.Equals("Content-Length", StringComparison.OrdinalIgnoreCase)) int.TryParse(v, out len); }
                    var body = new byte[len]; int got = 0; while (got < len) { int n = await s.ReadAsync(body.AsMemory(got), _cts.Token); if (n == 0) return; got += n; }
                    Got.Enqueue(method); if (method == "SETUP") Interlocked.Increment(ref Setups);
                    var sb = new StringBuilder($"RTSP/1.0 200 OK\r\nCSeq: {cseq}\r\nServer: AirTunes/105.1\r\n");
                    if (method == "SETUP") sb.Append("Transport: RTP/AVP/UDP;unicast;mode=record;server_port=6000;control_port=6001;timing_port=6002\r\nSession: 1\r\n");
                    if (method == "RECORD") sb.Append("Audio-Latency: 11025\r\n");
                    sb.Append("\r\n"); await s.WriteAsync(Encoding.ASCII.GetBytes(sb.ToString()), _cts.Token);
                }
            }
            catch { }
        }
        public void Dispose() { _cts.Cancel(); _l.Stop(); }
    }

    internal static int FreePort() { var l = new TcpListener(IPAddress.Loopback, 0); l.Start(); int p = ((IPEndPoint)l.LocalEndpoint).Port; l.Stop(); return p; }
    internal static void MarkDead(AirPlayOutputs.Out o) => o.HealthFn = () => ("error", $"{o.Name} stopped answering (no keep-alive reply for 165 s). Switch the speaker off and on, or remove it and add it again.");
    internal static async Task<bool> WaitFor(Func<bool> c, int ms) { var end = Environment.TickCount64 + ms; while (Environment.TickCount64 < end) { if (c()) return true; await Task.Delay(250); } return c(); }

    [Fact]
    public async Task Dead_member_rejoins_when_the_speaker_returns_and_play_retries_it()
    {
        AirPlaySpeakers.WatchEvery = TimeSpan.FromSeconds(2);
        await using var f = await ServerFixture.StartAsync(); var S = f.Server.S;
        var admin = f.As(f.Token(Role.Admin));
        int port = FreePort(); var fake = new FakeRaop(port);
        var add = await admin.PostAsJsonAsync("/api/v1/airplay/setup/add", new { key = "kitchen", endpoint = "127.0.0.1:" + port });
        Assert.True(add.IsSuccessStatusCode, await add.Content.ReadAsStringAsync());
        var outs = S.AirPlayOut!; var o = outs.Get("kitchen"); Assert.NotNull(o);
        var pid = AirPlayOutputs.PlayerId("kitchen");
        var zone = S.Zones.Zones().First(z => z.PlayerId == pid);

        // 1) the speaker drops: its session is dead, the fake is gone
        fake.Dispose(); MarkDead(o!);
        await Task.Delay(3000);
        Assert.Same(o, outs.Get("kitchen"));                       // still offline: nothing to reconnect to, the member stays in the zone
        Assert.Contains(S.Zones.Zones(), z => z.PlayerId == pid);

        // 2) the speaker comes back on the same port: the watcher restarts its session
        fake = new FakeRaop(port);
        Assert.True(await WaitFor(() => outs.Get("kitchen") is { } n && !ReferenceEquals(n, o), 20000), "dead session was not restarted after the speaker returned");
        var o2 = outs.Get("kitchen")!;
        Assert.True(fake.Setups >= 1, "the returned speaker got no new SETUP");
        Assert.True(o2.Subscribed, "rejoined speaker is not subscribed to its zone stream");

        // 3) dead again, speaker away; it returns but the watcher is slow: pressing play retries it right away
        fake.Dispose(); MarkDead(o2);
        AirPlaySpeakers.WatchEvery = TimeSpan.FromMinutes(10);
        fake = new FakeRaop(port);
        var play = await admin.PostAsJsonAsync("/api/v1/stream/resume?zone=" + zone.Id, new { });
        Assert.True(await WaitFor(() => outs.Get("kitchen") is { } n && !ReferenceEquals(n, o2), 15000), "play did not retry the dead member (resume status " + play.StatusCode + ")");
        Assert.NotEqual("error", outs.Get("kitchen")!.HealthFn?.Invoke().State);
        fake.Dispose();
    }
}
