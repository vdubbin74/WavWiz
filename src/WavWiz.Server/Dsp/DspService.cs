using System.Text.Json;
using WavWiz.Dsp;
namespace WavWiz.Server.Dsp;

public sealed record PresetRow(long Id, string Name, int Revision, string Source, JsonElement Json, string UpdatedAt);
public sealed record Assignment(string OutputDeviceId, long? PresetId, bool Enabled, bool Bypass, long Revision);

/// <summary>Per-speaker EQ presets (global across PCs, D14) and their assignment to output devices (spec 11).</summary>
public sealed class DspService
{
    public static readonly JsonSerializerOptions J = new(JsonSerializerDefaults.Web);
    private readonly Db _db;
    public event Action<string>? DeviceChanged;          // output device key whose effective DSP changed

    public DspService(Db db) { _db = db; Seed(); }

    /// <summary>0.3.7 L7: purpose-based built-in presets, grouped by situation / speaker type / music. Graphic bands: 31 62 125 250 500 1k 2k 4k 8k 16k Hz.</summary>
    public static readonly (string Group, string Name, DspPreset P)[] PurposePresets =
    {
        ("", "Flat", DspPreset.Flat),
        ("", "Bass Boost", new DspPreset { GraphicDb = new double[] { 5, 4, 2, 1, 0, -1, 0, 1, 2, 1 }, Bass = new ShelfSettings(3, 90) }),
        ("", "Treble Boost", new DspPreset { GraphicDb = new double[] { -1, -1, 0, 0, 0, 1, 2, 3, 4, 4 }, Treble = new ShelfSettings(3, 8000) }),
        ("", "Vocal", new DspPreset { GraphicDb = new double[] { -6, -5, -3, -1, 1, 3, 4, 3, 0, -2 } }),
        ("", "Late Night", new DspPreset { GraphicDb = new double[] { -6, -4, -1, 0, 0, 1, 2, 1, 0, -2 }, Loudness = new LoudnessSettings(true, 70), Limiter = new LimiterSettings(true, -3, 12) }),
        ("", "Movie Night", new DspPreset { GraphicDb = new double[] { 4, 3, 1, 0, 0, 2, 3, 1, 1, 2 }, Bass = new ShelfSettings(2, 80) }),
        ("", "Bluetooth Speaker", new DspPreset { GraphicDb = new double[] { -3, -2, 0, 0, 0, 1, 1, 2, 1, 0 }, Bass = new ShelfSettings(-2, 150) }),
        ("", "Rock / Metal", new DspPreset { GraphicDb = new double[] { 3, 2, 1, -1, -2, 0, 2, 3, 3, 2 } }),
    };
    /// <summary>0.4.2: the 0.3.7 purpose presets that left the picker (covered by the 8 above: Bass Boost covers Hip-Hop / Electronic / Party Loud / Subwoofer Zone / Outdoor; Vocal covers Vocals / Podcasts + Acoustic / Jazz; Late Night covers Background; Bluetooth Speaker covers Bookshelf / Headphones; Rock / Metal covers Classical / Tower).
    /// A speaker that still uses one keeps it as a saved preset of its own (it moves to "My presets"); unused ones are removed.</summary>
    public static readonly string[] RetiredPresets = { "Party Loud", "Background", "Vocals / Podcasts", "Bookshelf", "Tower", "Subwoofer Zone", "Headphones", "Outdoor", "Hip-Hop", "Acoustic / Jazz", "Electronic", "Classical" };
    private static readonly string[] OldGenericPresets = { "Bass boost", "Vocal / speech", "Small speaker (tame bass)", "Bright room (softer treble)" };

