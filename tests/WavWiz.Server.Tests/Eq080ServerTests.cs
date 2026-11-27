using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using WavWiz.Dsp;
namespace WavWiz.Server.Tests;

/// <summary>0.8.0 batch 6: REW / APO import, the FIR store (import, by-hash presets, taps inlined for players, the graph).</summary>
public class Eq080ServerTests
{
    private static byte[] WavFloat(float[] t, int rate)
    {
        var ms = new MemoryStream(); var w = new BinaryWriter(ms);
        w.Write("RIFF"u8); w.Write(36 + t.Length * 4); w.Write("WAVE"u8); w.Write("fmt "u8); w.Write(16); w.Write((short)3); w.Write((short)1); w.Write(rate); w.Write(rate * 4); w.Write((short)4); w.Write((short)32);
        w.Write("data"u8); w.Write(t.Length * 4); foreach (var v in t) w.Write(v); return ms.ToArray();
    }

    [Fact]
    public async Task Rew_import_fir_import_and_the_fir_follows_its_hash_to_the_player()
    {
        var f = await ServerFixture.StartAsync(); await using var _f = f;
        var c = f.As(f.Token(Role.Control, "c"));
        var rew = await (await c.PostAsJsonAsync("/api/v1/dsp/import/rew", new { text = "Preamp: -3 dB\nFilter  1: ON  PK  Fc  63.5 Hz  Gain -8.0 dB  Q 5.0\nFilter 2: ON HS Fc 8 kHz Gain -2 dB\n", name = "Kitchen" })).Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(rew.GetProperty("ok").GetBoolean());
        var room = rew.GetProperty("room"); Assert.Equal(2, room.GetProperty("bands").GetArrayLength()); Assert.Equal(-3, room.GetProperty("preampDb").GetDouble()); Assert.Equal("Kitchen", room.GetProperty("name").GetString());
        Assert.False((await (await c.PostAsJsonAsync("/api/v1/dsp/import/rew", new { text = "nothing" })).Content.ReadFromJsonAsync<JsonElement>()).GetProperty("ok").GetBoolean());

        var taps = new float[512]; taps[0] = 0.5f;
        var r = await c.PostAsync("/api/v1/dsp/import/fir?name=half.wav", new ByteArrayContent(WavFloat(taps, 48000)));
        Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        var fir = (await r.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("fir");
        var hash = fir.GetProperty("hash").GetString()!; Assert.Equal(16, hash.Length); Assert.Equal("half", fir.GetProperty("name").GetString());
        Assert.Equal(JsonValueKind.Null, fir.GetProperty("taps").ValueKind);                      // the page never holds the taps
        Assert.Equal(HttpStatusCode.BadRequest, (await c.PostAsync("/api/v1/dsp/import/fir", new ByteArrayContent("hello"u8.ToArray()))).StatusCode);

        var preset = new { name = "x", room = new { enabled = true, bands = new[] { new { on = true, type = "peak", hz = 63.5, gainDb = -8.0, q = 5.0 } } }, fir = new { enabled = true, name = "half", rate = 48000, channels = 1, hash } };
        var resp = await (await c.PostAsJsonAsync("/api/v1/dsp/response", new { preset })).Content.ReadFromJsonAsync<JsonElement>();
        var hz = resp.GetProperty("hz").EnumerateArray().Select(x => x.GetDouble()).ToArray(); var db = resp.GetProperty("db").EnumerateArray().Select(x => x.GetDouble()).ToArray();
        int k = Array.FindIndex(hz, x => x > 900); Assert.InRange(db[k], -6.3, -5.7);              // the FIR's -6 dB is in the graph
        var fi = resp.GetProperty("fir"); Assert.False(fi.GetProperty("missing").GetBoolean()); Assert.Equal(1, fi.GetProperty("taps").GetInt32()); Assert.Equal(5.3, fi.GetProperty("latencyMs").GetDouble());   // what the EQ screen shows (the silent tail was trimmed on import)
        var off = await (await c.PostAsJsonAsync("/api/v1/dsp/response", new { preset = new { fir = new { enabled = false, hash } } })).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(1, off.GetProperty("fir").GetProperty("taps").GetInt32());                   // info while switched off too
        var lost = await (await c.PostAsJsonAsync("/api/v1/dsp/response", new { preset = new { fir = new { enabled = true, hash = "0000000000000000" } } })).Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(lost.GetProperty("fir").GetProperty("missing").GetBoolean());
        Assert.Equal(JsonValueKind.Null, (await (await c.PostAsJsonAsync("/api/v1/dsp/response", new { preset = new { name = "plain" } })).Content.ReadFromJsonAsync<JsonElement>()).GetProperty("fir").ValueKind);

        var created = await (await c.PostAsJsonAsync("/api/v1/dsp/presets", new { name = "Room + FIR", preset })).Content.ReadFromJsonAsync<JsonElement>();
        var row = f.Server.S.Dsp.Get(created.GetProperty("id").GetInt64())!;
        Assert.False(row.Json.GetProperty("fir").TryGetProperty("taps", out var t0) && t0.ValueKind == JsonValueKind.String);   // stored by hash only
        var forPlayer = f.Server.S.Dsp.ForPlayer(row.Json)!.Value;
        var p = JsonSerializer.Deserialize<DspPreset>(forPlayer.GetRawText(), new JsonSerializerOptions(JsonSerializerDefaults.Web))!;
        Assert.Equal(0.5f, p.Fir.Decode()![0][0]);
        var chain = new DspChain(48000); chain.SetPreset(p); var buf = new float[1024 * 2]; chain.Process(buf, 1024); Assert.Equal(256 * 1_000_000L / 48000, chain.LatencyUs);
        // an unknown hash: the FIR is off, nothing breaks
        var gone = f.Server.S.Dsp.WithTaps(DspPreset.Flat with { Fir = new FirSettings(true, "?", 48000, 1, null, "0000000000000000") });
        Assert.False(gone.Fir.Enabled);
        // taps sent by a page are dropped (a preset stays small)
        var (pp, _) = WavWiz.Server.Dsp.DspService.Parse(JsonSerializer.SerializeToElement(new { fir = new { enabled = true, taps = "AAAAPw==", hash } }));
        Assert.Null(pp!.Fir.Taps);
    }
}
