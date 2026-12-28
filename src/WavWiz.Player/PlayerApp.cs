using Microsoft.Win32;
using WavWiz.Core;
using WavWiz.Core.Clock;
using WavWiz.Core.Discovery;
using WavWiz.PlayerCore;
using WavWiz.PlayerCore.Discovery;
namespace WavWiz.Player;

internal sealed class PlayerApp : ApplicationContext
{
    private readonly PlayerSettings _s; private readonly DpapiSecretStore _secrets = new(); private readonly StopwatchClock _clock = new();
    private readonly WasapiOutputProvider _outputs; private readonly WasapiMicProvider _mics; private readonly WasapiInputProvider _inputs; private System.Threading.Timer? _inputPoll; private string _inputSig = ""; private PlayerClient? _client; private readonly NotifyIcon _tray; private TrayMenuForm? _trayMenu;
    private readonly CancellationTokenSource _cts = new(); private WebUiForm? _web; private readonly SynchronizationContext _ui; private readonly Control _uiThread;
    private readonly string _logPath = Path.Combine(PlayerSettings.Dir, "logs", "player.log");

    private readonly bool _showWindow; private MediaKeys? _media;
    private readonly EventWaitHandle _showEvt = new(false, EventResetMode.AutoReset, StartArgs.ShowEventName);
    private readonly EventWaitHandle _exitEvt = new(false, EventResetMode.ManualReset, StartArgs.ExitEventName);

    /// <param name="showWindow">0.2.2 T7: false only for the sign-in auto-start (--autostart / --background / --tray / --minimized).</param>
    public PlayerApp(bool showWindow = true)
    {
        _showWindow = showWindow;
        // Field initializers run before any window exists, so SynchronizationContext.Current is still empty there.
        // A default context posts to the thread pool. That thread is not STA, so WebView2 fails with
        // "Cannot change thread mode after it is set", and it does not pump messages, so the window stays Not Responding.
        // Create a handle on this STA thread first, then keep the Windows Forms context that belongs to it.
        _uiThread = new Control();
        _ = _uiThread.Handle;
        _ui = SynchronizationContext.Current as WindowsFormsSynchronizationContext ?? new WindowsFormsSynchronizationContext();
        _s = PlayerSettings.Load(); Directory.CreateDirectory(Path.GetDirectoryName(_logPath)!);
        // 0.3.5 J16: the tray Display size (the Player window's extra zoom on top of Windows scaling) is NOT the same setting as Settings >
        // Appearance size (the page's own Small / Default / Large); both multiplied. With the tray item gone, an old extra zoom could no longer be
        // changed, so it goes back to Auto (follow Windows) once; Settings > Appearance is the one size control from now on.
        if (_s.UiScale != UiScale.Auto) { Log($"tray Display size {_s.UiScale}% retired -> Auto (Settings > Appearance has the size now)"); _s.UiScale = UiScale.Auto; _s.Save(); }
        _outputs = new WasapiOutputProvider(_clock);
        _mics = new WasapiMicProvider(_clock);        // 0.2.5 PC-mic calibration (native WASAPI capture)
        _inputs = new WasapiInputProvider(Log);
        _sync = new LocalSync(Log, id => _client?.SwitchOutput(id), (inputId, why) => _client?.InputSide.ReportLocalSyncFallback(inputId, why) ?? Task.CompletedTask,
            () => _client?.Dsp.VolumePercent);   // 0.7.2 t2175u; t2192u: the WavWiz level for the hand-back
        try { _sync.Restore("start (left over from a crash?)"); } catch (Exception e) { Log("localsync: " + e.Message); }        // a crash or power cut while synced: speakers back first
        SystemEvents.SessionEnding += (_, _) => { try { _sync.Restore("sign-out"); } catch { } };       // 0.7.2 audio inputs (Aux / S/PDIF in, mics, this PC's sound) - captured only when the server asks
        _tray = new NotifyIcon { Icon = MakeIcon(), Text = Tip("Starting"), Visible = true };
        _tray.MouseUp += (_, e) => { if (e.Button == MouseButtons.Left) OpenUi(); else if (e.Button == MouseButtons.Right) ShowTrayMenu(); };
        ApplyAutostart();
        try
        {
            _media = new MediaKeys(); _media.Pressed += k => _ui.Post(_ => { if (_exiting) return; if (_web is { IsDisposed: false }) _web.PostMedia(k); else if (_mini is { IsDisposed: false }) _mini.PostMedia(k); }, null);
            if (_media.Failed.Count > 0) Log("media keys not available (another app owns them): " + string.Join(", ", _media.Failed));
        }
        catch (Exception ex) { Log("media keys: " + ex.Message); }
        // 0.2.2 T7/T11: a second manual launch shows the window; the installer asks the Player to exit before it replaces the files.
        // Session end / Restart Manager (installer's CloseApplications) also exits cleanly.
        var watch = new Thread(() =>
        {
            var hs = new WaitHandle[] { _exitEvt, _showEvt };
            while (true)
            {
                int i; try { i = WaitHandle.WaitAny(hs); } catch { return; }
                if (i == 0) { Log("exit requested (installer or --exit)"); _ui.Post(_ => ExitApp(), null); return; }
                _ui.Post(_ => OpenUi(), null);
            }
        }) { IsBackground = true, Name = "single-instance" };
        watch.Start();
        SystemEvents.SessionEnded += (_, _) => _ui.Post(_ => ExitApp(), null);
        _ = StartAsync();
    }

