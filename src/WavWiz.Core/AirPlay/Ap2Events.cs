using System.Text;

namespace WavWiz.Core.AirPlay;

/// <summary>Premium 0.1.6: one thing the speaker told WavWiz over the AirPlay 2 session. Kinds: "remote-command" (the speaker's own button / remote: a MediaRemote command such as
/// paus / play / plps / nitm / pitm, in <see cref="Command"/>), "event" (any other message on the event channel, Detail = what it said), "event-closed" (the event channel ended),
/// "rtsp-closed" (the control connection was closed by the speaker, e.g. a TEARDOWN or the speaker dropped the session), "feedback-failed" (the keep-alive stopped being answered).</summary>
public sealed record Ap2Event(string Kind, string Detail, string? Command = null);

/// <summary>Premium 0.1.6 (Trevor: the Sonos Era 100's buttons do not control WavWiz). In AirPlay 2 the speaker does NOT call the sender back with DACP; it sends what its own buttons did
/// over the EVENT channel (the TCP port named "eventPort" in SETUP, which the sender connects to): HAP-encrypted RTSP-style requests ("POST /command RTSP/1.0") with a binary-plist body
/// {type: "sendMediaRemoteCommand", value: "paus" | "play" | "plps" | "nitm" | "pitm" | "dvlc"} that the sender must answer with "RTSP/1.0 200 OK" (OwnTone's airplay_events.c does exactly this
/// for HomePods). This class frames, parses and answers those messages; the session's reader loop (<see cref="Ap2Session"/>) feeds it.</summary>
public static class Ap2Events
{
    /// <summary>The event channel keys for the SENDER: it encrypts with "Events-Read-Encryption-Key" and decrypts with "Events-Write-Encryption-Key" (the events channel is a reverse connection,
    /// so the names are the receiver's), both HKDF-SHA512 with salt "Events-Salt" from the pairing session key. Returns (key to write with, key to read with).</summary>
    public static (byte[] Write, byte[] Read) Keys(byte[] sessionKey) =>
        (System.Security.Cryptography.HKDF.DeriveKey(System.Security.Cryptography.HashAlgorithmName.SHA512, sessionKey, 32, Encoding.ASCII.GetBytes("Events-Salt"), Encoding.ASCII.GetBytes("Events-Read-Encryption-Key")),
         System.Security.Cryptography.HKDF.DeriveKey(System.Security.Cryptography.HashAlgorithmName.SHA512, sessionKey, 32, Encoding.ASCII.GetBytes("Events-Salt"), Encoding.ASCII.GetBytes("Events-Write-Encryption-Key")));

    /// <summary>One parsed message: the request line, CSeq, and the plist fields WavWiz cares about.</summary>
    public sealed record Message(string Method, string Path, int CSeq, string? Type, string? Value, string Summary);

    /// <summary>Takes one complete message (headers + Content-Length body) off the front of <paramref name="buf"/>; null while it is incomplete. Garbage past 64 KB is dropped.</summary>
    public static byte[]? TakeMessage(List<byte> buf)
    {
        if (buf.Count > 65536) { buf.Clear(); return null; }
        var arr = buf.ToArray(); int he = IndexOf(arr, "\r\n\r\n"); if (he < 0) return null;
        int hl = he + 4, cl = 0; var head = Encoding.ASCII.GetString(arr, 0, he);
        foreach (var l in head.Split("\r\n")) if (l.StartsWith("Content-Length:", StringComparison.OrdinalIgnoreCase) && int.TryParse(l[15..].Trim(), out var n)) cl = n;
        if (arr.Length < hl + cl) return null;
        buf.RemoveRange(0, hl + cl); return arr.AsSpan(0, hl + cl).ToArray();
    }
    static int IndexOf(byte[] a, string s) { var p = Encoding.ASCII.GetBytes(s); for (int i = 0; i + p.Length <= a.Length; i++) { int k = 0; while (k < p.Length && a[i + k] == p[k]) k++; if (k == p.Length) return i; } return -1; }

