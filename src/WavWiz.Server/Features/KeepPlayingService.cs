using System.Text.Json;
using WavWiz.Server.Media;
using WavWiz.Server.Playback;
namespace WavWiz.Server.Features;

/// <summary>Keep playing: when an everyday zone's queue runs dry, add one more song (or a radio station) so the music does not stop.
/// One setting per playback group (linked boxes share one group, so only the shared leader queue fills). The Jukebox zone keeps its own autofill.</summary>
public sealed class KeepPlayingService
{
    public const string Origin = "keep", Label = "Keep playing";
    public static readonly TimeSpan NoRepeat = TimeSpan.FromHours(6);
    public static readonly string[] Modes = { "off", "playlist", "similar", "radio" };
    private readonly Db _db; private readonly ConductorRegistry _reg; private readonly EventHub _ev; private readonly object _l = new();
    public Func<DateTime> Clock { get; set; } = () => DateTime.UtcNow;
    /// <summary>The conductor the Jukebox owns right now (null when the Jukebox is not running): Keep playing never fills that one.</summary>
    public Func<Conductor?>? JukeboxOwns { get; set; }
    /// <summary>Extra pools by mode name (e.g. rule-based lists): (id) -> local track ids.</summary>
    public Dictionary<string, Func<long, IReadOnlyList<long>>> Pools { get; } = new();
    public Dictionary<string, Func<long, string?>> PoolNames { get; } = new();
    private readonly Dictionary<string, Config> _cache = new();
    private readonly Dictionary<string, Dictionary<long, DateTime>> _played = new();   // group -> track id -> when Keep playing last picked it
    private readonly Dictionary<string, DateTime> _lastFill = new();
    public KeepPlayingService(Db db, ConductorRegistry reg, EventHub ev) { _db = db; _reg = reg; _ev = ev; }

    public sealed class Config { public string Mode { get; set; } = "off"; public long? Id { get; set; } public string? Name { get; set; } }
    private static readonly JsonSerializerOptions J = new(JsonSerializerDefaults.Web);
    private static string Key(string gid) => "queue.keepPlaying." + gid;

    public Config Get(string gid)
    {
        lock (_l) if (_cache.TryGetValue(gid, out var c)) return c;
        Config r = new(); try { if (_db.Setting(Key(gid)) is { } j) r = JsonSerializer.Deserialize<Config>(j, J) ?? new(); } catch { r = new(); }
        lock (_l) _cache[gid] = r; return r;
    }
    public string? Set(string gid, string? mode, long? id)
    {
        mode = (mode ?? "off").Trim().ToLowerInvariant();
        if (!Modes.Contains(mode) && !Pools.ContainsKey(mode)) return "Pick Off, a playlist, a smart playlist, Similar music or a radio station.";
        string? name = null;
        if (mode == "playlist") { if (id == null || (name = _db.Scalar("SELECT name FROM playlist WHERE id=$i", ("$i", id)) as string) == null) return "Pick a playlist."; }
        else if (mode == "radio") { if (id == null || (name = _db.Scalar("SELECT name FROM radio_station WHERE id=$i", ("$i", id)) as string) == null) return "Pick a radio station."; }
        else if (Pools.ContainsKey(mode)) { if (id == null || (name = PoolNames.TryGetValue(mode, out var pn) ? pn(id.Value) : "") == null) return "Pick a smart playlist."; }
        else id = null;
        var c = new Config { Mode = mode, Id = id, Name = name };
        if (mode == "off") _db.DeleteSetting(Key(gid)); else _db.SetSetting(Key(gid), JsonSerializer.Serialize(c, J));
        lock (_l) { _cache[gid] = c; _station.Remove(gid); }   // any change of Keep playing ends "station" rules (Start station sets them again)
        _ev.Publish("queue"); return null;
    }
    public void Forget(string gid) { lock (_l) _cache.Remove(gid); }

    /// <summary>Called every second: each live group whose queue has nothing left after the song now playing (and is near its end) gets ONE more item.</summary>
    public void Tick()
    {
        var jb = JukeboxOwns?.Invoke();
        foreach (var cd in _reg.Live())
        {
            if (ReferenceEquals(cd, jb)) continue;   // the Jukebox's own autofill owns that queue
            try { TickOne(cd); } catch { /* never disturbs playback */ }
        }
    }

    /// <summary>True when the group's queue is about to run dry: playing, nothing up next (repeat / shuffle accounted for), and the song ends within 15 s.</summary>
    public static bool Dry(NowPlaying now, int count)
        => count > 0 && now.State == "playing" && AtEnd(now, count) && now.Item != null && now.Item.Kind is "track" or "remote" && now.DurationMs > 0 && now.DurationMs - now.PositionMs < 15_000;

    public bool TickOne(Conductor cd)
    {
        var c = Get(cd.GroupId); if (c.Mode == "off") return false;
        var now = cd.Now(); var q = cd.Queue();
        if (!Dry(now, q.Count)) return false;
        var t = Clock();
        lock (_l) { if (_lastFill.TryGetValue(cd.GroupId, out var lf) && (t - lf).TotalSeconds < 20) return false; _lastFill[cd.GroupId] = t; }
        var item = Pick(cd.GroupId, c, now.Item, q); if (item == null) return false;
        cd.Add(new[] { item with { Origin = Origin } }, false);
        _ev.Publish("queue"); return true;
    }

    /// <summary>0.6.8-#3: Skip (Next) with Keep playing on and nothing queued after the current song: add the next auto-pick now so
    /// Next advances to it instead of stopping. Not for the Jukebox's own zone, receivers or an empty queue. True when an item was added.</summary>
    /// <summary>Premium 0.1.4: a new queue repeats all by default, so on the last song the queue wraps and NextIndex is no longer -1. Keep playing still counts that
    /// as "nothing new is up next" (without shuffle) so it adds its auto-pick before the queue wraps.</summary>
    static bool AtEnd(NowPlaying now, int count) => now.NextIndex < 0 || (string.Equals(now.Repeat, "all", StringComparison.OrdinalIgnoreCase) && !now.Shuffle && now.Index >= count - 1);
    public bool FillForSkip(Conductor cd)
    {
        if (ReferenceEquals(cd, JukeboxOwns?.Invoke())) return false;
        var c = Get(cd.GroupId); if (c.Mode == "off") return false;
        var now = cd.Now(); var q = cd.Queue();
        if (q.Count == 0 || !AtEnd(now, q.Count) || now.Item == null || now.Item.Kind is not ("track" or "remote" or "radio")) return false;
        if (c.Mode == "radio" && now.Item.Kind == "radio" && now.Item.RefId == c.Id) return false;   // already on the Keep playing station
        var item = Pick(cd.GroupId, c, now.Item, q); if (item == null) return false;
        lock (_l) _lastFill[cd.GroupId] = Clock();   // the 1 s tick must not add a second one right after
        cd.Add(new[] { item with { Origin = Origin } }, false);
        _ev.Publish("queue"); return true;
    }

