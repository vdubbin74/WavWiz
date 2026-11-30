using System.Net;
using System.Net.Sockets;
using System.Security;
using System.Text;
using System.Xml.Linq;
namespace WavWiz.Core.Dlna;

/// <summary>A UPnP AV MediaRenderer found on the network (a DLNA speaker, receiver, TV or streamer).</summary>
public sealed record DlnaDevice(string Udn, string Name, string Manufacturer, string Model, string Location, string Address, string AvTransportUrl, string? RenderingControlUrl)
{
    /// <summary>Stable key for WavWiz ("dlna:&lt;key&gt;"): the UDN without "uuid:".</summary>
    public string Key => Udn.StartsWith("uuid:", StringComparison.OrdinalIgnoreCase) ? Udn[5..] : Udn;
}

/// <summary>
/// 0.8.0: UPnP / DLNA renderer discovery and control, written from the UPnP Device Architecture 1.1 (SSDP M-SEARCH, device description) and the
/// UPnP AV specs (AVTransport:1 SetAVTransportURI / Play / Stop / GetTransportInfo, RenderingControl:1 SetVolume / SetMute), all plain SOAP over HTTP.
/// </summary>
public static class Upnp
{
    public const string MediaRenderer = "urn:schemas-upnp-org:device:MediaRenderer:1";
    public const string AvTransport = "urn:schemas-upnp-org:service:AVTransport:1", RenderingControl = "urn:schemas-upnp-org:service:RenderingControl:1";
    public static readonly IPEndPoint SsdpGroup = new(IPAddress.Parse("239.255.255.250"), 1900);
    static readonly XNamespace D = "urn:schemas-upnp-org:device-1-0";

    /// <summary>The M-SEARCH request (UDA 1.1 section 1.3.2).</summary>
    public static string MSearch(string st = MediaRenderer, int mx = 2) =>
        $"M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: \"ssdp:discover\"\r\nMX: {mx}\r\nST: {st}\r\nUSER-AGENT: WavWiz/{WavWizInfo.Version} UPnP/1.1 WavWiz/1\r\n\r\n";

    /// <summary>Pure: headers of an SSDP response ("HTTP/1.1 200 OK" + header lines), keys upper-cased. Null when it is not a 200 response.</summary>
    public static Dictionary<string, string>? ParseSsdp(string text)
    {
        var lines = text.Replace("\r", "").Split('\n');
        if (lines.Length == 0 || !lines[0].StartsWith("HTTP/1.1 200", StringComparison.OrdinalIgnoreCase)) return null;
        return ParseSsdpHeaders(lines);
    }

