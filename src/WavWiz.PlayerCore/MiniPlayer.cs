namespace WavWiz.PlayerCore;

/// <summary>Edge the compact mini player is docked to (None = floating).</summary>
public enum MiniDock { None, Left, Right, Top }

/// <summary>Layout plan (physical px) for the mini player window when its right-click menu is open, keeping the bar stationary on screen.</summary>
public readonly record struct MiniMenuLayout(int WinX, int WinY, int WinW, int WinH, int BarLocalX, int BarLocalY, int MenuLocalX, int MenuLocalY, bool Above);

/// <summary>0.3.2 F3 / 0.9.1 compact redesign: the mini player window. Pure placement, docking, and sizing helpers so they can be tested off Windows.</summary>
public static class MiniPlayer
{
    // 0.9.1 compact redesign: single-row glass bar (540 x 60 CSS px) + small cover tab (48 x 50 CSS px) when docked and hidden.
    public const int Width = 540, Height = 60, SlimWidth = 300, SlimHeight = 48;
    public const int TabWidth = 48, TabHeight = 50;
    public const int DockThreshold = 24, DockGap = 12, MenuGap = 8;

    /// <summary>0.3.7 L31: what opening the mini player does. From the app's own menu it is always on top and the main window is minimized; from the tray or anywhere else the saved Keep-on-top choice rules and the main window stays.</summary>
    public static (bool TopMost, bool MinimizeMain) OpenPlan(bool fromAppMenu, bool savedPinned) => (fromAppMenu || savedPinned, fromAppMenu);

    /// <summary>The page the mini window loads: /mini.html on the same server as the full window.</summary>
    public static string Url(string uiAddress, bool slim = false)
    {
        if (string.IsNullOrWhiteSpace(uiAddress)) return "";
        try { return new Uri(new Uri(uiAddress), slim ? "/mini.html?slim=1" : "/mini.html").ToString(); } catch { return ""; }
    }

    public static MiniDock ParseDock(string? s) => s?.Trim().ToLowerInvariant() switch
    {
        "left" => MiniDock.Left,
        "right" => MiniDock.Right,
        "top" => MiniDock.Top,
        _ => MiniDock.None,
    };

    public static string DockName(MiniDock d) => d switch
    {
        MiniDock.Left => "left",
        MiniDock.Right => "right",
        MiniDock.Top => "top",
        _ => "",
    };

    /// <summary>0.4.2 / 0.9.1: the window's client size in physical pixels for the content size the page reported (CSS px) at the window's current DPI scale.
    /// Supports up to 400% DPI scaling (e.g. 540 CSS px at 300% = 1620 px) and expanded menu height.</summary>
    public static (int W, int H)? SizeFor(double cssW, double cssH, double scale)
    {
        if (!double.IsFinite(cssW) || !double.IsFinite(cssH) || !double.IsFinite(scale) || cssW < 1 || cssH < 1 || scale <= 0) return null;
        scale = Math.Clamp(scale, 0.5, 4.0);
        return ((int)Math.Clamp(Math.Ceiling(cssW * scale), 40, 2400), (int)Math.Clamp(Math.Ceiling(cssH * scale), 36, 2200));
    }

    /// <summary>0.5.0: the scale (physical px per CSS px) to size the window with. Prefers the page's devicePixelRatio; DeviceDpi / 96 is fallback.</summary>
    public static double ScaleFor(double pageDpr, int deviceDpi)
    {
        if (double.IsFinite(pageDpr) && pageDpr >= 0.5 && pageDpr <= 4.0) return pageDpr;
        return deviceDpi > 0 ? deviceDpi / 96.0 : 1.0;
    }

    /// <summary>0.4.9 F75 / 0.9.1: the CSS size the window must have for a reported content size: never narrower than the design width (540 / slim 300).</summary>
    public static (double W, double H) ContentSize(double cssW, double cssH, bool slim)
    {
        var minW = slim ? SlimWidth : Width;
        var minH = slim ? SlimHeight : Height;
        return (double.IsFinite(cssW) ? Math.Max(cssW, minW) : minW, double.IsFinite(cssH) ? Math.Max(cssH, minH) : minH);
    }

    /// <summary>Where the window goes: the saved spot if it is still (mostly) on a screen, else parked top-center of the work area.
    /// Rects are (x, y, w, h) in physical pixels.</summary>
    public static (int X, int Y) Place((int X, int Y, int W, int H) work, int w, int h, int? savedX, int? savedY, IEnumerable<(int X, int Y, int W, int H)>? screens = null)
    {
        var all = (screens ?? new[] { work }).ToList();
        if (savedX is int sx && savedY is int sy && all.Any(s => sx + w / 2 >= s.X && sx + w / 2 < s.X + s.W && sy >= s.Y && sy + h / 2 < s.Y + s.H)) return (sx, sy);
        return Park(work, w);
    }

    /// <summary>Parked at the top of the desktop, centered.</summary>
    public static (int X, int Y) Park((int X, int Y, int W, int H) work, int w) => (work.X + Math.Max(0, (work.W - w) / 2), work.Y + 8);

    /// <summary>0.3.3 G4b: window opacity is kept between 0.3 and 1 (NaN / out of range -> 1 = opaque).</summary>
    public const double MinOpacity = 0.3;
    public static double ClampOpacity(double v) => double.IsFinite(v) && v > 0 ? Math.Clamp(v, MinOpacity, 1.0) : 1.0;

