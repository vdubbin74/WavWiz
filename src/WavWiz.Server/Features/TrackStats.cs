namespace WavWiz.Server.Features;

/// <summary>0.9.0 phase 2: lifetime per-track play count / last played / skip count (DB v12 track_stats) and 0-5 star ratings (track_rating).
/// A play counts with the same rule as play_history (half the song or 4 minutes); a skip is another song starting before that.</summary>
public static class TrackStats
{
    public static void Play(Db db, long trackId, DateTimeOffset at) => db.Exec("""
        INSERT INTO track_stats(track_id, play_count, last_played_at) VALUES($t, 1, $a)
        ON CONFLICT(track_id) DO UPDATE SET play_count=play_count+1, last_played_at=MAX(COALESCE(last_played_at,''), $a)
        """, ("$t", trackId), ("$a", at.ToUniversalTime().ToString("O")));

    public static void Skip(Db db, long trackId, DateTimeOffset at) => db.Exec("""
        INSERT INTO track_stats(track_id, skip_count, last_skipped_at) VALUES($t, 1, $a)
        ON CONFLICT(track_id) DO UPDATE SET skip_count=skip_count+1, last_skipped_at=$a
        """, ("$t", trackId), ("$a", at.ToUniversalTime().ToString("O")));

    public sealed record Stats(long TrackId, int PlayCount, int SkipCount, string? LastPlayed, int Rating);
    public static Stats Get(Db db, long trackId) => db.Query("""
        SELECT t.id, COALESCE(s.play_count,0), COALESCE(s.skip_count,0), s.last_played_at, COALESCE(r.stars,0) FROM track t
        LEFT JOIN track_stats s ON s.track_id=t.id LEFT JOIN track_rating r ON r.track_id=t.id WHERE t.id=$t
        """, r => new Stats(r.GetInt64(0), r.GetInt32(1), r.GetInt32(2), r.IsDBNull(3) ? null : r.GetString(3), r.GetInt32(4)), ("$t", trackId)).FirstOrDefault() ?? new Stats(trackId, 0, 0, null, 0);

    /// <summary>Every rated track: (trackId, stars). Small (only rated songs), so clients keep the whole map like the favorites set.</summary>
    public static List<(long TrackId, int Stars)> Ratings(Db db) => db.Query("SELECT track_id, stars FROM track_rating ORDER BY track_id", r => (r.GetInt64(0), r.GetInt32(1)));

    /// <summary>Sets 1-5 stars, or clears with 0. Returns an error for the user, or null.</summary>
    public static string? Rate(Db db, long trackId, int stars)
    {
        if (stars is < 0 or > 5) return "Stars must be 0 to 5.";
        if (Convert.ToInt32(db.Scalar("SELECT COUNT(*) FROM track WHERE id=$t", ("$t", trackId))) == 0) return "That song is not in your library.";
        if (stars == 0) db.Exec("DELETE FROM track_rating WHERE track_id=$t", ("$t", trackId));
        else db.Exec("INSERT INTO track_rating(track_id,stars,updated_at) VALUES($t,$s,$u) ON CONFLICT(track_id) DO UPDATE SET stars=$s, updated_at=$u",
            ("$t", trackId), ("$s", stars), ("$u", DateTimeOffset.UtcNow.ToString("O")));
        return null;
    }
}
