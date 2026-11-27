using System.Text.RegularExpressions;
using WavWiz.Core.Calibration;
using WavWiz.Core.Clock;
using WavWiz.Core.Protocol;
namespace WavWiz.PlayerCore.Linux;

/// <summary>A capture device on this Linux machine. Id is "alsa:&lt;pcm name&gt;" or "pulse:&lt;source name&gt;".</summary>
public sealed record LinuxCaptureDevice(string Id, string Name, string Kind, bool Usb, bool Loopback = false);

/// <summary>
/// 0.8.0 Linux Player (also the Linux / Pi server's in-process player): capture devices for audio inputs (Aux / line in, S/PDIF in, mics) and
/// PC-mic calibration.
/// <list type="bullet">
/// <item>ALSA capture PCMs from /proc/asound/pcm lines that say "capture N", opened through the plug layer (plughw:CARD=..,DEV=..) so any
/// card runs at 48 kHz float stereo.</item>
/// <item>When a PulseAudio / PipeWire sound server is reachable for this user: "This PC · Speakers (what you hear)" = the default sink's monitor
/// (@DEFAULT_MONITOR@) and the desktop's default microphone (@DEFAULT_SOURCE@).</item>
/// </list>
/// </summary>
public static class LinuxCaptureDevices
{
    public const string PulseMonitorId = "pulse:" + PulseNative.DefaultMonitor, PulseSourceId = "pulse:" + PulseNative.DefaultSource;
    public const string EchoRefused = "WavWiz plays through this PC's default sound output too, so capturing it would play WavWiz back into itself. In WavWiz choose another output for this PC (a sound card instead of \"System default output\"), or route the apps you want to capture to a separate output.";
    private static readonly Regex PcmLine = new(@"^(\d+)-(\d+):\s*([^:]*?)\s*:\s*([^:]*?)\s*:(.*)$", RegexOptions.CultureInvariant);

    /// <summary>Pure: capture PCMs from /proc/asound/cards + /proc/asound/pcm text. Loopback-of-output devices (snd-aloop "Loopback", "Stereo Mix") are skipped.</summary>
    public static List<LinuxCaptureDevice> ParseAlsa(string cardsText, string pcmText, Func<int, bool> isUsb)
    {
        var cards = AlsaDevices.ParseCards(cardsText).ToDictionary(c => c.Index);
        var res = new List<LinuxCaptureDevice>();
        foreach (var raw in pcmText.Replace("\r", "").Split('\n'))
        {
            var m = PcmLine.Match(raw.Trim()); if (!m.Success || !m.Groups[5].Value.Contains("capture", StringComparison.Ordinal)) continue;
            int ci = int.Parse(m.Groups[1].Value), di = int.Parse(m.Groups[2].Value);
            if (!cards.TryGetValue(ci, out var card)) continue;
            var pcmName = m.Groups[4].Value.Trim();
            var name = card.Name.Equals(pcmName, StringComparison.OrdinalIgnoreCase) || pcmName.Length == 0 ? card.Name : $"{card.Name} - {pcmName}";
            if (card.Driver.Equals("Loopback", StringComparison.OrdinalIgnoreCase) || InputRules.Classify(name, 10) == null) continue;
            bool usb = isUsb(ci); var kind = InputRules.Classify(name, 10)!;
            if (usb) kind = InputRules.ClassifyUsbCapture(name, kind);   // 0.8.0 t2300u: a USB line-in / interface is Aux in, not a mic
            res.Add(new LinuxCaptureDevice($"alsa:plughw:CARD={card.Id},DEV={di}", name, kind, usb));
        }
        return res;
    }

    /// <summary>Pure: the full list - the Pulse entries first when a sound server is reachable, then the ALSA cards.</summary>
    public static List<LinuxCaptureDevice> Build(IEnumerable<LinuxCaptureDevice> alsa, bool pulse)
    {
        var res = new List<LinuxCaptureDevice>();
        if (pulse)
        {
            res.Add(new LinuxCaptureDevice(PulseMonitorId, "This PC · Speakers (what you hear)", "loopback", false, Loopback: true));
            res.Add(new LinuxCaptureDevice(PulseSourceId, "Default microphone (desktop sound settings)", "mic", false));
        }
        res.AddRange(alsa);
        return res;
    }

