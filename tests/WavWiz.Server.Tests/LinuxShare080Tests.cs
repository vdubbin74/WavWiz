using WavWiz.Server.Host;
namespace WavWiz.Server.Tests;

/// <summary>0.8.0: wavwiz-server add-share planning (normalize, domain=, fstab, no duplicate lines).</summary>
public class LinuxShare080Tests
{
    [Fact]
    public void NormalizeSmbSource_accepts_UNC_and_slash_forms()
    {
        Assert.Equal("//NAS/Music", LinuxShareSetup.NormalizeSmbSource(@"\\NAS\Music"));
        Assert.Equal("//pcboxv2/Music", LinuxShareSetup.NormalizeSmbSource("//pcboxv2/Music"));
        Assert.Equal("//pcboxv2/Music", LinuxShareSetup.NormalizeSmbSource("pcboxv2/Music"));
        Assert.Null(LinuxShareSetup.NormalizeSmbSource("//nas"));
        Assert.Null(LinuxShareSetup.NormalizeSmbSource(""));
    }

    [Fact]
    public void NormalizeNfsSource_accepts_host_colon_and_nfs_url()
    {
        Assert.Equal("192.168.1.10:/export/music", LinuxShareSetup.NormalizeNfsSource("192.168.1.10:/export/music"));
        Assert.Equal("nas:/export/music", LinuxShareSetup.NormalizeNfsSource("nfs://nas/export/music"));
        Assert.Equal("nas:/export/music", LinuxShareSetup.NormalizeNfsSource("nas/export/music"));
        Assert.Null(LinuxShareSetup.NormalizeNfsSource("nas"));
    }

    [Fact]
    public void DefaultDomain_is_the_SMB_host_without_local()
    {
        Assert.Equal("PCBOXV2", LinuxShareSetup.DefaultDomain(@"\\PCBOXV2.local\Music"));
        Assert.Equal("PCBOXV2", LinuxShareSetup.DefaultDomain("//PCBOXV2/Music"));
        Assert.Equal("192.168.1.20", LinuxShareSetup.DefaultDomain("//192.168.1.20/Music"));
    }

    [Fact]
    public void SmbPlan_writes_cifs_fstab_with_creds_uid_ro_and_netdev()
    {
        var p = LinuxShareSetup.SmbPlan(@"\\PCBOXV2.local\Music", "music-ro", "secret", domain: null, mountName: null);
        Assert.Equal("smb", p.Kind);
        Assert.Equal("//PCBOXV2.local/Music", p.Source);
        Assert.Equal("cifs", p.FsType);
        Assert.Equal("/mnt/pcboxv2.local-music", p.MountPoint);
        Assert.Equal("/etc/wavwiz-premium/cifs/pcboxv2.local-music.cred", p.CredPath);
        Assert.Contains("credentials=" + p.CredPath, p.Options);
        Assert.Contains("uid=wavwiz", p.Options);
        Assert.Contains("gid=wavwiz", p.Options);
        Assert.Contains("ro", p.Options);
        Assert.Contains("iocharset=utf8", p.Options);
        Assert.Contains("_netdev", p.Options);
        Assert.Contains("nofail", p.Options);
        Assert.Contains("username=music-ro", p.CredBody);
        Assert.Contains("password=secret", p.CredBody);
        Assert.Contains("domain=PCBOXV2", p.CredBody);   // local Windows account: PC name, .local stripped
        var line = LinuxShareSetup.FstabLine(p);
        Assert.StartsWith("//PCBOXV2.local/Music /mnt/pcboxv2.local-music cifs ", line);
        Assert.EndsWith(" 0 0", line);
    }

    [Fact]
    public void NfsPlan_is_read_only_with_netdev_and_no_credentials()
    {
        var p = LinuxShareSetup.NfsPlan("192.168.1.10:/export/music", null);
        Assert.Equal("nfs", p.Kind);
        Assert.Equal("nfs", p.FsType);
        Assert.Null(p.CredPath);
        Assert.Null(p.CredBody);
        Assert.Equal("192.168.1.10:/export/music", p.Source);
        Assert.Equal("/mnt/192.168.1.10-export-music", p.MountPoint);
        Assert.Equal("ro,_netdev,nofail", p.Options);
    }

