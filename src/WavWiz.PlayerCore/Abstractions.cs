using WavWiz.Core.Protocol;
namespace WavWiz.PlayerCore;

/// <summary>Called by the sink's audio thread once per period; dacLocalUs = local monotonic time at which the first frame reaches the DAC.</summary>
public delegate int SinkRender(Span<float> interleavedStereo, int frames, long dacLocalUs);

public interface IAudioSink : IDisposable
{
    int MixRate { get; }
    /// <summary>Latency the driver reports for this output pipeline (informational; the render callback already gets the DAC time).</summary>
    double ReportedLatencyMs { get; }
    /// <summary>0.8.2: one line about how this sink stamps DAC time (queue + stream latency, in ms), for the player log; empty when a sink has nothing to say.</summary>
    string TimingNote => "";
    void Start();
    /// <summary>Raised from the audio thread when the device goes away or fails (unplugged, Bluetooth off, driver reset). The player stays up and asks the user to pick another output.</summary>
    event Action<string>? Faulted;
}

/// <summary>This PC's outputs and how to open one. WASAPI in the Windows app; a capture sink in tests and headless mode.</summary>
public interface IOutputProvider
{
    IReadOnlyList<OutputInfo> List();
    /// <summary>Open (but do not start) a sink for the endpoint. Throws if the device is gone.</summary>
    IAudioSink Open(string endpointId, SinkRender render);
    string? DefaultEndpointId { get; }
}

/// <summary>0.8.0 bit-perfect: an output provider that can open a device exclusively at an exact rate (WASAPI exclusive on Windows, the ALSA hw
/// device on Linux). Throws <see cref="BitPerfectUnavailableException"/> with words for the person when it cannot (in use, rate not supported).</summary>
public interface IExactOutputs
{
    IAudioSink OpenExact(string endpointId, int rate, SinkRender render);
}
/// <summary>0.8.0: an exact sink says how it plays (e.g. "exclusive", "hw:1,0"); with a volume control on the DAC itself it can use that.</summary>
public interface IExactSink
{
    string How { get; }
    bool HasHardwareVolume { get; }
    /// <summary>Percent 0-100; muted where the device has a mute switch (else volume 0).</summary>
    void SetHardwareVolume(double percent, bool muted);
}
public sealed class BitPerfectUnavailableException(string reason) : Exception(reason);

/// <summary>Per-user secret storage (DPAPI on Windows, a 0600 file elsewhere).</summary>
public interface ISecretStore
{
    string? Load(string name);
    void Save(string name, string value);
    void Delete(string name);
}
