using System.Net.Http.Json;
namespace WavWiz.Server.Tests;

/// <summary>HWMP-134: /zones reports each output's "Direct (no processing)" state so Speaker cards can show a Direct tag on page load.</summary>
public class Hwmp134DirectTagTests
{
    private static async Task<bool?> DirectOf(HttpClient admin, string dev)
    {
        foreach (var z in (await admin.GetJson("/api/v1/zones")).EnumerateArray())
            foreach (var o in z.GetProperty("outputs").EnumerateArray())
                if (o.GetProperty("deviceId").GetString() == dev) return o.GetProperty("direct").GetBoolean();
        return null;
    }

    [Fact]
    public async Task Zones_report_direct_on_the_output_when_the_assigned_preset_has_Direct_on()
    {
        await using var f = await ServerFixture.StartAsync(); var admin = f.As(f.Token(Role.Admin));
        await using var a = await FakePc.StartAsync(f, "pc-direct", "PCBOX"); await a.WaitConnected();
        string dev = "";
        for (int i = 0; i < 80 && dev == ""; i++)
        {
            dev = (await admin.GetJson("/api/v1/zones")).EnumerateArray().SelectMany(z => z.GetProperty("outputs").EnumerateArray()).Select(o => o.GetProperty("deviceId").GetString() ?? "").FirstOrDefault(x => x != "") ?? "";
            if (dev == "") await Task.Delay(100);
        }
        Assert.NotEqual("", dev);
        Assert.Equal(false, await DirectOf(admin, dev));
        var on = (await (await admin.PostAsJsonAsync("/api/v1/dsp/presets", new { name = "PCBOX EQ", preset = new { direct = true } })).Json()).GetProperty("id").GetInt64();
        (await admin.PutAsJsonAsync($"/api/v1/dsp/assignments/{Uri.EscapeDataString(dev)}", new { presetId = on, enabled = true, bypass = false })).EnsureSuccessStatusCode();
        Assert.Equal(true, await DirectOf(admin, dev));
        (await admin.PutAsJsonAsync($"/api/v1/dsp/presets/{on}", new { name = "PCBOX EQ", preset = new { direct = false } })).EnsureSuccessStatusCode();
        Assert.Equal(false, await DirectOf(admin, dev));
    }
}
