namespace WavWiz.Dsp;

/// <summary>0.8.0 batch 6: one parametric EQ band. Type: peak, lowshelf, highshelf, lowpass, highpass, notch. Gain is ignored by the pass / notch types.</summary>
public sealed record PeqBand(bool On = true, string Type = "peak", double Hz = 1000, double GainDb = 0, double Q = 1)
{
    public static readonly string[] Types = { "peak", "lowshelf", "highshelf", "lowpass", "highpass", "notch" };
    public const int Max = 16;
    public PeqBand Normalize() => new(On, Types.Contains(Type) ? Type : "peak", Clamp(Hz, 10, 22000, 1000), Clamp(GainDb, -24, 12, 0), Clamp(Q, 0.1, 40, 1));
    internal static double Clamp(double v, double lo, double hi, double dflt) => !double.IsFinite(v) ? dflt : v < lo ? lo : v > hi ? hi : v;
    public static PeqBand[] NormalizeAll(PeqBand[]? b) => (b ?? Array.Empty<PeqBand>()).Where(x => x != null).Take(Max).Select(x => x.Normalize()).ToArray();
}

/// <summary>0.8.0 batch 6: room correction - filters measured for this speaker in its room (imported from REW / Equalizer APO, or from a
/// WavWiz measurement). Kept apart from the user's own EQ so it can be switched off and on, and replaced, without touching the taste settings.
/// Applied first (before the FIR and the user's EQ). PreampDb is the importer's own headroom (REW "Preamp").</summary>
public sealed record RoomCorrection(bool Enabled = false, string? Name = null, string? Source = null, double PreampDb = 0, PeqBand[]? Bands = null)
{
    public const int Max = 20;
    public RoomCorrection Normalize() => this with { PreampDb = PeqBand.Clamp(PreampDb, -24, 6, 0), Bands = (Bands ?? Array.Empty<PeqBand>()).Where(x => x != null).Take(Max).Select(x => x.Normalize()).ToArray(), Name = Trim(Name, 60), Source = Trim(Source, 40) };
    internal static string? Trim(string? s, int n) => string.IsNullOrWhiteSpace(s) ? null : s.Trim().Length > n ? s.Trim()[..n] : s.Trim();
}

/// <summary>0.8.0 batch 6: an FIR filter (impulse response, e.g. a REW / rePhase / DRC export). Taps = base64 of float32 little-endian, one
/// channel or two (Right after Left, <see cref="Channels"/>). Rate = the rate it was designed at; the player resamples it to its own rate.
/// At most <see cref="MaxTaps"/> per channel. Its delay (the main peak) is reported to the sync so the speaker stays in step.</summary>
public sealed record FirSettings(bool Enabled = false, string? Name = null, int Rate = 48000, int Channels = 1, string? Taps = null, string? Hash = null)
{
    public const int MaxTaps = 16384;
    public FirSettings Normalize() => this with { Rate = Rate is >= 8000 and <= 384000 ? Rate : 48000, Channels = Channels == 2 ? 2 : 1, Name = RoomCorrection.Trim(Name, 60) };
    /// <summary>Decoded taps per channel, or null (none / damaged).</summary>
    public float[][]? Decode()
    {
        if (string.IsNullOrEmpty(Taps)) return null;
        try
        {
            var b = Convert.FromBase64String(Taps); int ch = Channels == 2 ? 2 : 1;
            if (b.Length % (4 * ch) != 0) return null; int n = b.Length / 4 / ch; if (n == 0 || n > MaxTaps) return null;
            var res = new float[ch][];
            for (int c = 0; c < ch; c++) { res[c] = new float[n]; for (int i = 0; i < n; i++) { var v = System.Buffers.Binary.BinaryPrimitives.ReadSingleLittleEndian(b.AsSpan((c * n + i) * 4)); res[c][i] = float.IsFinite(v) ? v : 0; } }
            return res;
        }
        catch { return null; }
    }
    public static string Encode(float[][] taps)
    {
        int n = taps[0].Length; var b = new byte[taps.Length * n * 4];
        for (int c = 0; c < taps.Length; c++) for (int i = 0; i < n; i++) System.Buffers.Binary.BinaryPrimitives.WriteSingleLittleEndian(b.AsSpan((c * n + i) * 4), taps[c][i]);
        return Convert.ToBase64String(b);
    }
}
