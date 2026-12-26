using System.Net;
using System.Text.Json;
using WavWiz.Server.Zones;
namespace WavWiz.Server.Tests;

/// <summary>0.3.2 F4 zone volume (offset-keeping, mute) and F18 per-room max-volume lock, enforced on the server for every source.</summary>
public class Release032VolumeTests
{
    private static async Task<(ServerFixture f, HttpClient admin, FakePc a, FakePc b, long ida, long idb)> TwoPcs()
    {
        var f = await ServerFixture.StartAsync(); await f.SetupAdmin(); var admin = f.As(f.Token(Role.Admin, "admin"));
        var a = await FakePc.StartAsync(f, "pc-a", "Kitchen"); var b = await FakePc.StartAsync(f, "pc-b", "Garage"); await a.WaitConnected(); await b.WaitConnected();
        var zs = await admin.GetJson("/api/v1/zones");
        for (int i = 0; i < 100 && zs.GetArrayLength() < 2; i++) { await Task.Delay(50); zs = await admin.GetJson("/api/v1/zones"); }
        long Id(string pid) => zs.EnumerateArray().First(z => z.GetProperty("playerId").GetString() == pid).GetProperty("id").GetInt64();
        return (f, admin, a, b, Id("pc-a"), Id("pc-b"));
    }
    private static async Task<double> Vol(HttpClient c, long id) => (await c.GetJson("/api/v1/zones")).EnumerateArray().First(z => z.GetProperty("id").GetInt64() == id).GetProperty("volume").GetDouble();

    [Fact]
    public void ZoneVolume_level_is_a_whole_number_average_of_RELATIVE_levels_and_the_max_scales_the_output()
    {
        // Dec 15 2026 (Trevor): zone volume is always a whole number; a speaker's max is its 100 % and scales its output
        Assert.Equal(75, ZoneVolume.Level(new List<double> { 90, 60 }));
        Assert.Equal(33, ZoneVolume.Level(new List<double> { 33.4, 33.4 })); Assert.Equal(34, ZoneVolume.Level(new List<double> { 33.5, 33.5 }));
        Assert.Equal(0, ZoneVolume.Level(new List<double>())); Assert.Equal(100, ZoneVolume.Level(new List<double> { 100, 100.4 }));
        Assert.Equal(50, ZoneVolume.Relative(15, 30)); Assert.Equal(100, ZoneVolume.Relative(30, 30)); Assert.Equal(0, ZoneVolume.Relative(5, 0));
        Assert.Equal(35, ZoneVolume.Output(50, 70)); Assert.Equal(70, ZoneVolume.Output(100, 70)); Assert.Equal(13.6, ZoneVolume.Output(34, 40)); Assert.Equal(0, ZoneVolume.Output(0, 40));
    }

    [Fact]
    public void VolumeCap_only_ever_lowers_and_only_when_locked()
    {
        var c = new VolumeCap(40, true);
        Assert.Equal(40, VolumeCap.Apply(100, c)); Assert.Equal(40, VolumeCap.Apply(80, c)); Assert.Equal(30, VolumeCap.Apply(30, c)); Assert.Equal(0, VolumeCap.Apply(0, c));
        Assert.Equal(80, VolumeCap.Apply(80, c with { Locked = false })); Assert.Equal(80, VolumeCap.Apply(80, VolumeCap.None));
    }