    /// <summary>Pure echo guard: the monitor of the default sink records WavWiz itself when WavWiz plays through "System default output"
    /// (ALSA "default" = PipeWire / Pulse on a desktop). Returns the reason, or null when safe.</summary>
    public static string? EchoRefusal(string inputId, string? wavwizActiveOutputId)
        => inputId == PulseMonitorId && (wavwizActiveOutputId == null || wavwizActiveOutputId == AlsaDevices.DefaultEndpoint) ? EchoRefused : null;

    /// <summary>Pure: local monotonic time (µs) of the first frame of a block that has just been read. <paramref name="queuedFrames"/> = frames
    /// still waiting in the capture buffer after the read (snd_pcm_delay for ALSA capture; record latency for Pulse, converted).</summary>
    public static long FirstFrameUs(long nowUs, int frames, long queuedFrames, int rate)
        => nowUs - (frames + Math.Max(0, queuedFrames)) * 1_000_000L / rate;

    public static MicInfo ToMic(LinuxCaptureDevice d, bool isDefault) => new(d.Id, d.Name, d.Id == PulseSourceId ? "builtin" : MicKinds.Classify(d.Name, null, d.Usb ? "USB" : null, 4), MicKinds.IsBluetooth(d.Name, null, null), isDefault);
    public static InputInfo ToInput(LinuxCaptureDevice d, bool isDefault) => new(d.Id, d.Name, d.Kind, MicKinds.IsBluetooth(d.Name, null, null), isDefault, d.Loopback ? "monitor" : null);
}

/// <summary>One open capture stream: blocking reads of interleaved float stereo at 48 kHz.</summary>
internal interface ICaptureStream : IDisposable
{
    int Rate { get; }
    int Channels { get; }
    /// <summary>Fill <paramref name="buf"/> (frames * Channels floats); returns the local time of the first frame. Throws when the device fails.</summary>
    long Read(float[] buf, int frames);
}

internal sealed unsafe class AlsaCaptureStream : ICaptureStream
{
    private IntPtr _pcm; private readonly IMonotonicClock _clock;
    public int Rate { get; } = 48000;
    public int Channels => 2;
    public AlsaCaptureStream(string pcmName, IMonotonicClock clock)
    {
        _clock = clock;
        if (!AlsaNative.Available) throw new PlatformNotSupportedException("ALSA (libasound.so.2) is not installed.");
        int e = AlsaNative.snd_pcm_open(out _pcm, pcmName, AlsaNative.StreamCapture, 0);
        if (e < 0) throw new InvalidOperationException($"could not open {pcmName}: {AlsaNative.Error(e)}" + (e == -AlsaNative.EBUSY ? " (another program is using it)" : ""));
        e = AlsaNative.snd_pcm_set_params(_pcm, AlsaNative.FormatFloatLe, AlsaNative.AccessRwInterleaved, 2, (uint)Rate, 1, 100_000);
        if (e < 0) { AlsaNative.snd_pcm_close(_pcm); _pcm = IntPtr.Zero; throw new InvalidOperationException($"{pcmName} does not accept 48 kHz stereo capture: {AlsaNative.Error(e)}"); }
    }
    public long Read(float[] buf, int frames)
    {
        int got = 0;
        fixed (float* p = buf)
            while (got < frames)
            {
                var n = AlsaNative.snd_pcm_readi(_pcm, p + got * 2, (nuint)(frames - got));
                if (n < 0)
                {
                    int r = AlsaNative.snd_pcm_recover(_pcm, (int)n, 1);
                    if (r < 0) throw new IOException("capture stopped: " + AlsaNative.Error((int)n));
                    continue;
                }
                got += (int)n;
            }
        long q = AlsaNative.snd_pcm_delay(_pcm, out var d) == 0 ? d : 0;
        return LinuxCaptureDevices.FirstFrameUs(_clock.NowUs, frames, q, Rate);
    }
    public void Dispose() { var p = Interlocked.Exchange(ref _pcm, IntPtr.Zero); if (p != IntPtr.Zero) { try { AlsaNative.snd_pcm_drop(p); } catch { } AlsaNative.snd_pcm_close(p); } }
}