    private static string Tip(string status) { var t = $"{WavWizInfo.DisplayName} - {status}"; return t.Length > 63 ? t[..63] : t; }

    private readonly LocalSync _sync;   // 0.7.2 t2175u: Sync with WavWiz (Windows default output switch + restore)
    private void Log(string m) { try { File.AppendAllText(_logPath, $"{DateTimeOffset.Now:yyyy-MM-dd HH:mm:ss} {m}\n"); } catch { } }

    private async Task StartAsync()
    {
        try
        {
            string? token = _secrets.Load("token");
            string? problem = null;
            while (token == null)
            {
                string? code = null;
                bool here = !string.IsNullOrWhiteSpace(_s.ServerHost) && PairingClient.IsThisMachine(_s.ServerHost);
                ServerBeacon? beacon = null;
                if (!here || problem != null)
                {
                    using var f = new ConnectForm(_s, problem, here);
                    if (f.ShowDialog() != DialogResult.OK) { ExitThread(); return; }
                    code = f.Code; beacon = f.Beacon;
                    _s.ServerHost = f.Host!;
                    if (beacon != null) { _s.ServerId = beacon.Id; _s.ServerName = beacon.Name; if (beacon.HttpPort > 0) _s.HttpPort = beacon.HttpPort; if (beacon.AudioPort > 0) _s.AudioPort = beacon.AudioPort; }
                    else if (f.ManualPort is int mp) _s.HttpPort = mp;
                    _s.Save();
                }
                PairResult r;
                if (!here && code == null)
                {
                    // 0.6.9 #15: no code typed - ask the administrator; the request shows up at once on every admin screen
                    Log($"asking {_s.ServerHost}:{_s.HttpPort} for approval");
                    using var a = new ApprovalForm(_s);
                    var dr = a.ShowDialog();
                    if (dr == DialogResult.OK && a.Result != null) r = a.Result;
                    else { problem = a.WantsCode ? "Type the 6-digit pairing code (Settings > Devices > Pair a phone or a PC player)." : a.Problem ?? "Not paired yet. Press Connect to ask the administrator again, or type a pairing code."; Log("approval: " + (a.Problem ?? dr.ToString())); continue; }
                }
                else
                {
                    Log($"pairing with {_s.ServerHost}:{_s.HttpPort}");
                    r = await PairingClient.PairAsync(_s.ServerHost, _s.HttpPort, _s.PlayerId, _s.Name, code, _cts.Token);
                }
                if (r.Token != null)
                {
                    _secrets.Save("token", r.Token); token = r.Token; if (r.AudioPort > 0) _s.AudioPort = r.AudioPort;
                    // 0.6.9 #15: the window's own session (WebUiForm.EnsureWindowSession). 0.7.1 t2072: a local re-pair that returns none keeps the saved one.
                    switch (PairingClient.WindowTokenStep(r.UiToken, !string.IsNullOrWhiteSpace(_s.ServerHost) && PairingClient.IsThisMachine(_s.ServerHost))) { case WindowTokenAction.Save: _secrets.Save("uitoken", r.UiToken!); break; case WindowTokenAction.Delete: _secrets.Delete("uitoken"); break; }
                }
                else { problem = r.Error; Log("pairing failed: " + r.Error); }
            }
            // 0.7.1 t2072: paired before the admin password existed (fresh Server + Player install) or before 0.7.1: ask for the window session now
            { var host = _s.ServerHost; var port = _s.HttpPort; _ = Task.Run(async () => { try { await WindowSessionKeeper.EnsureAsync(_secrets, host, port, _cts.Token, Log); } catch { } }); }
            if (string.IsNullOrEmpty(_s.ServerId))
            {
                var who = await PairingClient.WhoAreYouAsync(_s.ServerHost, _s.HttpPort, _cts.Token);
                if (who.Id != null) { _s.ServerId = who.Id; if (who.Name != null) _s.ServerName = who.Name; }
            }
            _s.Save();
            if (_s.RemoteMode) { _s.RemoteMode = false; _s.Save(); Log("remote mode retired in 0.3.2 (mini player replaces it): this PC plays again"); }
            if (_client != null) { Log("player already running - not starting a second stream"); return; }   // 0.3.2 F2: one stream per output
            _client = new PlayerClient(new PlayerClientOptions
            {
                Host = _s.ServerHost, HostProvider = () => _s.ServerHost, AudioPort = _s.AudioPort, PlayerId = _s.PlayerId, Name = _s.Name, LinkType = _s.ResolveLinkType(), Token = () => _secrets.Load("token"),
                Clock = _clock, Outputs = _outputs, Mics = _mics, Inputs = _inputs, CacheFile = Path.Combine(PlayerSettings.Dir, "zone-cache.json"),
            });
            _client.Log += Log;
            _client.StateChanged += st => _ui.Post(_ => OnState(st), null);
            _client.ServerUnreachable += n => { Log($"server unreachable ({n} attempts); looking for it on the network"); _ = RefindAsync(); };
            _outputs.DevicesChanged += () => { try { _ = _client?.SendOutputsAsync("devices"); } catch { } };
            // 0.7.2: the echo guard needs WavWiz's own active output; plugging in / removing a capture device re-sends the list (checked every 5 s)
            _client.InputSide.MediaPause = () => _ui.Post(_ => { try { MediaKeys.PressPlayPause(_media); Log("inputs: media Play/Pause pressed (Pause PC audio & stop)"); } catch (Exception e) { Log("inputs: media key failed: " + e.Message); } }, null);   // 0.7.2 t2193u
            _client.InputSide.LocalSync = c => { try { _sync.Handle(c); } catch (Exception e) { Log("localsync: " + e.Message); } };   // 0.7.2 t2175u
            _inputs.ActiveOutput = () => _client?.ListOutputs().FirstOrDefault(o => o.Active)?.EndpointId;
            _inputPoll = new System.Threading.Timer(_ =>
            {
                try { var sig = string.Join("|", _inputs.List().Select(i => i.Id + "=" + i.Name)); if (sig != _inputSig) { bool first = _inputSig.Length == 0; _inputSig = sig; if (!first) _ = _client?.SendOutputsAsync("devices"); } } catch { }
            }, null, 5000, 5000);
            _ = Task.Run(() => _client.RunAsync(_cts.Token));
            if (_showWindow) _ui.Post(_ => OpenUi(), null);       // 0.2.2 T7: a Start menu / desktop launch opens the window
        }
        catch (Exception e) { Log("start failed: " + e); _tray.ShowBalloonTip(5000, WavWizInfo.DisplayName, "WavWiz Player could not start: " + e.Message, ToolTipIcon.Error); }
    }