    [Fact]
    public async Task Locked_cap_holds_against_master_device_zone_scene_and_api_lowering_works_unlock_restores()
    {
        var (f, admin, a, b, ida, idb) = await TwoPcs(); await using var _f = f; await using var _a = a; await using var _b = b;
        (await admin.PatchAsJsonAsync($"/api/v1/zones/{ida}", new { volume = 30 })).EnsureSuccessStatusCode();
        (await admin.PatchAsJsonAsync($"/api/v1/zones/{idb}", new { volume = 30 })).EnsureSuccessStatusCode();
        // only an admin may change the cap
        var ctl = f.As(f.Token(Role.Control, "phone"));
        Assert.Equal(HttpStatusCode.Forbidden, (await ctl.PutAsJsonAsync($"/api/v1/zones/{ida}/volcap", new { cap = 90, locked = false })).StatusCode);
        (await admin.PutAsJsonAsync($"/api/v1/zones/{ida}/volcap", new { cap = 40, locked = true })).EnsureSuccessStatusCode();
        var z = (await admin.GetJson("/api/v1/zones")).EnumerateArray().First(x => x.GetProperty("id").GetInt64() == ida);
        Assert.Equal(40, z.GetProperty("volCap").GetDouble()); Assert.True(z.GetProperty("volLocked").GetBoolean());
        // master to 100: the capped room stays at 40, the other keeps moving
        (await admin.PostAsJsonAsync("/api/v1/zones/master", new { set = 100 })).EnsureSuccessStatusCode();
        Assert.Equal(40, await Vol(admin, ida)); Assert.True(await Vol(admin, idb) > 40);
        // device slider / API / mini player (all PATCH /zones/{id}) asking 80 gives 40, also for a Control token
        (await ctl.PatchAsJsonAsync($"/api/v1/zones/{ida}", new { volume = 80 })).EnsureSuccessStatusCode(); Assert.Equal(40, await Vol(admin, ida));
        // a scene / schedule / alarm "volumes" step goes through the same server write
        Assert.Null(f.Server.S.Zones.Patch(ida, null, 80, null, null)); Assert.Equal(40, await Vol(admin, ida));
        // zone slider
        var g = await (await admin.PostAsJsonAsync("/api/v1/groups", new { name = "Both", deviceIds = new[] { ida, idb } })).Json();
        (await admin.PostAsJsonAsync($"/api/v1/groups/{g.GetProperty("id").GetInt64()}/volume", new { set = 95 })).EnsureSuccessStatusCode();
        Assert.Equal(38, await Vol(admin, ida));   // Dec 15 2026: zone 95 = 95 % of this speaker's own max (40), not a clamp at 40
        // lowering is always allowed
        (await ctl.PatchAsJsonAsync($"/api/v1/zones/{ida}", new { volume = 25 })).EnsureSuccessStatusCode(); Assert.Equal(25, await Vol(admin, ida));
        // the cap is saved (survives a restart: it lives in the database)
        Assert.Contains("\"Locked\":true", f.Server.S.Db.Setting("volcap." + ida));
        // unlock: normal behavior again
        (await admin.PutAsJsonAsync($"/api/v1/zones/{ida}/volcap", new { locked = false })).EnsureSuccessStatusCode();
        (await ctl.PatchAsJsonAsync($"/api/v1/zones/{ida}", new { volume = 80 })).EnsureSuccessStatusCode(); Assert.Equal(80, await Vol(admin, ida));
        // locking a max SCALES the speaker (80 % of 100 -> 80 % of 50) so its place on the zone slider does not move
        (await admin.PutAsJsonAsync($"/api/v1/zones/{ida}/volcap", new { cap = 50, locked = true })).EnsureSuccessStatusCode(); Assert.Equal(40, await Vol(admin, ida));
    }

    [Fact]
    public async Task Zone_volume_moves_members_together_and_zone_mute_mutes_all_members()
    {
        var (f, admin, a, b, ida, idb) = await TwoPcs(); await using var _f = f; await using var _a = a; await using var _b = b;
        (await admin.PatchAsJsonAsync($"/api/v1/zones/{ida}", new { volume = 90 })).EnsureSuccessStatusCode();
        (await admin.PatchAsJsonAsync($"/api/v1/zones/{idb}", new { volume = 60 })).EnsureSuccessStatusCode();
        var g = await (await admin.PostAsJsonAsync("/api/v1/groups", new { name = "Both", deviceIds = new[] { ida, idb } })).Json(); var gid = g.GetProperty("id").GetInt64();
        Assert.Equal(75, g.GetProperty("volume").GetDouble());
        (await admin.PostAsJsonAsync($"/api/v1/groups/{gid}/volume", new { set = 95 })).EnsureSuccessStatusCode();
        Assert.Equal(95, await Vol(admin, ida)); Assert.Equal(95, await Vol(admin, idb));     // zone x max / 100: both max 100 -> both 95
        (await admin.PostAsJsonAsync($"/api/v1/groups/{gid}/volume", new { set = 75 })).EnsureSuccessStatusCode();
        Assert.Equal(75, await Vol(admin, ida)); Assert.Equal(75, await Vol(admin, idb));
        (await admin.PostAsJsonAsync($"/api/v1/groups/{gid}/mute", new { muted = true })).EnsureSuccessStatusCode();
        var zs = (await admin.GetJson("/api/v1/zones")).EnumerateArray().Where(z => z.GetProperty("id").GetInt64() is var i && (i == ida || i == idb));
        Assert.All(zs, z => Assert.True(z.GetProperty("muted").GetBoolean()));
        Assert.True((await admin.GetJson("/api/v1/groups")).EnumerateArray().First(x => x.GetProperty("id").GetInt64() == gid).GetProperty("muted").GetBoolean());
    }

    private static async Task<JsonElement> Grp(HttpClient c, long gid) => (await c.GetJson("/api/v1/groups")).EnumerateArray().First(x => x.GetProperty("id").GetInt64() == gid);

