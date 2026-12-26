using System.Text.Json;
namespace WavWiz.Server;

/// <summary>Premium 0.1.0 r5: real, separate user accounts (Admin / User). Guests never need an account (Jukebox only).
/// Stored in app_user (DB v16). A user signs in with a password (8+ characters) or a 4-8 digit PIN; the session token carries user_id,
/// and its role is read from the user on every request, so a role change or removal applies at once.
/// The owner (the first admin, created from the existing admin password) keeps admin.password in step, so the classic
/// "Sign in as admin" and Reset on this PC keep working and a regular WavWiz opening this database sees nothing new it must understand.</summary>
public sealed record AppUser(long Id, string Name, string Role, string Kind, long[] Zones, bool Owner, string CreatedAt);

public sealed partial class AuthService
{
    public static readonly string[] UserColors = { "", "b", "c", "d" };

    /// <summary>Validates a new secret: a 4-8 digit PIN or a password of at least 8 characters. Returns the kind or an error.</summary>
    public static (string? Kind, string? Error) CheckSecret(string? secret)
    {
        secret ??= "";
        if (secret.Length is >= 4 and <= 8 && secret.All(char.IsAsciiDigit)) return ("pin", null);
        if (secret.Length >= 8) return ("password", null);
        return (null, "Use a 4–8 digit PIN or a password of at least 8 characters.");
    }

    /// <summary>Creates the owner account from the existing admin password the first time accounts are looked at (migration from v15).</summary>
    public void EnsureOwner()
    {
        if (Convert.ToInt32(_db.Scalar("SELECT COUNT(*) FROM app_user")) > 0) return;
        var json = _db.Setting("admin.password"); if (json == null) return;
        var hash = JsonSerializer.Deserialize<string>(json)!;
        _db.Exec("INSERT INTO app_user(name,role,secret_hash,secret_kind,zones_json,owner,created_at) VALUES('Admin','admin',$h,'password','[]',1,$t)",
            ("$h", hash), ("$t", _now().ToString("O")));
    }

    private static long[] ParseZones(string? json)
    {
        if (string.IsNullOrWhiteSpace(json)) return Array.Empty<long>();
        try { return JsonSerializer.Deserialize<long[]>(json) ?? Array.Empty<long>(); } catch { return Array.Empty<long>(); }
    }

    public List<AppUser> Users()
    {
        EnsureOwner();
        return _db.Query("SELECT id,name,role,secret_kind,zones_json,owner,created_at FROM app_user WHERE removed=0 ORDER BY owner DESC, id",
            r => new AppUser(r.GetInt64(0), r.GetString(1), r.GetString(2), r.IsDBNull(3) ? "password" : r.GetString(3), ParseZones(r.IsDBNull(4) ? null : r.GetString(4)), r.GetInt32(5) != 0, r.IsDBNull(6) ? "" : r.GetString(6)));
    }

    public AppUser? User(long id) => Users().FirstOrDefault(u => u.Id == id);

    private int AdminCount() => Convert.ToInt32(_db.Scalar("SELECT COUNT(*) FROM app_user WHERE removed=0 AND role='admin'"));

    private string? CheckName(string? name, long exceptId)
    {
        name = (name ?? "").Trim();
        if (name.Length is 0 or > 40) return "The name must be 1–40 characters.";
        if (Convert.ToInt32(_db.Scalar("SELECT COUNT(*) FROM app_user WHERE removed=0 AND id<>$i AND name=$n COLLATE NOCASE", ("$i", exceptId), ("$n", name))) > 0) return "Someone already has that name.";
        return null;
    }

    private static string NormRole(string? role) => (role ?? "").Trim().ToLowerInvariant() is "admin" ? "admin" : "user";

    public (AppUser? User, string? Error) AddUser(string? name, string? role, string? secret, IEnumerable<long>? zones)
    {
        EnsureOwner();
        if (CheckName(name, 0) is { } e1) return (null, e1);
        var (kind, e2) = CheckSecret(secret); if (e2 != null) return (null, e2);
        _db.Exec("INSERT INTO app_user(name,role,secret_hash,secret_kind,zones_json,owner,created_at) VALUES($n,$r,$h,$k,$z,0,$t)",
            ("$n", name!.Trim()), ("$r", NormRole(role)), ("$h", HashPassword(secret!)), ("$k", kind), ("$z", JsonSerializer.Serialize((zones ?? Array.Empty<long>()).Distinct().ToArray())), ("$t", _now().ToString("O")));
        var id = Convert.ToInt64(_db.Scalar("SELECT MAX(id) FROM app_user"));
        return (User(id), null);
    }

