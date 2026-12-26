namespace WavWiz.PlayerCore;

/// <summary>
/// 0.0.8: which address the player's own window ("Open player" in the tray) loads, and which navigations it may follow. Kept free of Windows types so it is
/// unit-tested on Linux. On the server PC the window opens exactly the address the working desktop shortcut uses (ProgramData\WavWiz\first-run-url.txt,
/// written by setup with the address the server listens on); a loopback host (127.0.0.1 / localhost) is never used when that file names the real address,
/// because the server listens on the home-network address only (a loopback page never loads: the 0.0.7 gray window).
/// </summary>
public static class UiUrl
{
    public static string Resolve(string serverHost, int httpPort, bool serverIsHere, string? firstRunUrlText)
    {
        var host = (serverHost ?? "").Trim();
        if (serverIsHere && TryHttpBase(firstRunUrlText, out var fromFile) && (IsLoopbackName(host) || host.Length == 0 || SameHostPort(fromFile, host, httpPort))) return fromFile;
        if (host.Length == 0) return TryHttpBase(firstRunUrlText, out var f2) ? f2 : "";
        if (host.Contains(':') && !host.StartsWith('[')) host = "[" + host + "]";          // bare IPv6
        return $"http://{host}:{(httpPort > 0 ? httpPort : WavWiz.Core.WavWizInfo.DefaultHttpPort)}/";
    }

    /// <summary>The sign-in chooser lives at the root of the server; "/" always shows it when nobody is signed in.</summary>
    public static bool TryHttpBase(string? text, out string url)
    {
        url = "";
        var t = (text ?? "").Trim().TrimStart('\uFEFF');
        if (!Uri.TryCreate(t, UriKind.Absolute, out var u) || u.Scheme is not ("http" or "https") || string.IsNullOrEmpty(u.Host)) return false;
        url = $"{u.Scheme}://{u.Authority}/"; return true;
    }

    public static bool IsLoopbackName(string host) => host is "127.0.0.1" or "::1" or "[::1]" || host.Equals("localhost", StringComparison.OrdinalIgnoreCase);

    private static bool SameHostPort(string baseUrl, string host, int port) =>
        Uri.TryCreate(baseUrl, UriKind.Absolute, out var b) && b.Host.Equals(host.Trim('[', ']'), StringComparison.OrdinalIgnoreCase) && (port <= 0 || b.Port == port);