internal sealed unsafe class PulseCaptureStream : ICaptureStream
{
    private IntPtr _s; private readonly IMonotonicClock _clock;
    public int Rate { get; } = 48000;
    public int Channels => 2;
    public PulseCaptureStream(string source, IMonotonicClock clock)
    {
        _clock = clock;
        if (!PulseNative.LibraryAvailable) throw new PlatformNotSupportedException("PulseAudio / PipeWire capture needs libpulse0 (sudo apt install libpulse0).");
        var ss = new PulseNative.SampleSpec { Format = PulseNative.SampleFloat32Le, Rate = (uint)Rate, Channels = 2 };
        _s = PulseNative.pa_simple_new(null, "WavWiz Player", PulseNative.StreamRecord, source, "WavWiz input", ref ss, IntPtr.Zero, IntPtr.Zero, out int err);
        if (_s == IntPtr.Zero) throw new InvalidOperationException($"could not open {source}: {PulseNative.Error(err)}");
    }
    public long Read(float[] buf, int frames)
    {
        fixed (float* p = buf)
            if (PulseNative.pa_simple_read(_s, p, (nuint)(frames * 2 * sizeof(float)), out int err) < 0) throw new IOException("capture stopped: " + PulseNative.Error(err));
        ulong lat = PulseNative.pa_simple_get_latency(_s, out _);
        return LinuxCaptureDevices.FirstFrameUs(_clock.NowUs, frames, (long)(lat * (ulong)Rate / 1_000_000UL), Rate);
    }
    public void Dispose() { var s = Interlocked.Exchange(ref _s, IntPtr.Zero); if (s != IntPtr.Zero) PulseNative.pa_simple_free(s); }
}

/// <summary>
/// 0.8.0: this Linux machine's capture devices as WavWiz audio inputs (IInputProvider) and calibration microphones (IMicProvider).
/// UNVERIFIED ON HARDWARE: built and unit-tested on a box without a sound card (parsing, timing math, echo guard); first things to check on a real
/// PC / Pi are a USB line-in at 44.1 kHz through plughw, the monitor source on PipeWire, and the record latency figure.
/// </summary>
public sealed class LinuxCaptureProvider : IInputProvider, IMicProvider
{
    private readonly IMonotonicClock _clock; private readonly string _proc; private readonly Action<string> _log;
    /// <summary>The output WavWiz plays on right now (echo guard for the monitor source).</summary>
    public Func<string?> ActiveOutput { get; set; } = () => null;
    /// <summary>Overridable for tests: is a Pulse / PipeWire server reachable?</summary>
    public Func<bool> PulseReachable { get; set; }
    public const int BlockFrames = 960;   // 20 ms at 48 kHz, the INPUT_AUDIO piece size

    public LinuxCaptureProvider(IMonotonicClock clock, Action<string>? log = null, string procAsound = "/proc/asound")
    {
        _clock = clock; _proc = procAsound; _log = log ?? (_ => { });
        PulseReachable = () => PulseNative.LibraryAvailable && PulseNative.ServerLikely(Environment.GetEnvironmentVariable("PULSE_SERVER"), Environment.GetEnvironmentVariable("XDG_RUNTIME_DIR"), File.Exists);
    }

    private static string Read(string p) { try { return File.Exists(p) ? File.ReadAllText(p) : ""; } catch { return ""; } }
    public IReadOnlyList<LinuxCaptureDevice> Devices()
    {
        var alsa = AlsaNative.Available || _proc != "/proc/asound"
            ? LinuxCaptureDevices.ParseAlsa(Read(Path.Combine(_proc, "cards")), Read(Path.Combine(_proc, "pcm")), i => File.Exists(Path.Combine(_proc, $"card{i}", "usbid")))
            : new List<LinuxCaptureDevice>();
        bool pulse; try { pulse = PulseReachable(); } catch { pulse = false; }
        return LinuxCaptureDevices.Build(alsa, pulse);
    }

