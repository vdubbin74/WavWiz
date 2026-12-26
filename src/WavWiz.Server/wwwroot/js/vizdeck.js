// 0.8.1: Octave EQ - a second Graphic EQ look, drawn like a hi-fi deck's analyzer panel (Canvas 2D, no WebGL, so it runs the same on a Pi, a TV
// browser or a phone). Ten wide octave columns (31 Hz .. 16 kHz, the same bands as the EQ sliders) built from chunky rounded LED blocks that
// light in three zones (main color, second color, hot peak zone), a floating peak-hold block per column, a dB scale on the left and the frequency
// under every column. The existing Graphic EQ is the many-thin-bar GPU look; this one is the labeled, console-style one.
import { EQ_HZ } from './vizmath.js';
import { colors2d, rgba, mixc, WHITE, rrect, label } from './viz2d.js';

export const OCT_LABELS = ['31', '62', '125', '250', '500', '1k', '2k', '4k', '8k', '16k'];
/** The analyzer's 64 log bands span 40 Hz .. 16 kHz; centre of band b. */
export const bandHz = b => 40 * Math.pow(400, (b + 0.5) / 64);
/** For each octave column the analyzer bands whose centre lies inside it (fc/sqrt2 .. fc*sqrt2); a column that owns none takes the nearest band. */
export const OCT_GROUPS = EQ_HZ.map(fc => {
  const lo = fc / Math.SQRT2, hi = fc * Math.SQRT2, ids = [];
  for (let b = 0; b < 64; b++) { const c = bandHz(b); if (c >= lo && c < hi) ids.push(b); }
  if (!ids.length) { let best = 0; for (let b = 1; b < 64; b++) if (Math.abs(Math.log(bandHz(b) / fc)) < Math.abs(Math.log(bandHz(best) / fc))) best = b; ids.push(best); }
  return ids;
});
/** 64 analyzer bands (0..1) -> 10 octave column levels (0..1): mostly the loudest band in the octave, a little of the average. Pure; unit-tested. */
export function octaveLevels(bands, out = new Float64Array(10)) {
  for (let i = 0; i < 10; i++) {
    let m = 0, s = 0; const ids = OCT_GROUPS[i];
    for (const b of ids) { const v = bands?.[b] || 0; if (v > m) m = v; s += v; }
    out[i] = 0.62 * m + 0.38 * s / ids.length;
  }
  return out;
}
/** Printed dB ticks, and where they sit on the 0..1 column height (the analyzer's own scale: 0 dB at the top, 58 dB floor). */
export const DB_TICKS = [0, -6, -12, -24, -36, -48];
export const dbPos = db => Math.max(0, Math.min(1, 1 + db / 58));
/** How many lit blocks (whole) and the glow of the one above for a column level, on `n` blocks. Pure. */
export const litBlocks = (v, n) => { const x = Math.max(0, Math.min(1, v)) * n, whole = Math.floor(x); return { whole: Math.min(n, whole), part: whole >= n ? 0 : x - whole }; };

