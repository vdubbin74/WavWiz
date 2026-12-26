using WavWiz.Server;
using Xunit;
namespace WavWiz.Server.Tests;

/// <summary>Premium r5: user accounts (DB v16 from v15, Admin / User roles, PIN or password, zone limits, removal signs devices out).</summary>
public class PremiumUserAccountsTests
{
    private static (AuthService A, Db D, string Dir) Fresh(bool withPassword = true)
    {
        var dir = Path.Combine(Path.GetTempPath(), "wwusers-" + Guid.NewGuid().ToString("N")); Directory.CreateDirectory(dir);
        var db = new Db(Path.Combine(dir, "w.db")); db.Migrate(); var a = new AuthService(db);
        if (withPassword) Assert.Null(a.SetPassword("owner-password-1"));
        return (a, db, dir);
    }

    [Fact]
    public void Migrates_a_v15_database_and_keeps_old_tokens_and_the_admin_password()
    {
        var dir = Path.Combine(Path.GetTempPath(), "wwusers-" + Guid.NewGuid().ToString("N")); Directory.CreateDirectory(dir);
        var path = Path.Combine(dir, "w.db");
        var v15 = new Db(path); using (var c = v15.Open()) for (int v = 0; v < 15; v++) Db.Exec(c, Db.Migrations[v] + $"\nPRAGMA user_version={v + 1};");
        Assert.Equal(15, v15.Version());
        var old = new AuthService(v15);
        v15.SetSetting("admin.password", System.Text.Json.JsonSerializer.Serialize(AuthService.HashPassword("classic-password")));
        string paired;
        using (var c = v15.Open()) { paired = "legacy-token-value-123"; Db.Exec(c, $"INSERT INTO api_token(name,role,token_hash,created_at) VALUES('Phone','control','{AuthService.Hash(paired)}','2026-01-01')"); }
        var db = new Db(path); db.Migrate();
        Assert.Equal(Db.Migrations.Length, db.Version()); Assert.Equal(18, db.Version());   // HWMP-164: v17 adds api_token.last_ip; HWMP-180: v18 adds radio_station play_count / last_played_at
        Assert.True(File.Exists(path + ".bak-v15"));
        var a = new AuthService(db);
        var users = a.Users(); Assert.Single(users); Assert.True(users[0].Owner); Assert.Equal("admin", users[0].Role);
        Assert.NotNull(a.CheckUser(users[0].Id, "classic-password"));      // the owner signs in with the existing admin password
        Assert.True(a.CheckPassword("classic-password"));
        var who = a.Validate(paired); Assert.NotNull(who); Assert.Equal(Role.Control, who!.Role); Assert.Null(who.UserId);
    }

    [Fact]
    public void A_password_sign_in_belongs_to_the_owner_account()
    {
        var (a, _, _) = Fresh();
        var who = a.Validate(a.CreateOwnerToken("Browser on server PC"))!;
        Assert.Equal(Role.Admin, who.Role); Assert.Equal(a.Users().Single(u => u.Owner).Id, who.UserId);
    }

    [Fact]
    public void Secrets_are_a_4_to_8_digit_pin_or_an_8_character_password()
    {
        Assert.Equal("pin", AuthService.CheckSecret("1234").Kind);
        Assert.Equal("pin", AuthService.CheckSecret("12345678").Kind);
        Assert.Equal("password", AuthService.CheckSecret("123456789").Kind);
        Assert.Equal("password", AuthService.CheckSecret("long enough").Kind);
        Assert.NotNull(AuthService.CheckSecret("123").Error);
        Assert.NotNull(AuthService.CheckSecret("short").Error);
    }

    [Fact]
    public void User_role_is_control_and_follows_role_changes_and_removal()
    {
        var (a, _, _) = Fresh();
        var (amy, err) = a.AddUser("Amy", "user", "2468", new long[] { 2 }); Assert.Null(err);
        Assert.Null(a.CheckUser(amy!.Id, "1111"));
        var u = a.CheckUser(amy.Id, "2468"); Assert.NotNull(u);
        var tok = a.CreateUserToken(u!, "Amy's iPhone");
        var who = a.Validate(tok)!; Assert.Equal(Role.Control, who.Role); Assert.Equal(amy.Id, who.UserId); Assert.Equal(new long[] { 2 }, who.Zones);
        Assert.False(AuthService.Allows(who.Role, Role.Admin));
        Assert.Null(a.UpdateUser(amy.Id, null, "admin", null, Array.Empty<long>()));
        Assert.Equal(Role.Admin, a.Validate(tok)!.Role);
        Assert.Null(a.RemoveUser(amy.Id, out var revoked)); Assert.Single(revoked);
        Assert.Null(a.Validate(tok));
        Assert.Null(a.CheckUser(amy.Id, "2468"));
    }

    [Fact]
    public void The_last_admin_cannot_be_removed_or_demoted_and_names_are_unique()
    {
        var (a, _, _) = Fresh();
        var owner = a.Users().Single();
        Assert.NotNull(a.RemoveUser(owner.Id, out _));
        Assert.NotNull(a.UpdateUser(owner.Id, null, "user", null, null));
        Assert.NotNull(a.AddUser("admin", "user", "1234", null).Error);     // "Admin" already taken (case-insensitive)
        Assert.Null(a.AddUser("Trevor", "admin", "a long password", null).Error);
        Assert.Null(a.RemoveUser(owner.Id, out _));                          // fine once another admin exists
    }

    [Fact]
    public void Owner_password_and_admin_password_stay_in_step_but_a_pin_never_opens_admin_mode()
    {
        var (a, _, _) = Fresh();
        var owner = a.Users().Single();
        Assert.Null(a.SetUserSecret(owner.Id, "brand-new-pass"));
        Assert.True(a.CheckPassword("brand-new-pass"));
        Assert.Null(a.SetPassword("changed-the-classic-way"));
        Assert.NotNull(a.CheckUser(owner.Id, "changed-the-classic-way"));
        var (amy, _) = a.AddUser("Amy", "admin", "9876", null);
        Assert.False(a.CheckPassword("9876"));
        Assert.NotNull(a.CheckUser(amy!.Id, "9876"));
    }

    [Fact]
    public void Zone_limit_allows_only_the_picked_zones_and_never_the_house_group()
    {
        var limited = new AuthInfo(Role.Control, "Amy", 1, null, UserId: 2, Zones: new long[] { 2, 3 });
        Assert.True(AuthService.AllowsZone(limited, "2"));
        Assert.True(AuthService.AllowsZone(limited, "g:3"));
        Assert.True(AuthService.AllowsZone(limited, "zg:2"));
        Assert.False(AuthService.AllowsZone(limited, "1"));
        Assert.False(AuthService.AllowsZone(limited, null));
        Assert.True(AuthService.AllowsZone(limited with { Zones = null }, "1"));
        Assert.True(AuthService.AllowsZone(limited with { Role = Role.Admin }, "1"));
        Assert.True(AuthService.AllowsZone(null, "1"));
    }
}
