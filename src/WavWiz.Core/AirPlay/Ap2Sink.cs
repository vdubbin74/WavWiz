using System.Collections.Concurrent;
using WavWiz.Core.Clock;
using WavWiz.Core.Protocol;
using WavWiz.Core.Stream;

namespace WavWiz.Core.AirPlay;

/// <summary>
/// 0.5.0 stage 10: an AirPlay 2 speaker as a WavWiz stream subscriber (like <see cref="AirPlaySink"/> for AirPlay 1).
/// House frames (48 kHz, playAtUs) are resampled to 44.1 kHz and mapped to RTP with the same delay-compensated mapping;
/// the RTP timeline is tied to WavWiz's PTP clock (house clock + fixed offset).
/// Buffered mode (default): AAC-LC via ffmpeg over TCP, one SETRATEANCHORTIME at start, FLUSHBUFFERED on epoch change /
/// STOP_AT (instant pause/seek), a fresh encoder per continuous segment. Realtime mode (fallback): ALAC over UDP,
/// 0xD7 announces every second, RTSP FLUSH on discontinuities.
/// </summary>
public sealed class Ap2Sink : IStreamSubscriber, IAsyncDisposable
{
    readonly Ap2Session _s; readonly PtpMaster _ptp; readonly IMonotonicClock _clock; readonly bool _buffered; readonly string? _ff;
    readonly object _l = new(); readonly Resampler48To44 _rs = new();
    readonly short[] _acc = new short[1024 * 2 * 4]; int _accN; uint _accRtp;
    readonly Queue<(uint Rtp, byte[] Payload)> _pending = new();
    readonly CancellationTokenSource _cts = new();
    readonly long _t0; readonly uint _base; readonly long _ptpOffsetNs;
    uint _epoch; bool _stopFired; long _stopAt = long.MaxValue; long _expectNextRtp = -1; bool _first = true;
    ushort _seq = (ushort)Random.Shared.Next(); uint _bseq = (uint)Random.Shared.Next(0, 1 << 23);
    volatile bool _paused; uint _nextTs; long _nextAnnUs; ushort _annSeq; Task? _pump;
    bool _anchorLogged;
    // buffered: current encoder segment
    AacLiveEncoder? _enc; ConcurrentQueue<uint>? _encRtps; System.Threading.Channels.Channel<short[]>? _pcmCh; Task? _encReader; readonly SemaphoreSlim _tx = new(1, 1);

    public string Id { get; }
    public bool Buffered => _buffered;
    public int BufferDepthMs { get; set; } = 3000;
    public int DelayMs { get; set; }
    public int SendAheadMs { get; set; } = 1500;
    /// <summary>Buffered mode uses <see cref="Ap2Session.BufferedAac44100Ssrc"/>; realtime ALAC keeps a random SSRC.</summary>
    public uint Ssrc { get; }
    public long Packets, Announces, Flushes, FramesIn, Segments, Dups, Jumps;
    long _lastPlayAt = long.MinValue;
    public Action<string>? Log;
    /// <summary>Optional per-speaker 48 kHz stereo float PCM transform (e.g. DspChain: Trim, Loudness, EQ, Balance, Room EQ, FIR).</summary>
    public Action<Span<float>, int>? PcmTransform;
    float[] _dspPcm = Array.Empty<float>();
    int Chunk => _buffered ? AacLiveEncoder.FramesPerPacket : Ap2Session.Spf;

    public Ap2Sink(string id, Ap2Session s, PtpMaster ptp, IMonotonicClock clock, bool buffered, string? ffmpeg)
    {
        if (buffered && string.IsNullOrEmpty(ffmpeg)) throw new ArgumentException("buffered AirPlay 2 needs ffmpeg");
        Id = id; _s = s; _ptp = ptp; _clock = clock; _buffered = buffered; _ff = ffmpeg;
        Ssrc = buffered ? Ap2Session.BufferedAac44100Ssrc : (uint)Random.Shared.Next();
        _t0 = clock.NowUs; _base = (uint)Random.Shared.Next();
        _ptpOffsetNs = (long)ptp.NowNs - clock.NowUs * 1000;
    }

