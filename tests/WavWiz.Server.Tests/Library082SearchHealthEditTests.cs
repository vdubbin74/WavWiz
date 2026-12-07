using System.Diagnostics;
using System.Net;
using System.Text.Json;
using WavWiz.Server.Api;
using WavWiz.Server.Features;
using WavWiz.Server.Library;
namespace WavWiz.Server.Tests;

/// <summary>0.8.2: one search box (typos, accents, case, a leading "The", partial words; fast on a big library), Library health (duplicates
/// with a keeper, hide that survives a rescan, a CSV, never a deleted file), the tag &amp; art editor (file write + backup + undo, read-only
/// files -> WavWiz database edits that survive a rescan, MusicBrainz release matching, the 1 request / second gate) and Start station
/// from a song (no same artist back to back).</summary>
public class Library082SearchHealthEditTests
{
    static long T(Db db, string title, string artist, string album, string? path = null, long ms = 200000, string? codec = null, int? kbps = null, int? bits = null, int? trackNo = 1, string genre = "", int? year = 2000)
        => db.Insert("INSERT INTO track(path,root_id,size,mtime,title,artist,album_artist,album,duration_ms,codec,bitrate,bits,track_no,genre,year,added_at,search,folder) VALUES($p,1,1000,1,$t,$a,$a,$al,$ms,$c,$k,$b,$n,$g,$y,$d,$t,'/m')",
            ("$p", path ?? "/m/" + Guid.NewGuid() + ".flac"), ("$t", title), ("$a", artist), ("$al", album), ("$ms", ms), ("$c", codec), ("$k", kbps), ("$b", bits), ("$n", trackNo), ("$g", genre), ("$y", year), ("$d", DateTimeOffset.UtcNow.ToString("O")));

    static (TempDir D, Db Db) NewDb() { var d = new TempDir(); var db = new Db(Path.Combine(d.Path, "w.db")); db.Migrate(); return (d, db); }

    [Fact]
    public void Normalizing_ignores_case_accents_and_a_leading_the_and_distance_counts_typos()
    {
        Assert.Equal("bjork", SearchIndex.Norm("Björk"));
        Assert.Equal("beyonce", SearchIndex.Norm("BEYONCÉ"));
        Assert.Equal(new[] { "beatles" }, SearchIndex.Words("The Beatles"));
        Assert.Equal(new[] { "simon", "and", "garfunkel" }, SearchIndex.Words("Simon & Garfunkel"));
        Assert.Equal(1, SearchIndex.Distance("beatls", "beatles", 2));
        Assert.Equal(1, SearchIndex.Distance("raidohead", "radiohead", 2));   // a swap counts as one edit
        Assert.True(SearchIndex.Distance("abc", "xyz", 1) > 1);
    }

