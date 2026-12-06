using System.Net;
using System.Text;
using WavWiz.Server.Api;
using WavWiz.Server.Library;
namespace WavWiz.Server.Tests;

/// <summary>0.9.0 library batch, phase 1: playlist import parsers (M3U / M3U8 / PLS / XSPF / CSV), the matcher, export, and the import/report API.</summary>
public class PlaylistImport090Tests
{
    private static string Fx(string name) => Path.Combine(AppContext.BaseDirectory, "Fixtures", "playlists", name);
    private static string Text(string name) => PlaylistFormats.Decode(File.ReadAllBytes(Fx(name)));

    // A small library on two roots: a Windows share and a Linux folder.
    internal static readonly (long Id, string Path, long Root, string Title, string Artist, string Album, long Ms, string? Isrc)[] Lib =
    {
        (1, @"\\PCBOXV2\Music\Radiohead\OK Computer\01 Airbag.flac", 1, "Airbag", "Radiohead", "OK Computer", 284000, null),
        (2, @"\\PCBOXV2\Music\Beatles\Abbey Road\01 Come Together.flac", 1, "Come Together", "The Beatles", "Abbey Road", 259000, "GBAYE0601690"),
        (3, @"\\PCBOXV2\Music\Beyonce\Halo.mp3", 1, "Halo", "Beyoncé", "I Am... Sasha Fierce", 261000, null),
        (4, @"\\PCBOXV2\Music\Daft Punk\Get Lucky.flac", 1, "Get Lucky", "Daft Punk", "Random Access Memories", 369000, null),
        (5, @"\\PCBOXV2\Music\Simon & Garfunkel\The Boxer.flac", 1, "The Boxer", "Simon & Garfunkel", "Bridge Over Troubled Water", 308000, null),
        (6, @"\\PCBOXV2\Music\Queen\Live Killers\Bohemian Rhapsody (Live).flac", 1, "Bohemian Rhapsody (Live)", "Queen", "Live Killers", 360000, null),
        (7, @"\\PCBOXV2\Music\Queen\ANATO\Bohemian Rhapsody.flac", 1, "Bohemian Rhapsody", "Queen", "A Night at the Opera", 355000, null),
        (8, @"\\PCBOXV2\Music\A\01.flac", 1, "Alpha", "Artist A", "A", 200000, null),
        (9, @"\\PCBOXV2\Music\B\01.flac", 1, "Beta", "Artist B", "B", 200000, null),
        (10, "/srv/music/Sigur Ros/Hoppipolla.flac", 2, "Hoppípolla", "Sigur Rós", "Takk...", 268000, null),
    };
    private static PlaylistMatcher M() => new(Lib.Select(t => new LibTrack(t.Id, t.Path, t.Root, t.Title, t.Artist, t.Artist, t.Album, t.Ms, t.Isrc)));
    private static ImportEntry E(string? loc = null, string? title = null, string? artist = null, long? ms = null, string? isrc = null, string? album = null) => new(loc, title, artist, album, ms, isrc);

    // ---------- parsers ----------
    [Fact]
    public void M3u8_with_bom_extinf_comments_file_uri_and_stream()
    {
        var t = Text("bom-extinf.m3u8"); Assert.Equal("m3u8", PlaylistFormats.Detect(t, "x.m3u8")); Assert.Equal("m3u8", PlaylistFormats.Detect(t, null));
        var e = PlaylistFormats.Parse(t, "m3u8");
        Assert.Equal(4, e.Count);
        Assert.Equal(@"D:\Music\Radiohead\OK Computer\01 Airbag.flac", e[0].Location); Assert.Equal("Radiohead", e[0].Artist); Assert.Equal("Airbag", e[0].Title); Assert.Equal(284000, e[0].DurationMs);
        Assert.Equal("Beyoncé", e[1].Artist); Assert.Null(e[1].DurationMs);           // -1 = unknown
        Assert.Equal("http://stream.example.com/live.mp3", e[2].Location);
        Assert.Null(e[3].Title);                                                        // #EXTINF does not leak to the next line
    }