    public uint RtpAt(long tUs) => (uint)(_base + (long)Math.Round((tUs - _t0 - DelayMs * 1000L) * 0.0441));
    public uint RtpRaw(long tUs) => (uint)(_base + (long)Math.Round((tUs - _t0) * 0.0441));
    public long TimeOfRtp(uint rtp) => _t0 + (long)Math.Round((int)(rtp - _base) / 0.0441);
    public ulong PtpOf(long tUs) => (ulong)(tUs * 1000 + _ptpOffsetNs);

    public async Task StartAsync()
    {
        // buffered: each continuous segment anchors its first packet (rtp, play time) on the same linear timeline
        _paused = true;
        await Task.CompletedTask;
        _pump = Task.Run(() => Pump(_cts.Token));
        _ = Task.Run(() => StatsLoop(_cts.Token));
    }

    // Dec 13 2026 (Trevor: Sonos silent in a mixed zone): one stats line every 10 s while audio is arriving, for buffered AAC and realtime ALAC alike,
    // plus a warning when frames keep arriving but no packets leave (feed / encoder / socket stall). Before this, stats were logged only once, 5 s after the first anchor.
    long _stFrames, _stPackets; int _stStall;
    async Task StatsLoop(CancellationToken ct)
    {
        try
        {
            while (!ct.IsCancellationRequested)
            {
                await Task.Delay(10_000, ct);
                long f = Interlocked.Read(ref FramesIn), p = Interlocked.Read(ref Packets);
                long df = f - _stFrames, dp = p - _stPackets; _stFrames = f; _stPackets = p;
                if (df == 0 && dp == 0) { _stStall = 0; continue; }   // nothing playing: stay quiet
                Log?.Invoke($"stats10 {(_buffered ? "buffered-aac" : "realtime-alac")} framesIn={f} (+{df}) packets={p} (+{dp}) flushes={Flushes} segments={Segments} dups={Dups} jumps={Jumps} announces={Announces} ptpSyncs={_ptp.SyncsSent} ptpDelayReqs={_ptp.DelayReqs}");
                if (df > 0 && dp == 0) { if (++_stStall >= 1) Log?.Invoke($"FEED STALL: {df} audio frames arrived in the last 10 s but no {(_buffered ? "AAC" : "ALAC")} packets were sent to the speaker"); }
                else _stStall = 0;
            }
        }
        catch (OperationCanceledException) { }
    }

