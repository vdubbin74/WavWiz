using System.ComponentModel;

namespace WavWiz.Server.Receivers;

/// <summary>
/// 0.8.0 (t2309u): plain wording when a bundled helper is missing or antivirus blocked it.
/// Windows helpers live next to the server (usually C:\Program Files\WavWiz\Server\receivers and Server\ffmpeg);
/// Linux 0.8.0+ helpers live in /opt/wavwiz-server/receivers (ffmpeg is the system package or WAVWIZ_FFMPEG).
/// </summary>
public static class HelperHints
{
    public const int WinAccessDenied = 5, WinVirusInfected = 225, WinVirusDeleted = 226;

    public static string ExeName(string stem, bool windows) => windows ? stem + ".exe" : stem;

    public static string ReceiverPath(string baseDir, string stem, bool windows) =>
        Path.Combine(baseDir, "receivers", ExeName(stem, windows));

    public static string FfmpegDefaultPath(string baseDir, bool windows) =>
        Path.Combine(baseDir, "ffmpeg", ExeName("ffmpeg", windows));

    public static string CddaDefaultPath(string baseDir, bool windows) =>
        Path.Combine(baseDir, "ffmpeg", ExeName("wavwiz-cdda", windows));

    /// <summary>The folder to add as an antivirus exception (the install root, one level above Server\ on Windows).</summary>
    public static string InstallFolder(string baseDir)
    {
        var dir = Path.GetFullPath(baseDir);
        var name = Path.GetFileName(dir.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar));
        if (name.Equals("Server", StringComparison.OrdinalIgnoreCase) || name.Equals("wavwiz-server", StringComparison.OrdinalIgnoreCase))
        {
            var parent = Path.GetDirectoryName(dir);
            if (!string.IsNullOrEmpty(parent)) return parent;
        }
        return dir;
    }

    public static string AntivirusFix(bool windows) => windows
        ? "It was likely blocked or removed by antivirus. Check the quarantine, add an exception for the WavWiz folder (usually C:\\Program Files\\WavWiz, or the folder you chose in Setup), then reinstall WavWiz."
        : "Install WavWiz 0.8.0 or later (the Linux tarball, .deb and Docker image include the receivers in /opt/wavwiz-server/receivers).";

    public static string FfmpegFix(bool windows) => windows
        ? AntivirusFix(true)
        : "Install ffmpeg (apt install ffmpeg), or set WAVWIZ_FFMPEG / ffmpegPath in server.json.";

    public static string CddaFix(bool windows) => windows
        ? AntivirusFix(true)
        : "The CD ripper helper is Windows-only.";

    public static string MissingDetail(string label, string path) =>
        $"{label} is missing ({path}).";

    public static string BlockedDetail(string path, string? error)
    {
        var tail = string.IsNullOrWhiteSpace(error) ? "" : " (" + error.Trim() + ")";
        return $"Could not start {path}{tail}.";
    }

    public static bool LooksBlocked(int nativeCode) =>
        nativeCode is WinAccessDenied or WinVirusInfected or WinVirusDeleted;

    public static bool LooksBlocked(string? error)
    {
        if (string.IsNullOrWhiteSpace(error)) return false;
        var s = error.ToLowerInvariant();
        return s.Contains("access is denied") || s.Contains("access denied") || s.Contains("unauthorizedaccess")
            || s.Contains("virus") || s.Contains("threat") || s.Contains("quarantine") || s.Contains("blocked by")
            || s.Contains("operation was cancelled by the user") || s.Contains("operation was canceled by the user");
    }

    public static bool LooksBlocked(Exception e)
    {
        for (var x = e; x != null; x = x.InnerException!)
        {
            if (x is Win32Exception w && LooksBlocked(w.NativeErrorCode)) return true;
            if (x is UnauthorizedAccessException) return true;
            if (LooksBlocked(x.Message)) return true;
        }
        return false;
    }

    public static string MissingError(string path, bool windows) =>
        MissingDetail(Path.GetFileName(path), path) + " " + AntivirusFix(windows);

    public static string StartError(string path, Exception e, bool windows) =>
        LooksBlocked(e) ? BlockedDetail(path, e.Message) + " " + AntivirusFix(windows) : e.Message;

    public static string ShortMissing(string path) => "missing " + Path.GetFileName(path);
    public static string ShortBlocked(string path) => "blocked " + Path.GetFileName(path);

    /// <summary>UI hint when a helper is missing or antivirus blocked a start. Null = nothing extra to show.</summary>
    public static (string? Hint, string? ShortHint) Status(bool installed, string path, string? lastError, bool windows)
    {
        if (!installed) return (MissingDetail(Path.GetFileName(path), path) + " " + AntivirusFix(windows), ShortMissing(path));
        if (LooksBlocked(lastError)) return (BlockedDetail(path, lastError) + " " + AntivirusFix(windows), ShortBlocked(path));
        return (null, null);
    }
}
