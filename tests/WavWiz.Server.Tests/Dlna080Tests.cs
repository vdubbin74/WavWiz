using System.Net;
using System.Net.Sockets;
using System.Text;
using WavWiz.Core.Dlna;
using WavWiz.Server.Api;
using WavWiz.Server.Dlna;
using WavWiz.Server.Dsp;
using WavWiz.Server.Media;
using WavWiz.Server.Net;
using WavWiz.Core.Cast;
using WavWiz.Core.Clock;
using WavWiz.Server.Playback;
using WavWiz.Server.Zones;
namespace WavWiz.Server.Tests;

/// <summary>0.8.0: DLNA / UPnP renderer output - SSDP + description parsing, SOAP, and a connect / watchdog / disconnect run against a fake renderer.</summary>
public class Dlna080Tests
{
    const string Desc = """
<?xml version="1.0"?>
<root xmlns="urn:schemas-upnp-org:device-1-0"><specVersion><major>1</major><minor>0</minor></specVersion>
<device><deviceType>urn:schemas-upnp-org:device:Basic:1</deviceType><friendlyName>Root</friendlyName><UDN>uuid:root</UDN>
<deviceList><device><deviceType>urn:schemas-upnp-org:device:MediaRenderer:1</deviceType><friendlyName>Kitchen &amp; Bar</friendlyName>
<manufacturer>Acme</manufacturer><modelName>R1</modelName><UDN>uuid:1234-abcd</UDN>
<serviceList>
<service><serviceType>urn:schemas-upnp-org:service:RenderingControl:1</serviceType><serviceId>urn:upnp-org:serviceId:RenderingControl</serviceId><controlURL>/rc/ctl</controlURL></service>
<service><serviceType>urn:schemas-upnp-org:service:AVTransport:1</serviceType><serviceId>urn:upnp-org:serviceId:AVTransport</serviceId><controlURL>av/ctl</controlURL></service>
</serviceList></device></deviceList></device></root>
""";

    [Fact]
    public void Ssdp_and_description_parsing()
    {
        Assert.Contains("ST: urn:schemas-upnp-org:device:MediaRenderer:1\r\n", Upnp.MSearch());
        Assert.Contains("MAN: \"ssdp:discover\"", Upnp.MSearch());
        var h = Upnp.ParseSsdp("HTTP/1.1 200 OK\r\nCACHE-CONTROL: max-age=1800\r\nlocation: http://10.0.0.5:49152/desc.xml\r\nST: x\r\n\r\n")!;
        Assert.Equal("http://10.0.0.5:49152/desc.xml", h["LOCATION"]);
        Assert.Null(Upnp.ParseSsdp("NOTIFY * HTTP/1.1\r\n\r\n"));
        var d = Upnp.ParseDescription(Desc, "http://10.0.0.5:49152/dev/desc.xml")!;
        Assert.Equal("Kitchen & Bar", d.Name); Assert.Equal("1234-abcd", d.Key); Assert.Equal("10.0.0.5", d.Address);
        Assert.Equal("http://10.0.0.5:49152/dev/av/ctl", d.AvTransportUrl);      // relative to the description URL
        Assert.Equal("http://10.0.0.5:49152/rc/ctl", d.RenderingControlUrl);
        var withBase = Desc.Replace("<specVersion>", "<URLBase>http://10.0.0.5:1400/</URLBase><specVersion>");
        Assert.Equal("http://10.0.0.5:1400/av/ctl", Upnp.ParseDescription(withBase, "http://10.0.0.5:49152/dev/desc.xml")!.AvTransportUrl);   // same device, other port
        // 0.8.0 (review): control URLs never point at another machine (URLBase or an absolute controlURL)
        Assert.Null(Upnp.ParseDescription(Desc.Replace("<specVersion>", "<URLBase>http://10.0.0.9:1400/</URLBase><specVersion>"), "http://10.0.0.5:49152/dev/desc.xml"));
        Assert.Null(Upnp.ParseDescription(Desc.Replace("<controlURL>av/ctl</controlURL>", "<controlURL>http://192.168.1.1/admin</controlURL>"), "http://10.0.0.5:49152/dev/desc.xml"));
        var noRc = Upnp.ParseDescription(Desc.Replace("<controlURL>/rc/ctl</controlURL>", "<controlURL>http://10.0.0.7/rc</controlURL>"), "http://10.0.0.5:49152/dev/desc.xml")!;
        Assert.Null(noRc.RenderingControlUrl);
        Assert.Null(Upnp.ParseDescription(Desc.Replace("MediaRenderer", "MediaServer"), "http://10.0.0.5/d.xml"));
    }