    public void Send(byte[] m)
    {
        if (!Wire.TryReadHeader(m, out var h, out _)) return;
        var p = m.AsSpan(Wire.HeaderSize, (int)h.PayloadLen);
        lock (_l)
        {
            switch (h.Type)
            {
                case MsgType.Epoch:
                    if (Wire.TryDecodeEpoch(p, out var ep, out _)) { if (ep != _epoch && _epoch != 0) FlushLocked(); if (ep != _epoch) _lastPlayAt = long.MinValue; _epoch = ep; _stopAt = long.MaxValue; _stopFired = false; }
                    break;
                case MsgType.StopAt:
                    if (Wire.TryDecodeStopAt(p, out var se, out var at) && se == _epoch) _stopAt = at;
                    break;
                case MsgType.Audio:
                    if (!Wire.TryDecodeAudio(p, out var f, out _) || f == null || f.Epoch != _epoch || f.PlayAtUs >= _stopAt) return;
                    // Premium 0.1.2: a frame we already have (the feed was rewound, e.g. re-subscribed) is a duplicate: drop it, do not restart the timeline
                    if (_lastPlayAt != long.MinValue && f.PlayAtUs <= _lastPlayAt) { Dups++; return; }
                    _lastPlayAt = f.PlayAtUs;
                    FramesIn++;
                    uint rtp = RtpAt(f.PlayAtUs);
                    if (_expectNextRtp >= 0 && Math.Abs((int)(rtp - (uint)_expectNextRtp)) > 2)
                    {
                        // Premium 0.1.2: the RTP timeline jumped mid-epoch (delay change, source gap). Buffered speakers were fed the new timeline on the
                        // OLD anchor (a new encoder, no SETRATEANCHORTIME) and dropped everything: flush and re-anchor like a seek instead.
                        Jumps++; Log?.Invoke($"timeline jump {(int)(rtp - (uint)_expectNextRtp)} samples (delayMs={DelayMs}): flush + re-anchor");
                        FlushLocked();
                    }
                    if (_expectNextRtp < 0 || Math.Abs((int)(rtp - (uint)_expectNextRtp)) > 2) { _accN = 0; _rs.Reset(); _accRtp = rtp; NewSegmentLocked(); }
                    else rtp = (uint)_expectNextRtp;
                    if (_accN == 0) _accRtp = rtp;
                    var outPcm = new short[882 * 2];
                    ReadOnlySpan<float> inPcm = f.Samples.AsSpan(0, f.SampleCount * 2);
                    if (PcmTransform is { } xform && f.SampleCount > 0)
                    {
                        if (_dspPcm.Length < inPcm.Length) _dspPcm = new float[inPcm.Length];
                        var work = _dspPcm.AsSpan(0, inPcm.Length);
                        inPcm.CopyTo(work);
                        xform(work, f.SampleCount);
                        inPcm = work;
                    }
                    _rs.Process(inPcm, outPcm);
                    outPcm.CopyTo(_acc, _accN * 2); _accN += 882; _expectNextRtp = rtp + 882;
                    while (_accN >= Chunk)
                    {
                        var pk = new short[Chunk * 2]; Array.Copy(_acc, pk, pk.Length);
                        Array.Copy(_acc, Chunk * 2, _acc, 0, (_accN - Chunk) * 2); _accN -= Chunk;
                        if (_buffered) { _encRtps!.Enqueue(_accRtp); _pcmCh!.Writer.TryWrite(pk); }
                        else { var alac = new byte[AlacRaw.Size(Chunk)]; int n = AlacRaw.Encode(pk, alac); _pending.Enqueue((_accRtp, alac[..n])); }
                        _accRtp += (uint)Chunk;
                    }
                    break;
            }
        }
    }

    void NewSegmentLocked()
    {
        if (!_buffered) return;
        _pcmCh?.Writer.TryComplete(); var old = _enc; _ = old?.DisposeAsync().AsTask();
        _enc = new AacLiveEncoder(_ff!); _encRtps = new ConcurrentQueue<uint>(); Segments++;
        var enc = _enc; var q = _encRtps; var ch = _pcmCh = System.Threading.Channels.Channel.CreateUnbounded<short[]>(new() { SingleReader = true });
        _ = Task.Run(async () =>
        {
            try { await foreach (var pk in ch.Reader.ReadAllAsync(_cts.Token)) await enc.WriteAsync(pk, _cts.Token); }
            catch (Exception e) when (e is not OperationCanceledException) { if (ReferenceEquals(enc, _enc)) Log?.Invoke("encoder: " + e.Message); }
            catch { }
        });
        _encReader = Task.Run(async () =>
        {
            bool primed = false;
            try
            {
                await foreach (var au in enc.Frames.ReadAllAsync(_cts.Token))
                {
                    if (!primed) { primed = true; continue; }
                    if (!q.TryDequeue(out var rtp)) continue;
                    if (!ReferenceEquals(enc, _enc)) return; // superseded by a flush
                    await _tx.WaitAsync(_cts.Token);
                    try
                    {
                        if (_paused)
                        {
                            _paused = false;
                            var ns = PtpOf(TimeOfRtp(rtp));
                            var r = await _s.SetRateAnchorAsync(1, rtp, ns);
                            if (!_anchorLogged)
                            {
                                _anchorLogged = true;
                                Log?.Invoke($"SETRATEANCHORTIME rate=1 rtpTime={rtp} networkTime={ns} timelineId={_ptp.ClockId:X16} status={r.Status}");
                                _ = Task.Run(async () =>
                                {
                                    try
                                    {
                                        await Task.Delay(5000, _cts.Token);
                                        Log?.Invoke($"stats SyncsSent={_ptp.SyncsSent} DelayReqs={_ptp.DelayReqs} framesIn={FramesIn} packets={Packets}");
                                    }
                                    catch { }
                                });
                            }
                            else if (!r.Ok) Log?.Invoke($"SETRATEANCHORTIME {r.Status}");
                        }
                        _nextTs = rtp + (uint)AacLiveEncoder.FramesPerPacket;
                        await _s.SendBufferedAsync(_s.BufferedPacket(_bseq++ & 0xFFFFFF, rtp, Ssrc, au), _cts.Token); Interlocked.Increment(ref Packets);
                    }
                    finally { _tx.Release(); }
                }
            }
            catch (OperationCanceledException) { }
            catch (Exception e) { Log?.Invoke("buffered send: " + e.Message); }
        });
    }

