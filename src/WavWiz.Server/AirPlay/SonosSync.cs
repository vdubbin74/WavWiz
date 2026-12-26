using WavWiz.Server.Api;

namespace WavWiz.Server.AirPlay;

/// <summary>Premium 0.1.4: two-way volume between WavWiz and a Sonos's OWN volume (see <see cref="SonosControl"/>).
/// WavWiz -> speaker: the card's volume (already clamped by min(zone cap, speaker cap)) is written to the Sonos; the AirPlay stream volume stays at 100 %.
/// Speaker -> WavWiz: a poll (every 2 s while something plays, every 10 s otherwise) reads the Sonos volume; a change made on the speaker or in the Sonos app
/// moves the card's volume (above the cap the speaker is put back to the cap). Our own write is ignored for a few seconds while it settles.</summary>
public static class SonosSync
{
    /// <summary>The AirPlay stream volume used for a Sonos (the Sonos's own volume does the real work).</summary>
    public const int FixedAirPlayVolume = 100;
    public static TimeSpan Settle = TimeSpan.FromSeconds(3);
    public static TimeSpan PollPlaying = TimeSpan.FromSeconds(2), PollIdle = TimeSpan.FromSeconds(10);
    sealed class St { public int Last = -1; public DateTimeOffset SetAt = DateTimeOffset.MinValue; public bool Sonos; public DateTimeOffset GuardUntil = DateTimeOffset.MinValue; public int Want = -1; public string? GuardWhy; }
    /// <summary>0.1.8: after a connect / reconnect / server start a new AirPlay session can leave the Sonos loud (100, or the zone cap). For this long
    /// the poll never adopts the speaker's volume; it writes the saved card volume back instead.</summary>
    public static TimeSpan ConnectGuard = TimeSpan.FromSeconds(15);
    /// <summary>0.1.8: the saved volume is written again this long after the connect, once the timing handshake is done.</summary>
    public static TimeSpan RewriteAfter = TimeSpan.FromSeconds(4);
    static Action<string>? _log;
    static void Say(string m) { try { _log?.Invoke(m); } catch { } }
    static readonly System.Collections.Concurrent.ConcurrentDictionary<string, St> _st = new();
    static St Of(string key) => _st.GetOrAdd(key, _ => new St());

    public static async Task<bool> IsSonos(AirPlayOutputs.Out o)
    {
        var st = Of(o.Key); if (st.Sonos) return true;
        if (await SonosControl.IsSonosAsync(SonosControl.HostOf(o.Address), o.Manufacturer, o.Model, o.Name)) { st.Sonos = true; return true; }
        return false;
    }

    /// <summary>Card volume -> the speaker. Returns false when the speaker did not answer (it is retried by the next change or poll).</summary>
    public static Task<bool> Apply(AirPlayOutputs.Out o, int want) => Apply(o, want, "card");

    /// <summary>Card volume -> the speaker. <paramref name="force"/> writes even when the same value was written a moment ago (after a connect).</summary>
    public static async Task<bool> Apply(AirPlayOutputs.Out o, int want, string why, bool force = false)
    {
        var st = Of(o.Key); want = Math.Clamp(want, 0, 100); st.Want = want;
        if (!force && st.Last == want && DateTimeOffset.UtcNow - st.SetAt < TimeSpan.FromMinutes(1)) return true;
        st.SetAt = DateTimeOffset.UtcNow;
        var ok = await SonosControl.SetVolumeAsync(SonosControl.HostOf(o.Address), want);
        if (ok) st.Last = want; else st.Last = -1;
        Say($"sonos {o.Name}: set volume {want} ({why}){(ok ? "" : " - the speaker did not answer")}");
        return ok;
    }

