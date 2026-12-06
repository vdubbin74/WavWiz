namespace WavWiz.Server.Library;

/// <summary>0.8.2: one MusicBrainz request at a time for the whole server, at most one per 1.1 s (MusicBrainz asks for 1/s per client).
/// Used by online covers / artist photos / bios, Tag &amp; cover fix and the tag editor's Look it up, so they never add up past the limit.</summary>
public static class MbGate
{
    private static readonly SemaphoreSlim Gate = new(1, 1);
    private static DateTime _last = DateTime.MinValue;
    public static TimeSpan Spacing { get; set; } = TimeSpan.FromMilliseconds(1100);
    /// <summary>Waits for this caller's turn; dispose the result when the request is done (the next one starts 1.1 s after this one started).</summary>
    public static async Task WaitAsync(CancellationToken ct = default)
    {
        await Gate.WaitAsync(ct);
        try
        {
            var wait = _last + Spacing - DateTime.UtcNow;
            if (wait > TimeSpan.Zero) await Task.Delay(wait, ct);
            _last = DateTime.UtcNow;
        }
        finally { Gate.Release(); }
    }
}
