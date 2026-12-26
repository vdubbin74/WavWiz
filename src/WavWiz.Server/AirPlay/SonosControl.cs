using System.Net;
using System.Text;
using System.Text.RegularExpressions;

namespace WavWiz.Server.AirPlay;

/// <summary>Premium 0.1.4 (Trevor, Sonos Era 100: "the volume control on the Sonos speaker is independent, that's where the loud volume comes from").
/// A Sonos keeps its OWN volume, separate from the volume an AirPlay sender sends in the stream. For a Sonos, WavWiz drives that own volume through the
/// speaker's local UPnP RenderingControl service and keeps the AirPlay stream volume fixed, so WavWiz's slider equals the Sonos volume.
/// Wire format (UPnP RenderingControl:1 as the Sonos exposes it, the same calls SoCo makes):
///   POST http://&lt;ip&gt;:1400/MediaRenderer/RenderingControl/Control
///   SOAPACTION: "urn:schemas-upnp-org:service:RenderingControl:1#SetVolume"   (or #GetVolume)
///   body: SOAP 1.1 envelope, arguments InstanceID 0, Channel Master, DesiredVolume 0-100 (GetVolume answers CurrentVolume).
/// Everything here is local to the home network; nothing leaves it.</summary>
public static class SonosControl
{
    /// <summary>The Sonos UPnP port. Tests point it at a fake speaker on loopback.</summary>
    public static int Port = 1400;
    public const string ControlPath = "/MediaRenderer/RenderingControl/Control";
    public const string ServiceType = "urn:schemas-upnp-org:service:RenderingControl:1";
    static readonly HttpClient Http = new() { Timeout = TimeSpan.FromSeconds(3) };

    /// <summary>The host part of "ip:port" (or an IPv6 "[ip]:port").</summary>
    public static string HostOf(string address)
    {
        if (string.IsNullOrWhiteSpace(address)) return "";
        if (IPEndPoint.TryParse(address, out var ep)) return ep.Address.ToString();
        var i = address.LastIndexOf(':'); return i > 0 ? address[..i] : address;
    }
    static string Url(string host, string path) => "http://" + (host.Contains(':') && !host.StartsWith('[') ? "[" + host + "]" : host) + ":" + Port + path;

    /// <summary>The SOAP envelope for one RenderingControl action (public for tests).</summary>
    public static string Envelope(string action, params (string Name, string Value)[] args) => Envelope(ServiceType, action, args);
    public const string TransportPath = "/MediaRenderer/AVTransport/Control";
    public const string TransportType = "urn:schemas-upnp-org:service:AVTransport:1";
    public static string Envelope(string service, string action, params (string Name, string Value)[] args)
    {
        var sb = new StringBuilder();
        sb.Append("<?xml version=\"1.0\"?><s:Envelope xmlns:s=\"http://schemas.xmlsoap.org/soap/envelope/\" s:encodingStyle=\"http://schemas.xmlsoap.org/soap/encoding/\"><s:Body>");
        sb.Append("<u:").Append(action).Append(" xmlns:u=\"").Append(service).Append("\">");
        foreach (var (n, v) in args) sb.Append('<').Append(n).Append('>').Append(System.Security.SecurityElement.Escape(v)).Append("</").Append(n).Append('>');
        sb.Append("</u:").Append(action).Append("></s:Body></s:Envelope>");
        return sb.ToString();
    }

    static async Task<string?> Soap(string host, string action, (string, string)[] args, CancellationToken ct, string path = ControlPath, string service = ServiceType)
    {
        try
        {
            using var req = new HttpRequestMessage(HttpMethod.Post, Url(host, path)) { Content = new StringContent(Envelope(service, action, args), Encoding.UTF8, "text/xml") };
            req.Content.Headers.ContentType = new("text/xml") { CharSet = "utf-8" };
            req.Headers.TryAddWithoutValidation("SOAPACTION", "\"" + service + "#" + action + "\"");
            using var res = await Http.SendAsync(req, ct);
            if (!res.IsSuccessStatusCode) return null;
            return await res.Content.ReadAsStringAsync(ct);
        }
        catch { return null; }
    }

