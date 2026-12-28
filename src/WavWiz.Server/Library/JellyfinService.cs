using System.Globalization;
using System.Net;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using WavWiz.Server.Api;
using WavWiz.Server.Media;
namespace WavWiz.Server.Library;

/// <summary>
/// Jellyfin remote library client (protocol only; no Jellyfin code included).
/// Signs in via POST /Users/AuthenticateByName and stores ONLY the encrypted AccessToken (never the password).
/// Uses the standard Authorization: MediaBrowser header (never deprecated X-Emby-Authorization or ApiKey query).
/// Supports browse, search, cover art, direct streaming (static=true), play reporting, and two-way music favorites sync.
/// </summary>
public sealed partial class JellyfinService : IRemoteLibrary, IDisposable
{
    public const string Key = "admin.jellyfin.servers";
    public const string Scheme = "jellyfin:";
    public string Type => "jellyfin";
    string IRemoteLibrary.Scheme => Scheme;

    /// <summary>Saved server record. Intentionally has NO password field — only TokenSecret (encrypted AccessToken).</summary>
    public sealed record JfSaved(
        string Id,
        string Url,
        string User,
        string UserId,
        string DeviceId,
        string TokenSecret,
        string? Label,
        string? ServerName,
        string? ServerVersion,
        bool ReportPlays,
        bool SyncFavorites,
        DateTimeOffset SavedAt);

    public sealed class JellyfinError : Exception
    {
        public int Code { get; }
        public JellyfinError(int code, string msg) : base(msg) { Code = code; }
    }

    private sealed class ServerState
    {
        public DateTime At;
        public string? Error;
        public bool NeedsSignIn;
    }

    private sealed class ActiveSession
    {
        public required string PlaySessionId;
        public required string ItemId;
        public long LastPositionMs;
        public bool IsPaused;
    }

    private readonly Db _db;
    private readonly ISecretProtector _prot;
    private readonly HttpClient _http;
    private readonly string _cache;
    private readonly string _version;
    private readonly string _installId;
    private readonly Dictionary<string, ServerState> _state = new();
    private readonly Dictionary<string, (DateTime At, List<object> Data)> _artistsCache = new();
    private readonly Dictionary<string, int> _lastAlbumTotal = new();
    private readonly Dictionary<string, DateTime> _lastFavPull = new();
    private readonly Dictionary<string, ActiveSession> _playSessions = new();
    private readonly object _l = new();
    private readonly CancellationTokenSource _bgCts = new();
    private readonly Timer? _favTimer;

    public Action? OnFavoritesChanged { get; set; }
    public Action<string>? OnToast { get; set; }

    public JellyfinService(Db db, string dataDir, ISecretProtector? prot = null, HttpMessageHandler? handler = null, bool enableBackgroundSync = true)
    {
        _db = db;
        _prot = prot ?? SecretProtectors.For(dataDir);
        _http = handler == null ? new HttpClient() : new HttpClient(handler);
        _http.Timeout = TimeSpan.FromSeconds(15);
        _cache = Path.Combine(dataDir, "artcache", "remote");
        try { Directory.CreateDirectory(_cache); } catch { }
        _version = typeof(JellyfinService).Assembly.GetName().Version?.ToString(3) ?? "0.9.4";
        _installId = EnsureInstallId();
        if (enableBackgroundSync)
            _favTimer = new Timer(_ => _ = PullAllFavoritesIfDue(TimeSpan.FromMinutes(15)), null, TimeSpan.FromMinutes(2), TimeSpan.FromMinutes(15));
    }

    public void Dispose()
    {
        try { _favTimer?.Dispose(); } catch { }
        try { _bgCts.Cancel(); _bgCts.Dispose(); } catch { }
        try { _http.Dispose(); } catch { }
    }

    private string EnsureInstallId()
    {
        try
        {
            var id = _db.Setting("server.id");
            if (!string.IsNullOrWhiteSpace(id)) return id!;
            id = Guid.NewGuid().ToString("N")[..12];
            _db.SetSetting("server.id", id);
            return id;
        }
        catch { return "wavwiz"; }
    }

    public bool Available => _prot.Available;
    private List<JfSaved> Load() { try { return _db.Setting(Key) is string j ? JsonSerializer.Deserialize<List<JfSaved>>(j) ?? new() : new(); } catch { return new(); } }
    private void Store(List<JfSaved> l) => _db.SetSetting(Key, JsonSerializer.Serialize(l));
    public JfSaved? Get(string id) => Load().FirstOrDefault(x => x.Id == id);
    public bool Owns(string serverId) => Get(serverId) != null;
    public List<string> Ids() => Load().Select(x => x.Id).Distinct().ToList();
    public int? LastAlbumTotal(string sid) { lock (_l) return _lastAlbumTotal.TryGetValue(sid, out var n) ? n : null; }

    public static string Display(JfSaved s) => string.IsNullOrWhiteSpace(s.Label) ? (!string.IsNullOrWhiteSpace(s.ServerName) ? s.ServerName! : new Uri(s.Url).Host) : s.Label!;

    public Dictionary<string, string> Labels() => Load().GroupBy(x => x.Id).ToDictionary(g => g.Key, g => { try { return Display(g.First()); } catch { return "Jellyfin"; } });

    public static string? ServerIdOf(string? location)
    {
        if (location == null || !location.StartsWith(Scheme, StringComparison.Ordinal)) return null;
        var r = location[Scheme.Length..];
        var i = r.IndexOf(':');
        return i > 0 ? r[..i] : null;
    }

    public static (string ServerId, string ItemId)? ParseLocation(string? location)
    {
        if (location == null || !location.StartsWith(Scheme, StringComparison.Ordinal)) return null;
        var r = location[Scheme.Length..];
        var i = r.IndexOf(':');
        if (i <= 0 || i + 1 >= r.Length) return null;
        return (r[..i], r[(i + 1)..]);
    }

    public static string? NormalizeUrl(string? url)
    {
        if (string.IsNullOrWhiteSpace(url)) return null;
        url = url.Trim();
        if (!url.Contains("://")) url = "http://" + url;
        if (!Uri.TryCreate(url, UriKind.Absolute, out var u) || u.Scheme is not ("http" or "https")) return null;
        return u.GetLeftPart(UriPartial.Path).TrimEnd('/');
    }

    /// <summary>Builds the standard Authorization: MediaBrowser header. Values are URL-encoded inside double quotes.</summary>
    public string AuthHeaderValue(string deviceId, string? token = null)
    {
        static string Q(string v) => "\"" + Uri.EscapeDataString(v) + "\"";
        var sb = new StringBuilder("MediaBrowser ");
        if (!string.IsNullOrEmpty(token)) sb.Append("Token=").Append(Q(token)).Append(", ");
        sb.Append("Client=").Append(Q("WavWiz"))
          .Append(", Device=").Append(Q("WavWiz server"))
          .Append(", DeviceId=").Append(Q(deviceId))
          .Append(", Version=").Append(Q(_version));
        return sb.ToString();
    }

    private string? UnprotectToken(JfSaved s)
    {
        if (string.IsNullOrEmpty(s.TokenSecret)) return null;
        try { return Encoding.UTF8.GetString(_prot.Unprotect(Convert.FromBase64String(s.TokenSecret))); }
        catch { return null; }
    }

