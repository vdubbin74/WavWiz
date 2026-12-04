// 0.8.1: Phosphor scope - an oscilloscope screen (Canvas 2D, no WebGL, so it runs the same on a Pi, a TV browser or a phone). One crisp trace of the
// live waveform, held steady by a rising-edge trigger like a real scope, drawn in a theme gradient (main -> second color) with a soft beam glow and
// phosphor afterglow, over a graticule with a tick-marked center cross and a TRIG'D lamp. Kicks brighten the beam and the grid. Calm when idle.
import { colors2d, rgba, mixc, WHITE, rrect, label } from './viz2d.js';

export const SCOPE_SPAN = 512, SCOPE_POINTS = 256;
/** Start index of the trace in the 1024-byte window: the first rising zero crossing (after the signal was below -hys) in the first part of the window,
 * so repeating waves land on the same spot every frame. { at, trig } - trig is false (and at 0) when the window has no clean crossing. Pure; unit-tested. */
export function scopeTrigger(win, span = SCOPE_SPAN, hys = 0.05) {
  const n = win?.length || 0, last = Math.max(8, n - span - 1), W = 16;
  if (n < span + 16) return { at: 0, trig: false };
  // trigger on a low-passed copy (a centered 33-sample mean) so a bright, busy mix still locks onto its bass / body, not onto the hiss
  const sm = new Float32Array(last + 1); let acc = 0, cnt = 0;
  for (let i = 0; i < Math.min(n, W); i++) { acc += ((win[i] ?? 128) - 128) / 128; cnt++; }
  let peak = 0;
  for (let i = 0; i <= last; i++) {
    const add = i + W, rem = i - W - 1;
    if (i > 0 && add < n) { acc += ((win[add] ?? 128) - 128) / 128; cnt++; }
    if (rem >= 0) { acc -= ((win[rem] ?? 128) - 128) / 128; cnt--; }
    sm[i] = acc / Math.max(1, cnt); if (Math.abs(sm[i]) > peak) peak = Math.abs(sm[i]);
  }
  const th = Math.max(0.004, peak * hys * 3);
  let armed = false;
  for (let i = 1; i <= last; i++) {
    if (sm[i - 1] < -th) armed = true;
    if (armed && sm[i - 1] < 0 && sm[i] >= 0) return { at: i, trig: true };
  }
  return { at: 0, trig: false };
}
/** Window bytes (128 = zero) -> `out.length` samples from `at`, `span` bytes wide, times gain, softly clipped to -1..1 (tanh) so a loud peak never leaves the screen. Pure. */
export function scopeSamples(win, at, span, gain, out) {
  const m = out.length;
  for (let j = 0; j < m; j++) { const v = (((win?.[Math.min(win.length - 1, at + Math.round(j * (span - 1) / (m - 1)))] ?? 128) - 128) / 128) * gain; out[j] = Math.tanh(v); }
  return out;
}
/** Graticule rows for a screen of this shape: 10 columns, an even row count (so there is a center line) between 4 and 8. Pure. */
export const gratRows = (w, h) => Math.max(4, Math.min(8, 2 * Math.round(10 * h / Math.max(1, w) / 2)));

