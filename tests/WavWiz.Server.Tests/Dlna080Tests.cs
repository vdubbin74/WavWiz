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
    const string Dial = """
<?xml version="1.0" encoding="UTF-8"?>
<root xmlns="urn:schemas-upnp-org:device-1-0">
  <specVersion><major>1</major><minor>0</minor></specVersion>
  <device>
    <deviceType>urn:dial-multiscreen-org:service:dial:1</deviceType>
    <friendlyName>[LG] webOS TV UF6450</friendlyName>
    <manufacturer>LG Electronics</manufacturer>
    <modelName>LG Smart TV</modelName>
    <UDN>uuid:f61b8980-2896-d9cc-41ef-47766a8fb96d</UDN>
  </device>
</root>
""";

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
        Assert.True(DlnaOutputs.NeedsRestart("PAUSED_PLAYBACK", 0)); Assert.False(DlnaOutputs.NeedsRestart("PAUSED_PLAYBACK", 1));
        Assert.False(DlnaOutputs.NeedsRestart("STOPPED", 1)); Assert.False(DlnaOutputs.NeedsRestart("NO_MEDIA_PRESENT", 1));
        Assert.Equal(4000, DlnaSpeakers.ReconnectDelayMs(0, 4000));
        Assert.Equal(30_000, DlnaSpeakers.ReconnectDelayMs(1)); Assert.Equal(30_000, DlnaSpeakers.ReconnectDelayMs(39));
        Assert.Equal(60_000, DlnaSpeakers.ReconnectDelayMs(40)); Assert.Equal(60_000, DlnaSpeakers.ReconnectDelayMs(100));
        Assert.True(DlnaOutputs.IsTransportLocked(new InvalidOperationException("Play failed: UPnP error 705 Transport is locked")));
        Assert.False(DlnaOutputs.IsTransportLocked(new InvalidOperationException("Play failed: UPnP error 714 Illegal MIME-type")));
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
        public bool HangSetUri, FetchStreamOnSetUri, FailPlay, FailGetTransport;
        public string DescriptionXml = Desc;
        public int SlowSoapMs, FetchDelayMs;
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
                if (c.Request.Url!.AbsolutePath == "/desc.xml") body = DescriptionXml;
                else
                {
                    var req = await new StreamReader(c.Request.InputStream).ReadToEndAsync();
                    var act = (c.Request.Headers["SOAPACTION"] ?? "").Trim('"').Split('#').Last();
                    lock (Actions) Actions.Add(act);
                    if (act == "SetAVTransportURI") { LastUri = System.Xml.Linq.XDocument.Parse(req).Descendants().First(e => e.Name.LocalName == "CurrentURI").Value; State = "PLAYING"; if (FetchStreamOnSetUri && LastUri != null) StartFetch(LastUri); }
                    if (act == "Stop") State = "STOPPED";
                    if (FailGetTransport && act == "GetTransportInfo") { c.Response.StatusCode = 500; c.Response.Close(); continue; }
                    if (FailPlay && act == "Play")
                    {
                        c.Response.StatusCode = 500; c.Response.ContentType = "text/xml";
                        var fault = "<?xml version=\"1.0\"?><s:Envelope xmlns:s=\"http://schemas.xmlsoap.org/soap/envelope/\"><s:Body><s:Fault><detail><UPnPError xmlns=\"urn:schemas-upnp-org:control-1-0\"><errorCode>705</errorCode><errorDescription>Transport is locked</errorDescription></UPnPError></detail></s:Fault></s:Body></s:Envelope>";
                        var fb = Encoding.UTF8.GetBytes(fault); await c.Response.OutputStream.WriteAsync(fb); c.Response.Close(); continue;
                    }
                    if (SlowSoapMs > 0 && act is "Stop" or "SetAVTransportURI" or "Play") { try { await Task.Delay(SlowSoapMs, _cts.Token); } catch { return; } }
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
            _ = Task.Run(async () =>
            {
                if (FetchDelayMs > 0) await Task.Delay(FetchDelayMs, _cts.Token);
                await _fetch.GetAsync(uri, HttpCompletionOption.ResponseHeadersRead, _cts.Token);
            });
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


    (TempDir tmp, ConductorRegistry reg) NewReg()
    {
        var tmp = new TempDir(); var db = new Db(tmp.File("u.db")); db.Migrate(); var ev = new EventHub();
        var c0 = new Conductor(db, ev, TestMedia.Ffmpeg) { LeadMs = 300 };
        var reg = new ConductorRegistry(c0, id => new Conductor(db, ev, TestMedia.Ffmpeg, c0.Clock, id) { LeadMs = 300 }, db, ev);
        return (tmp, reg);
    }

    [Fact]
    public async Task Watchdog_PAUSED_PLAYBACK_with_a_reader_sends_Play_only()
    {
        using var f = new FakeRenderer();
        using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(5) };
        var found = await Upnp.SearchAsync(IPAddress.Loopback, TimeSpan.FromSeconds(1), http, target: f.Ssdp);
        var d = Assert.Single(found);
        var logs = new List<string>();
        var (tmp, reg) = NewReg();
        using (tmp)
        using (reg)
        {
            await using var outs = new DlnaOutputs(reg, http, m => { lock (logs) logs.Add(m); })
            { BindAddress = () => "127.0.0.1", WatchMs = 80, EnsurePlayingDebounce = TimeSpan.Zero };
            var o = await outs.ConnectAsync(d, 0, 50);
            int stops = f.Count("Stop"), uris = f.Count("SetAVTransportURI"), plays = f.Count("Play");
            var reader = o.Sink.Attach();
            try
            {
                f.State = "PAUSED_PLAYBACK";
                for (int i = 0; i < 50 && f.Count("Play") <= plays; i++) await Task.Delay(50);
                Assert.True(f.Count("Play") > plays);
                Assert.Equal(uris, f.Count("SetAVTransportURI"));
                Assert.Equal(stops, f.Count("Stop"));
                lock (logs) Assert.Contains(logs, x => x.Contains("sending Play only", StringComparison.Ordinal));
                Assert.True(outs.IsConnected(d.Key));
            }
            finally { o.Sink.Detach(reader); }
            await outs.DisconnectAsync(d.Key);
        }
    }

    [Fact]
    public async Task Watchdog_PAUSED_PLAYBACK_without_a_reader_restarts_the_stream()
    {
        using var f = new FakeRenderer();
        using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(5) };
        var found = await Upnp.SearchAsync(IPAddress.Loopback, TimeSpan.FromSeconds(1), http, target: f.Ssdp);
        var d = Assert.Single(found);
        var logs = new List<string>();
        var (tmp, reg) = NewReg();
        using (tmp)
        using (reg)
        {
            await using var outs = new DlnaOutputs(reg, http, m => { lock (logs) logs.Add(m); })
            { BindAddress = () => "127.0.0.1", WatchMs = 80 };
            var o = await outs.ConnectAsync(d, 0, 50);
            int uris = f.Count("SetAVTransportURI");
            f.State = "PAUSED_PLAYBACK";
            for (int i = 0; i < 50 && f.Count("SetAVTransportURI") <= uris; i++) await Task.Delay(50);
            Assert.True(f.Count("SetAVTransportURI") > uris);
            Assert.True(o.Reloads >= 1);
            lock (logs) Assert.Contains(logs, x => x.Contains("renderer is PAUSED_PLAYBACK, starting the stream again", StringComparison.Ordinal));
            Assert.True(outs.IsConnected(d.Key));
            await outs.DisconnectAsync(d.Key);
        }
    }

    [Fact]
    public async Task Watchdog_Play_failures_do_not_drop_the_speaker_only_GetTransportInfo_failures_do()
    {
        using var f = new FakeRenderer();
        using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(5) };
        var found = await Upnp.SearchAsync(IPAddress.Loopback, TimeSpan.FromSeconds(1), http, target: f.Ssdp);
        var d = Assert.Single(found);
        var logs = new List<string>();
        var (tmp, reg) = NewReg();
        using (tmp)
        using (reg)
        {
            await using var outs = new DlnaOutputs(reg, http, m => { lock (logs) logs.Add(m); })
            { BindAddress = () => "127.0.0.1", WatchMs = 80, PlayTimeout = TimeSpan.FromMilliseconds(400), StopTimeout = TimeSpan.FromMilliseconds(50) };
            var o = await outs.ConnectAsync(d, 0, 50);
            f.FailPlay = true;
            f.State = "STOPPED";
            for (int i = 0; i < 40 && !logs.Exists(x => x.Contains("leaving the speaker connected", StringComparison.Ordinal)); i++) await Task.Delay(50);
            lock (logs) Assert.Contains(logs, x => x.Contains("leaving the speaker connected", StringComparison.Ordinal));
            Assert.True(outs.IsConnected(d.Key));
            lock (logs) Assert.DoesNotContain(logs, x => x.Contains("dropped (", StringComparison.Ordinal));

            f.FailPlay = false;
            f.FailGetTransport = true;
            for (int i = 0; i < 80 && outs.IsConnected(d.Key); i++) await Task.Delay(50);
            Assert.False(outs.IsConnected(d.Key));
            lock (logs) Assert.Contains(logs, x => x.Contains("dropped (", StringComparison.Ordinal));
        }
    }

    [Fact]
    public async Task EnsurePlaying_and_watchdog_do_not_overlap_Stop_Play_on_the_same_renderer()
    {
        using var f = new FakeRenderer { SlowSoapMs = 150 };
        using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(10) };
        var found = await Upnp.SearchAsync(IPAddress.Loopback, TimeSpan.FromSeconds(1), http, target: f.Ssdp);
        var d = Assert.Single(found);
        var (tmp, reg) = NewReg();
        using (tmp)
        using (reg)
        {
            await using var outs = new DlnaOutputs(reg, http)
            { BindAddress = () => "127.0.0.1", WatchMs = 60_000, EnsurePlayingDebounce = TimeSpan.Zero, StopTimeout = TimeSpan.FromSeconds(3), PlayTimeout = TimeSpan.FromSeconds(5) };
            await outs.ConnectAsync(d, 0, 50);
            var t1 = outs.EnsurePlayingAsync(d.Key, force: true, debounce: false);
            var t2 = outs.EnsurePlayingAsync(d.Key, force: true, debounce: false);
            await Task.WhenAll(t1, t2);
            string[] acts; lock (f.Actions) acts = f.Actions.ToArray();
            var seq = acts.Where(a => a is "Stop" or "SetAVTransportURI" or "Play").ToList();
            Assert.True(seq.Count >= 9, string.Join(",", seq)); // connect + two forced plays
            for (int i = 0; i + 2 < seq.Count; i += 3)
            {
                Assert.Equal("Stop", seq[i]);
                Assert.Equal("SetAVTransportURI", seq[i + 1]);
                Assert.Equal("Play", seq[i + 2]);
            }
            await outs.DisconnectAsync(d.Key);
        }
    }

    [Fact]
    public async Task Connect_succeeds_when_Play_returns_705_but_the_renderer_is_already_pulling_the_stream()
    {
        using var f = new FakeRenderer { FailPlay = true, FetchStreamOnSetUri = true, FetchDelayMs = 250 };
        using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(8) };
        var found = await Upnp.SearchAsync(IPAddress.Loopback, TimeSpan.FromSeconds(1), http, target: f.Ssdp);
        var d = Assert.Single(found);
        var logs = new List<string>();
        var (tmp, reg) = NewReg();
        using (tmp)
        using (reg)
        {
            await using var outs = new DlnaOutputs(reg, http, m => { lock (logs) logs.Add(m); })
            { BindAddress = () => "127.0.0.1", PlayTimeout = TimeSpan.FromSeconds(4), StopTimeout = TimeSpan.FromMilliseconds(200), WatchMs = 60_000 };
            using var stub = new StreamStub(outs);
            outs.HttpPort = () => stub.Port;
            var o = await outs.ConnectAsync(d, 0, 50, default, subscribe: false);
            Assert.True(outs.IsConnected(d.Key));
            Assert.True(o.Sink.Readers >= 1);
            lock (logs)
            {
                Assert.Contains(logs, x => x.Contains("705", StringComparison.Ordinal) && x.Contains("waiting to see if the stream starts", StringComparison.Ordinal));
                Assert.Contains(logs, x => x.Contains("already pulling the stream", StringComparison.OrdinalIgnoreCase));
            }
            await outs.DisconnectAsync(d.Key);
        }
    }


    // ---------------- 0.8.0 eISCP, SSDP notify, standby / unassigned, first Test after add ----------------

    static byte[] EiscpExpect(string cmd)
    {
        var data = Encoding.ASCII.GetBytes("!1" + cmd + "\r");
        var pkt = new byte[16 + data.Length];
        Encoding.ASCII.GetBytes("ISCP").CopyTo(pkt, 0);
        pkt[7] = 16;  // header size 0x00000010
        pkt[11] = (byte)data.Length;
        pkt[12] = 1;
        data.CopyTo(pkt, 16);
        return pkt;
    }

    [Fact]
    public void Eiscp_packet_is_the_official_ISCP_header_plus_bang_1_command_CR()
    {
        var pwr = Eiscp.Packet("PWR01");
        Assert.Equal(EiscpExpect("PWR01"), pwr);
        Assert.Equal(24, pwr.Length);
        Assert.Equal(new byte[] { 0, 0, 0, 16 }, pwr[4..8]);
        Assert.Equal(new byte[] { 0, 0, 0, 8 }, pwr[8..12]);
        Assert.Equal("!1PWR01\r", Encoding.ASCII.GetString(pwr[16..]));
        var sli = Eiscp.Packet("SLI2B");
        Assert.Equal(EiscpExpect("SLI2B"), sli);
        Assert.Equal("!1SLI2B\r", Encoding.ASCII.GetString(sli[16..]));
        Assert.Equal(60128, Eiscp.Port);
        Assert.Throws<InvalidOperationException>(() => Eiscp.Packet("PWR00"));
    }

    [Fact]
    public void Eiscp_IsFamily_matches_Onkyo_Pioneer_Integra_and_TX_NR_names()
    {
        Assert.True(Eiscp.IsFamily("Onkyo", model: "TX-NR626"));
        Assert.True(Eiscp.IsFamily("Pioneer"));
        Assert.True(Eiscp.IsFamily("Integra"));
        Assert.True(Eiscp.IsFamily(null, name: "TX-NR626"));
        Assert.True(Eiscp.IsFamily(null, kind: "DLNA (ONKYO)"));
        Assert.False(Eiscp.IsFamily("LG", model: "43QNED70", name: "Living TV"));
        Assert.False(Eiscp.IsFamily(null, name: "Kitchen speaker"));
    }

    sealed class CaptureStream : Stream
    {
        public readonly List<byte> Bytes = new();
        public override bool CanRead => false; public override bool CanSeek => false; public override bool CanWrite => true;
        public override long Length => Bytes.Count; public override long Position { get; set; }
        public override void Flush() { }
        public override int Read(byte[] b, int o, int n) => throw new NotSupportedException();
        public override long Seek(long o, SeekOrigin origin) => throw new NotSupportedException();
        public override void SetLength(long v) => throw new NotSupportedException();
        public override void Write(byte[] b, int o, int n) => Bytes.AddRange(b.AsSpan(o, n).ToArray());
        public override ValueTask WriteAsync(ReadOnlyMemory<byte> b, CancellationToken ct = default) { Bytes.AddRange(b.ToArray()); return ValueTask.CompletedTask; }
    }

    [Fact]
    public async Task Eiscp_SendWake_writes_PWR01_then_SLI2B_and_never_PWR00()
    {
        var cap = new CaptureStream();
        var prevOpen = Eiscp.Open; var prevGap = Eiscp.Gap;
        Eiscp.Open = (_, _, _) => Task.FromResult<Stream>(cap);
        Eiscp.Gap = TimeSpan.Zero;
        try
        {
            await Eiscp.SendWakeAsync("192.168.1.144");
            var got = cap.Bytes.ToArray();
            var pwr = Eiscp.Packet("PWR01"); var sli = Eiscp.Packet("SLI2B");
            Assert.Equal(pwr.Concat(sli).ToArray(), got);
            Assert.DoesNotContain("PWR00", Encoding.ASCII.GetString(got));
        }
        finally { Eiscp.Open = prevOpen; Eiscp.Gap = prevGap; }
    }

    [Fact]
    public void ParseSsdpNotify_matches_saved_by_USN_or_LOCATION_host_and_ParseSsdp_still_ignores_NOTIFY()
    {
        Assert.Null(Upnp.ParseSsdp("NOTIFY * HTTP/1.1\r\nNTS: ssdp:alive\r\n\r\n"));
        var h = Upnp.ParseSsdpNotify("NOTIFY * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nNTS: ssdp:alive\r\nUSN: uuid:54b0ed74-baed-74b9-2ae4-7409bab9b30a::urn:schemas-upnp-org:device:MediaRenderer:1\r\nLOCATION: http://192.168.1.144:8080/desc.xml\r\n\r\n")!;
        Assert.Equal("ssdp:alive", Upnp.NotifyNts(h));
        Assert.Equal("54b0ed74-baed-74b9-2ae4-7409bab9b30a", Upnp.KeyFromUsn(h["USN"]));
        Assert.True(Upnp.NotifyMatchesSaved(h, "54b0ed74-baed-74b9-2ae4-7409bab9b30a", "http://192.168.1.144:8080/old.xml"));
        var byHost = Upnp.ParseSsdpNotify("NOTIFY * HTTP/1.1\r\nNTS: ssdp:alive\r\nLOCATION: http://192.168.1.144:8080/desc.xml\r\n\r\n")!;
        Assert.True(Upnp.NotifyMatchesSaved(byHost, "other-key", "http://192.168.1.144:1234/d.xml"));
        Assert.False(Upnp.NotifyMatchesSaved(byHost, "other-key", "http://192.168.1.99/d.xml"));
        var bye = Upnp.ParseSsdpNotify("NOTIFY * HTTP/1.1\r\nNTS: ssdp:byebye\r\nUSN: uuid:54b0ed74-baed-74b9-2ae4-7409bab9b30a\r\n\r\n")!;
        Assert.Equal("ssdp:byebye", Upnp.NotifyNts(bye));
    }

    [Fact]
    public void ShouldHandleAlive_debounces_repeated_bursts()
    {
        var last = new Dictionary<string, DateTimeOffset>(StringComparer.OrdinalIgnoreCase);
        var t0 = DateTimeOffset.Parse("2026-11-30T16:00:00Z");
        Assert.True(DlnaSpeakers.ShouldHandleAlive("k", t0, last, TimeSpan.FromSeconds(3)));
        Assert.False(DlnaSpeakers.ShouldHandleAlive("k", t0.AddSeconds(2), last, TimeSpan.FromSeconds(3)));
        Assert.True(DlnaSpeakers.ShouldHandleAlive("k", t0.AddSeconds(3), last, TimeSpan.FromSeconds(3)));
    }

    Services Bare(Db db, EventHub ev) => new()
    {
        Cfg = new ServerConfig { BindAddress = "127.0.0.1", HttpPort = 0, AudioPort = 0, ClockPort = 0 },
        Db = db, Events = ev,
        Auth = null!, Library = null!, Conductor = null!, Registry = null!,
        Audio = null!, Clock = null!, Zones = null!, Dsp = null!, Cal = null!, Ca = null!, Art = null!,
        Stop = new CancellationTokenSource()
    };

    void SaveSpeaker(Services s, string key, string location, string name)
    {
        s.Db.SetSetting(DlnaSpeakers.Key, System.Text.Json.JsonSerializer.Serialize(new[] { new DlnaSpeakers.Saved(key, location, name) }));
    }

    [Fact]
    public void Unassigned_SSDP_alive_sets_standby_and_does_not_reconnect_byebye_sets_offline()
    {
        using var tmp = new TempDir(); var db = new Db(tmp.File("u.db")); db.Migrate(); var ev = new EventHub();
        var s = Bare(db, ev);
        const string key = "54b0ed74-baed-74b9-2ae4-7409bab9b30a";
        SaveSpeaker(s, key, "http://192.168.1.144:8080/desc.xml", "TX-NR626");
        var prev = DlnaSpeakers.AssignedCheck;
        DlnaSpeakers.AssignedCheck = (_, _) => false;
        try
        {
            var logs = new List<string>();
            var alive = Upnp.ParseSsdpNotify("NOTIFY * HTTP/1.1\r\nNTS: ssdp:alive\r\nUSN: uuid:" + key + "\r\n\r\n")!;
            DlnaSpeakers.OnNotify(s, m => logs.Add(m), alive);
            Assert.Equal("standby", DlnaSpeakers.StateOf(s, key));
            Assert.Contains(logs, x => x.Contains("presence only", StringComparison.Ordinal));
            Assert.DoesNotContain(logs, x => x.Contains("reconnecting", StringComparison.Ordinal));

            logs.Clear();
            var bye = Upnp.ParseSsdpNotify("NOTIFY * HTTP/1.1\r\nNTS: ssdp:byebye\r\nUSN: uuid:" + key + "\r\n\r\n")!;
            DlnaSpeakers.OnNotify(s, m => logs.Add(m), bye);
            Assert.Equal("offline", DlnaSpeakers.StateOf(s, key));
            Assert.Contains(logs, x => x.Contains("byebye", StringComparison.OrdinalIgnoreCase));
        }
        finally { DlnaSpeakers.AssignedCheck = prev; }
    }

    [Fact]
    public async Task Unassigned_speakers_are_not_reconnected_or_woken()
    {
        using var tmp = new TempDir(); var db = new Db(tmp.File("u.db")); db.Migrate(); var ev = new EventHub();
        var s = Bare(db, ev);
        const string key = "abc-unassigned";
        SaveSpeaker(s, key, "http://127.0.0.1:9/desc.xml", "TX-NR626");
        var prevA = DlnaSpeakers.AssignedCheck; var prevOpen = Eiscp.Open;
        var opened = 0;
        Eiscp.Open = (_, _, _) => { opened++; return Task.FromResult<Stream>(new MemoryStream()); };
        DlnaSpeakers.AssignedCheck = (_, _) => false;
        var logs = new List<string>();
        try
        {
            Assert.True(DlnaSpeakers.IsParked(s, key));
            Assert.False(await DlnaSpeakers.TryReconnectAsync(s, m => logs.Add(m), key, default));
            await DlnaSpeakers.MaybeWakeAsync(s, key, m => logs.Add(m), default);
            Assert.Equal(0, opened);
            Assert.DoesNotContain(logs, x => x.Contains("eISCP", StringComparison.OrdinalIgnoreCase) || x.Contains("reconnected", StringComparison.Ordinal));
        }
        finally { DlnaSpeakers.AssignedCheck = prevA; Eiscp.Open = prevOpen; }
    }

    [Fact]
    public async Task Assigned_Onkyo_MaybeWake_sends_PWR01_then_SLI2B_and_debounces()
    {
        using var tmp = new TempDir(); var db = new Db(tmp.File("u.db")); db.Migrate(); var ev = new EventHub();
        var s = Bare(db, ev);
        const string key = "onkyo-1";
        SaveSpeaker(s, key, "http://192.168.1.144:8080/desc.xml", "TX-NR626");
        var cap = new CaptureStream();
        var prevA = DlnaSpeakers.AssignedCheck; var prevOpen = Eiscp.Open; var prevGap = Eiscp.Gap; var prevDeb = DlnaSpeakers.WakeDebounce;
        Eiscp.Open = (host, port, _) => { Assert.Equal("192.168.1.144", host); Assert.Equal(Eiscp.Port, port); return Task.FromResult<Stream>(cap); };
        Eiscp.Gap = TimeSpan.Zero;
        DlnaSpeakers.WakeDebounce = TimeSpan.FromSeconds(30);
        DlnaSpeakers.AssignedCheck = (_, _) => true;
        var logs = new List<string>();
        try
        {
            await DlnaSpeakers.MaybeWakeAsync(s, key, m => logs.Add(m), default);
            var first = cap.Bytes.ToArray();
            Assert.Equal(Eiscp.Packet("PWR01").Concat(Eiscp.Packet("SLI2B")).ToArray(), first);
            Assert.Contains(logs, x => x.Contains("eISCP wake PWR01 + SLI2B", StringComparison.Ordinal));
            cap.Bytes.Clear();
            await DlnaSpeakers.MaybeWakeAsync(s, key, m => logs.Add(m), default);
            Assert.Empty(cap.Bytes);   // debounced
        }
        finally { DlnaSpeakers.AssignedCheck = prevA; Eiscp.Open = prevOpen; Eiscp.Gap = prevGap; DlnaSpeakers.WakeDebounce = prevDeb; }
    }

    [Fact]
    public async Task ProbeReach_sets_standby_when_the_description_answers_and_offline_when_it_does_not()
    {
        using var f = new FakeRenderer();
        using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(5) };
        using var tmp = new TempDir(); var db = new Db(tmp.File("u.db")); db.Migrate(); var ev = new EventHub();
        var s = Bare(db, ev);
        var loc = $"http://127.0.0.1:{f.Port}/desc.xml";
        const string key = "probe-key";
        var sv = new DlnaSpeakers.Saved(key, loc, "TX-NR626");
        SaveSpeaker(s, key, loc, "TX-NR626");
        var prev = DlnaSpeakers.AssignedCheck;
        DlnaSpeakers.AssignedCheck = (_, _) => false;
        try
        {
            await DlnaSpeakers.ProbeReachAsync(s, _ => { }, sv, default);
            Assert.Equal("standby", DlnaSpeakers.StateOf(s, key));
            var dead = new DlnaSpeakers.Saved(key, "http://127.0.0.1:1/desc.xml", "TX-NR626");
            await DlnaSpeakers.ProbeReachAsync(s, _ => { }, dead, default);
            Assert.Equal("offline", DlnaSpeakers.StateOf(s, key));
        }
        finally { DlnaSpeakers.AssignedCheck = prev; }
    }

    [Fact]
    public void PlayerIsAssigned_is_false_when_Unassigned_and_true_in_a_zone()
    {
        using var t = new TempDir(); var db = new Db(t.File("u.db")); db.Migrate();
        var ev = new EventHub(); var dsp = new DspService(db);
        var cfg = new ServerConfig { DataDir = t.Path, BindAddress = "127.0.0.1", HttpPort = 0, AudioPort = 0, ClockPort = 0 };
        var clock = new StopwatchClock();
        var host = new AudioHost(cfg, new AuthService(db), clock, new ClockHost(cfg, clock));
        var cond = new Conductor(db, ev, TestMedia.Ffmpeg) { LeadMs = 300 };
        var zones = new ZoneManager(db, host, cond, ev, dsp);
        db.Exec("INSERT INTO zone(name,player_id,sort,volume) VALUES('TX-NR626','dlna:k1',1,50)");
        var id = Convert.ToInt64(db.Scalar("SELECT id FROM zone WHERE player_id=$p", ("$p", "dlna:k1")));
        Assert.False(zones.PlayerIsAssigned("dlna:k1"));
        var (gid, err) = zones.CreateGroup("Basement", new[] { id });
        Assert.Null(err);
        Assert.True(zones.PlayerIsAssigned("dlna:k1"));
        Assert.Null(zones.DeleteGroup(gid));
        Assert.False(zones.PlayerIsAssigned("dlna:k1"));
    }

    [Fact]
    public async Task TestTone_after_add_does_not_Stop_Play_when_the_renderer_is_already_pulling()
    {
        // Mirrors the 10:55 AM CT re-add on PCBOXV2: Connect succeeded (reader attached, SOAP still in flight),
        // then Test sound immediately sent Stop+SetAVTransportURI+Play, which tore the GET down and the first
        // chime was silent. The first Test after add must just play the chime when a reader is already attached.
        using var f = new FakeRenderer { FailPlay = true, FetchStreamOnSetUri = true, FetchDelayMs = 250 };
        using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(8) };
        var found = await Upnp.SearchAsync(IPAddress.Loopback, TimeSpan.FromSeconds(1), http, target: f.Ssdp);
        var d = Assert.Single(found);
        var logs = new List<string>();
        var (tmp, reg) = NewReg();
        using (tmp)
        using (reg)
        {
            await using var outs = new DlnaOutputs(reg, http, m => { lock (logs) logs.Add(m); })
            { BindAddress = () => "127.0.0.1", PlayTimeout = TimeSpan.FromSeconds(4), StopTimeout = TimeSpan.FromMilliseconds(200), WatchMs = 60_000 };
            using var stub = new StreamStub(outs);
            outs.HttpPort = () => stub.Port;
            var o = await outs.ConnectAsync(d, 0, 50, default, subscribe: false);
            Assert.True(outs.IsConnected(d.Key));
            Assert.True(o.Sink.Readers >= 1);
            int stops = f.Count("Stop"), uris = f.Count("SetAVTransportURI"), plays = f.Count("Play");
            Assert.True(await outs.TestToneAsync(d.Key));
            Assert.Equal(stops, f.Count("Stop"));
            Assert.Equal(uris, f.Count("SetAVTransportURI"));
            Assert.Equal(plays, f.Count("Play"));
            lock (logs) Assert.Contains(logs, x => x.Contains("already pulling the stream (not re-sending Play)", StringComparison.Ordinal));
            await outs.DisconnectAsync(d.Key);
        }
    }

    [Fact]
    public void Zones_expose_externalState_and_eiscpWake()
    {
        using var t = new TempDir(); var db = new Db(t.File("u.db")); db.Migrate();
        var ev = new EventHub(); var dsp = new DspService(db);
        var cfg = new ServerConfig { DataDir = t.Path, BindAddress = "127.0.0.1", HttpPort = 0, AudioPort = 0, ClockPort = 0 };
        var clock = new StopwatchClock();
        var host = new AudioHost(cfg, new AuthService(db), clock, new ClockHost(cfg, clock));
        var cond = new Conductor(db, ev, TestMedia.Ffmpeg) { LeadMs = 300 };
        var zones = new ZoneManager(db, host, cond, ev, dsp);
        db.Exec("INSERT INTO zone(name,player_id,sort,volume) VALUES('TX-NR626','dlna:k1',1,50)");
        zones.ExternalState = pid => pid == "dlna:k1" ? "standby" : null;
        zones.ExternalWake = pid => pid == "dlna:k1" ? true : null;
        zones.ExternalWakeKind = pid => pid == "dlna:k1" ? "receiver" : null;
        var z = Assert.Single(zones.Zones());
        Assert.Equal("standby", z.ExternalState);
        Assert.Equal("STANDBY", z.BadgeText);
        Assert.True(z.EiscpWake);
        Assert.Equal("receiver", z.WakeKind);
        Assert.False(z.Connected);
    }

    [Fact]
    public void Saved_json_without_new_fields_still_loads()
    {
        var l = System.Text.Json.JsonSerializer.Deserialize<List<DlnaSpeakers.Saved>>("""[{"Key":"aacec74c","Location":"http://192.168.1.122:1087/","Name":"[LG] webOS TV UF6450"}]""")!;
        var sv = Assert.Single(l);
        Assert.Equal("aacec74c", sv.Key);
        Assert.Equal("http://192.168.1.122:1087/", sv.Location);
        Assert.Null(sv.AvTransportUrl);
        Assert.Null(sv.Mac);
        Assert.Null(DlnaSpeakers.DeviceFromSaved(sv));
    }

    [Fact]
    public void DeviceFromSaved_and_Wol_and_tv_brand_helpers()
    {
        var sv = new DlnaSpeakers.Saved("aacec74c-6835-11ee-73d8-f740548047ae", "http://192.168.1.122:1087/", "[LG] webOS TV UF6450",
            "http://192.168.1.122:1087/AVTransport/control", null, "aa-bb-cc-dd-ee-ff", "LG Electronics", "UF6450");
        var d = DlnaSpeakers.DeviceFromSaved(sv)!;
        Assert.Equal("aacec74c-6835-11ee-73d8-f740548047ae", d.Key);
        Assert.Equal("192.168.1.122", d.Address);
        Assert.Equal("http://192.168.1.122:1087/AVTransport/control", d.AvTransportUrl);

        Assert.True(Wol.IsTvBrand("LG Electronics", name: "[LG] webOS TV UF6450"));
        Assert.True(Wol.IsTvBrand(null, name: "Samsung TV"));
        Assert.True(Wol.IsTvBrand(null, name: "Sony BRAVIA"));
        Assert.False(Wol.IsTvBrand("Onkyo", name: "TX-NR626"));
        Assert.False(Wol.IsTvBrand(null, name: "Kitchen speaker"));

        Assert.Equal("AA:BB:CC:DD:EE:FF", Wol.NormalizeMac("aa-bb-cc-dd-ee-ff"));
        Assert.Equal("AA:BB:CC:DD:EE:FF", Wol.NormalizeMac("AABBCCDDEEFF"));
        Assert.Null(Wol.NormalizeMac("ff:ff:ff:ff:ff:ff"));
        Assert.Null(Wol.NormalizeMac("01:00:00:00:00:00")); // multicast
        var pkt = Wol.MagicPacket("AA:BB:CC:DD:EE:FF");
        Assert.Equal(102, pkt.Length);
        Assert.True(pkt.Take(6).All(b => b == 0xFF));
        for (int i = 0; i < 16; i++)
            Assert.Equal(new byte[] { 0xAA, 0xBB, 0xCC, 0xDD, 0xEE, 0xFF }, pkt.Skip(6 + i * 6).Take(6));
        Assert.Equal(IPAddress.Parse("192.168.1.255"), Wol.SubnetBroadcast(IPAddress.Parse("192.168.1.122"), IPAddress.Parse("255.255.255.0")));
        Assert.Equal(9, Wol.Port);
    }

    [Fact]
    public void WakeDto_is_shown_for_every_DLNA_speaker_with_tv_and_family_defaults()
    {
        using var tmp = new TempDir(); var db = new Db(tmp.File("u.db")); db.Migrate(); var ev = new EventHub();
        var s = Bare(db, ev);
        SaveSpeaker(s, "lg1", "http://192.168.1.122:1087/", "[LG] webOS TV UF6450");
        SaveSpeaker(s, "kit", "http://10.0.0.8/desc.xml", "Kitchen speaker");
        SaveSpeaker(s, "onk", "http://192.168.1.144:8888/upnp_descriptor_0", "TX-NR626");
        // one setting overwrites the list; save all three at once
        s.Db.SetSetting(DlnaSpeakers.Key, System.Text.Json.JsonSerializer.Serialize(new[]
        {
            new DlnaSpeakers.Saved("lg1", "http://192.168.1.122:1087/", "[LG] webOS TV UF6450", Manufacturer: "LG Electronics"),
            new DlnaSpeakers.Saved("kit", "http://10.0.0.8/desc.xml", "Kitchen speaker"),
            new DlnaSpeakers.Saved("onk", "http://192.168.1.144:8888/upnp_descriptor_0", "TX-NR626"),
        }));
        Assert.True(DlnaSpeakers.WakeDto(s, "lg1"));
        Assert.False(DlnaSpeakers.WakeDto(s, "kit"));
        Assert.True(DlnaSpeakers.WakeDto(s, "onk"));
        Assert.Equal("tv", DlnaSpeakers.WakeKindOf(s, "lg1"));
        Assert.Equal("speaker", DlnaSpeakers.WakeKindOf(s, "kit"));
        Assert.Equal("receiver", DlnaSpeakers.WakeKindOf(s, "onk"));
        DlnaSpeakers.SetWake(s, "lg1", false);
        Assert.False(DlnaSpeakers.WakeDto(s, "lg1"));
    }

    [Fact]
    public async Task ProbeReach_sets_standby_when_the_description_is_DIAL_not_a_renderer()
    {
        using var f = new FakeRenderer { DescriptionXml = Dial };
        using var tmp = new TempDir(); var db = new Db(tmp.File("u.db")); db.Migrate(); var ev = new EventHub();
        var s = Bare(db, ev);
        var loc = $"http://127.0.0.1:{f.Port}/desc.xml";
        const string key = "lg-dial";
        var sv = new DlnaSpeakers.Saved(key, loc, "[LG] webOS TV UF6450");
        SaveSpeaker(s, key, loc, "[LG] webOS TV UF6450");
        var prev = DlnaSpeakers.AssignedCheck;
        var logs = new List<string>();
        DlnaSpeakers.AssignedCheck = (_, _) => false;
        try
        {
            await DlnaSpeakers.ProbeReachAsync(s, m => logs.Add(m), sv, default);
            Assert.Equal("standby", DlnaSpeakers.StateOf(s, key));
            Assert.Contains(logs, x => x.Contains("not a media renderer right now", StringComparison.Ordinal));
        }
        finally { DlnaSpeakers.AssignedCheck = prev; }
    }

    [Fact]
    public async Task MaybeWake_sends_WoL_for_an_LG_TV_and_eISCP_stays_on_the_Onkyo_path()
    {
        using var tmp = new TempDir(); var db = new Db(tmp.File("u.db")); db.Migrate(); var ev = new EventHub();
        var s = Bare(db, ev);
        s.Db.SetSetting(DlnaSpeakers.Key, System.Text.Json.JsonSerializer.Serialize(new[]
        {
            new DlnaSpeakers.Saved("lg-wol", "http://192.168.1.122:1087/", "[LG] webOS TV UF6450", Mac: "aa:bb:cc:dd:ee:ff", Manufacturer: "LG Electronics"),
        }));
        byte[]? pkt = null; IPAddress? dest = null; int port = 0;
        var prevA = DlnaSpeakers.AssignedCheck; var prevSend = Wol.Send; var prevOpen = Eiscp.Open; var prevDeb = DlnaSpeakers.WakeDebounce;
        var opened = 0;
        Eiscp.Open = (_, _, _) => { opened++; return Task.FromResult<Stream>(new MemoryStream()); };
        Wol.Send = (p, d, po, _) => { pkt = p; dest = d; port = po; return Task.CompletedTask; };
        DlnaSpeakers.AssignedCheck = (_, _) => true;
        DlnaSpeakers.WakeDebounce = TimeSpan.Zero;
        var logs = new List<string>();
        try
        {
            Assert.True(await DlnaSpeakers.MaybeWakeAsync(s, "lg-wol", m => logs.Add(m), default));
            Assert.Equal(0, opened);
            Assert.NotNull(pkt);
            Assert.Equal(102, pkt!.Length);
            Assert.Equal(IPAddress.Parse("192.168.1.255"), dest);
            Assert.Equal(9, port);
            Assert.Contains(logs, x => x.Contains("Wake-on-LAN", StringComparison.Ordinal));
        }
        finally
        {
            DlnaSpeakers.AssignedCheck = prevA; Wol.Send = prevSend; Eiscp.Open = prevOpen; DlnaSpeakers.WakeDebounce = prevDeb;
        }
    }

    [Fact]
    public async Task TryReconnect_uses_saved_AVTransport_when_the_description_is_DIAL_and_Plays_like_Add()
    {
        // Mirrors t2562u / t2565u: after park, http://192.168.1.122:1087/ answers DIAL, not MediaRenderer.
        // Add switched the TV into DLNA with SetAVTransportURI + Play; move-into-zone must do the same using the saved control URL.
        using var f = new FakeRenderer { DescriptionXml = Dial };
        using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(8) };
        var ev = new EventHub();
        var (tmp, reg) = NewReg();
        using (tmp)
        using (reg)
        {
            var db = new Db(tmp.File("r.db")); db.Migrate();
            var s = Bare(db, ev);
            s.Registry = reg;
            var loc = $"http://127.0.0.1:{f.Port}/desc.xml";
            var av = $"http://127.0.0.1:{f.Port}/av/ctl";
            const string key = "1234-abcd";
            s.Db.SetSetting(DlnaSpeakers.Key, System.Text.Json.JsonSerializer.Serialize(new[]
            {
                new DlnaSpeakers.Saved(key, loc, "[LG] webOS TV UF6450", av, $"http://127.0.0.1:{f.Port}/rc/ctl", Manufacturer: "LG Electronics"),
            }));
            var prevA = DlnaSpeakers.AssignedCheck; var prevR = DlnaSpeakers.AutoRediscover; var prevW = DlnaSpeakers.WakeWait;
            var prevLookup = Wol.Lookup;
            DlnaSpeakers.AssignedCheck = (_, _) => true;
            DlnaSpeakers.AutoRediscover = false;
            DlnaSpeakers.WakeWait = TimeSpan.Zero;
            Wol.Lookup = _ => null;
            try
            {
                await using var outs = new DlnaOutputs(reg, http, _ => { })
                { BindAddress = () => "127.0.0.1", PlayTimeout = TimeSpan.FromSeconds(4), StopTimeout = TimeSpan.FromMilliseconds(200), WatchMs = 60_000 };
                using var stub = new StreamStub(outs);
                outs.HttpPort = () => stub.Port;
                s.DlnaOut = outs;
                var logs = new List<string>();
                Assert.Null(Upnp.ParseDescription(Dial, loc));
                Assert.True(await DlnaSpeakers.TryReconnectAsync(s, m => logs.Add(m), key, default));
                Assert.True(outs.IsConnected(key));
                Assert.True(f.Count("SetAVTransportURI") >= 1);
                Assert.True(f.Count("Play") >= 1);
                Assert.Contains(logs, x => x.Contains("reconnected", StringComparison.Ordinal));
                var saved = Assert.Single(DlnaSpeakers.Load(s));
                Assert.Equal(av, saved.AvTransportUrl);
            }
            finally
            {
                DlnaSpeakers.AssignedCheck = prevA; DlnaSpeakers.AutoRediscover = prevR; DlnaSpeakers.WakeWait = prevW; Wol.Lookup = prevLookup;
            }
        }
    }

    [Fact]
    public async Task Park_disconnects_without_Stop_so_the_renderer_stays_available()
    {
        using var f = new FakeRenderer();
        using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(8) };
        var ev = new EventHub();
        var (tmp, reg) = NewReg();
        using (tmp)
        using (reg)
        {
            var db = new Db(tmp.File("p.db")); db.Migrate();
            var s = Bare(db, ev);
            s.Registry = reg;
            var found = await Upnp.SearchAsync(IPAddress.Loopback, TimeSpan.FromSeconds(1), http, target: f.Ssdp);
            var d = Assert.Single(found);
            var prevA = DlnaSpeakers.AssignedCheck; var prevLookup = Wol.Lookup;
            Wol.Lookup = _ => null;
            DlnaSpeakers.AssignedCheck = (_, _) => true;
            try
            {
                await using var outs = new DlnaOutputs(reg, http, _ => { })
                { BindAddress = () => "127.0.0.1", PlayTimeout = TimeSpan.FromSeconds(4), StopTimeout = TimeSpan.FromMilliseconds(200), WatchMs = 60_000 };
                using var stub = new StreamStub(outs);
                outs.HttpPort = () => stub.Port;
                s.DlnaOut = outs;
                var o = await outs.ConnectAsync(d, 0, 50, default, subscribe: false);
                DlnaSpeakers.Register(s, o, d.Location);
                int stops = f.Count("Stop");
                Assert.True(outs.IsConnected(d.Key));
                DlnaSpeakers.AssignedCheck = (_, _) => false;
                DlnaSpeakers.SyncAssignment(s, _ => { });
                for (int i = 0; i < 40 && outs.IsConnected(d.Key); i++) await Task.Delay(50);
                Assert.False(outs.IsConnected(d.Key));
                Assert.Equal(stops, f.Count("Stop"));
            }
            finally { DlnaSpeakers.AssignedCheck = prevA; Wol.Lookup = prevLookup; }
        }
    }
}
