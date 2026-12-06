using System.Globalization;
using System.Text.Json;
using System.Text.RegularExpressions;
namespace WavWiz.Server.Features;

/// <summary>Smart playlists: a name + rules over the local library, resolved live every time (Play / Add to queue / Keep playing → Smart, on any zone).
/// 0.9.0 phase 2: any number of rules, All or Any, rules on artist, album artist, album, genre, year / decade, rating, favorite, play count, skip count,
/// last played, date added, length, format and folder, plus "limit to N songs picked by random / most played / recently added / highest rated".
/// Smart playlists saved by 0.8.x (the fixed genre / year / added / not played / artist fields, all AND'd) are read as the same rules, so nothing is lost.
/// Saved in the database settings (key smart.playlists).</summary>
public sealed class SmartPlaylistService
{
    public const string HistoryTable = "play_history";
    public const int MaxRules = 50, MaxLimit = 5000;
    private readonly Db _db; private readonly object _l = new();
    public Func<DateTimeOffset> Clock { get; set; } = () => DateTimeOffset.UtcNow;
    public SmartPlaylistService(Db db) { _db = db; }
    private const string Key = "smart.playlists";
    private static readonly JsonSerializerOptions J = new(JsonSerializerDefaults.Web) { DefaultIgnoreCondition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull };

    /// <summary>One rule. Field: artist | albumartist | album | genre | format | folder | year | rating | favorite | playcount | skipcount | lastplayed | added | length.
    /// Op depends on the field (see <see cref="Ops"/>). Value / Value2 are text (numbers as text; length in minutes or m:ss).</summary>
    public sealed class Rule { public string Field { get; set; } = ""; public string Op { get; set; } = ""; public string? Value { get; set; } public string? Value2 { get; set; } }

    public sealed class Rules
    {
        // 0.9.0
        public string Match { get; set; } = "all";
        public List<Rule>? Items { get; set; }
        public int? Limit { get; set; }
        public string? Sort { get; set; }
        // 0.8.x fields: still accepted (old clients, saved lists) and turned into Items by Upgrade()
        public string? Genre { get; set; } public string? GenreMatch { get; set; }
        public int? YearMin { get; set; } public int? YearMax { get; set; }
        public int? AddedDays { get; set; } public int? NotPlayedDays { get; set; }
        public string? Artist { get; set; }
    }
    public sealed class Smart { public long Id { get; set; } public string Name { get; set; } = ""; public Rules Rules { get; set; } = new(); public string UpdatedAt { get; set; } = ""; }

    private static readonly string[] Text = { "contains", "notcontains", "is", "isnot", "startswith" };     // before Ops (static fields start in order)
    public static readonly IReadOnlyDictionary<string, string[]> Ops = new Dictionary<string, string[]>
    {
        ["artist"] = Text, ["albumartist"] = Text, ["album"] = Text, ["genre"] = Text, ["folder"] = Text,
        ["format"] = new[] { "is", "isnot" },
        ["year"] = new[] { "is", "isnot", "atleast", "atmost", "between", "decade" },
        ["rating"] = new[] { "atleast", "atmost", "is", "unrated" },
        ["favorite"] = new[] { "is", "isnot" },
        ["playcount"] = new[] { "atleast", "atmost", "is" },
        ["skipcount"] = new[] { "atleast", "atmost", "is" },
        ["lastplayed"] = new[] { "inlast", "notinlast", "never", "ever" },
        ["added"] = new[] { "inlast", "notinlast" },
        ["length"] = new[] { "longer", "shorter" },
    };
    public static readonly string[] Sorts = { "random", "mostplayed", "recent", "rating" };