    [Fact]
    public async Task Zone_volume_is_a_whole_number_and_each_speaker_plays_at_zone_times_its_own_max()
    {
        var (f, admin, a, b, ida, idb) = await TwoPcs(); await using var _f = f; await using var _a = a; await using var _b = b;
        (await admin.PutAsJsonAsync($"/api/v1/zones/{ida}/volcap", new { cap = 40, locked = true })).EnsureSuccessStatusCode();   // A's max is 40 = its own 100 %
        var gid = (await (await admin.PostAsJsonAsync("/api/v1/groups", new { name = "Den", deviceIds = new[] { ida, idb } })).Json()).GetProperty("id").GetInt64();
        (await admin.PostAsJsonAsync($"/api/v1/groups/{gid}/volume", new { set = 33.92 })).EnsureSuccessStatusCode();   // decimals in: a whole number out
        Assert.Equal(34, (await Grp(admin, gid)).GetProperty("volume").GetDouble());
        Assert.Equal(13.6, await Vol(admin, ida), 2); Assert.Equal(34, await Vol(admin, idb), 2);
        (await admin.PostAsJsonAsync($"/api/v1/groups/{gid}/volume", new { set = 100 })).EnsureSuccessStatusCode();
        Assert.Equal(100, (await Grp(admin, gid)).GetProperty("volume").GetDouble());   // the speaker max does not clip the zone slider
        Assert.Equal(40, await Vol(admin, ida), 2); Assert.Equal(100, await Vol(admin, idb), 2);   // zone 100 = each speaker at its own max
        (await admin.PostAsJsonAsync($"/api/v1/groups/{gid}/volume", new { set = 50 })).EnsureSuccessStatusCode();
        Assert.Equal(20, await Vol(admin, ida), 2); Assert.Equal(50, await Vol(admin, idb), 2);   // zone 50 = each at 50 % of its max
        var gv = (await Grp(admin, gid)).GetProperty("volume").GetDouble(); Assert.Equal(Math.Round(gv), gv);
    }

    [Fact]
    public async Task Changing_one_speakers_max_rescales_that_speaker_and_never_moves_the_zone_volume()
    {
        var (f, admin, a, b, ida, idb) = await TwoPcs(); await using var _f = f; await using var _a = a; await using var _b = b;
        var gid = (await (await admin.PostAsJsonAsync("/api/v1/groups", new { name = "Den", deviceIds = new[] { ida, idb } })).Json()).GetProperty("id").GetInt64();
        (await admin.PostAsJsonAsync($"/api/v1/groups/{gid}/volume", new { set = 60 })).EnsureSuccessStatusCode();
        (await admin.PutAsJsonAsync($"/api/v1/zones/{ida}/volcap", new { cap = 50, locked = true })).EnsureSuccessStatusCode();
        Assert.Equal(60, (await Grp(admin, gid)).GetProperty("volume").GetDouble());   // the zone slider did not move (not capped, not averaged)
        Assert.Equal(30, await Vol(admin, ida), 2); Assert.Equal(60, await Vol(admin, idb), 2);   // only that speaker's output came down (60 % of 50)
        (await admin.PutAsJsonAsync($"/api/v1/zones/{ida}/volcap", new { cap = 20, locked = true })).EnsureSuccessStatusCode();
        Assert.Equal(60, (await Grp(admin, gid)).GetProperty("volume").GetDouble()); Assert.Equal(12, await Vol(admin, ida), 2);
        (await admin.PutAsJsonAsync($"/api/v1/zones/{ida}/volcap", new { cap = 100, locked = false })).EnsureSuccessStatusCode();
        Assert.Equal(60, (await Grp(admin, gid)).GetProperty("volume").GetDouble()); Assert.Equal(60, await Vol(admin, ida), 2);   // back to its full range, same place on the slider
        // a low speaker max is not a zone cap: the zone slider still goes to 100
        (await admin.PutAsJsonAsync($"/api/v1/zones/{ida}/volcap", new { cap = 10, locked = true })).EnsureSuccessStatusCode();
        (await admin.PostAsJsonAsync($"/api/v1/groups/{gid}/volume", new { set = 100 })).EnsureSuccessStatusCode();
        Assert.Equal(100, (await Grp(admin, gid)).GetProperty("volume").GetDouble()); Assert.Equal(10, await Vol(admin, ida), 2);
    }

    [Fact]
    public async Task A_zone_cap_still_limits_the_zone_slider_and_scales_every_speaker_in_proportion()
    {
        var (f, admin, a, b, ida, idb) = await TwoPcs(); await using var _f = f; await using var _a = a; await using var _b = b;
        (await admin.PutAsJsonAsync($"/api/v1/zones/{ida}/volcap", new { cap = 40, locked = true })).EnsureSuccessStatusCode();
        var gid = (await (await admin.PostAsJsonAsync("/api/v1/groups", new { name = "Den", deviceIds = new[] { ida, idb } })).Json()).GetProperty("id").GetInt64();
        (await admin.PutAsJsonAsync($"/api/v1/groups/{gid}/volcap", new { cap = 50, locked = true })).EnsureSuccessStatusCode();
        (await admin.PostAsJsonAsync($"/api/v1/groups/{gid}/volume", new { set = 100 })).EnsureSuccessStatusCode();
        Assert.Equal(50, (await Grp(admin, gid)).GetProperty("volume").GetDouble());                   // the zone cap stops the zone slider
        Assert.Equal(20, await Vol(admin, ida), 2); Assert.Equal(50, await Vol(admin, idb), 2);        // 50 % of each speaker's max
        Assert.Equal(20, f.Server.S.Zones.EffectiveCap(ida)); Assert.Equal(50, f.Server.S.Zones.EffectiveCap(idb));   // speaker output ceiling = its max x the zone cap
        (await admin.PatchAsJsonAsync($"/api/v1/zones/{ida}", new { volume = 90 })).EnsureSuccessStatusCode(); Assert.Equal(20, await Vol(admin, ida), 2);
    }
}
