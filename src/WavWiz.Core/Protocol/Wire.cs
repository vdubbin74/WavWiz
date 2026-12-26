using System.Buffers.Binary;
using System.Text.Json;
namespace WavWiz.Core.Protocol;

public enum MsgType : byte
{
    Hello = 1, Welcome = 2, Audio = 3, Epoch = 4, StopAt = 5, ZoneUpdate = 6, PlayerStatus = 7,
    CalCmd = 8, CalResult = 9, Bye = 10, Outputs = 11, DspConfig = 12,
    // 0.7.2 audio inputs. Only ever sent to a peer that listed "inputs" in its Hello / Welcome Caps: a 0.7.1-or-older peer would refuse an
    // unknown type and drop the connection, so they never see these.
    InputAudio = 13,   // player -> server: captured PCM of one input (binary, see EncodeInputAudio)
    InputCmd = 14,     // server -> player: start / stop capturing an input (JSON InputCmd)
}

public readonly record struct Header(byte Version, MsgType Type, ushort Flags, uint Seq, uint PayloadLen);

/// <summary>One 20 ms (960 sample) frame of decoded stereo audio, as scheduled by the server (spec 5.1).</summary>
public sealed record AudioFrame(long PlayAtUs, uint Epoch, int SampleCount, float[] Samples /* interleaved L,R */);

/// <summary>
/// Audio channel wire format (spec 6.1). Header = u32 magic 'WVWZ' | u8 version=1 | u8 type | u16 flags | u32 seq | u32 payloadLen,
/// little-endian. AUDIO / EPOCH / STOP_AT payloads are binary (hot path); the other control messages carry UTF-8 JSON
/// (decision: easier to version and test; they are small and infrequent).
/// </summary>
public static class Wire
{
    public const uint Magic = 0x5A57_5657; // bytes 'W','V','W','Z' little-endian
    public const byte ProtocolVersion = 1;
    public const int HeaderSize = 16;
    /// <summary>Highest message type this build understands (0.7.2: 14).</summary>
    public const byte MaxType = (byte)MsgType.InputCmd;
    /// <summary>0.7.2: the capability a player and the server list in Hello / Welcome Caps when they speak the audio-input messages.</summary>
    public const string CapInputs = "inputs";
    public const uint MaxPayload = 1 << 20; // 1 MiB: refuse absurd lengths from a confused or hostile peer
    /// <summary>The base rate: calibration, test sounds and every pre-0.4.9 player. 0.4.9 F77: the house stream may run at <see cref="MaxStreamRate"/>
    /// instead (Settings > Playback > Streaming quality); frames stay 20 ms long, so a frame has <see cref="FrameSamplesAt"/> samples.</summary>
    public const int SampleRate = 48000;
    public const int MaxStreamRate = 96000;
    public static int FrameSamplesAt(int rate) => rate / 50;
    /// <summary>0.4.9 F77: the only stream rates (48 kHz = Studio, 96 kHz = Studio Max).</summary>
    public static int NormalizeRate(int rate) => rate >= MaxStreamRate ? MaxStreamRate : SampleRate;
    /// <summary>0.8.0 bit-perfect: the music's own rates a stream may run at while a bit-perfect speaker listens. Sent only to players that list
    /// <see cref="CapBitPerfect"/> (older players and every other speaker get the 48 / 96 kHz copy, same timeline).</summary>
    public static readonly int[] NativeRates = { 44100, 48000, 88200, 96000, 176400, 192000 };
    public const int MaxNativeRate = 192000;
    public static bool IsNativeRate(int rate) => Array.IndexOf(NativeRates, rate) >= 0;
    /// <summary>0.8.0: the player can play any of <see cref="NativeRates"/> untouched on a bit-perfect output (exclusive / direct hardware).</summary>
    public const string CapBitPerfect = "bitperfect";
    public const int FrameSamples = 960;
    public const int Channels = 2;

    public static void WriteHeader(Span<byte> dst, MsgType type, uint seq, uint payloadLen, ushort flags = 0)
    {
        BinaryPrimitives.WriteUInt32LittleEndian(dst, Magic);
        dst[4] = ProtocolVersion;
        dst[5] = (byte)type;
        BinaryPrimitives.WriteUInt16LittleEndian(dst[6..], flags);
        BinaryPrimitives.WriteUInt32LittleEndian(dst[8..], seq);
        BinaryPrimitives.WriteUInt32LittleEndian(dst[12..], payloadLen);
    }

