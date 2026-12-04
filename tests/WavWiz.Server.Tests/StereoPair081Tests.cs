using System.Text.Json;
using WavWiz.Server.Zones;
namespace WavWiz.Server.Tests;

/// <summary>0.8.1 item 12 Stereo pair: the speaker's side rides in the DspConfig preset JSON ("channel"), overriding whatever a preset carries.
/// (Written for the next compile; not run on the box.)</summary>
public class StereoPair081Tests
{
    [Fact]
    public void WithChannel_sets_the_side_and_keeps_the_rest_of_the_preset()
    {
        var p = JsonSerializer.SerializeToElement(new { balance = 10, Channel = "right", graphicDb = new[] { 1, 2 } });
        var o = ZoneManager.WithChannel(p, "left")!.Value;
        Assert.Equal("left", o.GetProperty("channel").GetString());
        Assert.False(o.TryGetProperty("Channel", out _));
        Assert.Equal(10, o.GetProperty("balance").GetInt32());
    }

    [Fact]
    public void No_preset_both_stays_null_and_a_side_becomes_flat_plus_side()
    {
        Assert.Null(ZoneManager.WithChannel(null, "both"));
        var o = ZoneManager.WithChannel(null, "right")!.Value;
        Assert.Equal("right", o.GetProperty("channel").GetString());
        Assert.Equal("both", ZoneManager.WithChannel(JsonSerializer.SerializeToElement(new { }), "sideways")!.Value.GetProperty("channel").GetString());
    }
}