    /// <summary>The next item for this group's setting, or null when there is nothing to pick.</summary>
    public QueueItem? Pick(string gid, Config c, QueueItem? last, IReadOnlyList<QueueItem> q)
    {
        if (c.Mode == "radio") return c.Id is long rid ? _reg.Default.StationToItem(rid) : null;
        List<long> pool;
        if (c.Mode == "playlist") pool = c.Id is long pid ? _db.Query("SELECT pi.track_id FROM playlist_item pi JOIN track t ON t.id=pi.track_id WHERE pi.playlist_id=$p AND t.missing=0", r => r.GetInt64(0), ("$p", pid)) : new();
        else if (c.Mode == "similar") { var sp = SimilarPick(gid, last, q); return sp == null ? null : _reg.Default.TracksToItems(new[] { sp.Value }).FirstOrDefault(); }   // 0.6.8-#13
        else if (Pools.TryGetValue(c.Mode, out var f) && c.Id is long sid) pool = f(sid).ToList();
        else return null;
        var id = Choose(gid, pool, q); if (id == null) return null;
        return _reg.Default.TracksToItems(new[] { id.Value }).FirstOrDefault();
    }

    /// <summary>F228: same artist (exact, then delimiter-safe loosen; artist or album_artist), else same genre, else album artist, else year +/-2. A remote song is matched by its tags against the local library. No any-local last resort.</summary>
    public List<long> Similar(QueueItem? last)
    {
        if (last == null) return new();
        string artist = last.Artist ?? "", genre = last.Genre ?? "", albumArtist = ""; int? year = last.Year; long self = last.Kind == "track" ? last.RefId ?? -1 : -1;
        if (last.Kind == "track" && last.RefId is long tid)
        {
            var row = _db.Query("SELECT artist, COALESCE(genre,''), COALESCE(album_artist,''), year FROM track WHERE id=$i", r => (r.GetString(0), r.GetString(1), r.GetString(2), r.IsDBNull(3) ? (int?)null : r.GetInt32(3)), ("$i", tid)).FirstOrDefault();
            if (row.Item1 != null) { artist = row.Item1; genre = row.Item2; albumArtist = row.Item3; year ??= row.Item4; }
        }
        bool remote = last.Kind != "track";
        var list = ArtistPool(artist, self, remote);
        if (list.Count == 0 && genre.Trim().Length > 0) list = _db.Query("SELECT id FROM track WHERE missing=0 AND genre=$g COLLATE NOCASE AND id<>$s", r => r.GetInt64(0), ("$g", genre.Trim()), ("$s", self));
        if (list.Count == 0 && albumArtist.Length > 0 && !string.Equals(NormArtist(albumArtist), NormArtist(artist), StringComparison.OrdinalIgnoreCase)) list = ArtistPool(albumArtist, self, true);
        if (list.Count == 0 && year is int y && y > 0) list = _db.Query("SELECT id FROM track WHERE missing=0 AND year BETWEEN $lo AND $hi AND id<>$s", r => r.GetInt64(0), ("$lo", y - 2), ("$hi", y + 2), ("$s", self));
        return list;
    }

    // ------------------------------------------------------------------------------------------------------------------------------
    // 0.8.1 HWMP-34: "Similar music" - a broad pool, a real no-repeat window, and no dead end.
    //
    // What looped (3 or 4 songs over and over): the pool was the playing artist's other songs plus songs with the EXACT same genre text. A song whose
    // artist has a few songs and no (or a one-off) genre - most of a typical library (a real one: 1020 of 1665 artists have a single song, 661 songs have
    // no genre, 408 say "Other") - left a pool of 2-4 songs. Every pick was re-seeded from the song just added, so it never left that artist, and once
    // the pool was used up the "repeat rather than go silent" fallbacks replayed the same few songs for good. The no-repeat memory was also only this
    // service's own picks (lost at a restart; blind to what you played by hand).
    //
    // Now: candidates come in tiers - the artist's own songs (A), strong neighbours (B: a shared genre, or an artist heard next to this one in the play
    // history or on a playlist), related songs (C: a shared genre word such as Rock / Alternative Rock, or a year within 3) - and, only when those are
    // used up, the whole library (D). Nothing is repeated inside the window (the last 50 songs, 3 hours, anything still in the queue; the play history
    // survives restarts), the same artist is not played back to back, and a library with little metadata widens to the whole library
    // (shuffled) instead of looping. If even that is used up, the song played longest ago goes next.
    // 0.8.3: when the seed (or the last few songs) has a real genre, that comes first — exact genre, then a related / neighbouring genre
    // (shared words such as Rock / Alternative Rock), with artist, album artist, year and BPM only as tie-breakers. Missing or "Other"
    // tags still use the 0.8.1 artist-then-neighbours ladder. Start station and Similar music share this pick.
    // ------------------------------------------------------------------------------------------------------------------------------
    public static readonly TimeSpan SimilarWindow = TimeSpan.FromHours(3);
    public const int SimilarWindowTracks = 50, MaxRun = 2, RecentArtists = 4; public const double StayClose = 0.35;
    /// <summary>0..1 dice for <see cref="SimilarPick"/>: below <see cref="StayClose"/> stay with the playing artist (tests pin it).</summary>
    public Func<double> Roll { get; set; } = () => Random.Shared.NextDouble();
    /// <summary>The random source for every other choice (tests and simulations seed it).</summary>
    public Random Rng { get; set; } = Random.Shared;
    private readonly Dictionary<string, List<string>> _recentArtists = new();   // group -> the last few Keep playing artists (normalized)
    private readonly HashSet<string> _station = new();   // 0.8.2: groups started with Start station: never the same artist twice in a row
    /// <summary>0.8.2 Start station: this group's Similar music follows station rules (no same artist back to back) until Keep playing changes.</summary>
    public void MarkStation(string gid, bool on = true) { lock (_l) { if (on) _station.Add(gid); else { _station.Remove(gid); _stationSeed.Remove(gid); } } }
    private readonly Dictionary<string, (string Artist, string Genre, string AlbumArtist, int? Year)> _stationSeed = new();
    /// <summary>0.8.3: the artist / album / song a station was started from. Every later pick is judged against THIS seed, not against the song that happens
    /// to be playing (the old rolling seed drifted: after one loosely related song the next pick followed that song).</summary>
    public void SetStationSeed(string gid, QueueItem seed) { lock (_l) { _stationSeed[gid] = (seed.Artist ?? "", seed.Genre ?? "", "", seed.Year); } }
    public bool IsStation(string gid) { lock (_l) return _station.Contains(gid); }

