using WavWiz.Server.Playback;
namespace WavWiz.Server.Features;

/// <summary>Dec 16 2026: next / previous on a radio station step through My stations (the Radio page order, wrapping). Shared by the Sonos speaker
/// buttons (AirPlay/SpeakerButtons.cs) and by /stream/next and /stream/prev (lock screen, media keys, in-app next / previous), so both use one order.</summary>
public static class RadioStations
{
    /// <summary>Switch the zone to the next (+1) or previous (-1) saved station. Returns false when the zone is not on radio or there is no other station.</summary>
    public static bool StepStation(Db db, Conductor c, int dir)
    {
        var cur = c.Now().Item; if (cur is not { Kind: "radio" }) return false;
        var rows = db.Query("SELECT id FROM radio_station ORDER BY favorite DESC, name COLLATE NOCASE, id", r => r.GetInt64(0));
        var ids = RadioOrder.Apply(rows, RadioOrder.Load(db), id => id);   // the My stations order shown on the Radio page
        if (ids.Count == 0) return false;
        int at = cur.RefId is long rid ? ids.IndexOf(rid) : -1;
        long next = at < 0 ? (dir > 0 ? ids[0] : ids[^1]) : ids[((at + dir) % ids.Count + ids.Count) % ids.Count];
        if (ids.Count == 1 && at == 0) return false;
        if (c.StationToItem(next) is not { } item) return false;
        AirPlay.AirPlaySpeakers.RetryOnPlay(); c.PlayItems(new[] { item }); return true;
    }
}
