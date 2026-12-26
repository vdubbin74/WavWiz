using WavWiz.PlayerCore;
namespace WavWiz.Server.Tests;

/// <summary>0.4.9 F75 / 0.9.1 compact redesign: standalone mini player sizing (540x60 bar, 48x50 docked tab), edge docking, and right-click menu bounds.</summary>
public class Release049MiniSizeTests
{
    [Theory]
    [InlineData(270, 60, false, 540, 60)]
    [InlineData(540, 60, false, 540, 60)]
    [InlineData(560, 64, false, 560, 64)]
    [InlineData(150, 30, true, 300, 48)]
    public void Content_size_never_below_design(double w, double h, bool slim, double ew, double eh)
    { var (W, H) = MiniPlayer.ContentSize(w, h, slim); Assert.Equal(ew, W); Assert.Equal(eh, H); }

    [Theory]
    [InlineData(1.0, 540, 60)] [InlineData(1.5, 810, 90)] [InlineData(2.0, 1080, 120)] [InlineData(3.0, 1620, 180)]
    public void Device_pixels_at_100_to_300_percent(double scale, int ew, int eh)
    { var (cw, ch) = MiniPlayer.ContentSize(270, 60, false); Assert.Equal((ew, eh), MiniPlayer.SizeFor(cw, ch, scale)); }

    [Fact] public void Compact_bar_and_tab_constants()
    {
        Assert.Equal((540, 60), (MiniPlayer.Width, MiniPlayer.Height));
        Assert.Equal((48, 50), (MiniPlayer.TabWidth, MiniPlayer.TabHeight));
    }

    [Fact] public void Nan_report_falls_back_to_design_width() => Assert.Equal(540, MiniPlayer.ContentSize(double.NaN, 60, false).W);

    [Theory, InlineData(2.0, 144, 2.0), InlineData(1.0, 192, 1.0), InlineData(0, 192, 2.0), InlineData(double.NaN, 144, 1.5), InlineData(9.0, 96, 1.0)]
    public void Scale_prefers_page_dpr(double dpr, int dpi, double e) => Assert.Equal(e, MiniPlayer.ScaleFor(dpr, dpi));

    [Fact]
    public void Edge_docking_detects_left_right_top_and_keeps_slid_out_horizontal_bar_on_screen()
    {
        var work = (0, 0, 1920, 1040);
        Assert.Equal(MiniDock.Left, MiniPlayer.DetectDock(work, 10, 300, 540, 60));
        Assert.Equal(MiniDock.Right, MiniPlayer.DetectDock(work, 1370, 300, 540, 60));
        Assert.Equal(MiniDock.Top, MiniPlayer.DetectDock(work, 600, 12, 540, 60));
        Assert.Equal(MiniDock.None, MiniPlayer.DetectDock(work, 600, 300, 540, 60));

        // Right-edge cover tab is 48x50 flush against right edge; slid-out bar is horizontal 540x60 completely on screen
        var tabR = MiniPlayer.DockedTabRect(work, MiniDock.Right, 0, 335, 48, 50);
        Assert.Equal((1920 - 48, 335, 48, 50), tabR);
        var barR = MiniPlayer.DockedBarRect(work, MiniDock.Right, 0, 335, 540, 60, 12);
        Assert.Equal((1920 - 540 - 12, 335, 540, 60), barR);
        Assert.True(barR.X >= work.Item1 && barR.X + barR.W <= work.Item3);

        // Top-edge cover tab is 48x50 flush at top; slid-out bar is horizontal 540x60 below top gap
        var tabT = MiniPlayer.DockedTabRect(work, MiniDock.Top, 960, 0, 48, 50);
        Assert.Equal((960, 0, 48, 50), tabT);
        var barT = MiniPlayer.DockedBarRect(work, MiniDock.Top, 960, 0, 540, 60, 12);
        Assert.Equal((960 - 270, 12, 540, 60), barT);
    }

    [Fact]
    public void Menu_bounds_opens_below_when_room_and_above_near_bottom_without_moving_bar()
    {
        var work = (0, 0, 1920, 1040);
        var below = MiniPlayer.MenuBounds(work, 500, 100, 540, 60, 352, 420, 8, 270);
        Assert.False(below.Above);
        Assert.Equal(100, below.WinY + below.BarLocalY);
        Assert.Equal(500, below.WinX + below.BarLocalX);

        var above = MiniPlayer.MenuBounds(work, 500, 960, 540, 60, 352, 420, 8, 270);
        Assert.True(above.Above);
        Assert.Equal(960, above.WinY + above.BarLocalY);
        Assert.Equal(500, above.WinX + above.BarLocalX);
    }
}
