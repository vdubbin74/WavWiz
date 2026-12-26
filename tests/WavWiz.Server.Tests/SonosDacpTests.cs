using System.Collections.Concurrent;
using System.Net;
using System.Net.Http.Json;
using System.Net.Sockets;
using System.Text;
using System.Text.RegularExpressions;
using WavWiz.Core.AirPlay;
using WavWiz.Server.AirPlay;
using Xunit;
namespace WavWiz.Server.Tests;

/// <summary>Premium 0.1.4 (Trevor, Sonos Era 100). MOCK ONLY: a fake Sonos on loopback answers the UPnP RenderingControl calls; nothing here talks to a real Sonos.
/// Covers: the SOAP shapes, WavWiz slider -> speaker volume with the AirPlay stream volume fixed, speaker -> WavWiz volume, min(zone cap, speaker cap) server-side,
/// the green / amber / gray speaker status, and the DACP buttons (play / pause / next / previous) coming back from the speaker.</summary>
[Collection("sonos")]
public class SonosDacpTests
{
    /// <summary>A fake Sonos: the UPnP device description and RenderingControl SetVolume / GetVolume. Records the raw requests.</summary>
    internal sealed class FakeSonos : IDisposable
    {
        readonly HttpListener _l = new(); readonly CancellationTokenSource _cts = new();
        public int Volume = 20; public readonly ConcurrentQueue<(string Action, string Body)> Calls = new();
        public int Port;
        public FakeSonos()
        {
            Port = AirPlayRejoinTests.FreePort(); _l.Prefixes.Add($"http://127.0.0.1:{Port}/"); _l.Start(); _ = Task.Run(Loop);
        }
        async Task Loop()
        {
            while (!_cts.IsCancellationRequested)
            {
                HttpListenerContext c; try { c = await _l.GetContextAsync(); } catch { return; }
                try
                {
                    var path = c.Request.Url!.AbsolutePath; string res = "";
                    if (path == "/xml/device_description.xml") res = "<?xml version=\"1.0\"?><root><device><manufacturer>Sonos, Inc.</manufacturer><modelName>Sonos Era 100</modelName></device></root>";
                    else if (path == SonosControl.ControlPath && c.Request.HttpMethod == "POST")
                    {
                        var body = await new StreamReader(c.Request.InputStream).ReadToEndAsync(); var act = (c.Request.Headers["SOAPACTION"] ?? "").Trim('"');
                        Calls.Enqueue((act, body));
                        if (act.EndsWith("#SetVolume")) { Volume = int.Parse(Regex.Match(body, "<DesiredVolume>(\\d+)</DesiredVolume>").Groups[1].Value); res = "<s:Envelope xmlns:s=\"http://schemas.xmlsoap.org/soap/envelope/\"><s:Body><u:SetVolumeResponse xmlns:u=\"" + SonosControl.ServiceType + "\"/></s:Body></s:Envelope>"; }
                        else if (act.EndsWith("#GetVolume")) res = "<s:Envelope xmlns:s=\"http://schemas.xmlsoap.org/soap/envelope/\"><s:Body><u:GetVolumeResponse xmlns:u=\"" + SonosControl.ServiceType + "\"><CurrentVolume>" + Volume + "</CurrentVolume></u:GetVolumeResponse></s:Body></s:Envelope>";
                        else { c.Response.StatusCode = 500; }
                    }
                    else c.Response.StatusCode = 404;
                    var bytes = Encoding.UTF8.GetBytes(res); c.Response.ContentType = "text/xml"; await c.Response.OutputStream.WriteAsync(bytes); c.Response.Close();
                }
                catch { }
            }
        }
        public void Dispose() { _cts.Cancel(); try { _l.Stop(); _l.Close(); } catch { } }
    }

    static async Task<(ServerFixture f, HttpClient admin, FakeSonos son, AirPlayRejoinTests.FakeRaop raop, long zoneId, AirPlayOutputs.Out o)> Setup()
    {
        var son = new FakeSonos(); SonosControl.Port = son.Port;
        SonosSync.Settle = TimeSpan.FromMilliseconds(400); SonosSync.PollPlaying = SonosSync.PollIdle = TimeSpan.FromMilliseconds(500); SonosSync.ConnectGuard = TimeSpan.FromMilliseconds(500);   // 0.1.8: these tests check behavior after the settling window
        var f = await ServerFixture.StartAsync(); var admin = f.As(f.Token(Role.Admin));
        int port = AirPlayRejoinTests.FreePort(); var raop = new AirPlayRejoinTests.FakeRaop(port);
        var add = await admin.PostAsJsonAsync("/api/v1/airplay/setup/add", new { key = "kitchen", endpoint = "127.0.0.1:" + port });
        Assert.True(add.IsSuccessStatusCode, await add.Content.ReadAsStringAsync());
        var o = f.Server.S.AirPlayOut!.Get("kitchen")!; var z = f.Server.S.Zones.Zones().First(x => x.PlayerId == "airplay:kitchen");
        return (f, admin, son, raop, z.Id, o);
    }