    public static bool TryReadHeader(ReadOnlySpan<byte> src, out Header header, out string? error)
    {
        header = default; error = null;
        if (src.Length < HeaderSize) { error = "short header"; return false; }
        if (BinaryPrimitives.ReadUInt32LittleEndian(src) != Magic) { error = "bad magic (not a WavWiz peer)"; return false; }
        byte ver = src[4];
        if (ver != ProtocolVersion) { error = $"unsupported protocol version {ver}"; return false; }
        byte type = src[5];
        if (type is < 1 or > MaxType) { error = $"unknown message type {type}"; return false; }
        uint len = BinaryPrimitives.ReadUInt32LittleEndian(src[12..]);
        if (len > MaxPayload) { error = $"payload too large ({len})"; return false; }
        header = new Header(ver, (MsgType)type, BinaryPrimitives.ReadUInt16LittleEndian(src[6..]), BinaryPrimitives.ReadUInt32LittleEndian(src[8..]), len);
        return true;
    }

    // ---- 24-bit PCM ----
    public static void FloatToPcm24(ReadOnlySpan<float> src, Span<byte> dst)
    {
        for (int i = 0; i < src.Length; i++)
        {
            float f = src[i];
            // 0.8.0: the exact inverse of Pcm24ToFloat (v / 8388608), so 16- and 24-bit music crosses the wire bit-exact (was * 8388607: off by one
            // LSB in the top half of the range). Full-scale positive clamps to 8388607.
            int v = float.IsNaN(f) ? 0 : (int)Math.Clamp(MathF.Round(f * 8388608f), -8388608f, 8388607f);
            dst[i * 3] = (byte)v; dst[i * 3 + 1] = (byte)(v >> 8); dst[i * 3 + 2] = (byte)(v >> 16);
        }
    }

    public static void Pcm24ToFloat(ReadOnlySpan<byte> src, Span<float> dst)
    {
        for (int i = 0; i < dst.Length; i++)
        {
            int v = src[i * 3] | (src[i * 3 + 1] << 8) | (src[i * 3 + 2] << 16);
            if ((v & 0x800000) != 0) v |= unchecked((int)0xFF000000);
            dst[i] = v / 8388608f;
        }
    }

    // ---- AUDIO: i64 playAtUs | u32 epoch | u16 sampleCount | pcm24 stereo ----
    public static byte[] EncodeAudio(uint seq, long playAtUs, uint epoch, ReadOnlySpan<float> interleaved)
    {
        int count = interleaved.Length / Channels;
        int payload = 8 + 4 + 2 + interleaved.Length * 3;
        var buf = new byte[HeaderSize + payload];
        WriteHeader(buf, MsgType.Audio, seq, (uint)payload);
        BinaryPrimitives.WriteInt64LittleEndian(buf.AsSpan(HeaderSize), playAtUs);
        BinaryPrimitives.WriteUInt32LittleEndian(buf.AsSpan(HeaderSize + 8), epoch);
        BinaryPrimitives.WriteUInt16LittleEndian(buf.AsSpan(HeaderSize + 12), (ushort)count);
        FloatToPcm24(interleaved, buf.AsSpan(HeaderSize + 14));
        return buf;
    }

    public static bool TryDecodeAudio(ReadOnlySpan<byte> payload, out AudioFrame? frame, out string? error)
    {
        frame = null; error = null;
        if (payload.Length < 14) { error = "short AUDIO payload"; return false; }
        long playAt = BinaryPrimitives.ReadInt64LittleEndian(payload);
        uint epoch = BinaryPrimitives.ReadUInt32LittleEndian(payload[8..]);
        int count = BinaryPrimitives.ReadUInt16LittleEndian(payload[12..]);
        if (payload.Length != 14 + count * Channels * 3) { error = "AUDIO length does not match sampleCount"; return false; }
        var samples = new float[count * Channels];
        Pcm24ToFloat(payload[14..], samples);
        frame = new AudioFrame(playAt, epoch, count, samples);
        return true;
    }

