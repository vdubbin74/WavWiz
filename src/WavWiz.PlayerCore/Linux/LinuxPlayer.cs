using System.Text;
using System.Text.Json;
using WavWiz.Core;
using WavWiz.Core.Clock;
using WavWiz.PlayerCore.Discovery;
namespace WavWiz.PlayerCore.Linux;

/// <summary>
/// 0.8.0 Linux Player settings (player.json). Folder: $WAVWIZ_PLAYER_DIR, else $XDG_CONFIG_HOME/wavwiz-player, else ~/.config/wavwiz-player.
/// The system service (Pi OS Lite) sets WAVWIZ_PLAYER_DIR=/var/lib/wavwiz-player.
/// </summary>
public sealed class LinuxPlayerSettings
{
    public string ServerHost { get; set; } = "";
    public string ServerId { get; set; } = "";
    public string ServerName { get; set; } = "";
    public int HttpPort { get; set; } = WavWizInfo.DefaultHttpPort;
    public int AudioPort { get; set; } = WavWizInfo.DefaultAudioPort;
    public string PlayerId { get; set; } = "";
    public string Name { get; set; } = Environment.MachineName;
    public string LinkType { get; set; } = "auto";
    /// <summary>Extra ALSA PCM names to offer as outputs (from ~/.asoundrc or /etc/asound.conf, e.g. a softvol).</summary>
    public string[] AlsaDevices { get; set; } = Array.Empty<string>();
    /// <summary>Offer this machine's capture devices as WavWiz inputs (Aux / S/PDIF / mic / what-you-hear).</summary>
    public bool Inputs { get; set; } = true;

    private static readonly JsonSerializerOptions J = new(JsonSerializerDefaults.Web) { WriteIndented = true };

    /// <summary>Pure: the settings folder from the environment.</summary>
    public static string ResolveDir(string? playerDir, string? xdgConfigHome, string? home)
    {
        if (!string.IsNullOrWhiteSpace(playerDir)) return playerDir;
        if (!string.IsNullOrWhiteSpace(xdgConfigHome)) return Path.Combine(xdgConfigHome, "wavwiz-player");
        return Path.Combine(string.IsNullOrWhiteSpace(home) ? "/tmp" : home, ".config", "wavwiz-player");
    }
    public static string DefaultDir => ResolveDir(Environment.GetEnvironmentVariable("WAVWIZ_PLAYER_DIR"), Environment.GetEnvironmentVariable("XDG_CONFIG_HOME"), Environment.GetEnvironmentVariable("HOME"));

    public static LinuxPlayerSettings Load(string dir)
    {
        Directory.CreateDirectory(dir);
        LinuxPlayerSettings? s = null; var f = Path.Combine(dir, "player.json");
        try { if (File.Exists(f)) s = JsonSerializer.Deserialize<LinuxPlayerSettings>(File.ReadAllText(f), J); } catch { /* unreadable: defaults */ }
        s ??= new LinuxPlayerSettings();
        if (string.IsNullOrWhiteSpace(s.PlayerId)) { s.PlayerId = Guid.NewGuid().ToString("N"); s.Save(dir); }
        return s;
    }

    public void Save(string dir)
    {
        Directory.CreateDirectory(dir);
        var f = Path.Combine(dir, "player.json"); var tmp = f + ".tmp";
        File.WriteAllText(tmp, JsonSerializer.Serialize(this, J), new UTF8Encoding(false)); File.Move(tmp, f, true);
    }

    public string ResolveLinkType()
    {
        if (LinkType is "ethernet" or "wifi") return LinkType;
        try
        {
            using var s = new System.Net.Sockets.Socket(System.Net.Sockets.AddressFamily.InterNetwork, System.Net.Sockets.SocketType.Dgram, System.Net.Sockets.ProtocolType.Udp);
            s.Connect(ServerHost, 9); var local = ((System.Net.IPEndPoint)s.LocalEndPoint!).Address;
            var nic = System.Net.NetworkInformation.NetworkInterface.GetAllNetworkInterfaces().FirstOrDefault(n => n.GetIPProperties().UnicastAddresses.Any(a => a.Address.Equals(local)));
            if (nic != null) return LinkKind(nic.Name, nic.NetworkInterfaceType == System.Net.NetworkInformation.NetworkInterfaceType.Wireless80211);
        }
        catch { }
        return "unknown";
    }
    /// <summary>Pure: Linux reports most Wi-Fi NICs as Ethernet type, so the name decides too (wlan0, wlp2s0).</summary>
    public static string LinkKind(string nicName, bool wireless) => wireless || nicName.StartsWith("wl", StringComparison.Ordinal) ? "wifi" : "ethernet";
}

