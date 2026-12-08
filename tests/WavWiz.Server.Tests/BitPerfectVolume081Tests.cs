using System.Net.Http.Json;
using WavWiz.Core.Protocol;
using WavWiz.PlayerCore;
using WavWiz.Server.Zones;

namespace WavWiz.Server.Tests;

/// <summary>
/// 0.8.1 HWMP-36: a speaker that plays bit-perfect at a FIXED 100 % (the "Fixed 100 %" choice, or a DAC with no volume control) is not moved by the zone,
/// group or Master sliders: its saved level is kept and comes back when bit-perfect goes off. "DAC volume" with a DAC that has a volume control still
/// follows them, and so does a speaker whose exclusive open was refused (it plays normally).
/// </summary>
public class BitPerfectVolume081Tests
{
    static async Task Until(Func<bool> c, string what, int ms = 10000) { var sw = System.Diagnostics.Stopwatch.StartNew(); while (!c() && sw.ElapsedMilliseconds < ms) await Task.Delay(50); Assert.True(c(), "timed out: " + what); }
    static async Task<string> Pair(ServerFixture f, string id) { var r = await f.Http.PostAsJsonAsync("/api/v1/auth/pair-player", new { playerId = id, name = id }); r.EnsureSuccessStatusCode(); return (await r.Json()).GetProperty("token").GetString()!; }