    private void Seed()
    {
        void Add(string name, DspPreset p) => _db.Insert("INSERT INTO dsp_preset(name,source,json,created_at,updated_at) VALUES($n,'builtin',$j,$t,$t)",
            ("$n", name), ("$j", JsonSerializer.Serialize(p.Normalize() with { Name = name }, J)), ("$t", DateTimeOffset.UtcNow.ToString("O")));
        var have = new HashSet<string>(_db.Query("SELECT name FROM dsp_preset WHERE source='builtin'", r => r.GetString(0)));
        foreach (var (_, name, p) in PurposePresets) if (!have.Contains(name)) Add(name, p);
        // 0.3.7 L7: the four generic presets are replaced - except where a speaker still uses one (then it stays, so nothing changes under it)
        foreach (var old in OldGenericPresets)
        {
            // 0.4.4 F6: still used -> the user's own saved preset (no sound change), renamed when it would read as a duplicate of a built-in ("Bass boost" vs "Bass Boost")
            var dup = PurposePresets.Any(x => string.Equals(x.Name, old, StringComparison.OrdinalIgnoreCase));
            _db.Exec("UPDATE dsp_preset SET source='user', name=$nn WHERE source='builtin' AND name=$n AND (id IN (SELECT dsp_preset_id FROM output_device_dsp WHERE dsp_preset_id IS NOT NULL) OR id IN (SELECT dsp_preset_id FROM speaker_profile WHERE dsp_preset_id IS NOT NULL))",
                ("$n", old), ("$nn", dup ? old + " (saved)" : old));
        }
        foreach (var old in OldGenericPresets)
            _db.Exec("DELETE FROM dsp_preset WHERE source='builtin' AND name=$n AND id NOT IN (SELECT dsp_preset_id FROM output_device_dsp WHERE dsp_preset_id IS NOT NULL) AND id NOT IN (SELECT dsp_preset_id FROM speaker_profile WHERE dsp_preset_id IS NOT NULL)", ("$n", old));
        // 0.4.2: retired purpose presets: still used -> become the user's own saved preset (no data loss); unused -> removed
        foreach (var gone in RetiredPresets)
        {
            _db.Exec("UPDATE dsp_preset SET source='user' WHERE source='builtin' AND name=$n AND (id IN (SELECT dsp_preset_id FROM output_device_dsp WHERE dsp_preset_id IS NOT NULL) OR id IN (SELECT dsp_preset_id FROM speaker_profile WHERE dsp_preset_id IS NOT NULL))", ("$n", gone));
            _db.Exec("DELETE FROM dsp_preset WHERE source='builtin' AND name=$n", ("$n", gone));
        }
    }

    private static PresetRow Map(Microsoft.Data.Sqlite.SqliteDataReader r) =>
        new(r.GetInt64(0), r.GetString(1), r.GetInt32(2), r.GetString(3), JsonDocument.Parse(r.GetString(4)).RootElement.Clone(), r.GetString(5));

    private const string Cols = "id,name,revision,source,json,updated_at";
    public List<PresetRow> Presets() => _db.Query($"SELECT {Cols} FROM dsp_preset ORDER BY source DESC, name COLLATE NOCASE", Map);
    public PresetRow? Get(long id) => _db.Query($"SELECT {Cols} FROM dsp_preset WHERE id=$i", Map, ("$i", id)).FirstOrDefault();

    public static (DspPreset? Preset, string? Error) Parse(JsonElement e)
    {
        try
        {
            if (e.ValueKind != JsonValueKind.Object) return (null, "preset must be a JSON object");
            if (e.GetRawText().Length > 8192) return (null, "preset is too large");
            var p = JsonSerializer.Deserialize<DspPreset>(e.GetRawText(), J);
            // 0.8.0 batch 6: an FIR is kept by its hash (taps live in the FIR store, see ImportFir); a preset never carries taps itself
            return p == null ? (null, "empty preset") : (p.Normalize() is var n ? n with { Fir = n.Fir with { Taps = null } } : null, null);
        }
        catch (Exception ex) { return (null, "invalid preset: " + ex.Message); }
    }

    public (long? Id, string? Error) Create(string name, JsonElement json)
    {
        name = (name ?? "").Trim(); if (name.Length is 0 or > 60) return (null, "name must be 1-60 characters");
        var (p, err) = Parse(json); if (p == null) return (null, err);
        var now = DateTimeOffset.UtcNow.ToString("O");
        return (_db.Insert("INSERT INTO dsp_preset(name,source,json,created_at,updated_at) VALUES($n,'user',$j,$t,$t)", ("$n", name), ("$j", JsonSerializer.Serialize(p with { Name = name }, J)), ("$t", now)), null);
    }

