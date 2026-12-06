using System.Net;
using System.Text;
using System.Text.Json;
using WavWiz.Server.Api;
using WavWiz.Server.Features;
using WavWiz.Server.Library;
namespace WavWiz.Server.Tests;

/// <summary>0.8.2 library look: album quality fields (format, bit depth, sample rate, bitrate) and the one-time bit-depth re-read, the Home
/// shelves, the artist page data, "Start station", and the artist bio (Wikidata sitelink -> Wikipedia summary, cached, off = nothing asked).</summary>
public class Library082LookTests
{
    static long T(Db db, string title, string artist, string album, int? year = 2000, DateTimeOffset? added = null, string ext = "flac", int? bits = 16, int? rate = 44100, int? kbps = 900, int? trackNo = 1, long ms = 200000)
        => db.Insert("INSERT INTO track(path,root_id,size,mtime,title,artist,album_artist,album,duration_ms,year,added_at,search,folder,bits,sample_rate,bitrate,track_no) VALUES($p,1,1,1,$t,$a,$a,$al,$ms,$y,$d,$t,'/m',$b,$r,$k,$n)",
            ("$p", "/m/" + Guid.NewGuid() + "." + ext), ("$t", title), ("$a", artist), ("$al", album), ("$ms", ms), ("$y", year), ("$d", (added ?? DateTimeOffset.UtcNow).ToString("O")), ("$b", bits), ("$r", rate), ("$k", kbps), ("$n", trackNo));

    [Fact]
    public void Scan_reads_bit_depth_and_albums_carry_format_bits_rate_and_bitrate_and_an_upgrade_rereads_lossless_files_once()
    {
        using var d = new TempDir(); var db = new Db(Path.Combine(d.Path, "w.db")); db.Migrate();
        Assert.Equal(1L, db.Scalar("SELECT COUNT(*) FROM pragma_table_info('track') WHERE name='bits'"));
        var music = Directory.CreateDirectory(Path.Combine(d.Path, "music")).FullName;
        TestMedia.Run("-f", "lavfi", "-i", "sine=frequency=440:sample_rate=96000:duration=1", "-ac", "2", "-sample_fmt", "s32", "-c:a", "flac", "-bits_per_raw_sample", "24",
            "-metadata", "title=Hi", "-metadata", "artist=Glass Harbor Signal", "-metadata", "album=Night Circuits", "-metadata", "date=2024", Path.Combine(music, "01.flac"));
        TestMedia.Tone(Path.Combine(music, "02.mp3"), 1, 440, "Lo", "Alderwick", "Wide Mirror", 1, "Pop", 2019);
        var lib = new LibraryService(db); lib.AddRoot(music); lib.Scan();
        var al = lib.Albums().ToDictionary(a => a.Album);
        Assert.Equal("FLAC", al["Night Circuits"].Fmt); Assert.Equal(24, al["Night Circuits"].Bits); Assert.Equal(96000, al["Night Circuits"].Rate); Assert.False(al["Night Circuits"].Mixed);
        Assert.Equal("MP3", al["Wide Mirror"].Fmt); Assert.True(al["Wide Mirror"].Kbps > 0); Assert.Null(al["Wide Mirror"].Bits);
        Assert.Equal("true", db.Setting("library.bitsread"));
        // an older library (bits unknown, flag unset): the next scan re-reads only the lossless files, once, though nothing changed on disk
        db.Exec("UPDATE track SET bits=NULL"); db.Exec("DELETE FROM setting WHERE key='library.bitsread'");
        lib.Scan();
        Assert.Equal(24L, db.Scalar("SELECT bits FROM track WHERE path LIKE '%.flac'"));
        Assert.Equal("true", db.Setting("library.bitsread"));
        db.Exec("UPDATE track SET bits=NULL WHERE path LIKE '%.flac'"); lib.Scan();
        Assert.Null(db.Scalar("SELECT bits FROM track WHERE path LIKE '%.flac'"));      // flag set: an unchanged file is not read again
    }

