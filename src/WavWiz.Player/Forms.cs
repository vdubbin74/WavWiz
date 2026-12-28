using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using WavWiz.Core;
using WavWiz.Core.Discovery;
using WavWiz.PlayerCore;
using WavWiz.PlayerCore.Discovery;
namespace WavWiz.Player;

/// <summary>
/// Visible "connect to server" dialog (the only place a pairing code is typed; never from a hidden window).
/// 0.0.2: the player looks for the server by itself (mDNS + UDP broadcast + a quick subnet check); the person only types the 6-digit code.
/// Typing an address stays available under "My server isn't listed" - and even then only the address (no http://, no port).
/// </summary>
public sealed class ConnectForm : Form
{
    // 0.0.3: no fixed pixel sizes here. Design values are for 96 dpi; AutoScaleMode.Dpi scales them for the monitor and the UI-size setting adds its own factor (U()).
    private readonly ListBox _list = new() { IntegralHeight = false };
    private readonly TextBox _host = new() { Visible = false };
    private readonly TextBox _code = new() { MaxLength = 6 };
    private readonly Label _status = new() { AutoSize = true };
    private readonly Label _msg = new() { AutoSize = true, ForeColor = Color.Firebrick };
    private readonly double _k; private int U(int px) => (int)Math.Round(px * _k);
    private readonly LinkLabel _manual = new() { Text = "My server isn't listed - type its address", AutoSize = true };
    private readonly Button _again = new() { Text = "Search again", AutoSize = true };
    private readonly Label _hostHint = new() { Text = "Just the address, like 192.168.1.10 - no http:// and no port.", AutoSize = true, ForeColor = Color.DimGray, Visible = false };
    private readonly PlayerSettings _s; private readonly bool _serverIsHere; private readonly List<ServerBeacon> _found = new();
    private CancellationTokenSource? _cts;

    public string? Host { get; private set; }
    public ServerBeacon? Beacon { get; private set; }
    public int? ManualPort { get; private set; }
    public string? Code => string.IsNullOrWhiteSpace(_code.Text) ? null : _code.Text.Trim();

    public ConnectForm(PlayerSettings s, string? message = null, bool serverIsHere = false)
    {
        _s = s; _serverIsHere = serverIsHere; _k = UiScale.ExtraFactor(s.UiScale);
        AutoScaleDimensions = new SizeF(96F, 96F); AutoScaleMode = AutoScaleMode.Dpi;
        if (_k > 1.0) Font = new Font(Font.FontFamily, (float)(Font.Size * _k));
        _list.Size = new Size(U(420), U(70)); _host.Width = U(260); _code.Font = new Font(Font.FontFamily, 16f * (float)_k); SizeCodeBox(); _status.MaximumSize = _msg.MaximumSize = new Size(U(420), 0);
        Text = $"Connect to WavWiz - {WavWizInfo.DisplayName}"; FormBorderStyle = FormBorderStyle.FixedDialog; MaximizeBox = MinimizeBox = false; StartPosition = FormStartPosition.CenterScreen;
        AutoSize = true; AutoSizeMode = AutoSizeMode.GrowAndShrink; Padding = new Padding(U(14));
        try { using var st = typeof(ConnectForm).Assembly.GetManifestResourceStream("wavwiz.ico"); if (st != null) Icon = new Icon(st); } catch { }
        var t = new FlowLayoutPanel { AutoSize = true, FlowDirection = FlowDirection.TopDown, WrapContents = false };
        t.Controls.Add(new Label { Text = "WavWiz servers on your network:", AutoSize = true, Font = new Font(SystemFonts.MessageBoxFont!, FontStyle.Bold) });
        t.Controls.Add(_status); t.Controls.Add(_list); t.Controls.Add(_again); t.Controls.Add(_manual); t.Controls.Add(_hostHint); t.Controls.Add(_host);
        t.Controls.Add(new Label { Text = serverIsHere ? "Pairing code (6 digits):" : "Pairing code (optional):", AutoSize = true, Margin = new Padding(3, U(12), 3, 0) }); t.Controls.Add(_code);
        // 0.6.9 #15: no code needed - Connect asks the administrator, who approves this PC on any phone or PC signed in as administrator
        t.Controls.Add(new Label { Text = serverIsHere ? "The WavWiz server is on this PC, so no code is needed." : "Leave it empty and press Connect: the administrator approves this PC on any phone or PC signed in to WavWiz. Or type the code from Settings > Devices > Pair a phone or a PC player.", AutoSize = true, MaximumSize = new Size(U(420), 0), ForeColor = Color.DimGray });
        t.Controls.Add(_msg);
        var ok = new Button { Text = "Connect", AutoSize = true }; var cancel = new Button { Text = "Cancel", DialogResult = DialogResult.Cancel, AutoSize = true };
        var fl = new FlowLayoutPanel { AutoSize = true, FlowDirection = FlowDirection.RightToLeft, Width = U(420) }; fl.Controls.Add(cancel); fl.Controls.Add(ok); t.Controls.Add(fl);
        Controls.Add(t); AcceptButton = ok; CancelButton = cancel;
        if (message != null) _msg.Text = message;
        _code.KeyPress += (_, e) => { if (!char.IsControl(e.KeyChar) && !char.IsDigit(e.KeyChar)) e.Handled = true; };
        _manual.LinkClicked += (_, _) => { _host.Visible = _hostHint.Visible = true; _host.Focus(); };
        _again.Click += async (_, _) => await SearchAsync();
        ok.Click += (_, _) => TryAccept();
        if (!string.IsNullOrWhiteSpace(s.ServerHost)) _host.Text = s.ServerHost;
        Load += (_, _) => SizeCodeBox();
        DpiChanged += (_, _) => SizeCodeBox();
        Shown += async (_, _) => { SizeCodeBox(); await SearchAsync(); _code.Focus(); };
        FormClosed += (_, _) => { try { _cts?.Cancel(); } catch { } };
    }

    /// <summary>0.9.1: size the 6-digit pairing code box from its rendered font + DPI so all 6 digits stay visible even at 300% Windows scaling.</summary>
    private void SizeCodeBox()
    {
        double dpi = DeviceDpi > 0 ? DeviceDpi / 96.0 : 1.0;
        int measured = TextRenderer.MeasureText("88888888", _code.Font).Width + (int)Math.Ceiling(24 * dpi);
        int scaled = (int)Math.Ceiling(U(220) * dpi);
        _code.Width = Math.Max(measured, scaled);
    }

    private async Task SearchAsync()
    {
        _cts?.Cancel(); _cts = new CancellationTokenSource(); var ct = _cts.Token;
        _again.Enabled = false; _status.Text = "Looking for WavWiz on your network..."; _msg.Text = ""; _list.Items.Clear(); _found.Clear();
        try
        {
            var r = await ServerFinder.FindAsync(TimeSpan.FromSeconds(7), new ServerFinder.Options(WantedId: string.IsNullOrEmpty(_s.ServerId) ? null : _s.ServerId), ct);
            if (ct.IsCancellationRequested || IsDisposed) return;
            _found.AddRange(r);
            foreach (var b in r) _list.Items.Add($"WavWiz on {b.Name}   ({b.Host})");
            if (!string.IsNullOrWhiteSpace(_s.ServerHost) && !r.Any(b => b.Host == _s.ServerHost)) { _list.Items.Add($"Last used: {_s.ServerHost}"); _found.Add(null!); }
            if (_list.Items.Count > 0) _list.SelectedIndex = Math.Max(0, _found.FindIndex(b => b != null && b.Id == _s.ServerId));
            _status.Text = r.Count == 0 ? "No WavWiz server answered. Is the server PC on and on the same home network? Press Search again, or type its address below." : r.Count == 1 ? "Found your WavWiz server." : $"Found {r.Count} WavWiz servers. Pick yours.";
            if (r.Count == 0) { _host.Visible = _hostHint.Visible = true; }
        }
        catch (OperationCanceledException) { }
        catch (Exception e) { _status.Text = "Searching did not work (" + e.Message + "). Type the server's address below."; _host.Visible = _hostHint.Visible = true; }
        finally { if (!IsDisposed) _again.Enabled = true; }
    }