    private void Mark(string id, string? err, bool? needsSignIn = null)
    {
        lock (_l)
        {
            if (!_state.TryGetValue(id, out var st)) _state[id] = st = new ServerState();
            st.At = DateTime.UtcNow;
            st.Error = err;
            if (needsSignIn.HasValue) st.NeedsSignIn = needsSignIn.Value;
        }
    }

    public bool IsOfflineOrNeedsSignIn(string id, out string? reason)
    {
        var s = Get(id);
        if (s == null) { reason = "That remote library was removed."; return true; }
        lock (_l)
        {
            if (_state.TryGetValue(id, out var st))
            {
                if (st.NeedsSignIn) { reason = $"Sign in to {Display(s)} again."; return true; }
                if (st.Error != null) { reason = $"{Display(s)} is offline."; return true; }
            }
        }
        reason = null;
        return false;
    }

    public List<object> List()
    {
        var l = Load();
        lock (_l)
        {
            return l.Select(c =>
            {
                var has = _state.TryGetValue(c.Id, out var st);
                var needsSignin = has && st!.NeedsSignIn;
                return (object)new
                {
                    id = c.Id,
                    type = "jellyfin",
                    url = c.Url,
                    user = c.User,
                    label = Display(c),
                    serverName = c.ServerName,
                    serverVersion = c.ServerVersion,
                    reportPlays = c.ReportPlays,
                    syncFavorites = c.SyncFavorites,
                    savedAt = c.SavedAt,
                    online = has && st!.Error == null && !needsSignin,
                    checkedAt = has ? st!.At : (DateTime?)null,
                    lastError = has ? st!.Error : null,
                    auth = needsSignin ? "signin" : "ok"
                };
            }).ToList();
        }
    }

    // ---- HTTP helpers ----
    private async Task<(HttpStatusCode Status, string Body)> SendRaw(HttpMethod method, string url, string deviceId, string? token, object? jsonBody, CancellationToken ct)
    {
        using var req = new HttpRequestMessage(method, url);
        req.Headers.TryAddWithoutValidation("Authorization", AuthHeaderValue(deviceId, token));
        req.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
        if (jsonBody != null)
            req.Content = new StringContent(JsonSerializer.Serialize(jsonBody), Encoding.UTF8, "application/json");
        using var resp = await _http.SendAsync(req, ct);
        var body = await resp.Content.ReadAsStringAsync(ct);
        return (resp.StatusCode, body);
    }

