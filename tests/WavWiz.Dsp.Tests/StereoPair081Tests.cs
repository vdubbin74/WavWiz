using System.Text.Json;
using WavWiz.Dsp;
namespace WavWiz.Dsp.Tests;

/// <summary>0.8.1 item 12 Stereo pair: a speaker plays Both (the full mix), Left or Right - that channel on both of its outputs. Routing, not
/// processing: it stays with Direct and Bypass. The speaker's Trim is the optional gain trim. (Written for the next compile; not run on the box.)</summary>
public class StereoPair081Tests
{
    private const int Fs = 48000;
    private static float[] LR(int frames) { var b = new float[frames * 2]; for (int i = 0; i < frames; i++) { b[i * 2] = 0.5f; b[i * 2 + 1] = -0.25f; } return b; }
    private static float[] Run(DspChain c, float[] x) { var o = (float[])x.Clone(); for (int i = 0; i < o.Length / 2; i += 480) c.Process(o.AsSpan(i * 2, 960), 480); return o; }

    [Theory]
    [InlineData("left", "left")] [InlineData("L", "left")] [InlineData(" Right ", "right")] [InlineData("both", "both")] [InlineData(null, "both")] [InlineData("center", "both")]
    public void Normalize_keeps_only_both_left_right(string? raw, string want) => Assert.Equal(want, (DspPreset.Flat with { Channel = raw! }).Normalize().Channel);

    [Fact]
    public void Old_presets_without_the_field_play_both_and_the_field_round_trips_as_channel()
    {
        var o = new JsonSerializerOptions(JsonSerializerDefaults.Web);
        Assert.Equal("both", JsonSerializer.Deserialize<DspPreset>("{\"balance\":10}", o)!.Normalize().Channel);
        var s = JsonSerializer.Serialize(DspPreset.Flat with { Channel = "right" }, o);
        Assert.Contains("\"channel\":\"right\"", s);
    }

    [Theory]
    [InlineData("left", 0.5f, 0.5f)] [InlineData("right", -0.25f, -0.25f)] [InlineData("both", 0.5f, -0.25f)]
    public void Each_side_plays_its_channel_on_both_outputs_even_with_Direct(string ch, float l, float r)
    {
        foreach (var direct in new[] { false, true })
        {
            var c = new DspChain(Fs); c.SetVolume(100); c.SetPreset(DspPreset.Flat with { Channel = ch, Direct = direct, Limiter = new LimiterSettings(false) });
            var y = Run(c, LR(Fs / 10)); int k = (Fs / 10 - 1) * 2;   // the last frame, past the start-up crossfade
            Assert.Equal(l, y[k], 3); Assert.Equal(r, y[k + 1], 3);
        }
    }

    [Fact]
    public void MapChannel_is_in_place_and_both_leaves_the_mix()
    {
        var b = new float[] { 1, 2, 3, 4 }; DspChain.MapChannel(b, 2, 0); Assert.Equal(new float[] { 1, 2, 3, 4 }, b);
        DspChain.MapChannel(b, 2, 1); Assert.Equal(new float[] { 1, 1, 3, 3 }, b);
        b = new float[] { 1, 2, 3, 4 }; DspChain.MapChannel(b, 2, 2); Assert.Equal(new float[] { 2, 2, 4, 4 }, b);
        Assert.Equal(0, DspChain.ChannelCode("nope")); Assert.Equal(1, DspChain.ChannelCode("LEFT")); Assert.Equal(2, DspChain.ChannelCode("right"));
    }
}