export class OctaveEqScene {
  constructor(opts = {}) {
    this.kind = '2d'; this.preview = !!opts.preview; this.transparent = !!opts.transparent; this.t = 0; this.v = new Float64Array(10); this.raw = new Float64Array(10); this.cap = new Float64Array(10); this.capV = new Float64Array(10); this.capHold = new Float64Array(10);
    this.configure(opts);
  }
  configure({ settings, theme, q } = {}) {
    if (settings) this.settings = settings; if (theme) this.theme = theme; if (q) this.low = q.tier === 'low' || q.tier === 'min' || q.tier === 'tiny';
    if (settings?.noGlow !== undefined) this.low = !!settings.noGlow;
    this.fx = this.settings?.fx || {}; this.C = colors2d(this.settings || {}, this.theme || {});
  }
  draw2d(ctx, w, h, dt, f) {
    const s = this.settings || {}, fx = this.fx, C = this.C, ds = dt / 1000, k = dt / 16.7, I = s.intensity ?? 1, speed = s.speed ?? 1; this.t += ds;
    const gainH = (0.72 + 0.4 * I) * (fx.gain ?? 1), capK = fx.caps ?? 0.5, glowK = fx.glow ?? 0.6, mode = fx.labels || 'full';
    // ---- levels: 64 bands -> 10 octave columns, fast attack, gravity fall (same feel as the Graphic EQ)
    octaveLevels(f.bands, this.raw);
    const hold = capK * 900, fall = 1.4 * speed;
    for (let i = 0; i < 10; i++) {
      const lowEnd = i < 3 ? (f.punch || 0) * 0.3 * (1 - i / 3) : 0;
      const target = f.idle ? 0.06 + 0.05 * (1 + Math.sin(this.t * 1.6 + i * 0.7)) : Math.min(1, this.raw[i] * gainH * (0.9 + 0.12 * i / 9) + lowEnd);
      const v = this.v[i]; this.v[i] = target > v ? v + (target - v) * Math.min(1, 0.66 * k * Math.max(0.5, speed)) : Math.max(target, v - ds * fall * (0.4 + v));
      if (this.v[i] >= this.cap[i]) { this.cap[i] = this.v[i]; this.capV[i] = 0; this.capHold[i] = hold; }
      else if ((this.capHold[i] -= dt) <= 0) { this.capV[i] += ds * 2.0; this.cap[i] = Math.max(this.v[i], this.cap[i] - this.capV[i] * ds); }
    }
    // ---- panel
    ctx.save(); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    const bg = ctx.createLinearGradient(0, 0, 0, h), tint = mixc(C.p, [8, 10, 14], 0.93), tint2 = mixc(C.s, [6, 8, 11], 0.95);
    bg.addColorStop(0, rgba(mixc(tint, [14, 17, 22], 0.4), 1)); bg.addColorStop(1, rgba(tint2, 1)); if (this.transparent) ctx.clearRect(0, 0, w, h); else { ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h); }   // HWMP-117: no dark panel in full-screen Now Playing
    const u = Math.min(w, h), tiny = w < 330 || h < 190, fs = Math.max(8, Math.min(u * 0.04, w / 10 * 0.27, 17)), pad = Math.max(6, u * 0.035);
    const showScale = mode === 'full' && !tiny, showFreq = mode !== 'none', showTitle = h > 200 && w > 300 && mode !== 'none';
    const titleH = showTitle ? fs * 2.1 : 0, freqH = showFreq ? fs * 2.2 : 0, gutter = showScale ? fs * 3.1 : 0;
    const x0 = pad + gutter, x1 = w - pad, yTop = pad * 0.6 + titleH + (showTitle ? 0 : fs * 0.3), yBot = h - pad * 0.7 - freqH, H = yBot - yTop, colW = (x1 - x0) / 10;
    const label3 = rgba(WHITE, 0.5), dim = rgba(WHITE, 0.22);
    if (showTitle) {
      label(ctx, 'OCTAVE EQ', x0 + 2, pad * 0.6 + fs * 0.9, fs * 0.95, rgba(mixc(C.p, WHITE, 0.55), 0.9), { align: 'left', bold: true, ls: fs * 0.22 });
      label(ctx, '10 BAND', x0 + 2 + fs * 8.2, pad * 0.6 + fs * 0.9, fs * 0.8, dim, { align: 'left', ls: fs * 0.12 });
    }
    // dB guide lines + scale
    ctx.lineWidth = 1; ctx.textBaseline = 'middle';
    for (const db of DB_TICKS) {
      const y = Math.round(yBot - dbPos(db) * H) + 0.5;
      ctx.strokeStyle = rgba(WHITE, db === 0 ? 0.10 : 0.05); ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.stroke();
      if (showScale) label(ctx, db === 0 ? '0 dB' : String(db), x0 - fs * 0.55, y, fs * 0.82, label3, { align: 'right' });
    }
    // ---- columns: chunky rounded LED blocks in three zones
    const segN = Math.max(8, Math.round((fx.segs ?? 16) * (this.preview || tiny ? 0.75 : 1))), sh = H / segN, sg = Math.max(1, sh * 0.2), bw = colW * 0.66, rad = Math.min(bw * 0.14, (sh - sg) * 0.32);
    const zoneCol = uu => uu < 0.56 ? mixc(C.p, WHITE, uu * 0.1) : uu < 0.8 ? mixc(C.s, WHITE, (uu - 0.56) * 0.2) : C.hot;   // three clean zones (main, second, hot), each a touch lighter toward the top
    for (let i = 0; i < 10; i++) {
      const cx = x0 + colW * (i + 0.5), bx = cx - bw / 2, v = this.v[i], { whole, part } = litBlocks(v, segN);
      for (let j = 0; j < segN; j++) {
        const yb = yBot - j * sh, yt = yb - sh + sg, uu = (j + 0.5) / segN, c = zoneCol(uu), on = j < whole;
        if (on || (j === whole && part > 0.05)) {
          const a = on ? 0.96 : 0.25 + 0.7 * part, g = ctx.createLinearGradient(0, yt, 0, yb - sg * 0.2);
          g.addColorStop(0, rgba(mixc(c, WHITE, 0.32), a)); g.addColorStop(0.5, rgba(c, a)); g.addColorStop(1, rgba(mixc(c, [0, 0, 0], 0.22), a));
          rrect(ctx, bx, yt, bw, yb - yt - sg * 0.2, rad); ctx.fillStyle = g; ctx.fill();
        } else { rrect(ctx, bx, yt, bw, yb - yt - sg * 0.2, rad); ctx.fillStyle = rgba(WHITE, this.transparent ? 0.09 : 0.045); ctx.fill(); }   // unlit cells: faint glass over the album-art backdrop
      }
      if (glowK > 0.02 && !f.idle && v > 0.05) {
        const gy = yBot - v * H, gr = bw * (1.2 + 0.7 * glowK), gc = zoneCol(Math.min(1, v)), gg = ctx.createRadialGradient(cx, gy, 0, cx, gy, gr);
        gg.addColorStop(0, rgba(gc, 0.30 * glowK * I * v)); gg.addColorStop(1, rgba(gc, 0));
        ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = gg; ctx.fillRect(cx - gr, gy - gr, gr * 2, gr * 2); ctx.globalCompositeOperation = 'source-over';
      }
      // peak-hold block: one block that floats above the column, then falls
      if (capK > 0.02 && this.cap[i] > 0.03) {
        const cs = Math.min(segN - 1, Math.floor(this.cap[i] * segN));
        if (cs >= whole) { const yb = yBot - cs * sh, yt = yb - sh + sg; rrect(ctx, bx, yt, bw, Math.max(2, (yb - yt) * 0.55), rad * 0.6); ctx.fillStyle = rgba(C.cap, 0.95); ctx.fill();
          if (!this.low) { ctx.globalCompositeOperation = 'lighter'; rrect(ctx, bx - 1, yt - 1, bw + 2, Math.max(2, (yb - yt) * 0.55) + 2, rad); ctx.fillStyle = rgba(C.cap, 0.12 * glowK); ctx.fill(); ctx.globalCompositeOperation = 'source-over'; } }
      }
      if (showFreq) {
        const lit = Math.min(1, v * 1.4);
        label(ctx, OCT_LABELS[i], cx, yBot + fs * 1.15, fs, rgba(mixc([140, 148, 158], mixc(C.p, WHITE, 0.55), lit), 0.55 + 0.4 * lit), { bold: true });
      }
    }
    if (showFreq && !tiny) label(ctx, 'Hz', x0 - fs * 0.55, yBot + fs * 1.15, fs * 0.82, dim, { align: 'right' });
    ctx.restore();
  }
}
