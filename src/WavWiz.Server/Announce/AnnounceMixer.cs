using WavWiz.Core.Stream;
using WavWiz.Dsp;

namespace WavWiz.Server.Announce;

/// <summary>
/// 0.7.2 Announce: mixes a live voice over a zone's stream. The music is turned DOWN (ducked, -12 dB by default) - never paused, stopped or
/// skipped - an optional chime plays first, then the voice; when the talker lets go and the voice has played out, the music fades back up.
/// One mixer per zone (playback group). Voice comes in as 48 kHz mono float from any thread (<see cref="Push"/>); <see cref="Mix"/> runs on the
/// group's pump thread at production time. A 96 kHz epoch gets the same voice, each sample held for two output samples (speech needs no more).
/// </summary>
public sealed class AnnounceMixer : ITimedFrameMixer
{
    public const int VoiceRate = 48000;
    public const double DefaultDuckDb = -12;
    public const int DuckDownMs = 200, FadeBackMs = 1000, TailMs = 250, PrebufferMs = 120;
    /// <summary>Anything longer is cut (a stuck button or a page that never said "done").</summary>
    public const int MaxVoiceSeconds = 120;

    private readonly object _l = new();
    private readonly Queue<float[]> _chunks = new(); private float[]? _cur; private int _curPos; private int _queued;
    private bool _ended, _started, _done; private int _tailLeft = -1;
    private double _gain = 1; private readonly double _duck; private long _pushed;
    private PeakLimiter? _lim; private int _limRate;
    private float _hold; private int _holdLeft;

    // 0.8.2 LEVEL: the announcement lands at about the loudness of the music it plays over. Before it starts the mixer listens to the music (frames that pass untouched);
    // the voice is measured as it arrives (speech blocks only). The chime and the voice are then scaled so their RMS = the music's RMS + LevelDb, with a soft clip on the peaks.
    // Why: the voice was added at unity gain on top of a music bed that is ducked 12 dB, and a phone microphone (auto gain + noise suppression) delivers a hot signal, so
    // an announcement came out several dB above the music and 15+ dB above the ducked bed. The zone / speaker volume is applied downstream to the whole mix, so music and
    // voice already share it; only the level of the voice itself was wrong.
    public const double DefaultMusicRmsDb = -16, MaxTargetDb = -11, SpeechFloorDb = -50, MinVoiceGainDb = -24, MaxVoiceGainDb = 12, MusicFloorDb = -60;
    public const int MinMusicBlocks = 40, ColdPreRollMs = 1200;
    /// <summary>User offset from "same loudness as the music", dB (setting <c>announce.levelDb</c>, -12 .. +6, default 0).</summary>
    public double LevelDb { get; set; }
    /// <summary>On = the chime and voice are matched to the music (AnnounceService turns it on); off = the voice is mixed as sent (unity), as before 0.8.2.</summary>
    public bool MatchLevel { get; set; }
    private double _musicSum; private int _musicBlocks;                 // 10 ms mean-square blocks of the music heard before the announcement starts
    private double _vSumSq; private long _vN;                           // speech blocks (above SpeechFloorDb): energy and sample count
    private double _chimeGain = 1, _voiceGain = 1; private bool _chimeGainSet, _voiceGainSet;
    private int _preSamples, _chimeSamples; private long _consumed;
    /// <summary>Gain (linear) applied to the chime / the voice once set; tests and the log read them.</summary>
    public double VoiceGain { get { lock (_l) return _voiceGain; } }
    public double ChimeGain { get { lock (_l) return _chimeGain; } }
    /// <summary>The music's level heard so far (dBFS RMS, gated), or <see cref="DefaultMusicRmsDb"/> when there was not enough of it.</summary>
    public double MusicRmsDb { get { lock (_l) return MusicDbNoLock(); } }
    private double MusicDbNoLock() => _musicBlocks >= MinMusicBlocks ? 10 * Math.Log10(_musicSum / _musicBlocks) : DefaultMusicRmsDb;
    private double TargetDbNoLock() => Math.Min(MaxTargetDb, MusicDbNoLock()) + Math.Clamp(LevelDb, -12, 6);

    /// <summary>0.8.1 (t2775u): server monotonic time (microseconds) at which this announcement starts to be HEARD. Frames that play before it pass through untouched (no duck,
    /// no chime, no voice), so every zone's announcement starts at the same moment no matter how deep its buffer is or whether it was playing. 0 = start at the next frame.</summary>
    public long StartAtUs { get; set; }
    public bool Waiting(long playAtUs) => StartAtUs > 0 && playAtUs < StartAtUs;
    /// <summary>Timed mix: nothing happens until the frame's play time reaches <see cref="StartAtUs"/>.</summary>
    public void Mix(Span<float> buf, int frames, int rate, long playAtUs) { if (Waiting(playAtUs)) { lock (_l) HearMusic(buf, frames, rate); return; } Mix(buf, frames, rate); }