    [Fact]
    public void Search_finds_typos_accents_partial_words_and_groups_songs_albums_artists_playlists_and_radio()
    {
        var (d, db) = NewDb(); using var _ = d;
        T(db, "Come Together", "The Beatles", "Abbey Road"); T(db, "Something", "The Beatles", "Abbey Road", trackNo: 2);
        T(db, "Jóga", "Björk", "Homogenic"); T(db, "Halo", "Beyoncé", "I Am... Sasha Fierce");
        T(db, "Midnight City", "M83", "Hurry Up, We're Dreaming"); T(db, "Paranoid Android", "Radiohead", "OK Computer");
        db.Exec("INSERT INTO playlist(name,created_at,updated_at) VALUES('Road Trip Mix','x','x')");
        db.Exec("INSERT INTO radio_station(name,url,genre) VALUES('Radio Paradise','http://x','Eclectic')");
        var ix = new SearchIndex(db, () => new[] { (7L, "Beatles Deep Cuts") });
        var r = ix.Search("beatls");                                       // typo
        Assert.Contains(r.Artists, a => a.E.Name == "The Beatles");
        Assert.Contains(r.Tracks, t => t.E.Name == "Come Together");
        Assert.Contains(r.Playlists, p => p.E.Name == "Beatles Deep Cuts");
        Assert.Equal("The Beatles", ix.Search("the beatles").Top!.Value.E.Name);
        Assert.Contains(ix.Search("bjork").Artists, a => a.E.Name == "Björk");          // accents
        Assert.Contains(ix.Search("JOGA").Tracks, t => t.E.Name == "Jóga");             // case
        Assert.Contains(ix.Search("beyonce halo").Tracks, t => t.E.Name == "Halo");     // words across fields
        Assert.Contains(ix.Search("midn").Tracks, t => t.E.Name == "Midnight City");    // partial word
        Assert.Contains(ix.Search("abbey").Albums, a => a.E.Name == "Abbey Road");
        Assert.Contains(ix.Search("raidohead").Artists, a => a.E.Name == "Radiohead");
        Assert.Contains(ix.Search("road trip").Playlists, p => p.E.Name == "Road Trip Mix");
        Assert.Contains(ix.Search("paradise").Radio, x => x.E.Name == "Radio Paradise");
        Assert.Empty(ix.Search("zzqxv").Tracks);
        // a rescan / change marks it stale; the next search sees the new song
        T(db, "Brand New Song", "Newcomer", "Fresh"); ix.Invalidate();
        Assert.Contains(ix.Search("newcomer").Artists, a => a.E.Name == "Newcomer");
    }

    [Fact]
    public void Search_answers_in_under_100_ms_on_a_50000_song_library()
    {
        var (d, db) = NewDb(); using var _ = d;
        var rnd = new Random(5); string W() { const string a = "abcdefghijklmnopqrstuvwxyz"; var n = rnd.Next(4, 9); return string.Concat(Enumerable.Range(0, n).Select(_ => a[rnd.Next(a.Length)])); }
        var artists = Enumerable.Range(0, 2500).Select(_ => W() + " " + W()).ToArray();
        using (var c = db.Open())
        {
            using var tx = c.BeginTransaction();
            using var cmd = c.CreateCommand(); cmd.Transaction = tx;
            cmd.CommandText = "INSERT INTO track(path,root_id,size,mtime,title,artist,album_artist,album,duration_ms,added_at,search,folder) VALUES($p,1,1,1,$t,$a,$a,$al,200000,'2020',$t,'/m')";
            var p = cmd.Parameters; p.AddWithValue("$p", ""); p.AddWithValue("$t", ""); p.AddWithValue("$a", ""); p.AddWithValue("$al", "");
            for (int i = 0; i < 50000; i++) { var ar = artists[i % artists.Length]; p["$p"].Value = "/m/" + i + ".flac"; p["$t"].Value = W() + " " + W(); p["$a"].Value = ar; p["$al"].Value = ar.Split(' ')[0] + " " + (i % 7); cmd.ExecuteNonQuery(); }
            tx.Commit();
        }
        var ix = new SearchIndex(db); ix.Warm();
        var qs = new[] { artists[3], artists[77].Split(' ')[0][..3], artists[500] + "x", "zz", "abc def", artists[9].Replace(artists[9][1], 'q'), "the " + artists[11] };
        ix.Search(qs[0]);   // JIT warm-up
        var worst = 0L; var sw = new Stopwatch();
        foreach (var q in qs) { sw.Restart(); var r = ix.Search(q); sw.Stop(); worst = Math.Max(worst, sw.ElapsedMilliseconds); }
        Assert.True(worst < 100, $"slowest search took {worst} ms");
        Assert.Contains(ix.Search(artists[3]).Artists, a => a.E.Name == artists[3]);
    }

