using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
namespace WavWiz.Server.Api;

/// <summary>Premium r5: user accounts (Admin / User), "Who's listening?" sign-in and per-user tokens.</summary>
public static class UsersApi
{
    private static object Row(Services s, AppUser u, int i) => new
    {
        id = u.Id, name = u.Name, role = u.Role, kind = u.Kind, zones = u.Zones, owner = u.Owner,
        initial = u.Name.Length > 0 ? char.ToUpperInvariant(u.Name[0]).ToString() : "?", color = AuthService.UserColors[i % AuthService.UserColors.Length],
    };

    public static void Map(RouteGroupBuilder g, Services s)
    {
        // picker for the sign-in screen: names only, never secrets
        g.MapGet("/users/picker", () => Results.Json(s.Auth.Users().Select((u, i) => Row(s, u, i)))).Anon();

        g.MapPost("/auth/user-login", async (HttpContext c) =>
        {
            var ip = c.Client(); if (s.Auth.IsLimited(ip)) return Ext.Bad("Too many attempts. Wait a minute and try again.", 429);
            var b = await c.Request.Body();
            var u = s.Auth.CheckUser(b.Long("userId") ?? 0, b.Str("secret"));
            if (u == null) { s.Auth.NoteFailure(ip); return Ext.Bad(b.Str("secret") is { Length: >= 4 and <= 8 } p && p.All(char.IsAsciiDigit) ? "That PIN is not right." : "That password is not right.", 401); }
            var dev = (b.Str("device") ?? "").Trim(); if (dev.Length is 0 or > 60 || Ext.IsRawDeviceName(dev)) dev = c.DeviceName();
            var tok = s.Auth.CreateUserToken(u, dev); c.SetSession(tok);
            return Results.Json(new { ok = true, user = u.Name, role = u.Role, token = b.Bool("wantToken") == true ? tok : null });
        }).Anon();

        g.MapGet("/users", () =>
        {
            var users = s.Auth.Users(); var owner = users.FirstOrDefault(u => u.Owner)?.Id;
            var toks = s.Db.Query("SELECT id,name,role,last_used_at,user_id,player_id,last_ip FROM api_token WHERE revoked=0 ORDER BY id DESC",
                r => (Id: r.GetInt64(0), Name: r.GetString(1), Role: r.GetString(2), Last: r.IsDBNull(3) ? null : r.GetString(3), User: r.IsDBNull(4) ? owner : r.GetInt64(4), Player: r.IsDBNull(5) ? null : r.GetString(5), Ip: r.IsDBNull(6) ? null : r.GetString(6)));
            return Results.Json(users.Select((u, i) =>
            {
                var mine = toks.Where(t => t.User == u.Id).ToList();
                return new
                {
                    user = Row(s, u, i), lastActive = mine.Select(t => t.Last).Where(x => x != null).OrderByDescending(x => x).FirstOrDefault(),
                    tokens = mine.Select(t => new { id = t.Id, name = t.Name, role = t.Role, lastUsedAt = t.Last, playerId = t.Player, lastIp = t.Ip }),
                };
            }));
        }).Req(Role.Admin);

        g.MapPost("/users", async (HttpContext c) =>
        {
            var b = await c.Request.Body();
            var (u, err) = s.Auth.AddUser(b.Str("name"), b.Str("role"), b.Str("secret"), b.LongList("zones"));
            if (err != null) return Ext.Bad(err);
            s.Events.Publish("users"); return Results.Json(new { ok = true, id = u!.Id });
        }).Req(Role.Admin);

        g.MapPut("/users/{id:long}", async (long id, HttpContext c) =>
        {
            var b = await c.Request.Body();
            var err = s.Auth.UpdateUser(id, b.Str("name"), b.Str("role"), b.Str("secret"), b.LongList("zones"));
            if (err != null) return Ext.Bad(err);
            s.Events.Publish("users"); return Results.Json(new { ok = true });
        }).Req(Role.Admin);

        g.MapPost("/users/{id:long}/reset-password", async (long id, HttpContext c) =>
        {
            var b = await c.Request.Body(); var err = s.Auth.SetUserSecret(id, b.Str("secret") ?? "");
            return err != null ? Ext.Bad(err) : Results.Json(new { ok = true });
        }).Req(Role.Admin);

        g.MapDelete("/users/{id:long}", (long id, HttpContext c) =>
        {
            if (c.Who()?.UserId == id) return Ext.Bad("You can't remove the account you are signed in with.", 409);
            var err = s.Auth.RemoveUser(id, out var revoked);
            if (err != null) return Ext.Bad(err, 409);
            s.Events.Publish("users"); return Results.Json(new { ok = true, revoked });
        }).Req(Role.Admin);

        // an API token that belongs to a user (Home Assistant and similar)
        g.MapPost("/users/{id:long}/tokens", async (long id, HttpContext c) =>
        {
            var u = s.Auth.User(id); if (u == null) return Ext.Bad("That user no longer exists.", 404);
            var b = await c.Request.Body(); var name = (b.Str("name") ?? "").Trim(); if (name.Length is 0 or > 60) return Ext.Bad("name must be 1-60 characters");
            var tok = s.Auth.CreateUserToken(u, name);
            return Results.Json(new { token = tok, note = "Copy it now. It cannot be shown again." });
        }).Req(Role.Admin);
    }
}