    [Fact]
    public void Ansi_m3u_falls_back_to_latin1_and_utf16_bom_is_read()
    {
        var e = PlaylistFormats.ParseM3u(Text("ansi.m3u")); Assert.Equal("Beyoncé", e[0].Artist); Assert.Contains("Beyoncé", e[0].Location);
        var u16 = Encoding.Unicode.GetPreamble().Concat(Encoding.Unicode.GetBytes("#EXTM3U\n#EXTINF:10,Ä - Ö\n/a.flac\n")).ToArray();
        Assert.Equal("Ö", PlaylistFormats.ParseM3u(PlaylistFormats.Decode(u16))[0].Title);
    }

    [Fact]
    public void Pls_orders_by_number_and_reads_title_and_length()
    {
        var t = Text("radio.pls"); Assert.Equal("pls", PlaylistFormats.Detect(t, null));
        var e = PlaylistFormats.ParsePls(t);
        Assert.Equal(3, e.Count);
        Assert.Equal("Come Together", e[0].Title); Assert.Equal("The Beatles", e[0].Artist); Assert.Null(e[0].DurationMs);
        Assert.Equal("Hoppípolla", e[1].Title); Assert.Equal(268000, e[1].DurationMs);
        Assert.Equal("https://radio.example.org/stream", e[2].Location);
    }

    [Fact]
    public void Xspf_reads_fields_isrc_identifier_and_refuses_a_dtd()
    {
        var t = Text("mix.xspf"); Assert.Equal("xspf", PlaylistFormats.Detect(t, null));
        var e = PlaylistFormats.ParseXspf(t);
        Assert.Equal(3, e.Count);
        Assert.Equal("file:///C:/Music/Queen/ANATO/Bohemian%20Rhapsody.flac", e[0].Location); Assert.Equal("Queen", e[0].Artist); Assert.Equal("A Night at the Opera", e[0].Album); Assert.Equal(355000, e[0].DurationMs);
        Assert.Equal("GBAYE0601690", e[1].Isrc);
        Assert.ThrowsAny<System.Xml.XmlException>(() => PlaylistFormats.ParseXspf(Text("dtd.xspf")));
    }

    [Fact]
    public void Csv_flexible_headers_tunemymusic_soundiiz_exportify_semicolon_headerless()
    {
        var tm = PlaylistFormats.ParseCsv(Text("tunemymusic.csv"));
        Assert.Equal(5, tm.Count); Assert.Equal("Come Together - Remastered 2009", tm[0].Title); Assert.Equal("The Beatles", tm[0].Artist); Assert.Equal("GBAYE0601690", tm[0].Isrc);
        Assert.Equal("Daft Punk, Pharrell Williams", tm[2].Artist); Assert.Null(tm[1].Isrc);
        Assert.Equal("csv", PlaylistFormats.Detect(Text("tunemymusic.csv"), null));
        var sd = PlaylistFormats.ParseCsv(Text("soundiiz.csv")); Assert.Equal(2, sd.Count); Assert.Equal("Radiohed", sd[1].Artist);
        var ex = PlaylistFormats.ParseCsv(Text("exportify.csv"));
        Assert.Equal(360000, ex[0].DurationMs); Assert.Equal("Sigur Rós", ex[1].Artist); Assert.Equal("spotify:track:1", ex[0].Location);
        var sc = PlaylistFormats.ParseCsv(Text("semicolon.csv")); Assert.Equal("Halo; extended", sc[0].Title); Assert.Equal(261000, sc[0].DurationMs);
        var hl = PlaylistFormats.ParseCsv(Text("headerless.csv")); Assert.Equal(2, hl.Count); Assert.Equal("The Boxer", hl[0].Title); Assert.Equal(308000, hl[0].DurationMs); Assert.Equal(261000, hl[1].DurationMs);
    }