    // ---- EPOCH: u32 epoch | i64 startUs ----
    // 0.4.9 F77: + u32 sampleRate when the epoch is NOT 48 kHz (only sent to players that offered that rate in HELLO; a 12-byte EPOCH = 48 kHz)
    public static byte[] EncodeEpoch(uint seq, uint epoch, long startUs, int rate = SampleRate)
    {
        int len = rate == SampleRate ? 12 : 16;
        var buf = new byte[HeaderSize + len];
        WriteHeader(buf, MsgType.Epoch, seq, (uint)len);
        BinaryPrimitives.WriteUInt32LittleEndian(buf.AsSpan(HeaderSize), epoch);
        BinaryPrimitives.WriteInt64LittleEndian(buf.AsSpan(HeaderSize + 4), startUs);
        if (len == 16) BinaryPrimitives.WriteUInt32LittleEndian(buf.AsSpan(HeaderSize + 12), (uint)rate);
        return buf;
    }

    public static bool TryDecodeEpoch(ReadOnlySpan<byte> p, out uint epoch, out long startUs, out int rate)
    {
        rate = SampleRate;
        if (p.Length == 16)
        {
            int r = (int)BinaryPrimitives.ReadUInt32LittleEndian(p[12..]);
            if (!IsNativeRate(r)) { epoch = 0; startUs = 0; return false; }   // 0.8.0: any native rate (only sent to bit-perfect players)
            rate = r; p = p[..12];
        }
        return TryDecodeEpoch(p, out epoch, out startUs);
    }

    public static bool TryDecodeEpoch(ReadOnlySpan<byte> p, out uint epoch, out long startUs)
    {
        epoch = 0; startUs = 0;
        if (p.Length != 12) return false;
        epoch = BinaryPrimitives.ReadUInt32LittleEndian(p);
        startUs = BinaryPrimitives.ReadInt64LittleEndian(p[4..]);
        return true;
    }

    // ---- STOP_AT: u32 epoch | i64 atUs ----
    public static byte[] EncodeStopAt(uint seq, uint epoch, long atUs)
    {
        var buf = new byte[HeaderSize + 12];
        WriteHeader(buf, MsgType.StopAt, seq, 12);
        BinaryPrimitives.WriteUInt32LittleEndian(buf.AsSpan(HeaderSize), epoch);
        BinaryPrimitives.WriteInt64LittleEndian(buf.AsSpan(HeaderSize + 4), atUs);
        return buf;
    }

    public static bool TryDecodeStopAt(ReadOnlySpan<byte> p, out uint epoch, out long atUs)
        => TryDecodeEpoch(p, out epoch, out atUs);

    // ---- 0.7.2 INPUT_AUDIO: u8 idLen | id (UTF-8) | u32 rate | u8 channels (1 or 2) | i64 serverUs of the first frame (0 = unknown) | pcm24 interleaved ----
    public const int MaxInputIdLength = 200;
    public static byte[] EncodeInputAudio(uint seq, string inputId, int rate, int channels, long serverUs, ReadOnlySpan<float> interleaved)
    {
        var id = System.Text.Encoding.UTF8.GetBytes(inputId);
        if (id.Length is 0 or > MaxInputIdLength) throw new ArgumentException("input id must be 1-200 bytes", nameof(inputId));
        if (channels is not (1 or 2)) throw new ArgumentException("1 or 2 channels", nameof(channels));
        int payload = 1 + id.Length + 4 + 1 + 8 + interleaved.Length * 3;
        var buf = new byte[HeaderSize + payload];
        WriteHeader(buf, MsgType.InputAudio, seq, (uint)payload);
        int o = HeaderSize; buf[o++] = (byte)id.Length; id.CopyTo(buf.AsSpan(o)); o += id.Length;
        BinaryPrimitives.WriteUInt32LittleEndian(buf.AsSpan(o), (uint)rate); o += 4;
        buf[o++] = (byte)channels;
        BinaryPrimitives.WriteInt64LittleEndian(buf.AsSpan(o), serverUs); o += 8;
        FloatToPcm24(interleaved, buf.AsSpan(o));
        return buf;
    }

