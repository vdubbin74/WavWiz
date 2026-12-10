using System.Text.Json;
using WavWiz.Server.Features;
using WavWiz.Server.Media;
using WavWiz.Server.Playback;
using Xunit.Abstractions;
namespace WavWiz.Server.Tests;

/// <summary>0.8.1 HWMP-34: Keep playing "Similar music" must not loop a few songs. Long simulated runs on a mock library (and, when WW_KEEP_SAMPLE points at an
/// anonymised export of a real library's metadata, on that): unique-track ratio, no repeat inside the window, spread across artists, no dead end.</summary>
public class KeepVariety081Tests(ITestOutputHelper o)
{
    static readonly string[] RockFam = { "Rock", "Alternative Rock", "Hard Rock", "Metal" }, PopFam = { "Pop", "Dance Pop", "Soul and R&B" }, OtherFam = { "Jazz", "Country", "Rap & Hip-Hop", "Electronica" };

    /// <summary>A skewed mock library like a real one: most artists have 1-3 songs, 15% of artists have no genre, 8% say "Other", 10% have no year.</summary>
    static (List<long> Ids, Dictionary<long, string> Artist) MockLibrary(Db db, int artists, int seed)
    {
        var rng = new Random(seed); var ids = new List<long>(); var art = new Dictionary<long, string>();
        for (int a = 0; a < artists; a++)
        {
            double d = rng.NextDouble(); int n = d < .55 ? 1 : d < .70 ? 2 : d < .80 ? 3 : d < .88 ? rng.Next(4, 6) : rng.Next(6, 13);
            double g = rng.NextDouble(); var fam = a % 3 == 0 ? RockFam : a % 3 == 1 ? PopFam : OtherFam;
            string genre = g < .15 ? "" : g < .23 ? "Other" : fam[rng.Next(fam.Length)]; int yr = 1970 + rng.Next(50); bool noYear = rng.NextDouble() < .10;
            for (int k = 0; k < n; k++) { var id = KeepPlayingTests.Track(db, $"Song {a}-{k}", $"Artist {a}", genre, noYear ? null : yr + rng.Next(-2, 3)); ids.Add(id); art[id] = $"Artist {a}"; }
        }
        return (ids, art);
    }

    sealed record Stats(int Picks, int Nulls, double Unique, int WindowRepeats, int Artists, double TopShare, int MaxRun, int DistinctLast100, int Inside3h);

    /// <summary>One long Keep playing session: <paramref name="queueGrows"/> = the queue keeps every song (as the real queue does) or only holds the playing one (cleared / restarted).</summary>
    static Stats Simulate(KeepPlayingService keep, Conductor cond, Db db, Dictionary<long, string> art, long seedTrack, int picks, bool queueGrows, int rngSeed, string gid)
    {
        var rng = new Random(rngSeed); typeof(KeepPlayingService).GetProperty("Rng")?.SetValue(keep, new Random(rngSeed)); keep.Roll = () => rng.NextDouble();
        var clock = new DateTime(2026, 12, 4, 8, 0, 0, DateTimeKind.Utc); keep.Clock = () => clock;
        var last = cond.TracksToItems(new[] { seedTrack }).Single(); var q = new List<QueueItem> { last };
        var seq = new List<long> { seedTrack }; int nulls = 0;
        db.Insert("INSERT INTO play_history(group_id,kind,track_id,title,artist,album,duration_ms,started_at) VALUES($g,'track',$t,$ti,$a,'Al',200000,$s)", ("$g", gid), ("$t", seedTrack), ("$ti", last.Title), ("$a", last.Artist), ("$s", clock.AddMinutes(-3.5).ToString("O")));   // the song playing now is in the history, as in real use
        for (int i = 0; i < picks; i++)
        {
            var id = keep.SimilarPick(gid, last, queueGrows ? q : new List<QueueItem> { last });
            if (id == null) { nulls++; continue; }
            last = cond.TracksToItems(new[] { id.Value }).Single() with { Origin = KeepPlayingService.Origin };   // 0.8.4: the real queue marks Keep playing's own adds
            seq.Add(id.Value); q.Add(last);
            db.Insert("INSERT INTO play_history(group_id,kind,track_id,title,artist,album,duration_ms,started_at) VALUES($g,'track',$t,$ti,$a,'Al',200000,$s)", ("$g", gid), ("$t", id.Value), ("$ti", last.Title), ("$a", last.Artist), ("$s", clock.ToString("O")));
            clock = clock.AddMinutes(3.5);
        }
        int win = 0, in3h = 0; for (int i = 1; i < seq.Count; i++) { if (seq.Skip(Math.Max(0, i - 50)).Take(Math.Min(50, i)).Contains(seq[i])) win++; if (seq.Skip(Math.Max(0, i - 51)).Take(Math.Min(51, i)).Contains(seq[i])) in3h++; }
        var names = seq.Skip(1).Select(x => art[x]).ToList(); int run = 1, maxRun = 1; for (int i = 1; i < names.Count; i++) { run = names[i] == names[i - 1] ? run + 1 : 1; maxRun = Math.Max(maxRun, run); }
        var top = names.GroupBy(x => x).Max(g => g.Count()) / (double)Math.Max(1, names.Count);
        return new Stats(picks, nulls, seq.Skip(1).Distinct().Count() / (double)Math.Max(1, seq.Count - 1), win, names.Distinct().Count(), top, maxRun, seq.TakeLast(100).Distinct().Count(), in3h);
    }

