using WavWiz.Server.Api;
using WavWiz.Server.Media;
using WavWiz.Server.Playback;
namespace WavWiz.Server.Tests;

/// <summary>0.8.3 (Trevor: a 2Pac station queued 21 songs with no other 2Pac song and mostly unrelated genres). Dry run of the opening queue.</summary>
public class Station083DryRunTests
{
    // a stand-in library shaped like Trevor's report: a few 2Pac songs (some with a compilation-style "Soundtrack" tag), other hip-hop, and the unrelated songs he saw
    static void Seed(Db db)
    {
        foreach (var (t, g) in new[] { ("Dear Mama", "Hip-Hop"), ("California Love", "Rap"), ("Changes", "Soundtrack"), ("Hail Mary", ""), ("Keep Ya Head Up", "West Coast Rap"), ("Hit 'Em Up", "Hip Hop") })
            KeepPlayingTests.Track(db, t, "2Pac", g, 1996);
        foreach (var (t, a, g) in new[] {
            ("Juicy", "The Notorious B.I.G.", "Hip-Hop/Rap"), ("Nuthin' but a 'G' Thang", "Dr. Dre", "Gangsta Rap"), ("Gin and Juice", "Snoop Dogg", "West Coast"), ("C.R.E.A.M.", "Wu-Tang Clan", "East Coast Rap"),
            ("Set It Off", "Peaches", "Electronic"), ("Cafe Del Mar", "Paul Oakenfold", "Trance"), ("The Child", "Alex Gopher", "Electronic"), ("Karma Police", "Radiohead", "Alternative Rock"),
            ("Brown Paper Bag", "Roni Size", "Drum and Bass"), ("Kerosene", "Crystal Castles", "Electronic"), ("All the Things She Said", "t.A.T.u.", "Pop"), ("Hung Up", "Madonna", "Dance Pop"),
            ("SexyBack", "Justin Timberlake", "Pop"), ("Can't Get You Out of My Head", "Kylie Minogue", "Pop"), ("Spybreak!", "Propellerheads", "Big Beat"), ("My Heart Will Go On", "Celine Dion", "Adult Contemporary"),
            ("Obsession", "Animotion", "New Wave"), ("Blue Jean Queen", "Jessie James", "Pop"), ("I Want It That Way", "Backstreet Boys", "Teen Pop"), ("Everybody's Free", "DJ Skribble", "House"),
            ("Beautiful Day", "U2", "Rock"), ("For an Angel", "Paul Van Dyk", "Trance"), ("Hollywood", "Madonna", "Pop") })
            KeepPlayingTests.Track(db, t, a, g, 2000);
    }

    [Fact]
    public async Task Dry_run_a_2Pac_station_opening_queue()
    {
        await using var f = await ServerFixture.StartAsync(); var S = f.Server.S; var admin = f.As(f.Token(Role.Admin));
        Seed(S.Db);
        var r = await admin.PostAsJsonAsync("/api/v1/stream/station", new { artist = "2Pac" });
        Assert.Equal(System.Net.HttpStatusCode.OK, r.StatusCode);
        var items = (await admin.GetJson("/api/v1/queue")).GetProperty("items").EnumerateArray().ToList();
        var rows = items.Select((x, i) => $"{i + 1,2}. {x.GetProperty("title").GetString()} — {x.GetProperty("artist").GetString()} [{x.GetProperty("genre").GetString()}]").ToList();
        Console.WriteLine(string.Join("\n", rows));
        var artists = items.Select(x => x.GetProperty("artist").GetString()!).ToList();
        int pac = artists.Count(a => a == "2Pac");
        Assert.True(pac >= 3, "2Pac songs in the station: " + pac);
        for (int i = 1; i < artists.Count; i++) Assert.False(artists[i] == "2Pac" && artists[i - 1] == "2Pac", "two 2Pac songs back to back at " + i);
        var genres = items.Select(x => x.GetProperty("genre").GetString() ?? "").ToList();
        string[] unrelated = { "Electronic", "Trance", "Alternative Rock", "Drum and Bass", "Pop", "Dance Pop", "Big Beat", "Adult Contemporary", "New Wave", "Teen Pop", "House", "Rock" };
        Assert.DoesNotContain(genres, g => unrelated.Contains(g));
    }
}
