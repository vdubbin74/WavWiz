using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Text.RegularExpressions;
namespace WavWiz.Core.Dlna;

/// <summary>
/// 0.8.0: Wake-on-LAN for DLNA renderers that are not Onkyo / Pioneer / Integra (those use eISCP).
/// A magic packet is 6 × 0xFF followed by the MAC repeated 16 times, sent UDP port 9 to the subnet broadcast.
/// The MAC is learned from the ARP / neighbor table for the renderer's IP (add and presence). Tests inject Lookup and Send.
/// </summary>
public static class Wol
{
    public const int Port = 9;

    /// <summary>Tests supply a MAC for an IP (null = not in the table). Production reads ARP / the neighbor table.</summary>
    public static Func<string, string?>? Lookup { get; set; }
    /// <summary>Tests capture the packet, destination and port. Production sends a UDP datagram.</summary>
    public static Func<byte[], IPAddress, int, CancellationToken, Task>? Send { get; set; }

    /// <summary>Pure: LG / webOS, Samsung and Sony TVs — Wake-on-LAN defaults to on for these.</summary>
    public static bool IsTvBrand(string? manufacturer, string? model = null, string? name = null, string? kind = null)
    {
        static bool Hit(string? s)
        {
            if (string.IsNullOrWhiteSpace(s)) return false;
            if (s.Contains("webos", StringComparison.OrdinalIgnoreCase)) return true;
            if (s.Contains("lg electronics", StringComparison.OrdinalIgnoreCase)) return true;
            if (s.Contains("[lg]", StringComparison.OrdinalIgnoreCase)) return true;
            if (Regex.IsMatch(s, @"\blg\b", RegexOptions.IgnoreCase)) return true;
            if (s.Contains("samsung", StringComparison.OrdinalIgnoreCase) || s.Contains("tizen", StringComparison.OrdinalIgnoreCase)) return true;
            if (s.Contains("sony", StringComparison.OrdinalIgnoreCase) || s.Contains("bravia", StringComparison.OrdinalIgnoreCase)) return true;
            return false;
        }
        return Hit(manufacturer) || Hit(model) || Hit(name) || Hit(kind);
    }

    /// <summary>Pure: "AA:BB:CC:DD:EE:FF" (also accepts hyphens or no separators). Null if not a unicast MAC.</summary>
    public static string? NormalizeMac(string? s)
    {
        if (string.IsNullOrWhiteSpace(s)) return null;
        var hex = Regex.Replace(s, @"[^0-9A-Fa-f]", "");
        if (hex.Length != 12) return null;
        var bytes = new byte[6];
        for (int i = 0; i < 6; i++) bytes[i] = Convert.ToByte(hex.Substring(i * 2, 2), 16);
        if (bytes.All(b => b == 0) || bytes.All(b => b == 0xFF)) return null;
        if ((bytes[0] & 1) != 0) return null;   // multicast / broadcast
        return string.Join(':', bytes.Select(b => b.ToString("X2")));
    }

    /// <summary>Pure: 6 × 0xFF + the MAC repeated 16 times (102 bytes).</summary>
    public static byte[] MagicPacket(string mac)
    {
        var n = NormalizeMac(mac) ?? throw new ArgumentException("a unicast MAC is required", nameof(mac));
        var addr = new byte[6];
        for (int i = 0; i < 6; i++) addr[i] = Convert.ToByte(n.Substring(i * 3, 2), 16);
        var pkt = new byte[6 + 16 * 6];
        for (int i = 0; i < 6; i++) pkt[i] = 0xFF;
        for (int i = 0; i < 16; i++) Buffer.BlockCopy(addr, 0, pkt, 6 + i * 6, 6);
        return pkt;
    }

    /// <summary>Pure: IPv4 subnet broadcast. When <paramref name="mask"/> is null, a matching local interface is used, else /24.</summary>
    public static IPAddress SubnetBroadcast(IPAddress device, IPAddress? mask = null)
    {
        if (device.AddressFamily != AddressFamily.InterNetwork)
            throw new ArgumentException("Wake-on-LAN uses IPv4", nameof(device));
        var m = mask ?? MaskFor(device) ?? IPAddress.Parse("255.255.255.0");
        var a = device.GetAddressBytes();
        var b = m.GetAddressBytes();
        var o = new byte[4];
        for (int i = 0; i < 4; i++) o[i] = (byte)(a[i] | (byte)~b[i]);
        return new IPAddress(o);
    }

