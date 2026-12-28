using System.Text.Json;
namespace WavWiz.Server.Library;

public sealed record RemoteHomeCard(string Id, string Album, string Artist, string? ArtUrl,
    string? LastPlayed = null, int? Plays = null, long? PositionMs = null);
public sealed record RemoteHomeShelf(string Key, List<RemoteHomeCard> Albums);
public sealed record RemoteHomeSection(string Id, string Type, string Heading, string Label, bool Connected, List<RemoteHomeShelf> Shelves);

public sealed partial class JellyfinService
{
    /// <summary>Read-only Home shelves. Jellyfin records music playback on songs, so song history is grouped into albums.</summary>
    public async Task<RemoteHomeSection?> HomeShelves(string sid, CancellationToken ct)
    {
        var s = Get(sid) ?? throw new JellyfinError(70, "That remote library was removed.");
        var uid = Uri.EscapeDataString(s.UserId);
        async Task<List<JsonElement>> Query(string query)
        {
            var r = await CallJson(s, HttpMethod.Get, $"/Items?userId={uid}&recursive=true&enableUserData=true&enableTotalRecordCount=false&{query}", ct: ct);
            if (r.ValueKind != JsonValueKind.Object || !r.TryGetProperty("Items", out var items) || items.ValueKind != JsonValueKind.Array)
                throw new JsonException("Jellyfin did not return a list of items.");
            return items.EnumerateArray().ToList();
        }

        // The first request also establishes that the server is reachable.
        var recentAlbums = await Query("includeItemTypes=MusicAlbum&sortBy=DatePlayed&sortOrder=Descending&limit=100");
        var frequentTask = Query("includeItemTypes=MusicAlbum&sortBy=PlayCount&sortOrder=Descending&limit=100");
        var resumeTask = Query("includeItemTypes=Audio,MusicAlbum&filters=IsResumable&sortBy=DatePlayed&sortOrder=Descending&limit=100");

        async Task<List<JsonElement>> PlayedSongs()
        {
            const int pageSize = 500;
            var all = new List<JsonElement>();
            for (var page = 0; page < 4; page++)
            {
                var rows = await Query($"includeItemTypes=Audio&filters=IsPlayed&sortBy=DatePlayed&sortOrder=Descending&startIndex={page * pageSize}&limit={pageSize}");
                all.AddRange(rows);
                if (rows.Count < pageSize) return all;
            }
            all.AddRange(await Query("includeItemTypes=Audio&filters=IsPlayed&sortBy=PlayCount&sortOrder=Descending&limit=500"));
            return all;
        }
        var songsTask = PlayedSongs();
        await Task.WhenAll(frequentTask, resumeTask, songsTask);

        var albums = new Dictionary<string, HomeAlbum>();
        HomeAlbum GetAlbum(JsonElement x, bool song)
        {
            var id = (song ? StrProp(x, "AlbumId") : StrProp(x, "Id")) ?? "";
            if (!albums.TryGetValue(id, out var a))
            {
                a = new HomeAlbum { Id = id };
                albums[id] = a;
            }
            if (!song)
            {
                a.Name = StrProp(x, "Name") ?? "";
                a.Artist = StrProp(x, "AlbumArtist") ?? ArtistOf(x);
                a.Art = ArtUrlOf(sid, CoverKeyForItem(x));
                a.HasAlbum = true;
            }
            else if (!a.HasAlbum)
            {
                a.Name = StrProp(x, "Album") ?? "";
                a.Artist = StrProp(x, "AlbumArtist") ?? ArtistOf(x);
                var tag = StrProp(x, "AlbumPrimaryImageTag");
                a.Art = ArtUrlOf(sid, string.IsNullOrEmpty(tag) ? CoverKeyForSong(x) : $"{id}~{tag}");
            }
            return a;
        }

        static JsonElement Data(JsonElement x) =>
            x.ValueKind == JsonValueKind.Object && x.TryGetProperty("UserData", out var u) && u.ValueKind == JsonValueKind.Object ? u : default;
        static DateTimeOffset? Date(JsonElement u) =>
            DateTimeOffset.TryParse(StrProp(u, "LastPlayedDate"), System.Globalization.CultureInfo.InvariantCulture,
                System.Globalization.DateTimeStyles.AssumeUniversal, out var d) && d.Year > 1 ? d : null;
        static void Later(HomeAlbum a, DateTimeOffset? d)
        {
            if (d != null && (a.Last == null || d > a.Last)) a.Last = d;
        }

        var seenAlbums = new HashSet<string>();
        foreach (var x in recentAlbums.Concat(frequentTask.Result))
        {
            var id = StrProp(x, "Id");
            if (string.IsNullOrEmpty(id) || !seenAlbums.Add(id)) continue;
            var a = GetAlbum(x, false);
            var u = Data(x);
            a.AlbumPlays = Math.Max(0, IntProp(u, "PlayCount") ?? 0);
            Later(a, Date(u));
        }

        var resume = new List<(RemoteHomeCard Card, DateTimeOffset? Last)>();
        var seenResume = new HashSet<string>();
        var resumeItems = resumeTask.Result.OrderByDescending(x => Date(Data(x)) ?? DateTimeOffset.MinValue);
        foreach (var x in resumeItems)
        {
            var u = Data(x);
            var pos = LongProp(u, "PlaybackPositionTicks") ?? 0;
            var runtime = LongProp(x, "RunTimeTicks") ?? 0;
            // Jellyfin clears the position when playback finishes. A previously played song can be resumed again,
            // so a remaining position, rather than the historical Played flag, identifies unfinished playback.
            if (pos <= 0 || (runtime > 0 && pos >= runtime)) continue;
            if (u.ValueKind == JsonValueKind.Object && u.TryGetProperty("PartiallyPlayed", out var partial) && partial.ValueKind == JsonValueKind.False
                && u.TryGetProperty("Played", out var played) && played.ValueKind == JsonValueKind.True) continue;
            var type = StrProp(x, "Type");
            if (type != "Audio" && type != "MusicAlbum") continue;
            var song = type == "Audio";
            var id = song ? StrProp(x, "AlbumId") : StrProp(x, "Id");
            if (string.IsNullOrEmpty(id)) continue;
            var a = GetAlbum(x, song);
            Later(a, Date(u));
            if (seenResume.Add(id))
                resume.Add((new RemoteHomeCard(id, a.Name, a.Artist, a.Art, PositionMs: pos / 10_000), Date(u)));
        }

        var seenSongs = new HashSet<string>();
        foreach (var x in songsTask.Result)
        {
            var songId = StrProp(x, "Id");
            var albumId = StrProp(x, "AlbumId");
            if (string.IsNullOrEmpty(songId) || string.IsNullOrEmpty(albumId) || !seenSongs.Add(songId)) continue;
            var a = GetAlbum(x, true);
            var u = Data(x);
            a.SongPlays += Math.Max(0, IntProp(u, "PlayCount") ?? 0);
            Later(a, Date(u));
        }

        // Use the album's own title and cover when the album was outside the first album queries.
        var recent = albums.Values.Where(a => a.Last != null).OrderByDescending(a => a.Last).Take(32).ToList();
        var frequent = albums.Values.Where(a => a.Plays > 0).OrderByDescending(a => a.Plays)
            .ThenByDescending(a => a.Last ?? DateTimeOffset.MinValue).Take(32).ToList();
        var missing = recent.Concat(frequent).Select(a => a.Id).Concat(resume.Take(32).Select(r => r.Card.Id))
            .Distinct().Where(id => !albums[id].HasAlbum).ToList();
        if (missing.Count > 0)
        {
            var rows = await Query("includeItemTypes=MusicAlbum&ids=" + Uri.EscapeDataString(string.Join(",", missing)) + "&limit=" + missing.Count);
            foreach (var x in rows)
            {
                var id = StrProp(x, "Id");
                if (!string.IsNullOrEmpty(id) && albums.ContainsKey(id)) GetAlbum(x, false);
            }
        }

        var shelves = new List<RemoteHomeShelf>();
        void Add(string key, List<RemoteHomeCard> cards) { if (cards.Count > 0) shelves.Add(new RemoteHomeShelf(key, cards)); }
        Add("resume", resume.Take(32).Select(r =>
        {
            var a = albums[r.Card.Id];
            return r.Card with { Album = a.Name, Artist = a.Artist, ArtUrl = a.Art };
        }).ToList());
        Add("recent", recent.Select(a => new RemoteHomeCard(a.Id, a.Name, a.Artist, a.Art, LastPlayed: a.Last!.Value.ToString("O"))).ToList());
        Add("frequent", frequent.Select(a => new RemoteHomeCard(a.Id, a.Name, a.Artist, a.Art, Plays: a.Plays)).ToList());

        var current = Get(sid);
        if (current == null || current != s || IsOfflineOrNeedsSignIn(sid, out _) || shelves.Count == 0) return null;
        return new RemoteHomeSection(sid, "jellyfin", "From Jellyfin", Display(s), true, shelves);
    }

