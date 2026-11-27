using System.Net;
using System.Text.Json;
using System.Text.Json.Nodes;
using WavWiz.Server.Features;
namespace WavWiz.Server.Tests;

/// <summary>0.8.0 t2309u / t2311u: empty-library flag, and the admin-only Wi-Fi name / password shown on the big screen.</summary>
public class Release080JukeboxWifiTests
{
    [Fact]
    public void Wifi_QR_payload_is_empty_without_a_name_and_password_and_escapes_specials()
    {
        Assert.Null(JukeboxService.WifiQrPayload("", "secret"));
        Assert.Null(JukeboxService.WifiQrPayload("Cafe", ""));
        Assert.Null(JukeboxService.WifiQrPayload("  ", "secret"));
        Assert.Equal("WIFI:T:WPA;S:Cafe;P:secret;H:false;;", JukeboxService.WifiQrPayload("Cafe", "secret"));
        Assert.Equal("WIFI:T:WPA;S:Cafe;P:secret;H:false;;", JukeboxService.WifiQrPayload("  Cafe  ", "secret"));
        Assert.Equal("WIFI:T:WPA;S:a\\;b\\:c\\,d\\\\e;P:p\\;q;H:false;;", JukeboxService.WifiQrPayload(@"a;b:c,d\e", "p;q"));
    }

    [Fact]
    public async Task Wifi_name_and_password_are_saved_like_other_settings_but_the_password_stays_off_guest_and_non_admin_APIs()
    {
        await using var f = await ServerFixture.StartAsync();
        var admin = f.As(f.Token(Role.Admin));
        var view = f.As(f.Token(Role.View));
        var jb = f.Server.S.Jukebox;
        Assert.Equal("", jb.Cfg().WifiName);
        Assert.Equal("", jb.Cfg().WifiPassword);
        Assert.True(jb.LibraryEmpty());

        var put = await admin.PutAsJsonAsync("/api/v1/jukebox/config", new { wifiName = "  Cafe Net  ", wifiPassword = "s3cret;:" });
        Assert.Equal(HttpStatusCode.OK, put.StatusCode);
        var saved = JsonNode.Parse(await put.Content.ReadAsStringAsync())!.AsObject();
        Assert.Equal("Cafe Net", saved["wifiName"]!.GetValue<string>());
        Assert.Equal("s3cret;:", saved["wifiPassword"]!.GetValue<string>());

        var asView = await view.GetJson("/api/v1/jukebox/config");
        Assert.Equal("Cafe Net", asView.GetProperty("wifiName").GetString());
        Assert.False(asView.TryGetProperty("wifiPassword", out _));

        var asAdmin = await admin.GetJson("/api/v1/jukebox/config");
        Assert.Equal("s3cret;:", asAdmin.GetProperty("wifiPassword").GetString());

        static JsonObject Obj(object o) => JsonNode.Parse(JsonSerializer.Serialize(o))!.AsObject();
        var host = Obj(jb.Board(true)); var guest = Obj(jb.Board(false));
        Assert.Equal("Cafe Net", host["wifiName"]!.GetValue<string>());
        Assert.True(host["hasWifiQr"]!.GetValue<bool>());
        Assert.False(host.ContainsKey("wifiPassword"));
        Assert.Equal("Cafe Net", guest["wifiName"]!.GetValue<string>());
        Assert.False(guest["hasWifiQr"]!.GetValue<bool>());
        Assert.False(guest.ContainsKey("wifiPassword"));
        Assert.True(host["libraryEmpty"]!.GetValue<bool>());
        Assert.True(guest["libraryEmpty"]!.GetValue<bool>());

        // 0.8.0 (review): the QR holds the password - a guest / paired view device gets 403, only an admin or the big screen's session gets it
        var denied = await view.GetAsync("/api/v1/jukebox/wifi-qr.svg");
        Assert.Equal(HttpStatusCode.Forbidden, denied.StatusCode);
        Assert.DoesNotContain("<svg", await denied.Content.ReadAsStringAsync(), StringComparison.OrdinalIgnoreCase);
        Assert.Equal(HttpStatusCode.Forbidden, (await f.As(f.Token(Role.Control)).GetAsync("/api/v1/jukebox/wifi-qr.svg")).StatusCode);
        var qr = await admin.GetAsync("/api/v1/jukebox/wifi-qr.svg");
        Assert.Equal(HttpStatusCode.OK, qr.StatusCode);
        Assert.Equal("image/svg+xml", qr.Content.Headers.ContentType?.MediaType);
        Assert.True(qr.Headers.CacheControl?.NoStore == true, "wifi QR must not be cached");
        var svg = await qr.Content.ReadAsStringAsync();
        Assert.Contains("<svg", svg, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("s3cret", svg, StringComparison.Ordinal);
        Assert.DoesNotContain("Cafe Net", svg, StringComparison.Ordinal);   // the WIFI payload is encoded in the QR modules, not as text

        Assert.Equal(HttpStatusCode.Forbidden, (await view.PutAsJsonAsync("/api/v1/jukebox/config", new { wifiName = "Nope" })).StatusCode);
        using var anon = new HttpClient { BaseAddress = admin.BaseAddress };
        Assert.Equal(HttpStatusCode.Unauthorized, (await anon.GetAsync("/api/v1/jukebox/wifi-qr.svg")).StatusCode);

        Assert.Equal(HttpStatusCode.OK, (await admin.PutAsJsonAsync("/api/v1/jukebox/config", new { wifiName = "", wifiPassword = "" })).StatusCode);
        var hostOff = Obj(jb.Board(true));
        Assert.True(hostOff["wifiName"] is null || hostOff["wifiName"]!.GetValueKind() == JsonValueKind.Null);
        Assert.False(hostOff["hasWifiQr"]!.GetValue<bool>());
        Assert.Equal(HttpStatusCode.NotFound, (await admin.GetAsync("/api/v1/jukebox/wifi-qr.svg")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await view.GetAsync("/api/v1/jukebox/wifi-qr.svg")).StatusCode);   // no hint whether a QR exists
    }

    [Fact]
    public async Task Wifi_QR_is_for_an_admin_or_the_session_that_started_the_Jukebox_only()
    {
        await using var f = await ServerFixture.StartAsync();
        var admin = f.As(f.Token(Role.Admin));
        var jb = f.Server.S.Jukebox;
        Assert.Equal(HttpStatusCode.OK, (await admin.PutAsJsonAsync("/api/v1/jukebox/config", new { wifiName = "Cafe", wifiPassword = "pw" })).StatusCode);
        Assert.Equal(0, jb.HostTokenId);
        Assert.Equal(HttpStatusCode.OK, (await admin.PostAsJsonAsync("/api/v1/jukebox/start", new { })).StatusCode);
        var host = jb.HostTokenId; Assert.NotEqual(0, host);
        Assert.True(jb.MayGetWifiQr(Role.Control, host), "the big screen keeps access even if its admin sign-in drops back to its paired role");
        Assert.False(jb.MayGetWifiQr(Role.View, host + 1), "another paired device");
        Assert.False(jb.MayGetWifiQr(Role.None, 0), "a guest");
        Assert.True(jb.MayGetWifiQr(Role.Admin, host + 1));
        jb.Stop();
        Assert.Equal(0, jb.HostTokenId);
        Assert.False(jb.MayGetWifiQr(Role.Control, host), "access ends when the Jukebox stops");
    }
}