    static IPAddress? MaskFor(IPAddress device)
    {
        try
        {
            foreach (var n in NetworkInterface.GetAllNetworkInterfaces())
            {
                if (n.OperationalStatus != OperationalStatus.Up) continue;
                foreach (var u in n.GetIPProperties().UnicastAddresses)
                {
                    if (u.Address.AddressFamily != AddressFamily.InterNetwork || u.IPv4Mask == null) continue;
                    var a = device.GetAddressBytes(); var b = u.Address.GetAddressBytes(); var m = u.IPv4Mask.GetAddressBytes();
                    bool same = true;
                    for (int i = 0; i < 4; i++) if ((a[i] & m[i]) != (b[i] & m[i])) { same = false; break; }
                    if (same) return u.IPv4Mask;
                }
            }
        }
        catch { }
        return null;
    }

    /// <summary>MAC for <paramref name="ip"/> from the ARP / neighbor table, or the test hook.</summary>
    public static string? LookupMac(string ip)
    {
        if (string.IsNullOrWhiteSpace(ip)) return null;
        if (Lookup != null) return NormalizeMac(Lookup(ip));
        return NormalizeMac(FromProc(ip) ?? FromArpCmd(ip) ?? FromNeighbors(ip));
    }

    static string? FromProc(string ip)
    {
        try
        {
            if (!File.Exists("/proc/net/arp")) return null;
            foreach (var line in File.ReadLines("/proc/net/arp"))
            {
                var p = line.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries);
                if (p.Length < 4 || !string.Equals(p[0], ip, StringComparison.Ordinal)) continue;
                if (p.Length >= 3 && p[2] == "0x0") continue;   // incomplete
                return p[3];
            }
        }
        catch { }
        return null;
    }

    static string? FromArpCmd(string ip)
    {
        try
        {
            var psi = new System.Diagnostics.ProcessStartInfo
            {
                FileName = OperatingSystem.IsWindows() ? "arp" : "ip",
                Arguments = OperatingSystem.IsWindows() ? "-a " + ip : "neigh show " + ip,
                RedirectStandardOutput = true, RedirectStandardError = true, UseShellExecute = false, CreateNoWindow = true
            };
            using var p = System.Diagnostics.Process.Start(psi);
            if (p == null) return null;
            var text = p.StandardOutput.ReadToEnd();
            p.WaitForExit(1500);
            var m = Regex.Match(text, @"((?:[0-9A-Fa-f]{2}[-:]){5}[0-9A-Fa-f]{2})");
            return m.Success ? m.Groups[1].Value : null;
        }
        catch { return null; }
    }

    static string? FromNeighbors(string ip) => null;

    /// <summary>Send a magic packet to the device subnet broadcast (UDP 9). No-op without a unicast MAC and IPv4 host.</summary>
    public static async Task SendAsync(string mac, string host, CancellationToken ct = default, Action<string>? log = null)
    {
        var n = NormalizeMac(mac) ?? throw new ArgumentException("a unicast MAC is required", nameof(mac));
        if (!IPAddress.TryParse(host, out var ip) || ip.AddressFamily != AddressFamily.InterNetwork)
            throw new ArgumentException("Wake-on-LAN needs an IPv4 address", nameof(host));
        var pkt = MagicPacket(n);
        var dest = SubnetBroadcast(ip);
        var send = Send ?? DefaultSend;
        await send(pkt, dest, Port, ct);
        log?.Invoke($"Wake-on-LAN magic packet to {n} via {dest}:{Port}");
    }

    static async Task DefaultSend(byte[] packet, IPAddress dest, int port, CancellationToken ct)
    {
        using var u = new UdpClient();
        u.EnableBroadcast = true;
        await u.SendAsync(packet, new IPEndPoint(dest, port), ct);
    }
}
