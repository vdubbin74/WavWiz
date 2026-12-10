using WavWiz.Server.Features;
using WavWiz.Server.Media;
namespace WavWiz.Server.Tests;

/// <summary>0.8.4 (Trevor): Keep playing "Similar music" after a whole Metallica album went to rap. Picks now follow a weighted profile of the
/// recent session (genre family + main artists), and "related artists" from the play history / playlists only count inside that genre family.</summary>
public class KeepPlaying084SessionTests
{
    static readonly string[] SmII = { "Nothing Else Matters", "Until It Sleeps", "For Whom The Bell Tolls", "Minus Human", "Wherever I May Roam", "Outlaw Torn", "Sad But True", "One", "Enter Sandman", "Battery" };

    /// <summary>Library: 10 Metallica S&amp;M Disc II (Rock) + more Metallica rock, other rock artists, and a lot of rap.</summary>
    static (List<long> Session, List<long> Rock, List<long> Rap, List<long> RapArtistsSample) Library(WavWiz.Server.Db db)
    {
        var session = SmII.Select(t => KeepPlayingTests.Track(db, t, "Metallica", "Rock", 1999)).ToList();
        var rock = new List<long>();
        foreach (var t in new[] { "Master of Puppets", "Fade to Black", "The Unforgiven", "Seek & Destroy" }) rock.Add(KeepPlayingTests.Track(db, t, "Metallica", "Rock", 1986));
        foreach (var a in new[] { "Megadeth", "Iron Maiden", "Judas Priest", "Pantera", "Slayer" })
            for (int i = 0; i < 3; i++) rock.Add(KeepPlayingTests.Track(db, a + " " + i, a, i == 2 ? "Heavy Metal" : "Rock", 1990));
        var rap = new List<long>();
        foreach (var (a, ts) in new[] { ("2Pac", new[] { "Good Life", "Dear Mama", "California Love" }), ("Snoop Dogg", new[] { "Gin & Juice", "Drop It Like It's Hot", "Who Am I" }),
                                       ("Bone Thugs-N-Harmony", new[] { "Notorious Thugs", "Tha Crossroads", "1st of tha Month" }), ("Dr. Dre", new[] { "Still D.R.E.", "Nuthin' but a G Thang", "Forgot About Dre" }) })
            foreach (var t in ts) rap.Add(KeepPlayingTests.Track(db, t, a, "Rap", 1998));
        return (session, rock, rap, rap);
    }

    /// <summary>Make 2Pac a "related artist" of Metallica the way the code finds them: both are on one playlist.</summary>
    static void LinkOnPlaylist(WavWiz.Server.Db db, long a, long b)
    {
        var pid = db.Insert("INSERT INTO playlist(name,created_at,updated_at) VALUES('Mix','x','x')");
        db.Exec("INSERT INTO playlist_item(playlist_id,position,track_id) VALUES($p,0,$a)", ("$p", pid), ("$a", a));
        db.Exec("INSERT INTO playlist_item(playlist_id,position,track_id) VALUES($p,1,$b)", ("$p", pid), ("$b", b));
    }

    static List<QueueItem> Items(ServerFixture f, IEnumerable<long> ids) => ids.Select(id => f.Server.S.Conductor.TracksToItems(new[] { id }).Single()).ToList();

    [Fact]
    public async Task Ten_clean_Metallica_rock_tracks_with_a_rap_playlist_neighbour_still_get_rock_picks()
    {
        await using var f = await ServerFixture.StartAsync(); var S = f.Server.S;
        var (session, rock, rap, _) = Library(S.Db);
        LinkOnPlaylist(S.Db, session[0], rap[0]);   // 2Pac is a playlist neighbour of Metallica
        var q = Items(f, session); var last = q[^1];   // Battery playing, nothing after it
        var picks = new List<long>();
        for (int i = 0; i < 6; i++)
        {
            var p = S.Keep.SimilarPick("basement", last, q);
            Assert.NotNull(p);
            picks.Add(p!.Value);
            last = S.Conductor.TracksToItems(new[] { p.Value }).Single() with { Origin = KeepPlayingService.Origin };
            q.Add(last);
        }
        Assert.DoesNotContain(picks, id => rap.Contains(id));
        Assert.All(picks, id => Assert.Contains(id, rock));
        Assert.Equal(picks.Count, picks.Distinct().Count());   // no repeats
    }

