using System.Net;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
namespace WavWiz.Server.Host;

/// <summary>
/// 0.8.0: <c>wavwiz-server add-share</c> on Linux / Raspberry Pi. Mounts an SMB (CIFS) or NFS share for the wavwiz service user,
/// writes a nofail fstab line (never a duplicate), keeps SMB credentials root-only (0600), tests the mount, and prints the path
/// to add in Settings &gt; Library.
/// </summary>
public static class LinuxShareSetup
{
    public const string FstabPath = "/etc/fstab", CredDir = "/etc/wavwiz/cifs", MountRoot = "/mnt", DefaultOpts = "_netdev,nofail";
    public const int ModeDir = 493, ModeSecretDir = 448, ModeSecret = 384;   // 0755, 0700, 0600


    public sealed record Plan(
        string Kind,           // smb | nfs
        string Source,         // //host/share or host:/export
        string MountPoint,
        string FsType,
        string Options,
        string? CredPath,
        string? CredBody);     // username=/password=/domain= lines, or null for NFS

    /// <summary>A short folder name for /mnt and the credentials file. Pure.</summary>
    public static string MountName(string source)
    {
        var s = source.Trim().Replace('\\', '/').Trim('/');
        if (s.StartsWith("//")) s = s[2..];
        s = Regex.Replace(s, @"[:/]+", "-");
        s = Regex.Replace(s, @"[^A-Za-z0-9._-]+", "-").Trim('-');
        if (s.Length == 0) s = "music";
        if (s.Length > 48) s = s[..48].Trim('-');
        return s.ToLowerInvariant();
    }

    /// <summary>SMB UNC or //host/share or host/share → //host/share. Pure.</summary>
    public static string? NormalizeSmbSource(string raw)
    {
        var s = raw.Trim().Replace('\\', '/');
        while (s.StartsWith("//")) s = s[1..];
        s = s.Trim('/');
        var i = s.IndexOf('/');
        if (i <= 0 || i == s.Length - 1) return null;
        return "//" + s;
    }

    /// <summary>host:/export or nfs://host/export → host:/export. Pure.</summary>
    public static string? NormalizeNfsSource(string raw)
    {
        var s = raw.Trim();
        if (s.StartsWith("nfs://", StringComparison.OrdinalIgnoreCase)) s = s[6..];
        s = s.Replace('\\', '/');
        if (s.Contains(":/")) return s;
        var i = s.IndexOf('/');
        if (i <= 0) return null;
        return s[..i] + ":" + s[i..];
    }

    /// <summary>credentials file body. Domain defaults to the SMB host (local Windows accounts). Pure.</summary>
    public static string CredentialsBody(string user, string password, string? domain) =>
        "username=" + user.Trim() + "\npassword=" + password + "\ndomain=" + (string.IsNullOrWhiteSpace(domain) ? "" : domain.Trim()) + "\n";

    /// <summary>Default domain for a local Windows account: the SMB server's hostname (not a workgroup guess). Pure.</summary>
    public static string DefaultDomain(string smbSource)
    {
        var s = NormalizeSmbSource(smbSource) ?? smbSource;
        if (s.StartsWith("//")) s = s[2..];
        var host = s.Split('/')[0];
        if (host.EndsWith(".local", StringComparison.OrdinalIgnoreCase)) host = host[..^6];
        return host;
    }

    public static Plan SmbPlan(string source, string user, string password, string? domain, string? mountName, bool readOnly = true, string uid = "wavwiz", string gid = "wavwiz")
    {
        var src = NormalizeSmbSource(source) ?? throw new ArgumentException("Use a share like //pcboxv2/Music or \\\\PCBOXV2\\Music.");
        RequireSafeShareInput(src, "share path");
        var name = string.IsNullOrWhiteSpace(mountName) ? MountName(src) : MountName(mountName);
        var cred = Path.Combine(CredDir, name + ".cred");
        var userName = user.Trim();
        RequireSafeShareInput(userName, "user name");
        var dom = string.IsNullOrWhiteSpace(domain) ? DefaultDomain(src) : domain.Trim();
        RequireSafeShareInput(dom, "domain");
        var opts = $"credentials={cred},uid={uid},gid={gid},{(readOnly ? "ro" : "rw")},iocharset=utf8,{DefaultOpts}";
        return new("smb", src, Path.Combine(MountRoot, name), "cifs", opts, cred, CredentialsBody(userName, password, dom));
    }

    public static Plan NfsPlan(string source, string? mountName, bool readOnly = true)
    {
        var src = NormalizeNfsSource(source) ?? throw new ArgumentException("Use an NFS path like 192.168.1.10:/export/music.");
        RequireSafeShareInput(src, "share path");
        var name = MountName(string.IsNullOrWhiteSpace(mountName) ? src : mountName);
        var opts = (readOnly ? "ro," : "rw,") + DefaultOpts;
        return new("nfs", src, Path.Combine(MountRoot, name), "nfs", opts, null, null);
    }