    private sealed record Row(long Id, string Artist, string AlbumArtist, string Title, string Genre, int? Year, int Stars = 0, long Plays = 0, int? Bpm = null, bool Fav = false);
    private sealed record Gen(HashSet<string> Parts, HashSet<string> Tokens);
    // 0.8.3 (Trevor: a 2Pac station queued 21 songs with no other 2Pac song and mostly unrelated genres): genre families. Every spelling / sub-genre maps to one
    // family; two genres are "same family" when they share a family. Related families are near (lower weight).
    private static readonly (string Family, string[] Names)[] Families =
    {
        ("hiphop", new[] { "hip hop", "hiphop", "hip-hop", "rap", "gangsta rap", "west coast", "west coast rap", "east coast", "east coast rap", "southern hip hop", "trap", "boom bap", "conscious hip hop", "old school hip hop", "g funk", "g-funk", "hardcore hip hop", "underground hip hop", "jazz rap", "crunk", "dirty south" }),
        ("rnb", new[] { "r&b", "rnb", "rhythm and blues", "soul", "neo soul", "funk", "motown", "quiet storm", "new jack swing" }),
        ("rock", new[] { "rock", "alternative", "alternative rock", "indie", "indie rock", "hard rock", "classic rock", "punk", "punk rock", "grunge", "metal", "heavy metal", "pop rock", "soft rock", "progressive rock", "garage rock", "psychedelic rock", "new wave", "post punk" }),
        ("pop", new[] { "pop", "dance pop", "synth pop", "synthpop", "electropop", "teen pop", "europop", "adult contemporary", "k pop", "k-pop", "disco" }),
        ("electronic", new[] { "electronic", "electronica", "dance", "house", "techno", "trance", "edm", "drum and bass", "drum & bass", "dnb", "dubstep", "downtempo", "ambient", "trip hop", "trip-hop", "chillout", "idm", "breakbeat", "eurodance" }),
        ("jazz", new[] { "jazz", "smooth jazz", "bebop", "swing", "big band", "jazz fusion", "fusion", "vocal jazz" }),
        ("classical", new[] { "classical", "modern classical", "orchestral", "opera", "baroque", "instrumental", "soundtrack", "score", "film score" }),
        ("country", new[] { "country", "bluegrass", "americana", "country rock", "folk", "singer songwriter", "singer-songwriter" }),
        ("blues", new[] { "blues", "blues rock" }),
        ("reggae", new[] { "reggae", "dancehall", "dub", "ska" }),
        ("latin", new[] { "latin", "reggaeton", "salsa", "bachata", "latin pop" }),
        ("world", new[] { "world", "world music", "afrobeat", "afrobeats" }),
    };
    private static readonly Dictionary<string, string[]> FamRelated = new()
    {
        ["hiphop"] = new[] { "rnb" }, ["rnb"] = new[] { "hiphop", "pop" }, ["pop"] = new[] { "rnb", "electronic" }, ["electronic"] = new[] { "pop" },
        ["rock"] = new[] { "blues" }, ["blues"] = new[] { "rock", "jazz" }, ["jazz"] = new[] { "blues" }, ["country"] = new[] { "blues" },
    };
    private static string FamilyKey(string s) => System.Text.RegularExpressions.Regex.Replace(s.ToLowerInvariant().Replace("&", " and ").Replace("-", " "), @"\s+", " ").Trim();
    private static readonly Dictionary<string, string> FamilyOf = BuildFamilies();
    private static Dictionary<string, string> BuildFamilies()
    {
        var d = new Dictionary<string, string>();
        foreach (var (fam, names) in Families) foreach (var n in names) d[FamilyKey(n)] = fam;
        return d;
    }
    /// <summary>The genre families a raw tag belongs to ("Hip-Hop/Rap" -> hiphop; "Rock; Pop" -> rock, pop). Empty when nothing is recognized.</summary>
    public static HashSet<string> GenreFamilies(string? raw)
    {
        var set = new HashSet<string>();
        var cleaned = System.Text.RegularExpressions.Regex.Replace((raw ?? "").ToLowerInvariant(), @"\(\d+\)|^\d+$", " ");
        foreach (var part in System.Text.RegularExpressions.Regex.Split(cleaned, @"[;/,|]+|\s&\s"))
        {
            var k = FamilyKey(part);
            if (k.Length == 0) continue;
            if (FamilyOf.TryGetValue(k, out var f)) { set.Add(f); continue; }
            foreach (var (name, fam) in FamilyOf) if (name.Length >= 4 && (" " + k + " ").Contains(" " + name + " ", StringComparison.Ordinal)) set.Add(fam);
        }
        return set;
    }
    private readonly Dictionary<string, Gen> _gcache = new();
    private static readonly HashSet<string> NoGenre = new() { "", "other", "unknown", "misc", "miscellaneous", "various", "unclassifiable", "blank", "none", "general", "genre" };
    private static readonly HashSet<string> GenreStop = new() { "and", "the", "music", "of", "other", "various", "unknown" };
    private static readonly HashSet<string> NoArtist = new() { "", "unknown artist", "unknown", "[unknown]", "<unknown>", "various artists", "various", "va", "[no artist]" };
    private static readonly string[] ArtistSeps = { "/", ";", ",", " (", " & ", " and ", " feat", " ft", " with ", " x " };

    private static string ArtKey(string? a) { var k = NormArtist(a).ToLowerInvariant(); return NoArtist.Contains(k) ? "" : k; }

    private Gen GenreOf(string? raw)
    {
        raw = (raw ?? "").Trim().ToLowerInvariant();
        lock (_l) if (_gcache.TryGetValue(raw, out var hit)) return hit;
        var parts = new HashSet<string>(); var tokens = new HashSet<string>();
        var cleaned = System.Text.RegularExpressions.Regex.Replace(raw, @"\(\d+\)|^\d+$", " ");   // ID3 numeric codes
        foreach (var part in System.Text.RegularExpressions.Regex.Split(cleaned, @"[;/,|]+|\s&\s"))
        {
            var n = System.Text.RegularExpressions.Regex.Replace(part, @"\s+", " ").Trim();
            if (NoGenre.Contains(n)) continue;
            parts.Add(n);
            foreach (System.Text.RegularExpressions.Match m in System.Text.RegularExpressions.Regex.Matches(n, @"[\p{L}\p{N}]+")) if (m.Value.Length >= 3 && !GenreStop.Contains(m.Value)) tokens.Add(m.Value);
        }
        var g = new Gen(parts, tokens);
        lock (_l) { if (_gcache.Count > 5000) _gcache.Clear(); _gcache[raw] = g; }
        return g;
    }

    private static bool SameArtist(string rowKey, string seedKey)
    {
        if (rowKey.Length == 0 || seedKey.Length == 0) return false;
        if (rowKey == seedKey) return true;
        if (rowKey.Length <= seedKey.Length || !rowKey.StartsWith(seedKey, StringComparison.Ordinal)) return false;
        foreach (var sep in ArtistSeps) if (rowKey.AsSpan(seedKey.Length).StartsWith(sep, StringComparison.Ordinal)) return true;   // Air is not Airbourne or Air Supply
        return false;
    }

    // 0.8.2: + stars, plays, BPM (only when the file had the tag) and favorite, for the weighted pick below
    private List<Row> LoadLibrary() => _db.Query(@"SELECT t.id, t.artist, t.album_artist, t.title, COALESCE(t.genre,''), t.year, COALESCE(rt.stars,0), COALESCE(st.play_count,0), t.bpm,
            EXISTS(SELECT 1 FROM favorite f WHERE f.kind='track' AND f.ref=CAST(t.id AS TEXT))
        FROM track t LEFT JOIN track_rating rt ON rt.track_id=t.id LEFT JOIN track_stats st ON st.track_id=t.id WHERE t.missing=0",
        r => new Row(r.GetInt64(0), ArtKey(r.IsDBNull(1) ? "" : r.GetString(1)), ArtKey(r.IsDBNull(2) ? "" : r.GetString(2)), (r.IsDBNull(3) ? "" : r.GetString(3)).Trim().ToLowerInvariant(), r.GetString(4), r.IsDBNull(5) || r.GetInt32(5) <= 0 ? null : r.GetInt32(5),
            r.GetInt32(6), r.GetInt64(7), r.IsDBNull(8) ? null : r.GetInt32(8), r.GetInt64(9) != 0));