    /// <summary>Decodes an INPUT_AUDIO payload. Rejects a bad id, a rate outside 8-192 kHz, other channel counts and a torn sample.</summary>
    public static bool TryDecodeInputAudio(ReadOnlySpan<byte> p, out string inputId, out int rate, out int channels, out long serverUs, out float[] samples, out string? error)
    {
        inputId = ""; rate = 0; channels = 0; serverUs = 0; samples = Array.Empty<float>(); error = null;
        if (p.Length < 1) { error = "short INPUT_AUDIO payload"; return false; }
        int idLen = p[0];
        if (idLen == 0 || p.Length < 1 + idLen + 13) { error = "short INPUT_AUDIO payload"; return false; }
        inputId = System.Text.Encoding.UTF8.GetString(p.Slice(1, idLen)); int o = 1 + idLen;
        rate = (int)BinaryPrimitives.ReadUInt32LittleEndian(p[o..]); o += 4;
        channels = p[o++];
        serverUs = BinaryPrimitives.ReadInt64LittleEndian(p[o..]); o += 8;
        if (rate is < 8000 or > 192000) { error = "INPUT_AUDIO rate out of range"; return false; }
        if (channels is not (1 or 2)) { error = "INPUT_AUDIO channels must be 1 or 2"; return false; }
        int bytes = p.Length - o;
        if (bytes % (3 * channels) != 0) { error = "INPUT_AUDIO length is not whole frames"; return false; }
        samples = new float[bytes / 3];
        Pcm24ToFloat(p[o..], samples);
        return true;
    }

    // ---- JSON control messages ----
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public static byte[] EncodeJson<T>(MsgType type, uint seq, T body)
    {
        var json = JsonSerializer.SerializeToUtf8Bytes(body, Json);
        var buf = new byte[HeaderSize + json.Length];
        WriteHeader(buf, type, seq, (uint)json.Length);
        json.CopyTo(buf.AsSpan(HeaderSize));
        return buf;
    }

    public static T? DecodeJson<T>(ReadOnlySpan<byte> payload) => JsonSerializer.Deserialize<T>(payload, Json);
}

// ---- JSON message bodies (shape is the contract; fields only get added, never repurposed) ----
public sealed record Hello(string PlayerId, string? DeviceToken, string AppVersion, string[] Codecs, int MaxRate, string LinkType /* ethernet|wifi|unknown */, string Name = "", string MachineName = "",
    string[]? Caps = null /* 0.7.2: optional features this player speaks, e.g. "inputs" (null from older players) */);
public sealed record Welcome(string StreamId, string Codec, int SampleRate, int Channels, int BitDepth, int FrameSamples, long ServerTimeUs, int BufferMs,
    string ServerVersion, string Channel, uint ClockSessionId = 0, string ClockKey = "", int ClockPort = WavWizInfo.DefaultClockPort,
    string[]? Caps = null /* 0.7.2: optional features this server speaks, e.g. "inputs" (null from older servers) */);
public sealed record ZoneUpdate(double Volume, bool Muted, bool Enabled, string? ActiveOutputId, double LatencyMs, string LatencySource /* measured|estimated|manual|default-guess|none */,
    long? DspRevision, bool NotCalibrated = false, bool RecheckDue = false,
    bool BitPerfect = false /* 0.8.0: play the active output bit-perfect (exclusive / hw at the stream's own rate); only sent to a "bitperfect" player */,
    string? BitPerfectVolume = null /* 0.8.0: "dac" = the DAC's own volume control, "fixed" = 100 % (use the amp); null = "dac" */);
public sealed record PlayerStatus(double BufferMs, double ClockOffsetUs, double ClockSkewPpm, long RttUs, double SyncErrorMs, double RatioPpm, int Underruns, int HardResyncs,
    string? ActiveOutputId, double LatencyMs, string LinkType, double DspLatencyUs, double LimiterReductionDb, int ClipCount, bool Playing = false, int UnderrunEvents = 0, int Reconnects = 0, string? Note = null,
    string? BitPerfect = null /* 0.8.0: null = not asked; "on:<rate>:<how>" (e.g. on:44100:exclusive) or "off:<reason>" */);