    private MiniPlayerForm? _mini;
    /// <summary>0.3.2 F3: the mini player (replaces Remote mode). It never touches the speaker stream (F2).</summary>
    private void OpenMini(bool fromAppMenu = false)
    {
        if (_exiting) return;
        var plan = MiniPlayer.OpenPlan(fromAppMenu, _s.MiniPinned);   // 0.3.7 L31: chosen from the app's menu -> always on top AND the main window steps aside (Home on the mini player brings it back)
        if (_mini is { IsDisposed: false }) { _mini.Show(); _mini.TopMost = plan.TopMost; _mini.Activate(); }
        else { if (plan.TopMost && !_s.MiniPinned) { _s.MiniPinned = true; _s.Save(); } _mini = new MiniPlayerForm(_s, () => OpenUi()); _mini.FormClosed += (_, _) => _mini = null; _mini.Show(); }
        if (plan.MinimizeMain && _web is { IsDisposed: false }) _web.WindowState = FormWindowState.Minimized;
    }

    private int _refinding;
    /// <summary>The server is not answering: it may have a new IP address (router handed out another one). Find it by its id and switch over.</summary>
    private async Task RefindAsync()
    {
        if (string.IsNullOrEmpty(_s.ServerId) || Interlocked.Exchange(ref _refinding, 1) == 1) return;
        try
        {
            var r = await ServerFinder.FindAsync(TimeSpan.FromSeconds(6), new ServerFinder.Options(WantedId: _s.ServerId, Log: Log), _cts.Token);
            var b = r.FirstOrDefault(x => x.Id == _s.ServerId);
            if (b == null) { Log("server not found on the network (it may be switched off)"); return; }
            // 0.7.1 t2069u: never 'move' from a working address to a Docker container address this PC cannot reach
            if (!string.IsNullOrEmpty(_s.ServerHost) && ServerFinder.Unreachable(b.Host, ServerFinder.LocalInterfaces())) { Log($"server announced {b.Host} (inside Docker, not reachable from here); keeping {_s.ServerHost}"); return; }
            if (!string.IsNullOrEmpty(b.Host) && b.Host != _s.ServerHost)
            {
                Log($"server moved: {_s.ServerHost} -> {b.Host}"); _s.ServerHost = b.Host; if (b.HttpPort > 0) _s.HttpPort = b.HttpPort; _s.Save();
                _ui.Post(_ => _tray.ShowBalloonTip(4000, WavWizInfo.DisplayName, $"Found WavWiz at its new address ({b.Host}). Reconnecting.", ToolTipIcon.Info), null);
            }
        }
        catch (Exception e) { Log("re-find failed: " + e.Message); }
        finally { Interlocked.Exchange(ref _refinding, 0); }
    }