    private void TryAccept()
    {
        _msg.Text = "";
        string? host = null; ServerBeacon? beacon = null; int? port = null;
        if (_host.Visible && _host.Text.Trim().Length > 0)
        {
            host = PairingClient.NormalizeHost(_host.Text, out port);
            if (host == null) { _msg.Text = "That address does not look right. Use something like 192.168.1.10."; return; }
        }
        else if (_list.SelectedIndex >= 0)
        {
            beacon = _found[_list.SelectedIndex]; host = beacon?.Host ?? _s.ServerHost;
            if (string.IsNullOrEmpty(host)) { _msg.Text = "That server did not tell us its address. Type it below."; _host.Visible = _hostHint.Visible = true; return; }
        }
        else { _msg.Text = "Pick your WavWiz server from the list, or type its address."; return; }
        if (!_serverIsHere && Code != null && Code.Length != 6) { _msg.Text = "The pairing code has 6 digits (or leave it empty to ask for approval)."; _code.Focus(); return; }   // 0.6.9 #15: empty = ask for approval
        Host = host; Beacon = beacon; ManualPort = port; DialogResult = DialogResult.OK; Close();
    }
}

/// <summary>The web UI inside the app (WebView2). Falls back to the default browser if the WebView2 runtime is not installed.
/// 0.0.8 ("Open player" showed a blank gray window on the server PC): the window is dark from the first frame, loads the same address as the desktop shortcut,
/// never silently cancels a navigation, and shows a readable page with "Try again" / "Open in my browser" when the page cannot load, the WebView2 engine
/// cannot start in time, or its browser/renderer process dies (all of these used to leave only the gray form background).</summary>
/// <summary>
/// 0.6.9 #15: "Waiting for approval" - the PC has asked the WavWiz administrator to let it join (the request is on every admin screen at once).
/// Shows the 4-digit code the admin's card shows, polls every 2 s (network trouble: 2/4/8/16/30 s), and closes with OK once approved.
/// Nothing is granted on this side: the server only hands out tokens after an administrator pressed Approve.
/// </summary>
public sealed class ApprovalForm : Form
{
    private readonly Label _code = new() { AutoSize = true, Text = "····" };
    private readonly Label _status = new() { AutoSize = true, Text = "Asking WavWiz for permission..." };
    private readonly PlayerSettings _s; private readonly CancellationTokenSource _cts = new();
    public PairResult? Result { get; private set; }
    public string? Problem { get; private set; }
    /// <summary>True when the person chose "Use a pairing code instead".</summary>
    public bool WantsCode { get; private set; }

    public ApprovalForm(PlayerSettings s)
    {
        _s = s; var k = UiScale.ExtraFactor(s.UiScale); int U(int px) => (int)Math.Round(px * k);
        AutoScaleDimensions = new SizeF(96F, 96F); AutoScaleMode = AutoScaleMode.Dpi;
        Text = $"Waiting for approval - {WavWizInfo.DisplayName}"; FormBorderStyle = FormBorderStyle.FixedDialog; MaximizeBox = MinimizeBox = false; StartPosition = FormStartPosition.CenterScreen;
        AutoSize = true; AutoSizeMode = AutoSizeMode.GrowAndShrink; Padding = new Padding(U(16));
        try { using var st = typeof(ApprovalForm).Assembly.GetManifestResourceStream("wavwiz.ico"); if (st != null) Icon = new Icon(st); } catch { }
        _code.Font = new Font(SystemFonts.MessageBoxFont!.FontFamily, 28f * (float)k, FontStyle.Bold); _status.MaximumSize = new Size(U(420), 0);
        var t = new FlowLayoutPanel { AutoSize = true, FlowDirection = FlowDirection.TopDown, WrapContents = false };
        t.Controls.Add(new Label { Text = $"Asking {(string.IsNullOrEmpty(s.ServerName) ? s.ServerHost : s.ServerName)} to let \"{s.Name}\" join", AutoSize = true, MaximumSize = new Size(U(420), 0), Font = new Font(SystemFonts.MessageBoxFont!, FontStyle.Bold) });
        t.Controls.Add(new Label { Text = "On any phone or PC signed in to WavWiz as administrator, a card appears. Check that it shows this code, then press Approve:", AutoSize = true, MaximumSize = new Size(U(420), 0), Margin = new Padding(3, U(8), 3, 0) });
        t.Controls.Add(_code); t.Controls.Add(_status);
        var code = new Button { Text = "Use a pairing code instead", AutoSize = true }; var cancel = new Button { Text = "Cancel", DialogResult = DialogResult.Cancel, AutoSize = true };
        code.Click += (_, _) => { WantsCode = true; DialogResult = DialogResult.Cancel; Close(); };
        var fl = new FlowLayoutPanel { AutoSize = true, FlowDirection = FlowDirection.RightToLeft, Width = U(420) }; fl.Controls.Add(cancel); fl.Controls.Add(code); t.Controls.Add(fl);
        Controls.Add(t); CancelButton = cancel;
        Shown += async (_, _) => await RunAsync();
        FormClosed += (_, _) => { try { _cts.Cancel(); } catch { } };
    }

    private async Task RunAsync()
    {
        var ct = _cts.Token; int offline = 0;
        try
        {
            while (!ct.IsCancellationRequested)
            {
                var req = await PairingClient.RequestApprovalAsync(_s.ServerHost, _s.HttpPort, _s.PlayerId, _s.Name, Environment.MachineName, ct);
                if (req.Id == null)
                {
                    if (!req.Retryable) { Problem = req.Error; DialogResult = DialogResult.Abort; Close(); return; }
                    _status.Text = "Waiting for the WavWiz server..."; await Task.Delay(ServerWait.Delay(++offline), ct); continue;
                }
                offline = 0; _code.Text = req.Match ?? "····"; _status.Text = "Waiting for the administrator to approve...";
                while (!ct.IsCancellationRequested)
                {
                    await Task.Delay(offline == 0 ? TimeSpan.FromSeconds(2) : ServerWait.Delay(offline), ct);
                    var a = await PairingClient.PollApprovalAsync(_s.ServerHost, _s.HttpPort, req.Id, req.Secret ?? "", ct);
                    if (a.Status == "offline") { offline++; _status.Text = "Waiting for the WavWiz server..."; continue; }
                    offline = 0;
                    if (a.Status == "approved") { Result = a.Result; DialogResult = DialogResult.OK; Close(); return; }
                    if (a.Status == "denied") { Problem = "The administrator did not approve this PC. Ask them, then press Connect again - or type a pairing code."; DialogResult = DialogResult.Abort; Close(); return; }
                    if (a.Status == "expired") { _status.Text = "The request timed out. Asking again..."; break; }
                    _status.Text = "Waiting for the administrator to approve...";
                }
            }
        }
        catch (OperationCanceledException) { }
    }
}

public sealed class WebUiForm : Form
{
    private static readonly Color Dark = Color.FromArgb(11, 13, 18);
    private WebView2 _web = NewWebView(); private readonly PlayerSettings _set; private string _url = "";
    private static WebView2 NewWebView() => new() { Dock = DockStyle.Fill, DefaultBackgroundColor = Color.FromArgb(11, 13, 18) };
    private bool _initRunning; private int _initFails; private Panel? _failPanel;
    private FormBorderStyle _prevBorder; private FormWindowState _prevState; private bool _full; private bool _loadedOnce; private int _retries;
    private readonly System.Windows.Forms.Timer _watch = new() { Interval = 20000 };
    private readonly System.Windows.Forms.Timer _again = new();   // 0.6.9 #14: next try while the server is not answering yet
    private int _waitTry;
    private readonly bool _chrome;   // 0.6.8-#16: themed in-page title bar (caption strip removed, frame styles kept for Snap / resize)

    public WebUiForm(PlayerSettings s)
    {
        _set = s; _chrome = s.CustomTitleBar; Text = WavWizInfo.DisplayName; StartPosition = FormStartPosition.Manual; BackColor = Dark;
        AutoScaleDimensions = new SizeF(96F, 96F); AutoScaleMode = AutoScaleMode.Dpi;
        try { using var st = typeof(WebUiForm).Assembly.GetManifestResourceStream("wavwiz.ico"); if (st != null) Icon = new Icon(st); } catch { }
        Controls.Add(_web);
        // size = a 1280x820 (96 dpi) design scaled for THIS monitor, never larger than its work area (a 4K TV at 250 % is only 1536x864 CSS pixels)
        Load += async (_, _) => { FitToScreen(); await InitAsync(); };
        DpiChanged += (_, _) => { ApplyZoom(); SyncWebView(); };
        // 0.3.2 F14: snapped / maximized / restored / moved across monitors -> re-lay out the WebView2 so it never goes black
        Resize += (_, _) => { SyncWebView(); PostWinState(); }; Move += (_, _) => SyncWebView(); ResizeEnd += (_, _) => SyncWebView();
        _watch.Tick += (_, _) => { _watch.Stop(); if (!_loadedOnce) WaitForServer(); };   // 0.6.9 #14: wait (with backoff) instead of giving up
        _again.Tick += (_, _) => { _again.Stop(); if (IsDisposed || _loadedOnce) return; try { _watch.Start(); _web.CoreWebView2?.Navigate(_url); } catch { } };
        FormClosed += (_, _) => { _watch.Dispose(); _again.Dispose(); };
    }