    [Fact]
    public async Task Search_endpoint_returns_rows_the_library_draws()
    {
        await using var f = await ServerFixture.StartAsync(); var S = f.Server.S; var viewer = f.As(f.Token(Role.View));
        T(S.Db, "Come Together", "The Beatles", "Abbey Road"); S.Search.Invalidate();
        _ = JsonSerializer.Serialize(LibraryApi.Search(S, "beatles", 30), new JsonSerializerOptions(JsonSerializerDefaults.Web));   // throws here (with the real exception) if the endpoint would 500
        var resp = await viewer.GetAsync("/api/v1/library/searchall?q=beatles");
        Assert.True(resp.IsSuccessStatusCode, await resp.Content.ReadAsStringAsync());
        var j = await resp.Json();
        Assert.Equal("Come Together", j.GetProperty("tracks")[0].GetProperty("title").GetString());
        Assert.Equal("Abbey Road", j.GetProperty("albums")[0].GetProperty("album").GetString());
        Assert.Equal("The Beatles", j.GetProperty("artists")[0].GetProperty("name").GetString());
        Assert.Equal("artist", j.GetProperty("top").GetProperty("kind").GetString());
        Assert.True(j.GetProperty("tookMs").GetInt64() >= 0);
    }

    [Fact]
    public void Duplicates_group_by_artist_title_and_length_and_mark_the_best_copy_to_keep()
    {
        var (d, db) = NewDb(); using var _ = d;
        var lib = new LibraryService(db); var art = new ArtService(lib, d.Path, "ffmpeg"); var hl = new LibraryHealth(db, lib, art);
        long mp3 = T(db, "Hey Jude", "The Beatles", "1", path: "/m/a/Hey Jude.mp3", codec: "MP3", kbps: 192, ms: 431000);
        long flac = T(db, "Hey Jude (Remastered)", "Beatles", "Past Masters", path: "/m/b/Hey Jude.flac", codec: "FLAC", kbps: 900, bits: 16, ms: 432500);
        T(db, "Hey Jude", "The Beatles", "Live", path: "/m/c/Hey Jude live.flac", codec: "FLAC", ms: 520000);   // a different length: not the same recording
        T(db, "Let It Be", "The Beatles", "1");
        var g = Assert.Single(hl.Duplicates());
        Assert.Equal(2, g.Files.Count);
        Assert.Equal(flac, g.Files.Single(x => x.Keeper).Id);
        Assert.Contains("FLAC", g.Files[0].Quality); Assert.Contains("192", g.Files.Single(x => x.Id == mp3).Quality);
    }

    [Fact]
    public void Hide_keeps_the_file_survives_a_rescan_and_show_again_brings_it_back_and_the_csv_never_deletes()
    {
        var (d, db) = NewDb(); using var _ = d;
        var music = Directory.CreateDirectory(Path.Combine(d.Path, "music")).FullName;
        var a = TestMedia.Tone(Path.Combine(music, "a.mp3"), 1, 440, "Same Song", "Dup Artist", "One", 1);
        var b = TestMedia.Tone(Path.Combine(music, "b.mp3"), 1, 440, "Same Song", "Dup Artist", "Two", 1);
        var lib = new LibraryService(db); lib.AddRoot(music); lib.Scan();
        var hl = new LibraryHealth(db, lib, new ArtService(lib, d.Path, "ffmpeg"));
        var g = Assert.Single(hl.Duplicates()); var drop = g.Files.First(x => !x.Keeper);
        Assert.Equal(1, hl.Hide(new[] { drop.Id }, Array.Empty<string>(), "duplicates"));
        Assert.Single(lib.Search("Same Song"));
        lib.Scan();                                                          // still hidden after a rescan
        Assert.Single(lib.Search("Same Song")); Assert.Empty(hl.Duplicates());
        Assert.True(File.Exists(a) && File.Exists(b));                       // nothing deleted
        var csv = hl.Csv(); Assert.StartsWith("\uFEFF", csv); Assert.Contains(drop.Path, csv);
        Assert.Equal(1, hl.Unhide(new[] { drop.Path })); lib.Scan();
        Assert.Equal(2, lib.Search("Same Song").Count);
        Assert.True(File.Exists(a) && File.Exists(b));
    }

    [Fact]
    public void Csv_cells_cannot_start_a_formula()
    {
        var (d, db) = NewDb(); using var _ = d;
        var lib = new LibraryService(db); var hl = new LibraryHealth(db, lib, new ArtService(lib, d.Path, "ffmpeg"));
        T(db, "=HYPERLINK(\"x\")", "", "", path: "/m/=evil.mp3");
        Assert.DoesNotContain(",=HYPERLINK", hl.Csv()); Assert.DoesNotContain("\"=HYPERLINK", hl.Csv());
    }