    [Fact]
    public void Ssdp_location_must_be_on_the_address_that_answered()
    {
        var from = IPAddress.Parse("192.168.1.62");
        Assert.True(Upnp.LocationMatches("http://192.168.1.62:49152/desc.xml", from));
        Assert.True(Upnp.LocationMatches("http://192.168.1.62/d.xml", IPAddress.Parse("192.168.1.62").MapToIPv6()));   // dual-stack socket
        Assert.False(Upnp.LocationMatches("http://192.168.1.1/desc.xml", from));        // another machine (router admin page, a NAS, ...)
        Assert.False(Upnp.LocationMatches("http://127.0.0.1:47800/api/v1/x", from));    // the server itself
        Assert.False(Upnp.LocationMatches("http://evil.example/desc.xml", from));        // host names are not resolved
        Assert.False(Upnp.LocationMatches("https://192.168.1.62/desc.xml", from));
        Assert.False(Upnp.LocationMatches("file:///etc/passwd", from));
        Assert.False(Upnp.LocationMatches("not a url", from));
    }

    [Fact]
    public async Task Device_description_download_is_capped_at_256_KB()
    {
        Assert.Equal(256 * 1024, Upnp.MaxDescriptionBytes);
        var l = new HttpListener(); int port = 0;
        for (int i = 0; ; i++) { port = 20000 + Random.Shared.Next(30000); try { l.Prefixes.Clear(); l.Prefixes.Add($"http://127.0.0.1:{port}/"); l.Start(); break; } catch when (i < 10) { l = new HttpListener(); } }
        using var cts = new CancellationTokenSource();
        _ = Task.Run(async () =>
        {
            while (!cts.IsCancellationRequested)
            {
                HttpListenerContext c; try { c = await l.GetContextAsync(); } catch { return; }
                var path = c.Request.Url!.AbsolutePath; byte[] body;
                if (path == "/ok") body = Encoding.UTF8.GetBytes(Desc);
                else body = Encoding.UTF8.GetBytes("<root>" + new string('x', 300 * 1024) + "</root>");
                if (path == "/chunked") c.Response.SendChunked = true; else c.Response.ContentLength64 = body.Length;
                try { await c.Response.OutputStream.WriteAsync(body); c.Response.Close(); } catch { }
            }
        });
        try
        {
            using var http = new HttpClient();
            var ok = await Upnp.FetchDescriptionAsync(http, $"http://127.0.0.1:{port}/ok");
            Assert.Equal("Kitchen & Bar", Upnp.ParseDescription(ok, $"http://127.0.0.1:{port}/ok")!.Name);
            await Assert.ThrowsAsync<InvalidDataException>(() => Upnp.FetchDescriptionAsync(http, $"http://127.0.0.1:{port}/big"));       // by Content-Length
            await Assert.ThrowsAsync<InvalidDataException>(() => Upnp.FetchDescriptionAsync(http, $"http://127.0.0.1:{port}/chunked"));   // no length: stops reading at the cap
        }
        finally { cts.Cancel(); l.Stop(); l.Close(); }
    }

