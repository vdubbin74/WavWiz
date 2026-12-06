using System.Net;
using System.Text.Json;
using WavWiz.Server.Api;
using WavWiz.Server.Features;
using WavWiz.Server.Media;
using WavWiz.Server.Playback;
namespace WavWiz.Server.Tests;

/// <summary>0.9.0 library batch, phase 2: lifetime play stats, star ratings, and the extended smart playlists (Any/All, more rules, limit + sort, 0.8.x lists upgraded).</summary>
public class Library090Phase2Tests
{
    static QueueItem Song(long id, long dur = 200_000) => new(id, "track", "/m/" + id + ".mp3", "Song " + id, "Artist", "Album", dur, id);
    static NowPlaying Np(QueueItem? it, long pos, string st = "playing") => new(st, 0, pos, it?.DurationMs ?? 0, it, null, null, false, "off", 1);
    static long T(Db db, string title, string artist, string genre = "Rock", int? year = 2000, DateTimeOffset? added = null, long ms = 200000, string ext = "flac", string folder = "/m/x", string? albumArtist = null)
        => db.Insert("INSERT INTO track(path,root_id,size,mtime,title,artist,album_artist,album,duration_ms,genre,year,added_at,search,folder) VALUES($p,1,1,1,$t,$a,$aa,'Al',$ms,$g,$y,$d,$t,$f)",
            ("$p", folder + "/" + Guid.NewGuid() + "." + ext), ("$t", title), ("$a", artist), ("$aa", albumArtist ?? artist), ("$ms", ms), ("$g", genre), ("$y", year), ("$d", (added ?? DateTimeOffset.UtcNow).ToString("O")), ("$f", folder));

    [Fact]
    public async Task Plays_count_at_the_threshold_skips_count_when_another_song_starts_and_history_stays_500()
    {
        await using var f = await ServerFixture.StartAsync(); var S = f.Server.S;
        var h = new PlayHistoryService(S.Db, S.Registry, S.Events);
        var a = Song(1); var b = Song(2); var c = Song(3);
        h.Observe("g", Np(a, 1000)); h.Observe("g", Np(a, 101_000));          // counted
        h.Observe("g", Np(b, 1000)); h.Observe("g", Np(b, 20_000));           // a closes normally
        h.Observe("g", Np(c, 1000));                                          // b skipped (c started before b counted)
        h.Observe("g", Np(c, 50_000, "paused")); h.Observe("g", Np(null, 0, "stopped"));   // stop: not a skip
        h.Observe("g", Np(a, 1000)); h.Observe("g", Np(a, 150_000));          // a again
        var sa = TrackStats.Get(S.Db, 1); var sb = S.Db.Query("SELECT play_count, skip_count FROM track_stats WHERE track_id=2", r => (r.GetInt32(0), r.GetInt32(1))).Single();
        Assert.Equal(2L, S.Db.Scalar("SELECT play_count FROM track_stats WHERE track_id=1")); Assert.Equal((0, 1), sb);
        Assert.Null(S.Db.Scalar("SELECT skip_count FROM track_stats WHERE track_id=3"));
        Assert.NotNull(S.Db.Scalar("SELECT last_played_at FROM track_stats WHERE track_id=1"));
        _ = sa;
        for (int i = 10; i < 520; i++) { var s = Song(i); h.Observe("g2", Np(s, 1000)); h.Observe("g2", Np(s, 150_000)); }
        Assert.Equal(500, Convert.ToInt32(S.Db.Scalar("SELECT COUNT(*) FROM play_history")));              // the recent list is unchanged
        Assert.Equal(1L, S.Db.Scalar("SELECT play_count FROM track_stats WHERE track_id=10"));             // lifetime stats are never trimmed
    }