    [Fact]
    public async Task Session_profile_outvotes_one_outlier_and_the_keep_playing_songs_already_added()
    {
        await using var f = await ServerFixture.StartAsync(); var S = f.Server.S;
        var (session, rock, rap, _) = Library(S.Db);
        var q = Items(f, session);
        // one odd Rap song the user queued at the end, then two rap songs Keep playing already added: the playing song is rap
        var odd = rap[0]; q.Add(Items(f, new[] { odd }).Single());
        foreach (var r in rap.Skip(3).Take(2)) q.Add(Items(f, new[] { r }).Single() with { Origin = KeepPlayingService.Origin });
        var last = q[^1];
        var picks = new List<long>();
        for (int i = 0; i < 4; i++)
        {
            var p = S.Keep.SimilarPick("drift", last, q);
            Assert.NotNull(p);
            picks.Add(p!.Value);
            last = S.Conductor.TracksToItems(new[] { p.Value }).Single() with { Origin = KeepPlayingService.Origin };
            q.Add(last);
        }
        Assert.All(picks, id => Assert.Contains(id, rock));
    }

    [Fact]
    public async Task Small_library_with_no_genre_tags_still_picks_something_new()
    {
        await using var f = await ServerFixture.StartAsync(); var S = f.Server.S;
        var ids = Enumerable.Range(0, 5).Select(i => KeepPlayingTests.Track(S.Db, "T" + i, "Artist " + i, "", 2000)).ToList();
        var q = Items(f, ids.Take(2)); var last = q[^1];
        var p = S.Keep.SimilarPick("small", last, q);
        Assert.NotNull(p);
        Assert.DoesNotContain(p!.Value, ids.Take(2));
    }


    [Fact]
    public async Task Station_from_a_rap_song_stops_steering_once_the_queue_is_replaced_with_Metallica()
    {
        await using var f = await ServerFixture.StartAsync(); var S = f.Server.S;
        var (session, rock, rap, _) = Library(S.Db);
        // an earlier rap station: Keep playing = Similar music with the station rules and 2Pac as the fixed seed
        var rapQueue = Items(f, rap.Take(4));
        S.Keep.Set("stale", "similar", null);
        S.Keep.MarkStation("stale"); S.Keep.SetStationSeed("stale", rapQueue[0]);
        // the user clears the queue and plays the Metallica album, Keep playing stays on
        var q = Items(f, session); var last = q[^1];
        var picks = new List<long>();
        for (int i = 0; i < 6; i++)
        {
            var p = S.Keep.SimilarPick("stale", last, q);
            Assert.NotNull(p);
            picks.Add(p!.Value);
            last = S.Conductor.TracksToItems(new[] { p.Value }).Single() with { Origin = KeepPlayingService.Origin };
            q.Add(last);
        }
        Assert.DoesNotContain(picks, id => rap.Contains(id));
        Assert.All(picks, id => Assert.Contains(id, rock));
        Assert.False(S.Keep.IsStation("stale"));
    }

    [Fact]
    public async Task Station_keeps_its_fixed_seed_while_its_own_songs_are_still_queued()
    {
        await using var f = await ServerFixture.StartAsync(); var S = f.Server.S;
        var (_, _, rap, _) = Library(S.Db);
        var rapQueue = Items(f, rap.Take(4));
        S.Keep.MarkStation("stay"); S.Keep.SetStationSeed("stay", rapQueue[0]);
        var p = S.Keep.SimilarPick("stay", rapQueue[^1], rapQueue);
        Assert.NotNull(p);
        Assert.Contains(p!.Value, rap);
        Assert.True(S.Keep.IsStation("stay"));
    }
}
