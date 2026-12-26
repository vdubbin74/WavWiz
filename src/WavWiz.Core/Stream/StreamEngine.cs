using WavWiz.Core.Clock;
using WavWiz.Core.Protocol;

namespace WavWiz.Core.Stream;

/// <summary>Decoded audio at the stream format (48 kHz stereo float). Implemented by the queue/decoder (server) and by test sources.</summary>
public interface ISampleSource
{
    /// <summary>Fill up to <paramref name="frames"/> stereo frames. Returns the number produced; fewer than requested means the source ended or
    /// has nothing available right now (see <see cref="Ended"/>).</summary>
    int Read(Span<float> interleavedStereo, int frames);
    bool Ended { get; }
    /// <summary>0.4.9 F77: the rate this source delivers (48 or 96 kHz; 0.8.0: any <see cref="Wire.NativeRates"/> while a bit-perfect speaker
    /// listens). Read once at <see cref="StreamEngine.Play"/>.</summary>
    int Rate => Wire.SampleRate;
    /// <summary>0.8.0: the rate every speaker that is not bit-perfect gets (48 kHz, or 96 kHz with Studio Max). Equals Rate for a plain stream.</summary>
    int SharedRate => Wire.NormalizeRate(Rate);
    /// <summary>HWMP-162: ms ahead of "now" this source may be read, when it is fed in real time by an outside sender (incoming AirPlay / Spotify /
    /// audio input). Null = no limit (files, radio: they can be read as far ahead as the speakers' buffers). See <see cref="StreamEngine.Pump"/>.</summary>
    int? LiveAheadMs => null;
}

public interface IStreamSubscriber
{
    string Id { get; }
    /// <summary>How far ahead of "now" this subscriber wants audio (3 s Ethernet / 4 s Wi-Fi by default, spec 7.4).</summary>
    int BufferDepthMs { get; }
    void Send(byte[] message);
    /// <summary>0.4.9 F77: the highest rate this subscriber takes (HELLO MaxRate). A 96 kHz stream is sent to anyone below that as a 48 kHz copy.</summary>
    int MaxRate => Wire.SampleRate;
    /// <summary>0.8.0: &gt; 0 when this subscriber is a bit-perfect output that takes the music's own rate (up to this) untouched.</summary>
    int NativeMaxRate => 0;
}

/// <summary>
/// Server-side house stream (spec 5.1, 7.4). One timeline for all zones: frame n of an epoch has playAt = epochStart + n*20 ms in
/// SERVER monotonic time; the timeline is paced by the server's monotonic clock, never by a sound card (spec 9.4).
/// Single-threaded by contract: the caller serializes Play/Stop/Pump/Subscribe (the server host runs it on one timer thread).
/// </summary>
public delegate void FrameTapHandler(long playAtUs, ReadOnlySpan<float> interleavedStereo);

/// <summary>0.7.2 Announce: changes each produced 20 ms frame in place (ducks the music and adds the voice) before it is encoded and sent.
/// Runs on the pump thread under the caller's lock, at production time (up to the deepest buffer ahead of "now"), so every zone hears it together.</summary>
public interface IFrameMixer
{
    void Mix(Span<float> interleavedStereo, int frames, int rate);
}

/// <summary>0.8.1 (t2775u): a frame mixer that also learns WHEN the frame plays (server monotonic time), so an announcement can start at one agreed moment in every zone
/// instead of wherever each zone's pre-produced buffer happens to end.</summary>
public interface ITimedFrameMixer : IFrameMixer
{
    void Mix(Span<float> interleavedStereo, int frames, int rate, long playAtUs);
}

public sealed class StreamEngine
{
    /// <summary>Optional listener for each produced 20 ms frame (the visualizer feed). Runs on the pump thread: keep it tiny.</summary>
    public FrameTapHandler? FrameTap;
    /// <summary>0.7.2: set while an announcement plays (null otherwise). Survives <see cref="Play"/> (a new song keeps the announcement going).</summary>
    public IFrameMixer? Mixer;
    public const long FrameUs = 20_000;
    private sealed class Sent { public long Index; public byte[] Message = null!; public byte[]? Message48, Message96; }   // F77: Message48 = the 48 kHz copy (same bytes at 48 kHz; filled one frame late at 96 kHz); 0.8.0 Message96 = the 96 kHz copy of a faster native stream

