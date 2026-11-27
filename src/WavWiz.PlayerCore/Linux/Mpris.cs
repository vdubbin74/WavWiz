using System.Net.Http.Json;
using System.Text.Json;
namespace WavWiz.PlayerCore.Linux;

/// <summary>What MPRIS shows: a snapshot of the server's now playing + master volume.</summary>
public sealed record MprisState(string Status, string? Title, string? Artist, string? Album, long LengthUs, long PositionUs, string? ArtUrl, double Volume, bool CanControl, string TrackId);

/// <summary>Where MPRIS gets its state and sends its actions (the WavWiz server's HTTP API in the real player; a fake in tests).</summary>
public interface IMprisBackend
{
    Task<MprisState> StateAsync(CancellationToken ct);
    /// <summary>playpause | play | pause | next | prev | stop</summary>
    Task ActAsync(string action, MprisState current, CancellationToken ct);
    Task SetVolumeAsync(double volume01, CancellationToken ct);
    void Raise();
}

/// <summary>
/// 0.8.0 Linux Player: an MPRIS2 media player (https://specifications.freedesktop.org/mpris-spec/latest/) on the session bus as
/// org.mpris.MediaPlayer2.wavwiz at /org/mpris/MediaPlayer2. The desktop's media keys, lock-screen / panel media widgets and playerctl then
/// control WavWiz (play / pause / next / previous / volume), the same actions as the Windows Player's global media keys. Interfaces:
/// org.mpris.MediaPlayer2, org.mpris.MediaPlayer2.Player, org.freedesktop.DBus.Properties (Get / GetAll / Set + PropertiesChanged) and
/// org.freedesktop.DBus.Introspectable.
/// </summary>
public sealed class MprisService : IAsyncDisposable
{
    public const string BusName = "org.mpris.MediaPlayer2.wavwiz", ObjPath = "/org/mpris/MediaPlayer2";
    const string Root = "org.mpris.MediaPlayer2", Player = "org.mpris.MediaPlayer2.Player", Props = "org.freedesktop.DBus.Properties";
    private readonly DBusConnection _bus; private readonly IMprisBackend _be; private readonly Action<string> _log;
    private readonly CancellationTokenSource _cts = new(); private Task? _poll;
    private MprisState _state = new("Stopped", null, null, null, 0, 0, null, 0, false, "/org/wavwiz/track/none");
    public MprisState Current => _state;

    private MprisService(DBusConnection bus, IMprisBackend be, Action<string> log) { _bus = bus; _be = be; _log = log; }

    /// <summary>Connects to the session bus, takes the MPRIS name and starts polling every <paramref name="pollMs"/>. Throws when there is no session bus.</summary>
    public static async Task<MprisService> StartAsync(IMprisBackend be, Action<string>? log = null, string? busAddress = null, int pollMs = 2000, CancellationToken ct = default)
    {
        var bus = await DBusConnection.ConnectSessionAsync(busAddress, ct);
        var s = new MprisService(bus, be, log ?? (_ => { }));
        bus.MethodCalled += s.OnCall;
        // RequestName flags: 4 = DBUS_NAME_FLAG_DO_NOT_QUEUE. Reply 1 = primary owner.
        var r = await bus.CallAsync("org.freedesktop.DBus", "/org/freedesktop/DBus", "org.freedesktop.DBus", "RequestName", new object[] { BusName, 4u }, ct);
        if (r.Body.Count == 0 || (uint)r.Body[0] != 1u) { bus.Dispose(); throw new InvalidOperationException("another WavWiz Player already owns " + BusName); }
        s._poll = Task.Run(() => s.PollLoop(pollMs));
        return s;
    }

    private async Task PollLoop(int ms)
    {
        while (!_cts.IsCancellationRequested)
        {
            await RefreshAsync();
            try { await Task.Delay(ms, _cts.Token); } catch { break; }
        }
    }

    /// <summary>Reads the state now and signals what changed (also called right after an action so widgets update at once).</summary>
    public async Task RefreshAsync()
    {
        MprisState n; try { n = await _be.StateAsync(_cts.Token); } catch (Exception e) { _log("mpris: " + e.Message); return; }
        var changed = Diff(_state, n); _state = n;
        if (changed.Count > 0) try { _bus.Signal(ObjPath, Props, "PropertiesChanged", Player, changed, Array.Empty<string>()); } catch { }
    }