    [Theory]
    [InlineData("3:35", false, 215000L)] [InlineData("1:02:03", false, 3723000L)] [InlineData("215", false, 215000L)] [InlineData("215000", false, 215000L)] [InlineData("1500", true, 1500L)] [InlineData("x", false, null)]
    public void Durations(string s, bool ms, long? want) => Assert.Equal(want, PlaylistFormats.ParseDuration(s, ms));

    // ---------- normalizing ----------
    [Theory]
    [InlineData("Come Together (Remastered 2009)", "come together")] [InlineData("Come Together - 2009 Remaster", "come together")] [InlineData("Song - Radio Edit", "song")]
    [InlineData("Bohemian Rhapsody (Live)", "bohemian rhapsody")] [InlineData("Song (Part 2)", "song part 2")] [InlineData("Get Lucky (feat. Pharrell Williams)", "get lucky")]
    [InlineData("The Boxer", "boxer")] [InlineData("Hoppípolla", "hoppipolla")] [InlineData("Rock & Roll", "rock and roll")] [InlineData("Don't Stop Me Now!", "dont stop me now")]
    [InlineData("Song (Skrillex Remix)", "song skrillex remix")]
    public void Title_normalizing(string s, string want) => Assert.Equal(want, MatchText.Title(s));

    [Fact]
    public void Artist_normalizing()
    {
        Assert.Equal("beatles", MatchText.Artist("The Beatles")); Assert.Equal("simon and garfunkel", MatchText.Artist("Simon & Garfunkel"));
        Assert.Equal("daft punk", MatchText.MainArtist("Daft Punk, Pharrell Williams")); Assert.Equal("daft punk", MatchText.Artist("Daft Punk feat. Pharrell"));
        Assert.Equal("sigur ros", MatchText.Artist("Sigur Rós")); Assert.Equal("ac dc", MatchText.Artist("AC/DC"));
    }

    // ---------- matcher ----------
    [Fact]
    public void Exact_path_then_relative_path_rerooted_across_slashes_drives_unc_and_file_uri()
    {
        var m = M();
        Assert.Equal(("matched", "path", 1L), Sum(m.Match(E(@"\\PCBOXV2\Music\Radiohead\OK Computer\01 Airbag.flac"))));
        Assert.Equal(("matched", "path", 1L), Sum(m.Match(E(@"\\pcboxv2\music\radiohead\ok computer\01 airbag.flac"))));      // case + same share
        Assert.Equal(("matched", "relpath", 1L), Sum(m.Match(E(@"D:\Music\Radiohead\OK Computer\01 Airbag.flac"))));            // drive letter
        Assert.Equal(("matched", "relpath", 2L), Sum(m.Match(E("/mnt/nas/Music/Beatles/Abbey Road/01 Come Together.flac"))));    // Linux mount
        Assert.Equal(("matched", "relpath", 2L), Sum(m.Match(E(@"\\NAS\Music\Beatles\Abbey Road\01 Come Together.flac"))));     // another host
        Assert.Equal(("matched", "relpath", 7L), Sum(m.Match(E("file:///C:/Music/Queen/ANATO/Bohemian%20Rhapsody.flac"))));      // file URI
        Assert.Equal(("matched", "relpath", 10L), Sum(m.Match(E(@"..\Sigur Ros\Hoppipolla.flac"))));                              // relative with ..
        Assert.Equal(("matched", "relpath", 8L), Sum(m.Match(E(@"X:\Stuff\A\01.flac"))));                                         // folder + file is unique
        Assert.Equal("missing", m.Match(E(@"X:\Other\01.flac")).Status);                                                         // "01.flac" alone is two files: not guessed
    }

