using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using WavWiz.Core.Protocol;
using WavWiz.Server.Announce;
using WavWiz.Server.Media;
using WavWiz.Server.Playback;
namespace WavWiz.Server.Tests;

/// <summary>0.8.1 (t2743u-t2745u): an announcement whose page never said "end" (a stuck microphone on a phone) is ended by the server, which restores
/// the zone's music from the -12 dB duck: after 4 s of silence, and after 90 s even if the page keeps sending audio. The page is told and the socket closes.</summary>
public class Release081AnnounceTimeoutTests
{
    private static Uri Ws(ServerFixture f, string path) => new(f.Base.Replace("http", "ws") + path);
    private static async Task Until(Func<bool> ok, string what, int ms = 8000) { var sw = System.Diagnostics.Stopwatch.StartNew(); while (sw.ElapsedMilliseconds < ms) { if (ok()) return; await Task.Delay(20); } Assert.Fail(what); }
    private static async Task<JsonElement> Recv(ClientWebSocket ws)
    {
        var buf = new byte[4096]; using var to = new CancellationTokenSource(5000);
        var r = await ws.ReceiveAsync(buf, to.Token); return JsonDocument.Parse(Encoding.UTF8.GetString(buf, 0, r.Count)).RootElement.Clone();
    }
    private static async Task<ClientWebSocket> Talk(ServerFixture f, string token, string q)
    {
        var ws = new ClientWebSocket(); ws.Options.SetRequestHeader("Authorization", "Bearer " + token);
        await ws.ConnectAsync(Ws(f, "/ws/announce" + q), CancellationToken.None); return ws;
    }
    private static byte[] Pcm(int n) { var b = new byte[n * 2]; for (int i = 0; i < n; i++) { short s = (short)(0.4 * 32767 * Math.Sin(2 * Math.PI * 500 * i / 48000)); b[i * 2] = (byte)s; b[i * 2 + 1] = (byte)(s >> 8); } return b; }

    private static async Task<(ServerFixture F, FakePc Pc)> Setup()
    {
        var f = await ServerFixture.StartAsync();
        var pc = await FakePc.StartAsync(f, "pc-a", "Kitchen"); await pc.WaitConnected();
        await Until(() => f.Server.S.Zones.Zones().Count == 1 && f.Server.S.Zones.Zones()[0].Outputs.Count == 1, "zone + output");
        f.JoinEverywhere();
        await Until(() => f.Server.S.Conductor.Subscribers().Count > 0, "the speaker did not subscribe");
        return (f, pc);
    }

    [Fact]
    public async Task A_page_that_goes_silent_is_ended_after_4_seconds_the_page_is_told_and_the_music_comes_back()
    {
        var (f, pc) = await Setup(); await using var _ = f; await using var __ = pc;
        long clock = 1_000_000; f.Server.S.Announce!.NowMs = () => Interlocked.Read(ref clock);
        using var ws = await Talk(f, f.Token(Role.Control, "Dad"), "?chime=0&rate=48000");
        Assert.Equal("ready", (await Recv(ws)).GetProperty("type").GetString());
        await ws.SendAsync(Pcm(960), WebSocketMessageType.Binary, true, CancellationToken.None);
        await Until(() => f.Server.S.Conductor.Announcing, "the announcement did not start");
        Interlocked.Add(ref clock, AnnounceService.IdleEndMs + 500);        // no more audio, no "end": the page is gone
        f.Server.S.Announce!.Tick();
        var done = await Recv(ws);
        Assert.Equal("done", done.GetProperty("type").GetString()); Assert.Equal("idle", done.GetProperty("reason").GetString());
        await Until(() => !f.Server.S.Conductor.Announcing, "the zone's music never came back from the duck");
        Assert.False((await f.As(f.Token(Role.View, "v")).GetJson("/api/v1/announce")).GetProperty("active").GetBoolean());
        using var again = await Talk(f, f.Token(Role.Control, "Mom"), "?chime=0");       // the next talker goes straight in
        Assert.Equal("ready", (await Recv(again)).GetProperty("type").GetString());
    }

    [Fact]
    public async Task A_page_that_keeps_sending_audio_for_ever_is_cut_at_the_session_cap_and_the_duck_is_restored()
    {
        var (f, pc) = await Setup(); await using var _ = f; await using var __ = pc;
        long clock = 5_000_000; f.Server.S.Announce!.NowMs = () => Interlocked.Read(ref clock);
        using var ws = await Talk(f, f.Token(Role.Control, "Dad"), "?chime=0&rate=48000");
        Assert.Equal("ready", (await Recv(ws)).GetProperty("type").GetString());
        // audio keeps arriving every second the whole time (so the idle rule never fires), the clock runs on; only the session cap can end it
        int secs = 0;
        for (; secs < 120; secs++)
        {
            await ws.SendAsync(Pcm(960), WebSocketMessageType.Binary, true, CancellationToken.None); await Task.Delay(8);
            if (secs == 60) Assert.True(f.Server.S.Conductor.Announcing, "still within the cap at 60 s");
            Interlocked.Add(ref clock, 1000); f.Server.S.Announce!.Tick();
            if (f.Server.S.Announce!.Status().ToString()!.Contains("active = False")) break;
        }
        Assert.InRange(secs, 88, 95);
        var done = await Recv(ws);
        Assert.Equal("done", done.GetProperty("type").GetString()); Assert.Equal("timeout", done.GetProperty("reason").GetString());
        await Until(() => !f.Server.S.Conductor.Announcing, "the duck was never restored after the cap");
    }

    [Fact]
    public void The_session_cap_sits_between_the_pages_60_second_stop_and_the_mixers_120_second_cut()
    {
        Assert.Equal(90_000, AnnounceService.MaxSessionMs);
        Assert.True(AnnounceService.MaxSessionMs > 60_000, "the page stops itself at 60 s first");
        Assert.True(AnnounceService.MaxSessionMs <= AnnounceMixer.MaxVoiceSeconds * 1000);
    }
}