    public string? Update(long id, string? name, JsonElement? json)
    {
        var row = Get(id); if (row == null) return "not found";
        if (row.Source == "builtin") return "built-in presets cannot be edited - duplicate it first";
        DspPreset? p = null;
        if (json is JsonElement je) { var (pp, err) = Parse(je); if (pp == null) return err; p = pp; }
        var nm = string.IsNullOrWhiteSpace(name) ? row.Name : name.Trim(); if (nm.Length > 60) return "name too long";
        var final = (p ?? JsonSerializer.Deserialize<DspPreset>(row.Json.GetRawText(), J)!) with { Name = nm };
        _db.Exec("UPDATE dsp_preset SET name=$n,json=$j,revision=revision+1,updated_at=$t WHERE id=$i", ("$n", nm), ("$j", JsonSerializer.Serialize(final, J)), ("$t", DateTimeOffset.UtcNow.ToString("O")), ("$i", id));
        foreach (var dev in DevicesUsing(id)) DeviceChanged?.Invoke(dev);
        return null;
    }

    public string? Delete(long id)
    {
        var row = Get(id); if (row == null) return "not found"; if (row.Source == "builtin") return "built-in presets cannot be deleted";
        var devs = DevicesUsing(id);
        _db.Exec("UPDATE output_device_dsp SET dsp_preset_id=NULL, updated_at=$t WHERE dsp_preset_id=$i", ("$t", DateTimeOffset.UtcNow.ToString("O")), ("$i", id));
        _db.Exec("DELETE FROM dsp_preset WHERE id=$i", ("$i", id));
        foreach (var d in devs) DeviceChanged?.Invoke(d);
        return null;
    }

    private List<string> DevicesUsing(long presetId) => _db.Query("SELECT output_device_id FROM output_device_dsp WHERE dsp_preset_id=$i", r => r.GetString(0), ("$i", presetId));

    public Assignment? AssignmentFor(string deviceKey) => _db.Query("SELECT output_device_id,dsp_preset_id,enabled,bypass,updated_at FROM output_device_dsp WHERE output_device_id=$d",
        r => new Assignment(r.GetString(0), r.IsDBNull(1) ? null : r.GetInt64(1), r.GetInt32(2) != 0, r.GetInt32(3) != 0, DateTimeOffset.Parse(r.GetString(4)).UtcTicks / 10_000), ("$d", deviceKey)).FirstOrDefault();

    public string? Assign(string deviceKey, long? presetId, bool enabled, bool bypass)
    {
        if (presetId != null && Get(presetId.Value) == null) return "preset not found";
        _db.Exec("INSERT INTO output_device_dsp(output_device_id,dsp_preset_id,enabled,bypass,updated_at) VALUES($d,$p,$e,$b,$t) ON CONFLICT(output_device_id) DO UPDATE SET dsp_preset_id=$p,enabled=$e,bypass=$b,updated_at=$t",
            ("$d", deviceKey), ("$p", presetId), ("$e", enabled ? 1 : 0), ("$b", bypass ? 1 : 0), ("$t", DateTimeOffset.UtcNow.ToString("O")));
        DeviceChanged?.Invoke(deviceKey); return null;
    }

    /// <summary>What a player should apply for this device (null preset = flat).</summary>
    public (long Revision, bool Bypass, JsonElement? Preset) Effective(string deviceKey)
    {
        var a = AssignmentFor(deviceKey);
        if (a == null || !a.Enabled || a.PresetId == null) return (a?.Revision ?? 0, a?.Bypass ?? false, null);
        var row = Get(a.PresetId.Value); if (row == null) return (a.Revision, a.Bypass, null);
        return (Math.Max(a.Revision, row.Revision) * 1000 + row.Revision, a.Bypass, row.Json);
    }

    // ---------------- 0.8.0 batch 6: imports + the FIR store ----------------
    public const string FirKeyPrefix = "dsp.fir.";
    private sealed record FirBlob(string? Name, int Rate, int Channels, string Taps);

    /// <summary>A REW "Filter Settings" / Equalizer APO text -> room correction bands (not saved: the page puts them in the preset).</summary>
    public static object ImportRew(string text, string? name)
    {
        var r = RewImport.Parse(text ?? "");
        if (r.Bands.Length == 0) return new { ok = false, error = "No filters found. Export from REW with \"Save filter settings as text\" (EQ window), or use an Equalizer APO config file.", notes = r.Notes };
        var room = new RoomCorrection(true, string.IsNullOrWhiteSpace(name) ? "Imported room EQ" : name, r.Equaliser != null ? "REW (" + r.Equaliser + ")" : "REW / APO", r.PreampDb, r.Bands).Normalize();
        return new { ok = true, room, notes = r.Notes };
    }