    /// <summary>0.1.8: a new session for this Sonos (connect, reconnect, server start). Starts the settling window and writes the saved volume
    /// once the session is up (the caller) and again after <see cref="RewriteAfter"/>.</summary>
    public static void Connected(AirPlayOutputs.Out o, string why)
    {
        var st = Of(o.Key); st.GuardUntil = DateTimeOffset.UtcNow + ConnectGuard; st.GuardWhy = why; st.Last = -1;
        Say($"sonos {o.Name}: new session ({why}); keeping the saved volume for {ConnectGuard.TotalSeconds:0} s");
        _ = Task.Run(async () =>
        {
            try { await Task.Delay(RewriteAfter); } catch { return; }
            var want = st.Want; if (want < 0 || DateTimeOffset.UtcNow >= st.GuardUntil) return;   // only inside the settling window
            await Apply(o, want, "after the timing handshake", force: true);
        });
    }

    /// <summary>One poll of one speaker (public for tests): returns the volume to put on the card, or null when nothing changed.</summary>
    public static async Task<int?> PollOne(Services s, AirPlayOutputs.Out o, long zoneId, bool muted, double cardVolume)
    {
        var st = Of(o.Key); var host = SonosControl.HostOf(o.Address);
        var v = await SonosControl.GetVolumeAsync(host); if (v == null) return null;
        if (DateTimeOffset.UtcNow < st.GuardUntil && st.Want >= 0)
        {   // 0.1.8: settling after a connect - the speaker's own (often loud) level is never adopted; the saved volume goes back
            if (v.Value != st.Want) { st.SetAt = DateTimeOffset.UtcNow; var ok = await SonosControl.SetVolumeAsync(host, st.Want); if (ok) st.Last = st.Want; Say($"sonos {o.Name}: set volume {st.Want} (settling after {st.GuardWhy}; the speaker was at {v.Value}){(ok ? "" : " - the speaker did not answer")}"); }
            return null;
        }
        if (v == st.Last) return null;
        if (DateTimeOffset.UtcNow - st.SetAt < Settle) return null;       // our own write is still settling
        st.Last = v.Value;
        if (muted) return null;                                           // a muted card sits at 0 on the speaker; that is not a user change
        var cap = s.Zones.EffectiveCap(zoneId);
        if (v.Value > cap) { await SonosControl.SetVolumeAsync(host, (int)Math.Floor(cap)); Say($"sonos {o.Name}: set volume {(int)Math.Floor(cap)} (the speaker was above its max {v.Value})"); st.Last = (int)Math.Floor(cap); st.SetAt = DateTimeOffset.UtcNow; return (int)Math.Floor(cap); }
        return Math.Abs(v.Value - cardVolume) >= 1 ? v.Value : null;
    }

    /// <summary>The poller. One loop per server.</summary>
    public static void Start(Services s, Action<string>? log)
    {
        _log = log;
        _ = Task.Run(async () =>
        {
            try { await Task.Delay(5000, s.Stop.Token); } catch { return; }
            while (!s.Stop.IsCancellationRequested)
            {
                bool playing = false;
                try
                {
                    playing = s.Registry.Groups().Any(g => string.Equals(g.State, "playing", StringComparison.OrdinalIgnoreCase));
                    if (s.AirPlayOut is { } outs)
                        foreach (var z in s.Zones.Zones().Where(z => z.PlayerId.StartsWith("airplay:")).ToList())
                        {
                            var k = AirPlaySpeakers.KeyOf(z.PlayerId); var o = k == null ? null : outs.Get(k); if (o == null || !await IsSonos(o)) continue;
                            var nv = await PollOne(s, o, z.Id, z.Muted, z.Volume);
                            if (nv != null) { log?.Invoke($"sonos {o.Name}: volume changed on the speaker to {nv}"); s.Zones.Patch(z.Id, null, nv.Value, null, null); }
                        }
                }
                catch (Exception e) { log?.Invoke("sonos poll: " + e.Message); }
                try { await Task.Delay(playing ? PollPlaying : PollIdle, s.Stop.Token); } catch { return; }
            }
        });
    }
    public static bool InGuard(string key) => DateTimeOffset.UtcNow < Of(key).GuardUntil;
    public static void Forget(string key) => _st.TryRemove(key, out _);
}