    /// <summary>May the window follow this navigation? Same server (scheme-insensitive: http and the server's own https port both count), about:blank and data: error pages.
    /// Everything else opens in the default browser instead of being silently canceled (a silent cancel left a blank page).</summary>
    public static bool IsInternal(string baseUrl, string? target, int httpsPort = 0)
    {
        if (string.IsNullOrEmpty(target)) return false;
        if (target.StartsWith("about:", StringComparison.OrdinalIgnoreCase) || target.StartsWith("data:", StringComparison.OrdinalIgnoreCase)) return true;
        if (!Uri.TryCreate(baseUrl, UriKind.Absolute, out var b) || !Uri.TryCreate(target, UriKind.Absolute, out var t)) return false;
        if (t.Scheme is not ("http" or "https") || !t.Host.Equals(b.Host, StringComparison.OrdinalIgnoreCase)) return false;
        return t.Port == b.Port || httpsPort > 0 && t.Scheme == "https" && t.Port == httpsPort;
    }
    /// <summary>0.1.8: the Jukebox big screen (/jukebox.html with tv=1, or /?jukebox=tv since HWMP-98), which the desktop app opens in its own window (the default browser).</summary>
    public static bool IsBigScreen(string? target)
    {
        if (string.IsNullOrEmpty(target) || !Uri.TryCreate(target, UriKind.Absolute, out var t)) return false;
        // HWMP-98: the real big screen is the classic kiosk at /?jukebox=tv (Open big screen in Premium).
        if (t.AbsolutePath == "/" && System.Text.RegularExpressions.Regex.IsMatch(t.Query, @"[?&]jukebox=tv(&|$)")) return true;
        if (!t.AbsolutePath.Equals("/jukebox.html", StringComparison.OrdinalIgnoreCase)) return false;
        return System.Text.RegularExpressions.Regex.IsMatch(t.Query, @"[?&]tv=1(&|$)");
    }
    /// <summary>0.7.2 t2167u: scheme://host:port of the app address (no path), or "" when it is not an http(s) address.</summary>
    public static string Origin(string? baseUrl) =>
        Uri.TryCreate(baseUrl, UriKind.Absolute, out var b) && b.Scheme is "http" or "https" && b.Host.Length > 0 ? $"{b.Scheme}://{b.Authority}" : "";
    /// <summary>0.7.2 t2167u: the WebView2 browser argument that lets the plain-http app address use the microphone (Announce): Chromium's
    /// --unsafely-treat-insecure-origin-as-secure for exactly the server origin. Null for an https or empty address (nothing to add).</summary>
    public static string? SecureOriginArgs(string? baseUrl)
    {
        if (!Uri.TryCreate(baseUrl, UriKind.Absolute, out var b) || b.Scheme != "http" || b.Host.Length == 0) return null;
        return "--unsafely-treat-insecure-origin-as-secure=" + Origin(baseUrl);
    }
    /// <summary>0.7.2 t2167u: a microphone request may be allowed only for a page on the app's own origin (same scheme, host and port).</summary>
    public static bool MicAllowed(string? baseUrl, string? requestUri)
    {
        var o = Origin(baseUrl); return o.Length > 0 && Origin(requestUri).Equals(o, StringComparison.OrdinalIgnoreCase);
    }
    /// <summary>0.7.2 t2166u: may the desktop window SHOW this page? The app's own origin only (calibration, phone mic page and other app pages stay
    /// inside), minus the certificate / phone set-up pages (/tls/...) and the https port, which open in the system browser instead (no way back in the app).
    /// about: and data: (error / waiting pages) stay inside.</summary>
    public static bool IsAppPage(string baseUrl, string? target)
    {
        if (string.IsNullOrEmpty(target)) return false;
        if (target.StartsWith("about:", StringComparison.OrdinalIgnoreCase) || target.StartsWith("data:", StringComparison.OrdinalIgnoreCase)) return true;
        if (!Uri.TryCreate(baseUrl, UriKind.Absolute, out var b) || !Uri.TryCreate(target, UriKind.Absolute, out var t)) return false;
        if (t.Scheme != b.Scheme || !t.Host.Equals(b.Host, StringComparison.OrdinalIgnoreCase) || t.Port != b.Port) return false;
        return !(t.AbsolutePath.Equals("/tls", StringComparison.OrdinalIgnoreCase) || t.AbsolutePath.StartsWith("/tls/", StringComparison.OrdinalIgnoreCase));
    }
    /// <summary>0.7.2 t2170u: the one Windows Settings page the page may ask the Player to open (Inputs: the microphone privacy switch).</summary>
    public const string MicSettingsUri = "ms-settings:privacy-microphone";
    /// <summary>0.7.2 t2170u: exactly {"open":"ms-settings:privacy-microphone"} (what inputs.js posts) - nothing else opens anything.</summary>
    public static bool IsMicSettingsMessage(string? json) => json == "{\"open\":\"" + MicSettingsUri + "\"}";
    /// <summary>F273: the three Windows network pages the Getting started card may open (Wi-Fi, Ethernet, Network status) - switch the network to Private.</summary>
    public static readonly string[] NetSettingsUris = { "ms-settings:network-wifi", "ms-settings:network-ethernet", "ms-settings:network-status" };
    /// <summary>F273: exactly {"open":"ms-settings:network-wifi|network-ethernet|network-status"} (what netstep.js posts) gives that URI; anything else
    /// (other ms-settings pages, http URLs, extra keys, whitespace) gives null and opens nothing.</summary>
    public static string? NetSettingsUriOf(string? json)
    {
        foreach (var u in NetSettingsUris) if (json == "{\"open\":\"" + u + "\"}") return u;
        return null;
    }
    public static bool IsNetSettingsMessage(string? json) => NetSettingsUriOf(json) != null;
    /// <summary>0.2.5: the page address with a screen to open (#calibrate). Only known screen names; anything else returns the address unchanged.</summary>
    public static string WithScreen(string baseUrl, string screen)
    {
        if (screen is not ("calibrate" or "jukebox" or "jukebox-stop")) return baseUrl;   // 0.3.5 J15: tray Start / Stop Jukebox
        var i = baseUrl.IndexOf('#'); return (i >= 0 ? baseUrl[..i] : baseUrl) + "#" + screen;
    }
    /// <summary>0.3.0 §2: the tray's Remote mode choice rides to the page as ?remote=1 / ?remote=0 (the page remembers it).</summary>
    public static string WithRemote(string baseUrl, bool remote)
    {
        if (string.IsNullOrEmpty(baseUrl)) return baseUrl;
        var hash = baseUrl.IndexOf('#'); var tail = hash >= 0 ? baseUrl[hash..] : ""; var u = hash >= 0 ? baseUrl[..hash] : baseUrl;
        u = System.Text.RegularExpressions.Regex.Replace(u, @"[?&]remote=[01]", "");
        return u + (u.Contains('?') ? "&" : "?") + "remote=" + (remote ? "1" : "0") + tail;
    }
}