    /// <summary>Pure: headers of an SSDP NOTIFY ("NOTIFY * HTTP/1.1" + header lines), keys upper-cased. Null when it is not a NOTIFY.</summary>
    public static Dictionary<string, string>? ParseSsdpNotify(string text)
    {
        var lines = text.Replace("\r", "").Split('\n');
        if (lines.Length == 0 || !lines[0].StartsWith("NOTIFY", StringComparison.OrdinalIgnoreCase)) return null;
        return ParseSsdpHeaders(lines);
    }
    static Dictionary<string, string> ParseSsdpHeaders(string[] lines)
    {
        var h = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var l in lines.Skip(1)) { var i = l.IndexOf(':'); if (i > 0) h[l[..i].Trim().ToUpperInvariant()] = l[(i + 1)..].Trim(); }
        return h;
    }

    /// <summary>Pure: NTS value (ssdp:alive / ssdp:byebye), or null.</summary>
    public static string? NotifyNts(IReadOnlyDictionary<string, string> h) =>
        h.TryGetValue("NTS", out var nts) && nts.Length > 0 ? nts.Trim().Trim('"') : null;

    /// <summary>Pure: the device key (UDN without "uuid:") from a USN or UDN header, or null.</summary>
    public static string? KeyFromUsn(string? usn)
    {
        if (string.IsNullOrWhiteSpace(usn)) return null;
        var s = usn.Trim();
        if (s.StartsWith("uuid:", StringComparison.OrdinalIgnoreCase)) s = s[5..];
        var i = s.IndexOf("::", StringComparison.Ordinal);
        if (i >= 0) s = s[..i];
        s = s.Trim();
        return s.Length > 0 ? s : null;
    }

    /// <summary>Pure: host (IP or name, no brackets) from a LOCATION URL, or null.</summary>
    public static string? LocationHost(string? location)
    {
        if (string.IsNullOrWhiteSpace(location) || !Uri.TryCreate(location, UriKind.Absolute, out var u)) return null;
        var host = u.Host.Trim().Trim('[', ']');
        return host.Length > 0 ? host : null;
    }

    /// <summary>Pure: this NOTIFY matches a saved speaker by UDN in USN/UDN, or by LOCATION host.</summary>
    public static bool NotifyMatchesSaved(IReadOnlyDictionary<string, string> headers, string savedKey, string savedLocation)
    {
        if (headers.TryGetValue("USN", out var usn) && string.Equals(KeyFromUsn(usn), savedKey, StringComparison.OrdinalIgnoreCase)) return true;
        if (headers.TryGetValue("UDN", out var udn))
        {
            var k = KeyFromUsn(udn) ?? udn.Trim();
            if (string.Equals(k, savedKey, StringComparison.OrdinalIgnoreCase)) return true;
        }
        var nh = LocationHost(headers.TryGetValue("LOCATION", out var loc) ? loc : null);
        var sh = LocationHost(savedLocation);
        return nh != null && sh != null && string.Equals(nh, sh, StringComparison.OrdinalIgnoreCase);
    }

    /// <summary>UDP socket for SSDP NOTIFY. Reuses port 1900 (ExclusiveAddressUse = false) so this coexists with the Windows SSDP
    /// Discovery service (ssdpsrv) and with other UPnP stacks on Linux / the Pi. There is no existing WavWiz SSDP listener to share:
    /// server discovery, AirPlay and Cast browse are mDNS on 5353, and DLNA search is a short-lived M-SEARCH from an ephemeral port.</summary>
    public static UdpClient OpenNotifySocket(IPAddress local, int port = 1900, bool joinGroup = true, Action<string>? log = null)
    {
        var s = new Socket(AddressFamily.InterNetwork, SocketType.Dgram, ProtocolType.Udp);
        s.SetSocketOption(SocketOptionLevel.Socket, SocketOptionName.ReuseAddress, true);
        try { s.ExclusiveAddressUse = false; } catch { }
        var bind = local.IsIPv4MappedToIPv6 ? local.MapToIPv4() : local;
        if (bind.Equals(IPAddress.IPv6Any)) bind = IPAddress.Any;
        s.Bind(new IPEndPoint(bind, port));
        if (joinGroup)
        {
            foreach (var ip in SearchBindAddresses(bind))
            {
                var iface = ip.Equals(IPAddress.Any) ? IPAddress.Any : ip;
                try { s.SetSocketOption(SocketOptionLevel.IP, SocketOptionName.AddMembership, new MulticastOption(SsdpGroup.Address, iface)); }
                catch (Exception e) { log?.Invoke("dlna: SSDP join " + ip + ": " + e.Message); }
            }
        }
        return new UdpClient { Client = s };
    }

    /// <summary>Listens for SSDP NOTIFY datagrams and invokes <paramref name="onNotify"/> for each parsed packet. Bind failures are logged
    /// (the 60 s reconnect remains the fallback). <paramref name="port"/> and <paramref name="joinGroup"/> are for tests (loopback, no multicast).</summary>
    public static async Task ListenNotifyAsync(IPAddress local, Action<Dictionary<string, string>, IPEndPoint> onNotify, CancellationToken ct,
        Action<string>? log = null, int port = 1900, bool joinGroup = true, Action<int>? onBound = null)
    {
        UdpClient u;
        try { u = OpenNotifySocket(local, port, joinGroup, log); }
        catch (Exception e) { log?.Invoke("dlna: SSDP NOTIFY listen failed (" + e.Message + "); periodic reconnect still runs"); onBound?.Invoke(-1); return; }
        using (u)
        {
            onBound?.Invoke(((IPEndPoint)u.Client.LocalEndPoint!).Port);
            try
            {
                while (!ct.IsCancellationRequested)
                {
                    UdpReceiveResult r;
                    try { r = await u.ReceiveAsync(ct); }
                    catch (OperationCanceledException) { return; }
                    catch (Exception e) { log?.Invoke("dlna: SSDP receive: " + e.Message); continue; }
                    Dictionary<string, string>? h = null;
                    try { h = ParseSsdpNotify(Encoding.UTF8.GetString(r.Buffer)); } catch { }
                    if (h != null) { try { onNotify(h, r.RemoteEndPoint); } catch (Exception e) { log?.Invoke("dlna: SSDP notify: " + e.Message); } }
                }
            }
            finally { try { u.Close(); } catch { } }
        }
    }

    /// <summary>0.8.0 (review): a device description is at most this big (a real one is a few KB); larger answers are refused.</summary>
    public const int MaxDescriptionBytes = 256 * 1024;

    /// <summary>0.8.0 (review), pure: the SSDP answer's LOCATION must be a plain http URL on the address that sent the answer (no host
    /// names, no other machine), so a forged reply cannot make the server fetch from somewhere else.</summary>
    public static bool LocationMatches(string location, IPAddress from)
    {
        if (!Uri.TryCreate(location, UriKind.Absolute, out var u) || u.Scheme != Uri.UriSchemeHttp) return false;
        if (u.HostNameType is not (UriHostNameType.IPv4 or UriHostNameType.IPv6) || !IPAddress.TryParse(u.Host.Trim('[', ']'), out var ip)) return false;
        static IPAddress N(IPAddress a) => a.IsIPv4MappedToIPv6 ? a.MapToIPv4() : a;
        return N(ip).Equals(N(from));
    }

    /// <summary>0.8.0 (review): downloads a device description, refusing anything over <see cref="MaxDescriptionBytes"/> (by Content-Length, and
    /// while reading when the length is not given).</summary>
    public static async Task<string> FetchDescriptionAsync(HttpClient http, string location, CancellationToken ct = default)
    {
        using var r = await http.GetAsync(location, HttpCompletionOption.ResponseHeadersRead, ct);
        r.EnsureSuccessStatusCode();
        if (r.Content.Headers.ContentLength is long n && n > MaxDescriptionBytes) throw new InvalidDataException($"device description too large ({n} bytes)");
        await using var st = await r.Content.ReadAsStreamAsync(ct);
        var buf = new byte[MaxDescriptionBytes + 1]; int got = 0, k;
        while (got < buf.Length && (k = await st.ReadAsync(buf.AsMemory(got), ct)) > 0) got += k;
        if (got > MaxDescriptionBytes) throw new InvalidDataException("device description too large");
        return Encoding.UTF8.GetString(buf, 0, got);
    }

    /// <summary>Pure: the MediaRenderer in a device description (the root device or one in its deviceList) with its control URLs made absolute.</summary>
    public static DlnaDevice? ParseDescription(string xml, string location)
    {
        var doc = XDocument.Parse(xml);
        var baseUrl = doc.Root?.Element(D + "URLBase")?.Value is { Length: > 0 } ub ? ub : location;
        var dev = doc.Descendants(D + "device").FirstOrDefault(d => (d.Element(D + "deviceType")?.Value ?? "").StartsWith("urn:schemas-upnp-org:device:MediaRenderer:", StringComparison.Ordinal));
        if (dev == null) return null;
        string? Ctl(string type)
        {
            var svc = dev.Element(D + "serviceList")?.Elements(D + "service").FirstOrDefault(x => (x.Element(D + "serviceType")?.Value ?? "").StartsWith(type[..^1], StringComparison.Ordinal));
            var c = svc?.Element(D + "controlURL")?.Value?.Trim();
            if (string.IsNullOrEmpty(c) || !Uri.TryCreate(new Uri(location), baseUrl, out var b) || !Uri.TryCreate(b, c, out var abs)) return null;
            // 0.8.0 (review): control URLs stay on the device that was found (a URLBase or controlURL naming another host is ignored)
            return abs.Scheme == Uri.UriSchemeHttp && string.Equals(abs.Host, new Uri(location).Host, StringComparison.OrdinalIgnoreCase) ? abs.ToString() : null;
        }
        var av = Ctl(AvTransport); if (av == null) return null;
        var host = new Uri(location).Host;
        return new DlnaDevice(dev.Element(D + "UDN")?.Value.Trim() ?? location, dev.Element(D + "friendlyName")?.Value.Trim() ?? host,
            dev.Element(D + "manufacturer")?.Value.Trim() ?? "", dev.Element(D + "modelName")?.Value.Trim() ?? "", location, host, av, Ctl(RenderingControl));
    }

    /// <summary>Sends M-SEARCH from <paramref name="local"/> and collects the renderers that answer within <paramref name="wait"/>.
    /// <paramref name="target"/> defaults to the SSDP group; a unicast M-SEARCH is allowed by UDA 1.1 (the tests use one).</summary>
    /// <summary>0.8.0: a unicast IPv4 address that can send SSDP (not loopback, not 0.0.0.0, not APIPA). Pure.</summary>
    public static bool EligibleSsdpBind(IPAddress ip)
    {
        if (ip.AddressFamily != AddressFamily.InterNetwork) return false;
        if (IPAddress.IsLoopback(ip) || ip.Equals(IPAddress.Any) || ip.Equals(IPAddress.Broadcast) || ip.Equals(IPAddress.None)) return false;
        var b = ip.GetAddressBytes();
        return b[0] != 169 || b[1] != 254;
    }

    /// <summary>0.8.0: IPv4 addresses of interfaces that are up (loopback skipped). Used when the server is bound to 0.0.0.0.</summary>
    public static IReadOnlyList<IPAddress> ListIpv4Interfaces()
    {
        var list = new List<IPAddress>();
        try
        {
            foreach (var n in System.Net.NetworkInformation.NetworkInterface.GetAllNetworkInterfaces())
            {
                if (n.OperationalStatus != System.Net.NetworkInformation.OperationalStatus.Up) continue;
                if (n.NetworkInterfaceType == System.Net.NetworkInformation.NetworkInterfaceType.Loopback) continue;
                foreach (var u in n.GetIPProperties().UnicastAddresses)
                    if (EligibleSsdpBind(u.Address)) list.Add(u.Address);
            }
        }
        catch { }
        return list.Distinct().ToList();
    }

    /// <summary>0.8.0: which addresses to bind for an SSDP M-SEARCH. A specific bind uses that one NIC. 0.0.0.0 / :: searches every
    /// eligible IPv4 interface (so a packet is not sent only out Tailscale when that adapter has the better metric).
    /// <paramref name="available"/> is for tests; null reads the live interfaces. Pure given <paramref name="available"/>.</summary>
    public static IReadOnlyList<IPAddress> SearchBindAddresses(IPAddress local, IEnumerable<IPAddress>? available = null)
    {
        var bind = local.IsIPv4MappedToIPv6 ? local.MapToIPv4() : local;
        if (!bind.Equals(IPAddress.Any) && !bind.Equals(IPAddress.IPv6Any)) return new[] { bind };
        var found = (available ?? ListIpv4Interfaces()).Where(EligibleSsdpBind).Distinct().ToList();
        return found.Count > 0 ? found : new[] { IPAddress.Any };
    }

    /// <summary>SSDP M-SEARCH for MediaRenderer devices. When <paramref name="local"/> is 0.0.0.0, each eligible NIC is searched
    /// (MulticastInterface set so the query leaves that NIC). <paramref name="target"/> (tests) stays on the given bind only.</summary>
    public static async Task<List<DlnaDevice>> SearchAsync(IPAddress local, TimeSpan wait, HttpClient http, Action<string>? log = null, CancellationToken ct = default, IPEndPoint? target = null)
    {
        var binds = target != null ? new[] { local } : SearchBindAddresses(local);
        var locations = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var tasks = binds.Select(b => SearchOnAsync(b, wait, locations, log, ct, target)).ToArray();
        await Task.WhenAll(tasks);
        var found = new List<DlnaDevice>();
        foreach (var loc in locations)
        {
            try { var d = ParseDescription(await FetchDescriptionAsync(http, loc, ct), loc); if (d != null && !found.Any(x => x.Udn == d.Udn)) found.Add(d); }
            catch (Exception e) { log?.Invoke($"dlna: {loc}: {e.Message}"); }
        }
        return found;
    }

    static async Task SearchOnAsync(IPAddress local, TimeSpan wait, HashSet<string> locations, Action<string>? log, CancellationToken ct, IPEndPoint? target)
    {
        using var u = new UdpClient(new IPEndPoint(local, 0));
        try { u.Client.SetSocketOption(SocketOptionLevel.IP, SocketOptionName.MulticastTimeToLive, 2); } catch { }
        // 0.8.0: a bind to a specific NIC must also set MulticastInterface, or Windows may still send the group datagram out another adapter.
        if (!local.Equals(IPAddress.Any) && local.AddressFamily == AddressFamily.InterNetwork)
        { try { u.Client.SetSocketOption(SocketOptionLevel.IP, SocketOptionName.MulticastInterface, local.GetAddressBytes()); } catch (Exception e) { log?.Invoke("dlna: MulticastInterface " + local + ": " + e.Message); } }
        var req = Encoding.ASCII.GetBytes(MSearch());
        for (int i = 0; i < 2; i++) { try { await u.SendAsync(req, target ?? SsdpGroup, ct); } catch (Exception e) { log?.Invoke("dlna: M-SEARCH on " + local + " failed: " + e.Message); } }
        using var until = CancellationTokenSource.CreateLinkedTokenSource(ct); until.CancelAfter(wait);
        try
        {
            while (true)
            {
                var r = await u.ReceiveAsync(until.Token);
                var h = ParseSsdp(Encoding.UTF8.GetString(r.Buffer));
                if (h == null || !h.TryGetValue("LOCATION", out var loc)) continue;
                if (LocationMatches(loc, r.RemoteEndPoint.Address)) { lock (locations) locations.Add(loc); }   // 0.8.0 (review): only from the address that answered
                else log?.Invoke($"dlna: ignored LOCATION {loc} from {r.RemoteEndPoint.Address} (not that device)");
            }
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested) { }
    }

    /// <summary>Pure: a SOAP request body for one action (arguments in order).</summary>
    public static string SoapBody(string service, string action, params (string Name, string Value)[] args)
    {
        var sb = new StringBuilder("<?xml version=\"1.0\" encoding=\"utf-8\"?><s:Envelope xmlns:s=\"http://schemas.xmlsoap.org/soap/envelope/\" s:encodingStyle=\"http://schemas.xmlsoap.org/soap/encoding/\"><s:Body>");
        sb.Append($"<u:{action} xmlns:u=\"{service}\">");
        foreach (var (n, v) in args) sb.Append($"<{n}>{SecurityElement.Escape(v)}</{n}>");
        sb.Append($"</u:{action}></s:Body></s:Envelope>");
        return sb.ToString();
    }

    /// <summary>Pure: DIDL-Lite metadata for the live stream (a music item of unknown length; protocolInfo audio/wav).</summary>
    public static string Didl(string url, string title, string mime = "audio/wav") =>
        "<DIDL-Lite xmlns=\"urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/\" xmlns:dc=\"http://purl.org/dc/elements/1.1/\" xmlns:upnp=\"urn:schemas-upnp-org:metadata-1-0/upnp/\">"
        + $"<item id=\"wavwiz-live\" parentID=\"0\" restricted=\"1\"><dc:title>{SecurityElement.Escape(title)}</dc:title><upnp:class>object.item.audioItem.musicTrack</upnp:class>"
        + $"<res protocolInfo=\"http-get:*:{mime}:DLNA.ORG_OP=00;DLNA.ORG_CI=0;DLNA.ORG_FLAGS=01700000000000000000000000000000\">{SecurityElement.Escape(url)}</res></item></DIDL-Lite>";

    /// <summary>Calls one SOAP action; returns the response's out-arguments. Throws with the UPnP error code / description on a fault.</summary>
    public static async Task<Dictionary<string, string>> CallAsync(HttpClient http, string controlUrl, string service, string action, (string, string)[] args, CancellationToken ct = default)
    {
        using var req = new HttpRequestMessage(HttpMethod.Post, controlUrl) { Content = new StringContent(SoapBody(service, action, args), Encoding.UTF8, "text/xml") };
        req.Content.Headers.ContentType!.CharSet = "\"utf-8\"";
        req.Headers.TryAddWithoutValidation("SOAPACTION", $"\"{service}#{action}\"");
        using var r = await http.SendAsync(req, ct);
        var body = await r.Content.ReadAsStringAsync(ct);
        if (!r.IsSuccessStatusCode) throw new InvalidOperationException($"{action} failed: {Fault(body) ?? ((int)r.StatusCode).ToString()}");
        var res = new Dictionary<string, string>();
        try
        {
            var resp = XDocument.Parse(body).Descendants().FirstOrDefault(e => e.Name.LocalName == action + "Response");
            if (resp != null) foreach (var e in resp.Elements()) res[e.Name.LocalName] = e.Value;
        }
        catch { }
        return res;
    }

    /// <summary>Pure: "errorCode description" from a SOAP fault (UPnP error), or null.</summary>
    public static string? Fault(string body)
    {
        try
        {
            var x = XDocument.Parse(body); string? V(string n) => x.Descendants().FirstOrDefault(e => e.Name.LocalName == n)?.Value;
            var code = V("errorCode"); return code == null ? null : $"UPnP error {code} {V("errorDescription")}".Trim();
        }
        catch { return null; }
    }
}