    private readonly IMonotonicClock _clock;
    private readonly List<IStreamSubscriber> _subs = new();
    private readonly Dictionary<string, long> _nextIdx = new();
    private readonly List<Sent> _ring = new();
    private readonly float[] _buf = new float[Wire.FrameSamplesAt(Wire.MaxNativeRate) * 2];
    private IFrameConverter? _dec, _dec96;   // 0.8.0: native -> 48 kHz (and -> 96 kHz with Studio Max) copies
    private ISampleSource? _src;
    private long _produced;          // next frame index to produce
    private int _fill;               // frames already in _buf for the frame being assembled
    private bool _sourceDone;
    private long _stopAtUs = long.MaxValue;
    private uint _seq;

    /// <summary>0.4.9 F77: the rate of the current epoch (48 kHz or 96 kHz); frames are always 20 ms, so <see cref="FrameSamples"/> follows it.</summary>
    public int Rate { get; private set; } = Wire.SampleRate;
    public int FrameSamples => Wire.FrameSamplesAt(Rate);
    /// <summary>0.8.0: the rate the speakers that are not bit-perfect get (48 or 96 kHz).</summary>
    public int SharedRate { get; private set; } = Wire.SampleRate;
    /// <summary>The rate a subscriber gets: the epoch's rate if it can take it (0.8.0: a bit-perfect output takes the music's own rate), else the
    /// shared 96 / 48 kHz server-side copy (same timeline, so the zone stays in sync).</summary>
    public int RateFor(IStreamSubscriber s) => RateFor(Rate, SharedRate, s.MaxRate, s.NativeMaxRate);
    /// <summary>Pure (0.8.0): see <see cref="RateFor(IStreamSubscriber)"/>.</summary>
    public static int RateFor(int rate, int sharedRate, int maxRate, int nativeMaxRate)
    {
        if (nativeMaxRate >= rate && Wire.IsNativeRate(rate)) return rate;
        if (rate == Wire.SampleRate) return rate;
        if (rate == Wire.MaxStreamRate && sharedRate == rate) return maxRate >= rate ? rate : Wire.SampleRate;   // F77 Studio Max as before
        return sharedRate >= Wire.MaxStreamRate && maxRate >= Wire.MaxStreamRate && rate > Wire.MaxStreamRate ? Wire.MaxStreamRate : Wire.SampleRate;
    }
    public uint Epoch { get; private set; }
    public long EpochStartUs { get; private set; }
    public bool Playing { get; private set; }
    public long RingKeepUs { get; init; } = 10_000_000;
    /// <summary>A starved source is padded with silence for frames due within this horizon (default 500 ms).</summary>
    public long StarveFillAheadUs { get; init; } = 500_000;
    public int FramesProduced => (int)_produced;
    /// <summary>Server time at which the NEXT frame to be produced will play: the earliest moment a mixer attached now can be heard (the frames before it are already made).</summary>
    public long NextFramePlayAtUs => EpochStartUs + _produced * FrameUs;

    public StreamEngine(IMonotonicClock clock) { _clock = clock; }

    /// <summary>Start (or restart: seek, skip, jump) a new epoch at now + lead. Players drop older frames (spec 7.4).</summary>
    public void Play(ISampleSource source, long leadUs)
    {
        _src = source; _sourceDone = false; _fill = 0; _stopAtUs = long.MaxValue;
        Epoch++; EpochStartUs = _clock.NowUs + leadUs; _produced = 0; _ring.Clear(); _nextIdx.Clear();
        Playing = true;
        Rate = Wire.IsNativeRate(source.Rate) ? source.Rate : Wire.NormalizeRate(source.Rate);
        SharedRate = Wire.NormalizeRate(Math.Min(source.SharedRate, Rate >= Wire.MaxStreamRate ? Wire.MaxStreamRate : Wire.SampleRate));
        _dec = Converter(Rate, Wire.SampleRate, FrameSamples);
        _dec96 = SharedRate == Wire.MaxStreamRate && Rate > Wire.MaxStreamRate ? Converter(Rate, Wire.MaxStreamRate, FrameSamples) : null;
        uint seq = _seq++;
        foreach (var s in _subs) { s.Send(Wire.EncodeEpoch(seq, Epoch, EpochStartUs, RateFor(s))); _nextIdx[s.Id] = 0; }
    }

