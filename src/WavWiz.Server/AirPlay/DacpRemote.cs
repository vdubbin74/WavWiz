using System.Net;
using System.Net.Sockets;
using System.Text;
using WavWiz.Core;
using WavWiz.Core.AirPlay;
using WavWiz.Core.Discovery;
using WavWiz.Server.Api;

namespace WavWiz.Server.AirPlay;

/// <summary>Premium 0.1.4 (Trevor, Sonos Era 100: "it also has play and pause, and skip and back"). The speaker's own transport buttons come back to the SENDER over DACP:
/// the RTSP requests carry "DACP-ID" and "Active-Remote" (<see cref="DacpIdentity"/>), the speaker finds the Bonjour service "_dacp._tcp" named "iTunes_Ctrl_&lt;DACP-ID&gt;"
/// and calls plain HTTP on its port: GET /ctrl-int/1/playpause, play, pause, playresume, stop, nextitem, previtem, volumeup, volumedown, mutetoggle ... with the header
/// "Active-Remote: &lt;id&gt;"; "204 No Content" is the canonical reply (the routes and the reply are the ones OwnTone serves).
/// Only a speaker this server has an AirPlay session with may use it. Play / pause / next / back act on the playback group (zone) that speaker belongs to.
/// Volume buttons are acknowledged but not acted on: a Sonos changes its own volume, and the 2-second poll in <see cref="SonosSync"/> brings that back into WavWiz.</summary>
public sealed class DacpRemote : IDisposable
{
    static DacpRemote? _inst; static readonly object _gate = new();
    public static DacpRemote? Instance => _inst;

    /// <summary>Dec 15 2026 (Trevor: the Sonos buttons do nothing). The DACP listener used a RANDOM port, and the Windows Firewall (a service gets no prompt) only opens the ports the installer
    /// lists, so the speaker's request to the advertised port was dropped. It now listens on this fixed port and the installer opens exactly it (rule "WavWiz Premium AirPlay speaker buttons (DACP)").</summary>
    public const int FixedPort = 47811;

    public static void EnsureStarted(Services s, Action<string>? log)
    {
        lock (_gate)
        {
            if (_inst != null && ReferenceEquals(_inst._s, s)) return;
            _inst?.Dispose();   // a new server (tests start several in one process)
            try
            {
                try { _inst = new DacpRemote(s, log, FixedPort); }
                catch (SocketException e) { log?.Invoke($"airplay: DACP port {FixedPort} is busy ({e.Message}); using a random port, which the firewall rule does NOT cover"); _inst = new DacpRemote(s, log); }
                log?.Invoke($"airplay: DACP remote listening on port {_inst.Port} (DACP-ID {DacpIdentity.Id}, Active-Remote {DacpIdentity.ActiveRemote}); advertised as iTunes_Ctrl_{DacpIdentity.Id}._dacp._tcp");
            }
            catch (Exception e) { log?.Invoke("airplay: DACP remote unavailable: " + e.Message); return; }
        }
        s.Discovery?.AnnounceSoon();
    }

    /// <summary>Bonjour records for "_dacp._tcp.local" (empty until it runs), the same group shape the AirPlay receiver hands to the discovery host.</summary>
    public static List<DnsWire.Record>? MdnsRecords(string host, IPAddress ip) => _inst?.Records(host, ip);

    readonly Services _s; readonly Action<string>? _log; readonly TcpListener _l; readonly CancellationTokenSource _cts = new();
    public int Port { get; }
    /// <summary>Tests: pretend a peer address belongs to a connected speaker (null = ask the AirPlay outputs).</summary>
    public Func<IPAddress, string?>? PeerToPlayerId;

    public DacpRemote(Services s, Action<string>? log, int port = 0, IPAddress? bind = null)
    {
        _s = s; _log = log; _l = new TcpListener(bind ?? IPAddress.Any, port); _l.Start(); Port = ((IPEndPoint)_l.LocalEndpoint).Port;
        _ = Task.Run(Accept);
    }

    List<DnsWire.Record> Records(string host, IPAddress ip)
    {
        var svc = "_dacp._tcp.local"; var inst = "iTunes_Ctrl_" + DacpIdentity.Id + "." + svc;
        return new() { DnsWire.Ptr(svc, inst), DnsWire.Srv(inst, host, Port), DnsWire.Txt(inst, new[] { "txtvers=1", "Ver=131077", "DbId=" + DacpIdentity.Id, "OSsi=0x" + DacpIdentity.Id[..8], "Machine Name=WavWiz" }), DnsWire.A(host, ip) };
    }

