using System.Buffers.Binary;
using System.Net.Sockets;
using System.Text;
namespace WavWiz.PlayerCore.Linux;

/// <summary>A D-Bus object path value (signature 'o').</summary>
public sealed record DBusObjectPath(string Path);

/// <summary>One D-Bus message (header fields that WavWiz uses + body values).</summary>
public sealed class DBusMessage
{
    public const byte MethodCall = 1, MethodReturn = 2, Error = 3, Signal = 4;
    public const byte NoReplyExpected = 1;
    public byte Type; public byte Flags; public uint Serial;
    public string? Path, Interface, Member, ErrorName, Destination, Sender, Signature;
    public uint? ReplySerial;
    public List<object> Body { get; } = new();
}

/// <summary>
/// 0.8.0: the small part of the D-Bus wire protocol the Linux Player's MPRIS service needs (no NuGet dependency), written from the D-Bus
/// Specification (https://dbus.freedesktop.org/doc/dbus-specification.html, "Message Protocol" + "Marshaling"): little-endian messages,
/// header = yyyyuua(yv) padded to 8, alignment y/g 1, b/i/u 4, x/d 8, s/o 4 (u32 length + UTF-8 + NUL), g (u8 length + NUL), a 4 (u32 byte length,
/// then padding to the element alignment), struct / dict entry 8, v = signature then value. Supported value types: y b i u x d s o g as a{sv} v.
/// C# values: byte, bool, int, uint, long, double, string, DBusObjectPath, string[], IDictionary&lt;string, object&gt; (a{sv}).
/// </summary>
public static class DBusWire
{
    // ---------- writing ----------
    private sealed class W
    {
        public readonly List<byte> B = new();
        public void Pad(int a) { while (B.Count % a != 0) B.Add(0); }
        public void U32(uint v) { Pad(4); Span<byte> t = stackalloc byte[4]; BinaryPrimitives.WriteUInt32LittleEndian(t, v); B.AddRange(t.ToArray()); }
        public void I64(long v) { Pad(8); Span<byte> t = stackalloc byte[8]; BinaryPrimitives.WriteInt64LittleEndian(t, v); B.AddRange(t.ToArray()); }
        public void F64(double v) { Pad(8); Span<byte> t = stackalloc byte[8]; BinaryPrimitives.WriteDoubleLittleEndian(t, v); B.AddRange(t.ToArray()); }
        public void Str(string s) { var b = Encoding.UTF8.GetBytes(s); U32((uint)b.Length); B.AddRange(b); B.Add(0); }
        public void Sig(string s) { var b = Encoding.ASCII.GetBytes(s); B.Add((byte)b.Length); B.AddRange(b); B.Add(0); }
    }

    /// <summary>The D-Bus signature of a supported C# value.</summary>
    public static string SigOf(object v) => v switch
    {
        byte => "y", bool => "b", int => "i", uint => "u", long => "x", double => "d", string => "s", DBusObjectPath => "o",
        string[] => "as", IDictionary<string, object> => "a{sv}", DBusVariant => "v",
        _ => throw new NotSupportedException("D-Bus type for " + v.GetType().Name),
    };

    private static void Value(W w, object v)
    {
        switch (v)
        {
            case byte y: w.B.Add(y); break;
            case bool b: w.U32(b ? 1u : 0u); break;
            case int i: w.U32(unchecked((uint)i)); break;
            case uint u: w.U32(u); break;
            case long x: w.I64(x); break;
            case double d: w.F64(d); break;
            case string s: w.Str(s); break;
            case DBusObjectPath o: w.Str(o.Path); break;
            case DBusVariant dv: w.Sig(SigOf(dv.Value)); Value(w, dv.Value); break;
            case string[] arr:
            {
                w.U32(0); int lenAt = w.B.Count - 4; w.Pad(4); int start = w.B.Count;
                foreach (var s in arr) w.Str(s);
                BinaryPrimitives.WriteUInt32LittleEndian(System.Runtime.InteropServices.CollectionsMarshal.AsSpan(w.B).Slice(lenAt, 4), (uint)(w.B.Count - start));
                break;
            }
            case IDictionary<string, object> dict:
            {
                w.U32(0); int lenAt = w.B.Count - 4; w.Pad(8); int start = w.B.Count;
                foreach (var (k, val) in dict) { w.Pad(8); w.Str(k); w.Sig(SigOf(val)); Value(w, val); }
                BinaryPrimitives.WriteUInt32LittleEndian(System.Runtime.InteropServices.CollectionsMarshal.AsSpan(w.B).Slice(lenAt, 4), (uint)(w.B.Count - start));
                break;
            }
            default: throw new NotSupportedException("D-Bus type for " + v.GetType().Name);
        }
    }

