using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using WavWiz.Core.AirPlay;
namespace WavWiz.Core.Tests;

/// <summary>Premium 0.1.6: the AirPlay 2 event channel, where a speaker reports its own buttons (MediaRemote commands). MOCK ONLY: a fake speaker on loopback.</summary>
public class Ap2EventsTests
{
    static byte[] Msg(string firstLine, int cseq, Dictionary<string, object?>? plist)
    {
        var body = plist == null ? Array.Empty<byte>() : BPlist.Write(plist);
        var head = firstLine + "\r\nCSeq: " + cseq + "\r\n" + (body.Length > 0 ? "Content-Type: application/x-apple-binary-plist\r\nContent-Length: " + body.Length + "\r\n" : "") + "\r\n";
        return Encoding.ASCII.GetBytes(head).Concat(body).ToArray();
    }

    [Fact]
    public void Event_channel_keys_use_the_events_salt_and_are_the_reverse_of_the_control_names()
    {
        var k = RandomNumberGenerator.GetBytes(64);
        var (w, r) = Ap2Events.Keys(k);
        Assert.Equal(HKDF.DeriveKey(HashAlgorithmName.SHA512, k, 32, Encoding.ASCII.GetBytes("Events-Salt"), Encoding.ASCII.GetBytes("Events-Read-Encryption-Key")), w);    // the sender writes with the receiver's READ key
        Assert.Equal(HKDF.DeriveKey(HashAlgorithmName.SHA512, k, 32, Encoding.ASCII.GetBytes("Events-Salt"), Encoding.ASCII.GetBytes("Events-Write-Encryption-Key")), r);
        Assert.NotEqual(w, r); Assert.NotEqual(Ap2Pairing.ControlKeys(k).Write, w);
    }

    [Fact]
    public void A_command_message_parses_and_partial_or_stacked_messages_are_framed()
    {
        var m1 = Msg("POST /command RTSP/1.0", 7, new() { ["type"] = "sendMediaRemoteCommand", ["value"] = "paus" });
        var m2 = Msg("POST /command RTSP/1.0", 8, new() { ["type"] = "updateInfo", ["params"] = new Dictionary<string, object?> { ["x"] = 1 } });
        var buf = new List<byte>(m1.Take(30));
        Assert.Null(Ap2Events.TakeMessage(buf));                               // incomplete: wait
        buf.AddRange(m1.Skip(30)); buf.AddRange(m2);
        var a = Ap2Events.Parse(Ap2Events.TakeMessage(buf)!); var b = Ap2Events.Parse(Ap2Events.TakeMessage(buf)!);
        Assert.Equal(("POST", "/command", 7, "sendMediaRemoteCommand", "paus"), (a.Method, a.Path, a.CSeq, a.Type, a.Value));
        Assert.Equal(("updateInfo", null, 8), (b.Type, b.Value, b.CSeq)); Assert.Contains("updateInfo", b.Summary);
        Assert.Empty(buf); Assert.Null(Ap2Events.TakeMessage(buf));
        Assert.StartsWith("RTSP/1.0 200 OK", Encoding.ASCII.GetString(Ap2Events.Response(7))); Assert.Contains("CSeq: 7", Encoding.ASCII.GetString(Ap2Events.Response(7)));
    }

    [Fact]
    public async Task Speaker_buttons_arrive_decrypted_are_answered_and_a_closed_channel_is_reported()
    {
        var key = RandomNumberGenerator.GetBytes(64); var (ew, er) = Ap2Events.Keys(key);
        var l = new TcpListener(IPAddress.Loopback, 0); l.Start(); var port = ((IPEndPoint)l.LocalEndpoint).Port;
        var events = new List<Ap2Event>(); using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(10));
        using var sender = new TcpClient(); var accept = l.AcceptTcpClientAsync(); await sender.ConnectAsync(IPAddress.Loopback, port); using var speaker = await accept;
        var senderStream = new HapStream(sender.GetStream(), ew, er);            // what Ap2Session builds
        var speakerStream = new HapStream(speaker.GetStream(), er, ew);          // the receiver: reversed
        var run = Ap2Events.RunAsync(senderStream, e => { lock (events) events.Add(e); }, cts.Token);

        async Task<string> Send(byte[] m) { await speakerStream.WriteAsync(m); var buf = new byte[512]; var n = await speakerStream.ReadAsync(buf, cts.Token); return Encoding.ASCII.GetString(buf, 0, n); }
        var r1 = await Send(Msg("POST /command RTSP/1.0", 11, new() { ["type"] = "sendMediaRemoteCommand", ["value"] = "paus" }));
        var r2 = await Send(Msg("POST /command RTSP/1.0", 12, new() { ["type"] = "sendMediaRemoteCommand", ["value"] = "nitm" }));
        var r3 = await Send(Msg("POST /command RTSP/1.0", 13, new() { ["type"] = "updateInfo", ["name"] = "Bathroom" }));
        Assert.Contains("RTSP/1.0 200 OK", r1); Assert.Contains("CSeq: 11", r1); Assert.Contains("CSeq: 12", r2); Assert.Contains("CSeq: 13", r3);
        speaker.Close(); await run.WaitAsync(TimeSpan.FromSeconds(5)); l.Stop();
        lock (events)
        {
            Assert.Equal(new[] { "remote-command", "remote-command", "event", "event-closed" }, events.Select(e => e.Kind).ToArray());
            Assert.Equal(new[] { "paus", "nitm" }, events.Where(e => e.Kind == "remote-command").Select(e => e.Command).ToArray());
            Assert.Contains("updateInfo", events[2].Detail);
        }
    }

    [Fact]
    public async Task Our_own_teardown_is_not_reported_as_the_speaker_closing_it()
    {
        var key = RandomNumberGenerator.GetBytes(64); var (ew, er) = Ap2Events.Keys(key);
        var l = new TcpListener(IPAddress.Loopback, 0); l.Start(); var port = ((IPEndPoint)l.LocalEndpoint).Port;
        using var sender = new TcpClient(); var accept = l.AcceptTcpClientAsync(); await sender.ConnectAsync(IPAddress.Loopback, port); using var speaker = await accept;
        var events = new List<Ap2Event>(); using var cts = new CancellationTokenSource();
        var run = Ap2Events.RunAsync(new HapStream(sender.GetStream(), ew, er), e => events.Add(e), cts.Token);
        await Task.Delay(100); cts.Cancel(); sender.Dispose(); await run.WaitAsync(TimeSpan.FromSeconds(5)); l.Stop();
        Assert.Empty(events);
    }
}