    private void OnState(PlayerState st)
    {
        string text = st.Health == "reconnecting" || st.Error != null && !st.Connected ? "Reconnecting..." : st.Health == "buffering" ? "Buffering..." : st.Connected ? (st.ActiveOutputId == null ? "No output selected" : st.NotCalibrated ? "Connected - not calibrated" : "Connected") : st.Status;
        // the server forgot this PC / revoked its token: show "not paired" and offer to pair again (the client stops retrying by itself)
        if (st.NotPaired && !_notPaired)
        {
            _notPaired = true; _secrets.Delete("token"); text = "Not paired";
            _tray.ShowBalloonTip(8000, WavWizInfo.DisplayName, "This PC was removed from WavWiz (or its pairing was revoked). Right-click the tray icon and choose 'Pair again...'.", ToolTipIcon.Warning);
        }
        if (_notPaired) text = "Not paired";
        _tray.Text = Tip(text);
        if (st.Error != null && st.ActiveOutputId == null && st.Connected) _tray.ShowBalloonTip(6000, WavWizInfo.DisplayName, st.Error, ToolTipIcon.Warning);
    }

    private void ShowTrayMenu()
    {
        if (_exiting) return;
        if (_trayMenu is { IsDisposed: false }) { _trayMenu.Close(); _trayMenu = null; }
        var st = _client?.State;
        string statusText = _notPaired
            ? "Not paired"
            : st == null
                ? "Starting..."
                : st.Connected
                    ? (st.NotCalibrated ? $"Connected · Delay ~{st.LatencyMs:0} ms (not calibrated)" : $"Connected · Delay +{st.LatencyMs:0} ms")
                    : $"Not connected ({st.Status})";
        Color dot = _notPaired ? Color.FromArgb(239, 68, 68)
            : st is { Connected: true } ? (st.NotCalibrated ? Color.FromArgb(245, 158, 11) : Color.FromArgb(61, 206, 122))
            : Color.FromArgb(245, 158, 11);

        var outs = new List<TrayMenuForm.OutputOption>();
        if (_client != null)
        {
            foreach (var o in _client.ListOutputs())
            {
                var id = o.EndpointId;
                outs.Add(new TrayMenuForm.OutputOption
                {
                    EndpointId = id,
                    Label = o.Name,
                    Detail = o.Connected ? _client.DescribeOutput(id) : "not connected",
                    Active = o.Active,
                    Connected = o.Connected,
                    Select = () => Task.Run(() => _client!.SwitchOutput(id)),
                });
            }
        }

        var model = new TrayMenuForm.Model
        {
            Title = "WavWiz Player",
            StatusText = statusText,
            StatusDot = dot,
            NotPaired = _notPaired,
            JukeboxOn = _jukeboxOn,
            SyncPending = _sync.Pending,
            StartWithWindows = _s.StartWithWindows,
            Outputs = outs,
            OnPairAgain = PairAgain,
            OnOpenPlayer = () => OpenUi(),
            OnJukebox = () => OpenUi(_jukeboxOn ? "jukebox-stop" : "jukebox"),
            OnMiniPlayer = () => OpenMini(),
            OnCalibrate = () => OpenUi("calibrate"),
            OnRestoreSpeakers = () => { var on = _sync.CurrentInput; _sync.Restore("tray"); if (on != null) _ = _client?.InputSide.ReportLocalSyncFallback(on, "You restored your speakers. Back to Real time."); },
            OnOpenBrowser = () => WebUiForm.OpenInBrowser(WebUiForm.UiAddress(_s)),
            OnServerPairing = Repair,
            OnToggleAutostart = on => { _s.StartWithWindows = on; _s.Save(); ApplyAutostart(); },
            OnOpenLogs = () => { try { System.Diagnostics.Process.Start("explorer.exe", Path.GetDirectoryName(_logPath)!); } catch { } },
            OnExit = ExitApp,
        };

        _trayMenu = new TrayMenuForm(model, Cursor.Position);
        _trayMenu.FormClosed += (_, _) => _trayMenu = null;
        _trayMenu.Show();
        _trayMenu.Activate();
    }

