using System.Net;
using System.Net.Sockets;
using System.Text;
using WavWiz.Core.Dlna;
using WavWiz.Server.Api;
using WavWiz.Server.Dlna;
using WavWiz.Server.Media;
using WavWiz.Server.Playback;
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
        var withBase = Desc.Replace("<specVersion>", "<URLBase>http://10.0.0.9:1400/</URLBase><specVersion>");
        Assert.Equal("http://10.0.0.9:1400/av/ctl", Upnp.ParseDescription(withBase, "http://10.0.0.5:49152/dev/desc.xml")!.AvTransportUrl);
        Assert.Null(Upnp.ParseDescription(Desc.Replace("MediaRenderer", "MediaServer"), "http://10.0.0.5/d.xml"));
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
        Assert.True(DlnaOutputs.NeedsRestart("STOPPED")); Assert.True(DlnaOutputs.NeedsRestart("NO_MEDIA_PRESENT")); Assert.False(DlnaOutputs.NeedsRestart("TRANSITIONING"));
        Assert.Equal("transport", DlnaApi.Classify("SetAVTransportURI failed: UPnP error 714 Illegal MIME-type", "K").Code);
        Assert.Equal("discovery", DlnaApi.Classify("Connection refused", "K").Code);
    }

    /// <summary>A UPnP renderer on loopback: answers a unicast M-SEARCH, serves its description, records SOAP actions, reports a transport state.</summary>
    sealed class FakeRenderer : IDisposable
    {
        readonly HttpListener _l = new(); readonly UdpClient _u = new(new IPEndPoint(IPAddress.Loopback, 0)); readonly CancellationTokenSource _cts = new();
        public readonly List<string> Actions = new(); public string State = "PLAYING"; public string? LastUri; public int Port;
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
                    if (act == "SetAVTransportURI") { LastUri = System.Xml.Linq.XDocument.Parse(req).Descendants().First(e => e.Name.LocalName == "CurrentURI").Value; State = "PLAYING"; }
                    if (act == "Stop") State = "STOPPED";
                    var outArgs = act == "GetTransportInfo" ? $"<CurrentTransportState>{State}</CurrentTransportState><CurrentTransportStatus>OK</CurrentTransportStatus><CurrentSpeed>1</CurrentSpeed>" : "";
                    body = $"<?xml version=\"1.0\"?><s:Envelope xmlns:s=\"http://schemas.xmlsoap.org/soap/envelope/\"><s:Body><u:{act}Response xmlns:u=\"x\">{outArgs}</u:{act}Response></s:Body></s:Envelope>";
                }
                var bytes = Encoding.UTF8.GetBytes(body); c.Response.ContentType = "text/xml"; await c.Response.OutputStream.WriteAsync(bytes); c.Response.Close();
            }
        }
        public int Count(string a) { lock (Actions) return Actions.Count(x => x == a); }
        public void Dispose() { _cts.Cancel(); _u.Dispose(); try { _l.Stop(); } catch { } }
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
}
