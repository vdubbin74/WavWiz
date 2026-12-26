using System.Collections.Concurrent;
using System.IO.Compression;
using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using WavWiz.Server.Library;
namespace WavWiz.Server.Tests;

/// <summary>Phase 3: cached Library category lists, no online lookups while browsing, category pictures / collages.</summary>
public class Phase3LibraryCoverTests
{
    sealed class CountingNet : HttpMessageHandler
    {
        public readonly ConcurrentQueue<string> Seen = new();
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage req, CancellationToken ct)
        { Seen.Enqueue(req.RequestUri!.AbsoluteUri); return Task.FromResult(new HttpResponseMessage(HttpStatusCode.NotFound)); }
    }

    static string Music(ServerFixture f, string sub = "music") => Directory.CreateDirectory(Path.Combine(f.Dir.Path, sub)).FullName;

    [Fact]
    public async Task Library_category_lists_are_cached_on_the_server_and_invalidated_when_the_library_changes()
    {
        await using var f = await ServerFixture.StartAsync(); await f.SetupAdmin(); var a = f.As(f.Token(Role.Admin, "admin"));
        var m = Music(f);
        TestMedia.Tone(Path.Combine(m, "01.mp3"), 1, 440, "One", "Alpha", "First", 1, "Rock", 1999);
        TestMedia.Tone(Path.Combine(m, "02.mp3"), 1, 450, "Two", "Beta", "Second", 1, "Jazz", 2004);
        f.Server.S.Library.AddRoot(m); f.Server.S.Library.Scan();
        var cache = f.Server.S.LibCache;

        foreach (var url in new[] { "/api/v1/library/years", "/api/v1/library/genres", "/api/v1/library/recent", "/api/v1/library/artists", "/api/v1/library/albums" })
        {
            int b0 = cache.Builds;
            var r1 = await a.GetAsync(url); r1.EnsureSuccessStatusCode();
            var body1 = await r1.Content.ReadAsStringAsync();
            Assert.Equal(b0 + 1, cache.Builds);
            var etag = r1.Headers.ETag?.Tag; Assert.False(string.IsNullOrEmpty(etag));
            var r2 = await a.GetAsync(url); Assert.Equal(body1, await r2.Content.ReadAsStringAsync());
            Assert.Equal(b0 + 1, cache.Builds);                       // second call served from the cache
            // revalidation with the ETag: 304, no body
            var req = new HttpRequestMessage(HttpMethod.Get, url); req.Headers.TryAddWithoutValidation("If-None-Match", etag);
            var r3 = await a.SendAsync(req); Assert.Equal(HttpStatusCode.NotModified, r3.StatusCode);
        }
        var years = await a.GetStringAsync("/api/v1/library/years");
        Assert.Contains("1999", years); Assert.Contains("2004", years);

        // gzip when the client accepts it, same JSON
        var gz = new HttpRequestMessage(HttpMethod.Get, "/api/v1/library/albums"); gz.Headers.AcceptEncoding.Add(new StringWithQualityHeaderValue("gzip"));
        var gr = await a.SendAsync(gz);
        Assert.Contains("gzip", gr.Content.Headers.ContentEncoding);
        using (var zs = new GZipStream(await gr.Content.ReadAsStreamAsync(), CompressionMode.Decompress)) using (var sr = new StreamReader(zs))
            Assert.Equal(await a.GetStringAsync("/api/v1/library/albums"), await sr.ReadToEndAsync());

        // a library change (new songs + scan) invalidates: the new year shows up
        TestMedia.Tone(Path.Combine(m, "03.mp3"), 1, 460, "Three", "Gamma", "Third", 1, "Folk", 1985);
        f.Server.S.Library.Scan(); f.Server.S.Events.Publish("library");
        Assert.Contains("1985", await a.GetStringAsync("/api/v1/library/years"));
        Assert.Contains("Folk", await a.GetStringAsync("/api/v1/library/genres"));

        // metadata edits / hide / aliases announce "library" too; art changes announce "art"
        long v = cache.Version; f.Server.S.Events.Publish("art"); Assert.True(cache.Version > v);
        v = cache.Version; f.Server.S.Events.Publish("favorites"); Assert.True(cache.Version > v);
        v = cache.Version; f.Server.S.Events.Publish("now"); Assert.Equal(v, cache.Version);
    }

    [Fact]
    public async Task Browsing_cover_and_category_endpoints_never_starts_an_online_lookup()
    {
        await using var f = await ServerFixture.StartAsync(); await f.SetupAdmin(); var a = f.As(f.Token(Role.Admin, "admin"));
        var m = Music(f);
        TestMedia.Tone(Path.Combine(m, "01.mp3"), 1, 440, "Harbor Song", "Blue Lantern", "Glass Harbor", 1, "Indie Rock", 2020);
        TestMedia.Tone(Path.Combine(m, "02.mp3"), 1, 450, "Other", "Red Sail", "Night Tide", 1, "Jazz", 1998);
        f.Server.S.Library.AddRoot(m); f.Server.S.Library.Scan();
        var net = new CountingNet();
        f.Server.S.Art.Online?.Dispose();
        f.Server.S.Art.Online = new OnlineArt(Path.Combine(f.Dir.Path, "data2"), () => true, net);
        var ids = f.Server.S.Library.Search("").Select(t => t.Id).ToList();
        for (int round = 0; round < 3; round++)   // repeated browsing / scrolling / revisiting
        {
            foreach (var id in ids) Assert.Equal(HttpStatusCode.NoContent, (await a.GetAsync($"/api/v1/art/track/{id}?size=192")).StatusCode);
            Assert.Equal(HttpStatusCode.NoContent, (await a.GetAsync("/api/v1/art/album?artist=Blue%20Lantern&album=Glass%20Harbor")).StatusCode);
            Assert.Equal(HttpStatusCode.NoContent, (await a.GetAsync("/api/v1/art/artist?name=Blue%20Lantern")).StatusCode);
            Assert.Equal(HttpStatusCode.NoContent, (await a.GetAsync("/api/v1/art/category?kind=year&name=1998")).StatusCode);
            Assert.Equal(HttpStatusCode.NoContent, (await a.GetAsync("/api/v1/art/category?kind=genre&name=Jazz")).StatusCode);
            foreach (var u in new[] { "/api/v1/library/years", "/api/v1/library/genres", "/api/v1/library/recent", "/api/v1/library/albums", "/api/v1/library/artists" }) (await a.GetAsync(u)).EnsureSuccessStatusCode();
        }
        await Task.Delay(500);
        Assert.Empty(net.Seen);

        // the explicit manual lookup does go online
        (await a.PostAsync("/api/v1/library/online-art/retry", null)).EnsureSuccessStatusCode();
        for (int i = 0; i < 100 && net.Seen.IsEmpty; i++) await Task.Delay(50);
        Assert.False(net.Seen.IsEmpty);
        f.Server.S.Art.Online.Dispose();
    }

    [Fact]
    public async Task Missing_covers_are_answered_from_memory_after_the_first_request()
    {
        await using var f = await ServerFixture.StartAsync(); await f.SetupAdmin(); var a = f.As(f.Token(Role.Admin, "admin"));
        var m = Music(f);
        TestMedia.Tone(Path.Combine(m, "01.mp3"), 1, 440, "No Art", "Solo", "Bare", 1, "Pop", 2001);
        f.Server.S.Library.AddRoot(m); f.Server.S.Library.Scan();
        var id = f.Server.S.Library.Search("no art").Single().Id;
        var t = f.Server.S.Library.Track(id)!;
        Assert.Null(await f.Server.S.Art.GetAsync(t, 192, default));
        Assert.Null(await f.Server.S.Art.GetAsync(t, 192, default));
        f.Server.S.Art.ClearMemory();
        Assert.Null(await f.Server.S.Art.GetAsync(t, 192, default));
    }

    [Fact]
    public void Category_collage_layout_is_2x2_for_four_covers_and_split_for_two_or_three()
    {
        var l4 = CategoryArt.Layout(4, 400); Assert.Equal(4, l4.Count); Assert.All(l4, c => { Assert.Equal(200, c.W); Assert.Equal(200, c.H); });
        Assert.Equal(new[] { (0, 0), (200, 0), (0, 200), (200, 200) }, l4.Select(c => (c.X, c.Y)).ToArray());
        var l2 = CategoryArt.Layout(2, 400); Assert.Equal(2, l2.Count); Assert.All(l2, c => Assert.Equal(400, c.H));
        var l3 = CategoryArt.Layout(3, 400); Assert.Equal(3, l3.Count);
        Assert.Equal(400 * 400, l4.Sum(c => c.W * c.H));
    }

    [Fact]
    public async Task Category_picture_is_a_collage_of_distinct_album_covers_and_is_cached()
    {
        await using var f = await ServerFixture.StartAsync(); await f.SetupAdmin(); var a = f.As(f.Token(Role.Admin, "admin"));
        var m = Music(f);
        var colors = new[] { "red", "green", "blue", "yellow", "purple" };
        for (int i = 0; i < 5; i++)
        {
            var png = TestMedia.Png(Path.Combine(f.Dir.Path, $"c{i}.png"), colors[i]);
            TestMedia.Tone(Path.Combine(m, $"r{i}.mp3"), 1, 300 + i * 30, "Song " + i, "Artist " + i, "Album " + i, 1, "Classic Rock", 1998, png);
        }
        // a year with a single cover, and a genre without any cover
        var one = TestMedia.Png(Path.Combine(f.Dir.Path, "one.png"), "orange");
        TestMedia.Tone(Path.Combine(m, "one.mp3"), 1, 500, "Solo", "Soloist", "Only", 1, "Jazz", 2005, one);
        TestMedia.Tone(Path.Combine(m, "none.mp3"), 1, 520, "Bare", "Nobody", "Nothing", 1, "Ambient", 1970);
        f.Server.S.Library.AddRoot(m); f.Server.S.Library.Scan();
        var cat = f.Server.S.CatArt!;

        var covers = await cat.DistinctCovers("genre", "Classic Rock", 192, 4, default);
        Assert.Equal(4, covers.Count);   // 5 albums, capped at 4 distinct covers

        var r = await a.GetAsync("/api/v1/art/category?kind=genre&name=Classic%20Rock&size=384");
        Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        var jpg = await r.Content.ReadAsByteArrayAsync();
        Assert.True(ArtService.LooksLikeJpeg(jpg));
        Assert.NotNull(r.Headers.ETag);
        var (px, w, h) = JpegDc.Decode(jpg);
        Assert.Equal(w, h); Assert.True(w >= 48);
        // 2x2: the four quadrants have different colours
        (int, int, int) At(double fx, double fy) { int x = (int)(fx * w), y = (int)(fy * h), i = (y * w + x) * 3; return (px[i], px[i + 1], px[i + 2]); }
        var q = new[] { At(.25, .25), At(.75, .25), At(.25, .75), At(.75, .75) };
        Assert.Equal(4, q.Distinct().Count());

        int rendered = cat.Rendered;
        var again = await a.GetAsync("/api/v1/art/category?kind=genre&name=Classic%20Rock&size=384");
        Assert.Equal(jpg, await again.Content.ReadAsByteArrayAsync());
        Assert.Equal(rendered, cat.Rendered);                          // cached, not rendered again
        cat.ClearMemory();
        var disk = await cat.GetAsync("genre", "Classic Rock", 384, default);
        Assert.Equal(jpg, disk); Assert.Equal(rendered, cat.Rendered);  // disk cache survives the memory cache

        // one cover -> that cover, no collage
        var single = await a.GetAsync("/api/v1/art/category?kind=year&name=2005&size=192");
        Assert.Equal(HttpStatusCode.OK, single.StatusCode);
        Assert.Single(await cat.DistinctCovers("year", "2005", 192, 4, default));
        // no cover -> 204, the page draws the generated category cover
        Assert.Equal(HttpStatusCode.NoContent, (await a.GetAsync("/api/v1/art/category?kind=genre&name=Ambient")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await a.GetAsync("/api/v1/art/category?kind=artist&name=x")).StatusCode);
    }
}
