using System.Collections.Concurrent;
using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using WavWiz.Server.Library;
using Xunit;
namespace WavWiz.Server.Tests;

public sealed class RemoteHomeShelvesTests
{
    private sealed class Prot : ISecretProtector
    {
        public bool Available => true;
        public byte[] Protect(byte[] raw) => raw.Select(b => (byte)(b ^ 0x5A)).ToArray();
        public byte[] Unprotect(byte[] enc) => Protect(enc);
    }

    private sealed class Stub : HttpMessageHandler
    {
        public bool Down, Revoked, Empty, NoResume, AlbumLevel;
        public string SubType = "navidrome";
        public ConcurrentQueue<(string Method, string Url)> Requests = new();

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage req, CancellationToken ct)
        {
            Requests.Enqueue((req.Method.Method, req.RequestUri!.ToString()));
            var host = req.RequestUri!.Host;
            var path = req.RequestUri.AbsolutePath;
            var q = System.Web.HttpUtility.ParseQueryString(req.RequestUri.Query);
            static Task<HttpResponseMessage> Json(object o, HttpStatusCode code = HttpStatusCode.OK) =>
                Task.FromResult(new HttpResponseMessage(code) { Content = new StringContent(JsonSerializer.Serialize(o), Encoding.UTF8, "application/json") });

            if (Down && host != "other.test") throw new HttpRequestException("offline");
            if (path.StartsWith("/rest/"))
            {
                object body;
                if (path.EndsWith("/ping"))
                    body = new { status = "ok", type = host == "other.test" ? "gonic" : SubType, openSubsonic = true };
                else if (path.EndsWith("/getAlbumList2"))
                {
                    var type = q["type"];
                    object[] albums = Empty || (NoResume && type == "frequent") ? Array.Empty<object>() :
                        new object[] { new { id = "sub-a", name = "Sub Album", artist = "Artist", coverArt = "cover", played = "2026-12-26T12:00:00Z", playCount = 4 } };
                    body = new { status = "ok", albumList2 = new { album = albums } };
                }
                else return Json(new { }, HttpStatusCode.NotFound);
                return Json(new Dictionary<string, object> { ["subsonic-response"] = body });
            }

            if (path == "/System/Info/Public") return Json(new { ServerName = "NAS", Version = "10.11.2", ProductName = "Jellyfin Server" });
            if (path == "/Users/AuthenticateByName") return Json(new { AccessToken = "home-test-token", User = new { Id = "user1", Name = "house" } });
            if (Revoked) return Json(new { }, HttpStatusCode.Unauthorized);
            if (path != "/Items") return Json(new { }, HttpStatusCode.NotFound);

            object Album(string id, string name, int plays = 0, string? last = null) =>
                new { Id = id, Type = "MusicAlbum", Name = name, AlbumArtist = "Artist", UserData = new { PlayCount = plays, LastPlayedDate = last } };
            object Song(string id, string album, int plays, string? last, long position = 0, bool played = true) =>
                new { Id = id, Type = "Audio", Name = "Song " + id, AlbumId = album, Album = album == "a1" ? "First Album" : "Second Album",
                    AlbumArtist = "Artist", RunTimeTicks = 3_000_000_000L,
                    UserData = new { PlayCount = plays, LastPlayedDate = last, PlaybackPositionTicks = position, Played = played } };

            var items = new List<object>();
            if (!Empty)
            {
                if (q["filters"] == "IsResumable")
                {
                    if (!NoResume)
                    {
                        items.Add(Song("s1", "a1", 2, "2026-12-26T12:00:00Z", 1_020_000_000L, false));
                        items.Add(Song("s3", "a2", 1, "2026-12-25T12:00:00Z", 3_000_000_000L));
                        items.Add(Song("s4", "a2", 1, "2026-12-25T12:00:00Z", 0));
                    }
                }
                else if (q["includeItemTypes"] == "Audio")
                {
                    if (!AlbumLevel)
                    {
                        items.Add(Song("s1", "a1", 2, "2026-12-26T12:00:00Z"));
                        items.Add(Song("s2", "a2", 7, "2026-12-25T12:00:00Z"));
                    }
                }
                else
                {
                    items.Add(Album("a2", "Second Album", AlbumLevel ? 7 : 0, AlbumLevel ? "2026-12-25T12:00:00Z" : null));
                    items.Add(Album("a1", "First Album", AlbumLevel ? 2 : 0, AlbumLevel ? "2026-12-26T12:00:00Z" : null));
                    items.Add(Album("a3", "Never Played"));
                }
            }
            return Json(new { Items = items });
        }
    }

    private sealed class Fixture : IDisposable
    {
        public TempDir Temp = new();
        public Db Db;
        public Stub Stub = new();
        public SubsonicService Sub;
        public JellyfinService Jf;
        public RemoteLibraryHub Hub;
        public Fixture()
        {
            Db = new Db(Path.Combine(Temp.Path, "w.db")); Db.Migrate();
            Sub = new SubsonicService(Db, Temp.Path, new Prot(), Stub);
            Jf = new JellyfinService(Db, Temp.Path, new Prot(), Stub, enableBackgroundSync: false);
            Hub = new RemoteLibraryHub(Sub, Jf);
        }
        public async Task<string> AddJf()
        {
            Assert.Null(await Hub.Save("http://jf.test", "house", "private-test-password", "Living Room NAS", type: "jellyfin"));
            return Jf.Ids().Single();
        }
        public async Task AddSub(string host = "sub.test") =>
            Assert.Null(await Hub.Save("http://" + host, "house", "sub-password", "Music Server"));
        public void Dispose() { Hub.Dispose(); Temp.Dispose(); }
    }

    [Fact]
    public async Task No_remote_server_returns_no_sections_and_makes_no_requests()
    {
        using var f = new Fixture();
        Assert.Empty(await f.Hub.HomeShelves());
        Assert.Empty(f.Stub.Requests);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Connected_Jellyfin_returns_sorted_shelves_using_only_reads(bool albumLevel)
    {
        using var f = new Fixture();
        await f.AddJf();
        f.Stub.AlbumLevel = albumLevel;
        var before = f.Db.Setting(JellyfinService.Key);
        f.Stub.Requests.Clear();

        var section = Assert.Single(await f.Hub.HomeShelves());
        Assert.Equal("From Jellyfin", section.Heading);
        Assert.Equal("Living Room NAS", section.Label);
        Assert.True(section.Connected);
        Assert.Equal(new[] { "resume", "recent", "frequent" }, section.Shelves.Select(s => s.Key));
        var resume = Assert.Single(section.Shelves[0].Albums);
        Assert.Equal("a1", resume.Id);
        Assert.Equal(102_000, resume.PositionMs);
        Assert.Equal(new[] { "a1", "a2" }, section.Shelves[1].Albums.Select(a => a.Id));
        Assert.Equal(new[] { "a2", "a1" }, section.Shelves[2].Albums.Select(a => a.Id));
        Assert.Equal(7, section.Shelves[2].Albums[0].Plays);

        Assert.All(f.Stub.Requests, r => Assert.Equal("GET", r.Method));
        Assert.Equal(before, f.Db.Setting(JellyfinService.Key));
        var json = JsonSerializer.Serialize(section);
        Assert.DoesNotContain("private-test-password", json);
        Assert.DoesNotContain("home-test-token", json);
    }

    [Fact]
    public async Task Empty_shelves_and_entirely_empty_servers_are_hidden()
    {
        using var f = new Fixture();
        await f.AddJf();
        f.Stub.NoResume = true;
        var section = Assert.Single(await f.Hub.HomeShelves());
        Assert.Equal(new[] { "recent", "frequent" }, section.Shelves.Select(s => s.Key));
        f.Stub.Empty = true;
        Assert.Empty(await f.Hub.HomeShelves());
    }

    [Fact]
    public async Task Offline_revoked_and_removed_servers_are_hidden_without_hiding_other_servers()
    {
        using var f = new Fixture();
        var jf = await f.AddJf();
        await f.AddSub("other.test");
        Assert.Equal(2, (await f.Hub.HomeShelves()).Count);

        f.Stub.Down = true;
        Assert.Equal("From OpenSubsonic", Assert.Single(await f.Hub.HomeShelves()).Heading);
        f.Stub.Down = false;
        f.Stub.Revoked = true;
        Assert.Equal("From OpenSubsonic", Assert.Single(await f.Hub.HomeShelves()).Heading);
        f.Stub.Revoked = false;
        f.Hub.Remove(jf);
        f.Hub.Remove(f.Sub.Ids().Single());
        Assert.Empty(await f.Hub.HomeShelves());
    }

    [Fact]
    public async Task Subsonic_servers_show_recent_and_frequent_without_resume()
    {
        using var f = new Fixture();
        await f.AddSub();
        f.Stub.Requests.Clear();
        var section = Assert.Single(await f.Hub.HomeShelves());
        Assert.Equal("From Navidrome", section.Heading);
        Assert.Equal("Music Server", section.Label);
        Assert.Equal(new[] { "recent", "frequent" }, section.Shelves.Select(s => s.Key));
        Assert.All(f.Stub.Requests, r => Assert.Equal("GET", r.Method));
        Assert.DoesNotContain(f.Stub.Requests, r => r.Url.Contains("scrobble", StringComparison.OrdinalIgnoreCase));

        var saved = JsonNode.Parse(f.Db.Setting(SubsonicService.Key)!)!.AsArray();
        saved[0]!["Type"] = "opensubsonic";
        f.Db.SetSetting(SubsonicService.Key, saved.ToJsonString());
        Assert.Equal("From OpenSubsonic", Assert.Single(await f.Hub.HomeShelves()).Heading);

        f.Stub.NoResume = true;
        Assert.Equal("recent", Assert.Single(Assert.Single(await f.Hub.HomeShelves()).Shelves).Key);
        f.Stub.Empty = true;
        Assert.Empty(await f.Hub.HomeShelves());
        f.Stub.Empty = false;
        f.Stub.Down = true;
        Assert.Empty(await f.Hub.HomeShelves());
    }
}
