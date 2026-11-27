using System.Runtime.InteropServices;
namespace WavWiz.PlayerCore.Linux;

/// <summary>
/// 0.8.0 Linux Player: the PulseAudio "simple" API (libpulse-simple.so.0, LGPL-2.1, dynamically loaded from the OS; PipeWire provides it through
/// pipewire-pulse). Used only to capture "what this PC is playing" (the default sink's monitor source) and desktop microphones.
/// Signatures from https://freedesktop.org/software/pulseaudio/doxygen/simple_8h.html and sample_8h.html:
///   pa_simple* pa_simple_new(const char *server, const char *name, pa_stream_direction_t dir, const char *dev, const char *stream_name,
///                            const pa_sample_spec *ss, const pa_channel_map *map, const pa_buffer_attr *attr, int *error)
///   int pa_simple_read(pa_simple *s, void *data, size_t bytes, int *error)     (blocks until 'bytes' arrived)
///   pa_usec_t pa_simple_get_latency(pa_simple *s, int *error)                  (record latency, µs, uint64)
///   void pa_simple_free(pa_simple *s);   const char* pa_strerror(int error)    (libpulse.so.0)
///   pa_sample_spec = { pa_sample_format_t format (enum, int); uint32_t rate; uint8_t channels; }
///   pa_stream_direction_t: NODIRECTION 0, PLAYBACK 1, RECORD 2.  pa_sample_format_t: ... S16LE 3, S16BE 4, FLOAT32LE 5.
/// Special source names understood by the PulseAudio name registry (and pipewire-pulse): @DEFAULT_SOURCE@, @DEFAULT_MONITOR@.
/// </summary>
public static class PulseNative
{
    public const string SimpleLib = "libpulse-simple.so.0", CoreLib = "libpulse.so.0";
    public const int StreamRecord = 2, SampleFloat32Le = 5;
    public const string DefaultMonitor = "@DEFAULT_MONITOR@", DefaultSource = "@DEFAULT_SOURCE@";

    [StructLayout(LayoutKind.Sequential)]
    internal struct SampleSpec { public int Format; public uint Rate; public byte Channels; }

    [DllImport(SimpleLib)] internal static extern IntPtr pa_simple_new([MarshalAs(UnmanagedType.LPUTF8Str)] string? server, [MarshalAs(UnmanagedType.LPUTF8Str)] string name, int dir,
        [MarshalAs(UnmanagedType.LPUTF8Str)] string? dev, [MarshalAs(UnmanagedType.LPUTF8Str)] string streamName, ref SampleSpec ss, IntPtr map, IntPtr attr, out int error);
    [DllImport(SimpleLib)] internal static extern unsafe int pa_simple_read(IntPtr s, void* data, nuint bytes, out int error);
    [DllImport(SimpleLib)] internal static extern ulong pa_simple_get_latency(IntPtr s, out int error);
    [DllImport(SimpleLib)] internal static extern void pa_simple_free(IntPtr s);
    [DllImport(CoreLib)] private static extern IntPtr pa_strerror(int error);

    public static string Error(int err) { try { return Marshal.PtrToStringUTF8(pa_strerror(err)) ?? ("pulse error " + err); } catch { return "pulse error " + err; } }

    private static int _avail = -1;
    /// <summary>True when libpulse-simple.so.0 loads (desktop Linux with PulseAudio or PipeWire's pulse layer).</summary>
    public static bool LibraryAvailable
    {
        get
        {
            if (_avail >= 0) return _avail == 1;
            bool ok = OperatingSystem.IsLinux() && NativeLibrary.TryLoad(SimpleLib, out var h) && h != IntPtr.Zero;
            _avail = ok ? 1 : 0; return ok;
        }
    }

    /// <summary>Pure: is a sound server reachable for this user? PULSE_SERVER set, or the per-user socket $XDG_RUNTIME_DIR/pulse/native exists
    /// (pipewire-pulse and PulseAudio both create it). A Pi OS Lite system service has neither, so only ALSA capture is offered there.</summary>
    public static bool ServerLikely(string? pulseServer, string? xdgRuntimeDir, Func<string, bool> exists)
        => !string.IsNullOrWhiteSpace(pulseServer) || (!string.IsNullOrWhiteSpace(xdgRuntimeDir) && exists(Path.Combine(xdgRuntimeDir, "pulse", "native")));
}