    [Theory]
    [InlineData(true, "fixed", true, null)]                  // DAC volume control, but "Fixed 100 %": locked
    [InlineData(true, "dac", false, null)]                   // DAC volume control: the zone volume moves it
    [InlineData(false, "dac", true, null)]                   // no DAC volume control: plays at 100 % whatever the level
    [InlineData(true, "fixed", false, "another app is using this DAC in exclusive mode")]   // refused: plays normally, scaled like any speaker
    public async Task Zone_group_and_master_moves_leave_a_fixed_100_percent_bit_perfect_speaker_alone(bool hw, string vol, bool expectFixed, string? refuse)
    {
        await using var f = await ServerFixture.StartAsync();
        var tokBp = await Pair(f, "pc-bp"); var tokN = await Pair(f, "pc-n");
        var outs = new BitPerfect080Tests.ExactOutputs(hw, refuse); outs.Outputs.Clear(); outs.Outputs.Add(new OutputInfo("ep-dac", "USB DAC", "usb", null, true, true));
        var plain = new CaptureOutputProvider(); plain.Outputs.Clear(); plain.Outputs.Add(new OutputInfo("ep-n", "Other speakers", "other", null, true, true));
        var cBp = new PlayerClient(new PlayerClientOptions { Host = "127.0.0.1", AudioPort = f.Server.S.Audio.Port, PlayerId = "pc-bp", Name = "pc-bp", Token = () => tokBp, Outputs = outs });
        var cN = new PlayerClient(new PlayerClientOptions { Host = "127.0.0.1", AudioPort = f.Server.S.Audio.Port, PlayerId = "pc-n", Name = "pc-n", Token = () => tokN, Outputs = plain });
        using var cts = new CancellationTokenSource(); var runs = new[] { Task.Run(() => cBp.RunAsync(cts.Token)), Task.Run(() => cN.RunAsync(cts.Token)) };
        try
        {
            var Z = f.Server.S.Zones;
            await Until(() => new[] { "pc-bp", "pc-n" }.All(p => Z.Zones().Any(z => z.PlayerId == p && z.Connected && z.Outputs.Any(o => o.Active))), "both connected");
            long idBp = Z.Zones().First(z => z.PlayerId == "pc-bp").Id, idN = Z.Zones().First(z => z.PlayerId == "pc-n").Id;
            var dac = Z.Zones().First(z => z.Id == idBp).Outputs.First(o => o.EndpointId == "ep-dac");
            Assert.Null(Z.Patch(idBp, null, 32, null, null)); Assert.Null(Z.Patch(idN, null, 60, null, null));
            Assert.False(Z.IsFixedBitPerfect("pc-bp"));                                    // off: nothing special
            Assert.Null(Z.SetBitPerfect(dac.DeviceId, true, vol));
            if (refuse != null) await Until(() => cBp.BitPerfectStatus?.StartsWith("off:") == true, "refused");
            else await Until(() => cBp.BitPerfectStatus?.StartsWith("on:") == true && (hw || cBp.BitPerfectStatus.Contains(PlayerClient.NoDacVol) || vol == "fixed"), "exclusive");
            await Until(() => Z.Zones().First(z => z.Id == idBp).Outputs.First(o => o.EndpointId == "ep-dac").BitPerfectState != null, "state reaches the server");
            Assert.Equal(expectFixed, Z.IsFixedBitPerfect("pc-bp"));

            // Master: the fixed speaker keeps 32, the other one halves; the master level is the loudest speaker that is NOT fixed
            Z.Master(null, 0.5, null);
            double vBp = Z.Zones().First(z => z.Id == idBp).Volume, vN = Z.Zones().First(z => z.Id == idN).Volume;
            Assert.Equal(30, vN, 1);
            if (expectFixed) { Assert.Equal(32, vBp, 1); Assert.Equal(30, Z.MasterLevel(), 1); } else { Assert.Equal(16, vBp, 1); Assert.Equal(16 > 30 ? 16 : 30, Z.MasterLevel(), 1); }

            // zone / group slider (the Jukebox-style call takes any set of speakers): same rule
            Z.DevicesVolume(-1, new[] { idBp, idN }, 20);
            double v2Bp = Z.Zones().First(z => z.Id == idBp).Volume;
            if (expectFixed) Assert.Equal(32, v2Bp, 1); else Assert.NotEqual(vBp, v2Bp);
            // a zone with ONLY the fixed speaker: nothing to move, and its level shows 100 (the bar is locked)
            if (expectFixed) { var (lvl, err) = Z.DevicesVolume(-2, new[] { idBp }, 10); Assert.Null(err); Assert.Equal(100, lvl); Assert.Equal(32, Z.Zones().First(z => z.Id == idBp).Volume, 1); }

            // 0.8.3 (the user's report): the fixed speaker's saved level is 100 and it shares a real zone with a normal speaker. Moving the zone slider must
            // leave the zone level where the user put it (it jumped back to 100 when the fixed speaker counted), scale the other speaker, keep the fixed one.
            if (expectFixed)
            {
                Assert.Null(Z.SetBitPerfect(dac.DeviceId, false, null)); await Until(() => !Z.IsFixedBitPerfect("pc-bp") && cBp.BitPerfectStatus == null, "off for setup");
                Assert.Null(Z.Patch(idBp, null, 100, null, null)); Assert.Null(Z.Patch(idN, null, 60, null, null));
                Assert.Null(Z.SetBitPerfect(dac.DeviceId, true, vol)); await Until(() => Z.IsFixedBitPerfect("pc-bp"), "fixed again");
                var (gid, gerr) = Z.CreateGroup("Den 083", new[] { idBp, idN }); Assert.Null(gerr);
                var (gl, ge) = Z.GroupVolume(gid, 30); Assert.Null(ge); Assert.Equal(30, gl!.Value, 1);
                Assert.Equal(30, Z.Groups().First(g => g.Id == gid).Volume, 1);                 // stays 30, not 100
                Assert.Equal(100, Z.Zones().First(z => z.Id == idBp).Volume, 1);               // the fixed speaker is never rewritten
                Assert.Equal(30, Z.Zones().First(z => z.Id == idN).Volume, 1);
                Assert.Null(Z.UpdateGroup(gid, null, new[] { idBp }));                        // every member fixed: the zone shows 100 (its bar is locked)
                Assert.Equal(100, Z.Groups().First(g => g.Id == gid).Volume, 1);
                Assert.Null(Z.DeleteGroup(gid));
                Assert.Null(Z.Patch(idBp, null, 32, null, null));
            }

            // bit-perfect off: the saved level is exactly what it was (a fixed speaker is never rewritten); moves apply again
            Assert.Null(Z.SetBitPerfect(dac.DeviceId, false, null));
            await Until(() => cBp.BitPerfectStatus == null, "off again");
            Assert.False(Z.IsFixedBitPerfect("pc-bp"));
            if (expectFixed) Assert.Equal(32, Z.Zones().First(z => z.Id == idBp).Volume, 1);
            Z.Master(null, null, 50); Assert.Equal(50, Math.Max(Z.Zones().First(z => z.Id == idBp).Volume, Z.Zones().First(z => z.Id == idN).Volume), 1);
        }
        finally { cts.Cancel(); foreach (var r in runs) try { await r; } catch { } }
    }
}