    public static byte[] Encode(DBusMessage m)
    {
        var body = new W(); foreach (var v in m.Body) Value(body, v);
        string sig = string.Concat(m.Body.Select(SigOf));
        var h = new W();
        h.B.Add((byte)'l'); h.B.Add(m.Type); h.B.Add(m.Flags); h.B.Add(1);
        h.U32((uint)body.B.Count); h.U32(m.Serial);
        var fields = new List<(byte, object)>();
        if (m.Path != null) fields.Add((1, new DBusObjectPath(m.Path)));
        if (m.Interface != null) fields.Add((2, m.Interface));
        if (m.Member != null) fields.Add((3, m.Member));
        if (m.ErrorName != null) fields.Add((4, m.ErrorName));
        if (m.ReplySerial is uint rs) fields.Add((5, rs));
        if (m.Destination != null) fields.Add((6, m.Destination));
        if (m.Sender != null) fields.Add((7, m.Sender));
        if (sig.Length > 0) fields.Add((8, new DBusSignature(sig)));
        h.U32(0); int lenAt = h.B.Count - 4; h.Pad(8); int start = h.B.Count;
        foreach (var (code, val) in fields)
        {
            h.Pad(8); h.B.Add(code);
            if (val is DBusSignature g) { h.Sig("g"); h.Sig(g.Value); } else { h.Sig(SigOf(val)); Value(h, val); }
        }
        BinaryPrimitives.WriteUInt32LittleEndian(System.Runtime.InteropServices.CollectionsMarshal.AsSpan(h.B).Slice(lenAt, 4), (uint)(h.B.Count - start));
        h.Pad(8);
        h.B.AddRange(body.B);
        return h.B.ToArray();
    }

    private sealed record DBusSignature(string Value);

    // ---------- reading ----------
    /// <summary>Total length of the message that starts with these 16 bytes (header fields + padding + body).</summary>
    public static int TotalLength(ReadOnlySpan<byte> first16)
    {
        bool le = first16[0] == (byte)'l';
        uint body = le ? BinaryPrimitives.ReadUInt32LittleEndian(first16[4..]) : BinaryPrimitives.ReadUInt32BigEndian(first16[4..]);
        uint fields = le ? BinaryPrimitives.ReadUInt32LittleEndian(first16[12..]) : BinaryPrimitives.ReadUInt32BigEndian(first16[12..]);
        int hdr = 16 + (int)fields; hdr = (hdr + 7) & ~7;
        return checked(hdr + (int)body);
    }

    private sealed class R
    {
        public readonly byte[] B; public int P; public readonly bool Le;
        public R(byte[] b, bool le) { B = b; Le = le; }
        public void Align(int a) { P = (P + a - 1) / a * a; }
        public uint U32() { Align(4); var v = Le ? BinaryPrimitives.ReadUInt32LittleEndian(B.AsSpan(P)) : BinaryPrimitives.ReadUInt32BigEndian(B.AsSpan(P)); P += 4; return v; }
        public long I64() { Align(8); var v = Le ? BinaryPrimitives.ReadInt64LittleEndian(B.AsSpan(P)) : BinaryPrimitives.ReadInt64BigEndian(B.AsSpan(P)); P += 8; return v; }
        public double F64() { Align(8); var v = Le ? BinaryPrimitives.ReadDoubleLittleEndian(B.AsSpan(P)) : BinaryPrimitives.ReadDoubleBigEndian(B.AsSpan(P)); P += 8; return v; }
        public string Str() { int n = (int)U32(); var s = Encoding.UTF8.GetString(B, P, n); P += n + 1; return s; }
        public string Sig() { int n = B[P++]; var s = Encoding.ASCII.GetString(B, P, n); P += n + 1; return s; }
    }

