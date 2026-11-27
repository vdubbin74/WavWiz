namespace WavWiz.Dsp;

/// <summary>0.8.0 batch 6: in-place radix-2 complex FFT (size a power of two). Twiddles are precomputed; no allocation per call.</summary>
public sealed class Fft
{
    public readonly int N; private readonly double[] _cos, _sin; private readonly int[] _rev;
    public Fft(int n)
    {
        if (n < 2 || (n & (n - 1)) != 0) throw new ArgumentException("power of two", nameof(n));
        N = n; _cos = new double[n / 2]; _sin = new double[n / 2]; _rev = new int[n];
        for (int i = 0; i < n / 2; i++) { _cos[i] = Math.Cos(2 * Math.PI * i / n); _sin[i] = -Math.Sin(2 * Math.PI * i / n); }
        int bits = 0; while ((1 << bits) < n) bits++;
        for (int i = 0; i < n; i++) { int r = 0; for (int b = 0; b < bits; b++) if ((i & (1 << b)) != 0) r |= 1 << (bits - 1 - b); _rev[i] = r; }
    }
    /// <summary>Forward (inverse = false) or inverse (scaled by 1/N) transform.</summary>
    public void Run(double[] re, double[] im, bool inverse)
    {
        int n = N;
        for (int i = 0; i < n; i++) { int r = _rev[i]; if (r > i) { (re[i], re[r]) = (re[r], re[i]); (im[i], im[r]) = (im[r], im[i]); } }
        for (int size = 2; size <= n; size <<= 1)
        {
            int half = size >> 1, step = n / size;
            for (int st = 0; st < n; st += size)
                for (int k = 0; k < half; k++)
                {
                    double wr = _cos[k * step], wi = inverse ? -_sin[k * step] : _sin[k * step];
                    int a = st + k, b = a + half;
                    double tr = re[b] * wr - im[b] * wi, ti = re[b] * wi + im[b] * wr;
                    re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
                }
        }
        if (inverse) { double s = 1.0 / n; for (int i = 0; i < n; i++) { re[i] *= s; im[i] *= s; } }
    }
}

/// <summary>
/// 0.8.0 batch 6: stereo FIR convolution, uniformly partitioned overlap-save (block <see cref="Block"/> = 256 samples, FFT 512). The latency is
/// one block plus the filter's own delay (its main peak), reported as <see cref="LatencyUs"/> so the sync plays this speaker that much earlier.
/// Built off the audio thread; <see cref="Process"/> never allocates. One set of taps for both channels, or one per channel.
/// </summary>
public sealed class FirConvolver
{
    public const int Block = 256;
    private const int N = Block * 2;
    private readonly Fft _fft = new(N);
    private readonly int _parts, _ch;
    private readonly double[][] _hRe, _hIm;           // [ch * parts + p] spectra of the partitions
    private readonly double[][] _xRe, _xIm;           // [ch * parts + p] input spectra ring (frequency-domain delay line)
    private readonly double[][] _last;                // [ch] the previous input block (overlap)
    private readonly float[][] _in, _out;             // [ch] current input block / output block being read
    private readonly double[] _re = new double[N], _im = new double[N], _accRe = new double[N], _accIm = new double[N];
    private int _pos, _ring;
    public readonly int DelaySamples, Taps, SampleRate;
    public long LatencyUs => (long)((Block + DelaySamples) * 1_000_000L / SampleRate);

    public FirConvolver(float[][] taps, int sampleRate)
    {
        if (taps.Length is < 1 or > 2 || taps[0].Length == 0) throw new ArgumentException("1 or 2 channels of taps");
        SampleRate = sampleRate; Taps = taps[0].Length; _ch = 2;
        _parts = (Taps + Block - 1) / Block;
        _hRe = new double[2 * _parts][]; _hIm = new double[2 * _parts][]; _xRe = new double[2 * _parts][]; _xIm = new double[2 * _parts][];
        for (int c = 0; c < 2; c++)
        {
            var t = taps[Math.Min(c, taps.Length - 1)];
            for (int p = 0; p < _parts; p++)
            {
                var re = new double[N]; var im = new double[N];
                for (int i = 0; i < Block && p * Block + i < t.Length; i++) re[i] = t[p * Block + i];
                _fft.Run(re, im, false);
                _hRe[c * _parts + p] = re; _hIm[c * _parts + p] = im; _xRe[c * _parts + p] = new double[N]; _xIm[c * _parts + p] = new double[N];
            }
        }
        _last = new[] { new double[Block], new double[Block] }; _in = new[] { new float[Block], new float[Block] }; _out = new[] { new float[Block], new float[Block] };
        DelaySamples = PeakIndex(taps[0]);
    }