    /// <summary>Sets the speaker's own master volume (0-100). True when the speaker answered.</summary>
    public static async Task<bool> SetVolumeAsync(string host, int volume, CancellationToken ct = default)
        => await Soap(host, "SetVolume", new[] { ("InstanceID", "0"), ("Channel", "Master"), ("DesiredVolume", Math.Clamp(volume, 0, 100).ToString()) }, ct) != null;

    /// <summary>The speaker's own master volume, or null when it did not answer.</summary>
    public static async Task<int?> GetVolumeAsync(string host, CancellationToken ct = default)
    {
        var x = await Soap(host, "GetVolume", new[] { ("InstanceID", "0"), ("Channel", "Master") }, ct); if (x == null) return null;
        var m = Regex.Match(x, @"<CurrentVolume>\s*(\d+)\s*</CurrentVolume>"); return m.Success ? int.Parse(m.Groups[1].Value) : null;
    }

    /// <summary>Premium 0.1.6: what the speaker's AVTransport says it is doing (read-only; WavWiz never sets the Sonos transport). State is TransportState (STOPPED / PLAYING / PAUSED_PLAYBACK /
    /// TRANSITIONING); Uri is the CurrentURI of GetMediaInfo and TrackUri / Title come from GetPositionInfo (an AirPlay source reads "x-sonos-vli:RINCON_...,airplay:..." as in SoCo's music_source_from_uri).</summary>
    public sealed record Reading(string State, string? Status, string? Uri, string? TrackUri, string? Title);
    static string Xml(string? s) => System.Net.WebUtility.HtmlDecode(s ?? "");
    static string? Tag(string x, string tag) { var m = Regex.Match(x, "<" + tag + @">\s*(.*?)\s*</" + tag + ">", RegexOptions.Singleline); return m.Success ? Xml(m.Groups[1].Value) : null; }
    /// <summary>One read of the transport (GetTransportInfo); with <paramref name="withSource"/> also GetMediaInfo + GetPositionInfo. Null when the speaker did not answer.</summary>
    public static async Task<Reading?> ReadAsync(string host, bool withSource, CancellationToken ct = default)
    {
        var ti = await Soap(host, "GetTransportInfo", new[] { ("InstanceID", "0") }, ct, TransportPath, TransportType); if (ti == null) return null;
        var state = Tag(ti, "CurrentTransportState") ?? "UNKNOWN"; var status = Tag(ti, "CurrentTransportStatus");
        string? uri = null, turi = null, title = null;
        if (withSource)
        {
            var mi = await Soap(host, "GetMediaInfo", new[] { ("InstanceID", "0") }, ct, TransportPath, TransportType); if (mi != null) uri = Tag(mi, "CurrentURI");
            var pi = await Soap(host, "GetPositionInfo", new[] { ("InstanceID", "0") }, ct, TransportPath, TransportType);
            if (pi != null) { turi = Tag(pi, "TrackURI"); var meta = Tag(pi, "TrackMetaData"); if (!string.IsNullOrEmpty(meta)) title = Tag(meta, "dc:title"); }
        }
        return new Reading(state, status, uri, turi, title);
    }

    static readonly System.Collections.Concurrent.ConcurrentDictionary<string, bool> _isSonos = new();
    /// <summary>True for a Sonos: the AirPlay TXT record says so (manufacturer / model), else the speaker's UPnP device description on :1400 does.</summary>
    public static async Task<bool> IsSonosAsync(string host, string? manufacturer, string? model, string? name = null)
    {
        if ((manufacturer ?? "").Contains("sonos", StringComparison.OrdinalIgnoreCase) || (model ?? "").Contains("sonos", StringComparison.OrdinalIgnoreCase)) return true;
        if (string.IsNullOrEmpty(host)) return false;
        var key = host + ":" + Port; if (_isSonos.TryGetValue(key, out var known)) return known;
        bool yes = false;
        try
        {
            using var cts = new CancellationTokenSource(1500);
            var x = await Http.GetStringAsync(Url(host, "/xml/device_description.xml"), cts.Token);
            yes = Regex.IsMatch(x, @"<manufacturer>\s*Sonos", RegexOptions.IgnoreCase);
            _isSonos[key] = yes;       // an answer is cached; a speaker that is not reachable right now is asked again next time
        }
        catch { }
        return yes;
    }
}
