using System.Text.Json;
using WavWiz.Core;
using WavWiz.Server.AirPlay;
using WavWiz.Server.Api;
using WavWiz.Server.Features;
using WavWiz.Server.Playback;
using WavWiz.Server.Zones;

namespace WavWiz.Server.Tests;

public class ClassicUpgrade091Tests
{
    [Fact]
    public void Classic_ports_and_all_WavWiz_names_are_restored_with_BETA_channel_kept()
    {
        // Classic ports restored
        Assert.Equal(47800, WavWizInfo.DefaultHttpPort);
        Assert.Equal(47443, WavWizInfo.DefaultHttpsPort);
        Assert.Equal(47801, WavWizInfo.DefaultAudioPort);
        Assert.Equal(47802, WavWizInfo.DefaultClockPort);
        Assert.Equal(47803, WavWizInfo.DefaultDiscoveryPort);
        Assert.Equal(47804, WavWizInfo.DefaultAirPlayPort);
        Assert.Equal(47805, WavWizInfo.DefaultSpotifyPort);
        Assert.Equal(47811, DacpRemote.FixedPort);

        var cfg = new ServerConfig();
        Assert.Equal(47800, cfg.HttpPort);
        Assert.Equal(47443, cfg.HttpsPort);
        Assert.Equal(47801, cfg.AudioPort);
        Assert.Equal(47802, cfg.ClockPort);
        Assert.Equal(47803, cfg.DiscoveryPort);
        Assert.Equal(47804, cfg.AirPlayPort);
        Assert.Equal(47805, cfg.SpotifyPort);

        // Visible AND internal names are all plain WavWiz; BETA channel kept
        Assert.Equal("WavWiz", WavWizInfo.ProductName);
        Assert.Equal("WavWiz", WavWizInfo.AppId);
        Assert.Equal("wavwiz_session", WavWizInfo.SessionCookie);
        Assert.Equal("_wavwiz._tcp", WavWizInfo.MdnsService);
        Assert.Equal("WavWizServer", WavWizInfo.ServiceName);
        Assert.Equal("BETA", WavWizInfo.Channel);
        Assert.StartsWith("WavWiz ", WavWizInfo.DisplayName);
        Assert.EndsWith(" BETA", WavWizInfo.DisplayName);
        Assert.DoesNotContain("Premium", WavWizInfo.DisplayName);
        Assert.Equal("WavWiz Server (web, audio, clock)", DiagnosticsApi.FirewallRule);
        Assert.Equal("WavWiz AirPlay speakers (PTP)", DiagnosticsApi.AirPlayPtpFirewallRule);
    }