export class ScopeScene {
  constructor(opts = {}) {
    this.kind = '2d'; this.preview = !!opts.preview; this.t = 0; this.y = new Float32Array(SCOPE_POINTS); this.tmp = new Float32Array(SCOPE_POINTS); this.env = 0; this.trig = false; this.trigLamp = 0; this.pulse = 0;
    this.configure(opts);
  }
  configure({ settings, theme, q } = {}) {
    if (settings) this.settings = settings; if (theme) this.theme = theme; if (q) this.low = q.tier === 'low' || q.tier === 'min' || q.tier === 'tiny';
    if (settings?.noGlow !== undefined) this.low = !!settings.noGlow;
    this.fx = this.settings?.fx || {}; this.C = colors2d(this.settings || {}, this.theme || {});
  }
  draw2d(ctx, w, h, dt, f) {
    const s = this.settings || {}, fx = this.fx, C = this.C, ds = dt / 1000, I = s.intensity ?? 1; this.t += ds;
    const gainK = fx.height ?? 1, tau = Math.max(8, fx.persist ?? 90), glowK = fx.glow ?? 0.6, gridK = fx.grid ?? 0.5;
    const audible = !f.idle && !!f.win;
    // ---- the trace samples (a trigger-held window), eased a little between frames so it never jitters
    const M = this.preview || w < 360 ? 128 : SCOPE_POINTS, cur = M === SCOPE_POINTS ? this.tmp : this.tmp.subarray(0, M);
    if (audible) {
      const tr = scopeTrigger(f.win); this.trig = tr.trig;
      scopeSamples(f.win, tr.at, SCOPE_SPAN, Math.min(6, f.gain || 1) * (0.8 + 0.3 * I) * gainK * 2.5, cur);
    } else {
      this.trig = false; const a = 0.05 * gainK; for (let j = 0; j < M; j++) { const x = j / (M - 1); cur[j] = a * (Math.sin(x * 11 + this.t * 1.1) + 0.45 * Math.sin(x * 29 - this.t * 1.9)); }
    }
    const ease = Math.min(1, ds * (audible ? 15 : 6)); for (let j = 0; j < M; j++) this.y[j] += (cur[j] - this.y[j]) * ease;
    this.env += ((audible ? 1 : 0.45) - this.env) * Math.min(1, ds * 3); this.trigLamp += ((audible && this.trig ? 1 : 0) - this.trigLamp) * Math.min(1, ds * 10);
    if (f.kick) this.pulse = 1; this.pulse *= Math.exp(-ds / 0.22);
    // ---- geometry
    const u = Math.min(w, h), pad = Math.max(6, u * 0.04), fs = Math.max(8, Math.min(u * 0.034, 15)), small = h < 170 || w < 260;
    const sx0 = pad, sx1 = w - pad, sy0 = pad, sy1 = h - pad, SW = sx1 - sx0, SH = sy1 - sy0, cx = (sx0 + sx1) / 2, cy = (sy0 + sy1) / 2, rad = Math.min(u * 0.04, 22);
    ctx.save(); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    // ---- screen + phosphor afterglow: the old picture fades toward the glass color instead of being wiped
    const glass = mixc(C.p, [3, 5, 7], 0.955), a = 1 - Math.exp(-dt / tau);
    ctx.fillStyle = rgba(mixc(glass, [4, 5, 7], 0.5), 1); ctx.fillRect(0, 0, pad, h); ctx.fillRect(w - pad, 0, pad, h); ctx.fillRect(0, 0, w, pad); ctx.fillRect(0, h - pad, w, pad);
    ctx.save(); rrect(ctx, sx0, sy0, SW, SH, rad); ctx.clip();
    ctx.fillStyle = rgba(glass, tau <= 16 ? 1 : Math.max(0.08, a)); ctx.fillRect(sx0, sy0, SW, SH);
    // ---- graticule (redrawn every frame so the afterglow never smears it)
    if (gridK > 0.02) {
      const rows = gratRows(SW, SH), gl = gridK * (0.8 + 0.5 * this.pulse + 0.2 * (f.flash || 0)), gc = mixc(C.s, WHITE, 0.15);
      ctx.lineWidth = 1; ctx.beginPath();
      for (let i = 1; i < 10; i++) { const x = Math.round(sx0 + SW * i / 10) + 0.5; if (i !== 5) { ctx.moveTo(x, sy0); ctx.lineTo(x, sy1); } }
      for (let i = 1; i < rows; i++) { const y = Math.round(sy0 + SH * i / rows) + 0.5; if (i !== rows / 2) { ctx.moveTo(sx0, y); ctx.lineTo(sx1, y); } }
      ctx.strokeStyle = rgba(gc, 0.085 * gl); ctx.stroke();
      ctx.beginPath(); const mx = Math.round(cx) + 0.5, my = Math.round(cy) + 0.5; ctx.moveTo(mx, sy0); ctx.lineTo(mx, sy1); ctx.moveTo(sx0, my); ctx.lineTo(sx1, my); ctx.strokeStyle = rgba(gc, 0.2 * gl); ctx.stroke();
      // fine ticks along the center cross (5 per division)
      ctx.beginPath(); const tk = Math.max(2, SH * 0.012);
      for (let i = 1; i < 50; i++) { const x = Math.round(sx0 + SW * i / 50) + 0.5, big = i % 5 === 0; ctx.moveTo(x, my - tk * (big ? 1.6 : 1)); ctx.lineTo(x, my + tk * (big ? 1.6 : 1)); }
      const rowsN = rows * 5; for (let i = 1; i < rowsN; i++) { const y = Math.round(sy0 + SH * i / rowsN) + 0.5, big = i % 5 === 0; ctx.moveTo(mx - tk * (big ? 1.6 : 1), y); ctx.lineTo(mx + tk * (big ? 1.6 : 1), y); }
      ctx.strokeStyle = rgba(gc, 0.2 * gl); ctx.stroke();
    }
    // ---- the beam: wide faint halo, mid glow, bright core; a horizontal main -> second gradient
    const grad = ctx.createLinearGradient(sx0, 0, sx1, 0), bright = (0.78 + 0.22 * Math.min(1, (f.energy || 0) * 3)) * this.env;
    grad.addColorStop(0, rgba(C.p, 1)); grad.addColorStop(1, rgba(C.s, 1));
    const gradHot = ctx.createLinearGradient(sx0, 0, sx1, 0); gradHot.addColorStop(0, rgba(mixc(C.p, WHITE, 0.62), 1)); gradHot.addColorStop(1, rgba(mixc(C.s, WHITE, 0.62), 1));
    const half = SH / 2 * 0.86, lw = Math.max(1.4, SH * 0.0075) * (1 + 0.45 * this.pulse), path = () => {
      ctx.beginPath();
      const px = j => sx0 + SW * j / (M - 1), py = j => cy - this.y[j] * half;
      ctx.moveTo(px(0), py(0));
      for (let j = 1; j < M - 1; j++) ctx.quadraticCurveTo(px(j), py(j), (px(j) + px(j + 1)) / 2, (py(j) + py(j + 1)) / 2);
      ctx.lineTo(px(M - 1), py(M - 1));
    };
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    if (glowK > 0.02) {
      ctx.globalCompositeOperation = 'lighter';
      path(); ctx.strokeStyle = grad; ctx.lineWidth = lw * 7; ctx.globalAlpha = Math.min(1, 0.07 * glowK * (0.7 + 0.5 * I) * bright); ctx.stroke();
      if (!this.low) { path(); ctx.lineWidth = lw * 3.2; ctx.globalAlpha = Math.min(1, 0.2 * glowK * bright); ctx.stroke(); }
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    }
    path(); ctx.strokeStyle = grad; ctx.lineWidth = lw * 1.5; ctx.globalAlpha = Math.min(1, 0.95 * bright); ctx.stroke();
    path(); ctx.strokeStyle = gradHot; ctx.lineWidth = lw * 0.62; ctx.globalAlpha = Math.min(1, 0.95 * bright); ctx.stroke(); ctx.globalAlpha = 1;
    // ---- glass: soft vignette and a faint top reflection
    const vg = ctx.createRadialGradient(cx, cy, Math.min(SW, SH) * 0.3, cx, cy, Math.max(SW, SH) * 0.72); vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.42)'); ctx.fillStyle = vg; ctx.fillRect(sx0, sy0, SW, SH);
    const rf = ctx.createLinearGradient(0, sy0, 0, sy0 + SH * 0.4); rf.addColorStop(0, 'rgba(255,255,255,0.045)'); rf.addColorStop(1, 'rgba(255,255,255,0)'); ctx.fillStyle = rf; ctx.fillRect(sx0, sy0, SW, SH * 0.4);
    ctx.restore();
    // ---- bezel line + tiny readouts
    rrect(ctx, sx0 + 0.5, sy0 + 0.5, SW - 1, SH - 1, rad); ctx.lineWidth = Math.max(1, u * 0.004); ctx.strokeStyle = rgba(mixc(C.p, WHITE, 0.4), 0.22); ctx.stroke();
    if (!small) {
      const ty = sy1 - fs * 1.3, dimc = rgba(WHITE, 0.4);
      label(ctx, 'CH1', sx0 + fs * 1.1, ty, fs * 0.9, rgba(mixc(C.p, WHITE, 0.55), 0.85), { align: 'left', bold: true, ls: fs * 0.12 });
      label(ctx, 'AUTO', sx0 + fs * 4.4, ty, fs * 0.8, dimc, { align: 'left', ls: fs * 0.1 });
      const on = this.trigLamp; label(ctx, "TRIG'D", sx1 - fs * 1.1, ty, fs * 0.8, rgba(WHITE, 0.3 + 0.35 * on), { align: 'right', ls: fs * 0.1 });
      const lx = sx1 - fs * 1.1 - fs * 4.6; ctx.beginPath(); ctx.arc(lx, ty, fs * 0.28, 0, Math.PI * 2); ctx.fillStyle = rgba(mixc(C.s, WHITE, 0.2), 0.18 + 0.8 * on); ctx.fill();
    }
    ctx.restore();
  }
}