    [Fact]
    public void Soap_and_didl_are_escaped_and_faults_read()
    {
        var b = Upnp.SoapBody(Upnp.AvTransport, "SetAVTransportURI", ("InstanceID", "0"), ("CurrentURIMetaData", Upnp.Didl("http://h/a.wav?x=1&y=2", "A<B")));
        Assert.Contains("<u:SetAVTransportURI xmlns:u=\"urn:schemas-upnp-org:service:AVTransport:1\">", b);
        Assert.Contains("&lt;DIDL-Lite", b); Assert.DoesNotContain("<DIDL-Lite", b);
        var didl = System.Xml.Linq.XDocument.Parse(Upnp.Didl("http://h/a.wav?x=1&y=2", "A<B"));
        Assert.Equal("http://h/a.wav?x=1&y=2", didl.Descendants().First(e => e.Name.LocalName == "res").Value);
        Assert.StartsWith("http-get:*:audio/wav:", didl.Descendants().First(e => e.Name.LocalName == "res").Attribute("protocolInfo")!.Value);
        Assert.Equal("UPnP error 714 Illegal MIME-type", Upnp.Fault("<s:Envelope xmlns:s=\"x\"><s:Body><s:Fault><detail><UPnPError xmlns=\"urn:schemas-upnp-org:control-1-0\"><errorCode>714</errorCode><errorDescription>Illegal MIME-type</errorDescription></UPnPError></detail></s:Fault></s:Body></s:Envelope>"));
        Assert.True(DlnaOutputs.NeedsRestart("STOPPED")); Assert.True(DlnaOutputs.NeedsRestart("NO_MEDIA_PRESENT")); Assert.True(DlnaOutputs.NeedsRestart("PAUSED_PLAYBACK")); Assert.False(DlnaOutputs.NeedsRestart("TRANSITIONING")); Assert.False(DlnaOutputs.NeedsRestart("PLAYING"));
        Assert.Equal("transport", DlnaApi.Classify("SetAVTransportURI failed: UPnP error 714 Illegal MIME-type", "K").Code);
        Assert.Equal("discovery", DlnaApi.Classify("Connection refused", "K").Code);
        var slow = DlnaApi.Classify("The request was canceled due to the configured HttpClient.Timeout of 8 seconds elapsing.", "TX-NR626");
        Assert.Equal("transport", slow.Code);
        Assert.Equal("It took too long to confirm", slow.Title);
        Assert.DoesNotContain("Couldn't reach it", slow.Title, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("Couldn't reach it", slow.Text, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("Retry", slow.Text);
        Assert.Equal("transport", DlnaApi.Classify("A task was canceled.", "LG webOS TV UF6450").Code);
        Assert.Equal("discovery", DlnaApi.Classify("No route to host", "K").Code);
    }

    [Fact]
    public void KeepDespiteError_only_when_the_renderer_is_already_pulling_the_stream()
    {
        var timeout = new TaskCanceledException("The request was canceled due to the configured HttpClient.Timeout of 25 seconds elapsing.", new TimeoutException());
        Assert.True(DlnaOutputs.IsTimeout(timeout));
        Assert.True(DlnaOutputs.KeepDespiteError(timeout, 1));
        Assert.False(DlnaOutputs.KeepDespiteError(timeout, 0));
        Assert.False(DlnaOutputs.KeepDespiteError(new InvalidOperationException("Play failed: UPnP error 714 Illegal MIME-type"), 1));
        using var cts = new CancellationTokenSource(); cts.Cancel();
        Assert.False(DlnaOutputs.KeepDespiteError(timeout, 1, cts.Token));
    }

    /// <summary>A UPnP renderer on loopback: answers a unicast M-SEARCH, serves its description, records SOAP actions, reports a transport state.</summary>
    sealed class FakeRenderer : IDisposable
    {
        readonly HttpListener _l = new(); readonly UdpClient _u = new(new IPEndPoint(IPAddress.Loopback, 0)); readonly CancellationTokenSource _cts = new();
        public readonly List<string> Actions = new(); public string State = "PLAYING"; public string? LastUri; public int Port;
        public bool HangSetUri, FetchStreamOnSetUri;
        HttpClient? _fetch;
        public IPEndPoint Ssdp => (IPEndPoint)_u.Client.LocalEndPoint!;
        public FakeRenderer()
        {
            for (int i = 0; ; i++) { Port = 20000 + Random.Shared.Next(30000); try { _l.Prefixes.Clear(); _l.Prefixes.Add($"http://127.0.0.1:{Port}/"); _l.Start(); break; } catch when (i < 10) { } }
            _ = Task.Run(Http); _ = Task.Run(Udp);
        }
        async Task Udp()
        {
            while (!_cts.IsCancellationRequested)
            {
                try { var r = await _u.ReceiveAsync(_cts.Token); if (Encoding.ASCII.GetString(r.Buffer).StartsWith("M-SEARCH")) await _u.SendAsync(Encoding.ASCII.GetBytes($"HTTP/1.1 200 OK\r\nLOCATION: http://127.0.0.1:{Port}/desc.xml\r\nST: {Upnp.MediaRenderer}\r\nUSN: uuid:1234-abcd::{Upnp.MediaRenderer}\r\n\r\n"), r.RemoteEndPoint); }
                catch { return; }
            }
        }
        async Task Http()
        {
            while (_l.IsListening)
            {
                HttpListenerContext c; try { c = await _l.GetContextAsync(); } catch { return; }
                string body = "";
                if (c.Request.Url!.AbsolutePath == "/desc.xml") body = Desc;
                else
                {
                    var req = await new StreamReader(c.Request.InputStream).ReadToEndAsync();
                    var act = (c.Request.Headers["SOAPACTION"] ?? "").Trim('"').Split('#').Last();
                    lock (Actions) Actions.Add(act);
                    if (act == "SetAVTransportURI") { LastUri = System.Xml.Linq.XDocument.Parse(req).Descendants().First(e => e.Name.LocalName == "CurrentURI").Value; State = "PLAYING"; if (FetchStreamOnSetUri && LastUri != null) StartFetch(LastUri); }
                    if (act == "Stop") State = "STOPPED";
                    if (HangSetUri && act is "SetAVTransportURI" or "Play") { try { await Task.Delay(Timeout.Infinite, _cts.Token); } catch { return; } }
                    var outArgs = act == "GetTransportInfo" ? $"<CurrentTransportState>{State}</CurrentTransportState><CurrentTransportStatus>OK</CurrentTransportStatus><CurrentSpeed>1</CurrentSpeed>" : "";
                    body = $"<?xml version=\"1.0\"?><s:Envelope xmlns:s=\"http://schemas.xmlsoap.org/soap/envelope/\"><s:Body><u:{act}Response xmlns:u=\"x\">{outArgs}</u:{act}Response></s:Body></s:Envelope>";
                }
                var bytes = Encoding.UTF8.GetBytes(body); c.Response.ContentType = "text/xml"; await c.Response.OutputStream.WriteAsync(bytes); c.Response.Close();
            }
        }
        public int Count(string a) { lock (Actions) return Actions.Count(x => x == a); }
        void StartFetch(string uri)
        {
            _fetch ??= new HttpClient { Timeout = Timeout.InfiniteTimeSpan };
            _ = _fetch.GetAsync(uri, HttpCompletionOption.ResponseHeadersRead, _cts.Token);
        }
        public void Dispose() { _cts.Cancel(); _fetch?.Dispose(); _u.Dispose(); try { _l.Stop(); } catch { } }
    }

    [Fact]
    public async Task Search_connect_watchdog_and_disconnect_against_a_fake_renderer()
    {
        using var f = new FakeRenderer();
        using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(5) };
        var found = await Upnp.SearchAsync(IPAddress.Loopback, TimeSpan.FromSeconds(1), http, target: f.Ssdp);
        var d = Assert.Single(found);
        Assert.Equal("Kitchen & Bar", d.Name); Assert.Equal($"http://127.0.0.1:{f.Port}/av/ctl", d.AvTransportUrl);

        using var t = new TempDir(); var db = new Db(t.File("u.db")); db.Migrate(); var ev = new EventHub();
        var c0 = new Conductor(db, ev, TestMedia.Ffmpeg) { LeadMs = 300 };
        using var reg = new ConductorRegistry(c0, id => new Conductor(db, ev, TestMedia.Ffmpeg, c0.Clock, id) { LeadMs = 300 }, db, ev);
        await using var outs = new DlnaOutputs(reg, http) { HttpPort = () => 47800, BindAddress = () => "0.0.0.0", WatchMs = 150 };
        var o = await outs.ConnectAsync(d, 0, 35);
        Assert.Equal("dlna:1234-abcd", o.Sink.Id);
        Assert.StartsWith("http://127.0.0.1:47800/api/v1/dlna/stream/", f.LastUri); Assert.EndsWith(".wav", f.LastUri);
        Assert.Same(o.Sink, outs.SinkFor(o.Token)); Assert.Null(outs.SinkFor("00000000000000000000000000000000"));
        Assert.Equal(1, f.Count("Play")); Assert.Equal(1, f.Count("SetVolume"));
        Assert.True(o.Subscribed); Assert.NotNull(reg.GroupOf(o.Sink.Id));

        f.State = "STOPPED";                                           // the renderer let go of the stream: the watchdog starts it again
        for (int i = 0; i < 50 && f.Count("Play") < 2; i++) await Task.Delay(100);
        Assert.True(f.Count("Play") >= 2); Assert.True(o.Reloads >= 1);

        Assert.True(await outs.SetVolumeAsync(d.Key, 80)); Assert.Equal(2, f.Count("SetVolume"));
        Assert.True(outs.SetDelay(d.Key, 5000)); Assert.Equal(2000, o.Sink.DelayMs);   // clamped inside the sink's buffer
        Assert.True(await outs.DisconnectAsync(d.Key)); Assert.False(outs.IsConnected(d.Key)); Assert.Null(outs.SinkFor(o.Token));
        Assert.Equal("STOPPED", f.State);
    }
    sealed class StreamStub : IDisposable
    {
        readonly HttpListener _l = new(); readonly DlnaOutputs _outs; readonly CancellationTokenSource _cts = new();
        readonly List<(CastSink sink, System.Threading.Channels.ChannelReader<byte[]> r)> _held = new();
        public int Port { get; }
        public StreamStub(DlnaOutputs outs)
        {
            _outs = outs;
            for (int i = 0; ; i++) { Port = 20000 + Random.Shared.Next(30000); try { _l.Prefixes.Clear(); _l.Prefixes.Add($"http://127.0.0.1:{Port}/"); _l.Start(); break; } catch when (i < 10) { } }
            _ = Task.Run(Run);
        }
        async Task Run()
        {
            while (_l.IsListening && !_cts.IsCancellationRequested)
            {
                HttpListenerContext c; try { c = await _l.GetContextAsync(); } catch { return; }
                var file = c.Request.Url!.AbsolutePath.Split('/').Last();
                var token = file.EndsWith(".wav", StringComparison.OrdinalIgnoreCase) ? file[..^4] : file;
                var sink = _outs.SinkFor(token);
                if (sink == null) { c.Response.StatusCode = 404; c.Response.Close(); continue; }
                var r = sink.Attach();
                c.Response.ContentType = "audio/wav"; c.Response.SendChunked = true;
                lock (_held) _held.Add((sink, r));
                try
                {
                    await foreach (var b in r.ReadAllAsync(_cts.Token))
                    { await c.Response.OutputStream.WriteAsync(b, _cts.Token); await c.Response.OutputStream.FlushAsync(_cts.Token); }
                }
                catch { }
            }
        }
        public void Dispose()
        {
            _cts.Cancel();
            lock (_held) foreach (var (sink, r) in _held) { try { sink.Detach(r); } catch { } }
            try { _l.Stop(); } catch { }
        }
    }

    [Fact]
    public async Task Connect_succeeds_when_SOAP_hangs_but_the_renderer_is_already_pulling_the_stream()
    {
        using var f = new FakeRenderer { HangSetUri = true, FetchStreamOnSetUri = true };
        using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(5) };
        var found = await Upnp.SearchAsync(IPAddress.Loopback, TimeSpan.FromSeconds(1), http, target: f.Ssdp);
        var d = Assert.Single(found);
        var logs = new List<string>();
        using var tmp = new TempDir(); var db = new Db(tmp.File("u.db")); db.Migrate(); var ev = new EventHub();
        var c0 = new Conductor(db, ev, TestMedia.Ffmpeg) { LeadMs = 300 };
        using var reg = new ConductorRegistry(c0, id => new Conductor(db, ev, TestMedia.Ffmpeg, c0.Clock, id) { LeadMs = 300 }, db, ev);
        await using var outs = new DlnaOutputs(reg, http, m => { lock (logs) logs.Add(m); }) { BindAddress = () => "127.0.0.1", PlayTimeout = TimeSpan.FromSeconds(5), StopTimeout = TimeSpan.FromMilliseconds(200), WatchMs = 60_000 };
        using var stub = new StreamStub(outs);
        outs.HttpPort = () => stub.Port;
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(3));
        var o = await outs.ConnectAsync(d, 0, 50, cts.Token, subscribe: false);
        Assert.True(outs.IsConnected(d.Key));
        Assert.True(o.Sink.Readers >= 1);
        lock (logs) Assert.Contains(logs, x => x.Contains("already pulling the stream", StringComparison.OrdinalIgnoreCase));
        await outs.DisconnectAsync(d.Key);
    }

    [Fact]
    public async Task Connect_fails_when_SOAP_times_out_and_the_renderer_never_fetches_the_stream()
    {
        using var f = new FakeRenderer { HangSetUri = true };
        using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(5) };
        var found = await Upnp.SearchAsync(IPAddress.Loopback, TimeSpan.FromSeconds(1), http, target: f.Ssdp);
        var d = Assert.Single(found);
        var logs = new List<string>();
        using var tmp = new TempDir(); var db = new Db(tmp.File("u.db")); db.Migrate(); var ev = new EventHub();
        var c0 = new Conductor(db, ev, TestMedia.Ffmpeg) { LeadMs = 300 };
        using var reg = new ConductorRegistry(c0, id => new Conductor(db, ev, TestMedia.Ffmpeg, c0.Clock, id) { LeadMs = 300 }, db, ev);
        await using var outs = new DlnaOutputs(reg, http, m => { lock (logs) logs.Add(m); }) { BindAddress = () => "127.0.0.1", PlayTimeout = TimeSpan.FromMilliseconds(300), StopTimeout = TimeSpan.FromMilliseconds(50), WatchMs = 60_000 };
        var ex = await Assert.ThrowsAnyAsync<Exception>(() => outs.ConnectAsync(d, 0, 50, default, subscribe: false));
        Assert.True(DlnaOutputs.IsTimeout(ex) || ex is OperationCanceledException);
        Assert.False(outs.IsConnected(d.Key));
        lock (logs) Assert.Contains(logs, x => x.Contains("failed", StringComparison.OrdinalIgnoreCase));
    }