    /// <summary>0.8.2: how much a candidate is favored: favorites and 4-5 stars up, 1-2 stars down, a song played a lot a little down (variety),
    /// and - only when both songs have a BPM tag - a close tempo up (half / double time counts as close). 1.0 = neutral.</summary>
    private static double Weight(Row r, int? seedBpm)
    {
        double w = 1;
        if (r.Fav) w += 0.6;
        w += r.Stars switch { 5 => 0.8, 4 => 0.45, 3 => 0.1, 0 => 0, _ => -0.5 };
        if (r.Plays > 0) w /= 1 + 0.15 * Math.Log(1 + r.Plays);
        if (seedBpm is int sb && sb > 0 && r.Bpm is int rb && rb > 0)
        {
            double d = Math.Abs(Math.Log(rb / (double)sb)); d = Math.Min(d, Math.Min(Math.Abs(d - Math.Log(2)), Math.Abs(d + Math.Log(2))));
            w *= d < 0.08 ? 1.35 : d > 0.25 ? 0.7 : 1;
        }
        return Math.Max(0.05, w);
    }

    private List<(long? Id, string Artist, string Title, DateTime T)> RecentHistory(string gid)
    {
        try
        {
            return _db.Query("SELECT track_id, artist, title, started_at FROM play_history WHERE group_id=$g ORDER BY id DESC LIMIT 400",
                r => (r.IsDBNull(0) ? (long?)null : r.GetInt64(0), r.GetString(1), r.GetString(2),
                      DateTimeOffset.TryParse(r.GetString(3), System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.AssumeUniversal, out var d) ? d.UtcDateTime : DateTime.MinValue), ("$g", gid));
        }
        catch { return new(); }
    }

    /// <summary>Artists heard next to this one in the play history, or on the same playlist (lower-case keys).</summary>
    private HashSet<string> CoArtists(string rawArtist)
    {
        var set = new HashSet<string>(); if (ArtKey(rawArtist).Length == 0) return set;
        try
        {
            foreach (var a in _db.Query("SELECT DISTINCT n.artist FROM play_history h JOIN play_history n ON n.group_id=h.group_id AND n.id BETWEEN h.id-2 AND h.id+2 AND n.id<>h.id WHERE h.artist=$a COLLATE NOCASE LIMIT 80", r => r.GetString(0), ("$a", rawArtist))) set.Add(ArtKey(a));
            foreach (var a in _db.Query("SELECT DISTINCT t2.artist FROM track t JOIN playlist_item a ON a.track_id=t.id JOIN playlist_item b ON b.playlist_id=a.playlist_id AND b.track_id<>a.track_id JOIN track t2 ON t2.id=b.track_id WHERE t.artist=$a AND t2.missing=0 LIMIT 300", r => r.GetString(0), ("$a", rawArtist))) set.Add(ArtKey(a));
        }
        catch { /* the neighbours are a bonus: never stop the music */ }
        set.Remove(""); return set;
    }

    /// <summary>0.8.3: artists that share an album (a compilation, a soundtrack, a split album) with the seed artist.</summary>
    private HashSet<string> AlbumMates(string seedKey)
    {
        var set = new HashSet<string>(); if (seedKey.Length == 0) return set;
        try
        {
            // matched on album title + album artist, so two unrelated albums that happen to share a title are not "shared"
            var albums = _db.Query("SELECT DISTINCT album, album_artist FROM track WHERE missing=0 AND (artist=$a COLLATE NOCASE OR album_artist=$a COLLATE NOCASE) AND album<>''", r => (r.GetString(0), r.GetString(1)), ("$a", seedKey));
            foreach (var (al, aa) in albums.Take(60))
                foreach (var a in _db.Query("SELECT DISTINCT artist FROM track WHERE missing=0 AND album=$a COLLATE NOCASE AND album_artist=$b COLLATE NOCASE", r => r.GetString(0), ("$a", al), ("$b", aa))) set.Add(ArtKey(a));
        }
        catch { }
        set.Remove(""); set.Remove(seedKey); return set;
    }

    // ------------------------------------------------------------------------------------------------------------------------------
    // 0.8.4 (Trevor: "I played a whole Metallica album and the keep playing is now playing rap"): the session profile.
    // Similar music used to judge every pick against ONE song - the one playing when the queue ran dry - and its "related artists" (artists heard next to
    // it in the play history, or on the same playlists / compilations) came BEFORE the genre check and ignored genre. One such neighbour from another
    // genre was enough to jump there, and every later pick was then judged against that new song.
    // Now a non-station pick is judged against the recent session: the last SessionTracks songs of this queue (played and queued), weighted toward the
    // recent ones, with the songs Keep playing itself added counted at a quarter (they must not redefine the session). The session's genre family is the
    // family with the largest weight (an outlier or a tie loses to the more recent songs); its main artists are the ones holding at least 30 % of the
    // artist weight. Related artists only count when their own songs are mostly in that family. Stations keep their fixed seed.
    // ------------------------------------------------------------------------------------------------------------------------------
    public const int SessionTracks = 16;
    private sealed record Profile(List<(QueueItem It, long Id, double W)> Songs, Dictionary<string, double> Fam, HashSet<string> DomFam, Dictionary<string, double> Artists, HashSet<string> MainArtists);

    private static double SessionWeight(int back) => Math.Pow(0.92, back);

    private Profile? BuildProfile(QueueItem? last, IReadOnlyList<QueueItem> q, Dictionary<long, Row> byId)
    {
        var songs = new List<(QueueItem It, long Id, double W)>(); var seen = new HashSet<long>();
        int back = 0;
        for (int i = q.Count - 1; i >= 0 && songs.Count < SessionTracks; i--)
        {
            var it = q[i]; if (it.Kind != "track" || it.RefId is not long id || !seen.Add(id)) continue;
            double w = SessionWeight(back++); if (it.Origin == Origin) w *= 0.25;
            songs.Add((it, id, w));
        }
        if (songs.Count == 0 && last is { Kind: "track", RefId: long lid }) songs.Add((last, lid, 1));
        if (songs.Count == 0) return null;
        var fam = new Dictionary<string, double>(); var arts = new Dictionary<string, double>();
        foreach (var (it, id, w) in songs)
        {
            byId.TryGetValue(id, out var row);
            var fs = GenreFamilies(row?.Genre ?? it.Genre);
            foreach (var f in fs) fam[f] = fam.GetValueOrDefault(f) + w / fs.Count;
            var a = row != null && row.Artist.Length > 0 ? row.Artist : ArtKey(it.Artist);
            if (a.Length > 0) arts[a] = arts.GetValueOrDefault(a) + w;
        }
        // dominant family: largest weight; ties -> the family of the most recent session song that has one
        var dom = new HashSet<string>();
        if (fam.Count > 0)
        {
            double top = fam.Values.Max(); var tied = fam.Where(kv => kv.Value >= top - 1e-9).Select(kv => kv.Key).ToHashSet();
            if (tied.Count > 1)
                foreach (var (it, id, _) in songs)
                {
                    var fs = GenreFamilies(byId.TryGetValue(id, out var row) ? row.Genre : it.Genre); var hit = fs.Where(tied.Contains).ToHashSet();
                    if (hit.Count > 0) { tied = hit; break; }
                }
            dom = tied;
        }
        double artTot = arts.Values.Sum(); var main = new HashSet<string>();
        foreach (var kv in arts) if (artTot > 0 && kv.Value >= 0.30 * artTot) main.Add(kv.Key);
        if (main.Count == 0 && arts.Count > 0) main.Add(arts.OrderByDescending(kv => kv.Value).First().Key);
        return new Profile(songs, fam, dom, arts, main);
    }

