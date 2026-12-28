using WavWiz.Server.Media;
namespace WavWiz.Server.Library;

/// <summary>Resolved remote stream: URL plus optional HTTP headers (e.g. Jellyfin Authorization) passed to ffmpeg.</summary>
public sealed record RemoteStream(string Url, IReadOnlyDictionary<string, string>? Headers = null)
{
    public IReadOnlyList<string>? BuildFfmpegInputArgs()
    {
        if (Headers == null || Headers.Count == 0) return null;
        var args = new List<string>
        {
            "-reconnect", "1",
            "-reconnect_streamed", "1",
            "-reconnect_delay_max", "5",
        };
        var sb = new System.Text.StringBuilder();
        foreach (var kv in Headers)
            sb.Append(kv.Key).Append(": ").Append(kv.Value).Append("\r\n");
        args.Add("-headers");
        args.Add(sb.ToString());
        return args;
    }
}

/// <summary>Common contract for remote music library providers (Subsonic / OpenSubsonic, Jellyfin).</summary>
public interface IRemoteLibrary
{
    string Type { get; }
    string Scheme { get; }
    bool Available { get; }
    bool Owns(string serverId);
    List<string> Ids();
    List<object> List();
    Dictionary<string, string> Labels();
    Task<string?> Save(string url, string user, string password, string? label, string? id = null);
    bool Remove(string id);
    Task<string?> Test(string id);
    Task<object> Artists(string sid, CancellationToken ct = default);
    Task<object> ArtistAlbums(string sid, string artistId, CancellationToken ct = default);
    Task<object> Albums(string sid, string type = "alphabeticalByName", int size = 200, int offset = 0, CancellationToken ct = default);
    Task<object> Album(string sid, string albumId, CancellationToken ct = default);
    Task<object> Search(string sid, string query, CancellationToken ct = default);
    Task<List<QueueItem>> SearchSongItems(string sid, string query, int count = 30, CancellationToken ct = default);
    Task<QueueItem?> SongItem(string sid, string songId, CancellationToken ct = default);
    Task<List<QueueItem>> AlbumItems(string sid, string albumId, CancellationToken ct = default);
    Task<List<QueueItem>> ArtistItems(string sid, string artistId, CancellationToken ct = default);
    Task<byte[]?> Cover(string sid, string coverId, int size = 384, CancellationToken ct = default);
    RemoteStream? Stream(string location);
    string? StreamUrl(string location);
    QueueItem MakeItem(string sid, string songId, string title, string artist, string album, long durationMs, string? coverArt, int? trackNo = null, int? year = null, string? genre = null);
}