public sealed record Bye(string Reason);
/// <summary>kind = hdmi|spdif|bluetooth|analog|usb|other.</summary>
public sealed record OutputInfo(string EndpointId, string Name, string Kind, string? BtAddress, bool Connected, bool Active, double? WinLatencyMs = null, string? Codec = null, string? ContainerId = null, int? FormFactor = null, bool? WinDefault = null, bool? JackEmpty = null);   // 0.7.2 t2183u: Windows form factor + "is the Windows default output" + t2186u "nothing is plugged into its jack" (true only when Windows says so; null = unknown) (null from older players)
/// <summary>0.2.5: Mics = this PC's capture endpoints (null from 0.2.4 and older players).</summary>
/// <summary>0.7.2: Inputs = this PC's audio inputs (Aux in, S/PDIF in, mics / headsets, "what this PC is playing"); null from 0.7.1-and-older players.</summary>
public sealed record OutputsMsg(OutputInfo[] Outputs, string? Reason = null, MicInfo[]? Mics = null, InputInfo[]? Inputs = null);
/// <summary>0.7.2: one audio input on a Player PC. Kind = aux|spdif|mic|loopback. Id is stable across restarts (the WASAPI endpoint id; "loopback:process"
/// for "everything this PC plays except WavWiz"). Loopback Note says how the echo guard works on this PC (process exclude, or not available).</summary>
public sealed record InputInfo(string Id, string Name, string Kind, bool Bluetooth = false, bool Default = false, string? Note = null);
/// <summary>0.7.2: start / stop capturing an input. Action = start|stop|stop-all. The player sends the audio back as INPUT_AUDIO; a start that fails
/// comes back as an Outputs message whose Reason starts with "input-error:".</summary>
/// 0.7.2 t2175u: localsync-on (Spare, Speakers) / localsync-off = "Sync with WavWiz" for the loopback input (LocalSyncRules).
public sealed record InputCmd(string Action, string? InputId = null, string? Spare = null, string? Speakers = null);
/// <summary>0.2.5: a microphone (WASAPI capture endpoint) on a Player PC. kind = usb|analog|builtin|interface|bluetooth|other; Bluetooth mics are allowed but flagged
/// (Windows switches a Bluetooth headset to its hands-free mode, which adds its own unknown delay).</summary>
public sealed record MicInfo(string Id, string Name, string Kind, bool Bluetooth, bool Default = false);
/// <summary>Full DSP parameters or bypass for an output device (spec 11.7). Preset is the DspPreset JSON.</summary>
public sealed record DspConfig(string OutputDeviceId, long Revision, bool Bypass, System.Text.Json.JsonElement? Preset, bool Preview = false);
/// <summary>action = play-pattern: play the calibration chirp pattern on the active output at server time AtUs (saved offset 0, EQ bypassed).
/// 0.2.5 PC-mic calibration (older players ignore these actions): mic-list (answer with the mics), mic-record (record MicId from server time AtUs
/// to ToUs and send it back as mic-data parts tagged Req), mic-level (live input meter for MicId; LevelDb > 0 = on, else off; stops by itself after 60 s).</summary>
public sealed record CalCmd(string Action, string SessionId, long AtUs, double LevelDb = -20, string? Label = null, string? MicId = null, long ToUs = 0, string? Req = null, double TestVolume = -1);
// 0.3.7 L20: TestVolume (0-100, play-pattern only): the Player plays the test sound at THIS volume (its normal zone volume is restored afterwards) - the zone's own volume used to scale the test sound
// down by up to 50 dB. The server has already applied the zone's max-volume lock to it. -1 = leave the zone volume alone (older servers).
/// <summary>0.2.5 adds the PC-mic replies: Status mic-list (Mics), mic-level (PeakDb), mic-data (Req, Part of Parts, StartServerUs of the recording's first sample,
/// Rate, Pcm16 = base64 little-endian 16-bit mono), mic-error (Req, Note).</summary>
public sealed record CalResult(string SessionId, string Status, string? Note, string? Req = null, int Part = 0, int Parts = 0, long StartServerUs = 0, int Rate = 0,
    string? Pcm16 = null, MicInfo[]? Mics = null, double? PeakDb = null, string? MicId = null);
