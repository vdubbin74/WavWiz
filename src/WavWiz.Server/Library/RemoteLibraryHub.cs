using WavWiz.Server.Media;
namespace WavWiz.Server.Library;

/// <summary>
/// Unified router across remote library providers (Subsonic / OpenSubsonic and Jellyfin).
/// Routes by server id (Owns) or by queue location scheme ("subsonic:" / "jellyfin:").
/// Keeps Subsonic behavior unchanged while exposing Jellyfin through the same /remote API.
/// </summary>
public sealed partial class RemoteLibraryHub : IDisposable
{
    public SubsonicService Subsonic { get; }
    public JellyfinService? Jellyfin { get; }
    private readonly IRemoteLibrary[] _providers;

    public RemoteLibraryHub(SubsonicService subsonic, JellyfinService? jellyfin = null)
    {
        Subsonic = subsonic;
        Jellyfin = jellyfin;
        _providers = jellyfin != null ? new IRemoteLibrary[] { subsonic, jellyfin } : new IRemoteLibrary[] { subsonic };
    }

    /// <summary>Implicit conversion keeps existing Subsonic-only tests (S.Remote = new SubsonicService(...)) working unchanged.</summary>
    public static implicit operator RemoteLibraryHub?(SubsonicService? sub) => sub == null ? null : new RemoteLibraryHub(sub);

    public void Dispose() => Jellyfin?.Dispose();

    public bool Available => _providers.Any(p => p.Available);

    public static bool IsRemoteLocation(string? location) =>
        location != null && (location.StartsWith(SubsonicService.Scheme, StringComparison.Ordinal) || location.StartsWith(JellyfinService.Scheme, StringComparison.Ordinal));

    public static string? ServerIdOf(string? location) =>
        SubsonicService.ServerIdOf(location) ?? JellyfinService.ServerIdOf(location);

    public static (string Scheme, string ServerId, string ItemId)? ParseLocation(string? location)
    {
        if (location == null) return null;
        if (location.StartsWith(SubsonicService.Scheme, StringComparison.Ordinal))
        {
            var r = location[SubsonicService.Scheme.Length..];
            var i = r.IndexOf(':');
            return i > 0 && i + 1 < r.Length ? (SubsonicService.Scheme, r[..i], r[(i + 1)..]) : null;
        }
        if (location.StartsWith(JellyfinService.Scheme, StringComparison.Ordinal))
        {
            var r = location[JellyfinService.Scheme.Length..];
            var i = r.IndexOf(':');
            return i > 0 && i + 1 < r.Length ? (JellyfinService.Scheme, r[..i], r[(i + 1)..]) : null;
        }
        return null;
    }

    public IRemoteLibrary? ProviderFor(string serverId) => _providers.FirstOrDefault(p => p.Owns(serverId));

    private IRemoteLibrary? ProviderForLocation(string? location)
    {
        if (location == null) return null;
        if (location.StartsWith(JellyfinService.Scheme, StringComparison.Ordinal)) return Jellyfin;
        if (location.StartsWith(SubsonicService.Scheme, StringComparison.Ordinal)) return Subsonic;
        return null;
    }

    public List<string> Ids() => _providers.SelectMany(p => p.Ids()).Distinct().ToList();

    public List<object> List() => _providers.SelectMany(p => p.List()).ToList();

    public Dictionary<string, string> Labels()
    {
        var map = new Dictionary<string, string>();
        foreach (var p in _providers)
            foreach (var kv in p.Labels())
                map[kv.Key] = kv.Value;
        return map;
    }

    public (bool Offline, bool Removed) ServerStatus(string serverId)
    {
        if (Jellyfin != null && Jellyfin.Owns(serverId))
            return (Jellyfin.IsOfflineOrNeedsSignIn(serverId, out _), false);
        if (Subsonic.Owns(serverId))
        {
            var row = Subsonic.List().OfType<object>().FirstOrDefault(o => (o.GetType().GetProperty("id")?.GetValue(o) as string) == serverId);
            var err = row?.GetType().GetProperty("lastError")?.GetValue(row) as string;
            return (!string.IsNullOrEmpty(err), false);
        }
        return (false, true);
    }

