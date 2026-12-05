using NAudio.Wave;
namespace WavWiz.Player;

/// <summary>
/// 0.8.1 HWMP-36: the WAVE_FORMAT_EXTENSIBLE PCM formats the bit-perfect (WASAPI exclusive) sink asks the DAC for. Pure, depends only on NAudio.Core, so
/// the unit tests compile this file on Linux too.
/// 0.8.0 used a private subclass of NAudio's WaveFormat with [StructLayout(Sequential, Pack = 2)]. NAudio 3.1.0 made WaveFormat a LayoutKind.Auto class
/// (it is no longer an interop type), and the CLR refuses a sequential subclass of an auto-layout base: "Could not load type 'ExtensiblePcm' ... because
/// the format is invalid", so exclusive mode never opened. NAudio's own WaveFormatExtensible serializes itself to a real WAVEFORMATEXTENSIBLE (40 bytes)
/// when it crosses to the driver (WaveFormat.MarshalToPtr), so we build that instead of laying out a struct ourselves.
/// </summary>
public static class ExclusiveFormats
{
    /// <summary>Container bits, valid bits, channels - in the order tried.</summary>
    public readonly record struct Fmt(int Container, int Valid, int Channels);

    /// <summary>KSDATAFORMAT_SUBTYPE_PCM.</summary>
    public static readonly Guid SubtypePcm = new("00000001-0000-0010-8000-00aa00389b71");
    /// <summary>The sample rates a DAC is asked about when the track's own rate is refused (the "this DAC accepts ..." list).</summary>
    public static readonly int[] ProbeRates = { 44100, 48000, 88200, 96000, 176400, 192000 };

    public static IEnumerable<Fmt> Candidates(int channels)
    {
        foreach (var ch in channels > 2 ? new[] { 2, channels } : new[] { 2 })
            foreach (var (c, v) in new[] { (32, 24), (24, 24), (32, 32), (16, 16) }) yield return new Fmt(c, v, ch);
    }

    /// <summary>Speaker mask for the channel count: front left + right for stereo, the lowest N speaker bits otherwise.</summary>
    public static int ChannelMask(int channels) => channels == 2 ? 3 : (1 << channels) - 1;

    /// <summary>Integer PCM, <paramref name="f"/>.Valid valid bits in a <paramref name="f"/>.Container-bit container, at <paramref name="rate"/> Hz.</summary>
    public static WaveFormat Build(int rate, Fmt f) =>
        new WaveFormatExtensible(rate, f.Container, f.Channels, SubtypePcm, f.Valid, ChannelMask(f.Channels));

    /// <summary>The status line when the DAC refuses the track's rate in every format. <paramref name="accepted"/> = the probe rates it does take.</summary>
    public static string UnsupportedRate(int rate, IReadOnlyList<int> accepted)
    {
        var s = $"this DAC can't play {KHz(rate)} kHz in exclusive mode";
        return accepted.Count == 0 ? s + " (it accepted none of " + string.Join(", ", ProbeRates.Select(KHz)) + " kHz either)" : s + " (it accepts " + string.Join(", ", accepted.Select(KHz)) + " kHz)";
    }
    public static string KHz(int rate) => (rate / 1000.0).ToString("0.#", System.Globalization.CultureInfo.InvariantCulture);
}
