using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using WavWiz.Core.AirPlay;
using WavWiz.Core.Discovery;
using WavWiz.Server.AirPlay;
using Xunit;
namespace WavWiz.Server.Tests;

/// <summary>Dec 23 2026 (Trevor: after the Pi server was restarted, the AirPlay speakers stayed offline until he removed and added them again).
/// A speaker added from the app is saved with no address (the app sends only its id). After a restart the watcher only reconnects such a speaker
/// once discovery has seen it, but discovery only started when someone opened Add speaker. The server must start discovery itself when it has
/// saved AirPlay speakers. A fake AirPlay 1 speaker on loopback stands in; "seen on the network" is fed into the discovery state as an mDNS answer.</summary>
public class Hwmp152AirPlayRestartDiscoveryTests
{
    const string Key = "name:kitchen";
    static readonly string[] RaopTxt = { "txtvers=1", "ch=2", "cn=0,1", "et=0,1", "sr=44100", "ss=16", "pw=false", "tp=UDP", "vs=105.1", "am=AirPort10,115" };

    /// <summary>Discovery drops loopback addresses (AirPlayBrowseState.UsableAddress), so the fake speaker lives on this machine's own network address.</summary>
    static IPAddress LocalIp() => Dns.GetHostAddresses(Dns.GetHostName()).FirstOrDefault(a => a.AddressFamily == System.Net.Sockets.AddressFamily.InterNetwork && !IPAddress.IsLoopback(a))
        ?? System.Net.NetworkInformation.NetworkInterface.GetAllNetworkInterfaces().SelectMany(n => n.GetIPProperties().UnicastAddresses).Select(u => u.Address).First(a => a.AddressFamily == System.Net.Sockets.AddressFamily.InterNetwork && !IPAddress.IsLoopback(a));

    static void SeenOnNetwork(AirPlayBrowser b, int port)
    {
        var recs = new[] { DnsWire.Ptr(AirPlayBrowseState.Raop, "Kitchen." + AirPlayBrowseState.Raop), DnsWire.Srv("Kitchen." + AirPlayBrowseState.Raop, "kitchen.local", port),
            DnsWire.Txt("Kitchen." + AirPlayBrowseState.Raop, RaopTxt), DnsWire.A("kitchen.local", LocalIp()) };
        DnsWire.TryParse(DnsWire.Response(recs), out var m);
        b.State.Ingest(m!, DateTimeOffset.Now);
    }

    static ServerConfig Cfg(string dir) => new() { DataDir = dir, BindAddress = "127.0.0.1", HttpPort = 0, HttpsPort = 0, AudioPort = 0, ClockPort = 0, WebRoot = Path.Combine(dir, "web"), LocalAudio = "off", OnlineArt = false, Discovery = false };

    [Fact]
    public async Task Saved_speaker_without_address_reconnects_after_restart_without_opening_add_speaker()
    {
        var oldEvery = AirPlaySpeakers.WatchEvery; AirPlaySpeakers.WatchEvery = TimeSpan.FromSeconds(1);
        var dir = Path.Combine(Path.GetTempPath(), "ww152-" + Guid.NewGuid().ToString("N")); Directory.CreateDirectory(Path.Combine(dir, "web"));
        int port = AirPlayRejoinTests.FreePort(); var fake = new AirPlayRejoinTests.FakeRaop(LocalIp(), port);
        try
        {
            // 1) add the speaker the way the app does after it was found: by id only, no endpoint -> saved with Endpoint null
            await using (var f = await ServerFixture.StartAsync(c => c.DataDir = dir))
            {
                var admin = f.As(f.Token(Role.Admin));
                var add = await admin.PostAsJsonAsync("/api/v1/airplay/setup/add", new { key = Key, endpoint = LocalIp() + ":" + port });
                Assert.True(add.IsSuccessStatusCode, await add.Content.ReadAsStringAsync());
                var saved = JsonSerializer.Deserialize<List<AirPlaySpeakers.Saved>>(f.Server.S.Db.Setting(AirPlaySpeakers.Key)!)!;
                f.Server.S.Db.SetSetting(AirPlaySpeakers.Key, JsonSerializer.Serialize(saved.Select(x => x with { Endpoint = null }).ToList()));
                saved = JsonSerializer.Deserialize<List<AirPlaySpeakers.Saved>>(f.Server.S.Db.Setting(AirPlaySpeakers.Key)!)!;
                Assert.Null(Assert.Single(saved).Endpoint);
            }
            int setupsBefore = fake.Setups;

            // 2) "restart": same data folder, nobody opens Add speaker, nobody presses play
            await using var s2 = await WavWiz.Server.Host.WavWizServer.StartAsync(Cfg(dir)); var S = s2.S;
            await Task.Delay(7000);
            bool browseStarted = S.AirPlayBrowse != null;
            bool connectedBeforeSeen = S.AirPlayOut?.Get(Key) != null;

            // 3) the speaker answers discovery
            if (S.AirPlayBrowse != null) SeenOnNetwork(S.AirPlayBrowse, port);
            bool rejoined = await AirPlayRejoinTests.WaitFor(() => S.AirPlayOut?.Get(Key) != null, 15000);
            var status = AirPlaySpeakers.Statuses(S).Select(x => x.Name + "=" + x.Status + " (" + x.Detail + ")").ToList();
            Assert.True(browseStarted, "discovery was not started after the restart although AirPlay speakers are saved");
            Assert.False(connectedBeforeSeen, "unexpected: connected before the speaker was seen");
            Assert.True(rejoined, $"saved speaker did not reconnect after the restart; status: {string.Join(", ", status)}");
            Assert.True(fake.Setups > setupsBefore, "the speaker got no new SETUP after the restart");
        }
        finally { fake.Dispose(); AirPlaySpeakers.WatchEvery = oldEvery; try { Directory.Delete(dir, true); } catch { } }
    }

    [Fact]
    public async Task No_saved_airplay_speakers_discovery_stays_off_at_start()
    {
        await using var f = await ServerFixture.StartAsync();
        await Task.Delay(500);
        Assert.Null(f.Server.S.AirPlayBrowse);
    }
}
