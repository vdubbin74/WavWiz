using System.Net.Sockets;
using System.Text;
namespace WavWiz.Core.Dlna;

/// <summary>
/// Onkyo / Integra / Pioneer eISCP (ISCP over Ethernet). Format from the Integra Serial Communication Protocol
/// for AV Receiver, v1.15 (31 Aug 2009): TCP port 60128, a 16-byte big-endian header (magic "ISCP", header size
/// 0x00000010, data size, version 0x01, reserved 0x000000), then the ISCP message. The message is '!' + unit type
/// '1' (receiver) + command + parameter; this implementation terminates with CR (0x0D), which the official doc
/// allows (end character is [EOF], [EOF][CR], or [EOF][CR][LF] depending on model) and which the widely used
/// onkyo-eiscp clients send. Commands used here: PWR01 (system on) and SLI2B (NETWORK / NET). Never PWR00.
/// </summary>
public static class Eiscp
{
    public const int Port = 60128;
    public const string PowerOn = "PWR01", NetInput = "SLI2B";
    public static TimeSpan Timeout { get; set; } = TimeSpan.FromSeconds(2);
    /// <summary>Official note: leave at least 50 ms between messages on one connection.</summary>
    public static TimeSpan Gap { get; set; } = TimeSpan.FromMilliseconds(80);
    /// <summary>Tests inject a stream; production opens a TCP connection to port 60128.</summary>
    public static Func<string, int, CancellationToken, Task<global::System.IO.Stream>>? Open { get; set; }

    /// <summary>Pure: one eISCP packet for a 3-character command plus parameter (e.g. PWR01, SLI2B). Never used for PWR00.</summary>
    public static byte[] Packet(string command)
    {
        if (string.IsNullOrWhiteSpace(command)) throw new ArgumentException("command is required", nameof(command));
        if (command.StartsWith("PWR00", StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("eISCP must not send power-off (PWR00)");
        var data = Encoding.ASCII.GetBytes("!1" + command + "\r");
        var pkt = new byte[16 + data.Length];
        Encoding.ASCII.GetBytes("ISCP").CopyTo(pkt, 0);
        WriteBe32(pkt, 4, 16);
        WriteBe32(pkt, 8, data.Length);
        pkt[12] = 1;
        data.CopyTo(pkt, 16);
        return pkt;
    }

    /// <summary>Pure: Onkyo / Pioneer / Integra, including common model prefixes when the manufacturer string is missing.</summary>
    public static bool IsFamily(string? manufacturer, string? model = null, string? name = null, string? kind = null)
    {
        static bool Brand(string? s) =>
            s != null && (s.Contains("onkyo", StringComparison.OrdinalIgnoreCase) || s.Contains("pioneer", StringComparison.OrdinalIgnoreCase) || s.Contains("integra", StringComparison.OrdinalIgnoreCase));
        if (Brand(manufacturer) || Brand(model) || Brand(name) || Brand(kind)) return true;
        var t = ((model ?? "") + " " + (name ?? "")).Trim();
        return t.Length > 0 && System.Text.RegularExpressions.Regex.IsMatch(t, @"\b(TX-N[RS]|TX-RZ|TX-SR|TX-DS|DTR-|DTX-|VSX-|SC-LX)", System.Text.RegularExpressions.RegexOptions.IgnoreCase);
    }

    /// <summary>PWR01, then SLI2B, each once, on one TCP connection. Short timeout. Never sends PWR00.</summary>
    public static async Task SendWakeAsync(string host, CancellationToken ct = default, Action<string>? log = null)
    {
        if (string.IsNullOrWhiteSpace(host)) throw new ArgumentException("host is required", nameof(host));
        using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        if (Timeout > TimeSpan.Zero) cts.CancelAfter(Timeout);
        var open = Open ?? DefaultOpen;
        await using var stream = await open(host, Port, cts.Token);
        var pwr = Packet(PowerOn);
        await stream.WriteAsync(pwr, cts.Token);
        await stream.FlushAsync(cts.Token);
        if (Gap > TimeSpan.Zero) await Task.Delay(Gap, cts.Token);
        var sli = Packet(NetInput);
        await stream.WriteAsync(sli, cts.Token);
        await stream.FlushAsync(cts.Token);
        log?.Invoke($"eISCP wake PWR01 + SLI2B (NET) to {host}:{Port}");
    }

    static async Task<global::System.IO.Stream> DefaultOpen(string host, int port, CancellationToken ct)
    {
        var c = new TcpClient();
        try
        {
            using var reg = ct.Register(() => { try { c.Close(); } catch { } });
            await c.ConnectAsync(host, port, ct);
            c.NoDelay = true;
            return new TcpOwnStream(c);
        }
        catch { try { c.Dispose(); } catch { } throw; }
    }

    sealed class TcpOwnStream : global::System.IO.Stream
    {
        readonly TcpClient _c; readonly global::System.IO.Stream _inner;
        public TcpOwnStream(TcpClient c) { _c = c; _inner = c.GetStream(); }
        public override bool CanRead => _inner.CanRead; public override bool CanSeek => false; public override bool CanWrite => _inner.CanWrite;
        public override long Length => _inner.Length; public override long Position { get => _inner.Position; set => throw new NotSupportedException(); }
        public override void Flush() => _inner.Flush();
        public override Task FlushAsync(CancellationToken ct) => _inner.FlushAsync(ct);
        public override int Read(byte[] b, int o, int n) => _inner.Read(b, o, n);
        public override Task<int> ReadAsync(byte[] b, int o, int n, CancellationToken ct) => _inner.ReadAsync(b, o, n, ct);
        public override void Write(byte[] b, int o, int n) => _inner.Write(b, o, n);
        public override Task WriteAsync(byte[] b, int o, int n, CancellationToken ct) => _inner.WriteAsync(b, o, n, ct);
        public override ValueTask WriteAsync(ReadOnlyMemory<byte> b, CancellationToken ct = default) => _inner.WriteAsync(b, ct);
        public override long Seek(long o, SeekOrigin origin) => throw new NotSupportedException();
        public override void SetLength(long v) => throw new NotSupportedException();
        protected override void Dispose(bool d) { if (d) { try { _inner.Dispose(); } catch { } try { _c.Dispose(); } catch { } } base.Dispose(d); }
        public override async ValueTask DisposeAsync() { try { await _inner.DisposeAsync(); } catch { } try { _c.Dispose(); } catch { } }
    }

    static void WriteBe32(byte[] b, int i, int v)
    {
        b[i] = (byte)(v >> 24); b[i + 1] = (byte)(v >> 16); b[i + 2] = (byte)(v >> 8); b[i + 3] = (byte)v;
    }
}
