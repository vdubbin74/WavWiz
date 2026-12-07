using System.Runtime.InteropServices;
using NAudio.CoreAudioApi;
using NAudio.Wave;
using WavWiz.Core.Clock;
using WavWiz.PlayerCore;
using Fmt = WavWiz.Player.ExclusiveFormats.Fmt;
namespace WavWiz.Player;

/// <summary>
/// 0.8.0 bit-perfect: WASAPI EXCLUSIVE, event-driven, at the stream's own rate (44.1-192 kHz). No Windows mixer, no resampling, no Windows volume
/// unless the DAC has a hardware control (then "DAC volume" uses it). The samples arrive as 24-bit PCM and go to the DAC unchanged: 24-in-32,
/// packed 24 or 32-bit containers (<c>v &lt;&lt; 8</c>, exact); a 16-bit-only DAC gets the top 16 bits (exact for 16-bit music).
/// UNVERIFIED ON WINDOWS: compiled on Linux. To check on a real PC: format negotiation per DAC, the buffer-alignment retry, the DAC-time formula
/// (exclusive has no mixer delay: now + one buffer + stream latency), and that another app holding the device gives the "in use" message.
/// </summary>
public sealed class WasapiExclusiveSink : IAudioSink, IExactSink
{
    private const int E_IN_USE = unchecked((int)0x8889000A), E_NOT_ALLOWED = unchecked((int)0x8889000E), E_UNSUPPORTED = unchecked((int)0x88890008),
        E_NOT_ALIGNED = unchecked((int)0x88890019);
    private readonly MMDevice _dev; private AudioClient _client; private readonly SinkRender _render; private readonly IMonotonicClock _clock;
    private readonly EventWaitHandle _event = new(false, EventResetMode.AutoReset); private readonly Thread _thread; private volatile bool _stop;
    private AudioRenderClient _rc = null!; private readonly int _bufferFrames; private readonly Fmt _fmt;
    private readonly float? _oldVol; private readonly bool? _oldMute;
    public int MixRate { get; }
    public double ReportedLatencyMs { get; private set; }
    public string How { get; }
    public string TimingNote { get; private set; } = "";
    public bool HasHardwareVolume { get; }
    public event Action<string>? Faulted;

    public static IEnumerable<Fmt> Candidates(int channels) => ExclusiveFormats.Candidates(channels);

    public WasapiExclusiveSink(string endpointId, int rate, SinkRender render, IMonotonicClock clock)
    {
        _render = render; _clock = clock; MixRate = rate;
        using var en = new MMDeviceEnumerator();
        _dev = en.GetDevice(endpointId);
        _client = _dev.CreateAudioClient();
        int devCh = Math.Max(2, _client.MixFormat.Channels);
        Fmt? pick = FindFormat(_client, rate, devCh);
        if (pick == null)
        {   // refused at the track's rate in every format: say which rates this DAC does take (a fresh client per rate - an exclusive probe never opens a stream)
            var accepted = ProbeRates(devCh, rate);
            _client.Dispose(); _dev.Dispose(); throw new BitPerfectUnavailableException(ExclusiveFormats.UnsupportedRate(rate, accepted));
        }
        _fmt = pick.Value; var wf = ExclusiveFormats.Build(rate, _fmt);
        long period = _client.DefaultDevicePeriod;
        try { Init(period, wf); }
        catch (COMException e) when (e.HResult == E_NOT_ALIGNED)
        {   // the documented retry: align the period to the buffer the driver chose, on a fresh client
            int frames = _client.BufferSize; _client.Dispose(); _client = _dev.CreateAudioClient();
            period = (long)Math.Round(10_000_000.0 * frames / rate); Init(period, wf);
        }
        catch (COMException e) { _client.Dispose(); _dev.Dispose(); throw new BitPerfectUnavailableException(Reason(e.HResult, rate)); }
        _client.SetEventHandle(_event.SafeWaitHandle.DangerousGetHandle());
        _bufferFrames = _client.BufferSize; _rc = _client.AudioRenderClient;
        ReportedLatencyMs = SinkTiming.WriteToAudibleMs(_bufferFrames, rate, _client.StreamLatency);   // 0.8.2: the same definition as the shared sink (queue + stream latency)
        TimingNote = SinkTiming.Describe("exclusive", _bufferFrames, rate, _client.StreamLatency);
        How = "exclusive" + (_fmt.Valid < 24 ? ", 16-bit DAC" : "");
        try
        {
            var ev = _dev.AudioEndpointVolume;
            HasHardwareVolume = ((int)ev.HardwareSupport & 1) != 0;   // ENDPOINT_HARDWARE_SUPPORT_VOLUME: in exclusive mode only a hardware control does anything
            if (HasHardwareVolume) { _oldVol = ev.MasterVolumeLevelScalar; _oldMute = ev.Mute; }
        }
        catch { HasHardwareVolume = false; }
        _thread = new Thread(Loop) { IsBackground = true, Name = "wavwiz-wasapi-excl", Priority = ThreadPriority.Highest };
    }
    /// <summary>The first candidate format the DAC takes in exclusive mode at <paramref name="rate"/> (null = none).</summary>
    private static Fmt? FindFormat(AudioClient client, int rate, int devCh)
    {
        foreach (var f in ExclusiveFormats.Candidates(devCh))
        {
            try { if (client.IsFormatSupported(AudioClientShareMode.Exclusive, ExclusiveFormats.Build(rate, f))) return f; }
            catch (COMException) { }
        }
        return null;
    }
    /// <summary>The standard rates (other than the refused one) this device takes in exclusive mode - for the status line.</summary>
    private List<int> ProbeRates(int devCh, int refused)
    {
        var ok = new List<int>();
        foreach (var r in ExclusiveFormats.ProbeRates.Where(r => r != refused))
        {
            try { using var c = _dev.CreateAudioClient(); if (FindFormat(c, r, devCh) != null) ok.Add(r); } catch { }
        }
        return ok;
    }
    private void Init(long period, WaveFormat wf) => _client.Initialize(AudioClientShareMode.Exclusive, AudioClientStreamFlags.EventCallback, period, period, wf, Guid.Empty);
    public static string Reason(int hr, int rate) => hr switch
    {
        E_IN_USE => "another app is using this DAC in exclusive mode",
        E_NOT_ALLOWED => "Windows doesn't allow exclusive mode for this device (Sound settings > the device > Advanced > Allow applications to take exclusive control)",
        E_UNSUPPORTED => $"this DAC can't play {ExclusiveFormats.KHz(rate)} kHz in exclusive mode",
        _ => $"the DAC could not be opened exclusively (0x{hr:X8})",
    };

