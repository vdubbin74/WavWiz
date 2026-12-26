using System.Net;
using System.Text.Json;
using WavWiz.Server.Host;
using WavWiz.Server.Zones;
namespace WavWiz.Server.Tests;

/// <summary>HWMP-151 (Trevor, Dec 22 2026, iPhone): the Main Queue Speakers sheet said "1 of 4 speakers" while every checkbox was empty.
/// A speaker that was forgotten stayed saved on the queue. Now a forgotten speaker leaves every queue, and ids already stuck in saved
/// queues are cleaned when the queues are read. Offline speakers that still exist stay assigned.</summary>
public class Hwmp151StaleQueueSpeakerTests
{
    static async Task<Dictionary<string, long>> Devs(HttpClient admin) => (await admin.GetJson("/api/v1/zones")).EnumerateArray()
        .ToDictionary(z => z.GetProperty("playerId").GetString()!, z => z.GetProperty("id").GetInt64());

    static async Task<long[]> QueueDevs(HttpClient admin, string qid) => (await admin.GetJson("/api/v1/queues")).GetProperty("queues").EnumerateArray()
        .First(q => q.GetProperty("id").GetString() == qid).GetProperty("deviceIds").EnumerateArray().Select(x => x.GetInt64()).OrderBy(x => x).ToArray();

    static Task<HttpResponseMessage> Assign(HttpClient admin, string qid, long dev, bool on)
        => admin.PostAsJsonAsync($"/api/v1/queues/{qid}/speaker", new { deviceId = dev, assigned = on });

    [Fact]
    public async Task Forgetting_a_speaker_removes_it_from_every_queue_and_offline_speakers_stay()
    {
        await using var f = await ServerFixture.StartAsync();
        var admin = f.As(f.Token(Role.Admin));
        await using var a = await FakePc.StartAsync(f, "pc-a", "Speaker A");
        var b = await FakePc.StartAsync(f, "pc-b", "Speaker B");
        await using var c = await FakePc.StartAsync(f, "pc-c", "Speaker C");
        await a.WaitConnected(); await b.WaitConnected(); await c.WaitConnected();
        for (int i = 0; i < 100 && f.Server.S.Zones.Zones().Count < 3; i++) await Task.Delay(50);
        var d = await Devs(admin);
        long idA = d["pc-a"], idB = d["pc-b"], idC = d["pc-c"];

        // Main Queue: A + B. A second queue: C (assignment moves a speaker off other queues, so C is not on Main).
        await admin.GetJson("/api/v1/queues");   // bootstrap
        foreach (var id in (await QueueDevs(admin, "default"))) (await Assign(admin, "default", id, false)).EnsureSuccessStatusCode();
        (await Assign(admin, "default", idA, true)).EnsureSuccessStatusCode();
        (await Assign(admin, "default", idB, true)).EnsureSuccessStatusCode();
        var created = await (await admin.PostAsJsonAsync("/api/v1/queues", new { name = "Party", deviceIds = new[] { idC } })).Json();
        string party = created.GetProperty("queue").GetProperty("id").GetString()!;
        Assert.Equal(new[] { idA, idB }.OrderBy(x => x), await QueueDevs(admin, "default"));
        Assert.Equal(new[] { idC }, await QueueDevs(admin, party));

        // B goes offline (still exists): it stays checked on Main Queue.
        await b.DisposeAsync();
        for (int i = 0; i < 100 && f.Server.S.Zones.Zones().Any(z => z.PlayerId == "pc-b" && z.Connected); i++) await Task.Delay(50);
        Assert.Contains(idB, await QueueDevs(admin, "default"));

        // Forget A: it leaves Main Queue, B (offline) stays.
        (await admin.DeleteAsync("/api/v1/players/pc-a")).EnsureSuccessStatusCode();
        Assert.Equal(new[] { idB }, await QueueDevs(admin, "default"));
        var saved = f.Server.S.Db.Setting(QueueService.StateKey)!;
        Assert.DoesNotContain(idA, JsonSerializer.Deserialize<List<QueueDef>>(saved)!.SelectMany(q => q.DeviceIds));

        // Forget C: it leaves the Party queue too.
        (await admin.PostAsync("/api/v1/players/pc-c/forget", null)).EnsureSuccessStatusCode();
        Assert.Empty(await QueueDevs(admin, party));

        // Assignment still works afterwards: B can be unchecked and checked again.
        (await Assign(admin, "default", idB, false)).EnsureSuccessStatusCode();
        Assert.Empty(await QueueDevs(admin, "default"));
        (await Assign(admin, "default", idB, true)).EnsureSuccessStatusCode();
        Assert.Equal(new[] { idB }, await QueueDevs(admin, "default"));
    }

    [Fact]
    public async Task Stale_ids_already_saved_in_queues_are_cleaned_on_restart_and_read()
    {
        await using var f = await ServerFixture.StartAsync();
        var admin = f.As(f.Token(Role.Admin));
        await using var a = await FakePc.StartAsync(f, "pc-a", "Speaker A");
        await using var b = await FakePc.StartAsync(f, "pc-b", "Speaker B");
        await a.WaitConnected(); await b.WaitConnected();
        for (int i = 0; i < 100 && f.Server.S.Zones.Zones().Count < 2; i++) await Task.Delay(50);
        var d = await Devs(admin);
        long idA = d["pc-a"], idB = d["pc-b"];
        await admin.GetJson("/api/v1/queues");
        foreach (var id in (await QueueDevs(admin, "default"))) (await Assign(admin, "default", id, false)).EnsureSuccessStatusCode();
        (await Assign(admin, "default", idB, true)).EnsureSuccessStatusCode();

        // Simulate queues saved by an older version: Main Queue holds B plus a forgotten speaker id (like Trevor's "1 of 4").
        var list = JsonSerializer.Deserialize<List<QueueDef>>(f.Server.S.Db.Setting(QueueService.StateKey)!)!;
        long stale = Math.Max(idA, idB) + 1000;
        list.First(q => q.Id == "default").DeviceIds = new List<long> { stale };
        f.Server.S.Db.SetSetting(QueueService.StateKey, JsonSerializer.Serialize(list));

        // restart on the same data folder
        await f.Server.DisposeAsync(); f.Http.Dispose();
        f.Server = await WavWizServer.StartAsync(f.Cfg); f.Base = f.Server.HttpUrl; f.Http = new HttpClient(new HttpClientHandler { UseCookies = false }) { BaseAddress = new Uri(f.Base) };
        admin = f.As(f.Token(Role.Admin));

        // Trevor's case: nothing real checked, so the queue reports no speakers (was "1").
        Assert.Empty(await QueueDevs(admin, "default"));
        var saved = JsonSerializer.Deserialize<List<QueueDef>>(f.Server.S.Db.Setting(QueueService.StateKey)!)!;
        Assert.DoesNotContain(stale, saved.SelectMany(q => q.DeviceIds));

        // Existing speakers (A online, and B) can still be checked; Everywhere / zone assignment unaffected.
        (await Assign(admin, "default", idA, true)).EnsureSuccessStatusCode();
        (await Assign(admin, "default", idB, true)).EnsureSuccessStatusCode();
        Assert.Equal(new[] { idA, idB }.OrderBy(x => x), await QueueDevs(admin, "default"));
    }
}