    [Fact]
    public async Task Soap_shapes_match_the_RenderingControl_service()
    {
        using var son = new FakeSonos(); SonosControl.Port = son.Port;
        var env = SonosControl.Envelope("SetVolume", ("InstanceID", "0"), ("Channel", "Master"), ("DesiredVolume", "33"));
        Assert.Contains("<u:SetVolume xmlns:u=\"urn:schemas-upnp-org:service:RenderingControl:1\">", env);
        Assert.Contains("<InstanceID>0</InstanceID><Channel>Master</Channel><DesiredVolume>33</DesiredVolume>", env);
        Assert.True(await SonosControl.IsSonosAsync("127.0.0.1", null, null));
        Assert.True(await SonosControl.SetVolumeAsync("127.0.0.1", 33)); Assert.Equal(33, son.Volume);
        Assert.Equal(33, await SonosControl.GetVolumeAsync("127.0.0.1"));
        Assert.Contains(son.Calls, c => c.Action == "urn:schemas-upnp-org:service:RenderingControl:1#SetVolume");
        Assert.Contains(son.Calls, c => c.Action == "urn:schemas-upnp-org:service:RenderingControl:1#GetVolume" && c.Body.Contains("<Channel>Master</Channel>"));
        Assert.True(await SonosControl.IsSonosAsync("1.2.3.4", "Sonos", null));   // the AirPlay TXT record alone is enough
    }

    [Fact]
    public async Task Card_volume_drives_the_Sonos_own_volume_and_the_AirPlay_stream_stays_fixed_and_the_speaker_reflects_back()
    {
        var (f, admin, son, raop, zid, o) = await Setup();
        try
        {
            var r = await admin.PatchAsJsonAsync("/api/v1/zones/" + zid, new { volume = 40 }); Assert.True(r.IsSuccessStatusCode);
            Assert.True(await AirPlayRejoinTests.WaitFor(() => son.Volume == 40, 5000), "the Sonos own volume did not follow the card (" + son.Volume + ")");
            Assert.Equal(SonosSync.FixedAirPlayVolume, o.Volume);          // stream volume fixed
            // someone turns the Sonos up on the speaker: the card follows
            son.Volume = 55;
            Assert.True(await AirPlayRejoinTests.WaitFor(() => Math.Abs(f.Server.S.Zones.Zones().First(z => z.Id == zid).Volume - 55) < 1, 8000), "the card did not follow the speaker");
            // a locked cap of 30: the card cannot go above it, and a speaker turned above it is put back
            Assert.True((await admin.PutAsJsonAsync("/api/v1/zones/" + zid + "/volcap", new { cap = 30, locked = true })).IsSuccessStatusCode);
            // Dec 15 2026: the max SCALES the speaker (55 % of 100 -> 55 % of 30 = 16.5), the speaker's own volume follows, the zone slider does not move
            Assert.True(await AirPlayRejoinTests.WaitFor(() => Math.Abs(son.Volume - 16.5) <= 1, 5000), "locking the max did not scale the speaker down (" + son.Volume + ")");
            await admin.PatchAsJsonAsync("/api/v1/zones/" + zid, new { volume = 90 });
            Assert.Equal(30, f.Server.S.Zones.Zones().First(z => z.Id == zid).Volume);
            son.Volume = 70;
            Assert.True(await AirPlayRejoinTests.WaitFor(() => son.Volume == 30, 8000), "a speaker turned above the cap was not put back (" + son.Volume + ")");
        }
        finally { raop.Dispose(); son.Dispose(); await f.DisposeAsync(); }
    }

