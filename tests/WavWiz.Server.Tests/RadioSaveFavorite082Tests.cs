using System.Text.Json;
using WavWiz.Server;
using WavWiz.Server.Features;
namespace WavWiz.Server.Tests;

/// <summary>0.8.2: adding a station never turns its heart on. Saving a Radio Browser hit (Find stations: Save / Play) creates it un-favorited; the heart stays the
/// user's own toggle (PUT /radio/{id} favorite) and an already-saved station keeps whatever state it had.</summary>
public class RadioSaveFavorite082Tests
{
    static JsonElement Hit(string name, string url) => JsonDocument.Parse(JsonSerializer.Serialize(new { name, url, tags = "jazz", favicon = (string?)null })).RootElement;
    static long Fav(Db db, long id) => (long)db.Scalar("SELECT favorite FROM radio_station WHERE id=$i", ("$i", id))!;

    [Fact]
    public void Saving_a_finder_hit_creates_the_station_without_a_heart_and_leaves_an_existing_one_alone()
    {
        using var t = new TempDir(); var db = new Db(t.File("u.db")); db.Migrate();
        var svc = new RadioFinderService(db);
        var id = svc.SaveToLibrary(Hit("Jazz FM", "https://jazz.example/stream"));
        Assert.Equal(0, Fav(db, id));
        // the user hearts it, then the same hit is saved / played again: same row, heart untouched
        db.Exec("UPDATE radio_station SET favorite=1 WHERE id=$i", ("$i", id));
        Assert.Equal(id, svc.SaveToLibrary(Hit("Jazz FM", "https://jazz.example/stream")));
        Assert.Equal(1, Fav(db, id));
        // and a heart turned off stays off
        db.Exec("UPDATE radio_station SET favorite=0 WHERE id=$i", ("$i", id));
        Assert.Equal(id, svc.SaveToLibrary(Hit("Jazz FM", "https://jazz.example/stream")));
        Assert.Equal(0, Fav(db, id));
    }
}