    void FlushLocked()
    {
        _pending.Clear(); _accN = 0; _rs.Reset(); _expectNextRtp = -1; _first = true; Flushes++;
        if (_buffered)
        {
            _pcmCh?.Writer.TryComplete(); var old = _enc; _enc = null; _ = old?.DisposeAsync().AsTask();
            // like a pause: rate 0 + flush everything sent so far; the next segment re-anchors (same timeline) before its first packet
            _paused = true;
            _ = Task.Run(async () => { try { await _tx.WaitAsync(); try { await _s.SetRateAnchorAsync(0); await _s.FlushBufferedAsync(_bseq & 0xFFFFFF, _nextTs); } finally { _tx.Release(); } } catch (Exception e) { Log?.Invoke("flush: " + e.Message); } });
        }
        else
        {
            var seq = _seq; var rtp = RtpRaw(_clock.NowUs);
            _ = Task.Run(async () => { try { await _s.FlushAsync(seq, rtp); } catch (Exception e) { Log?.Invoke("flush: " + e.Message); } });
        }
    }

    async Task Pump(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            long now = _clock.NowUs; var send = new List<byte[]>(); byte[]? ann = null;
            lock (_l)
            {
                if (_stopAt != long.MaxValue && !_stopFired && now >= _stopAt) { FlushLocked(); _stopFired = true; }
                while (_pending.Count > 0 && TimeOfRtp(_pending.Peek().Rtp) - now <= SendAheadMs * 1000L)
                {
                    var (rtp, payload) = _pending.Dequeue();
                    if (TimeOfRtp(rtp) < now) continue;
                    send.Add(_s.AudioPacket(_seq++, rtp, Ssrc, payload, _first)); _first = false;
                }
                if (!_buffered && now >= _nextAnnUs) { ann = _s.TimeAnnounce(_annSeq++, RtpRaw(now), PtpOf(now), _ptp.ClockId); _nextAnnUs = now + 1_000_000; }
            }
            try
            {
                if (ann != null) { await _s.SendControlAsync(ann, ct); Announces++; }
                foreach (var pk in send) { await _s.SendAudioAsync(pk, ct); Packets++; }
                await Task.Delay(4, ct);
            }
            catch (OperationCanceledException) { return; }
            catch (Exception e) { Log?.Invoke("pump: " + e.Message); }
        }
    }

    public async ValueTask DisposeAsync()
    {
        _cts.Cancel(); if (_pump != null) try { await _pump; } catch { }
        if (_enc != null) await _enc.DisposeAsync();
    }
}
