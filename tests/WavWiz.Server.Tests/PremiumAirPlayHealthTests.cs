using System.Net;
using System.Net.Sockets;
using System.Text;
using WavWiz.Server.AirPlay;
using Xunit;
namespace WavWiz.Server.Tests;

/// <summary>Premium 0.1.0 (Trevor: two Sonos speakers, UI said playing, no audio, no error). A speaker that took RTSP SETUP/RECORD but never
/// answers on UDP (timing) is reported as "connecting" and then "error" with a firewall hint, never as a healthy session; the steps are logged.</summary>
public class PremiumAirPlayHealthTests
{
    /// <summary>Minimal AirPlay 1 speaker: answers every RTSP request 200 and never sends a UDP timing request (like a firewalled sender).</summary>
    sealed class SilentRaop : IDisposable
    {
        readonly TcpListener _l = new(IPAddress.Loopback, 0); readonly CancellationTokenSource _cts = new();
        public int Port => ((IPEndPoint)_l.LocalEndpoint).Port;
        public SilentRaop() { _l.Start(); _ = Accept(); }
        async Task Accept() { try { while (true) { var c = await _l.AcceptTcpClientAsync(_cts.Token); _ = Serve(c); } } catch { } }
        async Task Serve(TcpClient c)
        {
            using var _ = c; var st = c.GetStream(); var buf = new byte[65536]; var acc = new StringBuilder();
            try
            {
                while (true)
                {
                    int n = await st.ReadAsync(buf, _cts.Token); if (n <= 0) return; acc.Append(Encoding.Latin1.GetString(buf, 0, n));
                    var s = acc.ToString(); int he = s.IndexOf("\r\n\r\n"); if (he < 0) continue;
                    var head = s[..he]; int len = 0; var m = System.Text.RegularExpressions.Regex.Match(head, @"Content-Length:\s*(\d+)", System.Text.RegularExpressions.RegexOptions.IgnoreCase); if (m.Success) len = int.Parse(m.Groups[1].Value);
                    if (s.Length < he + 4 + len) continue; acc.Remove(0, he + 4 + len);
                    var method = head.Split(' ')[0]; var cseq = System.Text.RegularExpressions.Regex.Match(head, @"CSeq:\s*(\d+)", System.Text.RegularExpressions.RegexOptions.IgnoreCase).Groups[1].Value;
                    var sb = new StringBuilder("RTSP/1.0 200 OK\r\nCSeq: " + cseq + "\r\n");
                    if (method == "SETUP") sb.Append("Transport: RTP/AVP/UDP;unicast;mode=record;server_port=6000;control_port=6001;timing_port=6002\r\nSession: 1\r\n");
                    sb.Append("\r\n"); var b = Encoding.ASCII.GetBytes(sb.ToString()); await st.WriteAsync(b, _cts.Token);
                }
            }
            catch { }
        }
        public void Dispose() { _cts.Cancel(); _l.Stop(); }
    }

    [Fact]
    public async Task A_speaker_that_never_answers_timing_is_an_error_not_playing_and_the_steps_are_logged()
    {
        await using var f = await ServerFixture.StartAsync(); var S = f.Server.S;
        using var fake = new SilentRaop(); var log = new List<string>();
        await using var outs = new AirPlayOutputs(S.Registry, () => null, m => { lock (log) log.Add(m); });
        var o = await outs.ConnectAsync("sonos1", "127.0.0.1:" + fake.Port, 0, 50, default, subscribe: false);
        Assert.Equal("connecting", outs.HealthOf("sonos1")!.Value.State);          // RECORD alone is not "playing"
        o.Since = DateTimeOffset.UtcNow.AddSeconds(-10);                              // 10 s later, still no timing request
        var h = outs.HealthOf("sonos1")!.Value;
        Assert.Equal("error", h.State); Assert.Contains("firewall", h.Detail!, StringComparison.OrdinalIgnoreCase);
        var all = outs.Health(); Assert.Single(all); Assert.Equal("error", all[0].State);
        lock (log)
        {
            Assert.Contains(log, l => l.Contains("sonos1: connecting 127.0.0.1:"));
            Assert.Contains(log, l => l.Contains("ANNOUNCE/SETUP/RECORD ok"));
        }
        for (int i = 0; i < 40; i++) { lock (log) if (log.Any(l => l.Contains("session error"))) break; await Task.Delay(100); }   // the 1 s tick logs the change once
        lock (log) Assert.Single(log, l => l.Contains("sonos1: session error"));
        Assert.True(await outs.DisconnectAsync("sonos1"));
        Assert.Null(outs.HealthOf("sonos1"));
    }

    [Fact]
    public async Task Connect_failure_is_logged()
    {
        await using var f = await ServerFixture.StartAsync(); var S = f.Server.S; var log = new List<string>();
        await using var outs = new AirPlayOutputs(S.Registry, () => null, m => { lock (log) log.Add(m); });
        var free = new TcpListener(IPAddress.Loopback, 0); free.Start(); int port = ((IPEndPoint)free.LocalEndpoint).Port; free.Stop();
        await Assert.ThrowsAnyAsync<Exception>(() => outs.ConnectAsync("gone", "127.0.0.1:" + port, 0, 50));
        lock (log) Assert.Contains(log, l => l.Contains("gone: connect FAILED"));
    }

    [Fact]
    public async Task Health_endpoint_answers_for_a_viewer()
    {
        await using var f = await ServerFixture.StartAsync(); var v = f.As(f.Token(Role.View));
        var r = await v.GetAsync("/api/v1/airplay/health"); Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        Assert.Equal("[]", (await r.Content.ReadAsStringAsync()).Trim());
    }
}