    /// <summary>The filter's own delay: the index of its largest tap (0 for a minimum-phase filter, the middle for a linear-phase one).</summary>
    public static int PeakIndex(float[] t) { int k = 0; float m = 0; for (int i = 0; i < t.Length; i++) { var a = Math.Abs(t[i]); if (a > m) { m = a; k = i; } } return k; }

    /// <summary>In place, stereo interleaved.</summary>
    public void Process(Span<float> buf, int frames)
    {
        for (int i = 0; i < frames; i++)
        {
            _in[0][_pos] = buf[i * 2]; _in[1][_pos] = buf[i * 2 + 1];
            buf[i * 2] = _out[0][_pos]; buf[i * 2 + 1] = _out[1][_pos];
            if (++_pos == Block) { _pos = 0; RunBlock(); }
        }
    }

    private void RunBlock()
    {
        _ring = (_ring + _parts - 1) % _parts;          // newest spectrum goes to slot _ring
        for (int c = 0; c < _ch; c++)
        {
            var last = _last[c]; var inp = _in[c];
            for (int i = 0; i < Block; i++) { _re[i] = last[i]; _re[Block + i] = inp[i]; _im[i] = 0; _im[Block + i] = 0; last[i] = inp[i]; }
            _fft.Run(_re, _im, false);
            Array.Copy(_re, _xRe[c * _parts + _ring], N); Array.Copy(_im, _xIm[c * _parts + _ring], N);
            Array.Clear(_accRe); Array.Clear(_accIm);
            for (int p = 0; p < _parts; p++)
            {
                int xs = c * _parts + (_ring + p) % _parts, hs = c * _parts + p;
                var xr = _xRe[xs]; var xi = _xIm[xs]; var hr = _hRe[hs]; var hi = _hIm[hs];
                for (int k = 0; k < N; k++) { _accRe[k] += xr[k] * hr[k] - xi[k] * hi[k]; _accIm[k] += xr[k] * hi[k] + xi[k] * hr[k]; }
            }
            _fft.Run(_accRe, _accIm, true);
            var o = _out[c];
            for (int i = 0; i < Block; i++) { var v = _accRe[Block + i]; o[i] = double.IsFinite(v) ? (float)v : 0f; }
        }
    }

    /// <summary>Magnitude (dB) of channel 0 at a frequency (direct DFT of the taps; for the EQ graph).</summary>
    public static double MagnitudeDb(float[] taps, double hz, int rate)
    {
        double w = 2 * Math.PI * hz / rate, re = 0, im = 0;
        for (int n = 0; n < taps.Length; n++) { re += taps[n] * Math.Cos(w * n); im -= taps[n] * Math.Sin(w * n); }
        return 10 * Math.Log10(Math.Max(re * re + im * im, 1e-20));
    }

    /// <summary>Taps designed at <paramref name="from"/> Hz for a player at <paramref name="to"/> Hz: Kaiser-windowed sinc interpolation, gain kept
    /// (the sum of the taps), band-limited to the lower Nyquist. Same rate = the same array.</summary>
    public static float[] Resample(float[] t, int from, int to)
    {
        if (from == to || t.Length == 0) return t;
        const int half = 24;
        // the interpolation kernel reaches half input samples to each side: a response that starts at tap 0 (minimum phase) would lose the part
        // of it before tap 0, so the output starts half input samples early (a tiny extra delay, included in the reported latency)
        double r = (double)to / from; int n = Math.Max(1, (int)Math.Round((t.Length + 2 * half) * r));
        double cut = Math.Min(1.0, r), beta = 8.0, i0b = I0(beta); var o = new float[n];
        for (int j = 0; j < n; j++)
        {
            double x = j / r - half; int k0 = (int)Math.Floor(x) - half, k1 = (int)Math.Floor(x) + half; double acc = 0;
            for (int k = Math.Max(0, k0); k <= Math.Min(t.Length - 1, k1); k++)
            {
                double d = x - k, a = d / (half + 1); if (Math.Abs(a) >= 1) continue;
                double sinc = d == 0 ? cut : Math.Sin(Math.PI * cut * d) / (Math.PI * d);
                acc += t[k] * sinc * I0(beta * Math.Sqrt(1 - a * a)) / i0b;
            }
            o[j] = (float)(acc / r);                          // per output step: keeps the sum (DC gain) of the taps
        }
        return o;
    }
    private static double I0(double x) { double s = 1, t = 1; for (int k = 1; k < 30; k++) { t *= x / (2 * k); s += t * t; } return s; }
}
