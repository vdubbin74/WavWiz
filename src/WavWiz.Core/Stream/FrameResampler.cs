namespace WavWiz.Core.Stream;

/// <summary>0.8.0: a 20 ms-frame rate converter with one frame of look-ahead (the server-side copies of a native-rate stream).</summary>
public interface IFrameConverter
{
    /// <summary>Push one input frame (interleaved stereo). Returns the PREVIOUS frame converted, or null for the first push.</summary>
    float[]? Push(ReadOnlySpan<float> frame);
    /// <summary>The last pushed frame converted (silence after it); null when nothing is pending.</summary>
    float[]? Flush();
}

/// <summary>
/// 0.8.0 bit-perfect: arbitrary-ratio sample-rate converter for the speakers that are NOT bit-perfect while the house stream runs at the
/// music's own rate (44.1 / 88.2 / 176.4 / 192 kHz -> 48 or 96 kHz). Kaiser-windowed sinc (beta 9, about -90 dB stop band), cutoff at 92 % of
/// the lower Nyquist, evaluated from a 1024-phase table with linear interpolation. Works on whole 20 ms frames: frame k of the output is made
/// when frame k+1 of the input arrives (the filter reaches at most one frame either side), so every copy keeps the same timeline (same
/// playAt per frame index) as the native stream.
/// </summary>
public sealed class FrameResampler : IFrameConverter
{
    const int Phases = 1024; const double Beta = 9.0;
    readonly int _in, _out, _hw; readonly double _step; readonly float[] _table; readonly float[] _w; int _have;
    public int InRate { get; } public int OutRate { get; }

    public FrameResampler(int inRate, int outRate)
    {
        if (inRate <= 0 || outRate <= 0 || inRate % 50 != 0 || outRate % 50 != 0) throw new ArgumentException("rates must be multiples of 50 Hz");
        InRate = inRate; OutRate = outRate; _in = inRate / 50; _out = outRate / 50; _step = (double)inRate / outRate;
        double scale = Math.Min(1.0, (double)outRate / inRate), fc = 0.5 * scale * 0.92;   // cycles per input sample
        _hw = (int)Math.Ceiling(16 / scale);
        if (_hw >= _in) throw new ArgumentException("frame too short for the filter");
        _table = new float[2 * _hw * Phases + 2];
        double i0b = I0(Beta);
        for (int k = 0; k < _table.Length; k++)
        {
            double t = (double)k / Phases - _hw;                         // input samples from the centre
            double s = t == 0 ? 2 * fc : Math.Sin(2 * Math.PI * fc * t) / (Math.PI * t);
            double r = t / _hw, w = Math.Abs(r) >= 1 ? 0 : I0(Beta * Math.Sqrt(1 - r * r)) / i0b;
            _table[k] = (float)(s * w);
        }
        _w = new float[_in * 3 * 2];
    }

    static double I0(double x) { double sum = 1, term = 1, q = x * x / 4; for (int k = 1; k < 60; k++) { term *= q / (k * k); sum += term; if (term < 1e-12 * sum) break; } return sum; }

    public void Reset() { Array.Clear(_w); _have = 0; }

    public float[]? Push(ReadOnlySpan<float> frame)
    {
        int n2 = _in * 2;
        Array.Copy(_w, n2, _w, 0, n2 * 2);
        frame[..n2].CopyTo(_w.AsSpan(n2 * 2));
        _have++;
        return _have >= 2 ? Centre() : null;
    }

    public float[]? Flush()
    {
        if (_have == 0) return null;
        int n2 = _in * 2;
        Array.Copy(_w, n2, _w, 0, n2 * 2); Array.Clear(_w, n2 * 2, n2);
        _have = 0;
        return Centre();
    }

    float[] Centre()
    {
        var o = new float[_out * 2];
        for (int j = 0; j < _out; j++)
        {
            double x = _in + j * _step;                    // position in the window (the centre frame starts at _in)
            int c = (int)Math.Floor(x); double frac = x - c;
            double l = 0, r = 0, g = 0;
            for (int i = c - _hw + 1; i <= c + _hw; i++)
            {
                double t = (i - x + _hw) * Phases;            // table index of (i - x)
                int ti = (int)t; double tf = t - ti;
                if (ti < 0 || ti + 1 >= _table.Length) continue;
                double h = _table[ti] + (_table[ti + 1] - _table[ti]) * tf;
                l += h * _w[i * 2]; r += h * _w[i * 2 + 1]; g += h;
            }
            if (g != 0) { l /= g; r /= g; }                // unity DC gain at every phase (a level or a slow ramp comes out exactly)
            o[2 * j] = (float)l; o[2 * j + 1] = (float)r;
        }
        return o;
    }
}