    /// <summary>The address this window loads (server PC: the desktop shortcut's address from first-run-url.txt).</summary>
    public static string UiAddress(PlayerSettings s)
    {
        string? fr = null; bool here = false;
        try { here = !string.IsNullOrWhiteSpace(s.ServerHost) && PairingClient.IsThisMachine(s.ServerHost); } catch { }
        try { var p = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), WavWiz.Core.WavWizInfo.AppId, "first-run-url.txt"); if (File.Exists(p)) fr = File.ReadAllText(p); } catch { }
        var u = UiUrl.Resolve(s.ServerHost, s.HttpPort, here, fr);
        return u.Length == 0 ? u : UiUrl.WithRemote(u, false);   // 0.3.2 F3: Remote mode is gone; ?remote=0 also clears a remembered 0.3.x choice in the page
    }

    /// <summary>0.7.2 t2167u: ONE environment recipe for every WebView2 on the shared "webview" folder (main window and mini player must match, or the
    /// second one fails to start): the plain-http server origin counts as secure, so the page may ask for the microphone (Announce).</summary>
    internal static Task<CoreWebView2Environment> CreateEnv(PlayerSettings s)
    {
        var args = UiUrl.SecureOriginArgs(UiAddress(s));
        var opts = new CoreWebView2EnvironmentOptions { AdditionalBrowserArguments = args ?? "" };
        return CoreWebView2Environment.CreateAsync(null, Path.Combine(PlayerSettings.Dir, "webview"), opts);
    }
    /// <summary>0.7.2 t2167u: the microphone is allowed without a prompt for our own server origin only; every other request keeps WebView2's default.</summary>
    internal static void AllowMic(CoreWebView2 cw, string baseUrl) =>
        cw.PermissionRequested += (_, e) => { try { if (e.PermissionKind == CoreWebView2PermissionKind.Microphone && UiUrl.MicAllowed(baseUrl, e.Uri)) e.State = CoreWebView2PermissionState.Allow; } catch { } };
    /// <summary>0.7.2 t2166u: Alt+Left goes back when the window is somehow off the app page (app pages keep their own keys, e.g. the Jukebox kiosk lock).</summary>
    protected override bool ProcessCmdKey(ref Message msg, Keys keyData)
    {
        var cw = _web.CoreWebView2;
        if (keyData == (Keys.Alt | Keys.Left) && cw != null && !UiUrl.IsAppPage(_url, cw.Source)) { try { if (cw.CanGoBack) cw.GoBack(); else cw.Navigate(_url); } catch { } return true; }
        return base.ProcessCmdKey(ref msg, keyData);
    }
    public static void OpenInBrowser(string url) { try { if (url.Length > 0) System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(url) { UseShellExecute = true }); } catch { } }

    private void FitToScreen()
    {
        var wa = Screen.FromPoint(Cursor.Position).WorkingArea; var (w, h) = UiScale.FitWindow(1280, 820, DeviceDpi / 96.0, wa.Width, wa.Height);
        Size = new Size(w, h); Location = new Point(wa.Left + (wa.Width - w) / 2, wa.Top + (wa.Height - h) / 2);
    }

    /// <summary>0.2.5: a screen to open once the page has loaded ("calibrate" = Calibrate speakers), as the address's #fragment.</summary>
    [System.ComponentModel.DesignerSerializationVisibility(System.ComponentModel.DesignerSerializationVisibility.Hidden)]
    public string? StartScreen { get; set; }
    /// <summary>0.3.2 F3: the page asked for the mini player.</summary>
    public event Action<bool>? MiniRequested;   // true = toggle (Alt+M): close the mini player when it is open
    /// <summary>0.3.5 J15: the page reports whether Jukebox is running (tray shows Start or Stop Jukebox...).</summary>
    public event Action<bool>? JukeboxState;
    /// <summary>0.3.0 §2: reload at a new address (remote mode on/off).</summary>
    public void Navigate(string url) { try { _url = url; if (_web.CoreWebView2 != null && url.Length > 0) _web.CoreWebView2.Navigate(url); } catch { } }

    internal static void ShowOsd(string json)
    {
        try { using var d = System.Text.Json.JsonDocument.Parse(json); var r = d.RootElement; string? G(string n) => r.TryGetProperty(n, out var v) ? v.GetString() : null; OsdForm.Flash(G("text") ?? "", G("bg"), G("ink"), G("line")); } catch { }
    }
    /// <summary>0.3.8 L45: a global media key arrived (the page runs the action and answers with an on-screen indicator).</summary>
    public void PostMedia(string key) { try { _web.CoreWebView2?.PostWebMessageAsJson(System.Text.Json.JsonSerializer.Serialize(new { cmd = "media", key })); } catch { } }
    public void OpenScreen(string screen)
    {
        try
        {
            // 0.3.5 J15: Start / Stop Jukebox from the tray only change the page's #hash (no reload, the page asks the usual questions)
            if (_web.CoreWebView2 != null && screen.StartsWith("jukebox", StringComparison.Ordinal)) { _ = _web.CoreWebView2.ExecuteScriptAsync("location.hash='" + (screen == "jukebox-stop" ? "jukebox-stop" : "jukebox") + "'"); return; }
            if (_web.CoreWebView2 != null && _url.Length > 0) _web.CoreWebView2.Navigate(UiUrl.WithScreen(_url, screen)); else StartScreen = screen;
        }
        catch { }
    }

    /// <summary>Applies the UI-size setting to the page (WebView2 draws at the monitor scale by itself; this is the extra zoom).</summary>
    public void ApplyZoom() { try { if (_web.CoreWebView2 != null) _web.ZoomFactor = UiScale.WebZoom(_set.UiScale); } catch { } }

    /// <summary>0.3.2 F10: the first run after a version change empties the WebView2 HTTP cache (0.3.0 cached scrambled covers for 7 days).
    /// Cookies / sign-in and local storage (theme, panels) are kept.</summary>
    internal static bool VersionChanged(string folder, string version)
    {
        var marker = Path.Combine(folder, "wavwiz-cache.version");
        try { if (File.Exists(marker) && File.ReadAllText(marker).Trim() == version) return false; } catch { }
        return true;
    }
    private static async Task ClearCacheOnVersionChange(CoreWebView2 cw, string folder)
    {
        if (!VersionChanged(folder, WavWizInfo.Version)) return;
        try
        {
            await cw.Profile.ClearBrowsingDataAsync(CoreWebView2BrowsingDataKinds.DiskCache | CoreWebView2BrowsingDataKinds.CacheStorage | CoreWebView2BrowsingDataKinds.ServiceWorkers);
            Directory.CreateDirectory(folder); File.WriteAllText(Path.Combine(folder, "wavwiz-cache.version"), WavWizInfo.Version);
        }
        catch { }
    }

    private async Task InitAsync()
    {
        if (_initRunning || IsDisposed) return;
        _initRunning = true;
        _url = UiAddress(_set);
        if (_url.Length == 0) { _initRunning = false; ShowProblem("No WavWiz server is set up yet.", "Right-click the tray icon and choose 'Server & pairing...'."); return; }
        _watch.Start();
        try
        {
            var folder = Path.Combine(PlayerSettings.Dir, "webview");
            var env = await CreateEnv(_set);
            await _web.EnsureCoreWebView2Async(env);
            var cw = _web.CoreWebView2;
            AllowMic(cw, _url);
            cw.Settings.UserAgent = cw.Settings.UserAgent + " WavWizPlayer/" + WavWizInfo.Version + (_chrome ? " " + TitleBar.UaToken : "");      // the server never redirects this app to https (0.0.1 bug)
            cw.Settings.IsNonClientRegionSupportEnabled = _chrome;   // 0.6.8-#16: app-region: drag on the page's title bar = a real caption (WebView2 1.0.2420+)
            cw.Settings.IsStatusBarEnabled = false;
            // Premium 0.1.0: no Windows / browser right-click menu; only the app's own right-click menus. Clipboard keys still work in text fields.
            cw.Settings.AreDefaultContextMenusEnabled = false;
#if !DEBUG
            cw.Settings.AreDevToolsEnabled = false;   // no Inspect / DevTools in release builds
#endif
            // 0.8.0: Windows / PerMonitorV2 already sizes the page in CSS px (a 4K TV at 200 % is 1920 CSS px).
            // Ctrl+wheel or a persisted WebView2 ZoomFactor would shrink innerWidth (1920÷2 = 960) and would
            // flip a maximized TV into the half-snap phonelook and disable Roomy. Display size is html --z, not this zoom.
            cw.Settings.IsZoomControlEnabled = false; cw.Settings.IsPinchZoomEnabled = false;
            cw.NewWindowRequested += (_, e) => { e.Handled = true; if (!UiUrl.IsInternal(_url, e.Uri) || UiUrl.IsBigScreen(e.Uri)) OpenInBrowser(e.Uri); };   // 0.1.8: Jukebox > Open big screen (/jukebox.html?...&tv=1) opens in its own window (the default browser)
            cw.NavigationStarting += (_, e) =>
            {
                if (e.Uri.StartsWith("wavwiz-browser:", StringComparison.OrdinalIgnoreCase)) { e.Cancel = true; OpenInBrowser(_url); return; }
                if (!UiUrl.IsAppPage(_url, e.Uri)) { e.Cancel = true; OpenInBrowser(e.Uri); }   // 0.7.2 t2166u: /tls/... and the https port open in the system browser
            };
            cw.NavigationCompleted += (_, e) =>
            {
                if (e.IsSuccess && !UiUrl.IsAppPage(_url, cw.Source)) { BeginInvoke(() => { try { cw.Navigate(_url); } catch { } }); return; }   // 0.7.2 t2166u: never stranded off the app
                if (e.IsSuccess) { BeginInvoke(ApplyZoom); if (!_waiting) { _loadedOnce = true; _retries = 0; _waitTry = 0; _watch.Stop(); } _waiting = false; return; }   // re-assert Auto zoom after a navigate (the profile must not restore a 200 % page zoom)
                if (e.WebErrorStatus == CoreWebView2WebErrorStatus.OperationCanceled) return;           // our own cancel / a reload
                _watch.Stop();
                if (!_loadedOnce && ServerWait.ShouldWait(e.WebErrorStatus.ToString())) { WaitForServer(); return; }   // 0.6.9 #14: not up yet (reboot) - wait and retry
                ShowProblem("WavWiz could not be reached.", $"{_url} answered: {e.WebErrorStatus}. Is the WavWiz server running on that PC?");
            };
            cw.ProcessFailed += (_, e) =>
            {
                // the page's renderer or the GPU process died (graphics driver reset): reload once or twice, then explain instead of leaving a gray window
                if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited) { BeginInvoke(() => { _ = RecoverEmbeddedViewAsync("The embedded browser process ended."); }); return; }
                if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.GpuProcessExited) { BeginInvoke(SyncWebView); return; }   // 0.3.2 F14: WebView2 restarts its GPU process; re-lay out the surface
                if (_retries++ < 2) { try { BeginInvoke(() => cw.Navigate(_url)); } catch { } }
                else BeginInvoke(() => ShowProblem("The WavWiz window stopped drawing.", "The page's display process ended (" + e.ProcessFailedKind + ")."));
            };
            cw.DocumentTitleChanged += (_, _) => Text = $"{cw.DocumentTitle} - {WavWizInfo.DisplayName}";
            cw.WebMessageReceived += (_, e) => { try { var j = e.WebMessageAsJson; if (UiUrl.IsMicSettingsMessage(j)) { OpenInBrowser(UiUrl.MicSettingsUri); return; } if (UiUrl.NetSettingsUriOf(j) is { } nu) { OpenInBrowser(nu); return; }   /* F273 */ var wa = TitleBar.Parse(j); if (wa != TitleBar.Act.None) { WinAct(wa); return; } if (FolderPick.Parse(j) is { } fp) { BeginInvoke(() => PickFolder(cw, fp)); return; } if (j.Contains("\"mini\"")) MiniRequested?.Invoke(j.Contains("\"toggle\"")); else if (j.Contains("\"jukebox\"")) JukeboxState?.Invoke(j.Contains("\"running\":true")); else if (j.Contains("\"osd\"")) ShowOsd(j); else if (j.Contains("\"setup-done\"")) _ = WindowSessionKeeper.EnsureAsync(new DpapiSecretStore(), _set.ServerHost, _set.HttpPort); } catch { } };   // 0.3.2 F3: Devices > Mini player; 0.3.5 J15: Jukebox on/off for the tray
            cw.ContainsFullScreenElementChanged += (_, _) => SetFull(cw.ContainsFullScreenElement);       // visualizer full screen
            ApplyZoom();
            await ClearCacheOnVersionChange(cw, folder);
            await EnsureWindowSession(cw);
            cw.Navigate(StartScreen != null ? UiUrl.WithScreen(_url, StartScreen) : _url);
            _initFails = 0; HideFailPanel();
        }
        catch (Exception ex)
        {
            _watch.Stop();
            LogWindow("player window could not start its embedded view: " + ex);
            await RecoverEmbeddedViewAsync(ex.GetType().Name + ": " + ex.Message);
        }
        finally { _initRunning = false; }
    }

    /// <summary>
    /// 0.6.9 #15: the window's own sign-in. When the administrator approved this PC (or a pairing code was typed) the server also gave a normal
    /// paired Control session for the window ("&lt;name&gt; (Player window)" in Settings > Devices > Paired devices &amp; tokens). It is stored with DPAPI next to the Player token and
    /// put into the window's cookie jar when the window has no WavWiz session of its own. 0.7.1 t2072: the server PC's own Player asks for it with its
    /// Player token when it has none (WindowSessionKeeper), and at the first window of a run a different cookie (an admin sign-in from first-run setup)
    /// is replaced, so the next launch opens as the normal Control session; an admin sign-in during this run stays until the Player restarts.
    /// The Player (audio) token is never used for the page and can never be elevated.
    /// </summary>
    private static bool _windowSessionChecked;   // 0.7.1 t2072: first window of this Player run
    private async Task EnsureWindowSession(CoreWebView2 cw)
    {
        try
        {
            if (_url.Length == 0) return;
            bool first = !_windowSessionChecked; _windowSessionChecked = true;   // any window of this run counts (setup done in it: reopening keeps that sign-in)
            // 0.7.1 t2072: an already-paired Player on the server PC without one asks for it now (fresh install: it paired before setup; or paired before 0.7.1)
            var ui = await WindowSessionKeeper.EnsureAsync(new DpapiSecretStore(), _set.ServerHost, _set.HttpPort); if (string.IsNullOrEmpty(ui)) return;
            var u = new Uri(_url);
            var have = (await cw.CookieManager.GetCookiesAsync(u.GetLeftPart(UriPartial.Authority) + "/")).FirstOrDefault(c => c.Name == WavWiz.Core.WavWizInfo.SessionCookie)?.Value;
            var step = PairingClient.WindowCookieStep(ui, have, first);
            if (step == WindowCookieAction.None) return;   // replace: an admin sign-in left from setup becomes the Control session
            if (step == WindowCookieAction.Replace && have != null) { var h0 = u.Host; var p0 = u.Port; _ = Task.Run(() => PairingClient.SignOutSessionAsync(h0, p0, have)); }
            var c = cw.CookieManager.CreateCookie(WavWiz.Core.WavWizInfo.SessionCookie, ui, u.Host, "/");
            c.IsHttpOnly = true; c.SameSite = CoreWebView2CookieSameSiteKind.Strict; c.IsSecure = u.Scheme == Uri.UriSchemeHttps; c.Expires = DateTime.Now.AddDays(365);
            cw.CookieManager.AddOrUpdateCookie(c);
        }
        catch { }
    }

    /// <summary>0.6.9 #6: Settings > Library > Music folders "Browse..." - the Windows folder dialog (the page only offers it on the server PC).</summary>
    private void PickFolder(CoreWebView2 cw, FolderPick.Request r)
    {
        string? path = null;
        try
        {
            using var d = new FolderBrowserDialog { Description = r.Title, UseDescriptionForTitle = true, ShowNewFolderButton = false };
            if (r.Initial != null && Directory.Exists(r.Initial)) d.InitialDirectory = r.Initial;
            if (d.ShowDialog(this) == DialogResult.OK) path = d.SelectedPath;
        }
        catch { }
        try { cw.PostWebMessageAsJson(FolderPick.Answer(r.Id, path)); } catch { }
    }

    private bool _waiting;   // the next successful NavigationCompleted is our own waiting page, not WavWiz
    /// <summary>0.6.9 #14: "Waiting for the WavWiz server…" and the next try after a growing pause (2, 4, 8, 16, then every 30 s; never gives up).</summary>
    private void WaitForServer()
    {
        if (IsDisposed || _loadedOnce) return;
        var cw = _web.CoreWebView2; if (cw == null) return;
        _waitTry++; var next = ServerWait.Delay(_waitTry);
        _waiting = true;
        try { cw.NavigateToString(ServerWait.Page(_url, _waitTry, next, _set.ServerName)); } catch { }
        _again.Stop(); _again.Interval = (int)next.TotalMilliseconds; _again.Start();
    }


    private static void LogWindow(string m)
    {
        try { var dir = Path.Combine(PlayerSettings.Dir, "logs"); Directory.CreateDirectory(dir); File.AppendAllText(Path.Combine(dir, "player.log"), $"{DateTimeOffset.Now:yyyy-MM-dd HH:mm:ss} {m}\n"); } catch { }
    }

    /// <summary>The embedded view failed to start, or its browser process ended. Keep this window, rebuild the view and try again.
    /// The browser is opened only when the person chooses it (tray "Open in my web browser", or the link on the message in this window).</summary>
    private async Task RecoverEmbeddedViewAsync(string why)
    {
        if (IsDisposed) return;
        if (_initFails < 4)
        {
            _initFails++;
            LogWindow($"player window: keeping the window and trying the embedded view again ({_initFails}/4): {why}");
            ShowNativeMessage("Starting the WavWiz window…", "The player window is trying again. It will not open your web browser by itself.", retry: false);
            try { await Task.Delay(600 * _initFails); } catch { }
            if (IsDisposed) return;
            RecreateWebView();
            _initRunning = false;
            await InitAsync();
            return;
        }
        LogWindow("player window: the embedded view still could not start; the window stays open: " + why);
        ShowNativeMessage("The WavWiz window could not start.", "The player window is still open. Press Try again, or open WavWiz in your web browser if you want to.", retry: true);
    }

    private void RecreateWebView()
    {
        try { Controls.Remove(_web); _web.Dispose(); } catch { }
        _web = NewWebView();
        Controls.Add(_web);
        _web.SendToBack();
        if (_failPanel is { IsDisposed: false }) _failPanel.BringToFront();
    }

    private void HideFailPanel()
    {
        if (_failPanel is { IsDisposed: false }) _failPanel.Visible = false;
    }

    private void ShowNativeMessage(string title, string detail, bool retry)
    {
        if (IsDisposed) return;
        if (_failPanel == null || _failPanel.IsDisposed)
        {
            _failPanel = new Panel { Dock = DockStyle.Fill, BackColor = Dark };
            Controls.Add(_failPanel);
        }
        _failPanel.Controls.Clear();
        var box = new FlowLayoutPanel { AutoSize = true, FlowDirection = FlowDirection.TopDown, WrapContents = false, BackColor = Dark, Padding = new Padding(24) };
        box.Controls.Add(new Label { Text = title, AutoSize = true, ForeColor = Color.FromArgb(232, 234, 240), Font = new Font("Segoe UI", 14f, FontStyle.Bold), MaximumSize = new Size(520, 0) });
        box.Controls.Add(new Label { Text = detail, AutoSize = true, ForeColor = Color.FromArgb(232, 234, 240), Font = new Font("Segoe UI", 10f), MaximumSize = new Size(520, 0), Margin = new Padding(3, 10, 3, 10) });
        if (retry)
        {
            var again = new Button { Text = "Try again", AutoSize = true, FlatStyle = FlatStyle.Flat, ForeColor = Color.FromArgb(232, 234, 240), BackColor = Dark };
            again.FlatAppearance.BorderColor = Color.FromArgb(255, 60, 0);
            again.Click += async (_, _) => { _initFails = 0; HideFailPanel(); RecreateWebView(); await InitAsync(); };
            var browser = new LinkLabel { Text = "Open in my browser", AutoSize = true, LinkColor = Color.FromArgb(255, 60, 0), ActiveLinkColor = Color.FromArgb(255, 120, 60), Margin = new Padding(3, 12, 3, 3) };
            browser.Click += (_, _) => OpenInBrowser(_url);
            box.Controls.Add(again);
            box.Controls.Add(browser);
        }
        _failPanel.Controls.Add(box);
        _failPanel.Visible = true;
        _failPanel.BringToFront();
        void Place() { box.Left = Math.Max(12, (_failPanel.ClientSize.Width - box.Width) / 2); box.Top = Math.Max(12, (_failPanel.ClientSize.Height - box.Height) / 2); }
        _failPanel.Resize -= FailPanelResize; _failPanel.Resize += FailPanelResize;
        Place();
    }
    private void FailPanelResize(object? sender, EventArgs e)
    {
        if (_failPanel == null || _failPanel.Controls.Count == 0) return;
        var box = _failPanel.Controls[0];
        box.Left = Math.Max(12, (_failPanel.ClientSize.Width - box.Width) / 2);
        box.Top = Math.Max(12, (_failPanel.ClientSize.Height - box.Height) / 2);
    }

    /// <summary>A plain, readable page inside the window (never a gray void) with Try again / Open in my browser.</summary>
    private void ShowProblem(string title, string detail)
    {
        if (IsDisposed) return;
        var cw = _web.CoreWebView2;
        if (cw == null) { ShowNativeMessage(title, detail, retry: true); return; }   // keep this window; the browser opens only if the person chooses the link
        string E(string x) => System.Net.WebUtility.HtmlEncode(x);
        var html = "<!doctype html><html><head><meta charset='utf-8'><style>body{background:#0b0d12;color:#e8eaf0;font:15px Segoe UI,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0}"
            + "div{max-width:520px;border:1px solid #2a2f3a;padding:24px;border-radius:4px;background:#121620}a{display:inline-block;margin:14px 10px 0 0;padding:8px 14px;border:1px solid #FF3C00;color:#e8eaf0;text-decoration:none;border-radius:3px}</style></head>"
            + $"<body><div><h2>{E(title)}</h2><p>{E(detail)}</p><a href='{E(_url)}'>Try again</a><a href='wavwiz-browser:'>Open in my browser</a></div></body></html>";
        try { cw.NavigateToString(html); } catch { }
    }

    protected override void WndProc(ref Message m)
    {
        // 0.6.8-#16: drop only the caption strip (the page draws the bar); left / right / bottom frame, shadow and Snap stay Windows'
        if (_chrome && !_full && m.Msg == WM_NCCALCSIZE && m.WParam != IntPtr.Zero && FormBorderStyle != FormBorderStyle.None)
        {
            var before = System.Runtime.InteropServices.Marshal.PtrToStructure<RECT>(m.LParam);
            base.WndProc(ref m);
            var after = System.Runtime.InteropServices.Marshal.PtrToStructure<RECT>(m.LParam);
            // Do not use WindowState: on restore, this message carries the restored rect while WindowState can still
            // report Maximized, which left a padded accent-colored non-client strip at the top until the next resize.
            // Maximized / top-snapped windows hang the frame off the work-area edge; that geometry is the real signal.
            int ww = Math.Max(1, before.Right - before.Left), wh = Math.Max(1, before.Bottom - before.Top);
            int workTop = Screen.FromRectangle(new Rectangle(before.Left, before.Top, ww, wh)).WorkingArea.Top;
            after.Top = TitleBar.ClientTop(before.Top, workTop, MetricForWindow(SM_CYFRAME), MetricForWindow(SM_CXPADDEDBORDER));   // 0.6.9 #18: this window's monitor DPI
            System.Runtime.InteropServices.Marshal.StructureToPtr(after, m.LParam, false);
            m.Result = IntPtr.Zero; return;
        }
        base.WndProc(ref m);
        if (WebViewSync.Needs(m.Msg)) SyncWebView();
    }
    private const int WM_NCCALCSIZE = 0x0083, SM_CYFRAME = 33, SM_CXPADDEDBORDER = 92;
    private const uint SWP_NOSIZE = 0x0001, SWP_NOMOVE = 0x0002, SWP_NOZORDER = 0x0004, SWP_FRAMECHANGED = 0x0020;
    [System.Runtime.InteropServices.StructLayout(System.Runtime.InteropServices.LayoutKind.Sequential)] private struct RECT { public int Left, Top, Right, Bottom; }
    [System.Runtime.InteropServices.DllImport("user32.dll")] private static extern int GetSystemMetrics(int index);
    // 0.6.9 #18: GetSystemMetrics answers for the SYSTEM DPI; this PerMonitorV2 window on a 200 % monitor (or after moving between monitors) needs
    // the frame size at its own DPI, else the maximized client top is off and the page's title bar is clipped. Windows 10 1607+; older -> fallback.
    [System.Runtime.InteropServices.DllImport("user32.dll")] private static extern int GetSystemMetricsForDpi(int index, uint dpi);
    [System.Runtime.InteropServices.DllImport("user32.dll")] private static extern uint GetDpiForWindow(IntPtr hWnd);
    private int MetricForWindow(int index)
    {
        try { var dpi = GetDpiForWindow(Handle); if (dpi > 0) return GetSystemMetricsForDpi(index, dpi); }
        catch (EntryPointNotFoundException) { }
        return GetSystemMetrics(index);
    }
    [System.Runtime.InteropServices.DllImport("user32.dll")] private static extern bool SetWindowPos(IntPtr hWnd, IntPtr after, int x, int y, int cx, int cy, uint flags);
    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        if (_chrome) { try { SetWindowPos(Handle, IntPtr.Zero, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_FRAMECHANGED); } catch { } }   // re-run WM_NCCALCSIZE now
    }
    /// <summary>0.6.8-#16: the page's window buttons.</summary>
    private void WinAct(TitleBar.Act a)
    {
        switch (a)
        {
            case TitleBar.Act.Minimize: WindowState = FormWindowState.Minimized; break;
            case TitleBar.Act.MaximizeRestore: WindowState = WindowState == FormWindowState.Maximized ? FormWindowState.Normal : FormWindowState.Maximized; break;
            case TitleBar.Act.Close: Close(); break;
            case TitleBar.Act.Ready: PostWinState(); break;
        }
    }
    private void PostWinState() { if (!_chrome) return; try { _web.CoreWebView2?.PostWebMessageAsJson(TitleBar.StateJson(WindowState == FormWindowState.Maximized)); } catch { } }
    /// <summary>0.3.2 F14: bounds = the client area, then tell WebView2 its parent moved (DPI / monitor change) and repaint.</summary>
    internal void SyncWebView()
    {
        try
        {
            if (_web.IsDisposed || WindowState == FormWindowState.Minimized) return;
            if (_web.Bounds != ClientRectangle) _web.Bounds = ClientRectangle;
            NotifyParentMoved(_web);
            _web.Invalidate(); _web.Update();
        }
        catch { }
    }
    /// <summary>The WinForms control keeps its CoreWebView2Controller private; NotifyParentWindowPositionChanged lives there.</summary>
    internal static void NotifyParentMoved(WebView2 w)
    {
        try
        {
            var p = typeof(WebView2).GetProperty("CoreWebView2Controller", System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Public);
            if (p?.GetValue(w) is CoreWebView2Controller c) { c.NotifyParentWindowPositionChanged(); if (!c.IsVisible) c.IsVisible = true; }
        }
        catch { }
    }

    private void SetFull(bool on)
    {
        if (on == _full) return; _full = on;
        if (on) { _prevBorder = FormBorderStyle; _prevState = WindowState; FormBorderStyle = FormBorderStyle.None; WindowState = FormWindowState.Normal; WindowState = FormWindowState.Maximized; }
        else { FormBorderStyle = _prevBorder; WindowState = _prevState; }
    }
}