    /// <summary>True when a share path, user name, or domain contains a space, #, or a control character (unsafe in fstab and credentials files).</summary>
    public static bool HasUnsafeShareInput(string? s)
    {
        if (s is null) return true;
        foreach (var c in s)
            if (c == '#' || char.IsControl(c) || char.IsWhiteSpace(c)) return true;
        return false;
    }

    static void RequireSafeShareInput(string s, string field)
    {
        if (s.Length == 0 || HasUnsafeShareInput(s))
            throw new ArgumentException("The " + field + " cannot contain spaces, #, or control characters.");
    }

    /// <summary>One fstab line. Pure.</summary>
    public static string FstabLine(Plan p) => $"{p.Source} {p.MountPoint} {p.FsType} {p.Options} 0 0";

    /// <summary>True when fstab already has this mount point or this exact source. Pure; ignores comments.</summary>
    public static bool FstabAlreadyHas(string fstab, Plan p)
    {
        foreach (var raw in fstab.Replace("\r", "").Split('\n'))
        {
            var line = raw.Trim();
            if (line.Length == 0 || line.StartsWith('#')) continue;
            var parts = Regex.Split(line, @"\s+");
            if (parts.Length < 2) continue;
            if (string.Equals(parts[0], p.Source, StringComparison.OrdinalIgnoreCase)) return true;
            if (string.Equals(parts[1], p.MountPoint, StringComparison.OrdinalIgnoreCase)) return true;
        }
        return false;
    }

    public static string AppendFstab(string fstab, Plan p)
    {
        if (FstabAlreadyHas(fstab, p)) return fstab;
        var t = fstab.Replace("\r", "");
        if (t.Length > 0 && !t.EndsWith('\n')) t += "\n";
        return t + FstabLine(p) + "\n";
    }

    /// <summary>Interactive entry. Returns a process exit code. <paramref name="io"/> is for tests.</summary>
    public static int Run(TextReader input, TextWriter output, TextWriter error, LinuxShareIo io)
    {
        if (!io.IsLinux)
        {
            error.WriteLine("add-share is for a Linux or Raspberry Pi server. On Windows, save the share login in Settings > Library > Network share logins.");
            return 2;
        }
        if (!io.IsRoot)
        {
            error.WriteLine("Run as root:  sudo wavwiz-server add-share");
            return 1;
        }
        output.WriteLine("Mount a music share for WavWiz (SMB / CIFS or NFS). The folder is added in Settings > Library afterwards.");
        output.Write("Type? [smb / nfs]: ");
        var kind = (input.ReadLine() ?? "").Trim().ToLowerInvariant();
        if (kind is "cifs") kind = "smb";
        if (kind is not ("smb" or "nfs")) { error.WriteLine("Please type smb or nfs."); return 2; }

        Plan plan;
        try
        {
            if (kind == "smb")
            {
                output.Write("Share (//host/Music or \\\\HOST\\Music). On Windows PowerShell, .local may not resolve — use the PC's IP: ");
                var src = (input.ReadLine() ?? "").Trim();
                output.Write("User name: ");
                var user = (input.ReadLine() ?? "").Trim();
                if (user.Length == 0) { error.WriteLine("A user name is required for SMB."); return 2; }
                output.Write("Password (not shown): ");
                var pw = io.ReadPassword(input, output);
                output.WriteLine();
                var defDom = DefaultDomain(src);
                output.Write($"Domain [{defDom}] (local Windows accounts: leave this as the PC's name; Active Directory: type the domain): ");
                var domIn = (input.ReadLine() ?? "").Trim();
                var ro = AskYes(input, output, "Mount read-only? [Y/n]: ", true);
                plan = SmbPlan(src, user, pw, string.IsNullOrWhiteSpace(domIn) ? defDom : domIn, null, ro);
            }
            else
            {
                output.Write("NFS path (host:/export/music): ");
                var src = (input.ReadLine() ?? "").Trim();
                var ro = AskYes(input, output, "Mount read-only? [Y/n]: ", true);
                plan = NfsPlan(src, null, ro);
            }
        }
        catch (ArgumentException e) { error.WriteLine(e.Message); return 2; }

        var fstab = io.ReadText(FstabPath) ?? "";
        if (FstabAlreadyHas(fstab, plan))
        {
            output.WriteLine("That share or mount point is already in " + FstabPath + ". Nothing was changed.");
            output.WriteLine("Folder to add in WavWiz:  " + plan.MountPoint);
            return 0;
        }

        io.CreateDirectory(plan.MountPoint, ModeDir);
        if (plan.CredPath != null && plan.CredBody != null)
        {
            io.CreateDirectory(CredDir, ModeSecretDir);
            io.WriteSecret(plan.CredPath, plan.CredBody);
        }
        io.WriteText(FstabPath, AppendFstab(fstab, plan));
        output.WriteLine("Added to " + FstabPath + ":");
        output.WriteLine("  " + FstabLine(plan));

        var mountErr = io.Mount(plan.MountPoint);
        if (mountErr != null)
        {
            error.WriteLine("The fstab line is in place, but the test mount failed: " + mountErr);
            error.WriteLine(kind == "smb"
                ? "Check the user name, password and domain= (for a local Windows account, domain should be the PC's name, not WORKGROUP). Install cifs-utils if mount.cifs is missing. If you used a .local name, try the PC's IP address instead (Windows PowerShell often cannot resolve .local)."
                : "Check the export path and that nfs-common is installed.");
            output.WriteLine("Folder to add in WavWiz once the mount works:  " + plan.MountPoint);
            return 1;
        }
        output.WriteLine("Mounted.");
        output.WriteLine("Add this folder in WavWiz (Settings > Library > Music folders):");
        output.WriteLine("  " + plan.MountPoint);
        return 0;
    }

