using System.Text.Json;
namespace WavWiz.Server.Features;

/// <summary>0.8.1 t2732u: the My stations list order, kept on the server (setting "radio.stationOrder") so every client
/// shows the same order and it survives a restart. An empty / missing list means the original order (favorites first, then A–Z).
/// Stations the list does not name yet (a newly saved one) are added after the named ones, still in that default order.</summary>
public static class RadioOrder
{
    public const string SettingKey = "radio.stationOrder";
    public const int MaxEntries = 2000;

    /// <summary>Valid, de-duplicated station ids in the given order, or null when the body is not a list of positive ids.
    /// Unknown ids (a station that was removed) are dropped when <paramref name="known"/> is set.</summary>
    public static List<long>? Normalize(JsonElement order, IReadOnlyCollection<long>? known = null)
    {
        if (order.ValueKind != JsonValueKind.Array || order.GetArrayLength() > MaxEntries) return null;
        var seen = new HashSet<long>(); var outp = new List<long>();
        foreach (var e in order.EnumerateArray())
        {
            if (e.ValueKind != JsonValueKind.Number || !e.TryGetInt64(out var id) || id < 1) return null;
            if (known != null && !known.Contains(id)) continue;
            if (seen.Add(id)) outp.Add(id);
        }
        return outp;
    }

    public static List<long> Load(Db db)
    {
        try
        {
            var raw = db.Setting(SettingKey); if (string.IsNullOrEmpty(raw)) return new();
            using var d = JsonDocument.Parse(raw); return Normalize(d.RootElement) ?? new();
        }
        catch { return new(); }
    }

    public static void Save(Db db, List<long> order)
    {
        if (order.Count == 0) db.DeleteSetting(SettingKey);
        else db.SetSetting(SettingKey, JsonSerializer.Serialize(order));
    }

    public static HashSet<long> KnownIds(Db db) => db.Query("SELECT id FROM radio_station", r => r.GetInt64(0)).ToHashSet();

    /// <summary>Named ids first, in list order; anything not named keeps its incoming relative order after them.</summary>
    public static List<T> Apply<T>(IReadOnlyList<T> rows, IReadOnlyList<long> order, Func<T, long> idOf)
    {
        if (order == null || order.Count == 0) return rows.ToList();
        var pos = new Dictionary<long, int>(order.Count);
        for (var i = 0; i < order.Count; i++) if (!pos.ContainsKey(order[i])) pos[order[i]] = i;
        return rows.Select((r, i) => (r, i, p: pos.TryGetValue(idOf(r), out var p) ? p : int.MaxValue))
            .OrderBy(x => x.p).ThenBy(x => x.i).Select(x => x.r).ToList();
    }
}