    /// <summary>Splits a signature into complete types ("sa{sv}as" -> "s", "a{sv}", "as").</summary>
    public static List<string> SplitSignature(string sig)
    {
        var res = new List<string>(); int i = 0;
        while (i < sig.Length) { int s = i; i = SkipType(sig, i); res.Add(sig[s..i]); }
        return res;
    }
    private static int SkipType(string sig, int i)
    {
        char c = sig[i];
        if (c == 'a') return SkipType(sig, i + 1);
        if (c is '(' or '{') { char close = c == '(' ? ')' : '}'; i++; while (sig[i] != close) i = SkipType(sig, i); return i + 1; }
        return i + 1;
    }

    private static int AlignOf(char c) => c switch { 'y' or 'g' or 'v' => 1, 'n' or 'q' => 2, 'x' or 't' or 'd' or '(' or '{' => 8, _ => 4 };

    private static object Read(R r, string t)
    {
        switch (t[0])
        {
            case 'y': return r.B[r.P++];
            case 'b': return r.U32() != 0;
            case 'i': return unchecked((int)r.U32());
            case 'u': return r.U32();
            case 'x': return r.I64();
            case 't': return unchecked((ulong)r.I64());
            case 'd': return r.F64();
            case 's': return r.Str();
            case 'o': return new DBusObjectPath(r.Str());
            case 'g': return r.Sig();
            case 'v': { var s = r.Sig(); return new DBusVariant(Read(r, s)); }
            case 'a':
            {
                int len = (int)r.U32(); string et = t[1..]; r.Align(AlignOf(et[0])); int end = r.P + len;
                if (et.StartsWith('{'))
                {
                    var parts = SplitSignature(et[1..^1]); var d = new Dictionary<string, object>();
                    while (r.P < end) { r.Align(8); var k = Read(r, parts[0]); var v = Read(r, parts[1]); d[k.ToString()!] = v is DBusVariant dv ? dv.Value : v; }
                    return d;
                }
                var l = new List<object>(); while (r.P < end) l.Add(Read(r, et));
                return et == "s" ? l.Cast<string>().ToArray() : l;
            }
            case '(':
            {
                r.Align(8); var l = new List<object>(); foreach (var p in SplitSignature(t[1..^1])) l.Add(Read(r, p)); return l;
            }
            default: throw new NotSupportedException("D-Bus type " + t);
        }
    }

    public static DBusMessage Decode(byte[] msg)
    {
        bool le = msg[0] == (byte)'l'; var r = new R(msg, le);
        var m = new DBusMessage { Type = msg[1], Flags = msg[2] };
        r.P = 4; uint bodyLen = r.U32(); m.Serial = r.U32();
        int flen = (int)r.U32(); int fend = r.P + flen;
        while (r.P < fend)
        {
            r.Align(8); byte code = msg[r.P++]; var sig = r.Sig(); var v = Read(r, sig);
            switch (code)
            {
                case 1: m.Path = ((DBusObjectPath)v).Path; break;
                case 2: m.Interface = (string)v; break;
                case 3: m.Member = (string)v; break;
                case 4: m.ErrorName = (string)v; break;
                case 5: m.ReplySerial = (uint)v; break;
                case 6: m.Destination = (string)v; break;
                case 7: m.Sender = (string)v; break;
                case 8: m.Signature = (string)v; break;
            }
        }
        r.Align(8);
        var body = new R(msg[r.P..(r.P + (int)bodyLen)], le);
        if (!string.IsNullOrEmpty(m.Signature)) foreach (var t in SplitSignature(m.Signature)) m.Body.Add(Read(body, t));
        return m;
    }