    /// <summary>Turns the 0.8.x fields into rules (same meaning: all AND'd; "artist" still matches the artist or the album artist). Idempotent.</summary>
    public static bool Upgrade(Rules r)
    {
        bool legacy = r.Genre != null || r.YearMin != null || r.YearMax != null || r.AddedDays != null || r.NotPlayedDays != null || r.Artist != null;
        if (!legacy) { r.GenreMatch = null; return false; }
        var items = r.Items ?? new List<Rule>();
        if (r.Items == null || r.Items.Count == 0) r.Match = "all";
        if (!string.IsNullOrWhiteSpace(r.Genre)) items.Add(new Rule { Field = "genre", Op = r.GenreMatch == "equals" ? "is" : "contains", Value = r.Genre.Trim() });
        if (r.YearMin != null && r.YearMax != null) items.Add(new Rule { Field = "year", Op = "between", Value = r.YearMin.ToString(), Value2 = r.YearMax.ToString() });
        else if (r.YearMin != null) items.Add(new Rule { Field = "year", Op = "atleast", Value = r.YearMin.ToString() });
        else if (r.YearMax != null) items.Add(new Rule { Field = "year", Op = "atmost", Value = r.YearMax.ToString() });
        if (r.AddedDays != null) items.Add(new Rule { Field = "added", Op = "inlast", Value = r.AddedDays.ToString() });
        if (r.NotPlayedDays != null) items.Add(new Rule { Field = "lastplayed", Op = "notinlast", Value = r.NotPlayedDays.ToString() });
        if (!string.IsNullOrWhiteSpace(r.Artist)) items.Add(new Rule { Field = "artist", Op = "contains", Value = r.Artist.Trim() });
        r.Items = items; r.Genre = r.GenreMatch = r.Artist = null; r.YearMin = r.YearMax = r.AddedDays = r.NotPlayedDays = null;
        return true;
    }

    public List<Smart> All()
    {
        List<Smart> l;
        try { l = _db.Setting(Key) is { } j ? JsonSerializer.Deserialize<List<Smart>>(j, J) ?? new() : new(); } catch { return new(); }
        bool changed = false; foreach (var s in l) changed |= Upgrade(s.Rules);
        if (changed) lock (_l) SaveAll(l);       // 0.8.x lists are stored in the new form once (same rules, same songs)
        return l;
    }
    private void SaveAll(List<Smart> l) => _db.SetSetting(Key, JsonSerializer.Serialize(l, J));
    public Smart? Get(long id) => All().FirstOrDefault(x => x.Id == id);

    /// <summary>Checks and tidies the rules; returns an error for the user, or null.</summary>
    public static string? Clean(Rules r)
    {
        if (r.YearMin is < 1000 or > 3000 || r.YearMax is < 1000 or > 3000) return "Years must look like 1995.";
        if (r.YearMin != null && r.YearMax != null && r.YearMin > r.YearMax) return "The first year must not be after the last year.";
        if (r.AddedDays is < 1 or > 36500 || r.NotPlayedDays is < 1 or > 36500) return "Days must be 1 or more.";
        Upgrade(r);
        r.Match = string.Equals(r.Match, "any", StringComparison.OrdinalIgnoreCase) ? "any" : "all";
        r.Items = (r.Items ?? new()).Where(x => x != null).ToList();
        if (r.Items.Count > MaxRules) return $"Use at most {MaxRules} rules.";
        foreach (var x in r.Items)
        {
            x.Field = (x.Field ?? "").Trim().ToLowerInvariant().Replace(" ", "").Replace("_", ""); x.Op = (x.Op ?? "").Trim().ToLowerInvariant();
            x.Value = string.IsNullOrWhiteSpace(x.Value) ? null : x.Value.Trim(); x.Value2 = string.IsNullOrWhiteSpace(x.Value2) ? null : x.Value2.Trim();
            if (!Ops.TryGetValue(x.Field, out var ops)) return $"Unknown rule: {x.Field}.";
            if (!ops.Contains(x.Op)) return $"That rule can't use “{x.Op}”.";
            if (RuleError(x) is { } e) return e;
        }
        if (r.Limit != null && (r.Limit < 1 || r.Limit > MaxLimit)) return $"The limit must be 1 to {MaxLimit:N0} songs.";
        r.Sort = r.Sort == null ? null : r.Sort.Trim().ToLowerInvariant();
        if (r.Sort != null && !Sorts.Contains(r.Sort)) return "Pick songs by random, most played, recently added or highest rated.";
        if (r.Items.Count == 0) return "Add at least one rule.";
        return null;
    }

