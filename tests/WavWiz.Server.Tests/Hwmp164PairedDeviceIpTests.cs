using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using WavWiz.Server;
using Xunit;
namespace WavWiz.Server.Tests;

/// <summary>HWMP-164: Settings > This server > Users > Paired devices & tokens shows the last IP each device was used from.</summary>
public class Hwmp164PairedDeviceIpTests
{
    private static string? Ip(Db db, string name) => db.Scalar("SELECT last_ip FROM api_token WHERE name=$n", ("$n", name)) as string;

    [Fact]
    public void Client_addresses_are_normalized()
    {
        Assert.Equal("192.168.1.5", AuthService.ClientIp(IPAddress.Parse("::ffff:192.168.1.5")));
        Assert.Equal("192.168.1.5", AuthService.ClientIp(IPAddress.Parse("192.168.1.5")));
        Assert.Equal("127.0.0.1", AuthService.ClientIp(IPAddress.Loopback));
        Assert.Equal("127.0.0.1", AuthService.ClientIp(IPAddress.IPv6Loopback));
        Assert.Equal("100.69.42.35", AuthService.ClientIp(IPAddress.Parse("100.69.42.35")));
        Assert.Equal("fd00::5", AuthService.ClientIp(IPAddress.Parse("fd00::5")));
        Assert.Null(AuthService.ClientIp(null));
    }

    [Fact]
    public void Validate_remembers_the_last_ip_and_an_older_database_upgrades_with_no_ip_yet()
    {
        var dir = Path.Combine(Path.GetTempPath(), "wwip-" + Guid.NewGuid().ToString("N")); Directory.CreateDirectory(dir);
        var path = Path.Combine(dir, "w.db");
        // a v16 (0.1.16) database with a paired phone
        var v16 = new Db(path); using (var c = v16.Open()) for (int v = 0; v < 16; v++) Db.Exec(c, Db.Migrations[v] + $"\nPRAGMA user_version={v + 1};");
        string tok = "old-phone-token-0123456789";
        using (var c = v16.Open()) Db.Exec(c, $"INSERT INTO api_token(name,role,token_hash,created_at) VALUES('iPhone (Safari)','admin','{AuthService.Hash(tok)}','2026-12-23')");
        var db = new Db(path); db.Migrate();
        Assert.Equal(18, db.Version()); Assert.True(File.Exists(path + ".bak-v16"));   // HWMP-180: v18 adds radio station play stats
        Assert.Null(Ip(db, "iPhone (Safari)"));                       // paired before the update: nothing recorded yet
        var a = new AuthService(db);
        Assert.NotNull(a.Validate(tok));                              // a caller that passes no address changes nothing
        Assert.Null(Ip(db, "iPhone (Safari)"));
        Assert.NotNull(a.Validate(tok, IPAddress.Parse("::ffff:192.168.1.23")));
        Assert.Equal("192.168.1.23", Ip(db, "iPhone (Safari)"));
        Assert.NotNull(a.Validate(tok, IPAddress.Parse("100.69.42.9")));   // same phone over Tailscale: the last address wins
        Assert.Equal("100.69.42.9", Ip(db, "iPhone (Safari)"));
        Assert.Null(a.Validate("not-a-real-token", IPAddress.Parse("10.0.0.1")));
        Assert.Equal("100.69.42.9", Ip(db, "iPhone (Safari)"));
        try { Directory.Delete(dir, true); } catch { }
    }

    [Fact]
    public async Task Users_list_returns_the_ip_of_the_signed_in_browser()
    {
        await using var f = await ServerFixture.StartAsync();
        await f.SetupAdmin("owner-password-1");
        var picker = await f.Http.GetFromJsonAsync<JsonElement>("/api/v1/users/picker");
        long owner = picker.EnumerateArray().First(u => u.GetProperty("owner").GetBoolean()).GetProperty("id").GetInt64();
        var login = await f.Http.PostAsJsonAsync("/api/v1/auth/user-login", new { userId = owner, secret = "owner-password-1", device = "iPhone (Safari)", wantToken = true });
        login.EnsureSuccessStatusCode();
        var token = (await login.Json()).GetProperty("token").GetString()!;
        var admin = f.As(token);
        var before = await admin.GetFromJsonAsync<JsonElement>("/api/v1/users");
        var users = await admin.GetFromJsonAsync<JsonElement>("/api/v1/users");
        var toks = users.EnumerateArray().SelectMany(u => u.GetProperty("tokens").EnumerateArray()).Where(t => t.GetProperty("name").GetString() == "iPhone (Safari)").ToList();
        Assert.NotEmpty(toks);
        foreach (var t in toks) Assert.Equal("127.0.0.1", t.GetProperty("lastIp").GetString());
        _ = before;
    }
}