/// <summary>
/// 0.8.0: the player token in a file only this user can read (0600, folder 0700) - the same protection ssh keys and NetworkManager secrets get.
/// (DPAPI has no Linux equivalent without a desktop keyring; a headless Pi has none.)
/// </summary>
public sealed class FileSecretStore : ISecretStore
{
    private readonly string _dir;
    public FileSecretStore(string dir) { _dir = dir; }
    private string PathFor(string name) => Path.Combine(_dir, name + ".secret");
    public string? Load(string name) { try { var p = PathFor(name); return File.Exists(p) ? File.ReadAllText(p).Trim() : null; } catch { return null; } }
    public void Save(string name, string value)
    {
        Directory.CreateDirectory(_dir);
        if (!OperatingSystem.IsWindows()) File.SetUnixFileMode(_dir, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute);
        var p = PathFor(name); var tmp = p + ".tmp";
        var opts = new FileStreamOptions { Mode = FileMode.Create, Access = FileAccess.Write };
        if (!OperatingSystem.IsWindows()) opts.UnixCreateMode = UnixFileMode.UserRead | UnixFileMode.UserWrite;
        using (var fs = new FileStream(tmp, opts)) fs.Write(Encoding.UTF8.GetBytes(value));
        File.Move(tmp, p, true);
    }
    public void Delete(string name) { try { File.Delete(PathFor(name)); } catch { } }
}

/// <summary>A parsed wavwiz-player command line.</summary>
public sealed record LinuxPlayerCommand(string Verb, string? Code = null, string? Server = null, int? Port = null, string? Name = null, string? Error = null);

/// <summary>
/// 0.8.0: the headless Linux / Raspberry Pi WavWiz Player (wavwiz-player). It is the same PlayerClient the Windows Player runs - sync, per-speaker
/// delay, volume, EQ / DSP, calibration, output switching all come from the server's zone model - with ALSA outputs, ALSA / PulseAudio capture
/// inputs and microphones, a 0600 token file and the server's web UI instead of a WebView2 window.
/// </summary>
public static class LinuxPlayer
{
    public const string Usage =
@"wavwiz-player - WavWiz speaker for Linux and Raspberry Pi

  wavwiz-player [run]                 play (needs pairing first; this is what the systemd service runs)
  wavwiz-player find                  list WavWiz servers on this network
  wavwiz-player pair <code> [--server <host>[:port]] [--name <speaker name>]
                                      pair with the 6-digit code from Settings > Devices > Pair a phone or a PC player
  wavwiz-player request [--server <host>[:port]] [--name <name>]
                                      ask the administrator to approve this speaker (no code)
  wavwiz-player outputs               list this machine's sound outputs
  wavwiz-player inputs                list this machine's audio inputs and microphones
  wavwiz-player status                show the saved server and whether this speaker is paired
  wavwiz-player unpair                forget the server and the saved token
  wavwiz-player open                  open the WavWiz web app in the browser (desktop)
  wavwiz-player --version";

    /// <summary>Pure: parse the command line.</summary>
    public static LinuxPlayerCommand Parse(IReadOnlyList<string> args)
    {
        if (args.Count == 0) return new("run");
        string verb = args[0].ToLowerInvariant(); string? code = null, server = null, name = null; int? port = null;
        if (verb is "-h" or "--help" or "help") return new("help");
        if (verb is "-v" or "--version" or "version") return new("version");
        if (verb is not ("run" or "find" or "pair" or "request" or "outputs" or "inputs" or "status" or "unpair" or "open")) return new("help", Error: "unknown command: " + args[0]);
        for (int i = 1; i < args.Count; i++)
        {
            var a = args[i];
            if (a is "--server" or "-s") { if (++i >= args.Count) return new("help", Error: "--server needs an address"); (server, port) = SplitHost(args[i]); if (server == null) return new("help", Error: "bad server address: " + args[i]); }
            else if (a is "--name" or "-n") { if (++i >= args.Count) return new("help", Error: "--name needs a value"); name = args[i].Trim(); }
            else if (verb == "pair" && code == null && !a.StartsWith('-')) code = new string(a.Where(char.IsDigit).ToArray());
            else return new("help", Error: "unexpected argument: " + a);
        }
        if (verb == "pair" && (code == null || code.Length != 6)) return new("help", Error: "pair needs the 6-digit pairing code");
        return new(verb, code, server, port, string.IsNullOrWhiteSpace(name) ? null : name);
    }