    static bool AskYes(TextReader input, TextWriter output, string prompt, bool defaultYes)
    {
        output.Write(prompt);
        var a = (input.ReadLine() ?? "").Trim().ToLowerInvariant();
        if (a.Length == 0) return defaultYes;
        return a is "y" or "yes";
    }
}

/// <summary>OS / file / mount operations for <see cref="LinuxShareSetup"/> (real or fake in tests).</summary>
public sealed class LinuxShareIo
{
    public const string FstabBackupSuffix = ".wavwiz-bak";
    public static readonly UnixFileMode ModeSecretUnix = UnixFileMode.UserRead | UnixFileMode.UserWrite;            // 0600
    public static readonly UnixFileMode ModeSecretDirUnix = UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute; // 0700

    public bool IsLinux { get; init; } = OperatingSystem.IsLinux();
    public bool IsRoot { get; init; } = OperatingSystem.IsLinux() && GetEuid() == 0;
    public Func<string, string?> ReadText { get; init; } = p => File.Exists(p) ? File.ReadAllText(p) : null;
    public Action<string, string> WriteText { get; init; } = (p, body) => ReplaceFileAtomically(p, body);
    public Action<string, int> CreateDirectory { get; init; } = CreateDirectoryWithMode;
    public Action<string, string> WriteSecret { get; init; } = WriteSecretFile;
    public Func<string, string?> Mount { get; init; } = mountPoint =>
    {
        try
        {
            var psi = new System.Diagnostics.ProcessStartInfo("/bin/mount", mountPoint) { RedirectStandardError = true, RedirectStandardOutput = true };
            using var pr = System.Diagnostics.Process.Start(psi);
            if (pr == null) return "could not start mount";
            pr.WaitForExit(30_000);
            return pr.ExitCode == 0 ? null : (pr.StandardError.ReadToEnd().Trim() is { Length: > 0 } e ? e : "mount exited " + pr.ExitCode);
        }
        catch (Exception e) { return e.Message; }
    };
    public Func<TextReader, TextWriter, string> ReadPassword { get; init; } = ReadPasswordConsole;

    /// <summary>Create or tighten a directory to <paramref name="mode"/> at creation when possible, then verify. Fails loudly if the mode cannot be set.</summary>
    public static void CreateDirectoryWithMode(string path, int mode)
    {
        var unix = (UnixFileMode)mode;
        if (OperatingSystem.IsWindows()) { Directory.CreateDirectory(path); return; }
        if (Directory.Exists(path)) File.SetUnixFileMode(path, unix);
        else Directory.CreateDirectory(path, unix);
        RequireUnixMode(path, unix);
    }

    /// <summary>Write a credentials file. New files are created 0600 (umask is not applied). An existing wider file is tightened before the secret is written. Fails loudly if 0600 cannot be set.</summary>
    public static void WriteSecretFile(string path, string body)
    {
        if (OperatingSystem.IsWindows()) { File.WriteAllText(path, body); return; }
        if (File.Exists(path))
        {
            File.SetUnixFileMode(path, ModeSecretUnix);
            RequireUnixMode(path, ModeSecretUnix);
        }
        var opts = new FileStreamOptions
        {
            Mode = File.Exists(path) ? FileMode.Truncate : FileMode.CreateNew,
            Access = FileAccess.Write,
            Share = FileShare.None,
            Options = FileOptions.WriteThrough
        };
        if (!File.Exists(path)) opts.UnixCreateMode = ModeSecretUnix;
        using (var fs = new FileStream(path, opts))
        using (var sw = new StreamWriter(fs, new UTF8Encoding(false)))
        {
            sw.Write(body);
            sw.Flush();
            fs.Flush(true);
        }
        RequireUnixMode(path, ModeSecretUnix);
    }