    private static string? RuleError(Rule x)
    {
        bool NeedNum(string? v, double min, double max) => v != null && double.TryParse(v, NumberStyles.Float, CultureInfo.InvariantCulture, out var d) && d >= min && d <= max;
        switch (x.Field)
        {
            case "artist" or "albumartist" or "album" or "genre" or "folder" or "format":
                return x.Value == null ? "Fill in every rule (or remove the empty one)." : null;
            case "year":
                if (x.Op == "decade") return Decade(x.Value) == null ? "A decade looks like 1990s." : null;
                if (!NeedNum(x.Value, 1000, 3000) || (x.Op == "between" && !NeedNum(x.Value2, 1000, 3000))) return "Years must look like 1995.";
                return null;
            case "rating": return x.Op == "unrated" || NeedNum(x.Value, 0, 5) ? null : "Ratings are 0 to 5 stars.";
            case "favorite": return null;
            case "playcount" or "skipcount": return NeedNum(x.Value, 0, 1_000_000) ? null : "Counts must be 0 or more.";
            case "lastplayed": return x.Op is "never" or "ever" || NeedNum(x.Value, 1, 36500) ? null : "Days must be 1 or more.";
            case "added": return NeedNum(x.Value, 1, 36500) ? null : "Days must be 1 or more.";
            case "length": return Minutes(x.Value) is > 0 ? null : "Length looks like 4 or 3:30 (minutes).";
        }
        return "Unknown rule.";
    }

    /// <summary>"1990s", "1990", "90s" -> 1990.</summary>
    public static int? Decade(string? v)
    {
        var m = Regex.Match(v ?? "", @"^\s*(\d{2}|\d{4})\s*'?s?\s*$"); if (!m.Success) return null;
        int y = int.Parse(m.Groups[1].Value, CultureInfo.InvariantCulture); if (y < 100) y += y >= 30 ? 1900 : 2000;
        return y / 10 * 10;
    }
    /// <summary>"4" / "3.5" / "3:30" minutes -> milliseconds.</summary>
    public static long? Minutes(string? v)
    {
        if (string.IsNullOrWhiteSpace(v)) return null; v = v.Trim();
        if (v.Contains(':')) { var p = v.Split(':'); return p.Length == 2 && int.TryParse(p[0], out var mm) && int.TryParse(p[1], out var ss) && mm >= 0 && ss is >= 0 and < 60 ? (mm * 60L + ss) * 1000 : null; }
        return double.TryParse(v, NumberStyles.Float, CultureInfo.InvariantCulture, out var d) && d > 0 ? (long)(d * 60000) : null;
    }

    /// <summary>The number of rules in use.</summary>
    public static int Count(Rules r) { var c = new Rules { Match = r.Match, Items = r.Items?.ToList(), Genre = r.Genre, GenreMatch = r.GenreMatch, YearMin = r.YearMin, YearMax = r.YearMax, AddedDays = r.AddedDays, NotPlayedDays = r.NotPlayedDays, Artist = r.Artist }; Upgrade(c); return c.Items?.Count ?? 0; }

    /// <summary>Always true since 0.6.1 (kept for older callers): "last played" uses the lifetime stats (DB v12).</summary>
    public bool HasHistory => true;

    private const string From = "FROM track t LEFT JOIN track_stats s ON s.track_id=t.id LEFT JOIN track_rating rt ON rt.track_id=t.id";

