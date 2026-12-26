using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using WavWiz.Server;
using Xunit;
namespace WavWiz.Server.Tests;

/// <summary>Devices cards on Settings > This server > Diagnostics: IP address per speaker and one action (Revoke or Forget).</summary>
public class Hwmp164DeviceCardsTests
{
    [Fact]
    public async Task Device_cards_show_each_speakers_ip_and_one_sensible_action()
    {
        await using var f = await ServerFixture.StartAsync();
        var db = f.Server.S.Db;
        void Player(string id, string name, string? machine, string? link, long? owner = null)
        {
            db.Exec("INSERT INTO player(id,name,machine_name,app_version,last_seen_at,link_type,owner_token_id) VALUES($i,$n,$m,'x','2026-12-23',$l,$o)", ("$i", id), ("$n", name), ("$m", machine), ("$l", link), ("$o", owner));
            db.Exec("INSERT INTO zone(name,player_id,sort) VALUES($n,$p,99)", ("$n", name), ("$p", id));
        }
        var phoneTok = f.Server.S.Auth.CreateToken("iPhone (Safari)", Role.Admin);
        var phoneTokId = (long)db.Scalar("SELECT id FROM api_token WHERE name='iPhone (Safari)'")!;
        db.Exec("UPDATE api_token SET last_ip='192.168.1.23' WHERE id=$i", ("$i", phoneTokId));
        Player("web-phone1", "iPhone", "Web page", "wifi", phoneTokId);                 // browser speaker, offline: IP from its paired sign-in
        Player("airplay:AP1", "Sonos Era 100", "AirPlay ::ffff:192.168.1.61", "airplay");
        Player("cast:CA1", "Kitchen display", "Cast 192.168.1.72", "cast");
        Player("dlna:DL1", "LG TV", "DLNA 192.168.1.80", "dlna");
        var playerTok = f.Server.S.Auth.CreateToken("Player Pi", Role.Player, "pi-1");
        db.Exec("UPDATE api_token SET last_ip='127.0.0.1' WHERE player_id='pi-1'");
        Player("pi-1", "Player Pi", "pi", "ethernet");                                  // player with its own paired token
        Player("pi-2", "Old player", "pc", "usb");                                      // player with no token left

        var anon = await f.Http.GetAsync("/api/v1/diagnostics/devices");
        Assert.Equal(HttpStatusCode.Unauthorized, anon.StatusCode);

        var admin = f.As(phoneTok);
        var cards = await admin.GetFromJsonAsync<JsonElement>("/api/v1/diagnostics/devices");
        JsonElement Card(string pid) => cards.EnumerateArray().Single(c => c.GetProperty("playerId").GetString() == pid);
        string? Ip(string pid) => Card(pid).GetProperty("ip").GetString();
        string? Act(string pid) => Card(pid).GetProperty("action").GetString();

        Assert.Equal("127.0.0.1", Ip("web-phone1"));   // the sign-in was just used from this test's loopback address, which is now its last IP
        Assert.Equal("revoke", Act("web-phone1")); Assert.Equal(phoneTokId, Card("web-phone1").GetProperty("tokenId").GetInt64());
        Assert.Equal("192.168.1.61", Ip("airplay:AP1")); Assert.Equal("forget", Act("airplay:AP1"));   // ::ffff: mapped address shown as plain IPv4
        Assert.Equal("192.168.1.72", Ip("cast:CA1")); Assert.Equal("forget", Act("cast:CA1"));
        Assert.Equal("192.168.1.80", Ip("dlna:DL1")); Assert.Equal("forget", Act("dlna:DL1"));
        Assert.Equal("127.0.0.1", Ip("pi-1")); Assert.Equal("revoke", Act("pi-1"));
        Assert.Null(Ip("pi-2")); Assert.Equal("forget", Act("pi-2"));
        _ = playerTok;
    }
}