    /// <summary>0.8.4 (Trevor: Keep playing stayed on from an earlier rap session and kept picking rap after the queue was replaced with Metallica; turning Keep
    /// playing off and on fixed it): has the user changed the queue since this station was started? Judged on the songs the USER put in the recent queue (the last
    /// SessionTracks songs, Keep playing's own adds ignored): outgrown when none of them is by the station's seed artist and the user's songs have a genre family
    /// that is neither the station seed's family nor a related one. A station whose own songs are still queued keeps its fixed seed.</summary>
    private bool StationOutgrown(string gid, IReadOnlyList<QueueItem> q, Dictionary<long, Row> byId)
    {
        (string Artist, string Genre, string AlbumArtist, int? Year) ss;
        lock (_l) if (!_stationSeed.TryGetValue(gid, out ss)) return false;
        var seedKey = ArtKey(ss.Artist);
        var user = q.Where(x => x.Kind == "track" && x.RefId is long).TakeLast(SessionTracks).Where(x => x.Origin != Origin).ToList();
        if (user.Count == 0) return false;
        if (user.Any(x => SameArtist(ArtKey(x.Artist), seedKey))) return false;
        var stFam = GenreFamilies(ss.Genre);
        if (stFam.Count == 0)
            foreach (var r in byId.Values) if (SameArtist(r.Artist, seedKey) || SameArtist(r.AlbumArtist, seedKey)) stFam.UnionWith(GenreFamilies(r.Genre));
        if (stFam.Count == 0) return false;
        var near = new HashSet<string>(); foreach (var f in stFam) if (FamRelated.TryGetValue(f, out var rel)) near.UnionWith(rel);
        var fam = new Dictionary<string, double>();
        foreach (var x in user)
        {
            var fs = GenreFamilies(byId.TryGetValue(x.RefId!.Value, out var row) ? row.Genre : x.Genre);
            foreach (var f in fs) fam[f] = fam.GetValueOrDefault(f) + 1.0 / fs.Count;
        }
        if (fam.Count == 0) return false;
        var top = fam.OrderByDescending(kv => kv.Value).First().Key;
        return !stFam.Contains(top) && !near.Contains(top);
    }

    /// <summary>Is this artist "in" the session's genre family? Judged by the artist's own songs: at least half of the tagged ones are in the family
    /// (or a related family). An artist with no genre tags at all is given the benefit of the doubt.</summary>
    private bool ArtistInFamily(string artistKey, HashSet<string> fam, HashSet<string> near, List<Row> lib, Dictionary<string, bool> cache)
    {
        if (artistKey.Length == 0) return false;
        if (fam.Count == 0) return true;
        if (cache.TryGetValue(artistKey, out var hit)) return hit;
        int tagged = 0, inFam = 0;
        foreach (var r in lib)
        {
            if (!(SameArtist(r.Artist, artistKey) || SameArtist(r.AlbumArtist, artistKey))) continue;
            var f = GenreFamilies(r.Genre); if (f.Count == 0) continue;
            tagged++; if (f.Overlaps(fam) || f.Overlaps(near)) inFam++;
        }
        bool ok = tagged == 0 || inFam * 2 >= tagged;
        cache[artistKey] = ok; return ok;
    }

