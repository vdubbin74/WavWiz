namespace WavWiz.Server.Library;

/// <summary>
/// Phase 3 (Trevor): online cover / artist photo lookups run only (a) after a library scan ("the initial library scan and lookup") and
/// (b) when an admin presses "Look up missing covers" (POST /library/online-art/retry). Browsing the library only reads what is already cached.
/// OnlineArt itself skips names that are already found, confirmed missing (7 days) or backing off, so repeated scans cost nothing extra.
/// </summary>
public static class OnlineArtLookup
{
    public static int QueueMissingAlbums(ArtService art, LibraryService lib)
    {
        var o = art.Online; if (o == null || !o.Enabled) return 0;
        int n = 0;
        foreach (var (aa, al, id) in lib.Db.Query("SELECT album_artist, album, MIN(id) FROM track WHERE missing=0 AND has_art=0 GROUP BY album_artist, album",
                     r => (r.GetString(0), r.GetString(1), r.GetInt64(2))))
        {
            if (OnlineArt.IsUnknown(al) || OnlineArt.IsUnknown(aa)) continue;
            if (o.CacheKey("album", aa, al) != null) continue;
            var t = lib.Track(id);
            if (t == null || art.Source(t) != null) continue;   // folder picture / custom cover: no lookup needed
            o.Album(aa, al); n++;
        }
        return n;
    }

    public static int QueueMissingArtists(ArtService art, LibraryService lib)
    {
        var o = art.Online; if (o == null || !o.Enabled) return 0;
        int n = 0;
        foreach (var a in lib.Artists().Select(x => x.Name)) { if (o.CacheKey("artist", a) != null || OnlineArt.IsUnknown(a)) continue; o.Artist(a); n++; }
        return n;
    }

    /// <summary>After a scan: look up missing album covers and artist photos in the background.</summary>
    public static void AfterScan(ArtService art, LibraryService lib) => _ = Task.Run(() =>
    {
        try { QueueMissingAlbums(art, lib); QueueMissingArtists(art, lib); } catch { }
    });
}