    [Fact]
    public void Migration_v12_seeds_stats_from_play_history()
    {
        using var d = new TempDir(); var path = Path.Combine(d.Path, "w.db");
        var db = new Db(path);
        // build a v11 database with some history, then upgrade
        var v11 = new Db(path); using (var c = v11.Open()) for (int v = 0; v < 11; v++) Db.Exec(c, Db.Migrations[v] + $"\nPRAGMA user_version={v + 1};");
        db.Exec("INSERT INTO play_history(group_id,kind,track_id,title,artist,album,started_at) VALUES('g','track',7,'a','b','c','2026-01-01T00:00:00Z'),('g','track',7,'a','b','c','2026-03-01T00:00:00Z'),('g','remote',NULL,'x','y','z','2026-02-01T00:00:00Z')");
        db.Migrate();
        Assert.Equal(Db.Migrations.Length, db.Version());
        Assert.Equal((2, "2026-03-01T00:00:00Z"), db.Query("SELECT play_count,last_played_at FROM track_stats WHERE track_id=7", r => (r.GetInt32(0), r.GetString(1))).Single());
        Assert.Equal(1L, db.Scalar("SELECT COUNT(*) FROM track_stats"));
        Assert.Equal(1L, db.Scalar("SELECT COUNT(*) FROM sqlite_master WHERE name='track_rating'"));
    }