    public void SetHardwareVolume(double percent, bool muted)
    {
        if (!HasHardwareVolume) return;
        var ev = _dev.AudioEndpointVolume; ev.MasterVolumeLevelScalar = (float)Math.Clamp(percent / 100.0, 0, 1); ev.Mute = muted;
    }

    public void Start()
    {
        var p = _rc.GetBuffer(_bufferFrames); Silence(p, _bufferFrames); _rc.ReleaseBuffer(_bufferFrames, AudioClientBufferFlags.None);
        _client.Start(); _thread.Start();
    }

    [DllImport("avrt.dll", CharSet = CharSet.Unicode, SetLastError = true)] private static extern IntPtr AvSetMmThreadCharacteristicsW(string task, ref uint index);
    [DllImport("avrt.dll", SetLastError = true)] private static extern bool AvRevertMmThreadCharacteristics(IntPtr h);

    private void Loop()
    {
        uint idx = 0; var mmcss = AvSetMmThreadCharacteristicsW("Pro Audio", ref idx);
        var stereo = new float[_bufferFrames * 2];
        try
        {
            while (!_stop)
            {
                if (!_event.WaitOne(200)) continue;
                if (_stop) break;
                int n = _bufferFrames;   // exclusive + event: the whole buffer each event (the other half is playing)
                long dac = SinkTiming.ExclusiveDacUs(_clock.NowUs, n, MixRate, _client.StreamLatency);
                int got = _render(stereo.AsSpan(0, n * 2), n, dac);
                if (got < n) stereo.AsSpan(got * 2, (n - got) * 2).Clear();
                var p = _rc.GetBuffer(n); WriteOut(p, stereo, n, _fmt); _rc.ReleaseBuffer(n, AudioClientBufferFlags.None);
            }
        }
        catch (Exception e) when (!_stop) { Faulted?.Invoke(e.GetType().Name + ": " + e.Message); }
        finally { if (mmcss != IntPtr.Zero) AvRevertMmThreadCharacteristics(mmcss); }
    }

    private void Silence(IntPtr p, int frames) { unsafe { new Span<byte>((void*)p, frames * _fmt.Channels * _fmt.Container / 8).Clear(); } }

    /// <summary>The 24-bit value of a wire sample (exact inverse of Wire.Pcm24ToFloat).</summary>
    public static int ToInt24(float f) => float.IsNaN(f) ? 0 : (int)Math.Clamp(MathF.Round(f * 8388608f), -8388608f, 8388607f);
    /// <summary>Writes stereo into the device container (extra channels silent). Pure so it is tested on Linux.</summary>
    public static unsafe void WriteOut(IntPtr p, ReadOnlySpan<float> stereo, int frames, Fmt f)
    {
        int bps = f.Container / 8, ch = f.Channels; var dst = new Span<byte>((void*)p, frames * ch * bps); dst.Clear();
        for (int i = 0; i < frames; i++)
            for (int c = 0; c < 2; c++)
            {
                int v = ToInt24(stereo[2 * i + c]), o = (i * ch + c) * bps;
                switch (bps)
                {
                    case 4: System.Buffers.Binary.BinaryPrimitives.WriteInt32LittleEndian(dst[o..], v << 8); break;
                    case 3: dst[o] = (byte)v; dst[o + 1] = (byte)(v >> 8); dst[o + 2] = (byte)(v >> 16); break;
                    default: System.Buffers.Binary.BinaryPrimitives.WriteInt16LittleEndian(dst[o..], (short)(v >> 8)); break;
                }
            }
    }

    public void Dispose()
    {
        _stop = true; _event.Set();
        try { if (_thread.IsAlive) _thread.Join(500); } catch { }
        try { _client.Stop(); } catch { }
        try { if (_oldVol is float v) { var ev = _dev.AudioEndpointVolume; ev.MasterVolumeLevelScalar = v; ev.Mute = _oldMute ?? false; } } catch { }   // the Windows volume as it was
        try { _rc.Dispose(); } catch { }
        try { _client.Dispose(); } catch { }
        try { _dev.Dispose(); } catch { }
        _event.Dispose();
    }
}