    /// <summary>Atomically replace a text file (for /etc/fstab): temp on the same filesystem, fsync, preserve mode and owner, then File.Move(overwrite). Keeps path + ".wavwiz-bak" when the original exists.</summary>
    public static void ReplaceFileAtomically(string path, string body, bool keepBackup = true)
    {
        var full = Path.GetFullPath(path);
        var dir = Path.GetDirectoryName(full) ?? ".";
        Directory.CreateDirectory(dir);
        var tmp = Path.Combine(dir, "." + Path.GetFileName(full) + ".wavwiz-tmp-" + Guid.NewGuid().ToString("N"));
        var existed = File.Exists(full);
        UnixFileMode mode = UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.GroupRead | UnixFileMode.OtherRead; // 0644
        uint? uid = null, gid = null;
        if (existed)
        {
            if (!OperatingSystem.IsWindows())
            {
                mode = File.GetUnixFileMode(full);
                if (TryGetOwner(full) is { } o) { uid = o.Uid; gid = o.Gid; }
            }
            if (keepBackup) File.Copy(full, full + FstabBackupSuffix, overwrite: true);
        }
        try
        {
            var opts = new FileStreamOptions
            {
                Mode = FileMode.CreateNew,
                Access = FileAccess.Write,
                Share = FileShare.None,
                Options = FileOptions.WriteThrough
            };
            if (!OperatingSystem.IsWindows()) opts.UnixCreateMode = mode;
            using (var fs = new FileStream(tmp, opts))
            using (var sw = new StreamWriter(fs, new UTF8Encoding(false)))
            {
                sw.Write(body);
                sw.Flush();
                fs.Flush(true);
            }
            if (!OperatingSystem.IsWindows())
            {
                File.SetUnixFileMode(tmp, mode);
                RequireUnixMode(tmp, mode);
                if (uid is uint u && gid is uint g && chown(tmp, u, g) != 0)
                    throw new IOException("Could not preserve the owner of " + full + " (errno " + Marshal.GetLastPInvokeError() + ").");
            }
            File.Move(tmp, full, overwrite: true);
        }
        catch
        {
            try { if (File.Exists(tmp)) File.Delete(tmp); } catch { }
            throw;
        }
    }

    /// <summary>Fail loudly when a path's Unix mode is not exactly <paramref name="expected"/>.</summary>
    public static void RequireUnixMode(string path, UnixFileMode expected)
    {
        if (OperatingSystem.IsWindows()) return;
        var actual = File.GetUnixFileMode(path);
        if (actual != expected)
            throw new IOException("Could not set mode " + ToOctal(expected) + " on " + path + " (got " + ToOctal(actual) + ").");
    }

    public static string ToOctal(UnixFileMode mode) => Convert.ToString((int)mode, 8).PadLeft(4, '0');

    public static (uint Uid, uint Gid)? TryGetOwner(string path)
    {
        if (OperatingSystem.IsWindows()) return null;
        var buf = new StatBuf();
        if (lstat(path, out buf) != 0) return null;
        return (buf.st_uid, buf.st_gid);
    }


    static string ReadPasswordConsole(TextReader input, TextWriter output)
    {
        if (!OperatingSystem.IsLinux() || input != Console.In) return input.ReadLine() ?? "";
        var sb = new StringBuilder();
        try
        {
            var psi = new System.Diagnostics.ProcessStartInfo("/bin/stty", "-echo") { RedirectStandardError = true };
            System.Diagnostics.Process.Start(psi)?.WaitForExit(2000);
        }
        catch { }
        try
        {
            while (true)
            {
                var k = Console.ReadKey(true);
                if (k.Key == ConsoleKey.Enter) break;
                if (k.Key == ConsoleKey.Backspace) { if (sb.Length > 0) sb.Length--; continue; }
                if (!char.IsControl(k.KeyChar)) sb.Append(k.KeyChar);
            }
        }
        finally
        {
            try { System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo("/bin/stty", "echo") { RedirectStandardError = true })?.WaitForExit(2000); } catch { }
        }
        return sb.ToString();
    }

    [DllImport("libc", SetLastError = true)] static extern uint geteuid();
    [DllImport("libc", SetLastError = true)] static extern int chown(string path, uint owner, uint group);
    [DllImport("libc", SetLastError = true)] static extern int lstat(string path, out StatBuf buf);

    [StructLayout(LayoutKind.Sequential, Size = 256)]
    struct StatBuf
    {
        public ulong st_dev;
        public ulong st_ino;
        public ulong st_nlink;
        public uint st_mode;
        public uint st_uid;
        public uint st_gid;
    }

    public static uint GetEuid()
    {
        try { if (OperatingSystem.IsLinux()) return geteuid(); } catch { }
        return 0;
    }
}