/// <summary>About WavWiz Player: version, credits, privacy in one line, and the license files. A plain visible dialog (no hidden windows).</summary>
/// <summary>0.3.2 F3 / 0.9.1 compact redesign: the mini player - a compact 540x60 glass bar with /mini.html.
/// Movable by dragging the bar, docks to left/right/top edge as a 48x50 cover tab that slides out horizontally, right-click opens the themed options menu.
/// It plays nothing itself (the Player's one speaker stream keeps playing; opening or closing it never adds or removes a stream - F2).</summary>
public sealed class MiniPlayerForm : Form
{
    private readonly WebView2 _web = new() { Dock = DockStyle.Fill, DefaultBackgroundColor = Color.FromArgb(24, 22, 34) };
    private readonly PlayerSettings _set; private readonly Action _openFull;
    private readonly System.Windows.Forms.Timer _collapseTimer = new() { Interval = 420 };
    private double _cssW = MiniPlayer.Width, _cssH = MiniPlayer.Height, _dpr;
    private MiniDock _dock;
    private bool _dockHidden;
    private int _anchorX, _anchorY;
    private bool _menuOpen;
    private int _barScreenX, _barScreenY;

    [System.Runtime.InteropServices.DllImport("user32.dll")] private static extern bool ReleaseCapture();
    [System.Runtime.InteropServices.DllImport("user32.dll")] private static extern IntPtr SendMessage(IntPtr h, int msg, IntPtr w, IntPtr l);