    /// <summary>The next "Similar music" / Start station song id (see the notes above), or null only when the library has no song at all. 0.8.3: genre-first when the seed has a real genre.</summary>
    public long? SimilarPick(string gid, QueueItem? last, IReadOnlyList<QueueItem> q)
    {
        var t = Clock(); var lib = LoadLibrary(); if (lib.Count == 0) return null;
        // the seed: what is playing now (a local song is read back from the library; a remote one carries its own tags)
        string seedArtistRaw = last?.Artist ?? "", seedAlbumArtist = "", seedGenre = last?.Genre ?? ""; int? seedYear = last?.Year; long self = last is { Kind: "track", RefId: long sid0 } ? sid0 : -1;
        bool station = IsStation(gid);
        var byId = lib.ToDictionary(x => x.Id);
        if (station) { lock (_l) if (_stationSeed.TryGetValue(gid, out var ss)) { seedArtistRaw = ss.Artist; seedGenre = ss.Genre; seedYear = ss.Year is > 0 ? ss.Year : seedYear; self = -1; } }
        // 0.8.4: a station's fixed seed only holds while the user's queue still looks like that station
        if (station && StationOutgrown(gid, q, byId))
        {
            MarkStation(gid, false); station = false;
            seedArtistRaw = last?.Artist ?? ""; seedGenre = last?.Genre ?? ""; seedYear = last?.Year; self = last is { Kind: "track", RefId: long sid1 } ? sid1 : -1;
        }
        if (!station && self >= 0 && _db.Query("SELECT artist, COALESCE(genre,''), COALESCE(album_artist,''), year FROM track WHERE id=$i", r => (r.GetString(0), r.GetString(1), r.GetString(2), r.IsDBNull(3) ? (int?)null : r.GetInt32(3)), ("$i", self)).FirstOrDefault() is { Item1: not null } row)
        { seedArtistRaw = row.Item1; seedGenre = row.Item2; seedAlbumArtist = row.Item3; seedYear ??= row.Item4; }
        if (seedYear is <= 0) seedYear = null;
        int? seedBpm = self >= 0 ? _db.Scalar("SELECT bpm FROM track WHERE id=$i", ("$i", self)) is long sbp ? (int)sbp : null : null;
        var maxRun = 1;   // 0.8.3: Start station and Similar music — never the same artist twice in a row
        // 0.8.4: non-station picks follow the session profile (see above), not just the song playing now
        // 0.8.4: the session profile only takes over when the user put at least two songs in the recent queue. With one song (or only Keep playing's own
        // adds, as when the queue was cleared) the 0.8.3 single-song rules stay exactly as they were.
        Profile? fullProfile = station ? null : BuildProfile(last, q, byId);
        var profile = fullProfile != null && fullProfile.Songs.Count(x => x.It.Origin != Origin) >= 2 ? fullProfile : null;
        if (profile != null && profile.MainArtists.Count > 0 && !profile.MainArtists.Any(a => SameArtist(a, ArtKey(seedArtistRaw))))
        {
            var mainKey = profile.Artists.Where(kv => profile.MainArtists.Contains(kv.Key)).OrderByDescending(kv => kv.Value).First().Key;
            var mr = lib.FirstOrDefault(r => r.Artist == mainKey);
            if (mr != null) { seedArtistRaw = mr.Artist; seedAlbumArtist = ""; }
        }
        string seedKey = ArtKey(seedArtistRaw), seedAaKey = ArtKey(seedAlbumArtist); var seedGen = GenreOf(seedGenre); var co = CoArtists(seedArtistRaw);

        // what played lately: queue (most recent last), this service's own picks, and the persisted play history
        var hist = RecentHistory(gid);
        var recent = new List<long>(); var seenR = new HashSet<long>();
        void AddR(long id) { if (seenR.Add(id)) recent.Add(id); }
        var inQ = new HashSet<long>();
        for (int i = q.Count - 1; i >= 0; i--) if (q[i].Kind == "track" && q[i].RefId is long qr) { AddR(qr); inQ.Add(qr); }
        Dictionary<long, DateTime> seen; lock (_l) { if (!_played.TryGetValue(gid, out seen!)) _played[gid] = seen = new(); foreach (var k in seen.Where(kv => t - kv.Value >= NoRepeat).Select(kv => kv.Key).ToList()) seen.Remove(k); foreach (var kv in seen.OrderByDescending(kv => kv.Value)) AddR(kv.Key); }
        foreach (var h in hist) if (h.Id is long hid) AddR(hid);
        var x1 = new HashSet<long>(recent.Take(SimilarWindowTracks));                       // the last 50 songs
        var x0 = new HashSet<long>(x1); x0.UnionWith(inQ);                                   // + everything still queued
        foreach (var h in hist) if (h.Id is long hid && t - h.T < SimilarWindow) x0.Add(hid);   // + the last 3 hours
        lock (_l) foreach (var kv in seen) x0.Add(kv.Key);                                   // + this service's picks of the last 6 hours
        var recentTitles = new HashSet<string>();                                            // the same song on another album / a live version
        foreach (var id in recent.Take(SimilarWindowTracks)) if (byId.TryGetValue(id, out var rr) && rr.Title.Length > 0) recentTitles.Add(rr.Artist + "|" + rr.Title);
        foreach (var h in hist.Take(SimilarWindowTracks)) if (h.Title.Length > 0) recentTitles.Add(ArtKey(h.Artist) + "|" + h.Title.Trim().ToLowerInvariant());
        if (last != null && (last.Title ?? "").Trim().Length > 0) recentTitles.Add(seedKey + "|" + last.Title!.Trim().ToLowerInvariant());

        // artists not to play right now: the one playing, the last few picks and plays, anyone heard twice in the last dozen
        var avoid = new HashSet<string>(); if (seedKey.Length > 0) avoid.Add(seedKey);
        lock (_l) if (_recentArtists.TryGetValue(gid, out var ra0)) foreach (var a in ra0) avoid.Add(a);
        var seqIds = new HashSet<long>(); var seqArtists = new List<string>();   // newest first, each song once: the queue, then plays the queue no longer holds
        for (int i = q.Count - 1; i >= 0; i--) { if (q[i].Kind == "track" && q[i].RefId is long qr2 && !seqIds.Add(qr2)) continue; seqArtists.Add(ArtKey(q[i].Artist)); }
        foreach (var h in hist) { if (h.Id is long hid2 && !seqIds.Add(hid2)) continue; seqArtists.Add(ArtKey(h.Artist)); }
        var lastArtists = seqArtists.Take(12).ToList();
        foreach (var a in lastArtists.Take(RecentArtists)) if (a.Length > 0) avoid.Add(a);
        foreach (var grp in lastArtists.Where(a => a.Length > 0).GroupBy(a => a)) if (grp.Count() >= 2) avoid.Add(grp.Key);
        int run = 0; while (seedKey.Length > 0 && run < seqArtists.Count && seqArtists[run] == seedKey) run++;

        // 0.8.3: a genre profile from the last few songs (the one playing now counts most). Empty / "Other" tags are ignored.
        var genreSeeds = new List<(Gen G, double W)>();
        void OfferGenre(string? raw, double w)
        {
            var g = GenreOf(raw);
            if (g.Parts.Count == 0 && g.Tokens.Count == 0) return;
            genreSeeds.Add((g, w));
        }
        OfferGenre(seedGenre, 1);
        int offered = 0;
        void OfferFromId(long id, double w)
        {
            if (id == self || !byId.TryGetValue(id, out var rr)) return;
            OfferGenre(rr.Genre, w); offered++;
        }
        for (int i = q.Count - 1; i >= 0 && offered < 4; i--)
            if (q[i] is { Kind: "track", RefId: long qid }) OfferFromId(qid, 0.55 * Math.Pow(0.65, offered));
        if (offered < 4)
            foreach (var h in hist)
            {
                if (offered >= 4) break;
                if (h.Id is long hid) OfferFromId(hid, 0.35 * Math.Pow(0.65, offered));
            }
        // 0.8.3: the seed's genre families. When the seed song / artist has no usable genre (missing, "Other", or a compilation tag such as
        // "Soundtrack"), infer it from the seed artist's other songs and albums.
        var seedFam = GenreFamilies(seedGenre);
        if (profile != null && profile.DomFam.Count > 0) seedFam = new HashSet<string>(profile.DomFam);   // 0.8.4: the session's majority family, not the last song's tag
        if (seedFam.Count == 0 && seedKey.Length > 0)
        {
            var tally = new Dictionary<string, int>();
            foreach (var r in lib) if (SameArtist(ArtKey(r.Artist), seedKey) || SameArtist(ArtKey(r.AlbumArtist), seedKey)) foreach (var f in GenreFamilies(r.Genre)) tally[f] = tally.GetValueOrDefault(f) + 1;
            foreach (var kv in tally.OrderByDescending(k => k.Value).Take(2)) seedFam.Add(kv.Key);
        }
        var nearFam = new HashSet<string>(); foreach (var f in seedFam) if (FamRelated.TryGetValue(f, out var rel)) nearFam.UnionWith(rel);
        nearFam.ExceptWith(seedFam);
        // how many of the seed artist's own songs are already in this queue / session (spaced out: one seed-artist song, then at least two others)
        // 0.8.4: the per-session cap on the seed artist's songs counts only the songs Keep playing itself added - a whole album the user queued (10 Metallica
        // tracks) used to use the cap up, so the ladder skipped straight to "related artists".
        int seedArtistInQ = profile == null ? q.Count(x => x.Kind == "track" && SameArtist(ArtKey(x.Artist), seedKey))
            : q.Count(x => x.Kind == "track" && x.Origin == Origin && SameArtist(ArtKey(x.Artist), seedKey));
        int sinceSeedArtist = 99; { int d = 0; for (int i = q.Count - 1; i >= 0; i--, d++) if (SameArtist(ArtKey(q[i].Artist), seedKey)) { sinceSeedArtist = d; break; } }
        // Similar music: the song playing now is the most recent one even when the caller passes no queue
        if (!station && last != null && SameArtist(ArtKey(last.Artist), seedKey)) sinceSeedArtist = 0;
        bool genreFirst = genreSeeds.Count > 0 || seedFam.Count > 0;

        // the tiers
        List<Row> A = new(), B = new(), C = new(), Exact = new(), Related = new();
        foreach (var r in lib)
        {
            if (r.Id == self) continue;
            if (SameArtist(r.Artist, seedKey) || SameArtist(r.AlbumArtist, seedKey) || (seedAaKey.Length > 0 && (r.Artist == seedAaKey || r.AlbumArtist == seedAaKey))) A.Add(r);
            else
            {
                var g0 = GenreOf(r.Genre); bool strong = r.Artist.Length > 0 && co.Contains(r.Artist) || (seedGen.Parts.Count > 0 && g0.Parts.Overlaps(seedGen.Parts));
                if (strong) B.Add(r);
                else if ((seedGen.Tokens.Count > 0 && g0.Tokens.Overlaps(seedGen.Tokens)) || (seedYear is int sy0 && r.Year is int ry0 && Math.Abs(ry0 - sy0) <= 3)) C.Add(r);
            }
            if (!genreFirst) continue;
            var g = GenreOf(r.Genre);
            bool exact = false, rel = false;
            foreach (var (sg, _) in genreSeeds)
            {
                if (sg.Parts.Count > 0 && g.Parts.Overlaps(sg.Parts)) { exact = true; break; }
                if (sg.Tokens.Count > 0 && g.Tokens.Overlaps(sg.Tokens)) rel = true;
            }
            if (exact) Exact.Add(r);
            else if (rel) Related.Add(r);
        }

        double Secondary(Row r)
        {
            double s = 0;
            if (SameArtist(r.Artist, seedKey) || SameArtist(r.AlbumArtist, seedKey) || (seedAaKey.Length > 0 && (r.Artist == seedAaKey || r.AlbumArtist == seedAaKey))) s += 1;
            else if (r.Artist.Length > 0 && co.Contains(r.Artist)) s += 0.6;
            if (seedYear is int sy && r.Year is int ry) { var d = Math.Abs(ry - sy); if (d <= 3) s += 0.4 * (1 - d / 4.0); }
            return s;
        }
        Row? Pick1(IReadOnlyList<Row> rows)
        {
            if (rows.Count == 0) return null;
            var ws = rows.Select(r => { var w = Weight(r, seedBpm); return genreFirst ? w * (1 + 0.2 * Secondary(r)) : w; }).ToArray();
            if (ws.All(x => x == ws[0])) return rows[Rng.Next(rows.Count)];      // nothing rated / favorited / tagged: the same even pick as 0.8.1
            double tot = ws.Sum(), d = Rng.NextDouble() * tot;
            for (int i = 0; i < rows.Count; i++) { if (d < ws[i]) return rows[i]; d -= ws[i]; }
            return rows[^1];
        }
        List<Row> Fresh(IEnumerable<Row> tier, HashSet<long> x, bool honorAvoid) => tier.Where(r => !x.Contains(r.Id) && !(r.Title.Length > 0 && recentTitles.Contains(r.Artist + "|" + r.Title)) && !(honorAvoid && r.Artist.Length > 0 && avoid.Contains(r.Artist))).ToList();
        // 0.8.3 (Trevor): relevance ladder, best first, and NEVER the whole library at random. A shorter but relevant queue beats 20 random songs.
        //   1. the seed artist's own songs - spaced out (at least two other songs between two of them), and only a few per station
        //   2. related artists: artists heard next to the seed artist (play history / playlists), then artists on the same albums / compilations
        //   3. the same genre family (hip hop / rap / gangsta rap / west coast ...), then a related family (hip hop <-> R&B)
        //   4. same era (year within 3) only when it is also the same family
        var albumMates = AlbumMates(seedKey);
        var famOkCache = new Dictionary<string, bool>();
        bool IsSeedArtist(Row r) => SameArtist(ArtKey(r.Artist), seedKey) || (seedAaKey.Length > 0 && ArtKey(r.AlbumArtist) == seedAaKey) || SameArtist(ArtKey(r.AlbumArtist), seedKey)
            || (profile != null && profile.MainArtists.Any(m => SameArtist(ArtKey(r.Artist), m)));   // 0.8.4: every main artist of the session
        var famCache = new Dictionary<long, HashSet<string>>();
        HashSet<string> Fam(Row r) { if (!famCache.TryGetValue(r.Id, out var f)) famCache[r.Id] = f = GenreFamilies(r.Genre); return f; }
        bool SameFam(Row r) => seedFam.Count > 0 && Fam(r).Overlaps(seedFam);
        bool NearFam(Row r) => nearFam.Count > 0 && Fam(r).Overlaps(nearFam);
        bool Era(Row r) => seedYear is int sy && r.Year is int ry && Math.Abs(ry - sy) <= 3;
        int seedArtistCap = station ? 6 : 4;
        bool seedArtistOk = seedArtistInQ < seedArtistCap && sinceSeedArtist >= 2 && run < maxRun;
        Row? Ladder(HashSet<long> x)
        {
            List<Row> Ok(IEnumerable<Row> tier, bool honorAvoid) => Fresh(tier, x, honorAvoid);
            var own = Ok(lib.Where(r => r.Id != self && IsSeedArtist(r)), false);
            if (seedArtistOk && own.Count > 0) return Pick1(own);
            var related = Ok(lib.Where(r => r.Id != self && !IsSeedArtist(r) && ((r.Artist.Length > 0 && co.Contains(ArtKey(r.Artist))) || albumMates.Contains(ArtKey(r.Artist)))), true);
            // 0.8.4: a related artist only counts if that artist's own songs are mostly in the session's genre family
            if (profile != null && seedFam.Count > 0) related = related.Where(r => ArtistInFamily(ArtKey(r.Artist), seedFam, nearFam, lib, famOkCache)).ToList();
            if (related.Count > 0) return Pick1(related);
            if (seedFam.Count > 0)
            {
                var same = Ok(lib.Where(r => r.Id != self && !IsSeedArtist(r) && SameFam(r)), true);
                if (same.Count == 0) same = Ok(lib.Where(r => r.Id != self && !IsSeedArtist(r) && SameFam(r)), false);
                if (same.Count > 0)
                {   // inside the family, the seed's exact genre tag first ("Jazz" before "Acid Jazz" / "Smooth Jazz")
                    var exactTag = seedGen.Parts.Count > 0 ? same.Where(r => GenreOf(r.Genre).Parts.Overlaps(seedGen.Parts)).ToList() : new();
                    return Pick1(exactTag.Count > 0 ? exactTag : same);
                }
                var near = Ok(lib.Where(r => r.Id != self && !IsSeedArtist(r) && NearFam(r)), true);
                if (near.Count > 0) return Pick1(near);
            }
            else if (station)
            {
                // a station with no genre anywhere for its seed: the era is the last relevant hint (never the whole library).
                // Similar music with no genre skips this and widens (Wide below), as in 0.8.1.
                var era = Ok(lib.Where(r => r.Id != self && !IsSeedArtist(r) && Era(r)), true);
                if (era.Count > 0) return Pick1(era);
            }
            // nothing relevant left: stop (the station / Similar music simply does not add a random song)
            return null;
        }
        // Similar music only (never a station): when the only fresh songs left are the playing artist's own, play one rather than go silent
        Row? OwnRelaxed() { if (station || run >= 2) return null; var own = Fresh(lib.Where(r => r.Id != self && IsSeedArtist(r)), x0, false); return own.Count > 0 ? Pick1(own) : null; }
        // Similar music only: a seed with no genre at all (not on the song, not on any of its artist's songs) keeps the 0.8.1 behavior: after
        // its own songs, artists heard with it and its era (the ladder), it widens to the whole library rather than stopping after a few songs.
        // A seed with a genre never gets here: Similar / station stop instead of playing an unrelated genre.
        bool noSignal = seedFam.Count == 0;
        Row? Wide()
        {
            if (station || !noSignal) return null;
            var f = Fresh(lib.Where(r => r.Id != self && !(run >= maxRun && SameArtist(ArtKey(r.Artist), seedKey))), x0, true);
            if (f.Count == 0) f = Fresh(lib.Where(r => r.Id != self && !(run >= maxRun && SameArtist(ArtKey(r.Artist), seedKey))), x1, false);
            return f.Count > 0 ? Pick1(f) : null;
        }
        // The whole library has been heard / is queued (a small library): rotate - the longest-ago relevant song, never the same artist twice in a row.
        // Not random and never an unrelated genre while a relevant song exists.
        Row? Rotate()
        {
            string lastKey = ArtKey(last?.Artist ?? "");
            // songs other than the playing artist's are left: the ladder's answer (maybe none) stands
            if (lib.Any(r => r.Id != self && !x0.Contains(r.Id) && !(lastKey.Length > 0 && SameArtist(ArtKey(r.Artist), lastKey)))) return null;
            var rel = lib.Where(r => r.Id != self && (IsSeedArtist(r) || SameFam(r) || NearFam(r) || Era(r) || noSignal)).ToList();
            if (rel.Count == 0) return null;
            var notSame = rel.Where(r => lastKey.Length == 0 || !SameArtist(ArtKey(r.Artist), lastKey)).ToList();
            if (notSame.Count > 0) rel = notSame;
            DateTime When(Row r) { lock (_l) return seen.TryGetValue(r.Id, out var w) ? w : DateTime.MinValue; }
            return rel.OrderBy(When).ThenBy(r => r.Id).First();
        }
        // the playing artist's own song (OwnRelaxed) is the very last resort: it would put the same artist back to back
        var pick = Ladder(x0) ?? Ladder(x1) ?? Wide() ?? (station ? null : Rotate()) ?? OwnRelaxed();
        if (pick == null) return null;   // 0.8.3 (Trevor): no relevant song left = add nothing (never a random song from the whole library)
        lock (_l)
        {
            seen[pick.Id] = t;
            if (!_recentArtists.TryGetValue(gid, out var ra)) _recentArtists[gid] = ra = new();
            if (pick.Artist.Length > 0) { ra.Remove(pick.Artist); ra.Add(pick.Artist); if (ra.Count > RecentArtists) ra.RemoveAt(0); }
        }
        return pick.Id;
    }