    async Task Accept()
    {
        while (!_cts.IsCancellationRequested)
        {
            TcpClient c; try { c = await _l.AcceptTcpClientAsync(_cts.Token); } catch { return; }
            _ = Task.Run(() => Serve(c));
        }
    }

    /// <summary>The playerId ("airplay:&lt;key&gt;") of the connected speaker at this address.</summary>
    string? SpeakerAt(IPAddress peer)
    {
        if (PeerToPlayerId != null) return PeerToPlayerId(peer);
        try
        {
            if (peer.IsIPv4MappedToIPv6) peer = peer.MapToIPv4();
            var snap = _s.AirPlayOut?.Snapshot(); if (snap == null) return null;
            foreach (var o in (System.Collections.IEnumerable)snap)
            {
                var t = o.GetType(); var key = t.GetProperty("key")?.GetValue(o) as string; var addr = t.GetProperty("address")?.GetValue(o) as string;
                if (key != null && addr != null && IPAddress.TryParse(SonosControl.HostOf(addr), out var ip) && ip.Equals(peer)) return AirPlayOutputs.PlayerId(key);
            }
        }
        catch { }
        return null;
    }

    async Task Serve(TcpClient c)
    {
        using var _ = c;
        try
        {
            c.ReceiveTimeout = c.SendTimeout = 5000; var st = c.GetStream(); var buf = new List<byte>(); var one = new byte[1024];
            using var cts = CancellationTokenSource.CreateLinkedTokenSource(_cts.Token); cts.CancelAfter(5000);
            while (buf.Count < 16384)
            {
                int n = await st.ReadAsync(one, cts.Token); if (n == 0) break; buf.AddRange(one.AsSpan(0, n).ToArray());
                var h = Encoding.ASCII.GetString(buf.ToArray()); if (h.Contains("\r\n\r\n")) break;
            }
            var peer = ((IPEndPoint)c.Client.RemoteEndPoint!).Address;
            var (code, text) = Handle(Encoding.ASCII.GetString(buf.ToArray()), peer);
            var res = Encoding.ASCII.GetBytes($"HTTP/1.1 {code} {text}\r\nDAAP-Server: WavWiz\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
            await st.WriteAsync(res, cts.Token);
        }
        catch { }
    }

    public readonly System.Collections.Concurrent.ConcurrentQueue<string> Log = new();

    /// <summary>Pure-ish: one request in, (status, reason) out. Public for tests.</summary>
    public (int Code, string Text) Handle(string request, IPAddress peer)
    {
        var line = request.Split("\r\n")[0].Split(' '); if (line.Length < 2 || line[0] != "GET") return (405, "Method Not Allowed");
        var path = line[1]; var q = path.IndexOf('?'); if (q >= 0) path = path[..q];
        _log?.Invoke($"airplay dacp: {peer} asked {path}");   // Dec 15 2026: every request is logged, so "the speaker never called" is visible in the log
        var pid = SpeakerAt(peer); if (pid == null) { _log?.Invoke($"airplay dacp: request from {peer} refused (not a connected speaker)"); return (403, "Forbidden"); }
        var m = System.Text.RegularExpressions.Regex.Match(path, "^/ctrl-int/\\d+/([a-z-]+)$"); if (!m.Success) return (404, "Not Found");
        var cmd = m.Groups[1].Value;
        var grp = _s.Registry.Groups().FirstOrDefault(g => g.PlayerIds.Contains(pid));
        var cd = grp != null ? _s.Registry.Get(grp.Id) : null;
        Log.Enqueue(cmd + " " + pid); while (Log.Count > 50) Log.TryDequeue(out _);
        switch (cmd)
        {
            case "playpause": case "discrete-pause":
                if (cd == null) return (204, "No Content");
                if (cd.State == Playback.PlayState.Playing) cd.Pause(); else { AirPlaySpeakers.RetryOnPlay(); cd.Resume(); }
                break;
            case "pause": case "stop": cd?.Pause(); break;
            case "play": case "playresume": if (cd != null) { AirPlaySpeakers.RetryOnPlay(); cd.Resume(); } break;
            case "nextitem": if (cd != null) { _s.Keep?.FillForSkip(cd); cd.Next(); } break;
            case "previtem": cd?.Prev(); break;
            case "volumeup": case "volumedown": case "mutetoggle": break;      // the Sonos adjusts its own volume; SonosSync reads it back
            case "beginff": case "beginrew": case "playstatusupdate": break;
            default: return (404, "Not Found");
        }
        _log?.Invoke($"airplay dacp: {cmd} from {pid}");
        return (204, "No Content");
    }

    public void Dispose() { _cts.Cancel(); try { _l.Stop(); } catch { } if (ReferenceEquals(_inst, this)) _inst = null; }
}