    [Fact]
    public async Task Ratings_api_sets_clears_and_checks()
    {
        await using var f = await ServerFixture.StartAsync(); var S = f.Server.S; var admin = f.As(f.Token(Role.Admin)); var viewer = f.As(f.Token(Role.View));
        var t = T(S.Db, "A", "X");
        Assert.Equal(HttpStatusCode.OK, (await admin.PutAsJsonAsync("/api/v1/ratings", new { trackId = t, stars = 4 })).StatusCode);
        var all = await viewer.GetJson("/api/v1/ratings"); Assert.Equal(4, all[0].GetProperty("stars").GetInt32()); Assert.Equal(t, all[0].GetProperty("trackId").GetInt64());
        Assert.Equal(4, (await viewer.GetJson($"/api/v1/tracks/{t}/stats")).GetProperty("rating").GetInt32());
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PutAsJsonAsync("/api/v1/ratings", new { trackId = t, stars = 6 })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PutAsJsonAsync("/api/v1/ratings", new { trackId = 99999, stars = 3 })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await viewer.PutAsJsonAsync("/api/v1/ratings", new { trackId = t, stars = 1 })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await admin.PutAsJsonAsync("/api/v1/ratings", new { trackId = t, stars = 0 })).StatusCode);
        Assert.Equal(0, (await viewer.GetJson("/api/v1/ratings")).GetArrayLength());
    }

    [Fact]
    public async Task Smart_rules_any_all_every_field_limit_sort_and_live_update()
    {
        await using var f = await ServerFixture.StartAsync(); var S = f.Server.S; var admin = f.As(f.Token(Role.Admin));
        var now = DateTimeOffset.UtcNow; var sp = S.Smart;
        long a = T(S.Db, "Alpha", "Miles", "Jazz", 1959, now.AddDays(-400), 300000, "flac", "/m/jazz"),
             b = T(S.Db, "Beta", "Bill", "Jazz", 1961, now.AddDays(-5), 180000, "mp3", "/m/jazz"),
             c = T(S.Db, "Gamma", "Band", "Rock", 1995, now.AddDays(-2), 240000, "mp3", "/m/rock", albumArtist: "Various"),
             d = T(S.Db, "Delta", "Band", "Rock", 1999, now.AddDays(-900), 120000, "ogg", "/m/rock");
        TrackStats.Rate(S.Db, a, 5); TrackStats.Rate(S.Db, c, 4); TrackStats.Rate(S.Db, d, 2);
        for (int i = 0; i < 3; i++) TrackStats.Play(S.Db, c, now.AddDays(-1)); TrackStats.Play(S.Db, a, now.AddDays(-300)); TrackStats.Skip(S.Db, d, now);
        S.Db.Exec("INSERT INTO favorite(kind,ref,created_at) VALUES('track',$r,'x')", ("$r", b.ToString()));
        List<long> R(string match, params SmartPlaylistService.Rule[] rules) { var r = new SmartPlaylistService.Rules { Match = match, Items = rules.ToList() }; Assert.Null(SmartPlaylistService.Clean(r)); return sp.Resolve(r).OrderBy(x => x).ToList(); }
        SmartPlaylistService.Rule X(string fld, string op, string? v = null, string? v2 = null) => new() { Field = fld, Op = op, Value = v, Value2 = v2 };
        Assert.Equal(new[] { a, b }, R("all", X("genre", "is", "jazz")));
        Assert.Equal(new[] { c, d }, R("all", X("genre", "notcontains", "jaz")));
        Assert.Equal(new[] { a, b, c }, R("any", X("genre", "is", "Jazz"), X("rating", "atleast", "4")));      // Any
        Assert.Equal(new[] { a }, R("all", X("genre", "is", "Jazz"), X("rating", "atleast", "4")));            // All
        Assert.Equal(new[] { b }, R("all", X("rating", "unrated")));
        Assert.Equal(new[] { b }, R("all", X("favorite", "is")));
        Assert.Equal(new[] { a, c, d }, R("all", X("favorite", "isnot")));
        Assert.Equal(new[] { c }, R("all", X("playcount", "atleast", "2")));
        Assert.Equal(new[] { b, d }, R("all", X("lastplayed", "never")));
        Assert.Equal(new[] { a, b, d }, R("all", X("lastplayed", "notinlast", "30")));
        Assert.Equal(new[] { c }, R("all", X("lastplayed", "inlast", "30")));
        Assert.Equal(new[] { d }, R("all", X("skipcount", "atleast", "1")));
        Assert.Equal(new[] { b, c }, R("all", X("added", "inlast", "30")));
        Assert.Equal(new[] { c, d }, R("all", X("year", "decade", "1990s")));
        Assert.Equal(new[] { a, b }, R("all", X("year", "between", "1950", "1965")));
        Assert.Equal(new[] { a }, R("all", X("length", "longer", "4:30")));
        Assert.Equal(new[] { d }, R("all", X("length", "shorter", "2.5")));
        Assert.Equal(new[] { b, c }, R("all", X("format", "is", "MP3")));
        Assert.Equal(new[] { c, d }, R("all", X("folder", "startswith", "/m/rock")));
        Assert.Equal(new[] { c }, R("all", X("albumartist", "is", "Various")));
        Assert.Equal(new[] { c, d }, R("all", X("artist", "is", "Band")));
        Assert.Equal(new[] { c }, R("all", X("artist", "contains", "vari")));        // artist also looks at the album artist (as in 0.8.x)
        // Rediscover preset: rated 4+ and not played in 6 months
        Assert.Equal(new[] { a }, R("all", X("rating", "atleast", "4"), X("lastplayed", "notinlast", "180")));
        // limit + sort
        var lim = new SmartPlaylistService.Rules { Items = new() { X("added", "inlast", "36500") }, Limit = 2, Sort = "rating" }; Assert.Null(SmartPlaylistService.Clean(lim));
        Assert.Equal(new[] { a, c }, sp.Resolve(lim));
        lim.Sort = "mostplayed"; Assert.Equal(new[] { c, a }, sp.Resolve(lim));
        lim.Sort = "recent"; Assert.Equal(new[] { c, b }, sp.Resolve(lim));
        lim.Sort = "random"; Assert.Equal(2, sp.Resolve(lim).Count);
        // no rule cap (well past the old 5), and errors
        var many = new SmartPlaylistService.Rules { Items = Enumerable.Range(0, 12).Select(_ => X("genre", "contains", "a")).ToList() }; Assert.Null(SmartPlaylistService.Clean(many));
        Assert.NotNull(SmartPlaylistService.Clean(new SmartPlaylistService.Rules { Items = new() { X("rating", "between", "1") } }));
        Assert.NotNull(SmartPlaylistService.Clean(new SmartPlaylistService.Rules { Items = new() { X("genre", "is") } }));
        Assert.NotNull(SmartPlaylistService.Clean(new SmartPlaylistService.Rules { Items = new() { X("bpm", "is", "120") } }));
        Assert.NotNull(SmartPlaylistService.Clean(new SmartPlaylistService.Rules { Items = new() { X("genre", "is", "x") }, Limit = 0 }));

        // API: save, live preview, plays on a zone, and updates live (a new rating changes the songs without editing the playlist)
        var body = new { name = "Top rated", rules = new { match = "any", items = new[] { new { field = "rating", op = "atleast", value = "4" } } } };
        var pv = await (await admin.PostAsJsonAsync("/api/v1/smart/preview", body)).Json();
        Assert.Equal(2, pv.GetProperty("count").GetInt32()); Assert.Equal(540000, pv.GetProperty("durationMs").GetInt64()); Assert.Equal(2, pv.GetProperty("rows").GetArrayLength());
        var bad = await (await admin.PostAsJsonAsync("/api/v1/smart/preview", new { rules = new { items = new[] { new { field = "genre", op = "is" } } } })).Json();
        Assert.Contains("Fill in", bad.GetProperty("error").GetString());
        var id = (await (await admin.PostAsJsonAsync("/api/v1/smart", body)).Json()).GetProperty("id").GetInt64();
        Assert.Equal(2, sp.Resolve(id).Count);
        TrackStats.Rate(S.Db, b, 5);
        Assert.Equal(3, sp.Resolve(id).Count);
        Assert.Equal(HttpStatusCode.OK, (await admin.PostAsJsonAsync("/api/v1/queue/add", new { kind = "smart", id })).StatusCode);
        Assert.Equal(3, S.Conductor.Queue().Count);
        var list = await admin.GetJson("/api/v1/smart"); Assert.Equal("any", list[0].GetProperty("rules").GetProperty("match").GetString());
    }

    [Fact]
    public async Task Smart_playlists_saved_by_0_8_are_upgraded_without_loss()
    {
        await using var f = await ServerFixture.StartAsync(); var S = f.Server.S;
        var now = DateTimeOffset.UtcNow;
        long j1 = T(S.Db, "J1", "Miles", "Cool Jazz", 1959, now.AddDays(-400)), j2 = T(S.Db, "J2", "Bill", "Jazz", 1961), r1 = T(S.Db, "R1", "Band", "Rock", 1995, albumArtist: "Miles Tribute");
        // exactly what 0.8.1 wrote
        S.Db.SetSetting("smart.playlists", """[{"id":1,"name":"Old jazz","rules":{"genre":"jazz","genreMatch":"contains","yearMin":1950,"yearMax":1960,"addedDays":null,"notPlayedDays":30,"artist":null},"updatedAt":"x"},{"id":2,"name":"Miles","rules":{"genre":null,"genreMatch":"contains","yearMin":null,"yearMax":null,"addedDays":null,"notPlayedDays":null,"artist":"mil"},"updatedAt":"y"}]""");
        var fresh = new SmartPlaylistService(S.Db);
        Assert.Equal(new[] { j1 }, fresh.Resolve(1));
        Assert.Equal(new[] { j1, r1 }.OrderBy(x => x), fresh.Resolve(2).OrderBy(x => x));       // artist or album artist, like 0.8.x
        var l = fresh.All(); Assert.Equal(new[] { "Old jazz", "Miles" }, l.Select(x => x.Name));
        Assert.Equal(new[] { "genre", "year", "lastplayed" }, l[0].Rules.Items!.Select(x => x.Field)); Assert.Equal("between", l[0].Rules.Items![1].Op);
        Assert.DoesNotContain("genreMatch", S.Db.Setting("smart.playlists"));       // stored in the new form
        Assert.Equal(new[] { j1 }, new SmartPlaylistService(S.Db).Resolve(1));       // and reads back the same
        _ = j2;
    }
}
