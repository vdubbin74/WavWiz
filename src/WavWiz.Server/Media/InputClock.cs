namespace WavWiz.Server.Media;

/// <summary>
/// 0.8.0 batch 5: timestamp sync for an audio input (INPUT_AUDIO). Each message carries the server time of its first frame (the Player stamps the
/// capture time with its clock sync). The offset between that stamp and "frames so far / nominal rate" moves for two reasons: delivery jitter
/// (the OS hands blocks over late, so the stamp is only ever late, never early) and the sound card's own clock drift (a slow, steady slope).
/// The lower envelope of the offset (the minimum of each 2 s window) rejects the jitter; a least-squares line through the last 60 s of minima is
/// the drift. Lost audio (a capture glitch drops a block) shows as an offset that stays high: after 3 messages in a row it is filled with the
/// same length of silence so the input stays on the timeline. A big jump or a stamp going back in time (capture restarted, clock resync) re-bases.
/// Pure: no clocks, no threads; <see cref="InputService"/> feeds it and copies <see cref="Ratio"/> into the input's <see cref="LiveFeed"/>.
/// </summary>
public sealed class InputClock
{
    public const double MaxPpm = 1000, MaxServoPpm = 300;
    public const long WindowUs = 2_000_000; public const int MaxWindows = 30, ConfirmGap = 3;
    public int GapMs { get; init; } = 60;
    public int ResetMs { get; init; } = 2000;

    public enum Kind { Ok, Gap, Reset }

    private bool _have; private int _rate; private long _t0Us; private double _frames;
    private long _winStartUs; private double _winMin = double.PositiveInfinity, _baseline = double.PositiveInfinity;
    private readonly List<(double T, double Off)> _mins = new();
    private int _lateRun; private double _lateMin = double.PositiveInfinity;
    private double _ppm, _jitterUs, _winPeak, _lastPeak;

    /// <summary>The input's clock against the server's, parts per million (+ = the card runs slow: its stamps fall behind its sample count).</summary>
    public double DriftPpm => _ppm;
    /// <summary>Delivery jitter: the larger of the smoothed lateness and the last full window's peak, milliseconds.</summary>
    public double JitterMs => Math.Max(_jitterUs, _lastPeak) / 1000.0;
    public int Gaps { get; private set; }
    public double GapMsFilled { get; private set; }
    public int Resets { get; private set; }
    /// <summary>At least 3 windows (about 6 s) of minima: <see cref="DriftPpm"/> is meaningful.</summary>
    public bool Locked => _mins.Count >= 3;
    /// <summary>The input's real sample rate over its nominal one (multiply the resampler step by this).</summary>
    public double Ratio => 1.0 / (1.0 + _ppm * 1e-6);

    public void Reset() { _have = false; _mins.Clear(); _winMin = _baseline = double.PositiveInfinity; _lateRun = 0; _lateMin = double.PositiveInfinity; _ppm = 0; _jitterUs = _winPeak = _lastPeak = 0; }

    /// <summary>One message: its first frame's server time (0 = the Player had no clock sync: nothing to correct), its frames and nominal rate.
    /// Returns Gap with the silence to insert (frames at <paramref name="rate"/>, BEFORE this message's audio) once lost audio is confirmed.</summary>
    public (Kind Kind, int SilenceFrames) Observe(long serverUs, int frames, int rate)
    {
        if (serverUs <= 0 || frames <= 0 || rate <= 0) return (Kind.Ok, 0);
        if (!_have || rate != _rate) { bool was = _have; Start(serverUs, rate); _frames = frames; if (was) Resets++; return (was ? Kind.Reset : Kind.Ok, 0); }
        double off = serverUs - _t0Us - _frames * 1e6 / _rate;
        double late = off - Expected(serverUs);
        if (late > ResetMs * 1000.0 || late < -ResetMs * 1000.0 / 4) { Start(serverUs, rate); _frames = frames; Resets++; return (Kind.Reset, 0); }
        var result = (Kind.Ok, 0);
        if (late > GapMs * 1000.0)
        {
            _lateRun++; _lateMin = Math.Min(_lateMin, late);
            if (_lateRun >= ConfirmGap)
            {
                int sil = (int)Math.Round(_lateMin * 1e-6 * _rate);
                _frames += sil; off -= sil * 1e6 / _rate; late -= _lateMin;
                Gaps++; GapMsFilled += sil * 1000.0 / _rate; _lateRun = 0; _lateMin = double.PositiveInfinity;
                result = (Kind.Gap, sil);
            }
            else { _frames += frames; return (Kind.Ok, 0); }       // not yet known: keep it out of the envelope and the jitter
        }
        else { _lateRun = 0; _lateMin = double.PositiveInfinity; }
        double lp = Math.Max(0, late);
        _jitterUs += (lp - _jitterUs) * 0.05; _winPeak = Math.Max(_winPeak, lp);
        _winMin = Math.Min(_winMin, off);
        if (serverUs - _winStartUs >= WindowUs) CloseWindow(serverUs);
        _frames += frames;
        return result;
    }

    /// <summary>The ratio to apply: the drift plus a gentle pull of the buffer back to its target (1 ppm per ms off, at most ±300 ppm: inaudible).</summary>
    public static double Servo(double ratio, int bufferedMs, int targetMs)
    {
        double ppm = Math.Clamp(bufferedMs - targetMs, -MaxServoPpm, MaxServoPpm);
        return ratio * (1 + ppm * 1e-6);
    }

    private void Start(long us, int rate) { Reset(); _have = true; _rate = rate; _t0Us = us; _winStartUs = us; _baseline = 0; }

    private double Expected(long us)
    {
        if (!Locked) return Math.Min(_baseline, _winMin);
        double t = (us - _t0Us) * 1e-6; var (a, b) = Fit(); return a + b * t;
    }

    private void CloseWindow(long us)
    {
        if (double.IsFinite(_winMin)) { _mins.Add((((_winStartUs + us) / 2.0 - _t0Us) * 1e-6, _winMin)); if (_mins.Count > MaxWindows) _mins.RemoveAt(0); _baseline = _winMin; }
        _winStartUs = us; _winMin = double.PositiveInfinity; _lastPeak = _winPeak; _winPeak = 0;
        if (Locked) _ppm = Math.Clamp(Fit().B, -MaxPpm, MaxPpm);       // µs of offset per s = ppm
    }

    private (double A, double B) Fit()
    {
        int n = _mins.Count; double st = 0, so = 0, stt = 0, sto = 0;
        foreach (var (t, o) in _mins) { st += t; so += o; stt += t * t; sto += t * o; }
        double d = n * stt - st * st; if (n < 2 || Math.Abs(d) < 1e-9) return (so / Math.Max(1, n), 0);
        double b = (n * sto - st * so) / d; return ((so - b * st) / n, b);
    }
}