    public static Message Parse(byte[] msg)
    {
        int he = IndexOf(msg, "\r\n\r\n"); var head = Encoding.ASCII.GetString(msg, 0, he < 0 ? msg.Length : he); var lines = head.Split("\r\n");
        var first = lines[0].Split(' '); int cseq = 0;
        foreach (var l in lines.Skip(1)) if (l.StartsWith("CSeq:", StringComparison.OrdinalIgnoreCase)) int.TryParse(l[5..].Trim(), out cseq);
        string? type = null, value = null, dump = "";
        var body = he < 0 ? Array.Empty<byte>() : msg.AsSpan(he + 4).ToArray();
        int bp = IndexOf(body, "bplist");
        if (bp >= 0)
        {
            try
            {
                var o = BPlist.Read(body.AsSpan(bp).ToArray()); dump = Describe(o, 0);
                if (o is Dictionary<string, object?> d) { type = d.GetValueOrDefault("type") as string; value = d.GetValueOrDefault("value") as string; }
            }
            catch (Exception e) { dump = "unreadable plist (" + e.Message + ")"; }
        }
        else if (body.Length > 0) dump = "body " + body.Length + " bytes";
        return new Message(first.Length > 0 ? first[0] : "", first.Length > 1 ? first[1] : "", cseq, type, value, (lines[0] + (dump.Length > 0 ? " " + dump : "")).Trim());
    }

    /// <summary>A short, safe one-line description of a plist value (long strings and data are shortened).</summary>
    public static string Describe(object? o, int depth)
    {
        switch (o)
        {
            case null: return "null";
            case string s: return "'" + (s.Length > 60 ? s[..60] + "…" : s) + "'";
            case byte[] b: return "<" + b.Length + " bytes>";
            case Dictionary<string, object?> d: return depth >= 3 ? "{…}" : "{" + string.Join(", ", d.Take(12).Select(kv => kv.Key + "=" + Describe(kv.Value, depth + 1))) + (d.Count > 12 ? ", …" : "") + "}";
            case List<object?> l: return depth >= 3 ? "[…]" : "[" + string.Join(", ", l.Take(8).Select(x => Describe(x, depth + 1))) + (l.Count > 8 ? ", …" : "") + "]";
            default: return Convert.ToString(o, System.Globalization.CultureInfo.InvariantCulture) ?? "?";
        }
    }

    public static byte[] Response(int cseq) => Encoding.ASCII.GetBytes("RTSP/1.0 200 OK\r\nServer: WavWiz\r\n" + (cseq > 0 ? "CSeq: " + cseq + "\r\n" : "") + "Content-Length: 0\r\n\r\n");

    /// <summary>Reads the (already decrypting) event stream until it ends: every message is answered with 200 OK and reported through <paramref name="on"/>.</summary>
    public static async Task RunAsync(System.IO.Stream s, Action<Ap2Event> on, CancellationToken ct)
    {
        var buf = new List<byte>(); var one = new byte[4096];
        try
        {
            while (!ct.IsCancellationRequested)
            {
                int n = await s.ReadAsync(one, ct);
                if (n == 0) { if (!ct.IsCancellationRequested) on(new Ap2Event("event-closed", "the speaker closed the event channel")); return; }
                buf.AddRange(one.AsSpan(0, n).ToArray());
                while (TakeMessage(buf) is { } raw)
                {
                    var m = Parse(raw);
                    if (m.Type == "sendMediaRemoteCommand" && m.Value != null) on(new Ap2Event("remote-command", m.Summary, m.Value));
                    else if (m.Method.Equals("TEARDOWN", StringComparison.OrdinalIgnoreCase)) on(new Ap2Event("rtsp-closed", "the speaker sent TEARDOWN on the event channel: " + m.Summary));
                    else on(new Ap2Event("event", m.Summary));
                    await s.WriteAsync(Response(m.CSeq), ct); await s.FlushAsync(ct);
                }
            }
        }
        catch (OperationCanceledException) { }
        catch (Exception e) when (!ct.IsCancellationRequested) { on(new Ap2Event("event-closed", "event channel ended: " + e.Message)); }
    }
}