    [Fact]
    public void Mixed_formats_on_one_album_say_so()
    {
        using var d = new TempDir(); var db = new Db(Path.Combine(d.Path, "w.db")); db.Migrate(); var lib = new LibraryService(db);
        T(db, "a", "X", "Both", ext: "flac"); T(db, "b", "X", "Both", ext: "mp3", bits: null, kbps: 320);
        var a = lib.Albums().Single(); Assert.True(a.Mixed); Assert.Equal("Both", lib.AlbumByKey("X", "Both")!.Album);
        Assert.Null(lib.AlbumByKey("X", "Nope"));
    }

    [Fact]
    public async Task Home_shelves_jump_back_in_by_last_play_recently_added_and_rediscover_from_the_preset()
    {
        await using var f = await ServerFixture.StartAsync(); var S = f.Server.S; var viewer = f.As(f.Token(Role.View)); var now = DateTimeOffset.UtcNow;
        long a1 = T(S.Db, "a1", "Ann", "Old Fave", added: now.AddDays(-900)), b1 = T(S.Db, "b1", "Bo", "Yesterday Album", added: now.AddDays(-300)),
             c1 = T(S.Db, "c1", "Cy", "Brand New", added: now.AddHours(-1)), d1 = T(S.Db, "d1", "Di", "Never Played", added: now.AddDays(-50));
        TrackStats.Play(S.Db, a1, now.AddDays(-400)); TrackStats.Play(S.Db, b1, now.AddDays(-1)); TrackStats.Play(S.Db, c1, now.AddHours(-2));
        TrackStats.Rate(S.Db, a1, 5); TrackStats.Rate(S.Db, d1, 4); TrackStats.Rate(S.Db, c1, 5);   // c1 played recently: not rediscover
        var h = S.Library.Home(S.Smart.Resolve(LibraryService.RediscoverRules(), 5000));
        Assert.Equal(new[] { "Brand New", "Yesterday Album", "Old Fave" }, h.Jump.Select(x => x.Album.Album));
        Assert.NotNull(h.Jump[0].LastPlayed); Assert.Equal(1, h.Jump[0].Plays);
        Assert.Equal("Brand New", h.Recent[0].Album.Album);
        Assert.Equal(new[] { "Old Fave", "Never Played" }, h.Rediscover.Select(x => x.Album.Album));   // 5 stars first, then 4
        Assert.True(h.HasRatings); Assert.True(h.HasPlays);
        var j = await viewer.GetJson("/api/v1/library/home");
        Assert.Equal("Brand New", j.GetProperty("jump")[0].GetProperty("album").GetProperty("album").GetString());
        Assert.Equal("FLAC", j.GetProperty("recent")[0].GetProperty("album").GetProperty("fmt").GetString());
        Assert.Equal(2, j.GetProperty("rediscover").GetArrayLength());
    }

    [Fact]
    public async Task Artist_page_top_songs_by_plays_falling_back_to_album_order_albums_newest_first_and_the_format_mix()
    {
        await using var f = await ServerFixture.StartAsync(); var S = f.Server.S; var viewer = f.As(f.Token(Role.View)); var now = DateTimeOffset.UtcNow;
        long o1 = T(S.Db, "Old One", "Miles", "Early", 1959, trackNo: 1), o2 = T(S.Db, "Old Two", "Miles", "Early", 1959, trackNo: 2);
        long n1 = T(S.Db, "New One", "Miles", "Late", 1970, ext: "mp3", bits: null, kbps: 320, trackNo: 1);
        var p0 = S.Library.ArtistPageOf("Miles");
        Assert.Equal(new[] { "Old One", "Old Two", "New One" }, p0.Top.Select(t => t.Track.Title));     // nothing played: album order, oldest album first
        Assert.Equal(new[] { "Late", "Early" }, p0.Albums.Select(a => a.Album));                       // newest first
        Assert.Equal(3, p0.Tracks); Assert.Equal(2, p0.AlbumCount); Assert.Equal(600000, p0.DurationMs);
        Assert.Equal("FLAC", p0.Formats[0].Fmt); Assert.Equal(2, p0.Formats[0].Tracks); Assert.Equal("MP3", p0.Formats[1].Fmt);
        for (int i = 0; i < 3; i++) TrackStats.Play(S.Db, n1, now); TrackStats.Play(S.Db, o2, now);
        var p1 = S.Library.ArtistPageOf("Miles");
        Assert.Equal(new[] { "New One", "Old Two", "Old One" }, p1.Top.Select(t => t.Track.Title)); Assert.Equal(3, p1.Top[0].Plays);
        var j = await viewer.GetJson("/api/v1/library/artist?name=Miles");
        Assert.Equal("New One", j.GetProperty("top")[0].GetProperty("track").GetProperty("title").GetString());
        Assert.Equal(2, j.GetProperty("albumCount").GetInt32()); _ = o1;
    }