    private async Task<JsonElement> CallJson(JfSaved s, HttpMethod method, string pathAndQuery, object? jsonBody = null, CancellationToken ct = default)
    {
        var token = UnprotectToken(s);
        if (string.IsNullOrEmpty(token))
        {
            Mark(s.Id, "Sign in again.", needsSignIn: true);
            throw new JellyfinError(401, $"Sign in to {Display(s)} again.");
        }
        try
        {
            var (status, body) = await SendRaw(method, s.Url + pathAndQuery, s.DeviceId, token, jsonBody, ct);
            if (status == HttpStatusCode.Unauthorized)
            {
                Mark(s.Id, "Sign in again.", needsSignIn: true);
                throw new JellyfinError(401, $"Sign in to {Display(s)} again.");
            }
            if ((int)status < 200 || (int)status >= 300)
            {
                var msg = $"Jellyfin answered HTTP {(int)status}.";
                if ((int)status >= 500) Mark(s.Id, msg);
                throw new JellyfinError(-(int)status, msg);
            }
            Mark(s.Id, null, needsSignIn: false);
            if (string.IsNullOrWhiteSpace(body)) return default;
            using var doc = JsonDocument.Parse(body);
            return doc.RootElement.Clone();
        }
        catch (JellyfinError) { throw; }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException && !ct.IsCancellationRequested)
        {
            var m = "Could not reach " + Display(s) + ". Is it on?";
            Mark(s.Id, m);
            throw new JellyfinError(-1, m);
        }
    }

    private async Task<bool> CallNoContent(JfSaved s, HttpMethod method, string pathAndQuery, object? jsonBody = null, CancellationToken ct = default)
    {
        var token = UnprotectToken(s);
        if (string.IsNullOrEmpty(token)) { Mark(s.Id, "Sign in again.", needsSignIn: true); return false; }
        try
        {
            var (status, _) = await SendRaw(method, s.Url + pathAndQuery, s.DeviceId, token, jsonBody, ct);
            if (status == HttpStatusCode.Unauthorized) { Mark(s.Id, "Sign in again.", needsSignIn: true); return false; }
            if ((int)status >= 200 && (int)status < 300) { Mark(s.Id, null, needsSignIn: false); return true; }
            return false;
        }
        catch { return false; }
    }

    // ---- Connect / Auth / Options ----
    public async Task<string?> Save(string url, string user, string password, string? label, string? id = null)
    {
        var u = NormalizeUrl(url);
        if (u == null) return "Enter the server address, e.g. http://192.168.1.20:8096.";
        if (string.IsNullOrWhiteSpace(user)) return "Enter the user name.";
        if (string.IsNullOrEmpty(password)) return "Enter the password.";
        if (!Available) return "Encrypted credential storage is not available on this server.";

        // 1. Probe System/Info/Public to verify this is a Jellyfin server
        string? serverName = null, serverVersion = null;
        try
        {
            using var resp = await _http.GetAsync(u + "/System/Info/Public");
            if (!resp.IsSuccessStatusCode)
                return $"That address answered HTTP {(int)resp.StatusCode}. Check the Jellyfin address (usually http://NAS:8096).";
            var probeBody = await resp.Content.ReadAsStringAsync();
            using var doc = JsonDocument.Parse(probeBody);
            var root = doc.RootElement;
            serverName = StrProp(root, "ServerName");
            serverVersion = StrProp(root, "Version");
            var prod = StrProp(root, "ProductName");
            if (string.IsNullOrWhiteSpace(serverName) && string.IsNullOrWhiteSpace(serverVersion) && string.IsNullOrWhiteSpace(prod))
                return "That address did not answer like a Jellyfin server.";
        }
        catch (HttpRequestException) { return "Could not reach that Jellyfin address. Check the host and port (usually 8096)."; }
        catch (TaskCanceledException) { return "Timed out waiting for Jellyfin. Is the server on?"; }
        catch (JsonException) { return "That address did not answer like a Jellyfin server."; }

        var list = Load();
        var existing = id != null ? list.FirstOrDefault(x => x.Id == id) : null;
        var sid = existing?.Id ?? (string.IsNullOrWhiteSpace(id) ? Guid.NewGuid().ToString("N")[..8] : id!);
        var deviceId = existing?.DeviceId ?? $"wavwiz-{_installId}-{sid}";

        // 2. AuthenticateByName (password used ONLY for this request, never persisted)
        string accessToken, userId, resolvedUser;
        try
        {
            var (status, body) = await SendRaw(HttpMethod.Post, u + "/Users/AuthenticateByName", deviceId, null, new { Username = user.Trim(), Pw = password }, default);
            if (status == HttpStatusCode.Unauthorized || status == HttpStatusCode.Forbidden)
                return "The user name or password was not accepted by Jellyfin.";
            if ((int)status < 200 || (int)status >= 300)
                return $"Jellyfin sign-in failed (HTTP {(int)status}).";
            using var doc = JsonDocument.Parse(body);
            var root = doc.RootElement;
            accessToken = StrProp(root, "AccessToken") ?? "";
            var usr = root.TryGetProperty("User", out var ue) && ue.ValueKind == JsonValueKind.Object ? ue : default;
            userId = usr.ValueKind == JsonValueKind.Object ? (StrProp(usr, "Id") ?? "") : "";
            resolvedUser = usr.ValueKind == JsonValueKind.Object ? (StrProp(usr, "Name") ?? user.Trim()) : user.Trim();
            if (string.IsNullOrWhiteSpace(accessToken) || string.IsNullOrWhiteSpace(userId))
                return "Jellyfin did not return a sign-in token.";
        }
        catch (HttpRequestException) { return "Could not reach Jellyfin to sign in."; }
        catch (TaskCanceledException) { return "Timed out signing in to Jellyfin."; }
        catch (JsonException) { return "Jellyfin returned an unexpected sign-in response."; }

        // 3. Encrypt ONLY the AccessToken. Password is discarded here.
        var tokenSecret = Convert.ToBase64String(_prot.Protect(Encoding.UTF8.GetBytes(accessToken)));
        var rec = new JfSaved(
            Id: sid,
            Url: u,
            User: resolvedUser,
            UserId: userId,
            DeviceId: deviceId,
            TokenSecret: tokenSecret,
            Label: string.IsNullOrWhiteSpace(label) ? existing?.Label : label!.Trim(),
            ServerName: serverName ?? existing?.ServerName,
            ServerVersion: serverVersion ?? existing?.ServerVersion,
            ReportPlays: existing?.ReportPlays ?? true,
            SyncFavorites: existing?.SyncFavorites ?? true,
            SavedAt: DateTimeOffset.UtcNow);

        list.RemoveAll(x => x.Id == sid);
        list.Add(rec);
        Store(list);
        Mark(sid, null, needsSignIn: false);
        lock (_l) _artistsCache.Remove(sid);

        if (rec.SyncFavorites) _ = Task.Run(() => PullFavorites(sid, force: true));
        return null;
    }

    /// <summary>Re-authenticates an existing Jellyfin server (keeping the same server id, options, queues, and playlists).</summary>
    public async Task<string?> SignIn(string id, string password)
    {
        var s = Get(id);
        if (s == null) return "That remote library was removed.";
        if (string.IsNullOrEmpty(password)) return "Enter the password.";
        return await Save(s.Url, s.User, password, s.Label, s.Id);
    }

    /// <summary>Updates per-server switches (Report plays to Jellyfin / Sync favorites).</summary>
    public string? SetOptions(string id, bool? reportPlays, bool? syncFavorites)
    {
        var list = Load();
        var i = list.FindIndex(x => x.Id == id);
        if (i < 0) return "That remote library was removed.";
        var cur = list[i];
        bool turnSyncOn = !cur.SyncFavorites && syncFavorites == true;
        list[i] = cur with
        {
            ReportPlays = reportPlays ?? cur.ReportPlays,
            SyncFavorites = syncFavorites ?? cur.SyncFavorites
        };
        Store(list);
        if (turnSyncOn) _ = Task.Run(() => PullFavorites(id, force: true));
        return null;
    }

    public bool Remove(string id)
    {
        var list = Load();
        var target = list.FirstOrDefault(x => x.Id == id);
        if (target == null) return false;
        list.RemoveAll(x => x.Id == id);
        Store(list);
        lock (_l) { _state.Remove(id); _artistsCache.Remove(id); _lastAlbumTotal.Remove(id); _lastFavPull.Remove(id); _playSessions.Remove(id); }

        // Best-effort sign out on Jellyfin so WavWiz doesn't linger in Jellyfin's Devices list
        var tok = UnprotectToken(target);
        if (!string.IsNullOrEmpty(tok))
        {
            _ = Task.Run(async () =>
            {
                try
                {
                    using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(4));
                    await SendRaw(HttpMethod.Post, target.Url + "/Sessions/Logout", target.DeviceId, tok, null, cts.Token);
                }
                catch { }
            });
        }

        try
        {
            _db.Exec("DELETE FROM remote_favorite WHERE server_id=$s", ("$s", id));
            _db.Exec("DELETE FROM favorite WHERE kind='remote' AND ref LIKE $p", ("$p", Scheme + id + ":%"));
        }
        catch { }
        return true;
    }

    public async Task<string?> Test(string id)
    {
        var s = Get(id);
        if (s == null) return "That remote library was removed.";
        try
        {
            await CallJson(s, HttpMethod.Get, "/Users/Me");
            // Also refresh public info (version/serverName) best-effort
            try
            {
                using var resp = await _http.GetAsync(s.Url + "/System/Info/Public");
                if (resp.IsSuccessStatusCode)
                {
                    using var doc = JsonDocument.Parse(await resp.Content.ReadAsStringAsync());
                    var sn = StrProp(doc.RootElement, "ServerName");
                    var sv = StrProp(doc.RootElement, "Version");
                    if (sn != s.ServerName || sv != s.ServerVersion)
                    {
                        var list = Load();
                        var idx = list.FindIndex(x => x.Id == id);
                        if (idx >= 0) { list[idx] = list[idx] with { ServerName = sn ?? list[idx].ServerName, ServerVersion = sv ?? list[idx].ServerVersion }; Store(list); }
                    }
                }
            }
            catch { }
            if (s.SyncFavorites) _ = Task.Run(() => PullFavorites(id, force: true));
            return null;
        }
        catch (JellyfinError e) { return e.Message; }
    }

    // ---- Field mapping helpers ----
    private static string? StrProp(JsonElement e, string name) =>
        e.ValueKind == JsonValueKind.Object && e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
    private static int? IntProp(JsonElement e, string name) =>
        e.ValueKind == JsonValueKind.Object && e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.Number && v.TryGetInt32(out var i) ? i : null;
    private static long? LongProp(JsonElement e, string name) =>
        e.ValueKind == JsonValueKind.Object && e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.Number && v.TryGetInt64(out var i) ? i : null;

    private static string ArtistOf(JsonElement e)
    {
        if (e.ValueKind == JsonValueKind.Object && e.TryGetProperty("Artists", out var arr) && arr.ValueKind == JsonValueKind.Array)
        {
            var names = arr.EnumerateArray().Where(x => x.ValueKind == JsonValueKind.String).Select(x => x.GetString()!).Where(x => !string.IsNullOrWhiteSpace(x)).ToList();
            if (names.Count > 0) return string.Join(", ", names);
        }
        return StrProp(e, "AlbumArtist") ?? "";
    }

    private static string? FirstGenre(JsonElement e)
    {
        if (e.ValueKind == JsonValueKind.Object && e.TryGetProperty("Genres", out var arr) && arr.ValueKind == JsonValueKind.Array)
            foreach (var x in arr.EnumerateArray())
                if (x.ValueKind == JsonValueKind.String && !string.IsNullOrWhiteSpace(x.GetString())) return x.GetString();
        return null;
    }

    private static long DurationMsOf(JsonElement e) => (LongProp(e, "RunTimeTicks") ?? 0) / 10_000;

    private static bool IsFavOf(JsonElement e) =>
        e.ValueKind == JsonValueKind.Object && e.TryGetProperty("UserData", out var ud) && ud.ValueKind == JsonValueKind.Object
        && ud.TryGetProperty("IsFavorite", out var f) && f.ValueKind == JsonValueKind.True;

    private static string? PrimaryTag(JsonElement e)
    {
        if (e.ValueKind == JsonValueKind.Object && e.TryGetProperty("ImageTags", out var tags) && tags.ValueKind == JsonValueKind.Object)
            return StrProp(tags, "Primary");
        return null;
    }

    private static string? CoverKeyForSong(JsonElement e)
    {
        var id = StrProp(e, "Id");
        var tag = PrimaryTag(e);
        if (!string.IsNullOrEmpty(id) && !string.IsNullOrEmpty(tag)) return $"{id}~{tag}";
        var albId = StrProp(e, "AlbumId");
        var albTag = StrProp(e, "AlbumPrimaryImageTag");
        if (!string.IsNullOrEmpty(albId)) return string.IsNullOrEmpty(albTag) ? albId : $"{albId}~{albTag}";
        return id;
    }

    private static string? CoverKeyForItem(JsonElement e)
    {
        var id = StrProp(e, "Id");
        if (string.IsNullOrEmpty(id)) return null;
        var tag = PrimaryTag(e);
        return string.IsNullOrEmpty(tag) ? id : $"{id}~{tag}";
    }

    private static string? ArtUrlOf(string sid, string? coverKey) =>
        string.IsNullOrEmpty(coverKey) ? null : $"/api/v1/remote/{Uri.EscapeDataString(sid)}/art/{Uri.EscapeDataString(coverKey)}";

    private static object MapAlbum(string sid, JsonElement a)
    {
        var id = StrProp(a, "Id") ?? "";
        var cover = CoverKeyForItem(a);
        return new
        {
            id,
            album = StrProp(a, "Name") ?? "",
            artist = StrProp(a, "AlbumArtist") ?? ArtistOf(a),
            year = IntProp(a, "ProductionYear"),
            tracks = IntProp(a, "ChildCount") ?? IntProp(a, "SongCount") ?? 0,
            durationMs = DurationMsOf(a),
            coverArt = cover,
            artUrl = ArtUrlOf(sid, cover),
            isFavorite = IsFavOf(a)
        };
    }

    private static object MapSong(string sid, JsonElement x)
    {
        var id = StrProp(x, "Id") ?? "";
        var cover = CoverKeyForSong(x);
        return new
        {
            id,
            title = StrProp(x, "Name") ?? "",
            artist = ArtistOf(x),
            album = StrProp(x, "Album") ?? "",
            trackNo = IntProp(x, "IndexNumber"),
            discNo = IntProp(x, "ParentIndexNumber"),
            year = IntProp(x, "ProductionYear"),
            genre = FirstGenre(x),
            durationMs = DurationMsOf(x),
            coverArt = cover,
            artUrl = ArtUrlOf(sid, cover),
            isFavorite = IsFavOf(x)
        };
    }

    public static QueueItem Item(string sid, string songId, string title, string artist, string album, long durationMs, string? coverArt, int? trackNo = null, int? year = null, string? genre = null) =>
        new(0, "remote", $"{Scheme}{sid}:{songId}", title, artist, album, durationMs, null, genre, year, ArtUrlOf(sid, coverArt), trackNo);

    public QueueItem MakeItem(string sid, string songId, string title, string artist, string album, long durationMs, string? coverArt, int? trackNo = null, int? year = null, string? genre = null) =>
        Item(sid, songId, title, artist, album, durationMs, coverArt, trackNo, year, genre);

    private QueueItem SongToQueue(string sid, JsonElement x) =>
        Item(sid, StrProp(x, "Id") ?? "", StrProp(x, "Name") ?? "", ArtistOf(x), StrProp(x, "Album") ?? "", DurationMsOf(x), CoverKeyForSong(x), IntProp(x, "IndexNumber"), IntProp(x, "ProductionYear"), FirstGenre(x));

    // ---- Browse & Search ----
    public async Task<object> Artists(string sid, CancellationToken ct = default)
    {
        var s = Get(sid) ?? throw new JellyfinError(70, "That remote library was removed.");
        lock (_l)
        {
            if (_artistsCache.TryGetValue(sid, out var cached) && (DateTime.UtcNow - cached.At) < TimeSpan.FromMinutes(5))
                return cached.Data;
        }
        var outList = new List<object>();
        int start = 0;
        const int pageSize = 500;
        const int maxCap = 20000;
        while (start < maxCap)
        {
            var r = await CallJson(s, HttpMethod.Get,
                $"/Artists/AlbumArtists?userId={Uri.EscapeDataString(s.UserId)}&sortBy=SortName&sortOrder=Ascending&startIndex={start}&limit={pageSize}&enableImages=true&enableTotalRecordCount=true&fields=SortName",
                ct: ct);
            if (!r.TryGetProperty("Items", out var items) || items.ValueKind != JsonValueKind.Array) break;
            int got = 0;
            foreach (var a in items.EnumerateArray())
            {
                got++;
                var id = StrProp(a, "Id") ?? "";
                var cover = CoverKeyForItem(a);
                outList.Add(new
                {
                    id,
                    name = StrProp(a, "Name") ?? "",
                    albums = IntProp(a, "AlbumCount") ?? 0,
                    artUrl = ArtUrlOf(sid, cover)
                });
            }
            var total = IntProp(r, "TotalRecordCount") ?? (start + got);
            start += got;
            if (got < pageSize || start >= total) break;
        }
        lock (_l) _artistsCache[sid] = (DateTime.UtcNow, outList);
        return outList;
    }

    public async Task<object> ArtistAlbums(string sid, string artistId, CancellationToken ct = default)
    {
        var s = Get(sid) ?? throw new JellyfinError(70, "That remote library was removed.");
        var r = await CallJson(s, HttpMethod.Get,
            $"/Items?userId={Uri.EscapeDataString(s.UserId)}&includeItemTypes=MusicAlbum&recursive=true&albumArtistIds={Uri.EscapeDataString(artistId)}&sortBy=ProductionYear,SortName&sortOrder=Descending&fields=Genres,SortName&enableUserData=true",
            ct: ct);
        return r.TryGetProperty("Items", out var items) && items.ValueKind == JsonValueKind.Array
            ? items.EnumerateArray().Select(a => MapAlbum(sid, a)).ToList()
            : new List<object>();
    }

    public async Task<object> Albums(string sid, string type = "alphabeticalByName", int size = 200, int offset = 0, CancellationToken ct = default)
    {
        var s = Get(sid) ?? throw new JellyfinError(70, "That remote library was removed.");
        size = Math.Clamp(size, 1, 500);
        offset = Math.Max(0, offset);
        var sortQ = type switch
        {
            "newest" => "sortBy=DateCreated&sortOrder=Descending",
            "alphabeticalByArtist" => "sortBy=AlbumArtist,SortName&sortOrder=Ascending",
            "frequent" => "sortBy=PlayCount&sortOrder=Descending",
            "recent" => "sortBy=DatePlayed&sortOrder=Descending",
            "random" => "sortBy=Random",
            "starred" => "isFavorite=true&sortBy=SortName&sortOrder=Ascending",
            _ => "sortBy=SortName&sortOrder=Ascending"
        };
        var r = await CallJson(s, HttpMethod.Get,
            $"/Items?userId={Uri.EscapeDataString(s.UserId)}&includeItemTypes=MusicAlbum&recursive=true&startIndex={offset}&limit={size}&{sortQ}&fields=Genres,SortName&enableTotalRecordCount=true&enableUserData=true",
            ct: ct);
        if (IntProp(r, "TotalRecordCount") is int total) lock (_l) _lastAlbumTotal[sid] = total;
        return r.TryGetProperty("Items", out var items) && items.ValueKind == JsonValueKind.Array
            ? items.EnumerateArray().Select(a => MapAlbum(sid, a)).ToList()
            : new List<object>();
    }

    public async Task<object> Album(string sid, string albumId, CancellationToken ct = default)
    {
        var s = Get(sid) ?? throw new JellyfinError(70, "That remote library was removed.");
        var albTask = CallJson(s, HttpMethod.Get, $"/Items/{Uri.EscapeDataString(albumId)}?userId={Uri.EscapeDataString(s.UserId)}&fields=Genres,SortName&enableUserData=true", ct: ct);
        var songsTask = CallJson(s, HttpMethod.Get,
            $"/Items?userId={Uri.EscapeDataString(s.UserId)}&parentId={Uri.EscapeDataString(albumId)}&includeItemTypes=Audio&sortBy=ParentIndexNumber,IndexNumber,SortName&fields=Genres,ProviderIds,MediaSources,SortName&enableUserData=true",
            ct: ct);
        await Task.WhenAll(albTask, songsTask);
        var a = albTask.Result;
        var sr = songsTask.Result;
        var songs = sr.TryGetProperty("Items", out var items) && items.ValueKind == JsonValueKind.Array
            ? items.EnumerateArray().Select(x => MapSong(sid, x)).ToList()
            : new List<object>();
        return new { album = MapAlbum(sid, a), songs };
    }

    public async Task<object> Search(string sid, string query, CancellationToken ct = default)
    {
        var s = Get(sid) ?? throw new JellyfinError(70, "That remote library was removed.");
        var q = Uri.EscapeDataString(query ?? "");
        var uid = Uri.EscapeDataString(s.UserId);
        var arT = CallJson(s, HttpMethod.Get, $"/Artists?userId={uid}&searchTerm={q}&limit=12&enableImages=true", ct: ct);
        var alT = CallJson(s, HttpMethod.Get, $"/Items?userId={uid}&recursive=true&includeItemTypes=MusicAlbum&searchTerm={q}&limit=20&fields=Genres,SortName&enableUserData=true", ct: ct);
        var sgT = CallJson(s, HttpMethod.Get, $"/Items?userId={uid}&recursive=true&includeItemTypes=Audio&searchTerm={q}&limit=50&fields=Genres,ProviderIds,MediaSources,SortName&enableUserData=true", ct: ct);
        await Task.WhenAll(arT, alT, sgT);

        var artists = arT.Result.TryGetProperty("Items", out var a1) && a1.ValueKind == JsonValueKind.Array
            ? a1.EnumerateArray().Select(a => new { id = StrProp(a, "Id") ?? "", name = StrProp(a, "Name") ?? "", albums = IntProp(a, "AlbumCount") ?? 0, artUrl = ArtUrlOf(sid, CoverKeyForItem(a)) }).ToList()
            : new();
        var albums = alT.Result.TryGetProperty("Items", out var a2) && a2.ValueKind == JsonValueKind.Array
            ? a2.EnumerateArray().Select(a => MapAlbum(sid, a)).ToList()
            : new();
        var songs = sgT.Result.TryGetProperty("Items", out var a3) && a3.ValueKind == JsonValueKind.Array
            ? a3.EnumerateArray().Select(x => MapSong(sid, x)).ToList()
            : new();
        return new { artists, albums, tracks = songs };
    }

    public async Task<List<QueueItem>> SearchSongItems(string sid, string query, int count = 30, CancellationToken ct = default)
    {
        var s = Get(sid) ?? throw new JellyfinError(70, "That remote library was removed.");
        var r = await CallJson(s, HttpMethod.Get,
            $"/Items?userId={Uri.EscapeDataString(s.UserId)}&recursive=true&includeItemTypes=Audio&searchTerm={Uri.EscapeDataString(query ?? "")}&limit={Math.Clamp(count, 1, 100)}&fields=Genres,ProviderIds,MediaSources,SortName",
            ct: ct);
        return r.TryGetProperty("Items", out var items) && items.ValueKind == JsonValueKind.Array
            ? items.EnumerateArray().Select(x => SongToQueue(sid, x)).ToList()
            : new();
    }

    public async Task<QueueItem?> SongItem(string sid, string songId, CancellationToken ct = default)
    {
        var s = Get(sid);
        if (s == null) return null;
        var r = await CallJson(s, HttpMethod.Get,
            $"/Items?userId={Uri.EscapeDataString(s.UserId)}&ids={Uri.EscapeDataString(songId)}&fields=Genres,ProviderIds,MediaSources,SortName",
            ct: ct);
        if (r.TryGetProperty("Items", out var items) && items.ValueKind == JsonValueKind.Array)
            foreach (var x in items.EnumerateArray())
                return SongToQueue(sid, x);
        return null;
    }

    public async Task<List<QueueItem>> AlbumItems(string sid, string albumId, CancellationToken ct = default)
    {
        var s = Get(sid) ?? throw new JellyfinError(70, "That remote library was removed.");
        var r = await CallJson(s, HttpMethod.Get,
            $"/Items?userId={Uri.EscapeDataString(s.UserId)}&parentId={Uri.EscapeDataString(albumId)}&includeItemTypes=Audio&sortBy=ParentIndexNumber,IndexNumber,SortName&fields=Genres,ProviderIds,MediaSources,SortName",
            ct: ct);
        return r.TryGetProperty("Items", out var items) && items.ValueKind == JsonValueKind.Array
            ? items.EnumerateArray().Select(x => SongToQueue(sid, x)).ToList()
            : new();
    }

    public async Task<List<QueueItem>> ArtistItems(string sid, string artistId, CancellationToken ct = default)
    {
        var s = Get(sid) ?? throw new JellyfinError(70, "That remote library was removed.");
        var r = await CallJson(s, HttpMethod.Get,
            $"/Items?userId={Uri.EscapeDataString(s.UserId)}&includeItemTypes=MusicAlbum&recursive=true&albumArtistIds={Uri.EscapeDataString(artistId)}&sortBy=ProductionYear,SortName&sortOrder=Ascending",
            ct: ct);
        var outList = new List<QueueItem>();
        if (r.TryGetProperty("Items", out var items) && items.ValueKind == JsonValueKind.Array)
            foreach (var a in items.EnumerateArray())
                if (StrProp(a, "Id") is { Length: > 0 } aid)
                    outList.AddRange(await AlbumItems(sid, aid, ct));
        return outList;
    }

    // ---- Playlists (backend only; UI awaits mockups) ----
    public async Task<object> Playlists(string sid, CancellationToken ct = default)
    {
        var s = Get(sid) ?? throw new JellyfinError(70, "That remote library was removed.");
        var r = await CallJson(s, HttpMethod.Get,
            $"/Items?userId={Uri.EscapeDataString(s.UserId)}&includeItemTypes=Playlist&recursive=true&mediaTypes=Audio&sortBy=SortName&sortOrder=Ascending",
            ct: ct);
        return r.TryGetProperty("Items", out var items) && items.ValueKind == JsonValueKind.Array
            ? items.EnumerateArray().Select(p =>
            {
                var id = StrProp(p, "Id") ?? "";
                var cover = CoverKeyForItem(p);
                return (object)new
                {
                    id,
                    name = StrProp(p, "Name") ?? "",
                    tracks = IntProp(p, "ChildCount") ?? 0,
                    durationMs = DurationMsOf(p),
                    coverArt = cover,
                    artUrl = ArtUrlOf(sid, cover)
                };
            }).ToList()
            : new List<object>();
    }

    public async Task<object> Playlist(string sid, string playlistId, CancellationToken ct = default)
    {
        var s = Get(sid) ?? throw new JellyfinError(70, "That remote library was removed.");
        var infoT = CallJson(s, HttpMethod.Get, $"/Playlists/{Uri.EscapeDataString(playlistId)}", ct: ct);
        var itemsT = CallJson(s, HttpMethod.Get,
            $"/Playlists/{Uri.EscapeDataString(playlistId)}/Items?userId={Uri.EscapeDataString(s.UserId)}&fields=Genres,ProviderIds,MediaSources,SortName&enableUserData=true",
            ct: ct);
        await Task.WhenAll(infoT, itemsT);
        var info = infoT.Result;
        var items = itemsT.Result.TryGetProperty("Items", out var arr) && arr.ValueKind == JsonValueKind.Array
            ? arr.EnumerateArray().Select(x => MapSong(sid, x)).ToList()
            : new List<object>();
        return new
        {
            id = playlistId,
            name = StrProp(info, "Name") ?? "",
            tracks = items.Count,
            songs = items
        };
    }

    // ---- Cover art (disk-cached) ----
    public async Task<byte[]?> Cover(string sid, string coverId, int size = 384, CancellationToken ct = default)
    {
        if (string.IsNullOrEmpty(coverId)) return null;
        size = ArtService.Sizes.FirstOrDefault(x => x >= size, ArtService.Sizes[^1]);
        var hash = SubsonicService.Md5Hex(coverId)[..16];
        var file = Path.Combine(_cache, $"{sid}_{hash}_{size}.img");
        if (File.Exists(file))
        {
            try { return await File.ReadAllBytesAsync(file, ct); } catch { }
        }
        var s = Get(sid);
        if (s == null) return null;
        var tok = UnprotectToken(s);
        var tilde = coverId.IndexOf('~');
        var itemId = tilde > 0 ? coverId[..tilde] : coverId;
        var tag = tilde > 0 && tilde + 1 < coverId.Length ? coverId[(tilde + 1)..] : null;
        var q = $"/Items/{Uri.EscapeDataString(itemId)}/Images/Primary?maxWidth={size}&quality=90&format=Jpg" + (string.IsNullOrEmpty(tag) ? "" : "&tag=" + Uri.EscapeDataString(tag));
        try
        {
            using var req = new HttpRequestMessage(HttpMethod.Get, s.Url + q);
            if (!string.IsNullOrEmpty(tok))
                req.Headers.TryAddWithoutValidation("Authorization", AuthHeaderValue(s.DeviceId, tok));
            using var resp = await _http.SendAsync(req, ct);
            if (!resp.IsSuccessStatusCode) return null;
            var mime = resp.Content.Headers.ContentType?.MediaType ?? "";
            if (!mime.StartsWith("image/", StringComparison.OrdinalIgnoreCase)) return null;
            var bytes = await resp.Content.ReadAsByteArrayAsync(ct);
            if (bytes.Length == 0 || bytes.Length > 4 * 1024 * 1024) return null;
            try { await File.WriteAllBytesAsync(file, bytes, ct); } catch { }
            return bytes;
        }
        catch { return null; }
    }

    // ---- Direct Streaming ----
    public RemoteStream? Stream(string location)
    {
        var parsed = ParseLocation(location);
        if (parsed == null) return null;
        var (sid, itemId) = parsed.Value;
        var s = Get(sid);
        if (s == null) return null;
        lock (_l) { if (_state.TryGetValue(sid, out var st) && st.NeedsSignIn) return null; }
        var tok = UnprotectToken(s);
        if (string.IsNullOrEmpty(tok)) return null;
        var url = $"{s.Url}/Audio/{Uri.EscapeDataString(itemId)}/stream?static=true&mediaSourceId={Uri.EscapeDataString(itemId)}&deviceId={Uri.EscapeDataString(s.DeviceId)}";
        var headers = new Dictionary<string, string> { ["Authorization"] = AuthHeaderValue(s.DeviceId, tok) };
        return new RemoteStream(url, headers);
    }

    public string? StreamUrl(string location) => Stream(location)?.Url;

    public string? StreamFailureReason(string location)
    {
        var parsed = ParseLocation(location);
        if (parsed == null) return null;
        var s = Get(parsed.Value.ServerId);
        if (s == null) return "That remote library was removed.";
        lock (_l)
        {
            if (_state.TryGetValue(s.Id, out var st))
            {
                if (st.NeedsSignIn) return $"Sign in to {Display(s)} again.";
                if (st.Error != null) return $"{Display(s)} is offline.";
            }
        }
        if (string.IsNullOrEmpty(UnprotectToken(s))) return $"Sign in to {Display(s)} again.";
        return null;
    }

    // ---- Play Reporting (Sessions/Playing, /Progress, /Stopped) ----
    public async Task ReportPlayStart(string location, long positionMs, bool isPaused, bool isMuted, int? volumeLevel, string repeatMode, CancellationToken ct = default)
    {
        var parsed = ParseLocation(location);
        if (parsed == null) return;
        var (sid, itemId) = parsed.Value;
        var s = Get(sid);
        if (s == null || !s.ReportPlays) return;

        // One active play session per server: stop previous session first if different
        ActiveSession? prev = null;
        var sessionId = Guid.NewGuid().ToString("N");
        lock (_l)
        {
            if (_playSessions.TryGetValue(sid, out var cur)) prev = cur;
            _playSessions[sid] = new ActiveSession { PlaySessionId = sessionId, ItemId = itemId, LastPositionMs = positionMs, IsPaused = isPaused };
        }
        if (prev != null)
            await SendStopped(s, prev.ItemId, prev.PlaySessionId, prev.LastPositionMs, "Audio", ct);

        var body = new Dictionary<string, object?>
        {
            ["ItemId"] = itemId,
            ["MediaSourceId"] = itemId,
            ["PlaySessionId"] = sessionId,
            ["PlayMethod"] = "DirectStream",
            ["CanSeek"] = true,
            ["PositionTicks"] = Math.Max(0, positionMs) * 10_000L,
            ["IsPaused"] = isPaused,
            ["IsMuted"] = isMuted,
            ["RepeatMode"] = MapRepeat(repeatMode),
            ["PlaybackStartTimeTicks"] = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() * 10_000L
        };
        if (volumeLevel.HasValue) body["VolumeLevel"] = Math.Clamp(volumeLevel.Value, 0, 100);
        await CallNoContent(s, HttpMethod.Post, "/Sessions/Playing", body, ct);
    }

    public async Task ReportPlayProgress(string location, long positionMs, bool isPaused, bool isMuted, int? volumeLevel, string repeatMode, CancellationToken ct = default)
    {
        var parsed = ParseLocation(location);
        if (parsed == null) return;
        var (sid, itemId) = parsed.Value;
        var s = Get(sid);
        if (s == null || !s.ReportPlays) return;

        ActiveSession? cur;
        lock (_l) _playSessions.TryGetValue(sid, out cur);
        if (cur == null || cur.ItemId != itemId)
        {
            await ReportPlayStart(location, positionMs, isPaused, isMuted, volumeLevel, repeatMode, ct);
            return;
        }
        cur.LastPositionMs = positionMs;
        cur.IsPaused = isPaused;
        var body = new Dictionary<string, object?>
        {
            ["ItemId"] = itemId,
            ["MediaSourceId"] = itemId,
            ["PlaySessionId"] = cur.PlaySessionId,
            ["PlayMethod"] = "DirectStream",
            ["CanSeek"] = true,
            ["PositionTicks"] = Math.Max(0, positionMs) * 10_000L,
            ["IsPaused"] = isPaused,
            ["IsMuted"] = isMuted,
            ["RepeatMode"] = MapRepeat(repeatMode)
        };
        if (volumeLevel.HasValue) body["VolumeLevel"] = Math.Clamp(volumeLevel.Value, 0, 100);
        await CallNoContent(s, HttpMethod.Post, "/Sessions/Playing/Progress", body, ct);
    }

    public async Task ReportPlayStopped(string location, long positionMs, string? nextMediaType = null, CancellationToken ct = default)
    {
        var parsed = ParseLocation(location);
        if (parsed == null) return;
        var (sid, itemId) = parsed.Value;
        ActiveSession? cur = null;
        lock (_l)
        {
            if (_playSessions.TryGetValue(sid, out var ex) && ex.ItemId == itemId)
            {
                cur = ex;
                _playSessions.Remove(sid);
            }
        }
        if (cur == null) return;
        var s = Get(sid);
        if (s == null) return;
        // In-flight Stopped is still sent even if switch was just turned off (per spec section 4)
        await SendStopped(s, cur.ItemId, cur.PlaySessionId, positionMs, nextMediaType, ct);
    }

    private Task<bool> SendStopped(JfSaved s, string itemId, string playSessionId, long positionMs, string? nextMediaType, CancellationToken ct)
    {
        var body = new Dictionary<string, object?>
        {
            ["ItemId"] = itemId,
            ["MediaSourceId"] = itemId,
            ["PlaySessionId"] = playSessionId,
            ["PositionTicks"] = Math.Max(0, positionMs) * 10_000L
        };
        if (!string.IsNullOrEmpty(nextMediaType)) body["NextMediaType"] = nextMediaType;
        return CallNoContent(s, HttpMethod.Post, "/Sessions/Playing/Stopped", body, ct);
    }

    private static string MapRepeat(string? mode) => (mode ?? "").ToLowerInvariant() switch
    {
        "all" or "repeatall" => "RepeatAll",
        "one" or "repeatone" => "RepeatOne",
        _ => "RepeatNone"
    };

    // ---- Two-way Favorites Sync (Audio, MusicAlbum, MusicArtist only) ----
    public sealed record FavRow(string ServerId, string ItemId, string ItemKind, string Meta, bool IsFav, string? LocalUpdatedAt, string? RemoteSeenAt, string? Pending);

    private List<FavRow> LoadFavRows(string sid) => _db.Query(
        "SELECT server_id,item_id,item_kind,meta,is_fav,local_updated_at,remote_seen_at,pending FROM remote_favorite WHERE server_id=$s",
        r => new FavRow(r.GetString(0), r.GetString(1), r.GetString(2), r.GetString(3), r.GetInt32(4) != 0,
            r.IsDBNull(5) ? null : r.GetString(5), r.IsDBNull(6) ? null : r.GetString(6), r.IsDBNull(7) ? null : r.GetString(7)),
        ("$s", sid));

    private void UpsertFavRow(string sid, string itemId, string itemKind, string metaJson, bool isFav, string? localUpdatedAt, string? remoteSeenAt, string? pending)
    {
        _db.Exec(
            "INSERT INTO remote_favorite(server_id,item_id,item_kind,meta,is_fav,local_updated_at,remote_seen_at,pending) VALUES($s,$i,$k,$m,$f,$lu,$rs,$p) " +
            "ON CONFLICT(server_id,item_id) DO UPDATE SET item_kind=$k, meta=$m, is_fav=$f, local_updated_at=$lu, remote_seen_at=$rs, pending=$p",
            ("$s", sid), ("$i", itemId), ("$k", itemKind), ("$m", metaJson), ("$f", isFav ? 1 : 0),
            ("$lu", localUpdatedAt), ("$rs", remoteSeenAt), ("$p", pending));
        var favRef = $"{Scheme}{sid}:{itemId}";
        if (isFav)
            _db.Exec("INSERT OR IGNORE INTO favorite(kind,ref,created_at) VALUES('remote',$r,$t)", ("$r", favRef), ("$t", DateTime.UtcNow.ToString("o", CultureInfo.InvariantCulture)));
        else
            _db.Exec("DELETE FROM favorite WHERE kind='remote' AND ref=$r", ("$r", favRef));
    }

    public async Task<bool> SetRemoteFavorite(string sid, string itemId, string itemKind, bool on, object? meta = null, CancellationToken ct = default)
    {
        var s = Get(sid);
        var now = DateTime.UtcNow.ToString("o", CultureInfo.InvariantCulture);
        var existing = LoadFavRows(sid).FirstOrDefault(x => x.ItemId == itemId);
        var metaJson = meta != null ? JsonSerializer.Serialize(meta) : (existing?.Meta ?? "{}");
        var kind = string.IsNullOrWhiteSpace(itemKind) ? (existing?.ItemKind ?? "Audio") : itemKind;

        if (s == null || !s.SyncFavorites)
        {
            // Switch off or server removed: update local favorite state only
            UpsertFavRow(sid, itemId, kind, metaJson, on, now, existing?.RemoteSeenAt, null);
            OnFavoritesChanged?.Invoke();
            return true;
        }

        // Write optimistically as pending, then push immediately
        UpsertFavRow(sid, itemId, kind, metaJson, on, now, existing?.RemoteSeenAt, on ? "add" : "remove");
        OnFavoritesChanged?.Invoke();

        var ok = await CallNoContent(s, on ? HttpMethod.Post : HttpMethod.Delete,
            $"/UserFavoriteItems/{Uri.EscapeDataString(itemId)}?userId={Uri.EscapeDataString(s.UserId)}", ct: ct);
        if (ok)
        {
            UpsertFavRow(sid, itemId, kind, metaJson, on, now, now, null);
            OnFavoritesChanged?.Invoke();
        }
        return ok;
    }

    public async Task PullAllFavoritesIfDue(TimeSpan minAge)
    {
        if (_bgCts.IsCancellationRequested) return;
        foreach (var s in Load())
        {
            if (!s.SyncFavorites) continue;
            bool due;
            lock (_l) due = !_lastFavPull.TryGetValue(s.Id, out var last) || (DateTime.UtcNow - last) >= minAge;
            if (due)
            {
                try { await PullFavorites(s.Id, force: true, _bgCts.Token); } catch { }
            }
        }
    }

    /// <summary>
    /// Two-way favorites pull + pending push with conflict rule:
    /// - Only WavWiz changed (pending add/remove, server still has old observed state) -> push to Jellyfin.
    /// - Only Jellyfin changed -> apply Jellyfin state to WavWiz.
    /// - Both changed since last sync -> Jellyfin wins, drop pending write, toast notification.
    /// </summary>
    public async Task<(bool Ok, bool Conflict)> PullFavorites(string sid, bool force = false, CancellationToken ct = default)
    {
        var s = Get(sid);
        if (s == null || !s.SyncFavorites) return (false, false);
        lock (_l)
        {
            if (!force && _lastFavPull.TryGetValue(sid, out var last) && (DateTime.UtcNow - last) < TimeSpan.FromSeconds(60))
                return (true, false);
        }

        var remoteFavs = new Dictionary<string, (string Kind, string Meta)>();
        try
        {
            var uid = Uri.EscapeDataString(s.UserId);
            // 1. Audio + MusicAlbum favorites (paged)
            int start = 0;
            while (start < 20000)
            {
                var r = await CallJson(s, HttpMethod.Get,
                    $"/Items?userId={uid}&isFavorite=true&includeItemTypes=Audio,MusicAlbum&recursive=true&startIndex={start}&limit=500&fields=Genres,SortName&enableTotalRecordCount=true&enableUserData=true",
                    ct: ct);
                if (!r.TryGetProperty("Items", out var items) || items.ValueKind != JsonValueKind.Array) break;
                int got = 0;
                foreach (var it in items.EnumerateArray())
                {
                    got++;
                    var id = StrProp(it, "Id");
                    var kind = StrProp(it, "Type") ?? "Audio";
                    if (string.IsNullOrEmpty(id) || kind is not ("Audio" or "MusicAlbum")) continue;
                    var cover = kind == "Audio" ? CoverKeyForSong(it) : CoverKeyForItem(it);
                    var meta = JsonSerializer.Serialize(new
                    {
                        title = StrProp(it, "Name") ?? "",
                        artist = kind == "Audio" ? ArtistOf(it) : (StrProp(it, "AlbumArtist") ?? ArtistOf(it)),
                        album = kind == "Audio" ? (StrProp(it, "Album") ?? "") : (StrProp(it, "Name") ?? ""),
                        durationMs = DurationMsOf(it),
                        artUrl = ArtUrlOf(sid, cover),
                        coverArt = cover,
                        year = IntProp(it, "ProductionYear"),
                        genre = FirstGenre(it)
                    });
                    remoteFavs[id] = (kind, meta);
                }
                var total = IntProp(r, "TotalRecordCount") ?? (start + got);
                start += got;
                if (got < 500 || start >= total) break;
            }

            // 2. MusicArtist favorites
            var ar = await CallJson(s, HttpMethod.Get, $"/Artists?userId={uid}&isFavorite=true&limit=500&enableImages=true", ct: ct);
            if (ar.TryGetProperty("Items", out var artists) && artists.ValueKind == JsonValueKind.Array)
            {
                foreach (var a in artists.EnumerateArray())
                {
                    var id = StrProp(a, "Id");
                    if (string.IsNullOrEmpty(id)) continue;
                    var cover = CoverKeyForItem(a);
                    var meta = JsonSerializer.Serialize(new
                    {
                        title = StrProp(a, "Name") ?? "",
                        artist = StrProp(a, "Name") ?? "",
                        album = "",
                        durationMs = 0L,
                        artUrl = ArtUrlOf(sid, cover),
                        coverArt = cover
                    });
                    remoteFavs[id] = ("MusicArtist", meta);
                }
            }
        }
        catch { return (false, false); }

        var now = DateTime.UtcNow.ToString("o", CultureInfo.InvariantCulture);
        var existing = LoadFavRows(sid).ToDictionary(x => x.ItemId);
        bool changed = false;
        bool hadConflict = false;

        // Process all existing rows first (handles pending pushes, removals, and conflicts)
        foreach (var row in existing.Values)
        {
            bool remoteIsFav = remoteFavs.TryGetValue(row.ItemId, out var rf);
            if (!string.IsNullOrEmpty(row.Pending))
            {
                bool wantAdd = row.Pending == "add";
                // Previous server state before the pending local tap was !wantAdd
                bool prevRemoteWasFav = !wantAdd;
                if (remoteIsFav == wantAdd)
                {
                    // Server already matches our pending desired state -> clear pending
                    UpsertFavRow(sid, row.ItemId, rf.Kind ?? row.ItemKind, rf.Meta ?? row.Meta, wantAdd, row.LocalUpdatedAt, now, null);
                    changed = true;
                }
                else if (row.RemoteSeenAt != null && remoteIsFav != prevRemoteWasFav)
                {
                    // Both sides changed (server no longer has the previous observed state) -> Jellyfin wins!
                    UpsertFavRow(sid, row.ItemId, rf.Kind ?? row.ItemKind, rf.Meta ?? row.Meta, remoteIsFav, row.LocalUpdatedAt, now, null);
                    hadConflict = true;
                    changed = true;
                }
                else
                {
                    // Only WavWiz changed -> push pending write to Jellyfin
                    var pushed = await CallNoContent(s, wantAdd ? HttpMethod.Post : HttpMethod.Delete,
                        $"/UserFavoriteItems/{Uri.EscapeDataString(row.ItemId)}?userId={Uri.EscapeDataString(s.UserId)}", ct: ct);
                    if (pushed)
                    {
                        UpsertFavRow(sid, row.ItemId, row.ItemKind, row.Meta, wantAdd, row.LocalUpdatedAt, now, null);
                        changed = true;
                    }
                }
            }
            else
            {
                // No pending local change -> apply Jellyfin's current state
                if (row.IsFav != remoteIsFav)
                {
                    UpsertFavRow(sid, row.ItemId, rf.Kind ?? row.ItemKind, rf.Meta ?? row.Meta, remoteIsFav, row.LocalUpdatedAt, now, null);
                    changed = true;
                }
                else if (remoteIsFav && rf.Meta != row.Meta)
                {
                    UpsertFavRow(sid, row.ItemId, rf.Kind, rf.Meta, true, row.LocalUpdatedAt, now, null);
                }
            }
        }

        // Process newly favorited items on Jellyfin that weren't in local remote_favorite yet
        foreach (var kv in remoteFavs)
        {
            if (existing.ContainsKey(kv.Key)) continue;
            UpsertFavRow(sid, kv.Key, kv.Value.Kind, kv.Value.Meta, true, null, now, null);
            changed = true;
        }

        lock (_l) _lastFavPull[sid] = DateTime.UtcNow;
        if (changed) OnFavoritesChanged?.Invoke();
        if (hadConflict) OnToast?.Invoke($"Favorites updated from {Display(s)}");
        return (true, hadConflict);
    }

    public List<object> SyncedFavorites(string sid)
    {
        return LoadFavRows(sid).Where(x => x.IsFav).Select(x =>
        {
            object? metaObj = null;
            try { metaObj = JsonSerializer.Deserialize<JsonElement>(x.Meta); } catch { }
            return (object)new { serverId = x.ServerId, itemId = x.ItemId, itemKind = x.ItemKind, location = $"{Scheme}{x.ServerId}:{x.ItemId}", meta = metaObj };
        }).ToList();
    }
}
