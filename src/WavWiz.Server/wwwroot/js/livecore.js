// 0.8.3: pure helpers for the live-radio line ("LIVE · 128 kbps AAC" + a wave that bounces with the vocal / mid range). No DOM, no imports (the node tests load it directly).

/** True for a station (not a phone / AirPlay receiver: those are live too but carry no stream rate or codec). */
export const isRadio = it => !!it && it.kind === 'radio';

/** The label for a live station: "LIVE · 128 kbps AAC"; rate unknown -> "LIVE · AAC"; nothing known -> "LIVE". now = the /stream payload (liveKbps, liveCodec). */
export function liveLabel(now) {
  const k = Number(now?.liveKbps), kb = Number.isFinite(k) && k > 0 ? Math.round(k) + ' kbps' : '', cd = String(now?.liveCodec || '').trim();
  const fmt = [kb, cd].filter(Boolean).join(' ');
  return fmt ? 'LIVE · ' + fmt : 'LIVE';
}

/** The three bands the wave listens to: 500 Hz, 1 kHz and 2 kHz (the vocal / mid range) of the server's 10 octave band bytes (31 Hz ... 16 kHz). */
export const MID_BANDS = [4, 5, 6];
/** Band bytes -> one 0..1 mid-range energy (dB scale like the EQ meters, floor -62 dB). Silence / no data = 0. Pure. */
export function midEnergy(bytes) {
  if (!bytes) return 0; let s = 0, n = 0;
  for (const i of MID_BANDS) { const b = bytes[i] ?? 0; if (!b) continue; const db = b * 72 / 255 - 72 + 1.3 * i; s += Math.min(1, Math.max(0, (db + 62) / 62)); n++; }
  return n ? s / MID_BANDS.length : 0;
}

/** Turns the raw mid energy (it sits high and moves little in mastered music) into a lively 0..1: a fast-attack / slow-release follower, scaled between a slowly
 *  rising floor and a slowly falling peak so quiet and loud stations both move. step(bytes) -> 0..1; reset() on a new song / station. */
export class LiveLevel {
  constructor() { this.reset(); }
  reset() { this.s = 0; this.lo = 1; this.hi = 0; this.v = 0; this.n = 0; }
  step(bytes) {
    const e = midEnergy(bytes);
    if (e <= 0) { this.s += (0 - this.s) * 0.2; this.v = this.s < 0.02 ? 0 : this.v * 0.8; return this.v; }   // silence: settle flat
    this.s += (e - this.s) * (e > this.s ? 0.65 : 0.14);
    const r = Math.max(0.004, 1 / (1 + this.n++));                                  // quick to learn the range in the first moments, then slow
    this.lo = Math.min(this.s, this.lo + (this.s - this.lo) * r); this.hi = Math.max(this.s, this.hi - (this.hi - this.s) * r);
    const span = Math.max(0.12, this.hi - this.lo);
    this.v = 0.15 + 0.85 * Math.min(1, Math.max(0, (this.s - this.lo) / span));   // music always shows a little life, even on a steady passage
    return this.v;
  }
}

/** The fixed shape of the wave: n bars with a calm 0.18..1 envelope (the mockup's look). Pure. */
export function waveEnvelope(n) {
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) out[i] = 0.18 + 0.82 * Math.abs(Math.sin(i * 0.29 + 1.1) * Math.cos(i * 0.071)) * (0.75 + 0.25 * Math.sin(i * 1.7));
  return out;
}
/** Bar heights (0..1 of the wave's height) for one frame. level 0..1 = how hard the mid range hits, t = seconds (a gentle ripple travels along the line).
 *  level 0 = a thin flat line; the static look (Reduce motion / TV) is waveHeights(env, 0.5, 0). Pure; writes into `out`. */
export function waveHeights(env, level, t, out = new Float64Array(env.length)) {
  const lv = Math.min(1, Math.max(0, level)), n = env.length;
  for (let i = 0; i < n; i++) {
    const ripple = 0.78 + 0.22 * Math.sin(i * 0.45 - t * 6.5);
    out[i] = Math.min(1, Math.max(0.06, 0.06 + env[i] * ripple * lv * 0.94));
  }
  return out;
}