    /// <summary>F228: trim, collapse whitespace, drop "feat./ft./featuring ..." and after.</summary>
    public static string NormArtist(string? a)
    {
        var s = System.Text.RegularExpressions.Regex.Replace(a ?? "", @"\s+", " ").Trim();
        s = System.Text.RegularExpressions.Regex.Replace(s, @"[\s(\[]+(feat\.?|ft\.?|featuring)(\s.*|$)", "", System.Text.RegularExpressions.RegexOptions.IgnoreCase).Trim();
        return s;
    }

    List<long> ArtistPool(string artist, long self, bool loosen)
    {
        var n = NormArtist(artist); if (n.Length == 0) return new();
        var raw = artist.Trim();
        var list = _db.Query("SELECT id FROM track WHERE missing=0 AND (artist=$a COLLATE NOCASE OR artist=$n COLLATE NOCASE OR album_artist=$a COLLATE NOCASE OR album_artist=$n COLLATE NOCASE) AND id<>$s", r => r.GetInt64(0), ("$a", raw), ("$n", n), ("$s", self));
        if (list.Count > 0 && !loosen) return list;
        if (list.Count == 0 || loosen)
        {
            // delimiter-bounded prefix only: never %token% (Air must not match Airbourne)
            var e = n.Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_");
            const string L = "(COL LIKE $p1 ESCAPE '\\' OR COL LIKE $p2 ESCAPE '\\' OR COL LIKE $p3 ESCAPE '\\' OR COL LIKE $p4 ESCAPE '\\' OR COL LIKE $p5 ESCAPE '\\')";
            var more = _db.Query("SELECT id FROM track WHERE missing=0 AND (" + L.Replace("COL", "artist") + " OR " + L.Replace("COL", "album_artist") + ") AND id<>$s", r => r.GetInt64(0),
                ("$p1", e + " %"), ("$p2", e + "/%"), ("$p3", e + ";%"), ("$p4", e + ",%"), ("$p5", e + " (%"), ("$s", self));
            list = list.Concat(more).Distinct().ToList();
        }
        return list;
    }