    private bool _notPaired;
    private volatile bool _jukeboxOn;   // 0.3.5 J15: reported by the page (WebUiForm.JukeboxState)
    /// <summary>"Pair again": forgets the old token and restarts the player, which then shows the connection dialog (or pairs by itself when the server is on this PC).</summary>
    private void PairAgain() { _secrets.Delete("token"); _secrets.Delete("uitoken"); Application.Restart(); }

    private void Repair()
    {
        using var f = new ConnectForm(_s, null, !string.IsNullOrWhiteSpace(_s.ServerHost) && PairingClient.IsThisMachine(_s.ServerHost)); if (f.ShowDialog() != DialogResult.OK) return;
        _s.ServerHost = f.Host!; if (f.Beacon is { } bc) { _s.ServerId = bc.Id; _s.ServerName = bc.Name; if (bc.HttpPort > 0) _s.HttpPort = bc.HttpPort; if (bc.AudioPort > 0) _s.AudioPort = bc.AudioPort; } else { _s.ServerId = ""; _s.ServerName = ""; if (f.ManualPort is int mp) _s.HttpPort = mp; }
        _s.Save(); _secrets.Delete("token"); _secrets.Delete("uitoken"); _tray.ShowBalloonTip(4000, WavWizInfo.DisplayName, "Restart WavWiz Player to pair with the new settings.", ToolTipIcon.Info);
        Application.Restart();
    }

    /// <param name="screen">0.2.5: "calibrate" opens the Calibrate speakers screen (tray "Calibrate speakers...").</param>
    private void OpenUi(string? screen = null)
    {
        if (_exiting) return;
        if (_web is { IsDisposed: false })
        {
            if (screen != null) _web.OpenScreen(screen);
            if (!_web.Visible) _web.Show();
            if (_web.WindowState == FormWindowState.Minimized) _web.WindowState = FormWindowState.Normal;
            // 0.2.2 T7: bring it to the front even when another app has the focus (a second launch from the Start menu)
            _web.TopMost = true; _web.Activate(); _web.BringToFront(); _web.TopMost = false; return;
        }
        _web = new WebUiForm(_s) { StartScreen = screen }; _web.JukeboxState += on => _jukeboxOn = on; _web.Show(); _web.Activate();   // 0.9.1 (Trevor): mini player is opened from the Windows taskbar system tray only
    }

    private void ApplyAutostart()
    {
        try
        {
            using var k = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run", true);
            if (k == null) return;
            if (_s.StartWithWindows) k.SetValue(WavWizInfo.AppId + "Player", $"\"{Application.ExecutablePath}\" --background"); else k.DeleteValue(WavWizInfo.AppId + "Player", false);
        }
        catch { }
    }

    private bool _exiting;
    private void ExitApp() { if (_exiting) return; _exiting = true; try { _sync.Restore("exit"); } catch { } try { _media?.Dispose(); } catch { } try { _trayMenu?.Close(); } catch { } try { _mini?.Close(); } catch { } try { _web?.Close(); } catch { } _cts.Cancel(); _tray.Visible = false; try { _client?.DisposeAsync().AsTask().Wait(1500); } catch { } _outputs.Dispose(); try { _inputPoll?.Dispose(); _inputs.Dispose(); } catch { } ExitThread(); }

    /// <summary>The final WavWiz logo (embedded multi-size .ico); Windows picks the size that fits the tray.</summary>
    private static Icon MakeIcon()
    {
        try { using var st = typeof(PlayerApp).Assembly.GetManifestResourceStream("wavwiz.ico"); if (st != null) return new Icon(st, SystemInformation.SmallIconSize); } catch { }
        return SystemIcons.Application;
    }
}