    public MiniPlayerForm(PlayerSettings s, Action openFull)
    {
        _set = s; _openFull = openFull; Text = "WavWiz mini player"; FormBorderStyle = FormBorderStyle.None; ShowInTaskbar = true; StartPosition = FormStartPosition.Manual;
        AutoScaleMode = AutoScaleMode.Dpi; TopMost = s.MiniPinned; Opacity = MiniPlayer.ClampOpacity(s.MiniOpacity); BackColor = Color.FromArgb(24, 22, 34);
        try { using var st = typeof(MiniPlayerForm).Assembly.GetManifestResourceStream("wavwiz.ico"); if (st != null) Icon = new Icon(st); } catch { }
        Controls.Add(_web);

        _dock = MiniPlayer.ParseDock(s.MiniDock);
        double k = DeviceDpi / 96.0;
        var wa = Screen.FromPoint(Cursor.Position).WorkingArea;
        var work = (wa.X, wa.Y, wa.Width, wa.Height);

        if (_dock != MiniDock.None)
        {
            _dockHidden = true;
            int tw = (int)Math.Round(MiniPlayer.TabWidth * k), th = (int)Math.Round(MiniPlayer.TabHeight * k);
            _anchorX = s.MiniX ?? (wa.X + (wa.Width - tw) / 2);
            _anchorY = s.MiniY ?? (wa.Y + (wa.Height - th) / 2);
            var r = MiniPlayer.DockedTabRect(work, _dock, _anchorX, _anchorY, tw, th);
            Bounds = new Rectangle(r.X, r.Y, r.W, r.H);
            ApplyTabRegion(r.W, r.H, k);
        }
        else
        {
            int w = (int)Math.Round(MiniPlayer.Width * k), h = (int)Math.Round(MiniPlayer.Height * k);
            var (x, y) = MiniPlayer.Place(work, w, h, s.MiniX, s.MiniY, Screen.AllScreens.Select(sc => (sc.WorkingArea.X, sc.WorkingArea.Y, sc.WorkingArea.Width, sc.WorkingArea.Height)));
            Bounds = new Rectangle(x, y, w, h);
            ApplyBarRegion(w, h, k);
        }

        _collapseTimer.Tick += (_, _) =>
        {
            _collapseTimer.Stop();
            if (!IsDisposed && _dock != MiniDock.None && !_dockHidden && !_menuOpen && !Bounds.Contains(Cursor.Position))
                CollapseToTab();
        };

        Load += async (_, _) => await InitAsync();
        Activated += (_, _) => { try { _web.Focus(); } catch { } };
        Deactivate += (_, _) => { if (_menuOpen) { CloseMenuLayout(notifyPage: true); } };
        DpiChanged += (_, _) => { _dpr = 0; ApplyContentSize(); };
        Move += (_, _) => WebUiForm.NotifyParentMoved(_web);
        FormClosing += (_, _) => { _collapseTimer.Stop(); _collapseTimer.Dispose(); SavePosition(); };
    }

