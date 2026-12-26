using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using WavWiz.PlayerCore;
namespace WavWiz.Server.Tests;

/// <summary>HWMP-118 (Trevor, Dec 20 2026): a microphone on another PC (PCBOXV3D) that is not turned on can never play or be captured;
/// once an administrator turns it on and makes it a live source it plays, and turning it off stops it again.</summary>
public class InputsDisabledHwmp118Tests
{
    private static async Task Until(Func<Task<bool>> ok, string what, int ms = 10_000)
    {
        var sw = System.Diagnostics.Stopwatch.StartNew();
        while (sw.ElapsedMilliseconds < ms) { if (await ok()) return; await Task.Delay(50); }
        Assert.Fail(what);
    }
    private static async Task<JsonElement> Mic(HttpClient c, string pc) => (await c.GetFromJsonAsync<JsonElement>("/api/v1/inputs")).GetProperty("inputs").EnumerateArray()
        .First(x => x.GetProperty("kind").GetString() == "mic" && true);

    [Fact]
    public async Task A_microphone_on_another_pc_that_is_not_turned_on_cannot_play_or_open()
    {
        var f = await ServerFixture.StartAsync(); await using var _f = f;
        f.Server.S.Inputs!.IsServerPc = _ => false;
        var admin = f.As(f.Token(WavWiz.Server.Role.Admin, "a"));
        var syn = new SynthInputProvider();
        await using var pc = await FakePc.StartAsync(f, "pc-v3d", "PCBOXV3D", inputs: syn); await pc.WaitConnected();
        await Until(async () => (await admin.GetFromJsonAsync<JsonElement>("/api/v1/inputs")).GetProperty("inputs").GetArrayLength() == 4, "the inputs were not listed");
        var mic = await Mic(admin, "PCBOXV3D"); var id = mic.GetProperty("id").GetString();
        Assert.False(mic.GetProperty("enabled").GetBoolean());                  // off until an administrator turns it on

        // not turned on: Play is refused and the Player is never asked to capture the mic
        Assert.Equal(HttpStatusCode.Conflict, (await admin.PostAsJsonAsync($"/api/v1/inputs/{id}/play", new { })).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await admin.PostAsJsonAsync($"/api/v1/inputs/{id}/play", new { zoneId = "everywhere" })).StatusCode);
        await admin.PostAsJsonAsync("/api/v1/inputs/meter", new { on = true });
        await Task.Delay(1200);
        Assert.Equal(0, syn.Started);
        mic = await Mic(admin, "PCBOXV3D");
        Assert.False(mic.GetProperty("playing").GetBoolean()); Assert.False(mic.GetProperty("capturing").GetBoolean());

        // turned on but still Muted (Announce only): still refused
        Assert.Equal(HttpStatusCode.OK, (await admin.PutAsJsonAsync($"/api/v1/inputs/{id}", new { enabled = true })).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await admin.PostAsJsonAsync($"/api/v1/inputs/{id}/play", new { })).StatusCode);
        await Task.Delay(300); Assert.Equal(0, syn.Started);

        // administrator makes it a live source: it plays
        Assert.Equal(HttpStatusCode.OK, (await admin.PutAsJsonAsync($"/api/v1/inputs/{id}", new { liveSource = true })).StatusCode);
        syn.Level["in-mic-1"] = 0.3f;
        Assert.Equal(HttpStatusCode.OK, (await admin.PostAsJsonAsync($"/api/v1/inputs/{id}/play", new { })).StatusCode);
        await Until(() => Task.FromResult(syn.Started == 1), "the live mic did not open");
        await Until(async () => (await Mic(admin, "PCBOXV3D")).GetProperty("playing").GetBoolean(), "the mic is not playing");

        // turned off again: it stops and cannot be played
        Assert.Equal(HttpStatusCode.OK, (await admin.PutAsJsonAsync($"/api/v1/inputs/{id}", new { enabled = false })).StatusCode);
        await Until(() => Task.FromResult(syn.Stopped >= 1), "the mic stayed open after it was turned off");
        Assert.False((await Mic(admin, "PCBOXV3D")).GetProperty("playing").GetBoolean());
        Assert.Equal(HttpStatusCode.Conflict, (await admin.PostAsJsonAsync($"/api/v1/inputs/{id}/play", new { })).StatusCode);
    }
}
