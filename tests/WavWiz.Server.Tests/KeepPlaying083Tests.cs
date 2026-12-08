using WavWiz.Server.Api;
using WavWiz.Server.Media;
using WavWiz.Server.Playback;
namespace WavWiz.Server.Tests;

/// <summary>0.8.3: Start station and Similar music put genre first, aim for 20 opening songs, and use the same rules when the queue runs dry.</summary>
public class KeepPlaying083Tests
{
    [Fact]
    public async Task Similar_puts_exact_genre_ahead_of_related_genres_and_unrelated()
    {
        await using var f = await ServerFixture.StartAsync(); var S = f.Server.S; var db = S.Db;
        long seed = KeepPlayingTests.Track(db, "Seed", "Seedy", "Jazz", 1992);
        var jazz = Enumerable.Range(0, 6).Select(i => KeepPlayingTests.Track(db, "J" + i, "Jazz " + i, "Jazz", 1990 + i)).ToList();
        var cousins = new[] { KeepPlayingTests.Track(db, "AJ", "Acid", "Acid Jazz", 1993), KeepPlayingTests.Track(db, "SJ", "Smooth", "Smooth Jazz", 1991) };
        var country = Enumerable.Range(0, 8).Select(i => KeepPlayingTests.Track(db, "C" + i, "Country " + i, "Country", 1980)).ToList();
        var last = S.Conductor.TracksToItems(new[] { seed }).Single(); var q = new List<QueueItem> { last };
        var firstSix = new List<long>();
        for (int i = 0; i < 6; i++)
        {
            var p = S.Keep.SimilarPick("genre", last, q)!.Value;
            firstSix.Add(p); last = S.Conductor.TracksToItems(new[] { p }).Single(); q.Add(last);
        }
        Assert.Equal(jazz.OrderBy(x => x), firstSix.OrderBy(x => x));   // all exact Jazz before Acid/Smooth Jazz or Country
        var nextTwo = new List<long>();
        for (int i = 0; i < 2; i++)
        {
            var p = S.Keep.SimilarPick("genre", last, q)!.Value;
            nextTwo.Add(p); last = S.Conductor.TracksToItems(new[] { p }).Single(); q.Add(last);
        }
        Assert.Equal(cousins.OrderBy(x => x), nextTwo.OrderBy(x => x));   // related Jazz words next
        // 0.8.3 (Trevor): never an unrelated genre (Country) after the Jazz family runs out - a shorter relevant queue beats random songs
        Assert.Null(S.Keep.SimilarPick("genre", last, q));
        Assert.DoesNotContain(country, x => firstSix.Contains(x) || nextTwo.Contains(x));
    }

    [Fact]
    public async Task Start_station_fills_at_least_20_songs_when_the_library_can_and_does_not_repeat()
    {
        await using var f = await ServerFixture.StartAsync(); var S = f.Server.S; var admin = f.As(f.Token(Role.Admin));
        KeepPlayingTests.Track(S.Db, "Seed", "Anchor", "Soul", 1975);
        for (int i = 0; i < 28; i++) KeepPlayingTests.Track(S.Db, "Soul " + i, "Singer " + i, "Soul", 1970 + (i % 10));
        for (int i = 0; i < 8; i++) KeepPlayingTests.Track(S.Db, "Folk " + i, "Folkie " + i, "Folk", 1965);
        var r = await admin.PostAsJsonAsync("/api/v1/stream/station", new { artist = "Anchor" });
        Assert.Equal(System.Net.HttpStatusCode.OK, r.StatusCode);
        var j = await r.Json();
        int queued = j.GetProperty("queued").GetInt32();
        Assert.True(queued >= 20, "queued " + queued);
        Assert.InRange(queued, 20, 1 + PlaybackApi.StationPicks);
        var items = (await admin.GetJson("/api/v1/queue")).GetProperty("items");
        var titles = items.EnumerateArray().Select(x => x.GetProperty("title").GetString()!).ToList();
        var artists = items.EnumerateArray().Select(x => x.GetProperty("artist").GetString()!).ToList();
        Assert.Equal(titles.Count, titles.Distinct().Count());
        for (int i = 1; i < artists.Count; i++) Assert.NotEqual(artists[i - 1], artists[i]);   // no same artist back to back
        Assert.Equal("similar", j.GetProperty("keep").GetString());
    }

    [Fact]
    public async Task Start_station_on_a_small_library_uses_what_exists_and_does_not_repeat()
    {
        await using var f = await ServerFixture.StartAsync(); var S = f.Server.S; var admin = f.As(f.Token(Role.Admin));
        for (int i = 0; i < 8; i++) KeepPlayingTests.Track(S.Db, "T" + i, "Artist " + i, "Rock", 2000 + i);
        var j = await (await admin.PostAsJsonAsync("/api/v1/stream/station", new { artist = "Artist 0" })).Json();
        int queued = j.GetProperty("queued").GetInt32();
        Assert.Equal(8, queued);   // the whole library, no padding repeats
        var titles = (await admin.GetJson("/api/v1/queue")).GetProperty("items").EnumerateArray().Select(x => x.GetProperty("title").GetString()).ToList();
        Assert.Equal(8, titles.Distinct().Count());
    }

    [Fact]
    public async Task Similar_music_tops_up_from_the_last_songs_genres_when_the_queue_runs_dry()
    {
        await using var f = await ServerFixture.StartAsync(); var S = f.Server.S; var db = S.Db;
        var jazz = Enumerable.Range(0, 5).Select(i => KeepPlayingTests.Track(db, "J" + i, "Jazz " + i, "Jazz", 1991)).ToList();
        var country = Enumerable.Range(0, 8).Select(i => KeepPlayingTests.Track(db, "C" + i, "Country " + i, "Country", 1982)).ToList();
        // a short ending queue of Jazz (as when Similar music is on and the last songs are about to run out) — not a Start station session
        Assert.False(S.Keep.IsStation("dry"));
        var q = jazz.Take(2).Select(id => S.Conductor.TracksToItems(new[] { id }).Single()).ToList();
        var last = q[^1];
        var picks = new List<long>();
        for (int i = 0; i < 3; i++)
        {
            var p = S.Keep.SimilarPick("dry", last, q)!.Value;
            picks.Add(p); last = S.Conductor.TracksToItems(new[] { p }).Single(); q.Add(last);
        }
        Assert.All(picks, id => Assert.Contains(id, jazz));
        Assert.DoesNotContain(picks, id => country.Contains(id));
    }
}