    public string? UpdateUser(long id, string? name, string? role, string? secret, IEnumerable<long>? zones)
    {
        var u = User(id); if (u == null) return "That user no longer exists.";
        if (name != null && CheckName(name, id) is { } e1) return e1;
        var r = role == null ? u.Role : NormRole(role);
        if (u.Role == "admin" && r != "admin" && AdminCount() <= 1) return "WavWiz needs at least one Admin.";
        if (!string.IsNullOrEmpty(secret)) { if (SetUserSecret(id, secret) is { } e2) return e2; }
        _db.Exec("UPDATE app_user SET name=$n, role=$r, zones_json=$z WHERE id=$i",
            ("$n", (name ?? u.Name).Trim()), ("$r", r), ("$z", JsonSerializer.Serialize((zones ?? u.Zones).Distinct().ToArray())), ("$i", id));
        return null;
    }

    /// <summary>Reset password: a new password or PIN. For the owner a password (8+) also becomes the admin password.</summary>
    public string? SetUserSecret(long id, string secret)
    {
        var u = User(id); if (u == null) return "That user no longer exists.";
        var (kind, err) = CheckSecret(secret); if (err != null) return err;
        var hash = HashPassword(secret);
        _db.Exec("UPDATE app_user SET secret_hash=$h, secret_kind=$k WHERE id=$i", ("$h", hash), ("$k", kind), ("$i", id));
        if (u.Owner && kind == "password") _db.SetSetting("admin.password", JsonSerializer.Serialize(hash));
        return null;
    }

    /// <summary>Removes a user and signs out every device and token that belongs to them.</summary>
    public string? RemoveUser(long id, out List<long> revoked)
    {
        revoked = new();
        var u = User(id); if (u == null) return "That user no longer exists.";
        if (u.Role == "admin" && AdminCount() <= 1) return "WavWiz needs at least one Admin.";
        _db.Exec("UPDATE app_user SET removed=1 WHERE id=$i", ("$i", id));
        revoked = _db.Query("SELECT id FROM api_token WHERE user_id=$i AND revoked=0", r => r.GetInt64(0), ("$i", id));
        foreach (var t in revoked) Revoke(t);
        return null;
    }

    /// <summary>"Who's listening?" sign-in. Null = wrong secret or no such user.</summary>
    public AppUser? CheckUser(long id, string? secret)
    {
        var row = _db.Query("SELECT secret_hash FROM app_user WHERE id=$i AND removed=0", r => r.IsDBNull(0) ? null : r.GetString(0), ("$i", id));
        if (row.Count != 1 || row[0] == null || string.IsNullOrEmpty(secret)) return null;
        return VerifyPassword(secret, row[0]!) ? User(id) : null;
    }

    public string CreateUserToken(AppUser u, string deviceName)
    {
        var tok = CreateToken(deviceName, u.Role == "admin" ? Role.Admin : Role.Control);
        _db.Exec("UPDATE api_token SET user_id=$u WHERE token_hash=$h", ("$u", u.Id), ("$h", Hash(tok)));
        return tok;
    }

    /// <summary>A session opened with the administrator password (first-run setup, the password sign-in, Reset on this PC) belongs to the owner account.</summary>
    public string CreateOwnerToken(string deviceName)
    {
        EnsureOwner(); var owner = Users().FirstOrDefault(u => u.Owner);
        return owner != null ? CreateUserToken(owner, deviceName) : CreateToken(deviceName, Role.Admin);
    }

    /// <summary>Puts an existing token (an API token made for someone) under a user.</summary>
    public void AssignToken(string token, long userId) => _db.Exec("UPDATE api_token SET user_id=$u WHERE token_hash=$h", ("$u", userId), ("$h", Hash(token)));

    /// <summary>Server-side zone limit for the "Can control zones" pick. Admins and accounts with no pick may control every zone.
    /// zoneRef is a group id ("3"), "g:3" or "zg:3"; null/empty = the house group, which a limited user may not drive.</summary>
    public static bool AllowsZone(AuthInfo? who, string? zoneRef)
    {
        if (who == null || who.Zones == null || who.Zones.Length == 0 || who.Role == Role.Admin || who.Role == Role.Player) return true;
        var id = ZoneIdOf(zoneRef);
        return id != null && who.Zones.Contains(id.Value);
    }

    public static long? ZoneIdOf(string? zoneRef)
    {
        if (string.IsNullOrWhiteSpace(zoneRef)) return null;
        var s = zoneRef.Trim(); var i = s.LastIndexOf(':'); if (i >= 0) s = s[(i + 1)..];
        return long.TryParse(s, out var v) ? v : null;
    }
}