    private sealed class HomeAlbum
    {
        public string Id = "", Name = "", Artist = "";
        public string? Art;
        public bool HasAlbum;
        public DateTimeOffset? Last;
        public int AlbumPlays, SongPlays;
        public int Plays => AlbumPlays > 0 ? AlbumPlays : SongPlays;
    }
}

public sealed partial class SubsonicService
{
    /// <summary>Read-only Home shelves from the server's recent and frequent album lists.</summary>
    public async Task<RemoteHomeSection?> HomeShelves(string sid, CancellationToken ct)
    {
        var s = Get(sid) ?? throw new SubsonicError(70, "That remote library was removed.");
        var ping = await Call(sid, "ping", ct: ct);
        var recentTask = Call(sid, "getAlbumList2", "type=recent&size=32&offset=0", ct);
        var frequentTask = Call(sid, "getAlbumList2", "type=frequent&size=32&offset=0", ct);
        await Task.WhenAll(recentTask, frequentTask);

        List<RemoteHomeCard> Cards(JsonElement r)
        {
            var list = new List<RemoteHomeCard>();
            var seen = new HashSet<string>();
            foreach (var a in Arr(Obj(r, "albumList2"), "album"))
            {
                if (a.ValueKind != JsonValueKind.Object) continue;
                var id = S(a, "id");
                if (string.IsNullOrEmpty(id) || !seen.Add(id)) continue;
                var name = S(a, "name");
                if (string.IsNullOrEmpty(name)) name = S(a, "title");
                int? plays = a.TryGetProperty("playCount", out var pc) && pc.ValueKind == JsonValueKind.Number && pc.TryGetInt32(out var n) ? n : null;
                var played = S(a, "played");
                list.Add(new RemoteHomeCard(id, name, S(a, "artist"), ArtUrl(sid, S(a, "coverArt")),
                    LastPlayed: string.IsNullOrEmpty(played) ? null : played, Plays: plays));
                if (list.Count == 32) break;
            }
            return list;
        }

        var shelves = new List<RemoteHomeShelf>();
        var recent = Cards(recentTask.Result);
        var frequent = Cards(frequentTask.Result);
        if (recent.Count > 0) shelves.Add(new("recent", recent));
        if (frequent.Count > 0) shelves.Add(new("frequent", frequent));
        // WavWiz does not read Subsonic bookmarks, so there is no Resume shelf for these servers.

        var current = Get(sid);
        if (current == null || current != s || shelves.Count == 0) return null;

        // Existing Subsonic records are saved under one shared type. Honor an explicitly saved type if present;
        // otherwise use the read-only ping response to distinguish Navidrome from other OpenSubsonic servers.
        string? savedType = null;
        try
        {
            using var doc = JsonDocument.Parse(_db.Setting(Key) ?? "[]");
            foreach (var row in doc.RootElement.EnumerateArray())
            {
                if (row.ValueKind != JsonValueKind.Object) continue;
                string? id = null, type = null;
                foreach (var p in row.EnumerateObject())
                {
                    if (p.Value.ValueKind != JsonValueKind.String) continue;
                    if (p.Name.Equals("Id", StringComparison.OrdinalIgnoreCase)) id = p.Value.GetString();
                    if (p.Name.Equals("Type", StringComparison.OrdinalIgnoreCase)) type = p.Value.GetString();
                }
                if (id == sid) { savedType = type; break; }
            }
        }
        catch (JsonException) { }

        string kind;
        if (string.Equals(savedType, "opensubsonic", StringComparison.OrdinalIgnoreCase)) kind = "opensubsonic";
        else if (string.Equals(savedType, "navidrome", StringComparison.OrdinalIgnoreCase)) kind = "navidrome";
        else
        {
            var reported = S(ping, "type");
            var open = ping.TryGetProperty("openSubsonic", out var os) && os.ValueKind == JsonValueKind.True;
            kind = reported.Equals("navidrome", StringComparison.OrdinalIgnoreCase) ? "navidrome"
                : open || reported.Length > 0 ? "opensubsonic" : "navidrome";
        }
        return new RemoteHomeSection(sid, kind, kind == "opensubsonic" ? "From OpenSubsonic" : "From Navidrome", Display(s), true, shelves);
    }
}

public sealed partial class RemoteLibraryHub
{
    public async Task<List<RemoteHomeSection>> HomeShelves(CancellationToken ct = default)
    {
        // Preserve the order of the existing remote server list.
        var tasks = Ids().Select(async sid =>
        {
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
            timeout.CancelAfter(TimeSpan.FromSeconds(10));
            try
            {
                Task<RemoteHomeSection?> task;
                if (Jellyfin != null && Jellyfin.Owns(sid)) task = Jellyfin.HomeShelves(sid, timeout.Token);
                else if (Subsonic.Owns(sid)) task = Subsonic.HomeShelves(sid, timeout.Token);
                else return null;
                return await task.WaitAsync(timeout.Token);
            }
            catch (Exception) when (!ct.IsCancellationRequested)
            {
                // An unavailable server has no Home section and must not affect the other shelves.
                return null;
            }
        }).ToList();
        var results = await Task.WhenAll(tasks);
        ct.ThrowIfCancellationRequested();
        return results.Where(r => r != null && r.Connected && r.Shelves.Any(s => s.Albums.Count > 0)
            && ProviderFor(r.Id) != null).Select(r => r!).ToList();
    }
}