    [Fact]
    public async Task Health_endpoints_need_control_to_look_and_admin_to_hide()
    {
        await using var f = await ServerFixture.StartAsync(); var S = f.Server.S;
        var viewer = f.As(f.Token(Role.View)); var control = f.As(f.Token(Role.Control)); var admin = f.As(f.Token(Role.Admin));
        long id = T(S.Db, "Lonely", "", "", path: "/m/x.mp3");
        Assert.Equal(HttpStatusCode.Forbidden, (await viewer.GetAsync("/api/v1/library/health")).StatusCode);
        var rep = await control.GetJson("/api/v1/library/health");
        Assert.Equal(1, rep.GetProperty("counts").GetProperty("missingTags").GetInt32());
        Assert.Equal(HttpStatusCode.Forbidden, (await control.PostAsJsonAsync("/api/v1/library/hide", new { ids = new[] { id } })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await admin.PostAsJsonAsync("/api/v1/library/hide", new { ids = new[] { id } })).StatusCode);
        Assert.Equal(2L, S.Db.Scalar("SELECT missing FROM track WHERE id=$i", ("$i", id)));
        var csv = await control.GetAsync("/api/v1/library/health.csv");
        Assert.Equal("text/csv", csv.Content.Headers.ContentType?.MediaType);
    }

    [Fact]
    public async Task Editor_writes_the_file_keeps_a_backup_and_undo_puts_the_old_tags_back()
    {
        await using var f = await ServerFixture.StartAsync(); var S = f.Server.S; using var d = new TempDir();
        var music = Directory.CreateDirectory(Path.Combine(d.Path, "music")).FullName;
        var p = TestMedia.Tone(Path.Combine(music, "01.mp3"), 1, 440, "Wrong Title", "Wrong Artist", "Some Album", 1, "Rock", 1999);
        S.Library.AddRoot(music); S.Library.Scan(); long id = S.Library.Search("Wrong Title").Single().Id;
        var r = await S.TagFix.EditAsync(new() { [id] = new() { ["title"] = "Right Title", ["artist"] = "Right Artist", ["year"] = "2001" } }, null, true);
        Assert.NotNull(r); Assert.Equal(1, r!.Value.Files);
        using (var tf = TagLib.File.Create(p)) { Assert.Equal("Right Title", tf.Tag.Title); Assert.Equal("Right Artist", tf.Tag.FirstPerformer); Assert.Equal(2001u, tf.Tag.Year); }
        Assert.Equal("Right Title", S.Library.Track(id)!.Title);
        Assert.Equal(r.Value.JobId, S.TagFix.LastEditJob());
        Assert.Null(S.TagFix.Undo(r.Value.JobId));
        using (var tf = TagLib.File.Create(p)) { Assert.Equal("Wrong Title", tf.Tag.Title); Assert.Equal("Wrong Artist", tf.Tag.FirstPerformer); Assert.Equal(1999u, tf.Tag.Year); }
        Assert.Equal("Wrong Title", S.Library.Track(id)!.Title);
    }