    /// <summary>Pause/stop = STOP_AT now + lead with a short fade on the players (spec 7.4).</summary>
    public void Stop(long leadUs)
    {
        if (!Playing) return;
        long at = _clock.NowUs + leadUs;
        BroadcastStopAt(at);
        _stopAtUs = at;
    }

    private void BroadcastStopAt(long at)
    {
        var msg = Wire.EncodeStopAt(_seq++, Epoch, at);
        foreach (var s in _subs) s.Send(msg);
    }

    /// <summary>Zone turned on / late join / reconnect: start at the current timeline position (spec 7.6). Players do not resume where they stopped.</summary>
    public void Subscribe(IStreamSubscriber sub)
    {
        // Premium 0.1.2 (Trevor, Dec 13 2026: Sonos silent in a mixed zone): the SAME subscriber subscribing again (an AirPlay / Cast / DLNA card
        // push re-enables it on every zone patch, e.g. each volume change) must not rewind its feed to "now - 60 ms". That re-sent the last
        // ~3 s it already had, the AirPlay 2 sender saw its RTP timeline jump back, restarted its AAC encoder without a new anchor, and the
        // speaker went silent. A reconnect is a new object and still starts at the current position as before (spec 7.6).
        if (_subs.Any(s => ReferenceEquals(s, sub))) return;
        _subs.RemoveAll(s => s.Id == sub.Id);
        _subs.Add(sub);
        if (!Playing) return;
        sub.Send(Wire.EncodeEpoch(_seq++, Epoch, EpochStartUs, RateFor(sub)));
        if (_stopAtUs != long.MaxValue) sub.Send(Wire.EncodeStopAt(_seq++, Epoch, _stopAtUs));
        long now = _clock.NowUs;
        long firstIdx = Math.Max(0, (now - 60_000 - EpochStartUs) / FrameUs);
        _nextIdx[sub.Id] = firstIdx;
    }

    /// <summary>After the stop time has passed: forget the source so nothing more is produced. Subscribers already got STOP_AT.</summary>
    public void Halt() { Playing = false; _src = null; _dec = null; _dec96 = null; _ring.Clear(); _nextIdx.Clear(); _stopAtUs = long.MaxValue; }
    public long StopAtUs => _stopAtUs;

    /// <summary>0.4.0: a subscriber moves to another group - tell it to fade out right away (STOP_AT now + lead), then drop it. Others are unaffected.</summary>
    public void Release(string id, long leadUs)
    {
        var sub = _subs.Find(s => s.Id == id); if (sub == null) return;
        if (Playing) sub.Send(Wire.EncodeStopAt(_seq++, Epoch, _clock.NowUs + leadUs));
        Unsubscribe(id);
    }

    public IReadOnlyList<IStreamSubscriber> Subscribers => _subs;
    public void Unsubscribe(string id) { _subs.RemoveAll(s => s.Id == id); _nextIdx.Remove(id); }