    private (string Where, (string, object?)[] P) Sql(Rules r)
    {
        var c = new Rules { Match = r.Match, Items = r.Items?.ToList(), Genre = r.Genre, GenreMatch = r.GenreMatch, YearMin = r.YearMin, YearMax = r.YearMax, AddedDays = r.AddedDays, NotPlayedDays = r.NotPlayedDays, Artist = r.Artist };
        Upgrade(c);
        var parts = new List<string>(); var p = new List<(string, object?)>(); int n = 0;
        string P(object? v) { var k = "$p" + n++; p.Add((k, v)); return k; }
        static string Esc(string x) => x.Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_");
        string TextSql(string col, Rule x)
        {
            var v = x.Value ?? "";
            return x.Op switch
            {
                "is" => $"{col}={P(v)} COLLATE NOCASE",
                "isnot" => $"{col}<>{P(v)} COLLATE NOCASE",
                "startswith" => $"{col} LIKE {P(Esc(v) + "%")} ESCAPE '\\'",
                "notcontains" => $"{col} NOT LIKE {P("%" + Esc(v) + "%")} ESCAPE '\\'",
                _ => $"{col} LIKE {P("%" + Esc(v) + "%")} ESCAPE '\\'",
            };
        }
        static long Num(string? v) => double.TryParse(v, NumberStyles.Float, CultureInfo.InvariantCulture, out var d) && Math.Abs(d) < 1e12 ? (long)Math.Round(d) : 0;
        string Ago(string? days) => Clock().AddDays(-Num(days)).ToUniversalTime().ToString("O");
        string Cmp(string col, Rule x) => x.Op switch { "atleast" => $"{col}>={P(Num(x.Value))}", "atmost" => $"{col}<={P(Num(x.Value))}", _ => $"{col}={P(Num(x.Value))}" };
        foreach (var x in c.Items ?? new())
        {
            if (Ops.TryGetValue(x.Field, out var ops) && !ops.Contains(x.Op)) continue;
            string? s = x.Field switch
            {
                // "artist" matches the song artist or the album artist (as 0.8.x did); "album artist" only the album artist
                "artist" => x.Op is "isnot" or "notcontains" ? $"({TextSql("t.artist", x)} AND {TextSql("t.album_artist", x)})" : $"({TextSql("t.artist", x)} OR {TextSql("t.album_artist", x)})",
                "albumartist" => TextSql("t.album_artist", x),
                "album" => TextSql("t.album", x),
                "genre" => TextSql("COALESCE(t.genre,'')", x),
                "folder" => TextSql("t.folder", x),
                "format" => (x.Op == "isnot" ? "NOT " : "") + $"(lower(t.path) LIKE {P("%." + Esc((x.Value ?? "").Trim().TrimStart('.').ToLowerInvariant()))} ESCAPE '\\')",
                "year" => x.Op switch
                {
                    "between" => $"t.year BETWEEN {P(Math.Min(Num(x.Value), Num(x.Value2)))} AND {P(Math.Max(Num(x.Value), Num(x.Value2)))}",
                    "decade" => $"t.year BETWEEN {P(Decade(x.Value) ?? 0)} AND {P((Decade(x.Value) ?? 0) + 9)}",
                    "isnot" => $"COALESCE(t.year,0)<>{P(Num(x.Value))}",
                    _ => Cmp("t.year", x),
                },
                "rating" => x.Op == "unrated" ? "rt.stars IS NULL" : Cmp("COALESCE(rt.stars,0)", x),
                "favorite" => (x.Op == "isnot" ? "NOT " : "") + "EXISTS(SELECT 1 FROM favorite f WHERE f.kind='track' AND f.ref=CAST(t.id AS TEXT))",
                "playcount" => Cmp("COALESCE(s.play_count,0)", x),
                "skipcount" => Cmp("COALESCE(s.skip_count,0)", x),
                "lastplayed" => x.Op switch
                {
                    "never" => "s.last_played_at IS NULL",
                    "ever" => "s.last_played_at IS NOT NULL",
                    "inlast" => $"s.last_played_at>={P(Ago(x.Value))}",
                    _ => $"(s.last_played_at IS NULL OR s.last_played_at<{P(Ago(x.Value))})",
                },
                "added" => x.Op == "inlast" ? $"t.added_at>={P(Ago(x.Value))}" : $"t.added_at<{P(Ago(x.Value))}",
                "length" => x.Op == "longer" ? $"t.duration_ms>{P(Minutes(x.Value) ?? 0)}" : $"t.duration_ms<{P(Minutes(x.Value) ?? 0)}",
                _ => null,
            };
            if (s != null) parts.Add(s);
        }
        var where = "t.missing=0";
        if (parts.Count > 0) where += " AND (" + string.Join(c.Match == "any" ? " OR " : " AND ", parts) + ")";
        else where += " AND 0";      // no usable rule = no songs (never "the whole library")
        return (where, p.ToArray());
    }

