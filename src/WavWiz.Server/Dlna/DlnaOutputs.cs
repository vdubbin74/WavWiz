using System.Net;
using System.Security.Cryptography;
using WavWiz.Core.Cast;
using WavWiz.Core.Dlna;
using WavWiz.Dsp;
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
        public string? Transport; public DateTimeOffset? LastEnsure;
        public readonly SemaphoreSlim Control = new(1, 1);
        /// <summary>Per-speaker 48 kHz DSP chain (Trim, Loudness, EQ, Bass/Treble, Balance, Channel, Room EQ, FIR).</summary>
        public readonly DspChain Dsp = new(CastSink.Rate);
    }
    readonly ConductorRegistry _reg; readonly Action<string>? _log; readonly HttpClient _control;
    readonly Dictionary<string, Out> _outs = new(); readonly SemaphoreSlim _gate = new(1, 1);
    public DlnaOutputs(ConductorRegistry reg, HttpClient http, Action<string>? log = null, HttpClient? control = null)
    { _reg = reg; _control = control ?? http; _log = log; }
    public Func<int> HttpPort { get; set; } = () => WavWiz.Core.WavWizInfo.DefaultHttpPort;
    public Func<string> BindAddress { get; set; } = () => "0.0.0.0";
    /// <summary>Stop before a new URI (short, so a stuck Stop does not delay Play).</summary>
    public TimeSpan StopTimeout { get; set; } = TimeSpan.FromSeconds(3);
    /// <summary>SetAVTransportURI and Play. Slow receivers and TVs may take this long to confirm.</summary>
    public TimeSpan PlayTimeout { get; set; } = TimeSpan.FromSeconds(25);
    /// <summary>Estimated renderer buffer, ms. Unknown per model (Cast default); tuned per speaker by ear calibration.</summary>
    public int LatencyMs { get; set; } = 2000;
    public int WatchMs { get; set; } = 10_000;
    /// <summary>Minimum gap between automatic or user-triggered SetAVTransportURI + Play, so skipping tracks does not hammer the receiver.</summary>
    public TimeSpan EnsurePlayingDebounce { get; set; } = TimeSpan.FromSeconds(5);
    public Action<string, string>? Dropped;

    public static string PlayerId(string key) => "dlna:" + key;
    public static string StreamUrl(IPAddress host, int port, string token) => $"http://{(host.AddressFamily == System.Net.Sockets.AddressFamily.InterNetworkV6 ? "[" + host + "]" : host.ToString())}:{port}/api/v1/dlna/stream/{token}.wav";

    public async Task<Out> ConnectAsync(DlnaDevice d, int delayMs, int volume, CancellationToken ct = default, bool subscribe = true)
    {
        await _gate.WaitAsync(ct);
        try
        {
            if (_outs.TryGetValue(d.Key, out var existing)) return existing;
            var r = new DlnaRenderer(d, _control) { StopTimeout = StopTimeout, PlayTimeout = PlayTimeout };
            var sink = new CastSink(PlayerId(d.Key), _reg.Clock) { DelayMs = delayMs, LatencyMs = LatencyMs, Log = m => _log?.Invoke($"dlna {d.Key}: {m}") };
            var token = Cast.CastOutputs.NewToken();
            var ip = IPAddress.TryParse(d.Address, out var a) ? a : (await Dns.GetHostAddressesAsync(d.Address, ct)).First();
            var url = StreamUrl(Cast.CastOutputs.StreamHost(BindAddress(), ip), HttpPort(), token);
            var kind = string.IsNullOrWhiteSpace(d.Manufacturer) ? "DLNA speaker" : $"DLNA ({d.Manufacturer})";
            var o = new Out { Key = d.Key, Name = d.Name, Address = d.Address, Kind = kind, Token = token, Url = url, Sink = sink, Renderer = r, Volume = volume, DelayMs = delayMs };
            var o1 = o; sink.PcmTransform = (pcm, frames) => o1.Dsp.Process(pcm, frames);
            sink.Start();
            lock (_outs) _outs[d.Key] = o;   // registered before Play: the renderer may fetch the URL at once
            try
            {
                await WithControlAsync(o, ct, () => StartStreamAsync(o, ct));
                try { await r.SetVolumeAsync(volume, ct); } catch (Exception e) { o.Error = "volume: " + e.Message; }
            }
            catch (Exception e)
            {
                if (KeepDespiteError(e, sink.Readers, ct))
                    _log?.Invoke($"dlna {d.Key}: {e.Message}, but the speaker is already pulling the stream");
                else
                {
                    _log?.Invoke($"dlna {d.Key}: failed ({e.Message})");
                    lock (_outs) _outs.Remove(d.Key); await sink.DisposeAsync(); throw;
                }
            }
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
            string st;
            try
            {
                st = await o.Renderer.StateAsync(o.Watch.Token); fails = 0;
                NoteTransport(o, st);
            }
            catch (OperationCanceledException) { return; }
            catch (Exception e)
            {
                if (KeepDespiteError(e, o.Sink.Readers, o.Watch.Token))
                { fails = 0; o.State = "connected"; _log?.Invoke($"dlna {o.Key}: {e.Message}, but the speaker is already pulling the stream"); continue; }
                if (++fails < 3) continue;
                o.State = "offline"; o.Error = e.Message; _log?.Invoke($"dlna {o.Key}: dropped ({e.Message})");
                await DisconnectAsync(o.Key, stop: false); Dropped?.Invoke(o.Key, e.Message); return;
            }

            try
            {
                int readers = o.Sink.Readers;
                if (string.Equals(st, "PAUSED_PLAYBACK", StringComparison.Ordinal) && readers > 0)
                {
                    _log?.Invoke($"dlna {o.Key}: transport PAUSED_PLAYBACK with an active reader, sending Play only");
                    await WithControlAsync(o, o.Watch.Token, () => o.Renderer.PlayAsync(o.Watch.Token));
                }
                else if (NeedsRestart(st, readers))
                {
                    if (++o.Reloads > 20) { o.State = "error"; o.Error = "the speaker keeps stopping the stream"; continue; }
                    _log?.Invoke($"dlna {o.Key}: renderer is {st}, starting the stream again");
                    await WithControlAsync(o, o.Watch.Token, () => StartStreamAsync(o, o.Watch.Token));
                }
                o.State = "connected";
            }
            catch (OperationCanceledException) when (o.Watch.IsCancellationRequested) { return; }
            catch (Exception e)
            {
                _log?.Invoke($"dlna {o.Key}: Play failed ({e.Message}), leaving the speaker connected");
                o.State = "connected";
            }
        }
    }

    /// <summary>Pure: transport states that mean the renderer let go of the live stream (it never ends by itself).
    /// PAUSED_PLAYBACK only counts when no HTTP reader is attached — an open GET means send Play only, not Stop + SetAVTransportURI.</summary>
    /// <summary>Restart only when the transport is idle AND no HTTP reader is pulling. A STOPPED/NO_MEDIA_PRESENT
    /// Onkyo that is already GETing the live stream (Play 705, or SOAP still in flight) must not be Stop+Play'd again.</summary>
    public static bool NeedsRestart(string state, int readers = 0) =>
        readers <= 0 && (state is "STOPPED" or "NO_MEDIA_PRESENT" or "PAUSED_PLAYBACK");

    /// <summary>Pure: a SOAP / HTTP wait that ran out (not a UPnP play fault).</summary>
    public static bool IsTimeout(Exception e)
    {
        for (var x = e; x != null; x = x.InnerException)
        {
            if (x is TimeoutException) return true;
            var m = x.Message ?? "";
            if (System.Text.RegularExpressions.Regex.IsMatch(m, @"timed? ?out|timeout|canceled due to the configured HttpClient", System.Text.RegularExpressions.RegexOptions.IgnoreCase))
                return true;
        }
        return false;
    }
    /// <summary>Pure: keep the speaker when SOAP timed out or was canceled, but the renderer is already fetching the live stream.</summary>
    public static bool KeepDespiteError(Exception e, int readers, CancellationToken ct = default) =>
        readers > 0 && !ct.IsCancellationRequested && (IsTimeout(e) || e is OperationCanceledException);
    /// <summary>Pure: UPnP AVTransport 705 Transport is locked (Onkyo often returns this on Play after a successful SetAVTransportURI).</summary>
    public static bool IsTransportLocked(Exception e)
    {
        for (var x = e; x != null; x = x.InnerException)
        {
            var m = x.Message ?? "";
            if (m.Contains("705", StringComparison.Ordinal) && m.Contains("locked", StringComparison.OrdinalIgnoreCase)) return true;
        }
        return false;
    }
    async Task WithControlAsync(Out o, CancellationToken ct, Func<Task> action)
    {
        await o.Control.WaitAsync(ct);
        try { await action(); }
        finally { o.Control.Release(); }
    }

    static async Task WaitForReadersAsync(CastSink sink, CancellationToken ct)
    {
        while (sink.Readers == 0) await Task.Delay(50, ct);
    }

    /// <summary>Point the renderer at the live stream. Succeeds when SOAP returns, or sooner if the renderer is already pulling the stream
    /// (Onkyo / some LG TVs hang on SetAVTransportURI or Play after they have started the GET).</summary>
    void NoteTransport(Out o, string st)
    {
        if (string.Equals(o.Transport, st, StringComparison.Ordinal)) return;
        var was = string.IsNullOrEmpty(o.Transport) ? "unknown" : o.Transport;
        _log?.Invoke($"dlna {o.Key}: transport {was} -> {st}");
        o.Transport = st;
    }

    /// <summary>Point the renderer at the live stream again. <paramref name="force"/> is a user Play / Resume / Test sound: send even if the
    /// transport already says PLAYING (HDMI-CEC can leave the receiver on another input). Rapid calls are debounced unless
    /// <paramref name="debounce"/> is false (Test sound).</summary>
    public async Task<bool> EnsurePlayingAsync(string key, bool force = false, bool debounce = true, CancellationToken ct = default)
    {
        var o = Get(key); if (o == null) return false;
        if (!force)
        {
            string st = o.Transport ?? "";
            try { st = await o.Renderer.StateAsync(ct); NoteTransport(o, st); } catch (Exception e) { _log?.Invoke($"dlna {o.Key}: GetTransportInfo {e.Message}"); }
            if (o.Sink.Readers > 0 && st == "PLAYING")
            { _log?.Invoke($"dlna {o.Key}: already PLAYING with an active reader, not sending Play"); return true; }
            if (o.Sink.Readers > 0 && st == "PAUSED_PLAYBACK")
            {
                if (debounce && EnsurePlayingDebounce > TimeSpan.Zero && o.LastEnsure is DateTimeOffset lastPaused && DateTimeOffset.UtcNow - lastPaused < EnsurePlayingDebounce)
                { _log?.Invoke($"dlna {o.Key}: Play debounced"); return true; }
                o.LastEnsure = DateTimeOffset.UtcNow;
                _log?.Invoke($"dlna {o.Key}: transport PAUSED_PLAYBACK with an active reader, sending Play only");
                await WithControlAsync(o, ct, () => o.Renderer.PlayAsync(ct));
                return true;
            }
        }
        if (debounce && EnsurePlayingDebounce > TimeSpan.Zero && o.LastEnsure is DateTimeOffset last && DateTimeOffset.UtcNow - last < EnsurePlayingDebounce)
        { _log?.Invoke($"dlna {o.Key}: Play debounced"); return true; }
        o.LastEnsure = DateTimeOffset.UtcNow;
        await WithControlAsync(o, ct, () => StartStreamAsync(o, ct, waitForSoap: true));
        return true;
    }

    /// <summary>User started or resumed the group this renderer is subscribed to.</summary>
    public Task EnsurePlayingForGroupAsync(string groupId, bool force = true, bool debounce = true, CancellationToken ct = default)
    {
        List<Out> list; lock (_outs) list = _outs.Values.Where(o => o.Subscribed && _reg.GroupOf(o.Sink.Id) == groupId).ToList();
        return Task.WhenAll(list.Select(o => EnsurePlayingAsync(o.Key, force, debounce, ct)));
    }

    async Task StartStreamAsync(Out o, CancellationToken ct, bool waitForSoap = false)
    {
        _log?.Invoke($"dlna {o.Key}: sending SetAVTransportURI + Play {o.Url}");
        if (waitForSoap)
        {
            // User Play / Resume / Test: actually send Stop + SetAVTransportURI + Play even if a GET is already open
            // (HDMI-CEC can leave the input elsewhere while the HTTP reader is still attached).
            try { await o.Renderer.PlayUrlAsync(o.Url, "WavWiz", ct); }
            catch (Exception e) { await HandlePlayErrorAsync(o, e, ct); }
            return;
        }
        var play = o.Renderer.PlayUrlAsync(o.Url, "WavWiz", ct);
        using var wait = CancellationTokenSource.CreateLinkedTokenSource(ct);
        var pulled = WaitForReadersAsync(o.Sink, wait.Token);
        await Task.WhenAny(play, pulled);
        wait.Cancel();
        try { await pulled; } catch (OperationCanceledException) { }
        if (play.IsCompleted)
        {
            try { await play; }
            catch (Exception e) { await HandlePlayErrorAsync(o, e, ct); }
        }
        else
        {
            _log?.Invoke($"dlna {o.Key}: the speaker is already pulling the stream");
            _ = play.ContinueWith(t =>
            {
                if (!t.IsFaulted || t.Exception == null) return;
                var e = t.Exception.GetBaseException();
                if (KeepDespiteError(e, o.Sink.Readers, ct) || (IsTransportLocked(e) && o.Sink.Readers > 0))
                    _log?.Invoke($"dlna {o.Key}: {e.Message}, but the speaker is already pulling the stream");
                else if (IsTransportLocked(e))
                    _log?.Invoke($"dlna {o.Key}: {e.Message} after the stream was requested");
                else if (!ct.IsCancellationRequested)
                    _log?.Invoke($"dlna {o.Key}: SOAP after the stream started: {e.Message}");
            }, TaskScheduler.Default);
        }
    }

    /// <summary>Timeouts with a live reader, or 705 Transport is locked after SetAVTransportURI, are not a hard Play failure if the renderer is already fetching (or starts fetching within PlayTimeout).</summary>
    async Task HandlePlayErrorAsync(Out o, Exception e, CancellationToken ct)
    {
        if (KeepDespiteError(e, o.Sink.Readers, ct))
        { _log?.Invoke($"dlna {o.Key}: {e.Message}, but the speaker is already pulling the stream"); return; }
        if (!IsTransportLocked(e) || ct.IsCancellationRequested) throw e;
        if (o.Sink.Readers > 0)
        { _log?.Invoke($"dlna {o.Key}: {e.Message}, but the speaker is already pulling the stream"); return; }
        _log?.Invoke($"dlna {o.Key}: {e.Message}, waiting to see if the stream starts");
        try
        {
            using var w = CancellationTokenSource.CreateLinkedTokenSource(ct);
            if (PlayTimeout > TimeSpan.Zero) w.CancelAfter(PlayTimeout);
            await WaitForReadersAsync(o.Sink, w.Token);
        }
        catch { }
        if (o.Sink.Readers == 0) throw e;
        _log?.Invoke($"dlna {o.Key}: {e.Message}, but the speaker is already pulling the stream");
    }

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

    /// <summary>Updates per-speaker DSP (Trim, Loudness, EQ, Bass/Treble, Balance, Channel, Room EQ, FIR) and loudness reference volume for a DLNA speaker.</summary>
    public bool SetDsp(string key, DspPreset preset, double volumePercent)
    {
        var o = Get(key); if (o == null) return false;
        o.Dsp.SetLoudnessVolume(volumePercent);
        o.Dsp.SetPreset(preset);
        return true;
    }

    public bool SetDspVolume(string key, double volumePercent)
    {
        var o = Get(key); if (o == null) return false;
        o.Dsp.SetLoudnessVolume(volumePercent);
        return true;
    }

    /// <summary>Setup chime, the same rule as Cast: leave the group for the chime (+ the renderer's buffer), then rejoin.</summary>
    public async Task<bool> TestToneAsync(string key)
    {
        var o = Get(key); if (o == null) return false;
        // After a successful add/Connect the renderer is often already pulling; a second Stop+SetAVTransportURI+Play
        // tears the GET down (Onkyo stays STOPPED for many seconds) and the first Test chime is silent.
        if (o.Sink.Readers > 0)
            _log?.Invoke($"dlna {key}: Test sound, already pulling the stream (not re-sending Play)");
        else
        {
            try { await EnsurePlayingAsync(key, force: true, debounce: false); } catch (Exception e) { _log?.Invoke($"dlna {key}: Test sound Play {e.Message}"); }
            o = Get(key); if (o == null) return false;
        }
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