    [Fact]
    public void In_place_first_start_backs_up_classic_084_db_and_converts_queues_preserving_password_and_pairings()
    {
        var tmp = Path.Combine(Path.GetTempPath(), "ww-inplace-084-" + Guid.NewGuid().ToString("N")[..8]);
        var dataDir = Path.Combine(tmp, "WavWiz");
        Directory.CreateDirectory(dataDir);

        var prevSkip = Environment.GetEnvironmentVariable("WAVWIZ_SKIP_CLASSIC_UPGRADE");
        try
        {
            Environment.SetEnvironmentVariable("WAVWIZ_SKIP_CLASSIC_UPGRADE", null);
            File.WriteAllText(Path.Combine(dataDir, "server.json"), "{\"bindAddress\":\"192.168.1.20\",\"httpPort\":47800}");

            // Seed a realistic classic 0.8.4 database in C:\ProgramData\WavWiz (in place)
            var dbPath = Path.Combine(dataDir, "wavwiz.db");
            var cdb = new Db(dbPath);
            cdb.Migrate();

            var auth0 = new AuthService(cdb);
            Assert.Null(auth0.SetPassword("classic-pass-123"));
            var pairedToken = auth0.CreateToken("Trevor iPhone", Role.Control);

            cdb.Exec("INSERT INTO library_root(id,path) VALUES (1,'/music')");
            cdb.Exec("INSERT INTO track(id,root_id,path,size,mtime,title,artist,album_artist,album,duration_ms,added_at,search) VALUES (10,1,'/music/a.flac',1000,100,'Song A','Artist 1','Artist 1','Album 1',180000,'2026-12-01T00:00:00Z','song a artist 1 album 1')");
            cdb.Exec("INSERT INTO track(id,root_id,path,size,mtime,title,artist,album_artist,album,duration_ms,added_at,search) VALUES (20,1,'/music/b.flac',2000,200,'Song B','Artist 2','Artist 2','Album 2',200000,'2026-12-01T00:00:00Z','song b artist 2 album 2')");
            cdb.Exec("INSERT INTO radio_station(id,name,url) VALUES (5,'Classic FM','https://stream.example/fm')");
            cdb.Exec("INSERT INTO zone(id,name,player_id) VALUES (1,'Kitchen Speaker','p-kitchen'),(2,'Living Room Speaker','p-living')");
            cdb.Exec("INSERT INTO zone_group(id,name,sort,created_at) VALUES (1,'Kitchen',1,'2026-12-01T00:00:00Z'),(2,'Living Room',2,'2026-12-01T00:00:00Z')");
            cdb.Exec("INSERT INTO zone_group_member(group_id,device_id) VALUES (1,1),(2,2)");
            cdb.SetSetting("zone.links", JsonSerializer.Serialize(new Dictionary<string, string> { ["1"] = "default", ["2"] = "zg:2" }));
            cdb.SetSetting(Conductor.LastQueueKey, JsonSerializer.Serialize(new
            {
                index = 0,
                posMs = 12000,
                items = new object[]
                {
                    new { k = "track", id = 10 },
                    new { k = "radio", id = 5, u = "https://stream.example/fm" }
                }
            }));
            cdb.SetSetting(Conductor.LastQueueKey + ".zg:2", JsonSerializer.Serialize(new
            {
                index = 0,
                posMs = 0,
                items = new object[] { new { k = "track", id = 20 } }
            }));
            cdb.DeleteSetting(QueueService.StateKey); // 0.8.4 has no queues.v2

            Assert.True(ClassicUpgrade.IsClassicDatabase(dbPath));

            var cfg = new ServerConfig { DataDir = dataDir };
            var logs = new List<string>();
            var ctx = ClassicUpgrade.PrepareFromClassic(cfg, logs.Add);
            Assert.NotNull(ctx);
            Assert.True(ctx!.InPlace);
            Assert.NotNull(ctx.SafetyBackupPath);
            Assert.True(File.Exists(Path.Combine(ctx.SafetyBackupPath!, "wavwiz.db")));
            Assert.True(File.Exists(Path.Combine(ctx.SafetyBackupPath!, "server.json")));

            // Safety backup is untouched classic 0.8.4 (no queues.v2)
            var bakDb = new Db(Path.Combine(ctx.SafetyBackupPath!, "wavwiz.db"));
            Assert.Null(bakDb.Setting(QueueService.StateKey));

            // Now migrate & complete in place
            var ndb = new Db(cfg.DbPath);
            ndb.Migrate();
            var summary = ClassicUpgrade.CompleteMigration(ndb, cfg, ctx, logs.Add);
            Assert.NotNull(summary);
            Assert.Equal(2, summary!.QueuesCreated);
            Assert.Equal(2, summary.SongsKept);
            Assert.Equal(0, summary.SongsDropped);
            Assert.Equal(1, summary.RadioKept);

            // Admin password & paired token survive intact
            var authNew = new AuthService(ndb);
            Assert.False(authNew.SetupRequired);
            Assert.True(authNew.CheckPassword("classic-pass-123"));
            var info = authNew.Validate(pairedToken);
            Assert.NotNull(info);
            Assert.Equal(Role.Control, info!.Role);

            // Queues converted into queues.v2
            var queues = JsonSerializer.Deserialize<List<QueueDef>>(ndb.Setting(QueueService.StateKey)!)!;
            Assert.Equal(2, queues.Count);
            Assert.Contains(queues, q => q.Name == "Kitchen" && q.DeviceIds.Contains(1));
            Assert.Contains(queues, q => q.Name == "Living Room" && q.DeviceIds.Contains(2));

            // Marker written and second startup is a no-op
            Assert.True(File.Exists(Path.Combine(dataDir, ClassicUpgrade.MarkerFileName)));
            Assert.Null(ClassicUpgrade.PrepareFromClassic(cfg, logs.Add));
        }
        finally
        {
            Environment.SetEnvironmentVariable("WAVWIZ_SKIP_CLASSIC_UPGRADE", prevSkip);
            try { Directory.Delete(tmp, true); } catch { }
        }
    }

    [Fact]
    public void Fresh_install_with_no_existing_db_skips_upgrade_cleanly()
    {
        var tmp = Path.Combine(Path.GetTempPath(), "ww-fresh-091-" + Guid.NewGuid().ToString("N")[..8]);
        var newDir = Path.Combine(tmp, "WavWiz");
        Directory.CreateDirectory(newDir);
        var prevEnv = Environment.GetEnvironmentVariable("WAVWIZ_CLASSIC_DATA_DIR");
        try
        {
            Environment.SetEnvironmentVariable("WAVWIZ_CLASSIC_DATA_DIR", null);
            var cfg = new ServerConfig { DataDir = newDir };
            Assert.Null(ClassicUpgrade.PrepareFromClassic(cfg));
            Assert.False(File.Exists(cfg.DbPath));
            Assert.False(File.Exists(Path.Combine(newDir, ClassicUpgrade.MarkerFileName)));
        }
        finally
        {
            Environment.SetEnvironmentVariable("WAVWIZ_CLASSIC_DATA_DIR", prevEnv);
            try { Directory.Delete(tmp, true); } catch { }
        }
    }
}
