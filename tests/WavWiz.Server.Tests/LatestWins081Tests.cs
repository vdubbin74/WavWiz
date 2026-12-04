using System.Diagnostics;
namespace WavWiz.Server.Tests;

/// <summary>0.8.1 HWMP-31: a slow or dead renderer (a TV that never answers SetVolume, an iPhone that went to sleep) must not delay the volume
/// PATCH that asked for the push, other speakers, or pile up one call per slider tick.</summary>
public class LatestWins081Tests
{
    [Fact]
    public void Run_returns_at_once_even_when_the_renderer_never_answers()
    {
        var lw = new LatestWins(); var gate = new TaskCompletionSource(); int started = 0;
        var sw = Stopwatch.StartNew();
        lw.Run("dlna-push:onkyo", () => { Interlocked.Increment(ref started); return gate.Task; });   // dead: never completes
        Assert.True(sw.ElapsedMilliseconds < 200, "the caller (the PATCH handler) does not wait for the device");
        SpinWait.SpinUntil(() => started == 1, 2000); Assert.Equal(1, started);
        gate.SetResult();
    }

    [Fact]
    public async Task Calls_while_running_collapse_into_one_rerun_that_sees_the_newest_state()
    {
        var lw = new LatestWins(); var gate = new TaskCompletionSource(); int runs = 0; int level = 10; var seen = new List<int>();
        lw.Run("k", async () => { Interlocked.Increment(ref runs); seen.Add(level); await gate.Task; });
        SpinWait.SpinUntil(() => runs == 1, 2000);
        for (int v = 11; v <= 60; v++) { level = v; lw.Run("k", () => { Interlocked.Increment(ref runs); seen.Add(level); return Task.CompletedTask; }); }   // 50 slider ticks
        Assert.Equal(1, runs);
        gate.SetResult();
        SpinWait.SpinUntil(() => runs == 2, 2000); await Task.Delay(100);
        Assert.Equal(2, runs);                 // 50 calls = ONE more run, not 50 SOAP calls against the device
        Assert.Equal(60, seen[^1]);           // and it pushed the newest volume
    }

    [Fact]
    public async Task One_dead_device_does_not_hold_up_another()
    {
        var lw = new LatestWins(); var dead = new TaskCompletionSource(); bool liveDone = false;
        lw.Run("airplay-push:iphone", () => dead.Task);
        lw.Run("dlna-push:server", () => { liveDone = true; return Task.CompletedTask; });
        Assert.True(SpinWait.SpinUntil(() => liveDone, 2000), "each speaker has its own slot");
        dead.SetResult(); await Task.Delay(20);
    }

    [Fact]
    public async Task A_failing_push_is_reported_and_the_slot_is_free_again()
    {
        var lw = new LatestWins(); Exception? err = null; int ok = 0;
        lw.Run("k", () => throw new InvalidOperationException("renderer said no"), e => err = e);
        Assert.True(SpinWait.SpinUntil(() => err != null, 2000)); await Task.Delay(50);
        lw.Run("k", () => { ok++; return Task.CompletedTask; });
        Assert.True(SpinWait.SpinUntil(() => ok == 1, 2000));
    }

    [Fact]
    public async Task WithinAsync_gives_up_on_a_device_that_does_not_answer()
    {
        var sw = Stopwatch.StartNew();
        Assert.False(await LatestWins.WithinAsync(new TaskCompletionSource().Task, TimeSpan.FromMilliseconds(150)));
        Assert.InRange(sw.ElapsedMilliseconds, 100, 1500);
        Assert.True(await LatestWins.WithinAsync(Task.Delay(10), TimeSpan.FromSeconds(2)));
    }

    [Fact]
    public async Task TooSoon_lets_one_reconnect_attempt_through_per_window()
    {
        var lw = new LatestWins();
        Assert.False(lw.TooSoon("dlna-conn-try:k", TimeSpan.FromMilliseconds(200)));   // first: go
        Assert.True(lw.TooSoon("dlna-conn-try:k", TimeSpan.FromMilliseconds(200)));    // every slider tick after it: no new reconnect
        Assert.False(lw.TooSoon("dlna-conn-try:other", TimeSpan.FromMilliseconds(200)));
        await Task.Delay(250);
        Assert.False(lw.TooSoon("dlna-conn-try:k", TimeSpan.FromMilliseconds(200)));
    }
}
