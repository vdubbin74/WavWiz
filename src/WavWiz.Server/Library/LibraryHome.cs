using System.Globalization;
namespace WavWiz.Server.Library;

/// <summary>0.8.2 library look: the Home shelves (Jump back in, Recently added, Rediscover) and the artist page (top songs, albums by year,
/// totals and a quality summary). Local library only; fed from the play stats (track_stats), the date added and the Rediscover smart preset.</summary>
public sealed partial class LibraryService
{
    public sealed record ShelfAlbum(AlbumRow Album, string? LastPlayed, int Plays);
    public sealed record HomeShelves(List<ShelfAlbum> Jump, List<ShelfAlbum> Recent, List<ShelfAlbum> Rediscover, bool HasRatings, bool HasPlays,
        List<ShelfAlbum> OnRepeat, List<ShelfAlbum> Stale, List<ShelfAlbum> TopRated);
    /// <summary>0.8.3 shelves, all albums built from the stats WavWiz keeps per song (track_stats play_count / last_played_at, track_rating stars).
    /// On repeat: albums played at least OnRepeatMinPlays times in total whose latest play was in the last OnRepeatDays days, most played first.
    /// WavWiz stores lifetime counts and the last-played time, not a timestamp for every play (play_history keeps only the latest 500), so this is
    /// "most played overall among what you played lately", not a true last-30-days count.
    /// Haven't heard in a while: a song played at least StaleMinPlays times and not played for StaleDays days; its album, most played song first.
    /// Top rated: albums with a 4 or 5 star song, best rating and most 4-5 star songs first.</summary>
    public const int OnRepeatDays = 30, OnRepeatMinPlays = 2, StaleDays = 90, StaleMinPlays = 3;
    List<ShelfAlbum> AlbumShelf(string sql, int perShelf, params (string, object?)[] ps)
    {
        var keys = _db.Query(sql, r => (r.GetString(0), r.GetString(1), r.IsDBNull(2) ? null : r.GetString(2), r.GetInt32(3)), ps);
        var o = new List<ShelfAlbum>();
        foreach (var (ar, al, lp, n) in keys) { if (o.Count >= perShelf) break; if (AlbumByKey(ar, al) is { } row && !OnlineArt.IsUnknown(al)) o.Add(new(row, lp, n)); }
        return o;
    }
    /// <summary>The Rediscover preset (the same rules as the smart playlist editor's preset): rated 4 stars or more and not played in 180 days.</summary>
    public static Features.SmartPlaylistService.Rules RediscoverRules() => new()
    {
        Match = "all",
        Items = new() { new() { Field = "rating", Op = "atleast", Value = "4" }, new() { Field = "lastplayed", Op = "notinlast", Value = "180" } },
    };

    /// <summary>Home shelves. rediscoverIds = the tracks the Rediscover preset resolves to (from the smart playlist resolver).</summary>
    public HomeShelves Home(IReadOnlyCollection<long> rediscoverIds, int perShelf = 16, DateTimeOffset? now = null)
    {
        perShelf = Math.Clamp(perShelf, 1, 60);
        var at = (now ?? DateTimeOffset.UtcNow).ToUniversalTime();
        // Jump back in: one card per album, the album of the most recently played song first
        var jumpKeys = _db.Query($"""
            SELECT t.album_artist, t.album, MAX(s.last_played_at), SUM(s.play_count) FROM track_stats s JOIN track t ON t.id=s.track_id
            WHERE t.missing=0 AND s.last_played_at IS NOT NULL GROUP BY t.album_artist, t.album ORDER BY 3 DESC LIMIT {perShelf}
            """, r => (r.GetString(0), r.GetString(1), r.GetString(2), r.GetInt32(3)));
        var jump = new List<ShelfAlbum>();
        foreach (var (ar, al, lp, n) in jumpKeys) if (AlbumByKey(ar, al) is { } row && !OnlineArt.IsUnknown(al)) jump.Add(new(row, lp, n));
        var recent = Albums(sort: "recent", limit: perShelf).Select(a => new ShelfAlbum(a, null, 0)).ToList();
        var redisc = new List<ShelfAlbum>();
        var ids = rediscoverIds.Take(5000).ToList();
        if (ids.Count > 0)
        {
            var list = string.Join(',', ids.Select(i => i.ToString(CultureInfo.InvariantCulture)));
            var keys = _db.Query($"""
                SELECT t.album_artist, t.album, MAX(s.last_played_at), MAX(COALESCE(r.stars,0)) FROM track t LEFT JOIN track_stats s ON s.track_id=t.id
                LEFT JOIN track_rating r ON r.track_id=t.id WHERE t.missing=0 AND t.id IN ({list}) GROUP BY t.album_artist, t.album
                ORDER BY 4 DESC, COALESCE(MAX(s.last_played_at),'') ASC LIMIT {perShelf}
                """, r => (r.GetString(0), r.GetString(1), r.IsDBNull(2) ? null : r.GetString(2)));
            foreach (var (ar, al, lp) in keys) if (AlbumByKey(ar, al) is { } row) redisc.Add(new(row, lp, 0));
        }
        bool rated = Convert.ToInt64(_db.Scalar("SELECT COUNT(*) FROM track_rating WHERE stars>=4")) > 0;
        // 0.8.3 shelves (a few extra rows each; the albums are looked up like the Jump shelf, unknown albums skipped)
        string iso(int days) => at.AddDays(-days).ToString("O");
        var onRepeat = AlbumShelf($"""
            SELECT t.album_artist, t.album, MAX(s.last_played_at), SUM(s.play_count) FROM track_stats s JOIN track t ON t.id=s.track_id
            WHERE t.missing=0 AND s.last_played_at >= $since GROUP BY t.album_artist, t.album HAVING SUM(s.play_count) >= {OnRepeatMinPlays}
            ORDER BY 4 DESC, 3 DESC LIMIT {perShelf * 2}
            """, perShelf, ("$since", iso(OnRepeatDays)));
        var stale = AlbumShelf($"""
            SELECT t.album_artist, t.album, MAX(s.last_played_at), MAX(s.play_count) FROM track_stats s JOIN track t ON t.id=s.track_id
            WHERE t.missing=0 AND s.play_count >= {StaleMinPlays} AND s.last_played_at < $before GROUP BY t.album_artist, t.album
            ORDER BY 4 DESC, 3 ASC LIMIT {perShelf * 2}
            """, perShelf, ("$before", iso(StaleDays)));
        var topRated = AlbumShelf($"""
            SELECT t.album_artist, t.album, NULL, SUM(CASE WHEN r.stars>=4 THEN 1 ELSE 0 END) FROM track t JOIN track_rating r ON r.track_id=t.id
            WHERE t.missing=0 AND r.stars>=4 GROUP BY t.album_artist, t.album
            ORDER BY MAX(r.stars) DESC, 4 DESC, t.album COLLATE NOCASE LIMIT {perShelf * 2}
            """, perShelf);
        return new HomeShelves(jump, recent, redisc, rated, jumpKeys.Count > 0, onRepeat, stale, topRated);
    }