    /// <summary>Saves a remote server. Defaults to "subsonic" if type is omitted (backward compatible).</summary>
    public async Task<string?> Save(string url, string user, string password, string? label, string? id = null, string? type = null)
    {
        var isJf = string.Equals(type, "jellyfin", StringComparison.OrdinalIgnoreCase);
        if (isJf)
        {
            if (Jellyfin == null) return "Jellyfin is not available.";
            // Ensure no ID collision with Subsonic when creating a new server
            if (string.IsNullOrWhiteSpace(id))
            {
                var existingIds = new HashSet<string>(Ids());
                do { id = Guid.NewGuid().ToString("N")[..8]; } while (existingIds.Contains(id));
            }
            return await Jellyfin.Save(url, user, password, label, id);
        }
        if (string.IsNullOrWhiteSpace(id))
        {
            var existingIds = new HashSet<string>(Ids());
            do { id = Guid.NewGuid().ToString("N")[..8]; } while (existingIds.Contains(id));
        }
        return await Subsonic.Save(url, user, password, label, id);
    }

    public bool Remove(string id) => (Jellyfin?.Remove(id) ?? false) || Subsonic.Remove(id);

    public Task<string?> Test(string id)
    {
        var p = ProviderFor(id);
        return p != null ? p.Test(id) : Task.FromResult<string?>("That remote library was removed.");
    }

    private IRemoteLibrary Require(string sid) => ProviderFor(sid) ?? throw new SubsonicService.SubsonicError(70, "That remote library was removed.");

    public Task<object> Artists(string sid, CancellationToken ct = default) => Require(sid).Artists(sid, ct);
    public Task<object> ArtistAlbums(string sid, string artistId, CancellationToken ct = default) => Require(sid).ArtistAlbums(sid, artistId, ct);
    public Task<object> Albums(string sid, string type = "alphabeticalByName", int size = 200, int offset = 0, CancellationToken ct = default) => Require(sid).Albums(sid, type, size, offset, ct);
    public Task<object> Album(string sid, string albumId, CancellationToken ct = default) => Require(sid).Album(sid, albumId, ct);
    public Task<object> Search(string sid, string query, CancellationToken ct = default) => Require(sid).Search(sid, query, ct);
    public Task<List<QueueItem>> SearchSongItems(string sid, string query, int count = 30, CancellationToken ct = default) => Require(sid).SearchSongItems(sid, query, count, ct);
    public Task<QueueItem?> SongItem(string sid, string songId, CancellationToken ct = default) => ProviderFor(sid)?.SongItem(sid, songId, ct) ?? Task.FromResult<QueueItem?>(null);
    public Task<List<QueueItem>> AlbumItems(string sid, string albumId, CancellationToken ct = default) => Require(sid).AlbumItems(sid, albumId, ct);
    public Task<List<QueueItem>> ArtistItems(string sid, string artistId, CancellationToken ct = default) => Require(sid).ArtistItems(sid, artistId, ct);
    public Task<byte[]?> Cover(string sid, string coverId, int size = 384, CancellationToken ct = default) => ProviderFor(sid)?.Cover(sid, coverId, size, ct) ?? Task.FromResult<byte[]?>(null);

    public int? LastAlbumTotal(string sid) => Jellyfin != null && Jellyfin.Owns(sid) ? Jellyfin.LastAlbumTotal(sid) : null;

    public RemoteStream? Stream(string location) => ProviderForLocation(location)?.Stream(location);
    public string? StreamUrl(string location) => Stream(location)?.Url;

    public string? StreamFailureReason(string location)
    {
        if (location.StartsWith(JellyfinService.Scheme, StringComparison.Ordinal))
            return Jellyfin?.StreamFailureReason(location) ?? "That remote library was removed.";
        return null;
    }

    public QueueItem MakeItem(string sid, string songId, string title, string artist, string album, long durationMs, string? coverArt, int? trackNo = null, int? year = null, string? genre = null) =>
        (ProviderFor(sid) ?? (IRemoteLibrary)Subsonic).MakeItem(sid, songId, title, artist, album, durationMs, coverArt, trackNo, year, genre);

    /// <summary>Subsonic-only Call pass-through for scrobble hook.</summary>
    public Task<System.Text.Json.JsonElement> CallSubsonic(string sid, string method, string? extra = null, CancellationToken ct = default) =>
        Subsonic.Call(sid, method, extra, ct);
}