    [Fact]
    public async Task Zone_cap_and_speaker_max_scale_together_server_side()
    {
        var (f, admin, son, raop, zid, o) = await Setup();
        try
        {
            var g = await admin.PostAsJsonAsync("/api/v1/groups", new { name = "Basement", deviceIds = new[] { zid } }); Assert.True(g.IsSuccessStatusCode);
            var gid = (await g.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>()).GetProperty("id").GetInt64();
            Assert.True((await admin.PutAsJsonAsync("/api/v1/groups/" + gid + "/volcap", new { cap = 50, locked = true })).IsSuccessStatusCode);
            Assert.True((await admin.PutAsJsonAsync("/api/v1/zones/" + zid + "/volcap", new { cap = 70, locked = true })).IsSuccessStatusCode);
            Assert.Equal(35, f.Server.S.Zones.EffectiveCap(zid));            // the speaker's max (70) x the zone cap (50 %)
            await admin.PatchAsJsonAsync("/api/v1/zones/" + zid, new { volume = 90 }); Assert.Equal(35, f.Server.S.Zones.Zones().First(z => z.Id == zid).Volume);
            var (lvl, err) = f.Server.S.Zones.GroupVolume(gid, 100); Assert.Null(err); Assert.Equal(50, lvl);   // the zone slider stops at the zone cap, a whole number
            Assert.Equal(35, f.Server.S.Zones.Zones().First(z => z.Id == zid).Volume);
            Assert.True((await admin.PutAsJsonAsync("/api/v1/zones/" + zid + "/volcap", new { cap = 20, locked = true })).IsSuccessStatusCode);
            Assert.Equal(10, f.Server.S.Zones.EffectiveCap(zid));           // 20 x 50 %; the zone level stays 50
            Assert.Equal(50, f.Server.S.Zones.Groups().First(x => x.Id == gid).Volume);
            var groups = await admin.GetFromJsonAsync<System.Text.Json.JsonElement>("/api/v1/groups");
            Assert.Equal(50, groups.EnumerateArray().First(x => x.GetProperty("id").GetInt64() == gid).GetProperty("volCap").GetDouble());
        }
        finally { raop.Dispose(); son.Dispose(); await f.DisposeAsync(); }
    }

    [Fact]
    public async Task Speaker_status_is_green_amber_gray_and_Reconnect_now_works()
    {
        var (f, admin, son, raop, zid, o) = await Setup();
        try
        {
            AirPlaySpeakers.WatchEvery = TimeSpan.FromMinutes(10);
            o.HealthFn = () => ("ok", null);
            Assert.Equal("online", AirPlaySpeakers.Statuses(f.Server.S).Single().Status);
            AirPlayRejoinTests.MarkDead(o);
            Assert.Equal("reconnecting", AirPlaySpeakers.Statuses(f.Server.S).Single().Status);
            var js = await admin.GetFromJsonAsync<System.Text.Json.JsonElement>("/api/v1/airplay/status");
            Assert.Equal("reconnecting", js.EnumerateArray().Single().GetProperty("status").GetString());
            Assert.True((await admin.PostAsJsonAsync("/api/v1/airplay/reconnect", new { key = "kitchen" })).IsSuccessStatusCode);
            Assert.True(await AirPlayRejoinTests.WaitFor(() => f.Server.S.AirPlayOut!.Get("kitchen") is { } n && !ReferenceEquals(n, o), 15000), "Reconnect now did not restart the session");
            f.Server.S.AirPlayOut!.Get("kitchen")!.HealthFn = () => ("ok", null);
            Assert.Equal("online", AirPlaySpeakers.Statuses(f.Server.S).Single().Status);
            await admin.PatchAsJsonAsync("/api/v1/zones/" + zid, new { enabled = false });
            Assert.Equal("offline", AirPlaySpeakers.Statuses(f.Server.S).Single().Status);
        }
        finally { raop.Dispose(); son.Dispose(); await f.DisposeAsync(); }
    }

    static async Task<string> Dacp(int port, string path)
    {
        using var c = new TcpClient(); await c.ConnectAsync(IPAddress.Loopback, port); var st = c.GetStream();
        await st.WriteAsync(Encoding.ASCII.GetBytes($"GET {path} HTTP/1.1\r\nHost: x\r\nActive-Remote: {DacpIdentity.ActiveRemote}\r\n\r\n"));
        var buf = new byte[512]; int n = await st.ReadAsync(buf); return Encoding.ASCII.GetString(buf, 0, n).Split("\r\n")[0];
    }

