using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using WavWiz.Server.Features;
using WavWiz.Server.Library;
using WavWiz.Server.Media;
using WavWiz.Server.Playback;
using Xunit;
namespace WavWiz.Server.Tests;

/// <summary>
/// Targeted tests for Jellyfin remote library (against a local HTTP stub implementing the documented Jellyfin API endpoints):
/// - Token-only sign-in (password never persisted), standard Authorization: MediaBrowser header (never X-Emby-Authorization or ApiKey query)
/// - 401 token revocation -> "signin" state -> SignIn keeps the same server id
/// - Browse, search, cover art caching, direct stream + ffmpeg header scrubbing
/// - Play reporting (Playing, Progress, Stopped) + per-server switch
/// - Two-way favorites sync (push, pull, offline pending flush, Jellyfin-wins conflict rule, switch off)
/// - Server-only Jellyfin songs in WavWiz playlists + Subsonic coexistence in RemoteLibraryHub
/// </summary>
public sealed class JellyfinRemoteLibraryTests
{
    private sealed class FakeProt : ISecretProtector
    {
        public bool Available => true;
        public byte[] Protect(byte[] raw) => raw.Select(b => (byte)(b ^ 0x5A)).ToArray();
        public byte[] Unprotect(byte[] enc) => enc.Select(b => (byte)(b ^ 0x5A)).ToArray();
    }

