using System.Net;
using System.Security.Cryptography;
using WavWiz.Core.Cast;
using WavWiz.Core.Dlna;
using WavWiz.Server.Playback;
namespace WavWiz.Server.Dlna;

/// <summary>
/// 0.8.0: DLNA / UPnP MediaRenderers as WavWiz speakers ("dlna:&lt;udn&gt;"), on Windows, Linux and the Pi alike (plain HTTP + SOAP, no OS code).
/// Same shape as CastOutputs: each connected renderer gets a live-stream sink subscribed to its playback group (the Cast sink: an endless,
/// real-time 48 kHz 16-bit WAV, silence when nothing plays) and is told SetAVTransportURI + Play for GET /api/v1/dlna/stream/&lt;token&gt;.wav.
/// A watchdog asks GetTransportInfo every 10 s and starts the stream again when the renderer dropped it. The renderer's buffer is not
/// reported, so sync with other speakers is approximate until the speaker is ear-calibrated (same as Cast).
/// </summary>
public sealed class DlnaOutputs : IAsyncDisposable
{
    public sealed class Out
    {
        public required string Key, Name, Address, Kind, Token, Url; public required CastSink Sink; public required DlnaRenderer Renderer;
        public int Volume = 50, DelayMs; public string State = "connected"; public string? Error; public bool Subscribed; public int Reloads;
        public DateTimeOffset Since = DateTimeOffset.UtcNow; public CancellationTokenSource Watch = new();
    }
    readonly ConductorRegistry _reg; readonly Action<string>? _log; readonly HttpClient _http;
    readonly Dictionary<string, Out> _outs = new(); readonly SemaphoreSlim _gate = new(1, 1);
    public DlnaOutputs(ConductorRegistry reg, HttpClient http, Action<string>? log = null) { _reg = reg; _http = http; _log = log; }
    public Func<int> HttpPort { get; set; } = () => WavWiz.Core.WavWizInfo.DefaultHttpPort;
    public Func<string> BindAddress { get; set; } = () => "0.0.0.0";
    /// <summary>Estimated renderer buffer, ms. Unknown per model (Cast default); tuned per speaker by ear calibration.</summary>
    public int LatencyMs { get; set; } = 2000;
    public int WatchMs { get; set; } = 10_000;
    public Action<string, string>? Dropped;

    public static string PlayerId(string key) => "dlna:" + key;
    public static string StreamUrl(IPAddress host, int port, string token) => $"http://{(host.AddressFamily == System.Net.Sockets.AddressFamily.InterNetworkV6 ? "[" + host + "]" : host.ToString())}:{port}/api/v1/dlna/stream/{token}.wav";

    public async Task<Out> ConnectAsync(DlnaDevice d, int delayMs, int volume, CancellationToken ct = default, bool subscribe = true)
    {
        await _gate.WaitAsync(ct);
        try
        {
            if (_outs.TryGetValue(d.Key, out var existing)) return existing;
            var r = new DlnaRenderer(d, _http);
            var sink = new CastSink(PlayerId(d.Key), _reg.Clock) { DelayMs = delayMs, LatencyMs = LatencyMs, Log = m => _log?.Invoke($"dlna {d.Key}: {m}") };
            sink.Start();
            var token = Cast.CastOutputs.NewToken();
            var ip = IPAddress.TryParse(d.Address, out var a) ? a : (await Dns.GetHostAddressesAsync(d.Address, ct)).First();
            var url = StreamUrl(Cast.CastOutputs.StreamHost(BindAddress(), ip), HttpPort(), token);
            var kind = string.IsNullOrWhiteSpace(d.Manufacturer) ? "DLNA speaker" : $"DLNA ({d.Manufacturer})";
            var o = new Out { Key = d.Key, Name = d.Name, Address = d.Address, Kind = kind, Token = token, Url = url, Sink = sink, Renderer = r, Volume = volume, DelayMs = delayMs };
            lock (_outs) _outs[d.Key] = o;   // registered before Play: the renderer may fetch the URL at once
            try
            {
                await r.PlayUrlAsync(url, "WavWiz", ct);
                try { await r.SetVolumeAsync(volume, ct); } catch (Exception e) { o.Error = "volume: " + e.Message; }
            }
            catch { lock (_outs) _outs.Remove(d.Key); await sink.DisposeAsync(); throw; }
            if (subscribe) { _reg.Subscribe(sink); o.Subscribed = true; }
            _ = Task.Run(() => WatchLoop(o));
            _log?.Invoke($"dlna {d.Key}: connected {d.Address} {kind}, stream {url}");
            return o;
        }
        finally { _gate.Release(); }
    }