    /// <summary>Pure: "host", "host:port", "[v6]:port", bare IPv6.</summary>
    public static (string? Host, int? Port) SplitHost(string s)
    {
        s = s.Trim(); if (s.StartsWith("http://", StringComparison.OrdinalIgnoreCase)) s = s[7..]; s = s.TrimEnd('/');
        if (s.Length == 0) return (null, null);
        if (s.StartsWith('['))
        {
            int e = s.IndexOf(']'); if (e < 0) return (null, null);
            var h = s[1..e]; var rest = s[(e + 1)..];
            if (rest.StartsWith(':') && int.TryParse(rest[1..], out var p6) && p6 is > 0 and < 65536) return (h, p6);
            return rest.Length == 0 ? (h, null) : (null, null);
        }
        int c = s.LastIndexOf(':');
        if (c > 0 && s.IndexOf(':') == c) return int.TryParse(s[(c + 1)..], out var p) && p is > 0 and < 65536 ? (s[..c], p) : (null, null);
        return (s, null);
    }

    public static int Main(string[] args, TextWriter? stdout = null)
    {
        var o = stdout ?? Console.Out; var cmd = Parse(args);
        if (cmd.Error != null) { Console.Error.WriteLine(cmd.Error); o.WriteLine(Usage); return 2; }
        var dir = LinuxPlayerSettings.DefaultDir;
        switch (cmd.Verb)
        {
            case "help": o.WriteLine(Usage); return 0;
            case "version": o.WriteLine($"{WavWizInfo.ProductName} Player {WavWizInfo.Version} (Linux)"); return 0;
            case "outputs":
                using (var outs = new AlsaOutputProvider(new StopwatchClock(), extraNames: LinuxPlayerSettings.Load(dir).AlsaDevices, poll: false))
                    foreach (var x in outs.List()) o.WriteLine($"{x.EndpointId,-36} {x.Kind,-8} {x.Name}");
                return 0;
            case "inputs":
                foreach (var d in new LinuxCaptureProvider(new StopwatchClock()).Devices()) o.WriteLine($"{d.Id,-36} {d.Kind,-8} {d.Name}");
                return 0;
            case "status":
            {
                var s = LinuxPlayerSettings.Load(dir); bool paired = new FileSecretStore(dir).Load("token") != null;
                o.WriteLine($"settings: {dir}\nserver:   {(s.ServerHost.Length > 0 ? $"{s.ServerHost}:{s.HttpPort} {s.ServerName}" : "(none)")}\nspeaker:  {s.Name} ({s.PlayerId})\npaired:   {(paired ? "yes" : "no - run: wavwiz-player pair <code>")}");
                return 0;
            }
            case "unpair":
            {
                var s = LinuxPlayerSettings.Load(dir); var sec = new FileSecretStore(dir); sec.Delete("token"); sec.Delete("uitoken");
                s.ServerHost = ""; s.ServerId = ""; s.ServerName = ""; s.Save(dir); o.WriteLine("Forgot the server. Pair again with: wavwiz-player pair <code>"); return 0;
            }
            case "find":
            {
                var l = ServerFinder.FindAsync(TimeSpan.FromSeconds(3)).GetAwaiter().GetResult();
                if (l.Count == 0) { o.WriteLine("No WavWiz server answered. Is it on, and on the same network? You can give the address with --server."); return 1; }
                foreach (var b in l) o.WriteLine($"{b.Host}:{b.HttpPort}  {b.Name}  ({b.Version})");
                return 0;
            }
            case "open":
            {
                var s = LinuxPlayerSettings.Load(dir); if (s.ServerHost.Length == 0) { o.WriteLine("Not paired yet."); return 1; }
                var url = $"http://{(s.ServerHost.Contains(':') ? $"[{s.ServerHost}]" : s.ServerHost)}:{s.HttpPort}/";
                try { System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo("xdg-open", url) { UseShellExecute = false })?.Dispose(); } catch { o.WriteLine(url); }
                return 0;
            }
            case "pair": case "request": return PairAsync(cmd, dir, o).GetAwaiter().GetResult();
            default: return RunAsync(dir, o).GetAwaiter().GetResult();
        }
    }

    /// <summary>Pure: which server to pair with - the --server address, else the saved one, else the only one discovery found.</summary>
    public static (string? Host, int Port, string? Error) PickServer(LinuxPlayerCommand cmd, LinuxPlayerSettings s, IReadOnlyList<WavWiz.Core.Discovery.ServerBeacon> found)
    {
        if (cmd.Server != null) return (cmd.Server, cmd.Port ?? WavWizInfo.DefaultHttpPort, null);
        if (s.ServerHost.Length > 0) return (s.ServerHost, s.HttpPort, null);
        if (found.Count == 1) return (found[0].Host, found[0].HttpPort > 0 ? found[0].HttpPort : WavWizInfo.DefaultHttpPort, null);
        return (null, 0, found.Count == 0
            ? "No WavWiz server found on this network. Give its address: --server <host>"
            : "Several WavWiz servers answered; choose one with --server: " + string.Join(", ", found.Select(b => $"{b.Host} ({b.Name})")));
    }

    /// <summary>pair / request: saves the token (0600) and the server in <paramref name="dir"/>.</summary>
    public static async Task<int> PairAsync(LinuxPlayerCommand cmd, string dir, TextWriter o)
    {
        var s = LinuxPlayerSettings.Load(dir); var sec = new FileSecretStore(dir);
        var found = cmd.Server == null && s.ServerHost.Length == 0 ? await ServerFinder.FindAsync(TimeSpan.FromSeconds(3)) : new List<WavWiz.Core.Discovery.ServerBeacon>();
        var (host, port, err) = PickServer(cmd, s, found);
        if (host == null) { Console.Error.WriteLine(err); return 1; }
        if (cmd.Name != null) s.Name = cmd.Name;
        PairResult r;
        if (cmd.Verb == "pair") r = await PairingClient.PairAsync(host, port, s.PlayerId, s.Name, cmd.Code);
        else
        {
            var req = await PairingClient.RequestApprovalAsync(host, port, s.PlayerId, s.Name, Environment.MachineName);
            if (req.Id == null || req.Secret == null) { Console.Error.WriteLine(req.Error ?? "The server did not accept the request."); return 1; }
            o.WriteLine($"Asked {host} to approve \"{s.Name}\". Check that the admin screen shows the code {req.Match} and press Approve there (waiting up to 5 minutes)...");
            r = new PairResult(null, "The request expired. Run it again, or pair with a code.");
            for (var until = DateTime.UtcNow.AddMinutes(5); DateTime.UtcNow < until; await Task.Delay(2000))
            {
                var a = await PairingClient.PollApprovalAsync(host, port, req.Id, req.Secret);
                if (a.Status == "approved" && a.Result != null) { r = a.Result; break; }
                if (a.Status is "denied" or "expired") { r = new PairResult(null, a.Status == "denied" ? "The administrator said no." : "The request expired."); break; }
            }
        }
        if (r.Token == null) { Console.Error.WriteLine("Pairing failed: " + r.Error); return 1; }
        sec.Save("token", r.Token);
        // the speaker's own web session (MPRIS controls use it), same rule as the Windows Player
        switch (PairingClient.WindowTokenStep(r.UiToken, PairingClient.IsThisMachine(host))) { case WindowTokenAction.Save: sec.Save("uitoken", r.UiToken!); break; case WindowTokenAction.Delete: sec.Delete("uitoken"); break; }
        s.ServerHost = host; s.HttpPort = port; if (r.AudioPort > 0) s.AudioPort = r.AudioPort;
        var who = await PairingClient.WhoAreYouAsync(host, port);
        if (who.Id != null) { s.ServerId = who.Id; s.ServerName = who.Name ?? ""; }
        s.Save(dir);
        o.WriteLine($"Paired with {s.ServerName} ({host}). This speaker is \"{s.Name}\". Start it with: systemctl --user enable --now wavwiz-player   (or the system service on a Pi)");
        return 0;
    }

    /// <summary>The speaker: runs until SIGTERM / SIGINT or <paramref name="stop"/>. Exit 3 = not paired (systemd does not restart it).</summary>
    public static async Task<int> RunAsync(string dir, TextWriter o, CancellationToken stop = default, string procAsound = "/proc/asound", Action<PlayerClient>? started = null)
    {
        var s = LinuxPlayerSettings.Load(dir); var sec = new FileSecretStore(dir);
        if (sec.Load("token") == null || s.ServerHost.Length == 0)
        {
            Console.Error.WriteLine("This speaker is not paired yet. Run: wavwiz-player pair <6-digit code>   (or: wavwiz-player request)");
            return 3;   // the systemd units use RestartPreventExitStatus=3, so an unpaired player does not restart in a loop
        }
        if (!AlsaNative.Available) { Console.Error.WriteLine("ALSA (libasound.so.2) is not installed: sudo apt install libasound2t64 (or libasound2)."); return 4; }
        void Log(string m) { lock (o) o.WriteLine($"{DateTimeOffset.Now:yyyy-MM-dd HH:mm:ss} {m}"); }
        var clock = new StopwatchClock();
        using var outputs = new AlsaOutputProvider(clock, procAsound, s.AlsaDevices);
        var capture = s.Inputs ? new LinuxCaptureProvider(clock, Log, procAsound) : null;
        using var cts = CancellationTokenSource.CreateLinkedTokenSource(stop);
        using var term = System.Runtime.InteropServices.PosixSignalRegistration.Create(System.Runtime.InteropServices.PosixSignal.SIGTERM, c => { c.Cancel = true; Log("stopping (SIGTERM)"); cts.Cancel(); });
        using var intr = System.Runtime.InteropServices.PosixSignalRegistration.Create(System.Runtime.InteropServices.PosixSignal.SIGINT, c => { c.Cancel = true; cts.Cancel(); });
        await using var client = new PlayerClient(new PlayerClientOptions
        {
            Host = s.ServerHost, HostProvider = () => s.ServerHost, AudioPort = s.AudioPort, PlayerId = s.PlayerId, Name = s.Name, LinkType = s.ResolveLinkType(),
            Token = () => sec.Load("token"), Clock = clock, Outputs = outputs, Mics = capture, Inputs = capture, CacheFile = Path.Combine(dir, "zone-cache.json"),
        });
        if (capture != null) capture.ActiveOutput = () => client.State.ActiveOutputId;
        client.Log += Log;
        string last = "";
        client.StateChanged += st => { var line = $"{(st.Connected ? "connected" : "offline")}: {st.Status}{(st.Error != null ? " - " + st.Error : "")}"; if (line != last) { last = line; Log(line); } };
        outputs.DevicesChanged += () => { try { _ = client.SendOutputsAsync("devices"); } catch { } };
        Log($"{WavWizInfo.ProductName} Player {WavWizInfo.Version} (Linux) \"{s.Name}\" -> {s.ServerHost}:{s.AudioPort}; outputs: {string.Join(", ", outputs.List().Select(x => $"{x.Name} [{x.Kind}]"))}");
        // A newer server address found by discovery (DHCP change) is picked up for the next reconnect.
        _ = Task.Run(async () =>
        {
            while (!cts.IsCancellationRequested)
            {
                try { await Task.Delay(TimeSpan.FromMinutes(1), cts.Token); } catch { break; }
                if (client.State.Connected || s.ServerId.Length == 0) continue;
                try { var b = (await ServerFinder.FindAsync(TimeSpan.FromSeconds(2), ct: cts.Token)).FirstOrDefault(x => x.Id == s.ServerId); if (b != null && b.Host != s.ServerHost) { Log($"server moved: {s.ServerHost} -> {b.Host}"); s.ServerHost = b.Host; s.Save(dir); } } catch { }
            }
        });
        // Desktop media keys / lock-screen widgets / playerctl through MPRIS (user service only: a system service has no session bus).
        MprisService? mpris = null;
        if (!string.IsNullOrEmpty(Environment.GetEnvironmentVariable("DBUS_SESSION_BUS_ADDRESS")) && Environment.GetEnvironmentVariable("WAVWIZ_MPRIS") != "0")
            _ = Task.Run(async () =>
            {
                try
                {
                    await WindowSessionKeeper.EnsureAsync(sec, s.ServerHost, s.HttpPort, cts.Token, Log);
                    if (sec.Load("uitoken") == null) Log("media keys: this speaker has no web session, so the desktop media widget shows the music but cannot control it (pair with the server's approval to get one)");
                    mpris = await MprisService.StartAsync(new ServerMprisBackend(() => s.ServerHost, () => s.HttpPort, () => sec.Load("uitoken")), Log, ct: cts.Token);
                    Log("media keys: MPRIS player " + MprisService.BusName + " is on the session bus");
                }
                catch (Exception e) { Log("media keys (MPRIS) not available: " + e.Message); }
            });
        started?.Invoke(client);
        try { await client.RunAsync(cts.Token); } catch (OperationCanceledException) { }
        if (mpris != null) await mpris.DisposeAsync();
        return 0;
    }
}
