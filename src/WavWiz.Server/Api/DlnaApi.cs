using System.Net;
using WavWiz.Core.Dlna;
using WavWiz.Server.Dlna;
namespace WavWiz.Server.Api;

/// <summary>0.8.0: DLNA / UPnP speakers - Search / Test / Add to zone (admin), the dev snapshot, and the renderer-facing live stream.</summary>
public static class DlnaApi
{
    public sealed record SetupReq(string Key, long? GroupId, string? NewZone);
    /// <summary>Description fetches and SSDP follow-ups (short: a description is a small XML file).</summary>
    public static readonly HttpClient Http = new(new SocketsHttpHandler { ConnectTimeout = TimeSpan.FromSeconds(4), AllowAutoRedirect = false }) { Timeout = TimeSpan.FromSeconds(8) };
    /// <summary>SOAP control for SetAVTransportURI / Play. Some receivers and TVs (Onkyo, LG webOS) take many seconds to confirm, or
    /// never finish the SOAP reply even after they have started pulling the live stream.</summary>
    public static readonly HttpClient ControlHttp = new(new SocketsHttpHandler { ConnectTimeout = TimeSpan.FromSeconds(4), AllowAutoRedirect = false }) { Timeout = TimeSpan.FromSeconds(25) };

    /// <summary>Failed Test / Add -> words for the card (discovery / transport / other).</summary>
    public static CastApi.Problem Classify(string? message, string name)
    {
        var m = message ?? "";
        bool Has(string re) => System.Text.RegularExpressions.Regex.IsMatch(m, re, System.Text.RegularExpressions.RegexOptions.IgnoreCase);
        if (Has(@"UPnP error (7\d\d|714|715|716)|SetAVTransportURI failed|Play failed"))
            return new("transport", "It couldn't play WavWiz's stream", $"{name} answered but would not play the audio from this PC. Some DLNA speakers can't play a live WAV stream. Check that the PC firewall allows WavWiz on the private network (port {{http}}), then press Retry.", true);
        if (Has(@"timed? ?out|timeout|canceled due to the configured HttpClient|task was canceled|operation was canceled"))
            return new("transport", "It took too long to confirm", $"{name} was reached but did not confirm playback in time. Some receivers and TVs (Onkyo, LG and others) take a while on a live stream, and they may already be playing. Press Retry if you did not hear the test sound.", true);
        if (Has(@"not found|search again|refused|unreachable|no route|network is|connection (reset|closed)|actively|host"))
            return new("discovery", "Couldn't reach it", $"WavWiz couldn't reach {name}. Check it is switched on and on the same network as this PC, then press Retry.", true);
        return new("other", "Couldn't connect", $"Couldn't connect to {name} ({(m.Length > 120 ? m[..120] + "…" : m)}).", true);
    }

    static IResult Fail(Exception e, string name, Services s)
    {
        s.Log?.Invoke($"dlna test/add {name}: {e.Message}");
        var p = Classify(e.Message, name);
        return Results.Json(new { ok = false, error = e.Message, code = p.Code, title = p.Title, text = p.Text.Replace("{http}", s.Cfg.HttpPort.ToString()), retry = p.Retry }, statusCode: 409);
    }

