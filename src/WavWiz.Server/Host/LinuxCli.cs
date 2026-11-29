using System.Net;
using System.Security.Cryptography.X509Certificates;
using WavWiz.Core;
using WavWiz.Server.Tls;
namespace WavWiz.Server.Host;

/// <summary>0.8.0: Linux / Pi subcommands of wavwiz-server (<c>add-share</c>, <c>https</c>) that run instead of starting the server.</summary>
public static class LinuxCli
{
    public static int Run(string[] args, TextReader? input = null, TextWriter? output = null, TextWriter? error = null, LinuxShareIo? io = null)
    {
        var stdin = input ?? Console.In;
        var stdout = output ?? Console.Out;
        var stderr = error ?? Console.Error;
        var cmd = args.Length > 0 ? args[0].Trim().ToLowerInvariant() : "";
        if (cmd is "-h" or "--help" or "help") { Help(stdout); return 0; }
        if (cmd == "add-share") return LinuxShareSetup.Run(stdin, stdout, stderr, io ?? new LinuxShareIo());
        if (cmd == "https") return HttpsStatus(stdout, stderr, args.Skip(1).ToArray());
        stderr.WriteLine("Unknown command: " + args[0]);
        Help(stderr);
        return 2;
    }

    public static void Help(TextWriter o)
    {
        o.WriteLine("WavWiz server commands:");
        o.WriteLine("  wavwiz-server                 start the server");
        o.WriteLine("  wavwiz-server --version");
        o.WriteLine("  sudo wavwiz-server add-share  mount an SMB or NFS music share (Linux / Pi)");
        o.WriteLine("  wavwiz-server https           show HTTPS / phone-trust status and the setup URL");
    }

    /// <summary>Prints the HTTP/HTTPS URLs, whether a local CA exists, the names on the certificate, and how to trust it on a phone.</summary>
    public static int HttpsStatus(TextWriter o, TextWriter err, string[] args)
    {
        var cfg = ServerConfig.Load();
        var ip = ListenIp(cfg);
        o.WriteLine($"{WavWizInfo.DisplayName} HTTPS status");
        o.WriteLine($"  HTTP:  http://{HostLabel(cfg, ip)}:{cfg.HttpPort}/");
        o.WriteLine($"  HTTPS: https://{HostLabel(cfg, ip)}:{cfg.HttpsPort}/");
        var ca = new LocalCa(cfg.DataDir);
        if (!ca.Enabled)
        {
            o.WriteLine("  Certificate: not created yet.");
            o.WriteLine("  On a home-network bind the server creates one at first start. You can also open Settings > Devices > Phone & HTTPS");
            o.WriteLine("  (as administrator) and choose Set up secure connection.");
            return 0;
        }
        o.WriteLine("  Certificate: present (local CA).");
        o.WriteLine("  Root CA file: " + ca.CaCertPath);
        try
        {
            var dns = string.Join(", ", CertificateEndpoints.DnsNames());
            o.WriteLine("  Names on new certificates: " + dns);
        }
        catch { }
        if (ca.ServerCertExpires is { } exp) o.WriteLine("  Server certificate expires: " + exp.ToLocalTime().ToString("yyyy-MM-dd"));
        o.WriteLine();
        o.WriteLine("To stop a phone Home Screen app saying Not secure:");
        o.WriteLine("  1. On the phone, open the HTTP address above (same Wi-Fi as the server).");
        o.WriteLine("  2. Sign in, then go to Settings > Devices > Phone & HTTPS and follow the steps for that phone");
        o.WriteLine("     (download / install the WavWiz certificate profile, then trust it).");
        o.WriteLine("  3. After that, open the HTTPS address. The Home Screen app should show a lock, not Not secure.");
        o.WriteLine("  You can also open  http://{0}:{1}/phone  on the phone.".Replace("{0}", HostLabel(cfg, ip)).Replace("{1}", cfg.HttpPort.ToString()));
        if (OperatingSystem.IsWindows())
            o.WriteLine("  (This command works on Windows too; the usual place is still Settings > Devices > Phone & HTTPS.)");
        return 0;
    }

    static string HostLabel(ServerConfig cfg, IPAddress? ip)
    {
        var name = Environment.MachineName;
        if (!string.IsNullOrWhiteSpace(name)) return name.Contains('.') ? name : name + ".local";
        return ip?.ToString() ?? "127.0.0.1";
    }

    static IPAddress? ListenIp(ServerConfig cfg)
    {
        if (IPAddress.TryParse(cfg.BindAddress?.Trim('[', ']') ?? "", out var b) && !IPAddress.IsLoopback(b) && !b.Equals(IPAddress.Any) && !b.Equals(IPAddress.IPv6Any))
            return b;
        return WavWiz.Server.Net.NetworkHelper.ResolveAdvertise(cfg, IPAddress.TryParse(cfg.BindAddress?.Trim('[', ']') ?? "", out var b2) ? b2 : IPAddress.Any);
    }

}