    public sealed record TopSong(TrackRow Track, int Plays);
    public sealed record FmtShare(string Fmt, int Tracks, int? Bits, int? Rate, int? Kbps);
    public sealed record ArtistPage(string Name, int Tracks, int AlbumCount, long DurationMs, List<TopSong> Top, List<AlbumRow> Albums, List<FmtShare> Formats, long ArtTrackId);
    /// <summary>The artist page: Top songs = most played (falling back to album order, oldest album first, when nothing has been played), the albums
    /// newest first (album artist = this artist), totals and the format mix (for "FLAC · mostly lossless").</summary>
    public ArtistPage ArtistPageOf(string name, int top = 5)
    {
        var tops = _db.Query($"""
            SELECT {Cols}, COALESCE(s.play_count,0) FROM track LEFT JOIN track_stats s ON s.track_id=track.id
            WHERE missing=0 AND (album_artist=$a OR artist=$a)
            ORDER BY COALESCE(s.play_count,0) DESC, COALESCE(year,9999), album COLLATE NOCASE, disc_no, track_no, title COLLATE NOCASE LIMIT {Math.Clamp(top, 1, 50)}
            """, r => new TopSong(Map(r), r.GetInt32(14)), ("$a", name));
        var albums = Albums(artist: name, sort: "year");
        var tot = _db.Query("SELECT COUNT(*), COALESCE(SUM(duration_ms),0), MIN(id) FROM track WHERE missing=0 AND (album_artist=$a OR artist=$a)", r => (r.GetInt32(0), r.GetInt64(1), r.IsDBNull(2) ? 0L : r.GetInt64(2)), ("$a", name)).First();
        var fm = _db.Query($"""
            SELECT {FmtSql} f, COUNT(*), MAX(bits), MAX(sample_rate), CAST(ROUND(AVG(NULLIF(bitrate,0))) AS INTEGER) FROM track
            WHERE missing=0 AND (album_artist=$a OR artist=$a) GROUP BY f ORDER BY 2 DESC
            """, r => new FmtShare(r.IsDBNull(0) ? "" : r.GetString(0), r.GetInt32(1), r.IsDBNull(2) ? null : r.GetInt32(2), r.IsDBNull(3) ? null : r.GetInt32(3), r.IsDBNull(4) ? null : r.GetInt32(4)), ("$a", name));
        return new ArtistPage(name, tot.Item1, albums.Count, tot.Item2, tops, albums, fm, albums.FirstOrDefault()?.ArtTrackId ?? tot.Item3);
    }

    /// <summary>Station seed: the songs of an album (album artist + album) or of an artist, best first (rating, then plays), for "Start station".</summary>
    public List<long> StationSeed(string artist, string? album, int max = 3)
    {
        var w = string.IsNullOrEmpty(album) ? "(t.album_artist=$a OR t.artist=$a)" : "t.album_artist=$a AND t.album=$al";
        return _db.Query($"""
            SELECT t.id FROM track t LEFT JOIN track_rating r ON r.track_id=t.id LEFT JOIN track_stats s ON s.track_id=t.id
            WHERE t.missing=0 AND {w} ORDER BY COALESCE(r.stars,0) DESC, COALESCE(s.play_count,0) DESC, random() LIMIT {Math.Clamp(max, 1, 20)}
            """, r => r.GetInt64(0), ("$a", artist), ("$al", album ?? ""));
    }
}