    private double ScaleNow => MiniPlayer.ScaleFor(_dpr, DeviceDpi);
    private (int X, int Y, int W, int H) WorkArea() { var wa = Screen.FromControl(this).WorkingArea; return (wa.X, wa.Y, wa.Width, wa.Height); }
    private (int W, int H) BarPixels() => MiniPlayer.SizeFor(_cssW, _cssH, ScaleNow) ?? ((int)Math.Round(MiniPlayer.Width * ScaleNow), (int)Math.Round(MiniPlayer.Height * ScaleNow));
    private (int W, int H) TabPixels() => ((int)Math.Ceiling(MiniPlayer.TabWidth * ScaleNow), (int)Math.Ceiling(MiniPlayer.TabHeight * ScaleNow));

    private void SetRegion(Region next)
    {
        var old = Region;
        Region = next;
        old?.Dispose();
    }

    private static System.Drawing.Drawing2D.GraphicsPath RoundedRectPath(int x, int y, int w, int h, int rTL, int rTR, int rBR, int rBL)
    {
        var p = new System.Drawing.Drawing2D.GraphicsPath();
        int maxR = Math.Max(0, Math.Min(w, h) / 2);
        rTL = Math.Clamp(rTL, 0, maxR); rTR = Math.Clamp(rTR, 0, maxR); rBR = Math.Clamp(rBR, 0, maxR); rBL = Math.Clamp(rBL, 0, maxR);
        if (rTL > 0) p.AddArc(x, y, rTL * 2, rTL * 2, 180, 90); else p.AddLine(x, y, x, y);
        if (rTR > 0) p.AddArc(x + w - rTR * 2, y, rTR * 2, rTR * 2, 270, 90); else p.AddLine(x + w, y, x + w, y);
        if (rBR > 0) p.AddArc(x + w - rBR * 2, y + h - rBR * 2, rBR * 2, rBR * 2, 0, 90); else p.AddLine(x + w, y + h, x + w, y + h);
        if (rBL > 0) p.AddArc(x, y + h - rBL * 2, rBL * 2, rBL * 2, 90, 90); else p.AddLine(x, y + h, x, y + h);
        p.CloseFigure();
        return p;
    }