    public double DuckGain => _duck;
    public bool Done { get { lock (_l) return _done; } }
    /// <summary>The music gain now (1 = full, <see cref="DuckGain"/> = ducked) - tests and the UI meter.</summary>
    public double MusicGain { get { lock (_l) return _gain; } }
    public bool Ended { get { lock (_l) return _ended; } }
    /// <summary>Voice samples waiting to be mixed (chime included).</summary>
    public int Queued { get { lock (_l) return _queued + (_cur == null ? 0 : _cur.Length - _curPos); } }

    public AnnounceMixer(bool chime = true, double duckDb = DefaultDuckDb)
    {
        _duck = Math.Pow(10, Math.Clamp(duckDb, -40, 0) / 20);
        if (chime) { var c = Chime(VoiceRate); _chunks.Enqueue(c); _queued += c.Length; _chimeSamples = c.Length; }
    }

    /// <summary>0.8.2: leading silence before the chime for a zone whose speakers are not streaming yet (AirPlay / Cast / DLNA sessions, player buffers start cold), so the first
    /// words are not eaten while the outputs wake up. Only before anything has played.</summary>
    public void SetPreRoll(int ms)
    {
        lock (_l)
        {
            if (ms <= 0 || _consumed > 0 || _preSamples > 0) return;
            var sil = new float[(long)ms * VoiceRate / 1000]; var rest = _chunks.ToArray(); _chunks.Clear(); _chunks.Enqueue(sil); foreach (var c in rest) _chunks.Enqueue(c);
            _queued += sil.Length; _preSamples = sil.Length;
        }
    }
    public int PreRollSamples { get { lock (_l) return _preSamples; } }

    /// <summary>Voice from the talker (48 kHz mono, -1..1). Ignored after <see cref="End"/> or past <see cref="MaxVoiceSeconds"/>.</summary>
    public void Push(ReadOnlySpan<float> mono)
    {
        if (mono.Length == 0) return;
        lock (_l)
        {
            if (_ended) return;
            if (_pushed + mono.Length > (long)MaxVoiceSeconds * VoiceRate) { _ended = true; return; }
            _pushed += mono.Length; _chunks.Enqueue(mono.ToArray()); _queued += mono.Length;
            if (!_voiceGainSet) MeasureSpeech(mono);
        }
    }

    /// <summary>The talker let go (or left): play out what is queued, then fade the music back.</summary>
    public void End() { lock (_l) _ended = true; }

    public void Mix(Span<float> buf, int frames, int rate)
    {
        lock (_l)
        {
            if (_done) return;
            int hold = Math.Max(1, rate / VoiceRate);
            double down = (1 - _duck) / (DuckDownMs * 0.001 * rate), up = (1 - _duck) / (FadeBackMs * 0.001 * rate);
            // the voice starts once a little is buffered (no stutter at the start), or right away for the chime / a short last bit
            if (!_started && (Queued >= PrebufferMs * VoiceRate / 1000 || _ended || _chunks.Count > 0 && _pushed == 0)) _started = true;
            if (!_chimeGainSet) HearMusic(buf, frames, rate);          // an untimed mixer (tests, the first frame) still listens before it speaks
            if (_started && !_chimeGainSet) SetChimeGain();
            for (int i = 0; i < frames; i++)
            {
                float v = 0; bool have = false;
                if (_started)
                {
                    if (_holdLeft > 0) { v = _hold; _holdLeft--; have = true; }
                    else if (NextVoice(out var s)) { s = Level(s); _hold = s; _holdLeft = hold - 1; v = s; have = true; }
                }
                bool releasing = _ended && !have && _holdLeft == 0 && _cur == null && _chunks.Count == 0;
                if (releasing && _tailLeft < 0) _tailLeft = TailMs * rate / 1000;
                if (releasing && _tailLeft > 0) _tailLeft--;
                if (releasing && _tailLeft == 0) _gain = Math.Min(1, _gain + up);
                else _gain = Math.Max(_duck, _gain - down);
                buf[i * 2] = (float)(buf[i * 2] * _gain + v); buf[i * 2 + 1] = (float)(buf[i * 2 + 1] * _gain + v);
            }
            if (_lim == null || _limRate != rate) { _lim = new PeakLimiter(rate); _limRate = rate; }
            _lim.Process(buf, frames, LimiterDefaults);
            if (_tailLeft == 0 && _gain >= 1) _done = true;
        }
    }
    private static readonly LimiterSettings LimiterDefaults = new();

