using System.Text.Json;
namespace WavWiz.Server.Zones;

/// <summary>0.8.0 per-output bit-perfect: which outputs (output_device ids) play the music untouched at its own rate (WASAPI exclusive on Windows,
/// the ALSA hw device on Linux), and how their volume works. Saved in the setting "bitperfect.outputs" as {"&lt;deviceId&gt;":{"volume":"dac"|"fixed"}}.
/// While an output is bit-perfect its EQ / room correction / software volume are bypassed (they would change the samples) and the zone's other
/// speakers get the normal 48 / 96 kHz copy on the same timeline.</summary>
public static class BitPerfect
{
    public const string Key = "bitperfect.outputs";
    public sealed record Pref(string Volume = "dac");
    public static readonly string[] Volumes = { "dac", "fixed" };

    public static Dictionary<string, Pref> Parse(string? json)
    {
        var d = new Dictionary<string, Pref>(StringComparer.Ordinal);
        if (string.IsNullOrWhiteSpace(json)) return d;
        try
        {
            using var doc = JsonDocument.Parse(json);
            if (doc.RootElement.ValueKind != JsonValueKind.Object) return d;
            foreach (var p in doc.RootElement.EnumerateObject())
            {
                var v = p.Value.ValueKind == JsonValueKind.Object && p.Value.TryGetProperty("volume", out var vv) && vv.ValueKind == JsonValueKind.String ? vv.GetString() : null;
                d[p.Name] = new Pref(Array.IndexOf(Volumes, v) >= 0 ? v! : "dac");
            }
        }
        catch (JsonException) { }
        return d;
    }
    public static string Serialize(Dictionary<string, Pref> d) => JsonSerializer.Serialize(d.ToDictionary(k => k.Key, k => new { volume = k.Value.Volume }));

    /// <summary>Why an output cannot be bit-perfect (null = it can). Bluetooth re-encodes (SBC / AAC / aptX); web, AirPlay, Cast and DLNA speakers are not
    /// a local sound card; an older player does not know the mode.</summary>
    public static string? CannotReason(string kind, string playerId, bool playerSpeaks)
    {
        if (playerId.StartsWith("web-", StringComparison.Ordinal) || string.Equals(kind, "web", StringComparison.OrdinalIgnoreCase))
            return "Browser speakers can't use bit-perfect output.";
        if (playerId.StartsWith("airplay:", StringComparison.Ordinal) || playerId.StartsWith("cast:", StringComparison.Ordinal) || playerId.StartsWith("dlna:", StringComparison.Ordinal))
            return "Only a USB DAC or sound card on a WavWiz Player can be bit-perfect.";
        if (string.Equals(kind, "bluetooth", StringComparison.OrdinalIgnoreCase)) return "Bluetooth always re-encodes the sound, so it can't be bit-perfect.";
        if (!playerSpeaks) return "Update WavWiz Player on this PC to 0.8.0 to use bit-perfect.";
        return null;
    }
    /// <summary>The player's report ("on:44100:exclusive" / "off:reason") as words for the card.</summary>
    public static string? Describe(string? status)
    {
        if (string.IsNullOrEmpty(status)) return null;
        var p = status.Split(':', 3);
        if (p[0] == "on" && p.Length >= 2 && int.TryParse(p[1], out var r)) return $"Bit-perfect {r / 1000.0:0.#} kHz" + (p.Length > 2 && p[2].Length > 0 ? $" ({p[2]})" : "");
        if (p[0] == "off") return "Bit-perfect not active" + (p.Length > 1 && p[1].Length > 0 ? ": " + string.Join(':', p[1..]) : "");
        return status;
    }
}
