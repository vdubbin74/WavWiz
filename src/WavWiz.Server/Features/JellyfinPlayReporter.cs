using WavWiz.Server.Library;
using WavWiz.Server.Media;
using WavWiz.Server.Playback;
namespace WavWiz.Server.Features;

/// <summary>
/// Observes live zones once per second and reports Jellyfin playback lifecycle:
/// - POST /Sessions/Playing on start / track change
/// - POST /Sessions/Playing/Progress every 10 s while playing, and immediately on pause, unpause, or seek
/// - POST /Sessions/Playing/Stopped when the track ends, skips, or the zone stops
/// Separate from Subsonic's PlayHistoryService.RemoteScrobble.
/// </summary>
public sealed class JellyfinPlayReporter
{
    private sealed class ZoneTrack
    {
        public long ItemId;
        public required string Location;
        public long PositionMs;
        public bool IsPaused;
        public DateTime LastProgressAt;
    }

    private readonly ConductorRegistry _reg;
    private readonly JellyfinService _jf;
    private readonly Dictionary<string, ZoneTrack> _cur = new();
    private readonly object _l = new();
    public Func<DateTime> Clock { get; set; } = () => DateTime.UtcNow;

    public JellyfinPlayReporter(ConductorRegistry reg, JellyfinService jf)
    {
        _reg = reg;
        _jf = jf;
    }

    public void Tick()
    {
        foreach (var cd in _reg.Live())
        {
            try { Observe(cd.GroupId, cd.Now()); } catch { }
        }
    }

    public void Observe(string gid, NowPlaying now)
    {
        var it = now.Item;
        bool isJf = it != null && it.Kind == "remote" && it.Location.StartsWith(JellyfinService.Scheme, StringComparison.Ordinal);
        bool active = isJf && now.State is "playing" or "paused";
        var t = Clock();

        ZoneTrack? prev;
        lock (_l) _cur.TryGetValue(gid, out prev);

        // Stopped or switched to a non-Jellyfin item
        if (!active)
        {
            if (prev != null)
            {
                lock (_l) _cur.Remove(gid);
                var nextType = it != null && now.State == "playing" ? "Audio" : null;
                _ = Task.Run(() => _jf.ReportPlayStopped(prev.Location, prev.PositionMs, nextType));
            }
            return;
        }

        bool isPaused = now.State == "paused";
        long posMs = Math.Max(0, now.PositionMs);
        string repeat = now.Repeat ?? "off";

        // New Jellyfin track started (or skipped to another Jellyfin track)
        if (prev == null || prev.ItemId != it!.Id || prev.Location != it.Location)
        {
            var nextTrack = new ZoneTrack
            {
                ItemId = it!.Id,
                Location = it.Location,
                PositionMs = posMs,
                IsPaused = isPaused,
                LastProgressAt = t
            };
            lock (_l) _cur[gid] = nextTrack;
            _ = Task.Run(() => _jf.ReportPlayStart(it.Location, posMs, isPaused, false, null, repeat));
            return;
        }

        // Same track: detect pause/unpause, seek (>3s jump from expected 1s delta), or 10s periodic progress
        bool pauseChanged = prev.IsPaused != isPaused;
        long expectedDelta = prev.IsPaused ? 0 : (long)Math.Max(0, (t - prev.LastProgressAt).TotalMilliseconds);
        bool seeked = Math.Abs((posMs - prev.PositionMs) - expectedDelta) > 3500;
        bool periodicDue = !isPaused && (t - prev.LastProgressAt) >= TimeSpan.FromSeconds(10);

        prev.PositionMs = posMs;
        prev.IsPaused = isPaused;

        if (pauseChanged || seeked || periodicDue)
        {
            prev.LastProgressAt = t;
            var loc = prev.Location;
            _ = Task.Run(() => _jf.ReportPlayProgress(loc, posMs, isPaused, false, null, repeat));
        }
    }
}