    [Fact]
    public async Task Read_only_files_are_left_alone_the_edit_lives_in_the_database_and_survives_a_rescan()
    {
        await using var f = await ServerFixture.StartAsync(); var S = f.Server.S; using var d = new TempDir();
        var music = Directory.CreateDirectory(Path.Combine(d.Path, "music")).FullName;
        var p = TestMedia.Tone(Path.Combine(music, "01.mp3"), 1, 440, "Share Song", "Share Artist", "Share Album", 1);
        S.Library.AddRoot(music); S.Library.Scan(); long id = S.Library.Search("Share Song").Single().Id;
        if (OperatingSystem.IsWindows()) File.SetAttributes(p, FileAttributes.ReadOnly); else File.SetUnixFileMode(p, UnixFileMode.UserRead | UnixFileMode.GroupRead | UnixFileMode.OtherRead);
        try
        {
            var before = File.ReadAllBytes(p);
            var info = JsonSerializer.SerializeToElement(S.TagFix.EditInfo(new[] { id }), new JsonSerializerOptions(JsonSerializerDefaults.Web));
            Assert.Equal(0, info.GetProperty("writable").GetInt32()); Assert.Equal(1, info.GetProperty("readOnly").GetInt32());
            var r = await S.TagFix.EditAsync(new() { [id] = new() { ["album"] = "Fixed Album", ["genre"] = "Jazz" } }, null, true);
            Assert.Equal(0, r!.Value.Files); Assert.Equal(1, r.Value.Db);
            Assert.Equal(before, File.ReadAllBytes(p));                              // the file is untouched
            Assert.Equal("Fixed Album", S.Library.Track(id)!.Album);
            File.SetLastWriteTimeUtc(p, DateTime.UtcNow.AddMinutes(1)); S.Library.Scan();   // even a changed-file re-read keeps the WavWiz edit
            Assert.Equal("Fixed Album", S.Library.Track(id)!.Album); Assert.Equal("Jazz", S.Library.Track(id)!.Genre);
            Assert.Null(S.TagFix.Undo(r.Value.JobId));
            Assert.Equal("Share Album", S.Library.Track(id)!.Album);
            S.Library.Scan(); Assert.Equal("Share Album", S.Library.Track(id)!.Album);
        }
        finally { if (OperatingSystem.IsWindows()) File.SetAttributes(p, FileAttributes.Normal); else File.SetUnixFileMode(p, UnixFileMode.UserRead | UnixFileMode.UserWrite); }
    }

    [Fact]
    public void A_musicbrainz_release_is_matched_by_track_number_title_or_length()
    {
        using var doc = JsonDocument.Parse("""
        {"id":"rel-1","title":"Abbey Road","date":"1969-09-26","country":"GB","cover-art-archive":{"front":true},
         "artist-credit":[{"name":"The Beatles","joinphrase":""}],"genres":[{"name":"rock","count":9},{"name":"pop","count":2}],
         "media":[{"position":1,"tracks":[
           {"position":1,"title":"Come Together","length":259000,"recording":{"title":"Come Together"}},
           {"position":2,"title":"Something","length":182000,"recording":{"title":"Something"}},
           {"position":3,"title":"Maxwell's Silver Hammer","length":207000,"recording":{"title":"Maxwell's Silver Hammer"}}]}]}
        """);
        var ts = new List<TagFixService.EditTrack>
        {
            new(1, "/m/01.mp3", "come together", "beatles", "beatles", "abbey rd", 1, null, null, "", 259500, false, "MP3"),
            new(2, "/m/x.mp3", "Something", "", "", "", null, null, null, "", 0, false, "MP3"),                 // no number: by title
            new(3, "/m/y.mp3", "Track 07", "", "", "", null, null, null, "", 207400, false, "MP3"),            // no number or title: by length
        };
        var c = TagFixService.MatchRelease(doc.RootElement, ts)!;
        Assert.Equal(3, c.Matched); Assert.Equal("https://coverartarchive.org/release/rel-1/front-500", c.CoverUrl);
        var p1 = c.Proposals.Single(x => x.Id == 1);
        Assert.Equal("Come Together", p1.After["title"]); Assert.Equal("The Beatles", p1.After["albumArtist"]); Assert.Equal("Abbey Road", p1.After["album"]);
        Assert.Equal("1969", p1.After["year"]); Assert.Equal("Rock", p1.After["genre"]); Assert.Equal("come together", p1.Before["title"]);
        Assert.Equal("2", c.Proposals.Single(x => x.Id == 2).After["trackNo"]);
        Assert.Equal("Maxwell's Silver Hammer", c.Proposals.Single(x => x.Id == 3).After["title"]);
    }

