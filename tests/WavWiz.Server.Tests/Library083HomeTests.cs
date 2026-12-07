using WavWiz.Server.Features;
using WavWiz.Server.Library;
namespace WavWiz.Server.Tests;

/// <summary>0.8.3 Home shelves built from the play stats: On repeat, Haven't heard in a while, Top rated.</summary>
public class Library083HomeTests
{
    static long T(Db db, string title, string artist, string album)
        => db.Insert("INSERT INTO track(path,root_id,size,mtime,title,artist,album_artist,album,duration_ms,year,added_at,search,folder,bits,sample_rate,bitrate,track_no) VALUES($p,1,1,1,$t,$a,$a,$al,200000,2000,$d,$t,'/m',16,44100,900,1)",
            ("$p", "/m/" + Guid.NewGuid() + ".flac"), ("$t", title), ("$a", artist), ("$al", album), ("$d", DateTimeOffset.UtcNow.ToString("O")));
    static void Plays(Db db, long id, int n, DateTimeOffset last) { for (int i = 0; i < n; i++) TrackStats.Play(db, id, last); }

    [Fact]
    public void On_repeat_is_most_played_albums_whose_latest_play_was_in_the_last_30_days()
    {
        using var d = new TempDir(); var db = new Db(Path.Combine(d.Path, "w.db")); db.Migrate(); var lib = new LibraryService(db); var now = DateTimeOffset.UtcNow;
        long e = T(db, "e", "Art", "Heavy Rotation"), a = T(db, "a", "Art", "Steady"), b = T(db, "b", "Art", "Once Only"), c = T(db, "c", "Art", "Old Obsession"), x = T(db, "x", "Art", "Two Songs 1"), y = T(db, "y", "Art", "Two Songs 1");
        Plays(db, e, 6, now.AddDays(-1)); Plays(db, a, 3, now.AddDays(-2)); Plays(db, b, 1, now);              // one play is not "on repeat"
        Plays(db, c, 9, now.AddDays(-40));                                                                    // lots of plays, but not lately
        Plays(db, x, 1, now.AddDays(-5)); Plays(db, y, 1, now.AddDays(-6));                                   // plays add up across an album's songs
        var h = lib.Home(Array.Empty<long>(), now: now);
        Assert.Equal(new[] { "Heavy Rotation", "Steady", "Two Songs 1" }, h.OnRepeat.Select(s => s.Album.Album));
        Assert.Equal(new[] { 6, 3, 2 }, h.OnRepeat.Select(s => s.Plays));
        Assert.NotNull(h.OnRepeat[0].LastPlayed);
        Assert.DoesNotContain("Old Obsession", h.Stale.Select(s => s.Album.Album));
    }

    [Fact]
    public void Havent_heard_in_a_while_is_songs_played_3_or_more_times_and_not_for_3_months_most_played_first()
    {
        using var d = new TempDir(); var db = new Db(Path.Combine(d.Path, "w.db")); db.Migrate(); var lib = new LibraryService(db); var now = DateTimeOffset.UtcNow;
        long f = T(db, "f", "Art", "Loved Long Ago"), g = T(db, "g", "Art", "Also Loved"), h2 = T(db, "h", "Art", "Played Twice"), i = T(db, "i", "Art", "Recent Favorite");
        Plays(db, f, 4, now.AddDays(-100)); Plays(db, g, 3, now.AddDays(-400)); Plays(db, h2, 2, now.AddDays(-200)); Plays(db, i, 8, now.AddDays(-50));
        var h = lib.Home(Array.Empty<long>(), now: now);
        Assert.Equal(new[] { "Loved Long Ago", "Also Loved" }, h.Stale.Select(s => s.Album.Album));
        Assert.Equal(new[] { 4, 3 }, h.Stale.Select(s => s.Plays));
        Assert.DoesNotContain("Recent Favorite", h.Stale.Select(s => s.Album.Album));   // played 50 days ago: not yet
        Assert.DoesNotContain("Played Twice", h.Stale.Select(s => s.Album.Album));      // only 2 plays
    }

    [Fact]
    public void Top_rated_is_albums_with_a_4_or_5_star_song_best_rating_then_most_good_songs_first_and_each_shelf_is_empty_with_no_data()
    {
        using var d = new TempDir(); var db = new Db(Path.Combine(d.Path, "w.db")); db.Migrate(); var lib = new LibraryService(db);
        var none = lib.Home(Array.Empty<long>());
        Assert.Empty(none.OnRepeat); Assert.Empty(none.Stale); Assert.Empty(none.TopRated);
        long p = T(db, "p", "Art", "One Gem"), q1 = T(db, "q1", "Art", "Solid"), q2 = T(db, "q2", "Art", "Solid"), q3 = T(db, "q3", "Art", "Solid"), z = T(db, "z", "Art", "Meh"), r1 = T(db, "r1", "Art", "Five And Four"), r2 = T(db, "r2", "Art", "Five And Four");
        TrackStats.Rate(db, p, 5); TrackStats.Rate(db, q1, 4); TrackStats.Rate(db, q2, 4); TrackStats.Rate(db, q3, 4); TrackStats.Rate(db, z, 3); TrackStats.Rate(db, r1, 5); TrackStats.Rate(db, r2, 4);
        var h = lib.Home(Array.Empty<long>());
        Assert.Equal(new[] { "Five And Four", "One Gem", "Solid" }, h.TopRated.Select(s => s.Album.Album));   // 5-star albums first (most 4-5 star songs first), then 4-star
        Assert.Equal(new[] { 2, 1, 3 }, h.TopRated.Select(s => s.Plays));                                     // for this shelf "plays" carries how many 4-5 star songs
        Assert.Null(h.TopRated[0].LastPlayed);
    }

    [Fact]
    public async Task The_home_endpoint_returns_the_three_new_shelves()
    {
        await using var f = await ServerFixture.StartAsync(); var S = f.Server.S; var viewer = f.As(f.Token(Role.View)); var now = DateTimeOffset.UtcNow;
        long a = T(S.Db, "a", "Ann", "Repeat Me"); Plays(S.Db, a, 3, now.AddDays(-1)); TrackStats.Rate(S.Db, a, 5);
        var j = await viewer.GetJson("/api/v1/library/home");
        Assert.Equal("Repeat Me", j.GetProperty("onRepeat")[0].GetProperty("album").GetProperty("album").GetString());
        Assert.Equal(3, j.GetProperty("onRepeat")[0].GetProperty("plays").GetInt32());
        Assert.Equal("Repeat Me", j.GetProperty("topRated")[0].GetProperty("album").GetProperty("album").GetString());
        Assert.Equal(0, j.GetProperty("stale").GetArrayLength());
    }
}