    [Fact]
    public void AppendFstab_does_not_duplicate_source_or_mount_point()
    {
        var p = LinuxShareSetup.SmbPlan("//nas/Music", "u", "p", "NAS", "music");
        var first = LinuxShareSetup.AppendFstab("# comment\n", p);
        Assert.Contains(LinuxShareSetup.FstabLine(p), first);
        Assert.Equal(first, LinuxShareSetup.AppendFstab(first, p));   // same source
        var other = LinuxShareSetup.SmbPlan("//other/Music", "u", "p", "OTHER", "music"); // same mount /mnt/music
        Assert.True(LinuxShareSetup.FstabAlreadyHas(first, other));
        Assert.Equal(first, LinuxShareSetup.AppendFstab(first, other));
        var blank = LinuxShareSetup.SmbPlan("//nas/Music", "u", "p", "NAS", "elsewhere");
        // source already present even if the mount name differs
        Assert.True(LinuxShareSetup.FstabAlreadyHas(first, blank));
        Assert.False(LinuxShareSetup.FstabAlreadyHas("# //nas/Music /mnt/music cifs defaults 0 0\n", p)); // comments ignored
    }

    [Fact]
    public void MountName_is_a_short_safe_folder_name()
    {
        Assert.Equal("pcboxv2-music", LinuxShareSetup.MountName(@"\\PCBOXV2\Music"));
        Assert.Equal("music", LinuxShareSetup.MountName("///"));
    }

    [Fact]
    public void Share_source_user_and_domain_reject_whitespace_hash_and_control_chars()
    {
        Assert.False(LinuxShareSetup.HasUnsafeShareInput("//nas/Music"));
        Assert.False(LinuxShareSetup.HasUnsafeShareInput("music-ro"));
        Assert.True(LinuxShareSetup.HasUnsafeShareInput("//nas/My Music"));
        Assert.True(LinuxShareSetup.HasUnsafeShareInput("//nas/Music#x"));
        Assert.True(LinuxShareSetup.HasUnsafeShareInput("u ser"));
        Assert.True(LinuxShareSetup.HasUnsafeShareInput("NA#S"));
        Assert.True(LinuxShareSetup.HasUnsafeShareInput("a\tb"));
        Assert.True(LinuxShareSetup.HasUnsafeShareInput("a\x01b"));

        var ex = Assert.Throws<ArgumentException>(() => LinuxShareSetup.SmbPlan("//nas/My Music", "u", "p", "NAS", "music"));
        Assert.Contains("share path", ex.Message);
        Assert.Throws<ArgumentException>(() => LinuxShareSetup.SmbPlan("//nas/Music#x", "u", "p", "NAS", "music"));
        Assert.Throws<ArgumentException>(() => LinuxShareSetup.SmbPlan("//nas/Music", "u ser", "p", "NAS", "music"));
        Assert.Throws<ArgumentException>(() => LinuxShareSetup.SmbPlan("//nas/Music", "u", "p", "NA#S", "music"));
        Assert.Throws<ArgumentException>(() => LinuxShareSetup.SmbPlan("//nas/Mus\u0001ic", "u", "p", "NAS", "music"));
        Assert.Throws<ArgumentException>(() => LinuxShareSetup.NfsPlan("192.168.1.10:/export/my music", null));
        // valid inputs still plan
        var p = LinuxShareSetup.SmbPlan("//nas/Music", "music-ro", "secret", "NAS", "music");
        Assert.Equal("//nas/Music", p.Source);
    }