    /// <summary>Pure: the Player properties that differ (Position is never signalled, per the spec; clients ask for it).</summary>
    public static Dictionary<string, object> Diff(MprisState a, MprisState b)
    {
        var pa = PlayerProps(a); var pb = PlayerProps(b); var d = new Dictionary<string, object>();
        foreach (var (k, v) in pb) { if (k == "Position") continue; if (!pa.TryGetValue(k, out var old) || !Same(old, v)) d[k] = v; }
        return d;
    }
    private static bool Same(object x, object y) => x is IDictionary<string, object> dx && y is IDictionary<string, object> dy
        ? dx.Count == dy.Count && dx.All(kv => dy.TryGetValue(kv.Key, out var o) && Same(kv.Value, o))
        : x is string[] ax && y is string[] ay ? ax.SequenceEqual(ay) : Equals(x, y) || (x is DBusObjectPath p && y is DBusObjectPath q && p.Path == q.Path);

    public static Dictionary<string, object> RootProps() => new()
    {
        ["CanQuit"] = false, ["CanRaise"] = true, ["HasTrackList"] = false, ["Identity"] = "WavWiz",
        ["SupportedUriSchemes"] = Array.Empty<string>(), ["SupportedMimeTypes"] = Array.Empty<string>(),
    };

    public static Dictionary<string, object> Metadata(MprisState s)
    {
        var m = new Dictionary<string, object> { ["mpris:trackid"] = new DBusObjectPath(s.TrackId) };
        if (s.Title != null) m["xesam:title"] = s.Title;
        if (s.Artist != null) m["xesam:artist"] = new[] { s.Artist };
        if (s.Album != null) m["xesam:album"] = s.Album;
        if (s.LengthUs > 0) m["mpris:length"] = s.LengthUs;
        if (s.ArtUrl != null) m["mpris:artUrl"] = s.ArtUrl;
        return m;
    }

    public static Dictionary<string, object> PlayerProps(MprisState s) => new()
    {
        ["PlaybackStatus"] = s.Status, ["Rate"] = 1.0, ["MinimumRate"] = 1.0, ["MaximumRate"] = 1.0, ["Metadata"] = Metadata(s),
        ["Volume"] = s.Volume, ["Position"] = s.PositionUs,
        ["CanGoNext"] = s.CanControl, ["CanGoPrevious"] = s.CanControl, ["CanPlay"] = s.CanControl, ["CanPause"] = s.CanControl,
        ["CanSeek"] = false, ["CanControl"] = s.CanControl,
    };

    public const string Introspection = @"<!DOCTYPE node PUBLIC ""-//freedesktop//DTD D-BUS Object Introspection 1.0//EN"" ""http://www.freedesktop.org/standards/dbus/1.0/introspect.dtd"">
<node>
 <interface name=""org.freedesktop.DBus.Introspectable""><method name=""Introspect""><arg name=""data"" type=""s"" direction=""out""/></method></interface>
 <interface name=""org.freedesktop.DBus.Properties"">
  <method name=""Get""><arg type=""s"" direction=""in""/><arg type=""s"" direction=""in""/><arg type=""v"" direction=""out""/></method>
  <method name=""GetAll""><arg type=""s"" direction=""in""/><arg type=""a{sv}"" direction=""out""/></method>
  <method name=""Set""><arg type=""s"" direction=""in""/><arg type=""s"" direction=""in""/><arg type=""v"" direction=""in""/></method>
  <signal name=""PropertiesChanged""><arg type=""s""/><arg type=""a{sv}""/><arg type=""as""/></signal>
 </interface>
 <interface name=""org.mpris.MediaPlayer2"">
  <method name=""Raise""/><method name=""Quit""/>
  <property name=""CanQuit"" type=""b"" access=""read""/><property name=""CanRaise"" type=""b"" access=""read""/><property name=""HasTrackList"" type=""b"" access=""read""/>
  <property name=""Identity"" type=""s"" access=""read""/><property name=""SupportedUriSchemes"" type=""as"" access=""read""/><property name=""SupportedMimeTypes"" type=""as"" access=""read""/>
 </interface>
 <interface name=""org.mpris.MediaPlayer2.Player"">
  <method name=""Next""/><method name=""Previous""/><method name=""Pause""/><method name=""PlayPause""/><method name=""Stop""/><method name=""Play""/>
  <method name=""Seek""><arg type=""x"" direction=""in""/></method>
  <method name=""SetPosition""><arg type=""o"" direction=""in""/><arg type=""x"" direction=""in""/></method>
  <method name=""OpenUri""><arg type=""s"" direction=""in""/></method>
  <signal name=""Seeked""><arg type=""x""/></signal>
  <property name=""PlaybackStatus"" type=""s"" access=""read""/><property name=""Rate"" type=""d"" access=""readwrite""/><property name=""Metadata"" type=""a{sv}"" access=""read""/>
  <property name=""Volume"" type=""d"" access=""readwrite""/><property name=""Position"" type=""x"" access=""read""/>
  <property name=""MinimumRate"" type=""d"" access=""read""/><property name=""MaximumRate"" type=""d"" access=""read""/>
  <property name=""CanGoNext"" type=""b"" access=""read""/><property name=""CanGoPrevious"" type=""b"" access=""read""/><property name=""CanPlay"" type=""b"" access=""read""/>
  <property name=""CanPause"" type=""b"" access=""read""/><property name=""CanSeek"" type=""b"" access=""read""/><property name=""CanControl"" type=""b"" access=""read""/>
 </interface>
</node>";

