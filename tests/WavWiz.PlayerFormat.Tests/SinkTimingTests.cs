using WavWiz.Player;
namespace WavWiz.PlayerFormat.Tests;

/// <summary>
/// 0.8.2: turning Bit-perfect on moved a speaker's sync a little (its Delay had been set in shared mode). Both WASAPI sinks now stamp DAC time through
/// <see cref="SinkTiming"/>, so the two modes are defined side by side and a Delay means the same thing in each. These tests pin the formulas (queue + stream latency,
/// exactly as Microsoft documents them) and the parity between the modes. What they cannot do is measure a real DAC: see the README / CHANGELOG note.
/// </summary>
public class SinkTimingTests
{
    // 100 ns units, as IAudioClient::GetStreamLatency returns them.
    private const long Ms = 10_000;

    [Fact]
    public void Shared_is_now_plus_the_queued_frames_plus_the_stream_latency()
    {
        long dac = SinkTiming.SharedDacUs(nowUs: 1_000_000, queuedFrames: 4800, rate: 48000, streamLatency100ns: 12 * Ms);
        Assert.Equal(1_000_000 + 100_000 + 12_000, dac);
    }

    [Fact]
    public void Exclusive_is_now_plus_one_whole_buffer_plus_the_stream_latency()
    {
        long dac = SinkTiming.ExclusiveDacUs(nowUs: 1_000_000, bufferFrames: 480, rate: 48000, streamLatency100ns: 3 * Ms);
        Assert.Equal(1_000_000 + 10_000 + 3_000, dac);
    }

    [Fact]
    public void The_same_physical_pipeline_gets_the_same_stamp_in_either_mode()
    {
        // 480 frames waiting in front of a frame, 5 ms of driver path: shared sees it as padding, exclusive as the ping-pong buffer. Same speaker time.
        long shared = SinkTiming.SharedDacUs(5_000_000, 480, 96000, 5 * Ms), exclusive = SinkTiming.ExclusiveDacUs(5_000_000, 480, 96000, 5 * Ms);
        Assert.Equal(shared, exclusive);
    }

    [Fact]
    public void A_buffer_is_the_same_length_of_time_at_every_rate_it_is_sized_for()
    {
        foreach (int rate in new[] { 44100, 48000, 96000, 192000 })
            Assert.InRange(SinkTiming.ExclusiveDacUs(0, rate / 100, rate, 0), 9_990, 10_000);   // a 10 ms buffer
    }

    [Fact]
    public void Reported_latency_uses_the_same_definition_as_the_stamp()
    {
        long now = 777_000;
        foreach (var (frames, rate, sl) in new[] { (480L, 48000, 3 * Ms), (1024L, 96000, 0L), (8820L, 44100, 20 * Ms) })
        {
            double reportedMs = SinkTiming.WriteToAudibleMs(frames, rate, sl);
            Assert.Equal(reportedMs * 1000.0, SinkTiming.ExclusiveDacUs(now, frames, rate, sl) - now, 0.5);
            Assert.Equal(reportedMs * 1000.0, SinkTiming.SharedDacUs(now, frames, rate, sl) - now, 0.5);
        }
    }

    [Fact]
    public void A_driver_reporting_nothing_or_junk_never_moves_the_stamp_backwards()
    {
        Assert.Equal(1_010_000, SinkTiming.ExclusiveDacUs(1_000_000, 480, 48000, 0));
        Assert.Equal(1_010_000, SinkTiming.ExclusiveDacUs(1_000_000, 480, 48000, -5 * Ms));
        Assert.Equal(1_003_000, SinkTiming.SharedDacUs(1_000_000, 0, 0, 3 * Ms));   // rate 0 (not opened): no queue time, no division by zero
    }

    [Fact]
    public void The_log_line_shows_both_parts_and_the_total_so_two_modes_can_be_compared_on_a_real_PC()
    {
        string line = SinkTiming.Describe("exclusive", 480, 48000, 3 * Ms);
        Assert.Contains("exclusive: 48000 Hz", line); Assert.Contains("10.0 ms", line); Assert.Contains("3.0 ms", line); Assert.Contains("= 13.0 ms to the speaker", line);
    }
}