    /// <summary>Scale one queued sample by region: lead-in silence, chime, voice (the voice gain is fixed when the voice starts, from everything that has arrived by then).</summary>
    private float Level(float s)
    {
        long n = _consumed++;
        if (!MatchLevel || n < _preSamples) return s;
        if (n < _preSamples + _chimeSamples) return SoftClip(s * (float)_chimeGain);
        if (!_voiceGainSet) SetVoiceGain();
        return SoftClip(s * (float)_voiceGain);
    }
    private void SetChimeGain()
    {
        _chimeGainSet = true; if (_chimeSamples == 0) return;
        double chimeDb = ChimeRmsDb(); _chimeGain = Math.Min(1, Math.Pow(10, (TargetDbNoLock() - chimeDb) / 20));
    }
    private void SetVoiceGain()
    {
        _voiceGainSet = true; if (_vN < VoiceRate / 20) return;       // under 50 ms of speech heard: leave it as it came
        double voiceDb = 10 * Math.Log10(_vSumSq / _vN);
        _voiceGain = Math.Pow(10, Math.Clamp(TargetDbNoLock() - voiceDb, MinVoiceGainDb, MaxVoiceGainDb) / 20);
    }
    private static double _chimeRms = double.NaN;
    private static double ChimeRmsDb() { if (double.IsNaN(_chimeRms)) { var c = Chime(VoiceRate); double e = 0; foreach (var x in c) e += (double)x * x; _chimeRms = 10 * Math.Log10(e / c.Length); } return _chimeRms; }
    /// <summary>Transparent below 0.7, rounds the peaks off toward 0.95 (never past it).</summary>
    public static float SoftClip(float x)
    {
        float a = Math.Abs(x); if (a <= 0.7f) return x;
        float y = 0.7f + 0.25f * (float)Math.Tanh((a - 0.7f) / 0.25f);
        return x < 0 ? -y : y;
    }
    /// <summary>10 ms mean-square blocks of the music passing by (stereo, L/R averaged); silence below <see cref="MusicFloorDb"/> is ignored.</summary>
    private void HearMusic(Span<float> buf, int frames, int rate)
    {
        int blk = Math.Max(1, rate / 100);
        for (int o = 0; o < frames; o += blk)
        {
            int n = Math.Min(blk, frames - o); double e = 0;
            for (int i = o; i < o + n; i++) { double l = buf[i * 2], r = buf[i * 2 + 1]; e += (l * l + r * r) * 0.5; }
            e /= n; if (e > 1e-6) { _musicSum += e; _musicBlocks++; }
        }
    }
    private void MeasureSpeech(ReadOnlySpan<float> x)
    {
        const int blk = VoiceRate / 50;                                  // 20 ms
        for (int o = 0; o < x.Length; o += blk)
        {
            int n = Math.Min(blk, x.Length - o); double e = 0;
            for (int i = o; i < o + n; i++) e += (double)x[i] * x[i];
            if (e / n > 1e-5) { _vSumSq += e; _vN += n; }              // above -50 dBFS RMS
        }
    }

    private bool NextVoice(out float s)
    {
        while (_cur == null || _curPos >= _cur.Length)
        {
            if (_chunks.Count == 0) { _cur = null; s = 0; return false; }
            _cur = _chunks.Dequeue(); _queued -= _cur.Length; _curPos = 0;
        }
        s = _cur[_curPos++]; return true;
    }

    /// <summary>The "ding-dong" before an announcement: two soft bell tones (G5 then E5) with a quick attack and an exponential decay, ~0.9 s, peak about -10 dBFS.</summary>
    public static float[] Chime(int rate = VoiceRate)
    {
        int n1 = rate * 38 / 100, n2 = rate * 55 / 100; var o = new float[n1 + n2];
        void Tone(int at, int len, double f, double tau)
        {
            for (int i = 0; i < len; i++)
            {
                double t = (double)i / rate, env = Math.Min(1, t / 0.006) * Math.Exp(-t / tau);
                double x = Math.Sin(2 * Math.PI * f * t) + 0.28 * Math.Sin(2 * Math.PI * 2 * f * t) + 0.08 * Math.Sin(2 * Math.PI * 3 * f * t);
                o[at + i] += (float)(0.3 * env * x / 1.36);
            }
        }
        Tone(0, n1, 783.99, 0.16); Tone(n1, n2, 659.25, 0.22);
        return o;
    }

    /// <summary>16-bit little-endian PCM (what the page sends) to float, resampled to 48 kHz from <paramref name="rate"/> (linear; speech only).</summary>
    public static float[] FromPcm16(ReadOnlySpan<byte> pcm, int rate)
    {
        int n = pcm.Length / 2; var x = new float[n];
        for (int i = 0; i < n; i++) x[i] = (short)(pcm[i * 2] | pcm[i * 2 + 1] << 8) / 32768f;
        return Resample(x, rate);
    }
    public static float[] Resample(float[] x, int rate)
    {
        if (rate == VoiceRate || rate <= 0 || x.Length == 0) return x;
        int m = (int)((long)x.Length * VoiceRate / rate); var y = new float[m]; double step = (double)rate / VoiceRate;
        for (int i = 0; i < m; i++) { double p = i * step; int a = (int)p; double f = p - a; float b = a + 1 < x.Length ? x[a + 1] : x[a]; y[i] = (float)(x[a] * (1 - f) + b * f); }
        return y;
    }
}