    void Say(string s) { o.WriteLine(s); if (Environment.GetEnvironmentVariable("WW_KEEP_OUT") is { Length: > 0 } f) File.AppendAllText(f, s + Environment.NewLine); }
    static string Fmt(Stats s) => $"unique {s.Unique:P0}  repeats-in-last-50 {s.WindowRepeats}  repeats-in-3h {s.Inside3h}  artists {s.Artists}  top-artist {s.TopShare:P1}  max-same-artist-run {s.MaxRun}  distinct-in-last-100 {s.DistinctLast100}  nothing-to-play {s.Nulls}";

    /// <summary>Mean of the per-run numbers over several starting songs (the first four are the worst cases: a one-song artist with no genre).</summary>
    void Report(string label, List<Stats> all)
    {
        Say($"[{label}] runs {all.Count}: unique {all.Average(s => s.Unique):P1} (worst {all.Min(s => s.Unique):P1}); repeats-in-last-50 total {all.Sum(s => s.WindowRepeats)} (worst run {all.Max(s => s.WindowRepeats)}); repeats-in-3h total {all.Sum(s => s.Inside3h)}; " +
            $"artists/{all[0].Picks} picks avg {all.Average(s => s.Artists):F0} (worst {all.Min(s => s.Artists)}); top-artist share avg {all.Average(s => s.TopShare):P1} (worst {all.Max(s => s.TopShare):P1}); max same-artist run {all.Max(s => s.MaxRun)}; distinct-in-last-100 avg {all.Average(s => s.DistinctLast100):F0} (worst {all.Min(s => s.DistinctLast100)}); nothing-to-play {all.Sum(s => s.Nulls)}");
    }