    /// <summary>Produce frames up to the deepest subscriber's buffer horizon and deliver to each subscriber up to its own horizon.</summary>
    public void Pump()
    {
        if (!Playing || _src == null) return;
        long now = _clock.NowUs;
        int maxDepthMs = 0;
        foreach (var s in _subs) maxDepthMs = Math.Max(maxDepthMs, s.BufferDepthMs);
        long horizon = now + maxDepthMs * 1000L;
        // HWMP-162: a real-time sender (phone AirPlay) only delivers about 2 s ahead, less than the 3 - 4.5 s the speakers buffer. Reading that far
        // ahead emptied the live buffer, counted a drop-out and then waited to refill it (about 1.8 s of silence every couple of seconds).
        // Such a source is read only up to its own lead ahead of now; frames keep their play times, so speakers stay in sync.
        if (_src.LiveAheadMs is int liveMs && liveMs >= 0) horizon = Math.Min(horizon, now + liveMs * 1000L);
        while (!_sourceDone && EpochStartUs + _produced * FrameUs <= horizon)
        {
            // accumulate a whole 20 ms frame (a decoder may deliver it in pieces); never pad mid-stream unless the frame is due
            int got = _src.Read(_buf.AsSpan(_fill * 2), FrameSamples - _fill);
            _fill += got;
            if (_fill == FrameSamples) { AddFrame(); _fill = 0; continue; }
            if (_src.Ended)
            {
                _sourceDone = true;
                if (_fill > 0) { Array.Clear(_buf, _fill * 2, (FrameSamples - _fill) * 2); AddFrame(); _fill = 0; }
                FlushDecimator();
                long end = EpochStartUs + _produced * FrameUs;
                _stopAtUs = Math.Min(_stopAtUs, end);
                BroadcastStopAt(_stopAtUs);
                break;
            }
            // Nothing (more) available (radio stall / slow share). While there is still time, wait; once the frame would be due soon,
            // keep the house timeline moving with silence so every zone stays aligned when audio resumes.
            if (EpochStartUs + _produced * FrameUs > now + StarveFillAheadUs) break;
            Array.Clear(_buf, _fill * 2, (FrameSamples - _fill) * 2);
            AddFrame(); _fill = 0;
        }
        foreach (var s in _subs)
        {
            long next = _nextIdx.TryGetValue(s.Id, out var n) ? n : 0;
            long limit = now + s.BufferDepthMs * 1000L;
            int want = RateFor(s);
            foreach (var f in _ring)
            {
                if (f.Index < next) continue;
                if (EpochStartUs + f.Index * FrameUs > limit) break;
                var m = want == Rate ? f.Message : want == Wire.SampleRate ? f.Message48 : f.Message96;
                if (m == null) break;                    // its 48 kHz copy needs the next frame (look-ahead): next pump
                s.Send(m);
                next = f.Index + 1;
            }
            _nextIdx[s.Id] = next;
        }
        // prune frames older than the ring window
        long keepFrom = (now - RingKeepUs - EpochStartUs) / FrameUs;
        int drop = 0;
        while (drop < _ring.Count && _ring[drop].Index < keepFrom) drop++;
        if (drop > 0) _ring.RemoveRange(0, drop);
    }

    private void AddFrame()
    {
        long idx = _produced++;
        long playAt = EpochStartUs + idx * FrameUs;
        var buf = _buf.AsSpan(0, FrameSamples * 2);
        if (Mixer is ITimedFrameMixer tm) tm.Mix(buf, FrameSamples, Rate, playAt); else Mixer?.Mix(buf, FrameSamples, Rate);
        var msg = Wire.EncodeAudio((uint)idx, playAt, Epoch, buf);
        var sent = new Sent { Index = idx, Message = msg, Message96 = Rate == Wire.MaxStreamRate ? msg : null };
        if (_dec == null) { sent.Message48 = msg; _ring.Add(sent); FrameTap?.Invoke(playAt, buf); return; }
        _ring.Add(sent);
        var low = _dec.Push(buf);                    // the 48 kHz copy of the PREVIOUS frame (zero-delay filter, one frame look-ahead)
        if (low != null) SetLow(idx - 1, low);
        if (_dec96?.Push(buf) is { } mid) SetMid(idx - 1, mid);
    }

    /// <summary>0.8.0: the converter from the epoch's rate to <paramref name="to"/> (null when equal): the exact half-band filter for 2:1, else the
    /// windowed-sinc resampler.</summary>
    public static IFrameConverter? Converter(int from, int to, int framesIn) =>
        from == to ? null : from == 2 * to ? new HalfbandDecimator(framesIn) : new FrameResampler(from, to);

    private void FlushDecimator() { if (_dec?.Flush() is { } low) SetLow(_produced - 1, low); if (_dec96?.Flush() is { } mid) SetMid(_produced - 1, mid); }

    private void SetMid(long idx, float[] mid)
    {
        long playAt = EpochStartUs + idx * FrameUs;
        for (int i = _ring.Count - 1; i >= 0; i--) if (_ring[i].Index == idx) { _ring[i].Message96 = Wire.EncodeAudio((uint)idx, playAt, Epoch, mid); break; }
    }

    private void SetLow(long idx, float[] low)
    {
        long playAt = EpochStartUs + idx * FrameUs;
        for (int i = _ring.Count - 1; i >= 0; i--) if (_ring[i].Index == idx) { _ring[i].Message48 = Wire.EncodeAudio((uint)idx, playAt, Epoch, low); break; }
        FrameTap?.Invoke(playAt, low);               // the visualizer always analyses 48 kHz
    }

    /// <summary>Position of the house stream in samples at a server time (for UI position and tests).</summary>
    public long PositionSamplesAt(long serverUs) => (long)((serverUs - EpochStartUs) * (Rate / 1e6));
}
