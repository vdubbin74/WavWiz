using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using WavWiz.Server.Features;
using WavWiz.Server.Media;
using WavWiz.Server.Playback;
namespace WavWiz.Server.Tests;

/// <summary>0.8.3 playlist save upgrade (approved): the queue remembers its source playlist per zone, real edits mark it edited, Save changes / Save as new.</summary>
public class PlaylistSave083Tests
{
    static async Task<JsonElement?> Link(HttpClient c) { var q = await c.GetJson("/api/v1/queue"); var p = q.GetProperty("playlist"); return p.ValueKind == JsonValueKind.Null ? null : p; }
    static async Task<long> NewPlaylist(HttpClient c, string name, params long[] ids) => (await (await c.PostAsJsonAsync("/api/v1/playlists", new { name, trackIds = ids })).Json()).GetProperty("id").GetInt64();
    static List<long> Items(Db db, long pid) => db.Query("SELECT track_id FROM playlist_item WHERE playlist_id=$p ORDER BY position", r => r.GetInt64(0), ("$p", pid));

    [Fact]
    public async Task Playing_a_playlist_links_the_queue_and_only_real_edits_mark_it_edited()
    {
        await using var f = await ServerFixture.StartAsync(); var S = f.Server.S; var admin = f.As(f.Token(Role.Admin));
        var t = Enumerable.Range(0, 4).Select(i => KeepPlayingTests.Track(S.Db, "S" + i, "A", "Pop")).ToArray();
        var pid = await NewPlaylist(admin, "Road trip", t[0], t[1], t[2]);
        Assert.Null(await Link(admin));
        Assert.Equal(HttpStatusCode.OK, (await admin.PostAsJsonAsync("/api/v1/queue/add", new { kind = "playlist", id = pid })).StatusCode);   // into an empty queue
        var l = (await Link(admin))!.Value;
        Assert.Equal(pid, l.GetProperty("id").GetInt64()); Assert.Equal("Road trip", l.GetProperty("name").GetString()); Assert.Equal("playlist", l.GetProperty("kind").GetString());
        Assert.False(l.GetProperty("edited").GetBoolean()); Assert.True(l.GetProperty("canSave").GetBoolean());
        // not edits: shuffle, repeat, jump / next (play history), Keep playing's own songs
        await admin.PostAsJsonAsync("/api/v1/stream/shuffle", new { on = true }); await admin.PostAsJsonAsync("/api/v1/stream/repeat", new { mode = "all" });
        await admin.PostAsJsonAsync("/api/v1/stream/jump", new { index = 1 });
        S.Conductor.Add(S.Conductor.TracksToItems(new[] { t[3] }).Select(x => x with { Origin = KeepPlayingService.Origin }), false);
        Assert.False((await Link(admin))!.Value.GetProperty("edited").GetBoolean());
        // a real edit: move
        Assert.Equal(HttpStatusCode.OK, (await admin.PostAsJsonAsync("/api/v1/queue/move", new { from = 0, to = 2 })).StatusCode);
        Assert.True((await Link(admin))!.Value.GetProperty("edited").GetBoolean());
        // Save changes writes the queue back (Keep playing's song left out) and clears Edited
        var r = await (await admin.PostAsJsonAsync("/api/v1/queue/playlist/save", new { })).Json();
        Assert.Equal(3, r.GetProperty("saved").GetInt32());
        Assert.Equal(new[] { t[1], t[2], t[0] }, Items(S.Db, pid));
        Assert.False((await Link(admin))!.Value.GetProperty("edited").GetBoolean());
        // remove and add are edits too
        Assert.Equal(HttpStatusCode.OK, (await admin.DeleteAsync("/api/v1/queue/0")).StatusCode);
        Assert.True((await Link(admin))!.Value.GetProperty("edited").GetBoolean());
        await admin.PostAsJsonAsync("/api/v1/queue/playlist/save", new { });
        Assert.Equal(HttpStatusCode.OK, (await admin.PostAsJsonAsync("/api/v1/queue/add", new { kind = "tracks", ids = new[] { t[3] } })).StatusCode);
        Assert.True((await Link(admin))!.Value.GetProperty("edited").GetBoolean());
        // Clear forgets the playlist
        await admin.PostAsJsonAsync("/api/v1/queue/clear", new { });
        Assert.Null(await Link(admin));
    }

