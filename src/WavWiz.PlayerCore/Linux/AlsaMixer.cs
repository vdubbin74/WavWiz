using System.Runtime.InteropServices;
namespace WavWiz.PlayerCore.Linux;

/// <summary>0.8.0 bit-perfect "DAC volume" on Linux: the card's own playback control (ALSA simple mixer, e.g. a USB DAC's "PCM" / "Master"),
/// so the samples stay untouched and the DAC does the volume. Uses dB when the control reports it (same curve as the WavWiz volume: 0.5 dB a step,
/// 100 % = 0 dB), else the raw range. UNVERIFIED on real hardware (written against the alsa-lib docs).</summary>
public sealed class AlsaMixer : IDisposable
{
    private IntPtr _m; private readonly IntPtr _e; private readonly bool _db; private readonly bool _switch; private readonly long _min, _max;
    public bool Ok => _e != IntPtr.Zero;
    public string? Control { get; }
    public static readonly string[] Preferred = { "PCM", "Master", "Speaker", "Headphone", "Digital" };

    private AlsaMixer(IntPtr m, IntPtr e, string? name)
    {
        _m = m; _e = e; Control = name; if (e == IntPtr.Zero) return;
        _switch = AlsaNative.snd_mixer_selem_has_playback_switch(e) != 0;
        if (AlsaNative.snd_mixer_selem_get_playback_dB_range(e, out var a, out var b) >= 0 && b > a) { _db = true; _min = a; _max = b; }
        else if (AlsaNative.snd_mixer_selem_get_playback_volume_range(e, out var c, out var d) >= 0 && d > c) { _min = c; _max = d; }
    }
    /// <summary>card = "hw:CARD=Device" (the hw name without the device).</summary>
    public static AlsaMixer? TryOpen(string card)
    {
        if (!AlsaNative.Available) return null;
        try
        {
            if (AlsaNative.snd_mixer_open(out var m, 0) < 0) return null;
            if (AlsaNative.snd_mixer_attach(m, card) < 0 || AlsaNative.snd_mixer_selem_register(m, IntPtr.Zero, IntPtr.Zero) < 0 || AlsaNative.snd_mixer_load(m) < 0) { AlsaNative.snd_mixer_close(m); return null; }
            var all = new List<(IntPtr E, string N)>();
            for (var e = AlsaNative.snd_mixer_first_elem(m); e != IntPtr.Zero; e = AlsaNative.snd_mixer_elem_next(e))
                if (AlsaNative.snd_mixer_selem_has_playback_volume(e) != 0) all.Add((e, Marshal.PtrToStringUTF8(AlsaNative.snd_mixer_selem_get_name(e)) ?? ""));
            var pick = Pick(all.Select(x => x.N).ToList());
            return new AlsaMixer(m, pick < 0 ? IntPtr.Zero : all[pick].E, pick < 0 ? null : all[pick].N);
        }
        catch (DllNotFoundException) { return null; }
        catch (EntryPointNotFoundException) { return null; }
    }
    /// <summary>Which control to use: the preferred names first, else the first playback volume. Pure.</summary>
    public static int Pick(IReadOnlyList<string> names)
    {
        foreach (var p in Preferred) { int i = names.ToList().FindIndex(n => string.Equals(n, p, StringComparison.OrdinalIgnoreCase)); if (i >= 0) return i; }
        return names.Count > 0 ? 0 : -1;
    }
    /// <summary>The control value for a WavWiz volume percent. dB controls get 0.01 dB units on the WavWiz curve (clamped to the control); raw ones a linear share.</summary>
    public static long ValueFor(double percent, bool db, long min, long max)
    {
        percent = Math.Clamp(percent, 0, 100);
        if (db) return percent <= 0 ? min : Math.Clamp((long)Math.Round(-(100 - percent) * 0.5 * 100), min, Math.Min(max, 0) < min ? max : Math.Min(max, 0));
        return min + (long)Math.Round((max - min) * percent / 100.0);
    }
    public void Set(double percent, bool muted)
    {
        if (!Ok) return;
        var v = ValueFor(percent, _db, _min, _max);
        if (_db) AlsaNative.snd_mixer_selem_set_playback_dB_all(_e, (nint)v, 0); else AlsaNative.snd_mixer_selem_set_playback_volume_all(_e, (nint)v);
        if (_switch) AlsaNative.snd_mixer_selem_set_playback_switch_all(_e, muted ? 0 : 1);
        else if (muted) { if (_db) AlsaNative.snd_mixer_selem_set_playback_dB_all(_e, (nint)_min, 0); else AlsaNative.snd_mixer_selem_set_playback_volume_all(_e, (nint)_min); }
    }
    public void Dispose() { if (_m != IntPtr.Zero) { try { AlsaNative.snd_mixer_close(_m); } catch { } _m = IntPtr.Zero; } }
}
