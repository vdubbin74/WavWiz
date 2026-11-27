using System.Globalization;
using System.Text.RegularExpressions;
namespace WavWiz.Dsp;

/// <summary>0.8.0 batch 6: REW "Filter Settings" text export and Equalizer APO config lines -> parametric bands. Pure.
/// Understands PK / PEQ, LS / HS (+ "6dB" / "12dB" slopes), LSC / HSC / LSQ / HSQ (with Q), LP / HP / LPQ / HPQ, NO (notch), Q or "BW Oct",
/// "Preamp: x dB", OFF / None lines, and a comma as the decimal mark. All-pass / band-pass are skipped with a note.</summary>
public static class RewImport
{
    public sealed record Result(PeqBand[] Bands, double PreampDb, string? Equaliser, List<string> Notes);
    private static readonly Regex FilterLine = new(@"^\s*Filter\s*\d*\s*:\s*(ON|OFF)\s+([A-Za-z]+)(?:\s+(\d+)\s*dB)?(.*)$", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
    private static readonly Regex Fc = new(@"Fc\s+(-?[\d.]+)\s*(k?Hz)", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
    private static readonly Regex Gain = new(@"Gain\s+(-?[\d.]+)\s*dB", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
    private static readonly Regex Qv = new(@"\bQ\s+([\d.]+)", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
    private static readonly Regex Bw = new(@"BW\s*Oct\s+([\d.]+)", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
    private static readonly Regex Pre = new(@"^\s*Preamp\s*:\s*(-?[\d.]+)\s*dB", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
    private static readonly Regex Eqz = new(@"^\s*Equali[sz]er\s*:\s*(.+)$", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
    private static readonly Regex DecComma = new(@"(\d),(\d)", RegexOptions.CultureInvariant);

    public static Result Parse(string text)
    {
        var bands = new List<PeqBand>(); var notes = new List<string>(); double pre = 0; string? eqz = null; int skipped = 0;
        foreach (var raw in (text ?? "").Replace("\r", "").Split('\n'))
        {
            var line = DecComma.Replace(raw, "$1.$2");
            if (Pre.Match(line) is { Success: true } pm) { pre += D(pm.Groups[1].Value); continue; }
            if (Eqz.Match(line) is { Success: true } em) { eqz = em.Groups[1].Value.Trim(); continue; }
            var m = FilterLine.Match(line); if (!m.Success) continue;
            var on = m.Groups[1].Value.Equals("ON", StringComparison.OrdinalIgnoreCase); var t = m.Groups[2].Value.ToUpperInvariant(); var rest = m.Groups[4].Value;
            int slope = m.Groups[3].Success ? int.Parse(m.Groups[3].Value, CultureInfo.InvariantCulture) : 12;
            if (t is "NONE") continue;
            var fc = Fc.Match(rest); if (!fc.Success) { skipped++; continue; }
            double hz = D(fc.Groups[1].Value) * (fc.Groups[2].Value.StartsWith("k", StringComparison.OrdinalIgnoreCase) ? 1000 : 1);
            double gain = Gain.Match(rest) is { Success: true } g ? D(g.Groups[1].Value) : 0;
            double? q = Qv.Match(rest) is { Success: true } qm ? D(qm.Groups[1].Value) : Bw.Match(rest) is { Success: true } bm ? QFromOct(D(bm.Groups[1].Value)) : null;
            string? type = t switch
            {
                "PK" or "PEQ" or "MODAL" => "peak",
                "LS" or "LSC" or "LSQ" or "LSF" => "lowshelf",
                "HS" or "HSC" or "HSQ" or "HSF" => "highshelf",
                "LP" or "LPQ" or "LPF" => "lowpass",
                "HP" or "HPQ" or "HPF" => "highpass",
                "NO" or "NOTCH" => "notch",
                _ => null,
            };
            if (type == null) { notes.Add($"Skipped a {t} filter at {hz:0.#} Hz (WavWiz has no {t} type)."); continue; }
            double qq = q ?? type switch { "peak" => 1.0, "notch" => 30, _ => slope == 6 && type.EndsWith("shelf") ? 0.5 : 0.707 };
            if (bands.Count >= RoomCorrection.Max) { notes.Add($"Only the first {RoomCorrection.Max} filters were taken."); break; }
            bands.Add(new PeqBand(on, type, hz, gain, qq).Normalize());
        }
        if (skipped > 0) notes.Add($"{skipped} filter line(s) without a frequency were skipped.");
        return new Result(bands.ToArray(), Math.Clamp(pre, -24, 6), eqz, notes);
    }

    /// <summary>Bandwidth in octaves -> Q.</summary>
    public static double QFromOct(double n) { n = Math.Clamp(n, 0.01, 10); var p = Math.Pow(2, n); return Math.Sqrt(p) / (p - 1); }
    private static double D(string s) => double.TryParse(s, NumberStyles.Float, CultureInfo.InvariantCulture, out var v) ? v : 0;
}

/// <summary>0.8.0 batch 6: an FIR file -> taps. WAV (16 / 24 / 32-bit PCM or 32-bit float, mono or stereo, WAVE_FORMAT_EXTENSIBLE too) or text
/// (one coefficient per line or comma / space separated; REW "*" header lines and "# ;" comments skipped; "Sample rate" read when given).
/// Silence before and after the response is trimmed (below -120 dB of the peak); more than <see cref="FirSettings.MaxTaps"/> taps is refused.</summary>
public static class FirImport
{
    public sealed record Result(float[][]? Taps, int Rate, string? Error, int TrimmedFrom = 0);
    public const string TooLong = "This FIR filter has {0:N0} taps per channel; WavWiz takes up to {1:N0}. Export it shorter (for example 16k taps at 48 kHz in REW or rePhase).";

    public static Result Parse(ReadOnlySpan<byte> data, string? fileName = null)
    {
        if (data.Length >= 12 && data[..4].SequenceEqual("RIFF"u8) && data.Slice(8, 4).SequenceEqual("WAVE"u8)) return Finish(Wav(data, out var rate, out var err), rate, err);
        if (data.Length == 0) return new(null, 0, "The file is empty.");
        string text; try { text = System.Text.Encoding.UTF8.GetString(data); } catch { return new(null, 0, "Not a WAV or text FIR file."); }
        if (text.IndexOf('\0') >= 0) return new(null, 0, "Not a WAV or text FIR file.");
        var vals = new List<float>(); int r = 48000;
        foreach (var raw in text.Replace("\r", "").Split('\n'))
        {
            var line = raw.Trim(); if (line.Length == 0) continue;
            if (line[0] is '*' or '#' or ';' || char.IsLetter(line[0]))
            {
                var m = Regex.Match(line, @"sample\s*rate\D*(\d{4,6})", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
                if (m.Success) r = int.Parse(m.Groups[1].Value, CultureInfo.InvariantCulture);
                continue;
            }
            foreach (var tok in line.Split(new[] { ' ', '\t', ',', ';' }, StringSplitOptions.RemoveEmptyEntries))
                if (double.TryParse(tok, NumberStyles.Float, CultureInfo.InvariantCulture, out var v) && double.IsFinite(v)) vals.Add((float)v);
                else return new(null, 0, "Line \"" + (line.Length > 40 ? line[..40] + "…" : line) + "\" is not a number.");
        }
        return Finish(vals.Count == 0 ? null : new[] { vals.ToArray() }, r, vals.Count == 0 ? "No coefficients found." : null);
    }

    private static Result Finish(float[][]? t, int rate, string? err)
    {
        if (err != null || t == null) return new(null, rate, err ?? "No coefficients found.");
        if (rate is < 8000 or > 384000) return new(null, rate, $"Sample rate {rate} Hz is not supported.");
        int n0 = t[0].Length; float peak = 0; foreach (var ch in t) foreach (var v in ch) peak = Math.Max(peak, Math.Abs(v));
        if (peak <= 0) return new(null, rate, "The filter is all zeros.");
        float floor = peak * 1e-6f; int a = n0, b = -1;
        foreach (var ch in t) for (int i = 0; i < ch.Length; i++) if (Math.Abs(ch[i]) > floor) { a = Math.Min(a, i); b = Math.Max(b, i); }
        int n = b - a + 1;
        if (n > FirSettings.MaxTaps) return new(null, rate, string.Format(CultureInfo.InvariantCulture, TooLong, n, FirSettings.MaxTaps));
        return new(t.Select(ch => ch[a..(b + 1)]).ToArray(), rate, null, n < n0 ? n0 : 0);
    }

    private static float[][]? Wav(ReadOnlySpan<byte> d, out int rate, out string? err)
    {
        rate = 0; err = null; int fmt = 0, ch = 0, bits = 0; int pos = 12; ReadOnlySpan<byte> pcm = default; bool haveFmt = false;
        while (pos + 8 <= d.Length)
        {
            var id = System.Text.Encoding.ASCII.GetString(d.Slice(pos, 4)); int len = BitConverter.ToInt32(d.Slice(pos + 4, 4)); int body = pos + 8;
            if (len < 0 || body + len > d.Length) len = d.Length - body;
            if (id == "fmt " && len >= 16)
            {
                fmt = BitConverter.ToUInt16(d.Slice(body, 2)); ch = BitConverter.ToUInt16(d.Slice(body + 2, 2)); rate = BitConverter.ToInt32(d.Slice(body + 4, 4)); bits = BitConverter.ToUInt16(d.Slice(body + 14, 2));
                if (fmt == 0xFFFE && len >= 26) fmt = BitConverter.ToUInt16(d.Slice(body + 24, 2));   // extensible: the subformat GUID starts with the format tag
                haveFmt = true;
            }
            else if (id == "data") pcm = d.Slice(body, len);
            pos = body + len + (len & 1);
        }
        if (!haveFmt || pcm.IsEmpty) { err = "The WAV file has no audio."; return null; }
        if (ch is not (1 or 2)) { err = $"The WAV file has {ch} channels; an FIR filter has 1 (both speakers) or 2 (left, right)."; return null; }
        if (!(fmt == 1 && bits is 16 or 24 or 32 || fmt == 3 && bits == 32)) { err = $"WAV format {fmt} / {bits}-bit is not supported (use 16, 24 or 32-bit PCM or 32-bit float)."; return null; }
        int bps = bits / 8, frames = pcm.Length / (bps * ch); var res = new float[ch][];
        for (int c = 0; c < ch; c++) res[c] = new float[frames];
        for (int i = 0; i < frames; i++)
            for (int c = 0; c < ch; c++)
            {
                var s = pcm.Slice((i * ch + c) * bps, bps);
                res[c][i] = fmt == 3 ? BitConverter.ToSingle(s) : bits == 16 ? BitConverter.ToInt16(s) / 32768f : bits == 24 ? ((s[0] | s[1] << 8 | (sbyte)s[2] << 16)) / 8388608f : BitConverter.ToInt32(s) / 2147483648f;
            }
        return res;
    }
}