    /// <summary>Snap to the top edge when dropped within 24 px of it.</summary>
    public static int SnapTop((int X, int Y, int W, int H) work, int y) => Math.Abs(y - work.Y) <= DockThreshold ? work.Y : y;

    /// <summary>0.9.1: detect whether a dropped bar is within threshold px of the left, right, or top edge of the monitor's work area.</summary>
    public static MiniDock DetectDock((int X, int Y, int W, int H) work, int x, int y, int w, int h, int threshold = DockThreshold)
    {
        int dl = x - work.X;
        int dr = (work.X + work.W) - (x + w);
        int dt = y - work.Y;
        if (dl <= threshold && dl <= dr && dl <= dt) return MiniDock.Left;
        if (dr <= threshold && dr <= dt) return MiniDock.Right;
        if (dt <= threshold) return MiniDock.Top;
        return MiniDock.None;
    }

    /// <summary>0.9.1: hidden cover tab rect (physical px) flush against its docked edge.</summary>
    public static (int X, int Y, int W, int H) DockedTabRect((int X, int Y, int W, int H) work, MiniDock dock, int anchorX, int anchorY, int tabW, int tabH) => dock switch
    {
        MiniDock.Left => (work.X, ClampInt(anchorY, work.Y, work.Y + work.H - tabH), tabW, tabH),
        MiniDock.Right => (work.X + work.W - tabW, ClampInt(anchorY, work.Y, work.Y + work.H - tabH), tabW, tabH),
        MiniDock.Top => (ClampInt(anchorX, work.X, work.X + work.W - tabW), work.Y, tabW, tabH),
        _ => (ClampInt(anchorX, work.X, work.X + work.W - tabW), ClampInt(anchorY, work.Y, work.Y + work.H - tabH), tabW, tabH),
    };

    /// <summary>0.9.1: slid-out horizontal bar rect (physical px) for a docked edge, always kept completely on screen.</summary>
    public static (int X, int Y, int W, int H) DockedBarRect((int X, int Y, int W, int H) work, MiniDock dock, int anchorX, int anchorY, int barW, int barH, int gap = DockGap) => dock switch
    {
        MiniDock.Left => (work.X + gap, ClampInt(anchorY, work.Y + gap, work.Y + work.H - barH - gap), barW, barH),
        MiniDock.Right => (work.X + work.W - barW - gap, ClampInt(anchorY, work.Y + gap, work.Y + work.H - barH - gap), barW, barH),
        MiniDock.Top => (ClampInt(anchorX - barW / 2, work.X + gap, work.X + work.W - barW - gap), work.Y + gap, barW, barH),
        _ => (ClampInt(anchorX, work.X, work.X + work.W - barW), ClampInt(anchorY, work.Y, work.Y + work.H - barH), barW, barH),
    };

    /// <summary>0.9.1: computes expanded window bounds and local positions for bar + right-click menu so the bar never jumps on screen.</summary>
    public static MiniMenuLayout MenuBounds((int X, int Y, int W, int H) work, int barX, int barY, int barW, int barH, int menuW, int menuH, int gap = MenuGap, int clickLocalX = -1)
    {
        int winW = Math.Max(barW, menuW);
        int winX = ClampInt(barX, work.X, work.X + work.W - winW);
        int barLocalX = ClampInt(barX - winX, 0, Math.Max(0, winW - barW));
        int desiredMenuX = clickLocalX >= 0 ? barLocalX + clickLocalX - menuW / 2 : winW - menuW;
        int menuLocalX = ClampInt(desiredMenuX, 0, Math.Max(0, winW - menuW));

        int spaceBelow = (work.Y + work.H) - (barY + barH + gap);
        int spaceAbove = (barY - gap) - work.Y;
        bool above = spaceBelow < menuH && spaceAbove > spaceBelow;

        int winH = barH + gap + menuH;
        if (!above)
        {
            int winY = barY;
            if (winY + winH > work.Y + work.H) winH = Math.Max(barH + gap + 120, (work.Y + work.H) - winY);
            return new MiniMenuLayout(winX, winY, winW, winH, barLocalX, 0, menuLocalX, barH + gap, false);
        }
        else
        {
            int actualMenuH = Math.Min(menuH, Math.Max(120, barY - gap - work.Y));
            int winY = barY - gap - actualMenuH;
            winH = actualMenuH + gap + barH;
            return new MiniMenuLayout(winX, winY, winW, winH, barLocalX, actualMenuH + gap, menuLocalX, 0, true);
        }
    }

    private static int ClampInt(int v, int min, int max) => max < min ? min : Math.Clamp(v, min, max);
}

/// <summary>0.3.2 F14: window events after which the WebView2 must be re-laid out (bounds + NotifyParentWindowPositionChanged), so a
/// snapped / maximized / moved-to-another-DPI window never shows a black page.</summary>
public static class WebViewSync
{
    public const int WM_SIZE = 0x0005, WM_MOVE = 0x0003, WM_WINDOWPOSCHANGED = 0x0047, WM_DPICHANGED = 0x02E0, WM_DISPLAYCHANGE = 0x007E, WM_EXITSIZEMOVE = 0x0232, WM_SYSCOMMAND = 0x0112, WM_SETTINGCHANGE = 0x001A;
    public static bool Needs(int msg) => msg is WM_SIZE or WM_MOVE or WM_WINDOWPOSCHANGED or WM_DPICHANGED or WM_DISPLAYCHANGE or WM_EXITSIZEMOVE or WM_SETTINGCHANGE;
}
