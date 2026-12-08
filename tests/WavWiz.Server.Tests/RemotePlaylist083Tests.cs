using System.Text;
using System.Net;
using System.Text.Json;
using WavWiz.Server.Library;
using WavWiz.Server.Api;
namespace WavWiz.Server.Tests;

/// <summary>0.8.3: saved playlists can mix local and remote (Subsonic / Navidrome) songs. Since F175 (0.6.6) the client refused remote songs for playlists
/// and the playlist_item table had no place for them.</summary>
public class RemotePlaylist083Tests
{
    private sealed class FakeProt : ISecretProtector
    {
        public bool Available => true;
        public byte[] Protect(byte[] p) => p.Select(b => (byte)(b ^ 0x5A)).Reverse().ToArray();
        public byte[] Unprotect(byte[] p) => p.Reverse().Select(b => (byte)(b ^ 0x5A)).ToArray();
    }

    private sealed class FakeNavidrome : HttpMessageHandler
    {
        public string Pw = "pa55"; public bool TokenOk = true; public bool Down; public List<string> Urls = new();
        private static HttpResponseMessage J(string inner) => new(HttpStatusCode.OK) { Content = new StringContent("{\"subsonic-response\":{\"status\":\"ok\",\"version\":\"1.16.1\"" + inner + "}}", Encoding.UTF8, "application/json") };
        private static HttpResponseMessage E(int c) => new(HttpStatusCode.OK) { Content = new StringContent("{\"subsonic-response\":{\"status\":\"failed\",\"error\":{\"code\":" + c + ",\"message\":\"x\"}}}") };
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage r, CancellationToken ct)
        {
            if (Down) throw new HttpRequestException("down");
            var u = r.RequestUri!; Urls.Add(u.ToString()); var q = System.Web.HttpUtility.ParseQueryString(u.Query);
            bool auth = q["t"] != null ? TokenOk && q["t"] == SubsonicService.Md5Hex(Pw + q["s"]) : q["p"] == "enc:" + Convert.ToHexString(Encoding.UTF8.GetBytes(Pw)).ToLowerInvariant();
            if (q["t"] != null && !TokenOk) return Task.FromResult(E(41));
            if (!auth) return Task.FromResult(E(40));
            return Task.FromResult(u.AbsolutePath switch
            {
                "/rest/ping" => J(""),
                "/rest/getArtists" => J(",\"artists\":{\"index\":[{\"name\":\"A\",\"artist\":[{\"id\":\"ar1\",\"name\":\"Air\",\"albumCount\":1,\"coverArt\":\"ar-ar1\"}]}]}"),
                "/rest/getArtist" => J(",\"artist\":{\"id\":\"ar1\",\"name\":\"Air\",\"album\":[{\"id\":\"al1\",\"name\":\"Moon Safari\",\"artist\":\"Air\",\"year\":1998,\"songCount\":2,\"coverArt\":\"al-al1\"}]}"),
                "/rest/getAlbumList2" => J(",\"albumList2\":{\"album\":[{\"id\":\"al1\",\"name\":\"Moon Safari\",\"artist\":\"Air\",\"year\":1998,\"songCount\":2,\"coverArt\":\"al-al1\"}]}"),
                "/rest/getAlbum" => J(",\"album\":{\"id\":\"al1\",\"name\":\"Moon Safari\",\"artist\":\"Air\",\"song\":[{\"id\":\"s1\",\"title\":\"La femme d'argent\",\"artist\":\"Air\",\"album\":\"Moon Safari\",\"track\":1,\"duration\":430,\"coverArt\":\"al-al1\"},{\"id\":\"s2\",\"title\":\"Sexy Boy\",\"artist\":\"Air\",\"album\":\"Moon Safari\",\"track\":2,\"duration\":298}]}"),
                "/rest/getCoverArt" => new HttpResponseMessage(HttpStatusCode.OK) { Content = new ByteArrayContent(new byte[] { 0xFF, 0xD8, 0xFF, 1, 2 }) { Headers = { ContentType = new("image/jpeg") } } },
                _ => E(70),
            });
        }
    }

    [Fact]
    public async Task Remote_songs_can_be_added_to_a_saved_playlist_mixed_with_local_and_survive_reorder_and_save_queue()
    {
        await using var f = await ServerFixture.StartAsync(); var admin = f.As(f.Token(Role.Admin)); var S = f.Server.S;
        using var t = new TempDir(); var rs = new SubsonicService(S.Db, t.Path, new FakeProt(), new FakeNavidrome());
        Assert.Null(await rs.Save("http://nas:4533", "trevor", "pa55", "Navidrome")); S.Remote = rs;
        var sid = JsonSerializer.SerializeToElement(rs.List()[0]).GetProperty("id").GetString()!;
        long t1 = await E2ETests.AddClickTrack(f, admin), t2 = await E2ETests.AddClickTrack(f, admin);

        var pid = (await (await admin.PostAsJsonAsync("/api/v1/playlists", new { name = "Mixed", trackIds = new[] { t1 } })).Json()).GetProperty("id").GetInt64();
        // Add to playlist / drag onto a playlist: the remote song row's ref
        var add = await admin.PostAsJsonAsync($"/api/v1/playlists/{pid}/items", new { kind = "remote", server = sid, songs = new[] { new { id = "s9", title = "Kelly", artist = "Air", album = "Moon Safari", durationMs = 1000 } } });
        Assert.Equal(HttpStatusCode.OK, add.StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await admin.PostAsJsonAsync($"/api/v1/playlists/{pid}/items", new { kind = "tracks", ids = new[] { t2 } })).StatusCode);

        var p = await admin.GetJson($"/api/v1/playlists/{pid}");
        var items = p.GetProperty("items").EnumerateArray().ToList();
        Assert.Equal(new[] { "track", "remote", "track" }, items.Select(x => x.GetProperty("kind").GetString()).ToArray());
        Assert.Equal("Kelly", items[1].GetProperty("title").GetString());
        Assert.Equal("Air", items[1].GetProperty("artist").GetString());
        var loc = items[1].GetProperty("location").GetString()!;
        Assert.StartsWith("subsonic:" + sid + ":s9", loc);

        // reorder (PUT, what the drag grip / arrows send): remote song moved to the top, nothing lost
        var put = new { items = new object[] {
            new { kind = "remote", location = loc, title = "Kelly", artist = "Air", album = "Moon Safari", durationMs = 1000 },
            new { kind = "track", refId = t1 }, new { kind = "track", refId = t2 } } };
        Assert.Equal(HttpStatusCode.OK, (await admin.PutAsJsonAsync($"/api/v1/playlists/{pid}/items", put)).StatusCode);
        items = (await admin.GetJson($"/api/v1/playlists/{pid}")).GetProperty("items").EnumerateArray().ToList();
        Assert.Equal(new[] { "remote", "track", "track" }, items.Select(x => x.GetProperty("kind").GetString()).ToArray());
        Assert.Equal("Kelly", items[0].GetProperty("title").GetString());

        // playing the playlist puts the remote song in the queue as a remote item
        var qi = PlaybackApi.PlaylistItems(S, pid);
        Assert.Equal(new[] { "remote", "track", "track" }, qi.Select(x => x.Kind).ToArray());
        Assert.Equal(loc, qi[0].Location);

        // remove by index keeps the rest
        Assert.Equal(HttpStatusCode.OK, (await admin.DeleteAsync($"/api/v1/playlists/{pid}/items/1")).StatusCode);
        items = (await admin.GetJson($"/api/v1/playlists/{pid}")).GetProperty("items").EnumerateArray().ToList();
        Assert.Equal(new[] { "remote", "track" }, items.Select(x => x.GetProperty("kind").GetString()).ToArray());
    }
}