    [Fact]
    public async Task Save_as_new_links_the_queue_to_the_new_playlist_and_renames_follow()
    {
        await using var f = await ServerFixture.StartAsync(); var S = f.Server.S; var admin = f.As(f.Token(Role.Admin));
        var t = Enumerable.Range(0, 3).Select(i => KeepPlayingTests.Track(S.Db, "S" + i, "A", "Pop")).ToArray();
        var pid = await NewPlaylist(admin, "Mine", t[0], t[1]);
        await admin.PostAsJsonAsync("/api/v1/queue/add", new { kind = "playlist", id = pid });
        await admin.PostAsJsonAsync("/api/v1/queue/add", new { kind = "tracks", ids = new[] { t[2] } });
        var nid = (await (await admin.PostAsJsonAsync("/api/v1/playlists", new { name = "Mine (edited)", fromQueue = true })).Json()).GetProperty("id").GetInt64();
        var l = (await Link(admin))!.Value;
        Assert.Equal(nid, l.GetProperty("id").GetInt64()); Assert.False(l.GetProperty("edited").GetBoolean());
        Assert.Equal(new[] { t[0], t[1] }, Items(S.Db, pid));   // the original is untouched
        Assert.Equal(new[] { t[0], t[1], t[2] }, Items(S.Db, nid));
        await admin.PutAsJsonAsync($"/api/v1/playlists/{nid}", new { name = "Renamed" });
        Assert.Equal("Renamed", (await Link(admin))!.Value.GetProperty("name").GetString());
        // a deleted playlist can only be saved as new
        await admin.DeleteAsync($"/api/v1/playlists/{nid}");
        l = (await Link(admin))!.Value; Assert.Equal("mixed", l.GetProperty("kind").GetString()); Assert.False(l.GetProperty("canSave").GetBoolean());
        Assert.Equal(HttpStatusCode.Conflict, (await admin.PostAsJsonAsync("/api/v1/queue/playlist/save", new { })).StatusCode);
    }

    [Fact]
    public async Task Smart_and_mixed_queues_only_offer_save_as_new()
    {
        await using var f = await ServerFixture.StartAsync(); var S = f.Server.S; var admin = f.As(f.Token(Role.Admin));
        var j = KeepPlayingTests.Track(S.Db, "J", "Miles", "Jazz"); var p1 = KeepPlayingTests.Track(S.Db, "P", "Pop", "Pop");
        var sid = (await (await admin.PostAsJsonAsync("/api/v1/smart", new { name = "Jazz", rules = new { genre = "jazz" } })).Json()).GetProperty("id").GetInt64();
        await admin.PostAsJsonAsync("/api/v1/queue/add", new { kind = "smart", id = sid });
        var l = (await Link(admin))!.Value;
        Assert.Equal("smart", l.GetProperty("kind").GetString()); Assert.Equal("Jazz", l.GetProperty("name").GetString()); Assert.False(l.GetProperty("canSave").GetBoolean());
        Assert.Equal(HttpStatusCode.Conflict, (await admin.PostAsJsonAsync("/api/v1/queue/playlist/save", new { })).StatusCode);
        await admin.PostAsJsonAsync("/api/v1/queue/clear", new { });
        var a = await NewPlaylist(admin, "A", j); var b = await NewPlaylist(admin, "B", p1);
        await admin.PostAsJsonAsync("/api/v1/queue/add", new { kind = "playlist", id = a });
        await admin.PostAsJsonAsync("/api/v1/queue/add", new { kind = "playlist", id = b });   // another playlist on top
        l = (await Link(admin))!.Value;
        Assert.Equal("mixed", l.GetProperty("kind").GetString()); Assert.True(l.GetProperty("edited").GetBoolean()); Assert.False(l.GetProperty("canSave").GetBoolean());
    }

    [Fact]
    public async Task The_link_is_per_zone_and_survives_a_restart_and_undo()
    {
        await using var f = await ServerFixture.StartAsync(); var S = f.Server.S; var admin = f.As(f.Token(Role.Admin));
        var t = KeepPlayingTests.Track(S.Db, "S", "A", "Pop"); var t2 = KeepPlayingTests.Track(S.Db, "S2", "A", "Pop");
        var pid = await NewPlaylist(admin, "Keepers", t);
        await admin.PostAsJsonAsync("/api/v1/queue/add", new { kind = "playlist", id = pid });
        await admin.PostAsJsonAsync("/api/v1/queue/add", new { kind = "tracks", ids = new[] { t2 } });
        var json = S.Conductor.BuildLastJson(); Assert.Contains("\"pl\":{", json);
        using var other = new Conductor(S.Db, new EventHub(), TestMedia.Ffmpeg, null, "g:other");
        Assert.Null(other.Link);   // per zone: another conductor knows nothing of it
        other.RestoreSnapshot(json, "restored");
        Assert.Equal(new Conductor.PlaylistLink(pid, "Keepers", "playlist", true), other.Link);
        // Undo after Clear puts the link back with the songs
        var cl = await (await admin.PostAsJsonAsync("/api/v1/queue/clear", new { })).Json(); Assert.Null(await Link(admin));
        await admin.PostAsJsonAsync("/api/v1/queue/undo", new { token = cl.GetProperty("queueUndo").GetString() });
        var l = (await Link(admin))!.Value; Assert.Equal(pid, l.GetProperty("id").GetInt64()); Assert.True(l.GetProperty("edited").GetBoolean());
    }
}