    IReadOnlyList<InputInfo> IInputProvider.List()
    {
        var d = Devices(); string? defMic = d.FirstOrDefault(x => x.Kind == "mic")?.Id;
        return d.Select(x => LinuxCaptureDevices.ToInput(x, x.Id == defMic)).ToList();
    }
    IReadOnlyList<MicInfo> IMicProvider.List()
    {
        var d = Devices().Where(x => !x.Loopback && (x.Kind == "mic" || x.Usb && x.Kind == "aux")).ToList();   // 0.8.0: a USB interface (now Aux in) still takes a measurement mic
        return d.Select((x, i) => LinuxCaptureDevices.ToMic(x, i == 0)).ToList();
    }

    internal ICaptureStream Open(string id) =>
        id.StartsWith("pulse:", StringComparison.Ordinal) ? new PulseCaptureStream(id["pulse:".Length..], _clock)
        : id.StartsWith("alsa:", StringComparison.Ordinal) ? new AlsaCaptureStream(id["alsa:".Length..], _clock)
        : throw new InvalidOperationException("that input is not connected any more");

    public IDisposable Start(string inputId, Action<float[], int, int> onBlock, Action<string> onError)
    {
        if (!Devices().Any(d => d.Id == inputId)) throw new InvalidOperationException("that input is not connected any more");
        if (LinuxCaptureDevices.EchoRefusal(inputId, ActiveOutput()) is string why) throw new InvalidOperationException(why);
        var s = Open(inputId); var cts = new CancellationTokenSource();
        var t = new Thread(() =>
        {
            try { while (!cts.IsCancellationRequested) { var b = new float[BlockFrames * s.Channels]; s.Read(b, BlockFrames); if (!cts.IsCancellationRequested) onBlock(b, s.Rate, s.Channels); } }
            catch (Exception e) { if (!cts.IsCancellationRequested) { _log("input " + inputId + ": " + e.Message); onError(e.Message); } }
            finally { s.Dispose(); }
        }) { IsBackground = true, Name = "wavwiz-capture", Priority = ThreadPriority.AboveNormal };
        t.Start();
        return cts;
    }

    public async Task<MicRecording> RecordAsync(string micId, long fromLocalUs, long untilLocalUs, CancellationToken ct)
    {
        return await Task.Run(() =>
        {
            using var s = Open(micId);
            var mono = new List<float>(); long first = -1; var b = new float[BlockFrames * s.Channels];
            while (!ct.IsCancellationRequested)
            {
                long t0 = s.Read(b, BlockFrames);
                var m = new float[BlockFrames]; for (int i = 0; i < BlockFrames; i++) m[i] = (b[2 * i] + b[2 * i + 1]) * 0.5f;
                if (first < 0)
                {
                    long skip = Math.Max(0, (fromLocalUs - t0) * s.Rate / 1_000_000);
                    if (skip < m.Length) { first = t0 + skip * 1_000_000 / s.Rate; mono.AddRange(m.AsSpan((int)skip).ToArray()); }
                }
                else mono.AddRange(m);
                if (_clock.NowUs >= untilLocalUs) break;
            }
            ct.ThrowIfCancellationRequested();
            if (first < 0) throw new InvalidOperationException("the microphone delivered no sound");
            return new MicRecording(mono.ToArray(), s.Rate, first);
        }, ct);
    }

    public IDisposable Meter(string micId, Action<double> onPeakDb)
    {
        var cts = new CancellationTokenSource();
        _ = Task.Run(() =>
        {
            try { using var s = Open(micId); var b = new float[6000 * s.Channels]; while (!cts.IsCancellationRequested) { s.Read(b, 6000); onPeakDb(MicPcm.PeakDb(b)); } }
            catch (Exception e) { _log("mic meter: " + e.Message); }
        });
        return cts;
    }
}
