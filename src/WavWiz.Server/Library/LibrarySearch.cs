namespace WavWiz.Server.Library;

/// <summary>0.8.2: rows for the search index's ranked ids (one query per kind, in the index's order).</summary>
public sealed partial class LibraryService
{
    public List<TrackRow> TracksByIds(IReadOnlyList<long> ids)
    {
        if (ids.Count == 0) return new();
        var ps = ids.Select((id, i) => ($"$i{i}", (object?)id)).ToArray();
        var rows = _db.Query($"SELECT {Cols} FROM track WHERE missing=0 AND id IN ({string.Join(',', ps.Select(p => p.Item1))})", Map, ps).ToDictionary(r => r.Id);
        return ids.Where(rows.ContainsKey).Select(i => rows[i]).ToList();
    }
    public List<AlbumRow> AlbumsByKeys(IReadOnlyList<(string Aa, string Album)> keys)
    {
        if (keys.Count == 0) return new();
        var ps = new List<(string, object?)>(); var vals = new List<string>();
        for (int i = 0; i < keys.Count; i++) { vals.Add($"($a{i},$b{i})"); ps.Add(($"$a{i}", keys[i].Aa)); ps.Add(($"$b{i}", keys[i].Album)); }
        var rows = _db.Query($"SELECT {AlbumCols} FROM track WHERE missing=0 AND (album_artist, album) IN (VALUES {string.Join(',', vals)}) GROUP BY album_artist, album", MapAlbum, ps.ToArray())
            .ToDictionary(r => r.Artist + "\u001f" + r.Album);
        return keys.Select(k => k.Aa + "\u001f" + k.Album).Where(rows.ContainsKey).Select(k => rows[k]).ToList();
    }
}