    private void ApplyBarRegion(int w, int h, double scale)
    {
        int r = (int)Math.Round(20 * scale);
        using var p = RoundedRectPath(0, 0, w, h, r, r, r, r);
        SetRegion(new Region(p));
    }

    private void ApplyTabRegion(int w, int h, double scale)
    {
        int r = (int)Math.Round(13 * scale);
        using var p = _dock switch
        {
            MiniDock.Left => RoundedRectPath(0, 0, w, h, 0, r, r, 0),
            MiniDock.Right => RoundedRectPath(0, 0, w, h, r, 0, 0, r),
            MiniDock.Top => RoundedRectPath(0, 0, w, h, 0, 0, r, r),
            _ => RoundedRectPath(0, 0, w, h, r, r, r, r),
        };
        SetRegion(new Region(p));
    }

    private void ApplyMenuRegion(int barX, int barY, int barW, int barH, int menuX, int menuY, int menuW, int menuH, double scale)
    {
        int r = (int)Math.Round(20 * scale);
        using var pBar = RoundedRectPath(barX, barY, barW, barH, r, r, r, r);
        using var pMenu = RoundedRectPath(menuX, menuY, menuW, menuH, r, r, r, r);
        var reg = new Region(pBar);
        reg.Union(pMenu);
        SetRegion(reg);
    }

    private void ApplyContentSize()
    {
        if (IsDisposed || _menuOpen) return;
        double scale = ScaleNow;
        if (_dock != MiniDock.None && _dockHidden)
        {
            var (tw, th) = TabPixels();
            var r = MiniPlayer.DockedTabRect(WorkArea(), _dock, _anchorX, _anchorY, tw, th);
            MinimumSize = Size.Empty; MaximumSize = Size.Empty;
            Bounds = new Rectangle(r.X, r.Y, r.W, r.H);
            ApplyTabRegion(r.W, r.H, scale);
            WebUiForm.NotifyParentMoved(_web);
            return;
        }
        if (_cssW < 1 || _cssH < 1) return;
        var sz = MiniPlayer.SizeFor(_cssW, _cssH, scale); if (sz is not { } s2) return;
        MinimumSize = Size.Empty; MaximumSize = Size.Empty;
        if (_dock != MiniDock.None)
        {
            int gap = (int)Math.Round(MiniPlayer.DockGap * scale);
            var r = MiniPlayer.DockedBarRect(WorkArea(), _dock, _anchorX, _anchorY, s2.W, s2.H, gap);
            Bounds = new Rectangle(r.X, r.Y, r.W, r.H);
            ApplyBarRegion(r.W, r.H, scale);
            WebUiForm.NotifyParentMoved(_web);
            return;
        }
        if (ClientSize.Width != s2.W || ClientSize.Height != s2.H)
        {
            var wa = Screen.FromControl(this).WorkingArea;
            ClientSize = new Size(s2.W, s2.H);
            if (Right > wa.Right) Left = Math.Max(wa.Left, wa.Right - Width);
            if (Bottom > wa.Bottom) Top = Math.Max(wa.Top, wa.Bottom - Height);
            ApplyBarRegion(ClientSize.Width, ClientSize.Height, scale);
            WebUiForm.NotifyParentMoved(_web);
        }
    }

    private void ExpandFromTab()
    {
        if (IsDisposed || _dock == MiniDock.None || !_dockHidden) return;
        _collapseTimer.Stop();
        _dockHidden = false;
        double scale = ScaleNow;
        var (bw, bh) = BarPixels();
        int gap = (int)Math.Round(MiniPlayer.DockGap * scale);
        var r = MiniPlayer.DockedBarRect(WorkArea(), _dock, _anchorX, _anchorY, bw, bh, gap);
        Bounds = new Rectangle(r.X, r.Y, r.W, r.H);
        ApplyBarRegion(r.W, r.H, scale);
        WebUiForm.NotifyParentMoved(_web);
        Post(new { cmd = "dock", edge = MiniPlayer.DockName(_dock), hidden = false });
    }

    private void CollapseToTab()
    {
        if (IsDisposed || _dock == MiniDock.None || _dockHidden || _menuOpen) return;
        _collapseTimer.Stop();
        _dockHidden = true;
        double scale = ScaleNow;
        var (tw, th) = TabPixels();
        var r = MiniPlayer.DockedTabRect(WorkArea(), _dock, _anchorX, _anchorY, tw, th);
        Bounds = new Rectangle(r.X, r.Y, r.W, r.H);
        ApplyTabRegion(r.W, r.H, scale);
        WebUiForm.NotifyParentMoved(_web);
        Post(new { cmd = "dock", edge = MiniPlayer.DockName(_dock), hidden = true });
    }

    private void FinishDrag()
    {
        if (IsDisposed) return;
        double scale = ScaleNow;
        var work = WorkArea();
        int thresh = (int)Math.Round(MiniPlayer.DockThreshold * scale);
        var edge = MiniPlayer.DetectDock(work, Left, Top, Width, Height, thresh);
        if (edge != MiniDock.None)
        {
            _dock = edge;
            _dockHidden = false;
            var (bw, bh) = BarPixels();
            _anchorX = edge == MiniDock.Top ? Left + Width / 2 : Left;
            _anchorY = Top;
            int gap = (int)Math.Round(MiniPlayer.DockGap * scale);
            var r = MiniPlayer.DockedBarRect(work, edge, _anchorX, _anchorY, bw, bh, gap);
            Bounds = new Rectangle(r.X, r.Y, r.W, r.H);
            ApplyBarRegion(r.W, r.H, scale);
            WebUiForm.NotifyParentMoved(_web);
            Post(new { cmd = "dock", edge = MiniPlayer.DockName(_dock), hidden = false });
        }
        else
        {
            _dock = MiniDock.None;
            _dockHidden = false;
            Post(new { cmd = "dock", edge = "", hidden = false });
        }
        SavePosition();
    }

    private void OpenMenuLayout(double menuCssW, double menuCssH, double clickCssX, double dpr)
    {
        if (IsDisposed) return;
        _collapseTimer.Stop();
        if (double.IsFinite(dpr) && dpr >= 0.5 && dpr <= 4.0) _dpr = dpr;
        if (_dock != MiniDock.None && _dockHidden) ExpandFromTab();
        double scale = ScaleNow;
        var (bw, bh) = BarPixels();
        if (!_menuOpen) { _barScreenX = Left; _barScreenY = Top; }
        int mw = (int)Math.Ceiling(Math.Clamp(menuCssW, 240, 440) * scale);
        int mh = (int)Math.Ceiling(Math.Clamp(menuCssH, 160, 680) * scale);
        int gap = (int)Math.Round(MiniPlayer.MenuGap * scale);
        int clickPx = double.IsFinite(clickCssX) && clickCssX >= 0 ? (int)Math.Round(clickCssX * scale) : -1;
        var lay = MiniPlayer.MenuBounds(WorkArea(), _barScreenX, _barScreenY, bw, bh, mw, mh, gap, clickPx);
        int actualMenuH = lay.WinH - bh - gap;
        _menuOpen = true;
        MinimumSize = Size.Empty; MaximumSize = Size.Empty;
        Bounds = new Rectangle(lay.WinX, lay.WinY, lay.WinW, lay.WinH);
        ApplyMenuRegion(lay.BarLocalX, lay.BarLocalY, bw, bh, lay.MenuLocalX, lay.MenuLocalY, mw, actualMenuH, scale);
        WebUiForm.NotifyParentMoved(_web);
        Post(new
        {
            cmd = "menu-layout",
            barX = lay.BarLocalX / scale,
            barY = lay.BarLocalY / scale,
            menuX = lay.MenuLocalX / scale,
            menuY = lay.MenuLocalY / scale,
            maxMenuH = actualMenuH / scale,
            above = lay.Above,
        });
    }

    private void CloseMenuLayout(bool notifyPage)
    {
        if (IsDisposed || !_menuOpen) return;
        _menuOpen = false;
        double scale = ScaleNow;
        var (bw, bh) = BarPixels();
        Bounds = new Rectangle(_barScreenX, _barScreenY, bw, bh);
        ApplyBarRegion(bw, bh, scale);
        WebUiForm.NotifyParentMoved(_web);
        if (notifyPage) Post(new { cmd = "menu-close" });
        if (_dock != MiniDock.None && !Bounds.Contains(Cursor.Position)) _collapseTimer.Start();
    }