    [Fact]
    public async Task Musicbrainz_requests_are_spaced_at_least_a_second_apart()
    {
        await MbGate.WaitAsync(); var sw = Stopwatch.StartNew();
        await MbGate.WaitAsync(); await MbGate.WaitAsync();
        Assert.True(sw.ElapsedMilliseconds >= 2000, $"three requests in {sw.ElapsedMilliseconds} ms");
    }

    [Fact]
    public async Task Start_station_from_a_song_never_plays_the_same_artist_twice_in_a_row()
    {
        await using var f = await ServerFixture.StartAsync(); var S = f.Server.S; var admin = f.As(f.Token(Role.Admin));
        long seed = T(S.Db, "Seed Song", "Seed Artist", "Seed Album", genre: "Rock", year: 2001);
        for (int i = 0; i < 6; i++) T(S.Db, "Seed More " + i, "Seed Artist", "Seed Album", genre: "Rock", year: 2001, trackNo: i + 2);
        for (int i = 0; i < 40; i++) T(S.Db, "Other " + i, "Artist " + (i % 8), "Album " + (i % 8), genre: "Rock", year: 1995 + i % 10);
        var j = await (await admin.PostAsJsonAsync("/api/v1/stream/station", new { trackId = seed })).Json();
        Assert.True(j.GetProperty("queued").GetInt32() >= 6);
        Assert.True(S.Keep.IsStation(Playback.Conductor.DefaultGroupId));
        var items = (await admin.GetJson("/api/v1/queue")).GetProperty("items").EnumerateArray().ToList();
        Assert.Equal("Seed Song", items[0].GetProperty("title").GetString());
        for (int i = 1; i < items.Count; i++) Assert.NotEqual(items[i - 1].GetProperty("artist").GetString(), items[i].GetProperty("artist").GetString());
        Assert.Equal(items.Count, items.Select(x => x.GetProperty("title").GetString()).Distinct().Count());
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsJsonAsync("/api/v1/stream/station", new { trackId = 999999 })).StatusCode);
        S.Keep.Set(Playback.Conductor.DefaultGroupId, "off", null);
        Assert.False(S.Keep.IsStation(Playback.Conductor.DefaultGroupId));     // changing Keep playing ends the station rules
    }

    [Fact]
    public void Playlist_art_ids_are_the_first_songs_from_different_albums_skip_missing_files_and_stop_at_eight_candidates()
    {
        var (d, db) = NewDb(); using var _ = d;
        var a1 = T(db, "A1", "Ann", "One"); var a2 = T(db, "A2", "Ann", "One", trackNo: 2); var b1 = T(db, "B1", "Bo", "Two");
        var gone = T(db, "C1", "Cy", "Three"); db.Exec("UPDATE track SET missing=2 WHERE id=$i", ("$i", gone));
        var d1 = T(db, "D1", "Di", "Four"); var e1 = T(db, "E1", "Ed", "Five"); var f1 = T(db, "F1", "Fa", "Six");
        var pl = db.Insert("INSERT INTO playlist(name,created_at,updated_at) VALUES('Mix','x','x')");
        var pos = 0; foreach (var t in new[] { a1, a2, gone, b1, d1, e1, f1 }) db.Exec("INSERT INTO playlist_item(playlist_id,position,track_id) VALUES($p,$n,$t)", ("$p", pl), ("$n", pos++), ("$t", t));
        var small = db.Insert("INSERT INTO playlist(name,created_at,updated_at) VALUES('Two','x','x')");
        db.Exec("INSERT INTO playlist_item(playlist_id,position,track_id) VALUES($p,0,$t)", ("$p", small), ("$t", a1));
        db.Exec("INSERT INTO playlist_item(playlist_id,position,track_id) VALUES($p,1,$t)", ("$p", small), ("$t", a2));
        var art = PlaybackApi.PlaylistArt(db);
        Assert.Equal(new[] { a1, b1, d1, e1, f1, a2 }, art[pl]); // 0.8.3: one per album first, the missing file skipped, then the next songs (up to eight candidates; the page keeps the first four that load)
        Assert.Equal(new[] { a1, a2 }, art[small]);               // fewer albums than four: fills with the next songs
        Assert.False(art.ContainsKey(9999));
    }
}