    /// <summary>Pure: the socket of a bus address ("unix:path=/run/user/1000/bus" or "unix:abstract=..."; the first usable entry of a ';' list).</summary>
    public static (string Path, bool Abstract)? ParseAddress(string? address)
    {
        if (string.IsNullOrWhiteSpace(address)) return null;
        foreach (var entry in address.Split(';'))
        {
            if (!entry.StartsWith("unix:", StringComparison.Ordinal)) continue;
            foreach (var kv in entry[5..].Split(','))
            {
                var eq = kv.IndexOf('='); if (eq < 0) continue;
                var k = kv[..eq]; var v = Uri.UnescapeDataString(kv[(eq + 1)..]);
                if (k == "path") return (v, false);
                if (k == "abstract") return (v, true);
            }
        }
        return null;
    }
}

/// <summary>A value sent as a D-Bus variant.</summary>
public sealed record DBusVariant(object Value);

/// <summary>
/// 0.8.0: a session-bus connection (Unix socket, SASL EXTERNAL with this user's uid, Hello) that can call methods, emit signals and receive
/// method calls. Single reader thread; writes are serialized.
/// </summary>
public sealed class DBusConnection : IDisposable
{
    private readonly Socket _sock; private readonly NetworkStream _ns; private readonly object _wl = new(); private uint _serial;
    private readonly System.Collections.Concurrent.ConcurrentDictionary<uint, TaskCompletionSource<DBusMessage>> _pending = new();
    public string? UniqueName { get; private set; }
    /// <summary>Incoming method calls (on the reader thread). Reply with <see cref="Reply"/> / <see cref="ReplyError"/>.</summary>
    public event Action<DBusMessage>? MethodCalled;
    public event Action<string>? Closed;

    private DBusConnection(Socket s) { _sock = s; _ns = new NetworkStream(s, true); }

    public static async Task<DBusConnection> ConnectSessionAsync(string? address = null, CancellationToken ct = default)
    {
        var a = DBusWire.ParseAddress(address ?? Environment.GetEnvironmentVariable("DBUS_SESSION_BUS_ADDRESS"))
            ?? throw new InvalidOperationException("no D-Bus session bus (DBUS_SESSION_BUS_ADDRESS is not set)");
        var s = new Socket(AddressFamily.Unix, SocketType.Stream, ProtocolType.Unspecified);
        // abstract socket names start with a NUL byte
        await s.ConnectAsync(new UnixDomainSocketEndPoint(a.Abstract ? "\0" + a.Path : a.Path), ct);
        var c = new DBusConnection(s);
        try { await c.AuthAsync(ct); } catch { c.Dispose(); throw; }
        c.StartReader();
        var hello = await c.CallAsync("org.freedesktop.DBus", "/org/freedesktop/DBus", "org.freedesktop.DBus", "Hello", ct: ct);
        c.UniqueName = hello.Body.Count > 0 ? hello.Body[0] as string : null;
        return c;
    }

    private async Task AuthAsync(CancellationToken ct)
    {
        uint uid = GetUid();
        var hex = Convert.ToHexString(Encoding.ASCII.GetBytes(uid.ToString())).ToLowerInvariant();
        await _ns.WriteAsync(new byte[] { 0 }, ct);
        await _ns.WriteAsync(Encoding.ASCII.GetBytes($"AUTH EXTERNAL {hex}\r\n"), ct);
        var line = await ReadLineAsync(ct);
        if (!line.StartsWith("OK ", StringComparison.Ordinal)) throw new IOException("D-Bus authentication failed: " + line);
        await _ns.WriteAsync(Encoding.ASCII.GetBytes("BEGIN\r\n"), ct);
    }
    [System.Runtime.InteropServices.DllImport("libc", EntryPoint = "getuid")] private static extern uint getuid();
    private static uint GetUid() { try { return getuid(); } catch { return 0; } }