/// <summary>Controls one renderer: point it at a URL and play, stop, volume, mute, transport state.</summary>
public sealed class DlnaRenderer
{
    readonly HttpClient _http; public DlnaDevice Device { get; }
    static readonly (string, string) Inst = ("InstanceID", "0");
    public DlnaRenderer(DlnaDevice d, HttpClient http) { Device = d; _http = http; }

    /// <summary>Stop before a new URI; a short timeout so a stuck Stop does not delay Play.</summary>
    public TimeSpan StopTimeout { get; set; } = TimeSpan.FromSeconds(3);
    /// <summary>SetAVTransportURI and Play. Slow receivers and TVs may take this long to confirm, or never finish the SOAP reply.</summary>
    public TimeSpan PlayTimeout { get; set; } = TimeSpan.FromSeconds(25);
    /// <summary>SetVolume; kept short so a busy renderer does not stall Test after the stream has already started.</summary>
    public TimeSpan VolumeTimeout { get; set; } = TimeSpan.FromSeconds(4);

    public async Task PlayUrlAsync(string url, string title, CancellationToken ct = default)
    {
        try { using var t = Link(ct, StopTimeout); await StopAsync(t.Token); } catch { /* not playing: fine */ }
        using var p = Link(ct, PlayTimeout);
        await Upnp.CallAsync(_http, Device.AvTransportUrl, Upnp.AvTransport, "SetAVTransportURI", new[] { Inst, ("CurrentURI", url), ("CurrentURIMetaData", Upnp.Didl(url, title)) }, p.Token);
        await Upnp.CallAsync(_http, Device.AvTransportUrl, Upnp.AvTransport, "Play", new[] { Inst, ("Speed", "1") }, p.Token);
    }
    /// <summary>Play only (no Stop, no SetAVTransportURI). Used when the renderer is PAUSED_PLAYBACK but still pulling the stream.</summary>
    public async Task PlayAsync(CancellationToken ct = default)
    {
        using var p = Link(ct, PlayTimeout);
        await Upnp.CallAsync(_http, Device.AvTransportUrl, Upnp.AvTransport, "Play", new[] { Inst, ("Speed", "1") }, p.Token);
    }
    public Task StopAsync(CancellationToken ct = default) => Upnp.CallAsync(_http, Device.AvTransportUrl, Upnp.AvTransport, "Stop", new[] { Inst }, ct);
    /// <summary>CurrentTransportState: PLAYING, STOPPED, PAUSED_PLAYBACK, TRANSITIONING, NO_MEDIA_PRESENT.</summary>
    public async Task<string> StateAsync(CancellationToken ct = default) =>
        (await Upnp.CallAsync(_http, Device.AvTransportUrl, Upnp.AvTransport, "GetTransportInfo", new[] { Inst }, ct)).GetValueOrDefault("CurrentTransportState") ?? "";
    public async Task SetVolumeAsync(int percent, CancellationToken ct = default)
    {
        if (Device.RenderingControlUrl == null) return;
        using var t = Link(ct, VolumeTimeout);
        await Upnp.CallAsync(_http, Device.RenderingControlUrl, Upnp.RenderingControl, "SetVolume", new[] { Inst, ("Channel", "Master"), ("DesiredVolume", Math.Clamp(percent, 0, 100).ToString()) }, t.Token);
    }

    static CancellationTokenSource Link(CancellationToken ct, TimeSpan after)
    {
        var c = CancellationTokenSource.CreateLinkedTokenSource(ct);
        if (after > TimeSpan.Zero && after < TimeSpan.FromDays(1)) c.CancelAfter(after);
        return c;
    }
}