    static void AssertVariety(List<Stats> all, bool queueGrows)
    {
        Assert.All(all, s => Assert.Equal(0, s.Nulls));
        Assert.All(all, s => Assert.Equal(0, s.WindowRepeats));                       // no song inside the last 50
        Assert.All(all, s => Assert.Equal(0, s.Inside3h));                            // ... or inside about 3 hours
        // 0.8.3 (Trevor): genre-first, no random fallback. Similar music stays inside the seed's genre family, so with the queue cleared a family
        // smaller than 200 songs comes round again after the 50-song window, and fewer artists are heard than the 0.8.1 whole-library walk.
        Assert.All(all, s => Assert.True(s.Unique >= (queueGrows ? .98 : .70), "unique " + s.Unique));
        Assert.All(all, s => Assert.True(s.MaxRun <= 2, "same artist run " + s.MaxRun));   // at most two back to back
        Assert.All(all, s => Assert.True(s.TopShare <= .08, "one artist took " + s.TopShare));
        Assert.All(all, s => Assert.True(s.Artists >= 35, "artists " + s.Artists));
        Assert.All(all, s => Assert.True(s.DistinctLast100 >= 95, "distinct in last 100 " + s.DistinctLast100));
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Long_run_on_a_mock_library_stays_varied(bool queueGrows)
    {
        await using var f = await ServerFixture.StartAsync(); var S = f.Server.S;
        var (ids, art) = MockLibrary(S.Db, 160, 7);
        // starting songs: one-song artists with no genre first (the old dead end), then ordinary ones
        var loneNoGenre = ids.GroupBy(x => art[x]).Where(g => g.Count() == 1).Select(g => g.Single()).Where(x => (S.Db.Scalar("SELECT COALESCE(genre,'') FROM track WHERE id=$i", ("$i", x)) as string ?? "") is "" or "Other").Take(4).ToList();
        var starts = loneNoGenre.Concat(ids.Where((_, i) => i % 53 == 0).Take(12)).ToList(); Assert.True(starts.Count >= 12);
        var all = new List<Stats>(); int n = 0;
        foreach (var s0 in starts) { var st = Simulate(S.Keep, S.Conductor, S.Db, art, s0, 200, queueGrows, 100 + n, "sim" + (queueGrows ? "q" : "n") + n); all.Add(st); n++; }
        string tag = $"mock {ids.Count} songs / 160 artists, 200 picks, queue {(queueGrows ? "grows" : "cleared")}";
        Report(tag + " - starts on a one-song artist with no genre", all.Take(loneNoGenre.Count).ToList()); Report(tag + " - ordinary starts", all.Skip(loneNoGenre.Count).ToList());
        // 0.8.3 (Trevor): no random fallback. In this mock, Jazz and Country have fewer songs than the 50-song window and no related family
        // in the library, so Similar music from those seeds plays the family and then stops instead of drifting into Rock / Pop.
        string G(long id) => S.Db.Scalar("SELECT COALESCE(genre,'') FROM track WHERE id=$i", ("$i", id)) as string ?? "";
        bool small(long id) => G(id) is "Jazz" or "Country";
        var full = all.Where((_, i) => !small(starts[i])).ToList(); var stops = all.Where((_, i) => small(starts[i])).ToList();
        AssertVariety(full, queueGrows);
        Assert.All(stops, s => { Assert.Equal(0, s.WindowRepeats); Assert.True(s.MaxRun <= 2); Assert.True(s.Picks - s.Nulls >= 5, "played " + (s.Picks - s.Nulls)); });
    }

    [Fact]
    public async Task A_few_songs_with_no_metadata_widen_to_the_whole_library_instead_of_looping()
    {
        await using var f = await ServerFixture.StartAsync(); var S = f.Server.S; var db = S.Db;
        var x = new[] { KeepPlayingTests.Track(db, "X1", "Xena", ""), KeepPlayingTests.Track(db, "X2", "Xena", ""), KeepPlayingTests.Track(db, "X3", "Xena", "") };
        var rest = Enumerable.Range(0, 40).Select(i => KeepPlayingTests.Track(db, "R" + i, "Rest " + i, i % 2 == 0 ? "Other" : "")).ToList();
        var art = x.ToDictionary(i => i, _ => "Xena"); foreach (var r in rest) art[r] = "R" + r;
        var st = Simulate(S.Keep, S.Conductor, db, art, x[0], 40, true, 5, "g1");
        Assert.Equal(0, st.Nulls); Assert.Equal(1.0, st.Unique);   // every pick new: the old pool of 2 songs was replayed for ever
        Assert.True(st.Artists >= 30, "artists " + st.Artists);
    }

    [Fact]
    public async Task The_window_survives_a_restart_because_it_is_read_from_the_play_history()
    {
        await using var f = await ServerFixture.StartAsync(); var S = f.Server.S; var db = S.Db;
        var ids = Enumerable.Range(0, 70).Select(i => KeepPlayingTests.Track(db, "S" + i, "Artist " + i, "Jazz")).ToList();
        var now = DateTime.UtcNow; for (int i = 0; i < 50; i++) db.Insert("INSERT INTO play_history(group_id,kind,track_id,title,artist,album,duration_ms,started_at) VALUES('g','track',$t,$ti,$a,'Al',200000,$s)", ("$t", ids[i]), ("$ti", "S" + i), ("$a", "Artist " + i), ("$s", now.AddHours(-5).AddMinutes(i).ToString("O")));   // 5 h ago: outside 3 h but inside the last 50
        var fresh = new KeepPlayingService(db, S.Registry, new EventHub());   // as after a restart: no memory of its own picks
        var last = S.Conductor.TracksToItems(new[] { ids[69] }).Single(); var seen = new HashSet<long>();
        for (int i = 0; i < 19; i++) { var p = fresh.SimilarPick("g", last, new List<QueueItem> { last })!.Value; Assert.DoesNotContain(p, ids.Take(50)); Assert.True(seen.Add(p)); last = S.Conductor.TracksToItems(new[] { p }).Single(); }
    }

    [Fact]
    public async Task A_library_smaller_than_the_window_still_plays_the_longest_ago_song_and_never_the_same_one_twice_in_a_row()
    {
        await using var f = await ServerFixture.StartAsync(); var S = f.Server.S; var db = S.Db;
        var ids = Enumerable.Range(0, 8).Select(i => KeepPlayingTests.Track(db, "T" + i, "Artist " + i, "Rock")).ToList(); var art = ids.ToDictionary(i => i, i => "A" + i);
        var st = Simulate(S.Keep, S.Conductor, db, art, ids[0], 80, true, 3, "tiny");
        Assert.Equal(0, st.Nulls); Assert.Equal(8, st.Artists);   // everything gets played, in rotation
        Assert.NotNull(S.Keep.SimilarPick("none", null, new List<QueueItem>()));   // no seed at all still answers
    }

    [Fact]
    public async Task Related_genre_words_and_artists_heard_together_come_before_the_rest_of_the_library()
    {
        await using var f = await ServerFixture.StartAsync(); var S = f.Server.S; var db = S.Db;
        long seed = KeepPlayingTests.Track(db, "Seed", "Seedy", "Rock", 1995);
        var rockish = new[] { KeepPlayingTests.Track(db, "H1", "Hard Guys", "Hard Rock"), KeepPlayingTests.Track(db, "H2", "Alt Gals", "Alternative Rock"), KeepPlayingTests.Track(db, "H3", "Punk Pals", "Punk Rock") };
        var jazz = Enumerable.Range(0, 12).Select(i => KeepPlayingTests.Track(db, "J" + i, "Jazz " + i, "Jazz", 1950)).ToList();
        var last = S.Conductor.TracksToItems(new[] { seed }).Single(); S.Keep.Roll = () => 0.99;
        var firstThree = new List<long>(); var q = new List<QueueItem> { last };
        for (int i = 0; i < 3; i++) { var p = S.Keep.SimilarPick("rel", last, q)!.Value; firstThree.Add(p); last = S.Conductor.TracksToItems(new[] { p }).Single(); q.Add(last); }
        Assert.Equal(rockish.OrderBy(x => x), firstThree.OrderBy(x => x));   // the three Rock-word songs (shared word, not the exact genre) before any Jazz
        // an artist heard on the same playlist as the seed's artist is a neighbour even with a different genre
        long joe = KeepPlayingTests.Track(db, "Joe's", "Joe Jazz", "Jazz", 1950); var seed2 = KeepPlayingTests.Track(db, "Seed2", "Lonely Pop", "Polka", 1988);
        var pl = db.Insert("INSERT INTO playlist(name,created_at,updated_at) VALUES('Mix','x','x')"); db.Exec("INSERT INTO playlist_item(playlist_id,position,track_id) VALUES($p,0,$t),($p,1,$u)", ("$p", pl), ("$t", seed2), ("$u", joe));
        var p2 = S.Keep.SimilarPick("co", S.Conductor.TracksToItems(new[] { seed2 }).Single(), new List<QueueItem>());
        Assert.Equal(joe, p2);
    }

    [Fact]
    public async Task The_same_artist_is_never_played_twice_in_a_row_even_when_staying_close()
    {
        await using var f = await ServerFixture.StartAsync(); var S = f.Server.S; var db = S.Db;
        var xs = Enumerable.Range(0, 10).Select(i => KeepPlayingTests.Track(db, "X" + i, "Xena", "Rock")).ToList();
        foreach (var i in Enumerable.Range(0, 30)) KeepPlayingTests.Track(db, "Y" + i, "Yan " + i, "Rock");
        var art = new Dictionary<long, string>(); foreach (var r in db.Query("SELECT id, artist FROM track", r => (r.GetInt64(0), r.GetString(1)))) art[r.Item1] = r.Item2;
        var rng = new Random(1); typeof(KeepPlayingService).GetProperty("Rng")?.SetValue(S.Keep, rng); S.Keep.Roll = () => 0.0;   // always wants to stay with Xena
        var last = S.Conductor.TracksToItems(new[] { xs[0] }).Single(); var q = new List<QueueItem> { last }; int run = 1, max = 1;
        var seqs = new List<string>(); for (int i = 0; i < 40; i++) { var p = S.Keep.SimilarPick("run", last, q)!.Value; seqs.Add(art[p]); var next = S.Conductor.TracksToItems(new[] { p }).Single(); run = art[p] == last.Artist ? run + 1 : 1; max = Math.Max(max, run); last = next; q.Add(last); }
        Assert.True(max <= 1, "run " + max + ": " + string.Join(", ", seqs));
    }

    /// <summary>Opt-in: WW_KEEP_SAMPLE = JSON [[id, artistIndex, genre, year, titleHash], ...] (an anonymised export of a real library's metadata).</summary>
    [Fact]
    public async Task Long_run_on_a_real_librarys_metadata_stays_varied()
    {
        if (Environment.GetEnvironmentVariable("WW_KEEP_SAMPLE") is not { Length: > 0 } path || !File.Exists(path)) return;
        var rows = JsonSerializer.Deserialize<List<JsonElement>>(File.ReadAllText(path))!;
        await using var f = await ServerFixture.StartAsync(); var S = f.Server.S;
        var art = new Dictionary<long, string>(); var perArtist = new Dictionary<string, List<long>>(); var meta = new Dictionary<long, string>();
        using (var c = S.Db.Open())
        {
            using var tx = c.BeginTransaction();
            foreach (var r in rows)
            {
                string a = "A" + r[1].GetInt32(), g = r[2].GetString() ?? ""; int? y = r[3].ValueKind == JsonValueKind.Number ? r[3].GetInt32() : (int?)null;
                using var cmd = c.CreateCommand(); cmd.Transaction = tx;
                cmd.CommandText = "INSERT INTO track(path,root_id,size,mtime,title,artist,album_artist,album,duration_ms,genre,year,added_at,search) VALUES($p,1,1,1,$t,$a,$a,'Al',200000,$g,$y,$d,$t)";
                cmd.Parameters.AddWithValue("$p", "/m/" + Guid.NewGuid() + ".flac"); cmd.Parameters.AddWithValue("$t", "T" + r[4].GetInt64()); cmd.Parameters.AddWithValue("$a", a); cmd.Parameters.AddWithValue("$g", g); cmd.Parameters.AddWithValue("$y", (object?)y ?? DBNull.Value); cmd.Parameters.AddWithValue("$d", DateTimeOffset.UtcNow.ToString("O"));
                cmd.ExecuteNonQuery();
            }
            tx.Commit();
        }
        foreach (var r in S.Db.Query("SELECT id, artist, COALESCE(genre,'') FROM track", r => (r.GetInt64(0), r.GetString(1), r.GetString(2)))) { art[r.Item1] = r.Item2; (perArtist.TryGetValue(r.Item2, out var l) ? l : perArtist[r.Item2] = new()).Add(r.Item1); meta[r.Item1] = r.Item3; }
        var lone = perArtist.Values.Where(l => l.Count == 1 && meta[l[0]] is "" or "other" or "Other").Select(l => l[0]).Take(6).ToList();
        var typical = art.Keys.Where((_, i) => i % 397 == 0).Take(14).ToList();
        var results = new List<Stats>();
        foreach (var queueGrows in new[] { true, false })
        {
            var all = new List<Stats>(); int n = 0;
            foreach (var s0 in lone.Concat(typical)) all.Add(Simulate(S.Keep, S.Conductor, S.Db, art, s0, 200, queueGrows, 900 + n, "real" + (queueGrows ? "q" : "n") + n++));
            string tag = $"REAL library metadata ({art.Count} songs, {perArtist.Count} artists), 200 picks, queue {(queueGrows ? "grows" : "cleared")}";
            Report(tag + " - starts on a one-song artist with no genre", all.Take(lone.Count).ToList()); Report(tag + " - ordinary starts", all.Skip(lone.Count).ToList());
            results.AddRange(all);
        }
        Assert.All(results, s => Assert.Equal(0, s.WindowRepeats)); Assert.All(results, s => Assert.Equal(0, s.Nulls)); Assert.All(results, s => Assert.True(s.MaxRun <= 2)); Assert.All(results, s => Assert.True(s.Unique >= .85));
    }
}