    [Fact]
    public void Isrc_then_normalized_tags_with_length_tolerance()
    {
        var m = M();
        Assert.Equal(("matched", "isrc", 2L), Sum(m.Match(E(title: "Totally different", artist: "Nobody", isrc: "GB-AYE-06-01690"))));
        Assert.Equal(("matched", "tags", 2L), Sum(m.Match(E(title: "Come Together - Remastered 2009", artist: "Beatles", ms: 260500))));
        Assert.Equal(("matched", "tags", 3L), Sum(m.Match(E(title: "Halo", artist: "Beyonce"))));                     // accents, no length
        Assert.Equal(("matched", "tags", 5L), Sum(m.Match(E(title: "Boxer", artist: "Simon and Garfunkel", ms: 306000))));
        Assert.Equal(("matched", "tags", 7L), Sum(m.Match(E(title: "Bohemian Rhapsody", artist: "Queen", ms: 355500))));   // studio, not the live cut
        Assert.Equal(("matched", "tags", 6L), Sum(m.Match(E(title: "Bohemian Rhapsody (Live)", artist: "Queen", ms: 361000))));
        Assert.Equal(("matched", "tags", 10L), Sum(m.Match(E(title: "Hoppipolla", artist: "Sigur Ros, Someone", ms: 268100))));
        // right song, length off by more than 3 s: a loose suggestion, never a sure match
        Assert.Equal(("loose", "length", 4L), Sum(m.Match(E(title: "Get Lucky (feat. Pharrell Williams) - Radio Edit", artist: "Daft Punk, Pharrell Williams", ms: 248000))));
        Assert.Equal(("matched", "tags", 4L), Sum(m.Match(E(title: "Get Lucky", artist: "Daft Punk", ms: 371000))));    // 2 s off: fine
        // no tags: "Artist - Title" from the file name
        Assert.Equal(("matched", "tags", 1L), Sum(m.Match(E(@"E:\Downloads\Radiohead - Airbag.mp3"))));
    }

    [Fact]
    public void Fuzzy_is_loose_streams_stay_stations_and_missing_is_missing()
    {
        var m = M();
        var f = m.Match(E(title: "Air bag", artist: "Radiohed")); Assert.Equal(("loose", "fuzzy", 1L), Sum(f)); Assert.True(f.Score >= PlaylistMatcher.FuzzyMin);
        Assert.Equal("missing", m.Match(E(title: "Not Here", artist: "Nobody Band")).Status);
        Assert.Equal("missing", m.Match(E(title: "", artist: "")).Status);
        Assert.Equal("radio", m.Match(E("https://radio.example.org/stream", "Example FM")).Status);
        Assert.Equal(("matched", "tags", 3L), Sum(m.Match(E("https://open.spotify.com/track/abc", "Halo", "Beyoncé"))));   // a song page is not a stream
        Assert.Equal(1L, m.Candidates(E(title: "Airbg", artist: "Radiohead"), 3)[0].Track.Id);
    }

    private static (string, string?, long?) Sum(MatchResult r) => (r.Status, r.How, r.TrackId);

