using System.Net.Http.Json;
using System.Text.Json;
using WavWiz.Server.Api;
using WavWiz.Server.Library;
namespace WavWiz.Server.Features;

/// <summary>B6: Radio Browser API search/browse + podcast RSS. Direct stream URLs only (no Spotify/Apple/Pandora/iHeart custom).</summary>
public sealed class RadioFinderService
{
    /// <summary>0.2.0 item 18: built from WavWizInfo.Version (Directory.Build.props), so a version bump updates it with no code edit.</summary>
    public static string UserAgent => $"WavWiz/{WavWiz.Core.WavWizInfo.Version} (home LAN radio finder)";
    private readonly Db _db;
    private readonly HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(12) };
    private static readonly string[] Hosts = { "de1.api.radio-browser.info", "nl1.api.radio-browser.info", "at1.api.radio-browser.info" };
    public RadioFinderService(Db db) { _db = db; _http.DefaultRequestHeaders.UserAgent.ParseAdd(UserAgent); }

    // Bounded in-memory allow-set of favicon URLs this process itself returned from Radio Browser (or stored finder favorites).
    // The /art/remote/{hash} endpoint will only fetch a URL that is still in this set — never one supplied by the client.
    public const int FaviconCap = 4096;
    public static readonly TimeSpan FaviconTtl = TimeSpan.FromHours(2);
    readonly Dictionary<string, (string Url, long At)> _favicons = new(StringComparer.OrdinalIgnoreCase);
    readonly object _faviconLock = new();
    /// <summary>Test hook: when this returns true the favicon URL is admitted without the private-IP DNS check (still http(s) only).</summary>
    public Func<Uri, bool>? AllowRemoteHost { get; set; }

    bool FaviconAllowed(Uri u) => AllowRemoteHost?.Invoke(u) == true || RemoteUrlGuard.IsSafeRemoteUrl(u.AbsoluteUri);

    public static string FaviconHash(string url)
    {
        var u = Uri.TryCreate(url.Trim(), UriKind.Absolute, out var x) ? x.AbsoluteUri : url.Trim();
        return Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(u))).ToLowerInvariant();
    }

    /// <summary>Record a favicon the server is about to return to a client. Returns an opaque hash, or null if the URL is missing or unsafe.</summary>
    public string? RememberFavicon(string? url)
    {
        if (string.IsNullOrWhiteSpace(url) || !Uri.TryCreate(url.Trim(), UriKind.Absolute, out var u) || u.Scheme is not ("http" or "https") || !FaviconAllowed(u)) return null;
        var hash = FaviconHash(u.AbsoluteUri);
        lock (_faviconLock)
        {
            _favicons[hash] = (u.AbsoluteUri, Environment.TickCount64);
            if (_favicons.Count > FaviconCap) PruneFavicons();
        }
        return hash;
    }

    public bool TryFavicon(string? hash, out string url)
    {
        url = "";
        if (string.IsNullOrWhiteSpace(hash)) return false;
        lock (_faviconLock)
        {
            if (!_favicons.TryGetValue(hash, out var e)) return false;
            if (Environment.TickCount64 - e.At > (long)FaviconTtl.TotalMilliseconds) { _favicons.Remove(hash); return false; }
            url = e.Url;
            return true;
        }
    }

    public int FaviconCount { get { lock (_faviconLock) return _favicons.Count; } }

    void PruneFavicons()
    {
        var now = Environment.TickCount64;
        var ttl = (long)FaviconTtl.TotalMilliseconds;
        foreach (var k in _favicons.Where(kv => now - kv.Value.At > ttl).Select(kv => kv.Key).ToList()) _favicons.Remove(k);
        if (_favicons.Count <= FaviconCap) return;
        foreach (var k in _favicons.OrderBy(kv => kv.Value.At).Take(_favicons.Count - FaviconCap).Select(kv => kv.Key).ToList()) _favicons.Remove(k);
    }

    public async Task<object> SearchAsync(string? name, string? tag, string? country, int limit = 40)
    {
        limit = Math.Clamp(limit, 1, 100);
        var q = new List<string> { "hidebroken=true", "order=clickcount", "reverse=true", $"limit={limit}" };
        if (!string.IsNullOrWhiteSpace(name)) q.Add("name=" + Uri.EscapeDataString(name));
        if (!string.IsNullOrWhiteSpace(tag)) q.Add("tag=" + Uri.EscapeDataString(tag));
        if (!string.IsNullOrWhiteSpace(country)) q.Add("countrycode=" + Uri.EscapeDataString(country.Trim().ToUpperInvariant()));
        var path = "/json/stations/search?" + string.Join('&', q);
        var rows = await GetAsync<List<JsonElement>>(path) ?? new();
        return rows.Select(MapStation).ToList();
    }

    public async Task<object> ByTagAsync(string tag, int limit = 40) => await SearchAsync(null, tag, null, limit);
    public async Task<object> CountriesAsync()
    {
        var rows = await GetAsync<List<JsonElement>>("/json/countries") ?? new();
        return rows.Select(r => new { name = r.Str("name"), code = r.Str("iso_3166_1"), count = r.Long("stationcount") }).Where(x => x.code != null).OrderBy(x => x.name).ToList();
    }
    public async Task<object> TagsAsync(int limit = 80)
    {
        var rows = await GetAsync<List<JsonElement>>("/json/tags?order=stationcount&reverse=true&limit=" + Math.Clamp(limit, 1, 200)) ?? new();
        return rows.Select(r => new { name = r.Str("name"), count = r.Long("stationcount") }).Where(x => !string.IsNullOrWhiteSpace(x.name)).ToList();
    }

    public object Favorites() => _db.Query("SELECT stationuuid,name,url,favicon,tags,country,added_at FROM radio_finder_fav ORDER BY name COLLATE NOCASE",
        r =>
        {
            var favicon = r.IsDBNull(3) ? null : r.GetString(3);
            return new { stationuuid = r.GetString(0), name = r.GetString(1), url = r.GetString(2), favicon, faviconArt = RememberFavicon(favicon), tags = r.IsDBNull(4) ? null : r.GetString(4), country = r.IsDBNull(5) ? null : r.GetString(5), addedAt = r.GetString(6) };
        });

    public string? AddFavorite(JsonElement b)
    {
        var uuid = b.Str("stationuuid") ?? b.Str("id") ?? Guid.NewGuid().ToString("N");
        var name = (b.Str("name") ?? "").Trim(); var url = (b.Str("url") ?? b.Str("url_resolved") ?? "").Trim();
        if (name.Length == 0 || !Uri.TryCreate(url, UriKind.Absolute, out var u) || u.Scheme is not ("http" or "https")) return "name and http(s) stream url required";
        _db.Exec("INSERT INTO radio_finder_fav(stationuuid,name,url,favicon,tags,country,added_at) VALUES($i,$n,$u,$f,$t,$c,$a) ON CONFLICT(stationuuid) DO UPDATE SET name=$n,url=$u,favicon=$f,tags=$t,country=$c",
            ("$i", uuid), ("$n", name), ("$u", url), ("$f", b.Str("favicon")), ("$t", b.Str("tags")), ("$c", b.Str("country")), ("$a", DateTimeOffset.UtcNow.ToString("O")));
        return null;
    }
    public void RemoveFavorite(string uuid) => _db.Exec("DELETE FROM radio_finder_fav WHERE stationuuid=$i", ("$i", uuid));

    /// <summary>Add a Radio Browser / finder station into the local radio_station table and return its id. 0.8.2: a new station starts un-favorited (saving is not liking; the heart is the user's own toggle). An already-saved station is returned untouched.</summary>
    public long SaveToLibrary(JsonElement b)
    {
        var name = (b.Str("name") ?? "Station").Trim(); var url = (b.Str("url") ?? b.Str("url_resolved") ?? "").Trim();
        var genre = b.Str("tags") ?? b.Str("genre");
        var logo = b.Str("favicon") ?? b.Str("logo_url") ?? b.Str("logoUrl");
        var existing = _db.Scalar("SELECT id FROM radio_station WHERE url=$u", ("$u", url)) as long?;
        if (existing != null)
        {
            if (!string.IsNullOrWhiteSpace(logo)) _db.Exec("UPDATE radio_station SET logo_url=$l WHERE id=$i AND (logo_url IS NULL OR logo_url='')", ("$l", logo), ("$i", existing.Value));
            return existing.Value;
        }
        return _db.Insert("INSERT INTO radio_station(name,url,genre,favorite,logo_url) VALUES($n,$u,$g,0,$l)", ("$n", name), ("$u", url), ("$g", genre), ("$l", logo));
    }

    public object Podcasts() => _db.Query("SELECT id,title,url,added_at FROM podcast_feed ORDER BY title COLLATE NOCASE",
        r => new { id = r.GetInt64(0), title = r.GetString(1), url = r.GetString(2), addedAt = r.GetString(3) });

    public async Task<(long Id, string? Err)> AddPodcastAsync(string? url)
    {
        url = (url ?? "").Trim(); if (!Uri.TryCreate(url, UriKind.Absolute, out var u) || u.Scheme is not ("http" or "https")) return (0, "podcast RSS url must be http(s)");
        string title = u.Host;
        try
        {
            var xml = await _http.GetStringAsync(u);
            var m = System.Text.RegularExpressions.Regex.Match(xml, @"<title[^>]*>(?:<!\[CDATA\[)?(.*?)(?:\]\]>)?</title>", System.Text.RegularExpressions.RegexOptions.IgnoreCase | System.Text.RegularExpressions.RegexOptions.Singleline);
            if (m.Success) title = System.Net.WebUtility.HtmlDecode(m.Groups[1].Value.Trim());
            if (title.Length > 120) title = title[..120];
        }
        catch (Exception e) { return (0, "could not fetch podcast feed: " + e.Message); }
        var id = _db.Insert("INSERT INTO podcast_feed(title,url,added_at) VALUES($t,$u,$a)", ("$t", title), ("$u", url), ("$a", DateTimeOffset.UtcNow.ToString("O")));
        return (id, null);
    }
    public void RemovePodcast(long id) => _db.Exec("DELETE FROM podcast_feed WHERE id=$i", ("$i", id));

    public async Task<object?> PodcastEpisodesAsync(long id, int limit = 30)
    {
        var url = _db.Scalar("SELECT url FROM podcast_feed WHERE id=$i", ("$i", id)) as string; if (url == null) return null;
        var xml = await _http.GetStringAsync(url);
        var items = System.Text.RegularExpressions.Regex.Matches(xml, @"<item\b[\s\S]*?</item>", System.Text.RegularExpressions.RegexOptions.IgnoreCase);
        var list = new List<object>();
        foreach (System.Text.RegularExpressions.Match it in items)
        {
            if (list.Count >= limit) break;
            var block = it.Value;
            string? T(string tag) { var m = System.Text.RegularExpressions.Regex.Match(block, $@"<{tag}[^>]*>(?:<!\[CDATA\[)?(.*?)(?:\]\]>)?</{tag}>", System.Text.RegularExpressions.RegexOptions.IgnoreCase | System.Text.RegularExpressions.RegexOptions.Singleline); return m.Success ? System.Net.WebUtility.HtmlDecode(m.Groups[1].Value.Trim()) : null; }
            var enc = System.Text.RegularExpressions.Regex.Match(block, @"url=""(https?://[^""]+)""", System.Text.RegularExpressions.RegexOptions.IgnoreCase);
            if (!enc.Success) continue;
            list.Add(new { title = T("title") ?? "Episode", url = enc.Groups[1].Value, pubDate = T("pubDate"), duration = T("itunes:duration") });
        }
        return list;
    }

    private object MapStation(JsonElement r)
    {
        var favicon = r.Str("favicon");
        return new {
            stationuuid = r.Str("stationuuid"), name = r.Str("name"), url = r.Str("url_resolved") ?? r.Str("url"),
            favicon, faviconArt = RememberFavicon(favicon), tags = r.Str("tags"), country = r.Str("country"), countrycode = r.Str("countrycode"),
            bitrate = r.Long("bitrate"), codec = r.Str("codec"), homepage = r.Str("homepage")
        };
    }

    private async Task<T?> GetAsync<T>(string path)
    {
        Exception? last = null;
        foreach (var host in Hosts)
        {
            try
            {
                using var resp = await _http.GetAsync($"https://{host}{path}");
                if (!resp.IsSuccessStatusCode) { last = new Exception($"{host} HTTP {(int)resp.StatusCode}"); continue; }
                return await resp.Content.ReadFromJsonAsync<T>();
            }
            catch (Exception e) { last = e; }
        }
        throw new InvalidOperationException("Radio Browser is unreachable from this PC right now. " + (last?.Message ?? ""));
    }
}