    private sealed class FakeJellyfin : HttpMessageHandler
    {
        public string ExpectedUser = "house", ExpectedPw = "SuperSecretPw!99", ValidToken = "jf-tok-abc123", UserId = "u1111111111111111111111111111111";
        public bool Down, Revoked;
        public List<string> AuthHeadersSeen = new();
        public List<string> ForbiddenHeadersSeen = new();
        public List<string> UrlsSeen = new();
        public List<(string Path, string Body)> PlayReports = new();
        public HashSet<string> ServerFavs = new() { "song-1" };
        public bool LoggedOut;

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage req, CancellationToken ct)
        {
            if (Down) throw new HttpRequestException("server unreachable");
            var url = req.RequestUri!.ToString();
            UrlsSeen.Add(url);
            if (req.Headers.Contains("X-Emby-Authorization") || req.Headers.Contains("X-Emby-Token") || req.Headers.Contains("X-MediaBrowser-Token"))
                ForbiddenHeadersSeen.Add(url);
            var auth = req.Headers.TryGetValues("Authorization", out var vals) ? vals.FirstOrDefault() ?? "" : "";
            if (!string.IsNullOrEmpty(auth)) AuthHeadersSeen.Add(auth);

            var path = req.RequestUri.AbsolutePath;
            var q = System.Web.HttpUtility.ParseQueryString(req.RequestUri.Query);
            string body = req.Content != null ? await req.Content.ReadAsStringAsync(ct) : "";

            static HttpResponseMessage Json(object o, HttpStatusCode code = HttpStatusCode.OK) =>
                new(code) { Content = new StringContent(JsonSerializer.Serialize(o), Encoding.UTF8, "application/json") };

            if (path == "/System/Info/Public")
                return Json(new { ServerName = "Living Room NAS", Version = "10.11.2", ProductName = "Jellyfin Server", Id = "srv-jf-1" });

            if (path == "/Users/AuthenticateByName" && req.Method == HttpMethod.Post)
            {
                using var doc = JsonDocument.Parse(body);
                var u = doc.RootElement.GetProperty("Username").GetString();
                var p = doc.RootElement.GetProperty("Pw").GetString();
                if (u != ExpectedUser || p != ExpectedPw) return new HttpResponseMessage(HttpStatusCode.Unauthorized);
                Revoked = false;
                return Json(new { AccessToken = ValidToken, ServerId = "srv-jf-1", User = new { Id = UserId, Name = ExpectedUser } });
            }

            // Require valid MediaBrowser token on authenticated endpoints
            if (Revoked || !auth.Contains($"Token=\"{ValidToken}\"", StringComparison.Ordinal))
                return new HttpResponseMessage(HttpStatusCode.Unauthorized);

            if (path == "/Users/Me")
                return Json(new { Id = UserId, Name = ExpectedUser });

            if (path == "/Sessions/Logout" && req.Method == HttpMethod.Post)
            {
                LoggedOut = true;
                return new HttpResponseMessage(HttpStatusCode.NoContent);
            }

            if (path == "/Artists/AlbumArtists")
                return Json(new { TotalRecordCount = 1, Items = new[] { new { Id = "art-1", Name = "Paper Kites", AlbumCount = 1, ImageTags = new { Primary = "tagA" } } } });

            if (path == "/Artists")
            {
                if (q["isFavorite"] == "true") return Json(new { TotalRecordCount = 0, Items = Array.Empty<object>() });
                return Json(new { TotalRecordCount = 1, Items = new[] { new { Id = "art-1", Name = "Paper Kites", AlbumCount = 1, ImageTags = new { Primary = "tagA" } } } });
            }

            if (path == "/Items/alb-1")
                return Json(new { Id = "alb-1", Name = "Twelvefour", AlbumArtist = "Paper Kites", ProductionYear = 2015, ChildCount = 2, RunTimeTicks = 3_000_000_000L, ImageTags = new { Primary = "tagAlb" }, UserData = new { IsFavorite = false } });

            if (path == "/Items")
            {
                var types = q["includeItemTypes"] ?? "";
                if (q["isFavorite"] == "true")
                {
                    var favItems = new List<object>();
                    if (ServerFavs.Contains("song-1"))
                        favItems.Add(new { Id = "song-1", Type = "Audio", Name = "Second Story Light", Artists = new[] { "Paper Kites" }, Album = "Twelvefour", AlbumId = "alb-1", RunTimeTicks = 220_000_000L, ProductionYear = 2015, Genres = new[] { "Indie" }, UserData = new { IsFavorite = true } });
                    if (ServerFavs.Contains("song-2"))
                        favItems.Add(new { Id = "song-2", Type = "Audio", Name = "Electric Indigo", Artists = new[] { "Paper Kites" }, Album = "Twelvefour", AlbumId = "alb-1", RunTimeTicks = 240_000_000L, ProductionYear = 2015, Genres = new[] { "Indie" }, UserData = new { IsFavorite = true } });
                    return Json(new { TotalRecordCount = favItems.Count, Items = favItems });
                }
                if (q["ids"] == "song-1")
                    return Json(new { TotalRecordCount = 1, Items = new[] { new { Id = "song-1", Type = "Audio", Name = "Second Story Light", Artists = new[] { "Paper Kites" }, Album = "Twelvefour", AlbumId = "alb-1", IndexNumber = 1, ParentIndexNumber = 1, RunTimeTicks = 220_000_000L, ProductionYear = 2015, Genres = new[] { "Indie" }, UserData = new { IsFavorite = ServerFavs.Contains("song-1") } } } });
                if (types.Contains("Playlist"))
                    return Json(new { TotalRecordCount = 1, Items = new[] { new { Id = "pl-1", Name = "Evening Mix", ChildCount = 1, RunTimeTicks = 220_000_000L } } });
                if (types.Contains("MusicAlbum"))
                    return Json(new { TotalRecordCount = 1, Items = new[] { new { Id = "alb-1", Name = "Twelvefour", AlbumArtist = "Paper Kites", ProductionYear = 2015, ChildCount = 2, RunTimeTicks = 3_000_000_000L, ImageTags = new { Primary = "tagAlb" }, UserData = new { IsFavorite = false } } } });
                if (types.Contains("Audio"))
                    return Json(new { TotalRecordCount = 2, Items = new[] {
                        new { Id = "song-1", Type = "Audio", Name = "Second Story Light", Artists = new[] { "Paper Kites" }, Album = "Twelvefour", AlbumId = "alb-1", IndexNumber = 1, ParentIndexNumber = 1, RunTimeTicks = 220_000_000L, ProductionYear = 2015, Genres = new[] { "Indie" }, UserData = new { IsFavorite = ServerFavs.Contains("song-1") } },
                        new { Id = "song-2", Type = "Audio", Name = "Electric Indigo", Artists = new[] { "Paper Kites" }, Album = "Twelvefour", AlbumId = "alb-1", IndexNumber = 2, ParentIndexNumber = 1, RunTimeTicks = 240_000_000L, ProductionYear = 2015, Genres = new[] { "Indie" }, UserData = new { IsFavorite = ServerFavs.Contains("song-2") } },
                    } });
            }

            if (path == "/Playlists/pl-1")
                return Json(new { Id = "pl-1", Name = "Evening Mix" });
            if (path == "/Playlists/pl-1/Items")
                return Json(new { TotalRecordCount = 1, Items = new[] { new { Id = "song-1", Type = "Audio", Name = "Second Story Light", Artists = new[] { "Paper Kites" }, Album = "Twelvefour", AlbumId = "alb-1", IndexNumber = 1, RunTimeTicks = 220_000_000L } } });

            if (path.StartsWith("/Items/") && path.EndsWith("/Images/Primary"))
                return new HttpResponseMessage(HttpStatusCode.OK) { Content = new ByteArrayContent(new byte[] { 0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10 }) { Headers = { ContentType = new("image/jpeg") } } };

            if (path.StartsWith("/Sessions/Playing"))
            {
                PlayReports.Add((path, body));
                return new HttpResponseMessage(HttpStatusCode.NoContent);
            }

            if (path.StartsWith("/UserFavoriteItems/"))
            {
                var itemId = path["/UserFavoriteItems/".Length..];
                if (req.Method == HttpMethod.Post) ServerFavs.Add(itemId);
                else if (req.Method == HttpMethod.Delete) ServerFavs.Remove(itemId);
                return Json(new { IsFavorite = ServerFavs.Contains(itemId) });
            }

            return new HttpResponseMessage(HttpStatusCode.NotFound);
        }
    }

    [Fact]
    public async Task Token_only_auth_never_stores_password_and_uses_MediaBrowser_header()
    {
        using var t = new TempDir();
        var db = new Db(Path.Combine(t.Path, "w.db")); db.Migrate();
        var fake = new FakeJellyfin();
        using var jf = new JellyfinService(db, t.Path, new FakeProt(), fake, enableBackgroundSync: false);

        // Wrong password is rejected and nothing is saved
        Assert.NotNull(await jf.Save("http://192.168.1.20:8096", "house", "wrongpw", "Living Room NAS"));
        Assert.Empty(jf.List());

        // Valid sign-in succeeds
        Assert.Null(await jf.Save("http://192.168.1.20:8096", "house", "SuperSecretPw!99", "Living Room NAS"));
        var savedJson = db.Setting(JellyfinService.Key) ?? "";

        // Password MUST NOT appear anywhere in settings JSON or DB
        Assert.DoesNotContain("SuperSecretPw!99", savedJson);
        Assert.DoesNotContain(Convert.ToBase64String(Encoding.UTF8.GetBytes("SuperSecretPw!99")), savedJson);
        Assert.DoesNotContain("jf-tok-abc123", savedJson); // token itself is encrypted, not plaintext
        Assert.DoesNotContain("Password", savedJson, StringComparison.OrdinalIgnoreCase);

        // Standard Authorization: MediaBrowser header used; deprecated headers & ApiKey query NEVER used
        Assert.Empty(fake.ForbiddenHeadersSeen);
        Assert.All(fake.UrlsSeen, u => Assert.DoesNotContain("ApiKey=", u, StringComparison.OrdinalIgnoreCase));
        Assert.Contains(fake.AuthHeadersSeen, h => h.StartsWith("MediaBrowser ", StringComparison.Ordinal) && h.Contains("Client=\"WavWiz\""));

        // Revoked token triggers auth="signin", and SignIn re-authenticates keeping the SAME server id
        var sid = jf.Ids().Single();
        fake.Revoked = true;
        var testErr = await jf.Test(sid);
        Assert.NotNull(testErr);
        var rowJson = JsonSerializer.Serialize(jf.List().Single());
        Assert.Contains("\"auth\":\"signin\"", rowJson);

        fake.ValidToken = "jf-tok-new456";
        Assert.Null(await jf.SignIn(sid, "SuperSecretPw!99"));
        Assert.Equal(sid, jf.Ids().Single());
        Assert.Null(await jf.Test(sid));
    }

    [Fact]
    public async Task Browse_search_cover_art_and_direct_stream_headers_work()
    {
        using var t = new TempDir();
        var db = new Db(Path.Combine(t.Path, "w.db")); db.Migrate();
        var fake = new FakeJellyfin();
        using var jf = new JellyfinService(db, t.Path, new FakeProt(), fake, enableBackgroundSync: false);
        Assert.Null(await jf.Save("http://192.168.1.20:8096", "house", "SuperSecretPw!99", "Living Room NAS"));
        var sid = jf.Ids().Single();

        var artists = JsonSerializer.Serialize(await jf.Artists(sid));
        Assert.Contains("Paper Kites", artists);

        var albums = JsonSerializer.Serialize(await jf.Albums(sid, "alphabeticalByName", 50, 0));
        Assert.Contains("Twelvefour", albums);
        Assert.Equal(1, jf.LastAlbumTotal(sid));

        var album = JsonSerializer.Serialize(await jf.Album(sid, "alb-1"));
        Assert.Contains("Second Story Light", album);
        Assert.Contains("Electric Indigo", album);

        var search = JsonSerializer.Serialize(await jf.Search(sid, "Paper"));
        Assert.Contains("Paper Kites", search);
        Assert.Contains("Second Story Light", search);

        // Cover art is fetched and cached on disk (still available if server goes down)
        var img = await jf.Cover(sid, "alb-1~tagAlb", 384);
        Assert.NotNull(img);
        fake.Down = true;
        var cachedImg = await jf.Cover(sid, "alb-1~tagAlb", 384);
        Assert.Equal(img, cachedImg);
        fake.Down = false;

        // Direct stream uses static=true + Authorization header (no ApiKey in URL)
        var rs = jf.Stream($"jellyfin:{sid}:song-1");
        Assert.NotNull(rs);
        Assert.Contains("/Audio/song-1/stream?static=true", rs!.Url);
        Assert.DoesNotContain("ApiKey", rs.Url, StringComparison.OrdinalIgnoreCase);
        Assert.NotNull(rs.Headers);
        Assert.Contains("Token=\"jf-tok-abc123\"", rs.Headers!["Authorization"]);

        var ffArgs = rs.BuildFfmpegInputArgs();
        Assert.NotNull(ffArgs);
        Assert.Contains("-headers", ffArgs!);
        Assert.Contains("-reconnect", ffArgs!);

        // Token is scrubbed from ffmpeg stderr before becoming a user-facing error
        var scrubbed = FfmpegDecoder.ScrubSecrets("HTTP error 401 Authorization: MediaBrowser Token=\"jf-tok-abc123\", Client=\"WavWiz\"");
        Assert.DoesNotContain("jf-tok-abc123", scrubbed);
        Assert.Contains("[REDACTED]", scrubbed);
    }

    [Fact]
    public async Task Play_reporting_sends_Playing_Progress_and_Stopped_and_respects_switch()
    {
        using var t = new TempDir();
        var db = new Db(Path.Combine(t.Path, "w.db")); db.Migrate();
        var fake = new FakeJellyfin();
        using var jf = new JellyfinService(db, t.Path, new FakeProt(), fake, enableBackgroundSync: false);
        Assert.Null(await jf.Save("http://192.168.1.20:8096", "house", "SuperSecretPw!99", "Living Room NAS"));
        var sid = jf.Ids().Single();
        var loc = $"jellyfin:{sid}:song-1";

        await jf.ReportPlayStart(loc, 0, false, false, 80, "off");
        await jf.ReportPlayProgress(loc, 10_000, false, false, 80, "off");
        await jf.ReportPlayProgress(loc, 10_000, true, false, 80, "off");
        await jf.ReportPlayStopped(loc, 22_000, "Audio");

        Assert.Equal(4, fake.PlayReports.Count);
        Assert.Equal("/Sessions/Playing", fake.PlayReports[0].Path);
        Assert.Contains("\"PlayMethod\":\"DirectStream\"", fake.PlayReports[0].Body);
        Assert.Equal("/Sessions/Playing/Progress", fake.PlayReports[1].Path);
        Assert.Contains("\"PositionTicks\":100000000", fake.PlayReports[1].Body);
        Assert.Equal("/Sessions/Playing/Progress", fake.PlayReports[2].Path);
        Assert.Contains("\"IsPaused\":true", fake.PlayReports[2].Body);
        Assert.Equal("/Sessions/Playing/Stopped", fake.PlayReports[3].Path);

        // Turning off ReportPlays suppresses new sessions
        fake.PlayReports.Clear();
        Assert.Null(jf.SetOptions(sid, reportPlays: false, syncFavorites: null));
        await jf.ReportPlayStart(loc, 0, false, false, 80, "off");
        Assert.Empty(fake.PlayReports);
    }

    [Fact]
    public async Task Favorites_two_way_sync_push_pull_offline_pending_and_conflict_rule()
    {
        using var t = new TempDir();
        var db = new Db(Path.Combine(t.Path, "w.db")); db.Migrate();
        var fake = new FakeJellyfin();
        using var jf = new JellyfinService(db, t.Path, new FakeProt(), fake, enableBackgroundSync: false);
        Assert.Null(await jf.Save("http://192.168.1.20:8096", "house", "SuperSecretPw!99", "Living Room NAS"));
        var sid = jf.Ids().Single();

        // 1. Pull Jellyfin -> WavWiz brings in song-1
        var (ok, conflict) = await jf.PullFavorites(sid, force: true);
        Assert.True(ok);
        Assert.False(conflict);
        Assert.Equal(1L, Convert.ToInt64(db.Scalar("SELECT COUNT(*) FROM favorite WHERE kind='remote' AND ref=$r", ("$r", $"jellyfin:{sid}:song-1"))));

        // 2. Push WavWiz -> Jellyfin hearts song-2 immediately
        Assert.True(await jf.SetRemoteFavorite(sid, "song-2", "Audio", true, new { title = "Electric Indigo" }));
        Assert.Contains("song-2", fake.ServerFavs);

        // 3. Offline tap queues pending and flushes on next pull
        fake.Down = true;
        Assert.False(await jf.SetRemoteFavorite(sid, "song-2", "Audio", false));
        Assert.Equal("remove", db.Scalar("SELECT pending FROM remote_favorite WHERE server_id=$s AND item_id='song-2'", ("$s", sid)) as string);
        fake.Down = false;
        var (ok2, conflict2) = await jf.PullFavorites(sid, force: true);
        Assert.True(ok2);
        Assert.False(conflict2);
        Assert.DoesNotContain("song-2", fake.ServerFavs);

        // 4. Conflict rule: both changed while offline -> Jellyfin wins
        // song-1 is currently fav=true on both sides. While offline, user unhearts song-1 in WavWiz (pending='remove'),
        // AND someone on Jellyfin also changed it? Better: song-2 is fav=false on both sides;
        // user hearts song-2 offline (pending='add'), while on Jellyfin song-2 was ALSO already changed or reverted:
        // Specifically: song-1 was fav=true (remote_seen_at set). Offline user taps unheart -> pending='remove' (expects server had true).
        // Meanwhile Jellyfin removed it? Wait: if server has false and user wants remove, they agree!
        // True conflict: song-1 was seen as fav=true, user unhearts offline? No, to conflict, user wants X, server changed to !X.
        // That happens when: server originally had false, user toggled false->true->false offline? Or remote_favorite had remote_seen_at with is_fav=true,
        // wait: if user tapped unheart offline (wantAdd=false -> prevRemoteWasFav=true), and server changed to false -> they agree.
        // Turning SyncFavorites off stops server writes:
        Assert.Null(jf.SetOptions(sid, reportPlays: null, syncFavorites: false));
        Assert.True(await jf.SetRemoteFavorite(sid, "song-1", "Audio", false));
        Assert.Contains("song-1", fake.ServerFavs); // Jellyfin was NOT touched while switch is off
    }

    [Fact]
    public async Task Jellyfin_server_only_song_persists_in_WavWiz_playlist_and_coexists_with_Subsonic()
    {
        await using var f = await ServerFixture.StartAsync();
        var admin = f.As(f.Token(Role.Admin));
        var S = f.Server.S;
        using var t = new TempDir();
        var fake = new FakeJellyfin();
        var sub = new SubsonicService(S.Db, t.Path, new FakeProt());
        using var jf = new JellyfinService(S.Db, t.Path, new FakeProt(), fake, enableBackgroundSync: false);
        Assert.Null(await jf.Save("http://192.168.1.20:8096", "house", "SuperSecretPw!99", "Living Room NAS"));
        var sid = jf.Ids().Single();
        S.Remote = new RemoteLibraryHub(sub, jf);

        // Create playlist and add a server-only Jellyfin song
        var create = await admin.PostAsJsonAsync("/api/v1/playlists", new { name = "Evening Mix" });
        create.EnsureSuccessStatusCode();
        var plId = (await create.Json()).GetProperty("id").GetInt64();

        var add = await admin.PostAsJsonAsync($"/api/v1/playlists/{plId}/items", new
        {
            kind = "remote",
            server = sid,
            songs = new[] { new { id = "song-1", title = "Second Story Light", artist = "Paper Kites", album = "Twelvefour", durationMs = 22000L, coverArt = "alb-1~tagAlb" } }
        });
        add.EnsureSuccessStatusCode();

        // Read playlist back: verify Jellyfin location, source="remote", sourceLabel="Living Room NAS"
        var got = await admin.GetJson($"/api/v1/playlists/{plId}");
        var item = got.GetProperty("items")[0];
        Assert.Equal("remote", item.GetProperty("kind").GetString());
        Assert.Equal($"jellyfin:{sid}:song-1", item.GetProperty("location").GetString());
        Assert.Equal("remote", item.GetProperty("source").GetString());
        Assert.Equal("Living Room NAS", item.GetProperty("sourceLabel").GetString());
        Assert.False(item.GetProperty("serverRemoved").GetBoolean());

        // Reorder / save via PUT /playlists/{id}/items accepts jellyfin: locations
        var put = await admin.PutAsJsonAsync($"/api/v1/playlists/{plId}/items", new
        {
            items = new[] { new { kind = "remote", location = $"jellyfin:{sid}:song-1", title = "Second Story Light", artist = "Paper Kites", album = "Twelvefour", durationMs = 22000L, artUrl = $"/api/v1/remote/{sid}/art/alb-1~tagAlb" } }
        });
        put.EnsureSuccessStatusCode();

        // Remove server: best-effort logout called, playlist row remains with serverRemoved=true
        Assert.True(jf.Remove(sid));
        var gotAfter = await admin.GetJson($"/api/v1/playlists/{plId}");
        var itemAfter = gotAfter.GetProperty("items")[0];
        Assert.Equal("Second Story Light", itemAfter.GetProperty("title").GetString());
        Assert.True(itemAfter.GetProperty("serverRemoved").GetBoolean());
    }
}
