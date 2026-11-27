using System.ComponentModel;
using WavWiz.Server.Receivers;
namespace WavWiz.Server.Tests;

/// <summary>0.8.0 t2309u: missing and antivirus-blocked helper wording.</summary>
public class HelperHints080Tests
{
    [Fact]
    public void Install_folder_is_the_parent_of_Server_or_wavwiz_server()
    {
        Assert.Equal("/Program Files/WavWiz", HelperHints.InstallFolder("/Program Files/WavWiz/Server"));
        Assert.Equal("/opt", HelperHints.InstallFolder("/opt/wavwiz-server"));
    }

    [Fact]
    public void Paths_and_fix_copy_name_the_file_and_the_WavWiz_folder()
    {
        var baseDir = Path.Combine("/Program Files", "WavWiz", "Server");
        var win = HelperHints.ReceiverPath(baseDir, "librespot", windows: true);
        Assert.Equal(Path.Combine(baseDir, "receivers", "librespot.exe"), win);
        Assert.Equal("librespot", Path.GetFileName(HelperHints.ReceiverPath("/opt/wavwiz-server", "librespot", windows: false)));
        var av = HelperHints.AntivirusFix(true);
        Assert.Contains("antivirus", av, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("quarantine", av, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("exception", av, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("reinstall", av, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("/opt/wavwiz-server/receivers", HelperHints.AntivirusFix(false));
        var miss = HelperHints.MissingError(win, true);
        Assert.Contains("librespot.exe", miss);
        Assert.Contains(win, miss);
        Assert.Contains("antivirus", miss, StringComparison.OrdinalIgnoreCase);
        Assert.Equal("missing librespot.exe", HelperHints.ShortMissing(win));
        Assert.Equal("blocked librespot.exe", HelperHints.ShortBlocked(win));
    }

    [Fact]
    public void LooksBlocked_catches_access_denied_and_antivirus_codes()
    {
        Assert.True(HelperHints.LooksBlocked(5));
        Assert.True(HelperHints.LooksBlocked(225));
        Assert.True(HelperHints.LooksBlocked(226));
        Assert.False(HelperHints.LooksBlocked(0));
        Assert.True(HelperHints.LooksBlocked("Access is denied"));
        Assert.True(HelperHints.LooksBlocked("blocked by antivirus"));
        Assert.True(HelperHints.LooksBlocked(new UnauthorizedAccessException("nope")));
        Assert.True(HelperHints.LooksBlocked(new Win32Exception(5)));
        Assert.False(HelperHints.LooksBlocked("the song was not found"));
        var path = Path.Combine("/downloads", "WavWiz", "Server", "receivers", "wavwiz-airplay.exe");
        var start = HelperHints.StartError(path, new UnauthorizedAccessException("Access is denied"), true);
        Assert.Contains(path, start);
        Assert.Contains("antivirus", start, StringComparison.OrdinalIgnoreCase);
        Assert.Equal("something else", HelperHints.StartError(path, new InvalidOperationException("something else"), true));
        var (hint, shortHint) = HelperHints.Status(installed: false, path, lastError: null, windows: true);
        Assert.Contains("wavwiz-airplay.exe", hint);
        Assert.Equal("missing wavwiz-airplay.exe", shortHint);
        (hint, shortHint) = HelperHints.Status(true, path, "Access is denied", true);
        Assert.Contains("blocked", shortHint);
        (hint, shortHint) = HelperHints.Status(true, path, "ok", true);
        Assert.Null(hint); Assert.Null(shortHint);
    }
}
