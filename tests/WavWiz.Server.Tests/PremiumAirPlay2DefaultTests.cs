using WavWiz.Server;
using Xunit;

namespace WavWiz.Server.Tests;

/// <summary>Premium 0.1.0 (Trevor, Dec 13 2026): AirPlay 2 speakers are on by default, and existing Premium settings get them switched on once.</summary>
public class PremiumAirPlay2DefaultTests
{
    static string TempDir() { var d = Path.Combine(Path.GetTempPath(), "wwp-ap2-" + Guid.NewGuid().ToString("N")); Directory.CreateDirectory(d); return d; }

    [Fact]
    public void Fresh_settings_have_AirPlay2_on()
    {
        var d = TempDir();
        Environment.SetEnvironmentVariable("WAVWIZ_DATA_DIR", d);
        try { var c = ServerConfig.Load(Path.Combine(d, "server.json")); Assert.True(c.AirPlay2Experimental); }
        finally { Directory.Delete(d, true); }
    }

    [Fact]
    public void Existing_settings_with_AirPlay2_off_are_migrated_once_and_a_later_off_sticks()
    {
        var d = TempDir();
        Environment.SetEnvironmentVariable("WAVWIZ_DATA_DIR", d); var p = Path.Combine(d, "server.json");
        try
        {
            File.WriteAllText(p, "{ \"airPlay2Experimental\": false }");   // e.g. settings imported from 0.8.4
            var c = ServerConfig.Load(p);
            Assert.True(c.AirPlay2Experimental);
            Assert.True(c.PremiumAirPlay2DefaultApplied);
            Assert.Contains("\"PremiumAirPlay2DefaultApplied\": true", File.ReadAllText(p), StringComparison.OrdinalIgnoreCase);

            c.AirPlay2Experimental = false; c.Save();                       // the user switches it off afterwards
            var again = ServerConfig.Load(p);
            Assert.False(again.AirPlay2Experimental);
        }
        finally { Directory.Delete(d, true); }
    }
}