    private void SavePosition()
    {
        _set.MiniDock = _dock == MiniDock.None ? null : MiniPlayer.DockName(_dock);
        if (_dock != MiniDock.None) { _set.MiniX = _anchorX; _set.MiniY = _anchorY; }
        else if (!_menuOpen) { _set.MiniX = Left; _set.MiniY = Top; }
        else { _set.MiniX = _barScreenX; _set.MiniY = _barScreenY; }
        _set.Save();
    }

    private async Task InitAsync()
    {
        try
        {
            var env = await WebUiForm.CreateEnv(_set);   // 0.7.2 t2167u: the same options as the main window (shared folder)
            await _web.EnsureCoreWebView2Async(env);
            var cw = _web.CoreWebView2;
            WebUiForm.AllowMic(cw, WebUiForm.UiAddress(_set));
            cw.Settings.UserAgent = cw.Settings.UserAgent + " WavWizPlayer/" + WavWizInfo.Version + " WavWizMini";
            cw.Settings.AreDefaultContextMenusEnabled = false; cw.Settings.IsStatusBarEnabled = false;
#if !DEBUG
            cw.Settings.AreDevToolsEnabled = false;
#endif
            cw.WebMessageReceived += (_, e) => OnMessage(e.WebMessageAsJson);
            cw.Settings.IsZoomControlEnabled = false; cw.Settings.IsPinchZoomEnabled = false; cw.Settings.IsSwipeNavigationEnabled = false;
            cw.NavigationCompleted += (_, _) => { try { _web.Focus(); } catch { } };
            cw.Navigate(MiniPlayer.Url(WebUiForm.UiAddress(_set), false));
        }
        catch { Close(); }
    }

    public void PostMedia(string key) => Post(new { cmd = "media", key });
    private void Post(object o) { try { _web.CoreWebView2?.PostWebMessageAsJson(System.Text.Json.JsonSerializer.Serialize(o)); } catch { } }
    private void OnMessage(string json)
    {
        try
        {
            using var d = System.Text.Json.JsonDocument.Parse(json); var r = d.RootElement; var cmd = r.TryGetProperty("cmd", out var c) ? c.GetString() : null;
            switch (cmd)
            {
                case "drag":
                    if (_menuOpen) CloseMenuLayout(notifyPage: true);
                    if (_dock != MiniDock.None && _dockHidden) ExpandFromTab();
                    _collapseTimer.Stop();
                    ReleaseCapture(); SendMessage(Handle, 0xA1 /* WM_NCLBUTTONDOWN */, (IntPtr)2 /* HTCAPTION */, IntPtr.Zero);
                    FinishDrag();
                    break;
                case "dock-expand": ExpandFromTab(); break;
                case "dock-hover":
                    if (r.TryGetProperty("inside", out var ins) && ins.GetBoolean()) _collapseTimer.Stop();
                    else if (_dock != MiniDock.None && !_dockHidden && !_menuOpen) _collapseTimer.Start();
                    break;
                case "menu-open":
                    {
                        double mw = r.TryGetProperty("w", out var w0) && w0.TryGetDouble(out var wv) ? wv : 352;
                        double mh = r.TryGetProperty("h", out var h0) && h0.TryGetDouble(out var hv) ? hv : 410;
                        double cx = r.TryGetProperty("clickX", out var x0) && x0.TryGetDouble(out var xv) ? xv : -1;
                        double dp = r.TryGetProperty("dpr", out var d0) && d0.TryGetDouble(out var dv) ? dv : 0;
                        OpenMenuLayout(mw, mh, cx, dp);
                        break;
                    }
                case "menu-close": CloseMenuLayout(notifyPage: false); break;
                case "pin": TopMost = r.TryGetProperty("on", out var on) && on.GetBoolean(); _set.MiniPinned = TopMost; _set.Save(); break;
                case "ready":
                    if (r.TryGetProperty("dpr", out var rdp) && rdp.TryGetDouble(out var rdpv)) _dpr = rdpv;
                    Post(new { cmd = "init", pinned = TopMost, opacity = _set.MiniOpacity, dock = MiniPlayer.DockName(_dock), hidden = _dockHidden });
                    ApplyContentSize();
                    break;
                case "opacity":
                    if (r.TryGetProperty("value", out var o) && o.TryGetDouble(out var ov)) { Opacity = MiniPlayer.ClampOpacity(ov); }
                    if (r.TryGetProperty("save", out var sv) && sv.TryGetDouble(out var svv)) { var keep = MiniPlayer.ClampOpacity(svv); if (Math.Abs(keep - _set.MiniOpacity) > 0.001) { _set.MiniOpacity = keep; _set.Save(); } }
                    else if (r.TryGetProperty("value", out var o1) && o1.TryGetDouble(out var ov1) && ov1 < 1) { _set.MiniOpacity = MiniPlayer.ClampOpacity(ov1); _set.Save(); }
                    break;
                case "size":
                    if (r.TryGetProperty("w", out var cw0) && r.TryGetProperty("h", out var ch0) && cw0.TryGetDouble(out var cwv) && ch0.TryGetDouble(out var chv))
                    {
                        (_cssW, _cssH) = MiniPlayer.ContentSize(cwv, chv, false);
                        _dpr = r.TryGetProperty("dpr", out var dp0) && dp0.TryGetDouble(out var dpv) ? dpv : 0;
                        ApplyContentSize();
                    }
                    break;
                case "osd": WebUiForm.ShowOsd(json); break;
                case "full": _openFull(); break;
                case "close": Close(); break;
            }
        }
        catch { }
    }
}

public sealed class AboutForm : Form
{
    public AboutForm(PlayerSettings s)
    {
        double k = UiScale.ExtraFactor(s.UiScale); int U(int px) => (int)Math.Round(px * k);
        AutoScaleDimensions = new SizeF(96F, 96F); AutoScaleMode = AutoScaleMode.Dpi; if (k > 1.0) Font = new Font(Font.FontFamily, (float)(Font.Size * k));
        Text = "About WavWiz Player"; FormBorderStyle = FormBorderStyle.FixedDialog; MaximizeBox = MinimizeBox = false; StartPosition = FormStartPosition.CenterScreen; AutoSize = true; AutoSizeMode = AutoSizeMode.GrowAndShrink; Padding = new Padding(U(14));
        try { using var st = typeof(AboutForm).Assembly.GetManifestResourceStream("wavwiz.ico"); if (st != null) Icon = new Icon(st); } catch { }
        var t = new FlowLayoutPanel { AutoSize = true, FlowDirection = FlowDirection.TopDown, WrapContents = false };
        t.Controls.Add(new Label { Text = WavWizInfo.DisplayName, AutoSize = true, Font = new Font(Font.FontFamily, Font.Size * 1.5f, FontStyle.Bold) });
        t.Controls.Add(new Label { AutoSize = true, MaximumSize = new Size(U(460), 0), Margin = new Padding(3, U(8), 3, U(8)), Text =
            "Whole-home music, in sync.\n\nThis is a BETA build: expect rough edges and please report anything odd.\nNo cloud account, no analytics, no telemetry. WavWiz doesn't open ports to the internet.\nInternet radio, tag and cover lookups and Spotify Connect (if you switch it on) use the internet.\n\n" +
            "Credits: FFmpeg (LGPL, decodes your music), NAudio (MIT), QRCoder (MIT), TagLib# (LGPL), SQLite, the .NET runtime and Microsoft WebView2, Nunito font (OFL).\n" +
            "WavWiz is not endorsed by or affiliated with the FFmpeg project, Winamp or Microsoft." });
        var lic = new Button { Text = "Open the license files", AutoSize = true }; var ok = new Button { Text = "Close", AutoSize = true, DialogResult = DialogResult.OK };
        lic.Click += (_, _) => OpenLicenses();
        var fl = new FlowLayoutPanel { AutoSize = true, FlowDirection = FlowDirection.RightToLeft, Width = U(460) }; fl.Controls.Add(ok); fl.Controls.Add(lic); t.Controls.Add(fl);
        Controls.Add(t); AcceptButton = CancelButton = ok;
    }

    private static void OpenLicenses()
    {
        try
        {
            var dir = AppContext.BaseDirectory; string? found = null;
            for (int i = 0; i < 3 && dir != null; i++, dir = Path.GetDirectoryName(dir.TrimEnd(Path.DirectorySeparatorChar)))     // ...\Player -> ...\licenses
            { var c = Path.Combine(dir, "licenses"); if (Directory.Exists(c)) { found = c; break; } }
            if (found != null) System.Diagnostics.Process.Start("explorer.exe", found); else MessageBox.Show("The license files are in the 'licenses' folder of the WavWiz installation (C:\\Program Files\\WavWiz\\licenses), and on the WavWiz web page under Settings > About.", "WavWiz");
        }
        catch { }
    }
}