    static string TempDir()
    {
        var d = Path.Combine(Path.GetTempPath(), "ww-share080-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(d);
        return d;
    }

    [Fact]
    public void WriteSecret_creates_0600_and_tightens_a_wider_existing_file_before_writing()
    {
        if (OperatingSystem.IsWindows()) return;
        var d = TempDir();
        var path = Path.Combine(d, "music.cred");
        LinuxShareIo.WriteSecretFile(path, "username=u\npassword=old\n");
        Assert.Equal(LinuxShareIo.ModeSecretUnix, File.GetUnixFileMode(path));
        Assert.Equal("username=u\npassword=old\n", File.ReadAllText(path));

        var wider = UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.GroupRead | UnixFileMode.OtherRead;
        File.SetUnixFileMode(path, wider);
        Assert.Equal(wider, File.GetUnixFileMode(path));
        LinuxShareIo.WriteSecretFile(path, "username=u\npassword=new\n");
        Assert.Equal(LinuxShareIo.ModeSecretUnix, File.GetUnixFileMode(path));
        Assert.Equal("username=u\npassword=new\n", File.ReadAllText(path));
    }

    [Fact]
    public void CreateDirectory_sets_0700_at_creation_and_tightens_a_wider_existing_dir()
    {
        if (OperatingSystem.IsWindows()) return;
        var d = Path.Combine(TempDir(), "cifs");
        LinuxShareIo.CreateDirectoryWithMode(d, LinuxShareSetup.ModeSecretDir);
        Assert.Equal(LinuxShareIo.ModeSecretDirUnix, File.GetUnixFileMode(d));

        var wider = UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute
                  | UnixFileMode.GroupRead | UnixFileMode.GroupExecute
                  | UnixFileMode.OtherRead | UnixFileMode.OtherExecute;
        File.SetUnixFileMode(d, wider);
        LinuxShareIo.CreateDirectoryWithMode(d, LinuxShareSetup.ModeSecretDir);
        Assert.Equal(LinuxShareIo.ModeSecretDirUnix, File.GetUnixFileMode(d));
    }

    [Fact]
    public void RequireUnixMode_fails_loudly_when_the_mode_cannot_be_set()
    {
        if (OperatingSystem.IsWindows()) return;
        var path = Path.Combine(TempDir(), "wide.cred");
        File.WriteAllText(path, "x");
        File.SetUnixFileMode(path, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.GroupRead | UnixFileMode.OtherRead);
        var ex = Assert.Throws<IOException>(() => LinuxShareIo.RequireUnixMode(path, LinuxShareIo.ModeSecretUnix));
        Assert.Contains("0600", ex.Message);
        Assert.Contains("0644", ex.Message);
    }

    [Fact]
    public void ReplaceFileAtomically_preserves_mode_and_owner_keeps_a_backup_and_leaves_no_temp()
    {
        if (OperatingSystem.IsWindows()) return;
        var d = TempDir();
        var path = Path.Combine(d, "fstab");
        File.WriteAllText(path, "# old\n");
        var mode = UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.GroupRead; // 0640
        File.SetUnixFileMode(path, mode);
        var owner = LinuxShareIo.TryGetOwner(path);
        Assert.NotNull(owner);

        LinuxShareIo.ReplaceFileAtomically(path, "new line\n");
        Assert.Equal("new line\n", File.ReadAllText(path));
        Assert.Equal("# old\n", File.ReadAllText(path + LinuxShareIo.FstabBackupSuffix));
        Assert.Equal(mode, File.GetUnixFileMode(path));
        Assert.Equal(owner, LinuxShareIo.TryGetOwner(path));
        Assert.Empty(Directory.GetFiles(d, "*.wavwiz-tmp-*"));
        Assert.Empty(Directory.GetFiles(d, ".*.wavwiz-tmp-*"));
    }

    [Fact]
    public void Default_WriteText_uses_atomic_replace()
    {
        if (OperatingSystem.IsWindows()) return;
        var d = TempDir();
        var path = Path.Combine(d, "fstab");
        File.WriteAllText(path, "old\n");
        new LinuxShareIo().WriteText(path, "appended\n");
        Assert.Equal("appended\n", File.ReadAllText(path));
        Assert.True(File.Exists(path + LinuxShareIo.FstabBackupSuffix));
    }
}