[Fact]
    public void EligibleSsdpBind_skips_loopback_any_and_APIPA_keeps_LAN_and_Tailscale()
    {
        Assert.False(Upnp.EligibleSsdpBind(IPAddress.Loopback));
        Assert.False(Upnp.EligibleSsdpBind(IPAddress.Any));
        Assert.False(Upnp.EligibleSsdpBind(IPAddress.Parse("169.254.10.1")));
        Assert.False(Upnp.EligibleSsdpBind(IPAddress.IPv6Any));
        Assert.True(Upnp.EligibleSsdpBind(IPAddress.Parse("192.168.1.50")));
        Assert.True(Upnp.EligibleSsdpBind(IPAddress.Parse("100.100.12.34")));   // Tailscale is eligible; it is searched as one of many NICs
        Assert.True(Upnp.EligibleSsdpBind(IPAddress.Parse("10.0.0.8")));
    }

    [Fact]
    public void SearchBindAddresses_Any_uses_every_eligible_IPv4_and_a_specific_bind_stays_on_that_NIC()
    {
        var lan = IPAddress.Parse("192.168.1.50");
        var ts = IPAddress.Parse("100.100.12.34");
        var apipa = IPAddress.Parse("169.254.1.1");
        var available = new[] { lan, ts, IPAddress.Loopback, apipa, IPAddress.Any };
        var fromAny = Upnp.SearchBindAddresses(IPAddress.Any, available);
        Assert.Equal(new[] { lan, ts }, fromAny);
        var fromMap = Upnp.SearchBindAddresses(IPAddress.Parse("::ffff:0.0.0.0"), available);
        Assert.Equal(new[] { lan, ts }, fromMap);
        Assert.Equal(new[] { lan }, Upnp.SearchBindAddresses(lan, available));
        Assert.Equal(new[] { IPAddress.Any }, Upnp.SearchBindAddresses(IPAddress.Any, Array.Empty<IPAddress>()));
    }
    [Fact]
    public void TestSound_on_a_connected_DLNA_zone_uses_the_external_sink_not_a_player_session()
    {
        using var t = new TempDir(); var db = new Db(t.File("u.db")); db.Migrate();
        var ev = new EventHub(); var dsp = new DspService(db);
        var cfg = new ServerConfig { DataDir = t.Path, BindAddress = "127.0.0.1", HttpPort = 0, AudioPort = 0, ClockPort = 0 };
        var clock = new StopwatchClock();
        var host = new AudioHost(cfg, new AuthService(db), clock, new ClockHost(cfg, clock));
        var cond = new Conductor(db, ev, TestMedia.Ffmpeg) { LeadMs = 300 };
        var zones = new ZoneManager(db, host, cond, ev, dsp);
        db.Exec("INSERT INTO zone(name,player_id,sort,volume) VALUES('TX-NR626','dlna:54b0ed74-baed-74b9-2ae4-7409bab9b30a',1,50)");
        var id = Convert.ToInt64(db.Scalar("SELECT id FROM zone WHERE player_id=$p", ("$p", "dlna:54b0ed74-baed-74b9-2ae4-7409bab9b30a")));

        Assert.Equal("TX-NR626 is not connected right now.", zones.TestSound(id));

        string? tested = null;
        zones.ExternalOnline = pid => pid.StartsWith("dlna:", StringComparison.Ordinal);
        zones.ExternalTestSound = pid => { tested = pid; return true; };
        Assert.Null(zones.TestSound(id));
        Assert.Equal("dlna:54b0ed74-baed-74b9-2ae4-7409bab9b30a", tested);

        zones.Patch(id, null, null, null, false);
        Assert.Equal("TX-NR626 is switched off - switch it on first.", zones.TestSound(id));
    }

    [Fact]
    public async Task EnsurePlaying_skips_when_already_PLAYING_with_a_reader_unless_forced_and_debounces_rapid_calls()
    {
        using var f = new FakeRenderer();
        using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(5) };
        var found = await Upnp.SearchAsync(IPAddress.Loopback, TimeSpan.FromSeconds(1), http, target: f.Ssdp);
        var d = Assert.Single(found);
        var logs = new List<string>();
        using var tmp = new TempDir(); var db = new Db(tmp.File("u.db")); db.Migrate(); var ev = new EventHub();
        var c0 = new Conductor(db, ev, TestMedia.Ffmpeg) { LeadMs = 300 };
        using var reg = new ConductorRegistry(c0, id => new Conductor(db, ev, TestMedia.Ffmpeg, c0.Clock, id) { LeadMs = 300 }, db, ev);
        await using var outs = new DlnaOutputs(reg, http, m => { lock (logs) logs.Add(m); })
        { BindAddress = () => "127.0.0.1", WatchMs = 60_000, EnsurePlayingDebounce = TimeSpan.FromSeconds(30) };
        var o = await outs.ConnectAsync(d, 0, 50);
        Assert.Contains(logs, x => x.Contains("sending SetAVTransportURI + Play", StringComparison.Ordinal));
        int plays = f.Count("Play");
        var reader = o.Sink.Attach();
        try
        {
            f.State = "PLAYING";
            Assert.True(await outs.EnsurePlayingAsync(d.Key, force: false));
            Assert.Equal(plays, f.Count("Play"));
            lock (logs) Assert.Contains(logs, x => x.Contains("already PLAYING with an active reader", StringComparison.Ordinal));

            Assert.True(await outs.EnsurePlayingAsync(d.Key, force: true));
            Assert.True(f.Count("Play") > plays);
            int afterForce = f.Count("Play");
            Assert.True(await outs.EnsurePlayingAsync(d.Key, force: true));
            Assert.Equal(afterForce, f.Count("Play"));
            lock (logs) Assert.Contains(logs, x => x.Contains("Play debounced", StringComparison.Ordinal));
        }
        finally { o.Sink.Detach(reader); }
        lock (logs) Assert.Contains(logs, x => x.Contains("http reader detached", StringComparison.Ordinal));
        await outs.DisconnectAsync(d.Key);
    }

    [Fact]
    public void User_PlayItems_and_Resume_ask_DLNA_sinks_in_that_group_to_play_Next_does_not()
    {
        using var tmp = new TempDir(); var db = new Db(tmp.File("u.db")); db.Migrate(); var ev = new EventHub();
        var c0 = new Conductor(db, ev, TestMedia.Ffmpeg) { LeadMs = 300 };
        using var reg = new ConductorRegistry(c0, id => new Conductor(db, ev, TestMedia.Ffmpeg, c0.Clock, id) { LeadMs = 300 }, db, ev);
        int n = 0; string? gid = null;
        reg.UserStartedPlaying = c => { n++; gid = c.GroupId; };
        TestMedia.Tone(tmp.File("a.flac"), 6, 440, "A"); TestMedia.Tone(tmp.File("b.flac"), 6, 550, "B");
        QueueItem Track(string file) => new(0, "track", tmp.File(file), file, "", "", 6000, null);
        c0.PlayItems(new[] { Track("a.flac"), Track("b.flac") }, 0);
        Assert.Equal(1, n); Assert.Equal(Conductor.DefaultGroupId, gid);
        c0.Next();
        Assert.Equal(1, n);
        c0.Pause();
        c0.Resume();
        Assert.Equal(2, n);
    }
}