    // ---------- export ----------
    [Fact]
    public void Export_m3u8_relative_to_the_main_root_and_csv_quoting()
    {
        var roots = new Dictionary<long, string> { [1] = @"\\PCBOXV2\Music", [2] = "/srv/music" };
        var rows = new List<PlaylistExport.Row>
        {
            new("track", "Airbag", "Radiohead", "OK Computer", 284000, Lib[0].Path, 1), new("track", "Halo", "Beyoncé", "Fierce", 261000, Lib[2].Path, 1),
            new("track", "Hoppípolla", "Sigur Rós", "Takk...", 268000, Lib[9].Path, 2), new("radio", "Example FM", "", "", 0, "https://radio.example.org/stream", null),
        };
        var m3u = PlaylistExport.M3u8("Mix", rows, roots);
        Assert.StartsWith("#EXTM3U\n#PLAYLIST:Mix\n#EXTINF:284,Radiohead - Airbag\nRadiohead\\OK Computer\\01 Airbag.flac\n", m3u);
        Assert.Contains("\n/srv/music/Sigur Ros/Hoppipolla.flac\n", m3u);          // other root: full path
        Assert.Contains("#EXTINF:-1,Example FM\nhttps://radio.example.org/stream\n", m3u);
        Assert.Contains(@"\\PCBOXV2\Music\Beyonce\Halo.mp3", PlaylistExport.M3u8("Mix", rows, roots, relative: false));
        // the export reads back to the same songs
        var back = PlaylistFormats.ParseM3u(m3u); var mm = M();
        Assert.Equal(new long?[] { 1, 3, 10 }, back.Take(3).Select(e => mm.Match(e).TrackId));
        var csv = PlaylistExport.Csv(new List<PlaylistExport.Row> { new("track", "Hello, \"World\"", "=cmd", "A", 61000, "/x.flac", null) });
        Assert.Equal("Title,Artist,Album,Duration,Path\r\n\"Hello, \"\"World\"\"\",'=cmd,A,1:01,/x.flac\r\n", csv);
        Assert.Equal("1:00:00", PlaylistExport.Clock(3600000));
        Assert.Equal("a_b.m3u8", PlaylistImportService.FileName("a/b", "m3u8"));
    }

    // ---------- API ----------
    private static void Seed(Db db)
    {
        db.Exec("INSERT INTO library_root(id,path) VALUES(1,$a),(2,$b)", ("$a", @"\\PCBOXV2\Music"), ("$b", "/srv/music"));
        foreach (var t in Lib)
            db.Exec("INSERT INTO track(id,path,root_id,size,mtime,title,artist,album_artist,album,duration_ms,added_at,search,isrc) VALUES($i,$p,$r,1,1,$t,$a,$a,$al,$d,$ad,lower($t||' '||$a||' '||$al),$is)",
                ("$i", t.Id), ("$p", t.Path), ("$r", t.Root), ("$t", t.Title), ("$a", t.Artist), ("$al", t.Album), ("$d", t.Ms), ("$ad", DateTimeOffset.UtcNow.ToString("O")), ("$is", t.Isrc ?? ""));
    }

