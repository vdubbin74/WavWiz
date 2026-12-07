namespace WavWiz.Player;

/// <summary>
/// 0.8.2: the ONE place that says when a frame handed to a WASAPI sink is heard. The shared sink and the bit-perfect (exclusive) sink both stamp every render
/// callback with "the local monotonic time the first frame of this block reaches the speaker", and the engine lines the audio up with the house timeline using
/// that stamp plus the output's Delay offset. Keeping both formulas here (pure, no Windows types, linked into the Linux test project) means a Delay set in
/// one mode means the same thing in the other, and a change to one cannot silently skip the other.
/// <list type="bullet">
/// <item><b>Shared</b>: the frames already queued (<c>padding</c>) play first, then the driver's stream latency (docs: "the delay inherent in the data path that connects
/// the endpoint buffer with the audio endpoint device").</item>
/// <item><b>Exclusive, event-driven</b>: two endpoint buffers of one period each, ping-pong. At an event the hardware has just started the OTHER buffer, so what is
/// written now waits one whole buffer, then the same stream latency. (Microsoft: "while the application writes to one buffer, the hardware reads from the other".)</item>
/// </list>
/// Both take the stream latency in 100 ns units exactly as IAudioClient::GetStreamLatency returns it.
/// </summary>
public static class SinkTiming
{
    /// <summary>Microseconds of a number of frames at a rate.</summary>
    public static long FramesToUs(long frames, int rate) => rate <= 0 ? 0 : (long)((double)frames / rate * 1e6);
    /// <summary>GetStreamLatency (100 ns units) to microseconds.</summary>
    public static long StreamLatencyUs(long streamLatency100ns) => Math.Max(0, streamLatency100ns) / 10;

    /// <summary>Shared mode: DAC time of the first frame about to be written.</summary>
    public static long SharedDacUs(long nowUs, long queuedFrames, int rate, long streamLatency100ns)
        => nowUs + FramesToUs(queuedFrames, rate) + StreamLatencyUs(streamLatency100ns);

    /// <summary>Exclusive mode: DAC time of the first frame of the buffer written at this event (one whole buffer ahead, then the stream latency).</summary>
    public static long ExclusiveDacUs(long nowUs, long bufferFrames, int rate, long streamLatency100ns)
        => nowUs + FramesToUs(bufferFrames, rate) + StreamLatencyUs(streamLatency100ns);

    /// <summary>What a frame written at a typical callback waits before it is heard, in ms (the sink's ReportedLatencyMs): the queue it sits behind plus the stream latency.
    /// Shared passes the buffer it keeps filled; exclusive passes its one-buffer ping-pong. The same number the DAC-time formula adds to "now".</summary>
    public static double WriteToAudibleMs(long queuedFrames, int rate, long streamLatency100ns)
        => (FramesToUs(queuedFrames, rate) + StreamLatencyUs(streamLatency100ns)) / 1000.0;

    /// <summary>One line for the player log, so a shared and an exclusive open of the same device can be compared on a real PC.</summary>
    public static string Describe(string mode, long queuedFrames, int rate, long streamLatency100ns)
        => $"{mode}: {rate} Hz, queue {queuedFrames} frames ({FramesToUs(queuedFrames, rate) / 1000.0:0.0} ms) + stream latency {StreamLatencyUs(streamLatency100ns) / 1000.0:0.0} ms = {WriteToAudibleMs(queuedFrames, rate, streamLatency100ns):0.0} ms to the speaker";
}