    private static string Order(string? sort) => sort switch
    {
        "random" => "random()",
        "mostplayed" => "COALESCE(s.play_count,0) DESC, s.last_played_at DESC, t.id",
        "recent" => "t.added_at DESC, t.id DESC",
        "rating" => "COALESCE(rt.stars,0) DESC, COALESCE(s.play_count,0) DESC, t.id",
        _ => "t.album_artist COLLATE NOCASE, t.album COLLATE NOCASE, t.disc_no, t.track_no",
    };

    /// <summary>The songs now (live: every call reads the library and the stats again). With a limit, the sort picks which songs; the result keeps that order.</summary>
    public List<long> Resolve(Rules r, int limit = MaxLimit)
    {
        var (w, p) = Sql(r); int lim = Math.Clamp(Math.Min(limit, r.Limit ?? MaxLimit), 1, MaxLimit);
        return _db.Query($"SELECT t.id {From} WHERE {w} ORDER BY {Order(r.Limit != null ? r.Sort ?? "random" : r.Sort)} LIMIT {lim}", x => x.GetInt64(0), p);
    }
    public List<long> Resolve(long id) => Get(id) is { } s ? Resolve(s.Rules) : new();

    /// <summary>Live preview for the editor: how many songs match, how many the playlist holds (limit), its length, and the first 6 songs it holds.</summary>
    public object Preview(Rules r)
    {
        var (w, p) = Sql(r); var n = Convert.ToInt32(_db.Scalar($"SELECT COUNT(*) {From} WHERE {w}", p));
        var ids = Resolve(r);
        long dur = 0; var rows = new List<object>(); var sample = new List<string>();
        if (ids.Count > 0)
        {
            var info = new Dictionary<long, (string T, string A, string Al, long D, int St, string? Lp, int Pc)>();
            foreach (var chunk in ids.Chunk(500))
                foreach (var x in _db.Query($"SELECT t.id,t.title,t.artist,t.album,t.duration_ms,COALESCE(rt.stars,0),s.last_played_at,COALESCE(s.play_count,0) {From} WHERE t.id IN ({string.Join(',', chunk)})",
                    q => (q.GetInt64(0), (q.GetString(1), q.GetString(2), q.GetString(3), q.GetInt64(4), q.GetInt32(5), q.IsDBNull(6) ? null : q.GetString(6), q.GetInt32(7)))))
                    info[x.Item1] = x.Item2;
            dur = ids.Sum(i => info.TryGetValue(i, out var v) ? v.D : 0);
            foreach (var i in ids.Take(6)) if (info.TryGetValue(i, out var v)) { rows.Add(new { id = i, title = v.T, artist = v.A, album = v.Al, durationMs = v.D, rating = v.St, lastPlayed = v.Lp, playCount = v.Pc }); sample.Add(v.T + " - " + v.A); }
        }
        return new { count = n, total = ids.Count, durationMs = dur, sample, rows, limit = r.Limit, sort = r.Limit != null ? r.Sort ?? "random" : r.Sort, localOnly = true, notPlayedSkipped = false };
    }

    public (Smart? S, string? Error) Save(long? id, string? name, Rules r)
    {
        name = (name ?? "").Trim(); if (name.Length is 0 or > 80) return (null, "The name must be 1-80 characters.");
        if (Clean(r) is { } err) return (null, err);
        lock (_l)
        {
            var l = All(); var s = id is long i ? l.FirstOrDefault(x => x.Id == i) : null;
            if (id != null && s == null) return (null, "That smart playlist is gone.");
            if (s == null) { s = new Smart { Id = l.Count == 0 ? 1 : l.Max(x => x.Id) + 1 }; l.Add(s); }
            s.Name = name; s.Rules = r; s.UpdatedAt = Clock().ToString("O"); SaveAll(l); return (s, null);
        }
    }
    public bool Delete(long id) { lock (_l) { var l = All(); var n = l.RemoveAll(x => x.Id == id); SaveAll(l); return n > 0; } }
}