    /// <summary>A random pool member not picked in the last 6 hours and not in the queue; pool used up -> allow a repeat rather than stop.
    /// When <paramref name="prefer"/> is given, fresh songs it accepts go first (0.6.8-#13: a different artist), then any fresh song.</summary>
    public long? Choose(string gid, IReadOnlyList<long> pool, IReadOnlyList<QueueItem> q, Func<long, bool>? prefer = null)
    {
        if (pool.Count == 0) return null;
        var t = Clock(); var inQ = q.Where(x => x.Kind == "track" && x.RefId != null).Select(x => x.RefId!.Value).ToHashSet();
        Dictionary<long, DateTime> seen; lock (_l) { if (!_played.TryGetValue(gid, out seen!)) _played[gid] = seen = new(); foreach (var k in seen.Where(kv => t - kv.Value >= NoRepeat).Select(kv => kv.Key).ToList()) seen.Remove(k); }
        List<long> fresh; lock (_l) fresh = pool.Distinct().Where(x => !inQ.Contains(x) && !seen.ContainsKey(x)).ToList();
        if (prefer != null && fresh.Where(prefer).ToList() is { Count: > 0 } pf) fresh = pf;
        if (fresh.Count == 0) lock (_l) fresh = pool.Distinct().Where(x => !seen.ContainsKey(x)).ToList();
        if (fresh.Count == 0) fresh = pool.Distinct().ToList();   // everything was played lately: repeat rather than go silent
        var pick = fresh[Random.Shared.Next(fresh.Count)];
        lock (_l) seen[pick] = t; return pick;
    }
}