    async Task WatchLoop(Out o)
    {
        int fails = 0;
        while (!o.Watch.IsCancellationRequested)
        {
            try { await Task.Delay(WatchMs, o.Watch.Token); } catch { return; }
            try
            {
                var st = await o.Renderer.StateAsync(o.Watch.Token); fails = 0;
                if (NeedsRestart(st))
                {
                    if (++o.Reloads > 20) { o.State = "error"; o.Error = "the speaker keeps stopping the stream"; continue; }
                    _log?.Invoke($"dlna {o.Key}: renderer is {st}, starting the stream again");
                    await o.Renderer.PlayUrlAsync(o.Url, "WavWiz", o.Watch.Token);
                }
                o.State = "connected";
            }
            catch (OperationCanceledException) { return; }
            catch (Exception e)
            {
                if (++fails < 3) continue;
                o.State = "offline"; o.Error = e.Message; _log?.Invoke($"dlna {o.Key}: dropped ({e.Message})");
                await DisconnectAsync(o.Key, stop: false); Dropped?.Invoke(o.Key, e.Message); return;
            }
        }
    }

    /// <summary>Pure: transport states that mean the renderer let go of the live stream (it never ends by itself).</summary>
    public static bool NeedsRestart(string state) => state is "STOPPED" or "NO_MEDIA_PRESENT";

    public async Task<bool> DisconnectAsync(string key, bool stop = true)
    {
        Out? o;
        await _gate.WaitAsync();
        try { lock (_outs) if (!_outs.Remove(key, out o)) return false; } finally { _gate.Release(); }
        o.Watch.Cancel(); _reg.Unsubscribe(o.Sink.Id);
        if (stop) { try { using var t = new CancellationTokenSource(3000); await o.Renderer.StopAsync(t.Token); } catch { } }
        await o.Sink.DisposeAsync();
        return true;
    }

    public bool IsConnected(string key) { lock (_outs) return _outs.ContainsKey(key); }
    public Out? Get(string key) { lock (_outs) return _outs.TryGetValue(key, out var o) ? o : null; }
    public CastSink? SinkFor(string token) { lock (_outs) return _outs.Values.FirstOrDefault(o => CryptographicOperations.FixedTimeEquals(System.Text.Encoding.ASCII.GetBytes(o.Token), System.Text.Encoding.ASCII.GetBytes(token)))?.Sink; }

    public async Task<bool> SetVolumeAsync(string key, int volume)
    {
        var o = Get(key); if (o == null) return false;
        o.Volume = Math.Clamp(volume, 0, 100);
        if (o.Renderer.Device.RenderingControlUrl == null) { o.Sink.Gain = o.Volume / 100f; return true; }   // no hardware volume: scale the stream
        try { await o.Renderer.SetVolumeAsync(o.Volume); return true; } catch (Exception e) { o.Error = e.Message; return false; }
    }
    public void SetEnabled(string key, bool on)
    {
        var o = Get(key); if (o == null) return;
        if (on) _reg.Subscribe(o.Sink); else _reg.Unsubscribe(o.Sink.Id);
        o.Subscribed = on;
    }
    public bool SetDelay(string key, int delayMs)
    {
        var o = Get(key); if (o == null) return false;
        o.DelayMs = Math.Clamp(delayMs, -1000, 2000); o.Sink.DelayMs = o.DelayMs; return true;
    }

    /// <summary>Setup chime, the same rule as Cast: leave the group for the chime (+ the renderer's buffer), then rejoin.</summary>
    public async Task<bool> TestToneAsync(string key)
    {
        var o = Get(key); if (o == null) return false;
        bool was = o.Subscribed; if (was) _reg.Unsubscribe(o.Sink.Id);
        long lead = (o.Sink.LatencyMs + o.Sink.DelayMs + o.Sink.PrerollMs + 400) * 1000L;
        foreach (var m in AirPlay.AirPlaySetup.Chime(_reg.Clock.NowUs + lead, 0xD1A00000u | (uint)Random.Shared.Next(0xFFFF))) o.Sink.Send(m);
        if (was) { await Task.Delay(1500 + o.Sink.LatencyMs + 1200); if (Get(key) == o && o.Subscribed) _reg.Subscribe(o.Sink); }
        return true;
    }

    public object Snapshot() { List<Out> all; lock (_outs) all = _outs.Values.ToList(); return all.Select(o => new
    {
        key = o.Key, id = o.Sink.Id, name = o.Name, address = o.Address, kind = o.Kind, volume = o.Volume, delayMs = o.DelayMs, state = o.State, error = o.Error,
        group = _reg.GroupOf(o.Sink.Id), inGroup = o.Subscribed, since = o.Since, reloads = o.Reloads,
        stats = new { framesIn = o.Sink.FramesIn, slots = o.Sink.SlotsOut, silent = o.Sink.SlotsSilent, late = o.Sink.Late, readers = o.Sink.Readers, latencyMs = o.Sink.LatencyMs },
    }).ToList(); }

    public async ValueTask DisposeAsync() { List<string> keys; lock (_outs) keys = _outs.Keys.ToList(); foreach (var k in keys) await DisconnectAsync(k); }
}