    /// <summary>An FIR file (WAV or text) -> stored under its hash; returns the preset's <see cref="FirSettings"/> (without taps).</summary>
    public (FirSettings? Fir, string? Error, int TrimmedFrom) ImportFir(byte[] data, string? name)
    {
        var r = FirImport.Parse(data, name);
        if (r.Taps == null) return (null, r.Error ?? "not an FIR file", 0);
        var taps = FirSettings.Encode(r.Taps);
        var hash = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.ASCII.GetBytes(taps)))[..16].ToLowerInvariant();
        var nm = string.IsNullOrWhiteSpace(name) ? "FIR filter" : Path.GetFileNameWithoutExtension(name.Trim());
        _db.SetSetting(FirKeyPrefix + hash, JsonSerializer.Serialize(new FirBlob(nm, r.Rate, r.Taps.Length, taps), J));
        return (new FirSettings(true, nm, r.Rate, r.Taps.Length, null, hash).Normalize(), null, r.TrimmedFrom);
    }

    /// <summary>The preset with its FIR taps filled in from the store (null taps when the hash is unknown: the FIR is then off).</summary>
    public DspPreset WithTaps(DspPreset p)
    {
        if (!p.Fir.Enabled || string.IsNullOrEmpty(p.Fir.Hash)) return p;
        try
        {
            var raw = _db.Setting(FirKeyPrefix + p.Fir.Hash); if (string.IsNullOrEmpty(raw)) return p with { Fir = p.Fir with { Enabled = false } };
            var b = JsonSerializer.Deserialize<FirBlob>(raw, J)!; return p with { Fir = p.Fir with { Taps = b.Taps, Rate = b.Rate, Channels = b.Channels } };
        }
        catch { return p with { Fir = p.Fir with { Enabled = false } }; }
    }

    /// <summary>A preset JSON for a player: the FIR taps inlined (the player has no store).</summary>
    public JsonElement? ForPlayer(JsonElement? preset)
    {
        if (preset is not JsonElement e || e.ValueKind != JsonValueKind.Object || !e.TryGetProperty("fir", out var f) || f.ValueKind != JsonValueKind.Object || !f.TryGetProperty("hash", out var h) || h.ValueKind != JsonValueKind.String) return preset;
        try { var p = JsonSerializer.Deserialize<DspPreset>(e.GetRawText(), J)!; return JsonSerializer.SerializeToElement(WithTaps(p), J); } catch { return preset; }
    }

    /// <summary>0.8.0 batch 6: the graph for a stored preset - taps from the store, plus what the EQ screen shows about the FIR
    /// (taps, rate, channels, the delay it adds, or missing when the preset names an FIR this server does not have).</summary>
    public object ResponseFor(DspPreset p)
    {
        var w = WithTaps(p); var info = WithTaps(p with { Fir = p.Fir with { Enabled = true } }); var taps = info.Fir.Decode();   // info even while the FIR is switched off
        object? fir = null;
        if (!string.IsNullOrEmpty(p.Fir.Hash))
        {
            if (taps == null) fir = new { missing = true };
            else
            {
                int peak = 0; var t = taps[0]; for (int i = 1; i < t.Length; i++) if (Math.Abs(t[i]) > Math.Abs(t[peak])) peak = i;
                fir = new { missing = false, taps = t.Length, rate = info.Fir.Rate, channels = taps.Length, latencyMs = Math.Round((FirConvolver.Block + peak) * 1000.0 / info.Fir.Rate, 1) };
            }
        }
        var hz = Enumerable.Range(0, 96).Select(i => 20 * Math.Pow(1000, i / 95.0)).ToArray();
        var db = DspChain.Response(w.Normalize(), 48000, hz);
        return new { hz = hz.Select(x => Math.Round(x, 1)), db = db.Select(x => Math.Round(double.IsFinite(x) ? x : 0, 2)), preGainDb = Math.Round(new DspProgram(w.Normalize(), 48000, 100).PreGainDb, 2), fir };
    }

    public static object Response(DspPreset p, int points = 96, int rate = 48000)
    {
        var hz = Enumerable.Range(0, points).Select(i => 20 * Math.Pow(1000, i / (double)(points - 1))).ToArray();
        var db = DspChain.Response(p.Normalize(), rate, hz);
        return new { hz = hz.Select(x => Math.Round(x, 1)), db = db.Select(x => Math.Round(double.IsFinite(x) ? x : 0, 2)), preGainDb = Math.Round(new DspProgram(p.Normalize(), rate, 100).PreGainDb, 2) };
    }
}