    [Fact]
    public async Task Start_station_queues_the_seed_plus_similar_picks_turns_keep_playing_to_similar_and_can_be_undone()
    {
        await using var f = await ServerFixture.StartAsync(); var S = f.Server.S; var admin = f.As(f.Token(Role.Admin)); var viewer = f.As(f.Token(Role.View));
        for (int i = 0; i < 4; i++) T(S.Db, "Seed " + i, "Glass Harbor Signal", "Night Circuits", 2024, trackNo: i + 1);
        for (int i = 0; i < 30; i++) T(S.Db, "Other " + i, "Artist " + (i % 6), "Album " + (i % 6), 2000 + i);
        Assert.Equal(HttpStatusCode.Forbidden, (await viewer.PostAsJsonAsync("/api/v1/stream/station", new { artist = "Glass Harbor Signal" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsJsonAsync("/api/v1/stream/station", new { artist = "Nobody" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsJsonAsync("/api/v1/stream/station", new { artist = "" })).StatusCode);
        var r = await admin.PostAsJsonAsync("/api/v1/stream/station", new { artist = "Glass Harbor Signal", album = "Night Circuits" });
        Assert.Equal(HttpStatusCode.OK, r.StatusCode); var j = await r.Json();
        Assert.Equal("off", j.GetProperty("keepWas").GetString()); Assert.Equal("similar", S.Keep.Get(Playback.Conductor.DefaultGroupId).Mode);
        int queued = j.GetProperty("queued").GetInt32(); Assert.InRange(queued, 2, 1 + PlaybackApi.StationPicks);   // 0.8.2: one seed song, then the rolling picks
        var items = (await admin.GetJson("/api/v1/queue")).GetProperty("items");
        Assert.Equal(queued, items.GetArrayLength());
        Assert.StartsWith("Seed ", items[0].GetProperty("title").GetString());
        Assert.Equal(items.GetArrayLength(), items.EnumerateArray().Select(x => x.GetProperty("title").GetString()).Distinct().Count());   // no repeats
        Assert.True(j.TryGetProperty("queueUndo", out _));
        var again = await (await admin.PostAsJsonAsync("/api/v1/stream/station", new { artist = "Glass Harbor Signal" })).Json();
        Assert.Equal("similar", again.GetProperty("keepWas").GetString());
    }

    [Fact]
    public void Wikipedia_summary_and_wikidata_sitelink_parsing()
    {
        using var w = JsonDocument.Parse("""{"entities":{"Q1":{"sitelinks":{"enwiki":{"site":"enwiki","title":"Blue Lantern (band)"}}}}}""");
        Assert.Equal("Blue Lantern (band)", OnlineArt.WikiTitle(w.RootElement, "Q1")); Assert.Null(OnlineArt.WikiTitle(w.RootElement, "Q2"));
        using var s = JsonDocument.Parse("""{"type":"standard","title":"Blue Lantern (band)","extract":"Blue Lantern is an indie band from somewhere nice.","content_urls":{"desktop":{"page":"https://en.wikipedia.org/wiki/Blue_Lantern_(band)"}}}""");
        var b = OnlineArt.ParseSummary(s.RootElement)!;
        Assert.Equal("Blue Lantern is an indie band from somewhere nice.", b.Text); Assert.Equal("https://en.wikipedia.org/wiki/Blue_Lantern_(band)", b.Url);
        Assert.Equal("Wikipedia", b.Source); Assert.Equal("CC BY-SA 4.0", b.License);
        using var dis = JsonDocument.Parse("""{"type":"disambiguation","title":"X","extract":"X may refer to many different things in this world."}""");
        Assert.Null(OnlineArt.ParseSummary(dis.RootElement));
        using var tiny = JsonDocument.Parse("""{"type":"standard","title":"X","extract":"Short."}"""); Assert.Null(OnlineArt.ParseSummary(tiny.RootElement));
        var longText = string.Join(" ", Enumerable.Repeat("This sentence is about the band.", 80));
        using var lg = JsonDocument.Parse(JsonSerializer.Serialize(new { type = "standard", title = "Y", extract = longText, content_urls = new { desktop = new { page = "https://evil.example/x" } } }));
        var lb = OnlineArt.ParseSummary(lg.RootElement)!; Assert.True(lb.Text.Length <= 1201); Assert.EndsWith(".", lb.Text);
        Assert.Equal("https://en.wikipedia.org/wiki/Y", lb.Url);                     // only English Wikipedia links
    }

    sealed class Net : HttpMessageHandler
    {
        public readonly List<(string url, string ua)> Seen = new();
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage req, CancellationToken ct)
        {
            var u = req.RequestUri!.ToString(); lock (Seen) Seen.Add((u, req.Headers.UserAgent.ToString()));
            HttpResponseMessage Json(string s) => new(HttpStatusCode.OK) { Content = new StringContent(s, Encoding.UTF8, "application/json") };
            if (u.StartsWith(OnlineArt.MbBase + "/artist/?")) return Task.FromResult(Json("""{"artists":[{"id":"ar-1","name":"Blue Lantern","score":100}]}"""));
            if (u.StartsWith(OnlineArt.MbBase + "/artist/ar-1")) return Task.FromResult(Json("""{"relations":[{"type":"wikidata","url":{"resource":"https://www.wikidata.org/wiki/Q42"}}]}"""));
            if (u == "https://www.wikidata.org/wiki/Special:EntityData/Q42.json") return Task.FromResult(Json("""{"entities":{"Q42":{"sitelinks":{"enwiki":{"title":"Blue Lantern"}}}}}"""));
            if (u == "https://en.wikipedia.org/api/rest_v1/page/summary/Blue_Lantern") return Task.FromResult(Json("""{"type":"standard","title":"Blue Lantern","extract":"Blue Lantern is a band that plays very calm music.","content_urls":{"desktop":{"page":"https://en.wikipedia.org/wiki/Blue_Lantern"}}}"""));
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.NotFound));
        }
    }

    [Fact]
    public async Task Artist_bio_is_asked_in_the_background_cached_shared_with_the_photo_lookup_and_never_asked_when_online_art_is_off()
    {
        using var t = new TempDir(); var net = new Net(); bool on = false;
        using var oa = new OnlineArt(t.Path, () => on, net);
        Assert.Equal((null, false), oa.ArtistBio("Blue Lantern")); await Task.Delay(200); Assert.Empty(net.Seen);   // off: nothing asked, page shows no About
        Assert.Equal((null, false), oa.ArtistBio("Various Artists"));
        on = true;
        var first = oa.ArtistBio("Blue Lantern"); Assert.Null(first.Bio); Assert.True(first.Pending);
        string? arrived = null; oa.Arrived += (k, a, _) => { if (k == "bio") arrived = a; };
        OnlineArt.Bio? bio = null; for (int i = 0; i < 160 && bio == null; i++) { bio = oa.ArtistBio("Blue Lantern").Bio; if (bio == null) await Task.Delay(50); }
        Assert.NotNull(bio); Assert.Equal("Blue Lantern is a band that plays very calm music.", bio!.Text); Assert.Equal("Blue Lantern", arrived);
        Assert.All(net.Seen, s => Assert.StartsWith("WavWiz/", s.ua));
        var n = net.Seen.Count; Assert.Equal(1, net.Seen.Count(s => s.url.StartsWith(OnlineArt.MbBase + "/artist/?")));
        // the photo lookup for the same artist reuses the cached Wikidata id: no second MusicBrainz search
        await oa.FindArtist("Blue Lantern", CancellationToken.None);
        Assert.Equal(1, net.Seen.Count(s => s.url.StartsWith(OnlineArt.MbBase + "/artist/?")));
        // restart: read from the cache, offline
        using var oa2 = new OnlineArt(t.Path, () => false, net); Assert.Equal(bio.Text, oa2.ArtistBio("blue  lantern").Bio!.Text); _ = n;
    }
}