    private Dictionary<string, object>? PropsOf(string iface) => iface == Root ? RootProps() : iface == Player ? PlayerProps(_state) : null;

    private void OnCall(DBusMessage m)
    {
        if (m.Path != ObjPath) { _bus.ReplyError(m, "org.freedesktop.DBus.Error.UnknownObject", "no such object"); return; }
        switch (m.Interface, m.Member)
        {
            case ("org.freedesktop.DBus.Introspectable", "Introspect"): _bus.Reply(m, Introspection); return;
            case ("org.freedesktop.DBus.Peer", "Ping"): _bus.Reply(m); return;
            case (Props, "GetAll"):
            {
                var p = PropsOf(m.Body.Count > 0 ? (string)m.Body[0] : ""); _bus.Reply(m, (IDictionary<string, object>)(p ?? new Dictionary<string, object>())); return;
            }
            case (Props, "Get"):
            {
                var p = PropsOf((string)m.Body[0]);
                if (p == null || !p.TryGetValue((string)m.Body[1], out var v)) { _bus.ReplyError(m, "org.freedesktop.DBus.Error.UnknownProperty", "no such property"); return; }
                _bus.Reply(m, new DBusVariant(v)); return;
            }
            case (Props, "Set"):
            {
                if ((string)m.Body[0] == Player && (string)m.Body[1] == "Volume" && m.Body[2] is DBusVariant { Value: double vol })
                { _bus.Reply(m); _ = Task.Run(async () => { try { await _be.SetVolumeAsync(Math.Clamp(vol, 0, 1), _cts.Token); await RefreshAsync(); } catch (Exception e) { _log("mpris volume: " + e.Message); } }); return; }
                if ((string)m.Body[1] == "Rate") { _bus.Reply(m); return; }   // only 1.0 is supported; the spec says ignore other values
                _bus.ReplyError(m, "org.freedesktop.DBus.Error.PropertyReadOnly", "read-only property"); return;
            }
            case (Root, "Raise"): _bus.Reply(m); try { _be.Raise(); } catch { } return;
            case (Root, "Quit"): _bus.Reply(m); return;   // CanQuit = false: the speaker keeps running
            case (Player, "Seek"): case (Player, "SetPosition"): case (Player, "OpenUri"): _bus.Reply(m); return;   // CanSeek = false: no-ops per spec
        }
        string? action = m.Interface == Player ? ActionFor(m.Member) : null;
        if (action == null) { _bus.ReplyError(m, "org.freedesktop.DBus.Error.UnknownMethod", $"unknown method {m.Interface}.{m.Member}"); return; }
        _bus.Reply(m);
        var cur = _state;
        _ = Task.Run(async () => { try { await _be.ActAsync(action, cur, _cts.Token); await RefreshAsync(); } catch (Exception e) { _log($"mpris {action}: {e.Message}"); } });
    }

    /// <summary>Pure: MPRIS Player method -> WavWiz action (null = not an action).</summary>
    public static string? ActionFor(string? member) => member switch
    {
        "PlayPause" => "playpause", "Play" => "play", "Pause" => "pause", "Next" => "next", "Previous" => "prev", "Stop" => "stop", _ => null,
    };

    public async ValueTask DisposeAsync()
    {
        _cts.Cancel(); if (_poll != null) try { await _poll.WaitAsync(TimeSpan.FromSeconds(3)); } catch { }
        _bus.Dispose(); _cts.Dispose();
    }
}

