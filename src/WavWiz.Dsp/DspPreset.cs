namespace WavWiz.Dsp;

public sealed record ShelfSettings(double GainDb = 0, double Hz = 100);
public sealed record LoudnessSettings(bool Enabled = false, double RefVolume = 80, string Curve = "classic", double Amount = 100)   // off by default, one slider (D15)
{
    /// <summary>0.8.0 batch 6: classic = the 0.x curve (bass +10 / treble +3 at the bottom); equal = follows the ISO 226 equal-loudness contours
    /// (more deep bass, a little air); gentle = about half of classic. Amount scales the curve (25..150 %).</summary>
    public static readonly string[] Curves = { "classic", "equal", "gentle" };
}
public sealed record LimiterSettings(bool Enabled = true, double CeilingDb = -0.3, double ReleaseMs = 120, double LookaheadMs = 0);

/// <summary>Per-speaker DSP preset (spec 11.3, 11.7). Global across PCs (D14). Loudness is OFF unless the user turns it on (D15).</summary>
public sealed record DspPreset
{
    public static readonly double[] BandHz = { 31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000 };
    public const double BandQ = 1.4;

    public string Name { get; init; } = "Flat";
    public int SchemaVersion { get; init; } = 1;
    public int Revision { get; init; } = 1;
    public double TrimDb { get; init; }
    public double PreampDb { get; init; }
    public bool AutoPreamp { get; init; } = true;
    public bool Bypass { get; init; }
    /// <summary>0.7.3 "Direct (no processing)": EQ, Bass/Treble, Balance, Trim, Loudness, pre-gain and the limiter's turning-down are all off;
    /// only the volume and the 0 dBFS safety clamp remain. The other settings are kept (they come back when Direct is off). Old presets: off.</summary>
    public bool Direct { get; init; }
    /// <summary>0.3.6 K6: stereo balance, -100 (all left) .. 0 (center) .. +100 (all right). Applied after the EQ, before the limiter.</summary>
    public double Balance { get; init; }
    /// <summary>0.8.1 item 12 Stereo pair: which channel of the stereo mix this speaker plays - "both" (default, the full mix), "left" or "right"
    /// (that channel on every output of the speaker). It is routing, not processing: it stays on with Direct and Bypass. Set per speaker in
    /// Devices > speaker settings; the speaker's own Trim is the optional gain trim. Older players ignore the field (they play the full mix).</summary>
    public string Channel { get; init; } = "both";
    public static string NormChannel(string? c) => (c ?? "").Trim().ToLowerInvariant() switch { "left" or "l" => "left", "right" or "r" => "right", _ => "both" };
    public double[] GraphicDb { get; init; } = new double[10];
    public ShelfSettings Bass { get; init; } = new(0, 100);
    public ShelfSettings Treble { get; init; } = new(0, 10000);
    public LoudnessSettings Loudness { get; init; } = new();
    public LimiterSettings Limiter { get; init; } = new();
    /// <summary>0.8.0 batch 6: up to 16 parametric bands (the user's own, after the graphic EQ).</summary>
    public PeqBand[] Peq { get; init; } = Array.Empty<PeqBand>();
    /// <summary>0.8.0 batch 6: room correction (imported or measured), applied first; its own switch.</summary>
    public RoomCorrection Room { get; init; } = new();
    /// <summary>0.8.0 batch 6: FIR filter (impulse response), after the room correction; its own switch.</summary>
    public FirSettings Fir { get; init; } = new();

    public static DspPreset Flat => new();

    /// <summary>Clamp everything to legal ranges (spec 11.5 numerical safety): +-12 dB bands, trim -24..+6, Q fixed, shelves +-12.</summary>
    public DspPreset Normalize()
    {
        var g = new double[10];
        for (int i = 0; i < 10; i++) g[i] = i < GraphicDb.Length ? Clamp(Fix(GraphicDb[i]), -12, 12) : 0;
        return this with
        {
            Balance = Clamp(Fix(Balance), -100, 100),
            Channel = NormChannel(Channel),
            TrimDb = Clamp(Fix(TrimDb), -24, 6),
            PreampDb = Clamp(Fix(PreampDb), -24, 12),
            GraphicDb = g,
            Bass = new ShelfSettings(Clamp(Fix(Bass.GainDb), -12, 12), Clamp(Fix(Bass.Hz), 40, 400)),
            Treble = new ShelfSettings(Clamp(Fix(Treble.GainDb), -12, 12), Clamp(Fix(Treble.Hz), 3000, 16000)),
            Loudness = new LoudnessSettings(Loudness.Enabled, Clamp(Fix(Loudness.RefVolume), 10, 100), LoudnessSettings.Curves.Contains(Loudness.Curve) ? Loudness.Curve : "classic", Clamp(double.IsFinite(Loudness.Amount) ? Loudness.Amount : 100, 25, 150)),
            Peq = PeqBand.NormalizeAll(Peq),
            Room = (Room ?? new()).Normalize(),
            Fir = (Fir ?? new()).Normalize(),
            Limiter = new LimiterSettings(Limiter.Enabled, Clamp(Fix(Limiter.CeilingDb), -12, 0), Clamp(Fix(Limiter.ReleaseMs), 50, 200), 0),
        };
    }

    private static double Fix(double v) => double.IsFinite(v) ? v : 0;
    private static double Clamp(double v, double lo, double hi) => v < lo ? lo : v > hi ? hi : v;
}