    private async Task<string> ReadLineAsync(CancellationToken ct)
    {
        var sb = new StringBuilder(); var one = new byte[1];
        while (true)
        {
            if (await _ns.ReadAsync(one, ct) == 0) throw new IOException("D-Bus closed during authentication");
            if (one[0] == '\n') return sb.ToString().TrimEnd('\r');
            sb.Append((char)one[0]); if (sb.Length > 512) throw new IOException("D-Bus authentication: line too long");
        }
    }

    private void StartReader() => new Thread(ReadLoop) { IsBackground = true, Name = "dbus-reader" }.Start();

    private void ReadLoop()
    {
        string why = "closed";
        try
        {
            var head = new byte[16];
            while (true)
            {
                _ns.ReadExactly(head);
                int total = DBusWire.TotalLength(head);
                var msg = new byte[total]; head.CopyTo(msg, 0); _ns.ReadExactly(msg, 16, total - 16);
                var m = DBusWire.Decode(msg);
                if (m.Type is DBusMessage.MethodReturn or DBusMessage.Error && m.ReplySerial is uint rs && _pending.TryRemove(rs, out var tcs)) tcs.TrySetResult(m);
                else if (m.Type == DBusMessage.MethodCall) { try { MethodCalled?.Invoke(m); } catch (Exception e) { ReplyError(m, "org.freedesktop.DBus.Error.Failed", e.Message); } }
            }
        }
        catch (Exception e) { why = e.Message; }
        foreach (var p in _pending.Values) p.TrySetException(new IOException("D-Bus connection closed"));
        Closed?.Invoke(why);
    }

    public void Send(DBusMessage m)
    {
        lock (_wl) { m.Serial = ++_serial; var b = DBusWire.Encode(m); _ns.Write(b); }
    }

    public async Task<DBusMessage> CallAsync(string dest, string path, string iface, string member, IEnumerable<object>? args = null, CancellationToken ct = default)
    {
        var m = new DBusMessage { Type = DBusMessage.MethodCall, Destination = dest, Path = path, Interface = iface, Member = member };
        if (args != null) m.Body.AddRange(args);
        var tcs = new TaskCompletionSource<DBusMessage>(TaskCreationOptions.RunContinuationsAsynchronously);
        lock (_wl) { m.Serial = ++_serial; _pending[m.Serial] = tcs; _ns.Write(DBusWire.Encode(m)); }
        var r = await tcs.Task.WaitAsync(TimeSpan.FromSeconds(10), ct);
        if (r.Type == DBusMessage.Error) throw new IOException($"{r.ErrorName}: {(r.Body.Count > 0 ? r.Body[0] : "")}");
        return r;
    }

    public void Reply(DBusMessage call, params object[] values)
    {
        if ((call.Flags & DBusMessage.NoReplyExpected) != 0) return;
        var m = new DBusMessage { Type = DBusMessage.MethodReturn, ReplySerial = call.Serial, Destination = call.Sender }; m.Body.AddRange(values); Send(m);
    }
    public void ReplyError(DBusMessage call, string name, string text)
    {
        if ((call.Flags & DBusMessage.NoReplyExpected) != 0) return;
        var m = new DBusMessage { Type = DBusMessage.Error, ReplySerial = call.Serial, Destination = call.Sender, ErrorName = name }; m.Body.Add(text); Send(m);
    }
    public void Signal(string path, string iface, string member, params object[] values)
    {
        var m = new DBusMessage { Type = DBusMessage.Signal, Path = path, Interface = iface, Member = member }; m.Body.AddRange(values); Send(m);
    }

    public void Dispose() { try { _sock.Shutdown(SocketShutdown.Both); } catch { } _ns.Dispose(); }
}