/// <summary>
/// 0.8.0: MPRIS backed by the WavWiz server's HTTP API with this speaker's window session ("uitoken", the same one the Windows Player's window uses):
/// GET /api/v1/stream (now playing), GET/POST /api/v1/zones/master (master volume), POST /api/v1/stream/{play|pause|next|prev|stop}. Without a
/// window session the widgets show the music but CanControl is false. Controls the house group (the Windows Player's media keys do the same by default).
/// </summary>
public sealed class ServerMprisBackend : IMprisBackend
{
    private readonly Func<string> _host; private readonly Func<int> _port; private readonly Func<string?> _token; private readonly HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(5) };
    public ServerMprisBackend(Func<string> host, Func<int> port, Func<string?> uiToken) { _host = host; _port = port; _token = uiToken; }
    private string Base => $"http://{(_host().Contains(':') ? $"[{_host()}]" : _host())}:{_port()}";
    private HttpRequestMessage Req(HttpMethod m, string path, object? body = null)
    {
        var r = new HttpRequestMessage(m, Base + "/api/v1" + path);
        if (_token() is string t) r.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", t);
        if (body != null) r.Content = JsonContent.Create(body);
        return r;
    }

    public async Task<MprisState> StateAsync(CancellationToken ct)
    {
        var tok = _token();
        if (tok == null) return new MprisState("Stopped", null, null, null, 0, 0, null, 0, false, "/org/wavwiz/track/none");
        using var r = await _http.SendAsync(Req(HttpMethod.Get, "/stream"), ct); r.EnsureSuccessStatusCode();
        var j = JsonDocument.Parse(await r.Content.ReadAsStringAsync(ct)).RootElement;
        double vol = 0;
        try { using var mv = await _http.SendAsync(Req(HttpMethod.Get, "/zones/master"), ct); if (mv.IsSuccessStatusCode) vol = JsonDocument.Parse(await mv.Content.ReadAsStringAsync(ct)).RootElement.GetProperty("level").GetDouble() / 100.0; } catch { }
        return FromStream(j, Base, vol);
    }

    /// <summary>Pure: GET /api/v1/stream JSON -> MPRIS state (radio uses the live artist / song).</summary>
    public static MprisState FromStream(JsonElement j, string baseUrl, double volume01)
    {
        var now = j.TryGetProperty("now", out var n) ? n : default;
        string S(JsonElement e, string k) => e.ValueKind == JsonValueKind.Object && e.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() ?? "" : "";
        long L(JsonElement e, string k) => e.ValueKind == JsonValueKind.Object && e.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.Number ? v.GetInt64() : 0;
        var state = S(now, "state");
        string status = state == "playing" ? "Playing" : state == "paused" ? "Paused" : "Stopped";
        var item = now.ValueKind == JsonValueKind.Object && now.TryGetProperty("item", out var it) && it.ValueKind == JsonValueKind.Object ? it : default;
        string? title = S(now, "liveSong") is { Length: > 0 } ls ? ls : S(item, "title") is { Length: > 0 } t ? t : S(now, "liveTitle") is { Length: > 0 } lt ? lt : null;
        string? artist = S(now, "liveArtist") is { Length: > 0 } la ? la : S(item, "artist") is { Length: > 0 } a ? a : null;
        string? album = S(item, "album") is { Length: > 0 } al ? al : null;
        string? art = S(item, "artUrl") is { Length: > 0 } u ? (u.StartsWith("http", StringComparison.OrdinalIgnoreCase) ? u : baseUrl + (u.StartsWith('/') ? u : "/" + u)) : null;
        long id = L(item, "id");
        return new MprisState(status, title, artist, album, L(now, "durationMs") * 1000, L(now, "positionMs") * 1000, art, Math.Clamp(volume01, 0, 1), true, id > 0 ? $"/org/wavwiz/track/{id}" : "/org/wavwiz/track/none");
    }

    /// <summary>Pure: action -> (path, body). Same rules as the web app's media keys (media.js mediaAction).</summary>
    public static (string Path, object? Body) Route(string action, MprisState cur) => action switch
    {
        "playpause" => cur.Status == "Playing" ? ("/stream/pause", null) : ("/stream/play", new { }),
        "play" => ("/stream/play", new { }), "pause" => ("/stream/pause", null), "next" => ("/stream/next", null), "prev" => ("/stream/prev", null), "stop" => ("/stream/stop", null),
        _ => throw new ArgumentException("unknown action " + action),
    };

    public async Task ActAsync(string action, MprisState current, CancellationToken ct)
    {
        var (p, b) = Route(action, current);
        using var r = await _http.SendAsync(Req(HttpMethod.Post, p, b ?? new { }), ct); r.EnsureSuccessStatusCode();
    }
    public async Task SetVolumeAsync(double v, CancellationToken ct)
    {
        using var r = await _http.SendAsync(Req(HttpMethod.Post, "/zones/master", new { set = Math.Round(v * 100) }), ct); r.EnsureSuccessStatusCode();
    }
    public void Raise()
    {
        try { System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo("xdg-open", Base + "/") { UseShellExecute = false })?.Dispose(); } catch { }
    }
}