    public static void Map(RouteGroupBuilder g, Services s)
    {
        // The renderer pulls the live WAV here (no sign-in possible; the 128-bit token in the path is the key while it is connected). Same as Cast.
        g.MapMethods("/dlna/stream/{file}", new[] { "GET", "HEAD" }, async (HttpContext c, string file) =>
        {
            var token = file.EndsWith(".wav", StringComparison.OrdinalIgnoreCase) ? file[..^4] : file;
            var sink = s.DlnaOut?.SinkFor(token);
            if (sink == null) { c.Response.StatusCode = 404; return; }
            c.Response.ContentType = "audio/wav"; c.Response.Headers.CacheControl = "no-store"; c.Response.Headers["Accept-Ranges"] = "none";
            c.Response.Headers["transferMode.dlna.org"] = "Streaming"; c.Response.Headers["contentFeatures.dlna.org"] = "DLNA.ORG_OP=00;DLNA.ORG_CI=0;DLNA.ORG_FLAGS=01700000000000000000000000000000";
            if (HttpMethods.IsHead(c.Request.Method)) return;
            var r = sink.Attach();
            try { await foreach (var b in r.ReadAllAsync(c.RequestAborted)) await c.Response.Body.WriteAsync(b, c.RequestAborted); }
            catch (OperationCanceledException) { } catch (IOException) { }
            finally { sink.Detach(r); }
        }).Anon();

        g.MapGet("/dev/dlna/outputs", () => Results.Json(Outs(s).Snapshot())).Req(Role.Admin);
        g.MapPost("/dlna/setup/query", async () => { await SearchAsync(s); return Results.Json(new { ok = true }); }).Req(Role.Admin);
        g.MapGet("/dlna/setup/devices", async (HttpContext c) =>
        {
            if (s.DlnaFound.IsEmpty || c.Request.Query.ContainsKey("refresh")) await SearchAsync(s);
            var outs = Outs(s); var saved = DlnaSpeakers.Load(s).Select(x => x.Key).ToHashSet();
            var list = s.DlnaFound.Values.Select(d => new { id = d.Key, name = d.Name, address = d.Address, model = string.Join(' ', new[] { d.Manufacturer, d.Model }.Where(x => x.Length > 0)), volume = d.RenderingControlUrl != null, connected = outs.IsConnected(d.Key), added = saved.Contains(d.Key) })
                .OrderBy(x => x.name, StringComparer.OrdinalIgnoreCase).ToList();
            return Results.Json(new { running = true, devices = list });
        }).Req(Role.Admin);
        g.MapPost("/dlna/setup/test", async (SetupReq r) =>
        {
            var d = Find(s, r.Key); var name = d?.Name ?? r.Key;
            try
            {
                if (d == null) throw new InvalidOperationException("DLNA speaker not found; search again");
                await DlnaSpeakers.MaybeWakeAsync(s, r.Key, s.Log, default);
                var o = await Outs(s).ConnectAsync(d, 0, 50, default, subscribe: false);
                await Outs(s).TestToneAsync(r.Key);
                return Results.Json(new { ok = true, kind = o.Kind, name = o.Name });
            }
            catch (Exception e) { return Fail(e, name, s); }
        }).Req(Role.Admin);
        g.MapPost("/dlna/setup/add", async (SetupReq r) =>
        {
            var d = Find(s, r.Key); var name = d?.Name ?? r.Key;
            DlnaOutputs.Out o;
            try { if (d == null) throw new InvalidOperationException("DLNA speaker not found; search again"); await DlnaSpeakers.MaybeWakeAsync(s, r.Key, s.Log, default); o = await Outs(s).ConnectAsync(d, 0, 50, default, subscribe: false); }
            catch (Exception e) { return Fail(e, name, s); }
            DlnaSpeakers.Register(s, o, d.Location);
            var zid = s.Zones.Zones().FirstOrDefault(z => z.PlayerId == o.Sink.Id)?.Id;
            string? err = null; long? gid = r.GroupId;
            if (zid is long id)
            {
                if (!string.IsNullOrWhiteSpace(r.NewZone)) { var (ng, e2) = s.Zones.CreateGroup(r.NewZone, new[] { id }); err = e2; gid = e2 == null ? ng : null; if (gid != null) s.Links.SplitOff(gid.Value); }   // Dec 13 2026: a new zone starts unlinked
                else if (r.GroupId is long g0)
                {
                    var grp = s.Zones.Groups().FirstOrDefault(x => x.Id == g0);
                    err = grp == null ? "zone not found" : s.Zones.UpdateGroup(g0, null, grp.DeviceIds.Append(id).Distinct().ToList());
                }
            }
            await DlnaSpeakers.Push(s, o.Sink.Id);
            DlnaSpeakers.SyncAssignment(s, s.Log);
            return Results.Json(new { ok = true, id = o.Sink.Id, kind = o.Kind, zoneId = zid, groupId = gid, warning = err });
        }).Req(Role.Admin);
        g.MapPost("/dlna/setup/cancel", async (SetupReq r) =>
        {
            if (DlnaSpeakers.Load(s).Any(x => x.Key == r.Key)) return Results.Json(new { ok = true, kept = true });
            return Results.Json(new { ok = await Outs(s).DisconnectAsync(r.Key) });
        }).Req(Role.Admin);
        g.MapPost("/dlna/forget", async (SetupReq r) =>
        {
            var pid = DlnaOutputs.PlayerId(r.Key); var had = Outs(s).IsConnected(r.Key);
            s.Zones.RemovePlayer(pid); await Outs(s).DisconnectAsync(r.Key);
            return Results.Json(new { ok = true, wasConnected = had });
        }).Req(Role.Admin);
    }

    static DlnaDevice? Find(Services s, string key) => s.DlnaFound.TryGetValue(key, out var d) ? d : null;

    /// <summary>One SSDP search (about 3 s) from the server's bind address (or every interface when it listens on all); results replace the list.</summary>
    public static async Task SearchAsync(Services s)
    {
        var bind = IPAddress.TryParse(s.Cfg.BindAddress.Trim('[', ']'), out var ip) ? ip : IPAddress.Any;
        if (IPAddress.IsLoopback(bind)) bind = IPAddress.Loopback;
        var found = await Upnp.SearchAsync(bind.Equals(IPAddress.IPv6Any) ? IPAddress.Any : bind, TimeSpan.FromSeconds(SearchSeconds), Http, s.Log);
        foreach (var d in found) s.DlnaFound[d.Key] = d;
    }
    public static double SearchSeconds { get; set; } = 3;

    static readonly object Gate = new();
    public static DlnaOutputs Outs(Services s)
    {
        lock (Gate)
        {
            if (s.DlnaOut != null) return s.DlnaOut;
            var o = new DlnaOutputs(s.Registry, Http, s.Log, ControlHttp) { HttpPort = () => s.Cfg.HttpPort, BindAddress = () => s.Cfg.BindAddress };
            o.Dropped = (k, _) => { if (DlnaSpeakers.Load(s).Any(x => x.Key == k)) DlnaSpeakers.Reconnect(s, s.Log, new() { k }); };
            return s.DlnaOut = o;
        }
    }
}