    [Fact]
    public async Task Import_report_resolve_missing_csv_export_and_delete()
    {
        await using var f = await ServerFixture.StartAsync(); var S = f.Server.S; var admin = f.As(f.Token(Role.Admin)); var viewer = f.As(f.Token(Role.View));
        Seed(S.Db);
        // TuneMyMusic CSV as raw bytes: isrc, normalized tags (no length column), a loose (fuzzy) one, a missing one
        var r = await admin.PostAsJsonAsync("/api/v1/playlists/import", new { base64 = Convert.ToBase64String(File.ReadAllBytes(Fx("tunemymusic.csv"))), fileName = "My Spotify.csv" });
        Assert.Equal(HttpStatusCode.OK, r.StatusCode); var j = await r.Json();
        long pid = j.GetProperty("id").GetInt64(), rid = j.GetProperty("reportId").GetInt64();
        Assert.Equal(3, j.GetProperty("matched").GetInt32()); Assert.Equal(1, j.GetProperty("loose").GetInt32()); Assert.Equal(1, j.GetProperty("missing").GetInt32());
        var rep = j.GetProperty("report"); Assert.Equal("My Spotify", rep.GetProperty("name").GetString()); Assert.Equal("csv", rep.GetProperty("format").GetString());
        var items = rep.GetProperty("items");
        Assert.Equal("isrc", items[0].GetProperty("how").GetString()); Assert.Equal(2, items[0].GetProperty("track").GetProperty("id").GetInt64());
        Assert.Equal("tags", items[2].GetProperty("how").GetString());
        Assert.Equal("loose", items[3].GetProperty("status").GetString()); Assert.Equal(1, items[3].GetProperty("suggested").GetProperty("id").GetInt64());
        Assert.Equal("missing", items[4].GetProperty("status").GetString());
        Assert.Equal(new long[] { 2, 5, 4 }, await Ids(viewer, pid));
        // viewers can read but not change
        Assert.Equal(HttpStatusCode.Forbidden, (await viewer.PostAsJsonAsync($"/api/v1/playlists/imports/{rid}/items/3", new { action = "accept" })).StatusCode);
        // accept the loose one: it goes where it stood in the file (after the two before it)
        Assert.Equal(HttpStatusCode.OK, (await admin.PostAsJsonAsync($"/api/v1/playlists/imports/{rid}/items/3", new { action = "accept" })).StatusCode);
        Assert.Equal(new long[] { 2, 5, 4, 1 }, await Ids(viewer, pid));
        Assert.Equal(HttpStatusCode.Conflict, (await admin.PostAsJsonAsync($"/api/v1/playlists/imports/{rid}/items/3", new { action = "skip" })).StatusCode);
        // pick another for the missing one; candidates are offered
        var cands = await viewer.GetJson($"/api/v1/playlists/imports/{rid}/items/4/candidates?q=halo"); Assert.Equal(3, cands[0].GetProperty("id").GetInt64());
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsJsonAsync($"/api/v1/playlists/imports/{rid}/items/4", new { action = "pick", trackId = 999 })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await admin.PostAsJsonAsync($"/api/v1/playlists/imports/{rid}/items/4", new { action = "pick", trackId = 3 })).StatusCode);
        Assert.Equal(new long[] { 2, 5, 4, 1, 3 }, await Ids(viewer, pid));
        // undo puts it back (accepted -> needs a look, picked -> not found), skip + undo, accept all
        Assert.Equal(HttpStatusCode.OK, (await admin.PostAsJsonAsync($"/api/v1/playlists/imports/{rid}/items/4", new { action = "undo" })).StatusCode);
        Assert.Equal(new long[] { 2, 5, 4, 1 }, await Ids(viewer, pid));
        Assert.Equal(HttpStatusCode.OK, (await admin.PostAsJsonAsync($"/api/v1/playlists/imports/{rid}/items/3", new { action = "undo" })).StatusCode);
        Assert.Equal(new long[] { 2, 5, 4 }, await Ids(viewer, pid));
        var pls = await viewer.GetJson("/api/v1/playlists"); var me = pls.EnumerateArray().First(x => x.GetProperty("id").GetInt64() == pid);
        Assert.True(me.GetProperty("imported").GetBoolean()); Assert.Equal(1, me.GetProperty("toReview").GetInt32()); Assert.Equal("My Spotify.csv", me.GetProperty("importedFrom").GetString());
        Assert.Equal(HttpStatusCode.OK, (await admin.PostAsJsonAsync($"/api/v1/playlists/imports/{rid}/items/3", new { action = "skip" })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await admin.PostAsJsonAsync($"/api/v1/playlists/imports/{rid}/items/3", new { action = "undo" })).StatusCode);
        var all = await (await admin.PostAsJsonAsync($"/api/v1/playlists/imports/{rid}/accept-all", new { })).Json(); Assert.Equal(1, all.GetProperty("added").GetInt32());
        Assert.Equal(new long[] { 2, 5, 4, 1 }, await Ids(viewer, pid));
        Assert.Equal(HttpStatusCode.OK, (await admin.PostAsJsonAsync($"/api/v1/playlists/imports/{rid}/items/4", new { action = "pick", trackId = 3 })).StatusCode);
        // the report re-opens from the playlist with the changes kept
        var again = await viewer.GetJson($"/api/v1/playlists/{pid}/import-report");
        Assert.Equal(rid, again.GetProperty("id").GetInt64()); Assert.Equal(5, again.GetProperty("counts").GetProperty("matched").GetInt32()); Assert.Equal(0, again.GetProperty("counts").GetProperty("missing").GetInt32());

        // M3U8 text (the old body shape): paths re-rooted, a stream kept as a station, a missing line exported as CSV
        r = await admin.PostAsJsonAsync("/api/v1/playlists/import", new { text = Text("bom-extinf.m3u8") + "/nowhere/Nobody - Nothing.flac\n", name = "Road trip" }); j = await r.Json();
        long pid2 = j.GetProperty("id").GetInt64(), rid2 = j.GetProperty("reportId").GetInt64();
        Assert.Equal(4, j.GetProperty("matched").GetInt32()); Assert.Equal(1, j.GetProperty("missing").GetInt32());
        var pl = await viewer.GetJson($"/api/v1/playlists/{pid2}"); Assert.Equal("radio", pl.GetProperty("items")[2].GetProperty("kind").GetString());
        var csv = await (await viewer.GetAsync($"/api/v1/playlists/imports/{rid2}/missing.csv")).Content.ReadAsStringAsync();
        Assert.Contains("Title,Artist,Album,Duration,ISRC,Location", csv); Assert.Contains("Nothing", csv); Assert.DoesNotContain("Airbag", csv);
        // a second import of the same stream reuses the station
        await admin.PostAsJsonAsync("/api/v1/playlists/import", new { text = "http://stream.example.com/live.mp3\n" });
        Assert.Equal(1L, S.Db.Scalar("SELECT COUNT(*) FROM radio_station WHERE url='http://stream.example.com/live.mp3'"));

        // export
        var m3u = await viewer.GetAsync($"/api/v1/playlists/{pid}/export?format=m3u8");
        Assert.Equal(HttpStatusCode.OK, m3u.StatusCode); Assert.Equal("My Spotify.m3u8", m3u.Content.Headers.ContentDisposition?.FileNameStar ?? m3u.Content.Headers.ContentDisposition?.FileName?.Trim('"'));
        var body = await m3u.Content.ReadAsStringAsync(); Assert.Contains("Beatles\\Abbey Road\\01 Come Together.flac", body);
        var ec = await (await viewer.GetAsync($"/api/v1/playlists/{pid}/export?format=csv")).Content.ReadAsStringAsync();
        Assert.Contains("Title,Artist,Album,Duration,Path", ec); Assert.Contains("Come Together,The Beatles,Abbey Road,4:19", ec);
        Assert.Equal(HttpStatusCode.BadRequest, (await viewer.GetAsync($"/api/v1/playlists/{pid}/export?format=wpl")).StatusCode);

        // errors
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsJsonAsync("/api/v1/playlists/import", new { text = "" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsJsonAsync("/api/v1/playlists/import", new { text = Text("dtd.xspf") })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsJsonAsync("/api/v1/playlists/import", new { text = "#EXTM3U\n# nothing\n" })).StatusCode);

        // deleting the playlist removes its report
        Assert.Equal(HttpStatusCode.OK, (await admin.DeleteAsync($"/api/v1/playlists/{pid}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await viewer.GetAsync($"/api/v1/playlists/{pid}/import-report")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await viewer.GetAsync($"/api/v1/playlists/imports/{rid}")).StatusCode);
    }

    private static async Task<long[]> Ids(HttpClient c, long pid) => (await c.GetJson($"/api/v1/playlists/{pid}")).GetProperty("items").EnumerateArray().Select(x => x.GetProperty("refId").GetInt64()).ToArray();

    [Fact]
    public void Migration_v11_adds_isrc_and_the_report_table()
    {
        using var d = new TempDir(); var db = new Db(Path.Combine(d.Path, "w.db")); db.Migrate();
        Assert.Equal(Db.Migrations.Length, db.Version());
        Assert.Equal(1L, db.Scalar("SELECT COUNT(*) FROM pragma_table_info('track') WHERE name='isrc'"));
        Assert.Equal(1L, db.Scalar("SELECT COUNT(*) FROM sqlite_master WHERE name='playlist_import'"));
    }
}
