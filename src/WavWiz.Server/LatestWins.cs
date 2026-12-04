using System.Collections.Concurrent;
namespace WavWiz.Server;

/// <summary>
/// 0.8.1 HWMP-31: one slot per key (a speaker), latest wins. <see cref="Run"/> never blocks and never runs the work on the caller's thread:
/// it starts the work on the thread pool, and while that is still running further calls for the same key collapse into ONE re-run (which
/// reads the newest state when it starts). So a dead or slow renderer holds only its own slot - the volume PATCH that asked for the push
/// has already answered, other speakers are not delayed, and a slider drag cannot pile up SOAP / RTSP calls against one device.
/// </summary>
public sealed class LatestWins
{
    public static readonly LatestWins Shared = new();
    private sealed class Slot { public bool Running, Again; }
    private readonly ConcurrentDictionary<string, Slot> _slots = new();
    private readonly ConcurrentDictionary<string, long> _last = new();

    /// <summary>Starts <paramref name="work"/> for <paramref name="key"/>, or queues exactly one re-run when it is already running. Returns at once.</summary>
    public void Run(string key, Func<Task> work, Action<Exception>? onError = null)
    {
        var slot = _slots.GetOrAdd(key, _ => new Slot());
        lock (slot) { if (slot.Running) { slot.Again = true; return; } slot.Running = true; }
        _ = Task.Run(async () =>
        {
            while (true)
            {
                try { await work().ConfigureAwait(false); } catch (Exception e) { try { onError?.Invoke(e); } catch { /* logging must not end the loop */ } }
                lock (slot) { if (!slot.Again) { slot.Running = false; return; } slot.Again = false; }
            }
        });
    }

    /// <summary>True when <paramref name="key"/> was last allowed less than <paramref name="minGap"/> ago (a retry guard); otherwise records now and returns false.</summary>
    public bool TooSoon(string key, TimeSpan minGap)
    {
        long now = Environment.TickCount64, gap = (long)minGap.TotalMilliseconds;
        while (true)
        {
            if (!_last.TryGetValue(key, out var at)) { if (_last.TryAdd(key, now)) return false; continue; }
            if (now - at < gap) return true;
            if (_last.TryUpdate(key, now, at)) return false;
        }
    }

    /// <summary>Awaits <paramref name="call"/> for at most <paramref name="max"/>; a device that does not answer in time is given up on (the call keeps running unobserved).</summary>
    public static async Task<bool> WithinAsync(Task call, TimeSpan max)
    {
        try { await call.WaitAsync(max).ConfigureAwait(false); return true; } catch (TimeoutException) { return false; }
    }
}