    [Fact]
    public async Task Speaker_buttons_come_back_over_DACP_and_the_service_is_advertised()
    {
        var (f, admin, son, raop, zid, o) = await Setup();
        try
        {
            var d = DacpRemote.Instance; Assert.NotNull(d);
            // the stable identity every RTSP session sends
            Assert.Matches("^[0-9A-F]{16}$", DacpIdentity.Id);
            var recs = DacpRemote.MdnsRecords("wavwiz.local", IPAddress.Parse("192.168.1.10"))!;
            Assert.Contains(recs, r => r.Type == WavWiz.Core.Discovery.DnsWire.TypePtr && WavWiz.Core.Discovery.DnsWire.NameOf(r.Data) == "iTunes_Ctrl_" + DacpIdentity.Id + "._dacp._tcp.local");
            Assert.Contains(recs, r => r.Type == WavWiz.Core.Discovery.DnsWire.TypeSrv && WavWiz.Core.Discovery.DnsWire.SrvOf(r.Data).Port == d!.Port);
            // Dec 15 2026: the listener is on the FIXED port the installer opens, and the Bonjour responder answers the way a Sonos asks (service type, then the instance)
            Assert.Equal(DacpRemote.FixedPort, d!.Port);
            var beacon = new WavWiz.Core.Discovery.ServerBeacon("id1", "MEDIA-PC", "192.168.1.20", 47800, 47443, 47801, "0.1.4"); var lan = IPAddress.Parse("192.168.1.20");
            Func<string, IPAddress, IEnumerable<List<WavWiz.Core.Discovery.DnsWire.Record>>> extra = (host, a) => new[] { DacpRemote.MdnsRecords(host, a)! };
            var inst = "iTunes_Ctrl_" + DacpIdentity.Id + "._dacp._tcp.local";
            foreach (var (qn, qt) in new[] { ("_dacp._tcp.local", WavWiz.Core.Discovery.DnsWire.TypePtr), (inst, WavWiz.Core.Discovery.DnsWire.TypeSrv), (inst, WavWiz.Core.Discovery.DnsWire.TypeTxt) })
            {
                var ans = WavWiz.Server.Net.DiscoveryHost.Answer(WavWiz.Core.Discovery.DnsWire.Query(qn, qt), beacon, lan, extra); Assert.NotNull(ans);
                Assert.True(WavWiz.Core.Discovery.DnsWire.TryParse(ans, out var msg));
                Assert.Equal(DacpRemote.FixedPort, WavWiz.Core.Discovery.DnsWire.SrvOf(msg!.Records.Single(r => r.Type == WavWiz.Core.Discovery.DnsWire.TypeSrv).Data).Port);
                Assert.Contains(msg.Records, r => r.Type == WavWiz.Core.Discovery.DnsWire.TypeA);     // the address the speaker connects to comes with the answer
            }
            // an unknown peer is refused; the connected speaker is served
            d!.PeerToPlayerId = _ => null; Assert.Contains("403", await Dacp(d.Port, "/ctrl-int/1/playpause"));
            d.PeerToPlayerId = _ => "airplay:kitchen";
            foreach (var cmd in new[] { "playpause", "pause", "play", "nextitem", "previtem", "volumeup", "volumedown" })
                Assert.Contains("204", await Dacp(d.Port, "/ctrl-int/1/" + cmd));
            Assert.Contains("404", await Dacp(d.Port, "/ctrl-int/1/nonsense"));
            var seen = d.Log.ToArray(); Assert.Contains("nextitem airplay:kitchen", seen); Assert.Contains("previtem airplay:kitchen", seen); Assert.Contains("playpause airplay:kitchen", seen);
        }
        finally { raop.Dispose(); son.Dispose(); await f.DisposeAsync(); }
    }

    /// <summary>The installer must open exactly the port the server listens on (a random port was the Dec 15 2026 bug: Windows dropped the speaker's call).</summary>
    [Fact]
    public void Installer_opens_the_DACP_port_the_server_listens_on()
    {
        var d = new DirectoryInfo(AppContext.BaseDirectory); while (d != null && !File.Exists(Path.Combine(d.FullName, "installer", "scripts", "lib.ps1"))) d = d.Parent;
        Assert.NotNull(d);
        var lib = File.ReadAllText(Path.Combine(d!.FullName, "installer", "scripts", "lib.ps1")); var inst = File.ReadAllText(Path.Combine(d.FullName, "installer", "scripts", "install-server.ps1"));
        Assert.Contains("$script:AirPlayDacpPort = " + DacpRemote.FixedPort, lib);
        Assert.Contains("'protocol=TCP', ('localport=' + $script:AirPlayDacpPort)", lib);
        Assert.Contains("Set-AirPlayDacpFirewall $exe", inst);
    }
}

[CollectionDefinition("sonos", DisableParallelization = true)] public class SonosCollection { }
