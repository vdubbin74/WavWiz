// 0.8.1: Phosphor scope - an oscilloscope screen (Canvas 2D, no WebGL, so it runs the same on a Pi, a TV browser or a phone). Two traces of the
// live waveform, held steady by a shared rising-edge trigger like a real dual-trace scope: left in the theme main color, right in the second
// color, each with its own beam glow and phosphor afterglow, slightly offset so they stay readable where they cross. The traces come from the
// server's true L/R windows on /ws/viz (every client path - desktop app, browser, phone, TV, remote - reads that one feed; the visualizer is
// never on the audio path, so there is no local ChannelSplitter to add). An older server that only sends the mono mix falls back to a delayed
// second trace, labelled CH2 DELAY / MONO so it is never silently faked as stereo. Kicks brighten the beams and the grid. Calm when idle.
import { colors2d, rgba, mixc, WHITE, rrect, label } from './viz2d.js';

export const SCOPE_SPAN = 512, SCOPE_POINTS = 256, FALLBACK_DELAY = 32;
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
/** A delayed copy of a mono window, used only when the feed has no real L/R traces. Pure. */
export function delayWin(win, d = FALLBACK_DELAY) {
  const n = win?.length || 0, out = new Uint8Array(n);
  for (let i = 0; i < n; i++) out[i] = win[i >= d ? i - d : 0];
  return out;
}
/** Which two windows the scope should draw. stereo is true only when the feed sent real left and right waveforms.
 * Otherwise the second trace is a delayed copy of the mono mix - never labelled as L/R. Pure; unit-tested. */
export function scopeChannels(f = {}) {
  if (f.winL && f.winR && f.winL.length >= 1024 && f.winR.length >= 1024) return { L: f.winL, R: f.winR, stereo: true };
  if (!f.win || f.win.length < 16) return { L: null, R: null, stereo: false };
  return { L: f.win, R: delayWin(f.win), stereo: false };
}
/** Graticule rows for a screen of this shape: 10 columns, an even row count (so there is a center line) between 4 and 8. Pure. */
export const gratRows = (w, h) => Math.max(4, Math.min(8, 2 * Math.round(10 * h / Math.max(1, w) / 2)));

export class ScopeScene {
  constructor(opts = {}) {
    this.kind = '2d'; this.preview = !!opts.preview; this.transparent = !!opts.transparent; this.t = 0;
    this.yL = new Float32Array(SCOPE_POINTS); this.yR = new Float32Array(SCOPE_POINTS);
    this.tmpL = new Float32Array(SCOPE_POINTS); this.tmpR = new Float32Array(SCOPE_POINTS);
    this.y = this.yL; this.env = 0; this.trig = false; this.trigLamp = 0; this.pulse = 0; this.stereo = false;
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
    const ch = scopeChannels(f), audible = !f.idle && !!(ch.L || f.win);
    this.stereo = !!(ch.stereo);
    this.fallback = !!(audible && ch.L && !ch.stereo);
    const M = this.preview || w < 360 ? 128 : SCOPE_POINTS;
    const curL = M === SCOPE_POINTS ? this.tmpL : this.tmpL.subarray(0, M), curR = M === SCOPE_POINTS ? this.tmpR : this.tmpR.subarray(0, M);
    const gain = Math.min(6, f.gain || 1) * (0.85 + 0.35 * I) * gainK * 3.0;
    if (audible && ch.L) {
      let tr = scopeTrigger(ch.L); if (!tr.trig && ch.R) tr = scopeTrigger(ch.R);
      this.trig = tr.trig;
      scopeSamples(ch.L, tr.at, SCOPE_SPAN, gain, curL);
      scopeSamples(ch.R || ch.L, tr.at, SCOPE_SPAN, gain, curR);
    } else {
      this.trig = false;
      const a = 0.06 * gainK;
      for (let j = 0; j < M; j++) {
        const x = j / (M - 1);
        curL[j] = a * (Math.sin(x * 11 + this.t * 1.1) + 0.45 * Math.sin(x * 29 - this.t * 1.9));
        curR[j] = a * (Math.sin(x * 9 - this.t * 0.9) + 0.4 * Math.sin(x * 23 + this.t * 1.5));
      }
    }
    const ease = Math.min(1, ds * (audible ? 15 : 6));
    for (let j = 0; j < M; j++) { this.yL[j] += (curL[j] - this.yL[j]) * ease; this.yR[j] += (curR[j] - this.yR[j]) * ease; }
    this.env += ((audible ? 1 : 0.45) - this.env) * Math.min(1, ds * 3); this.trigLamp += ((audible && this.trig ? 1 : 0) - this.trigLamp) * Math.min(1, ds * 10);
    if (f.kick) this.pulse = 1; this.pulse *= Math.exp(-ds / 0.22);
    // ---- geometry
    const u = Math.min(w, h), pad = Math.max(6, u * 0.04), fs = Math.max(8, Math.min(u * 0.034, 15)), small = h < 170 || w < 260;
    const sx0 = pad, sx1 = w - pad, sy0 = pad, sy1 = h - pad, SW = sx1 - sx0, SH = sy1 - sy0, cx = (sx0 + sx1) / 2, cy = (sy0 + sy1) / 2, rad = Math.min(u * 0.04, 22);
    ctx.save(); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    const glass = mixc(C.p, [3, 5, 7], 0.955), fade = 1 - Math.exp(-dt / tau);
    if (this.transparent) ctx.clearRect(0, 0, w, h);   // HWMP-117: no dark bezel frame in full-screen Now Playing
    else { ctx.fillStyle = rgba(mixc(glass, [4, 5, 7], 0.5), 1); ctx.fillRect(0, 0, pad, h); ctx.fillRect(w - pad, 0, pad, h); ctx.fillRect(0, 0, w, pad); ctx.fillRect(0, h - pad, w, pad); }
    ctx.save(); rrect(ctx, sx0, sy0, SW, SH, rad); ctx.clip();
    if (this.transparent) {   // HWMP-117: trails fade back to full transparency (destination-out) instead of toward the dark glass
      if (tau <= 16) ctx.clearRect(sx0, sy0, SW, SH);
      else { ctx.globalCompositeOperation = 'destination-out'; ctx.fillStyle = 'rgba(0,0,0,' + Math.max(0.08, fade) + ')'; ctx.fillRect(sx0, sy0, SW, SH); ctx.globalCompositeOperation = 'source-over'; }
    } else { ctx.fillStyle = rgba(glass, tau <= 16 ? 1 : Math.max(0.08, fade)); ctx.fillRect(sx0, sy0, SW, SH); }
    if (gridK > 0.02) {
      const rows = gratRows(SW, SH), gl = gridK * (0.8 + 0.5 * this.pulse + 0.2 * (f.flash || 0)), gc = mixc(C.s, WHITE, 0.15);
      ctx.lineWidth = 1; ctx.beginPath();
      for (let i = 1; i < 10; i++) { const x = Math.round(sx0 + SW * i / 10) + 0.5; if (i !== 5) { ctx.moveTo(x, sy0); ctx.lineTo(x, sy1); } }
      for (let i = 1; i < rows; i++) { const y = Math.round(sy0 + SH * i / rows) + 0.5; if (i !== rows / 2) { ctx.moveTo(sx0, y); ctx.lineTo(sx1, y); } }
      ctx.strokeStyle = rgba(gc, 0.085 * gl); ctx.stroke();
      ctx.beginPath(); const mx = Math.round(cx) + 0.5, my = Math.round(cy) + 0.5; ctx.moveTo(mx, sy0); ctx.lineTo(mx, sy1); ctx.moveTo(sx0, my); ctx.lineTo(sx1, my); ctx.strokeStyle = rgba(gc, 0.2 * gl); ctx.stroke();
      ctx.beginPath(); const tk = Math.max(2, SH * 0.012);
      for (let i = 1; i < 50; i++) { const x = Math.round(sx0 + SW * i / 50) + 0.5, big = i % 5 === 0; ctx.moveTo(x, my - tk * (big ? 1.6 : 1)); ctx.lineTo(x, my + tk * (big ? 1.6 : 1)); }
      const rowsN = rows * 5; for (let i = 1; i < rowsN; i++) { const y = Math.round(sy0 + SH * i / rowsN) + 0.5, big = i % 5 === 0; ctx.moveTo(mx - tk * (big ? 1.6 : 1), y); ctx.lineTo(mx + tk * (big ? 1.6 : 1), y); }
      ctx.strokeStyle = rgba(gc, 0.2 * gl); ctx.stroke();
    }
    // two beams: L slightly above the center line, R slightly below, so they stay readable where they overlap
    const bright = (0.78 + 0.22 * Math.min(1, (f.energy || 0) * 3)) * this.env;
    const half = SH / 2 * 0.78, off = SH * 0.055, lw = Math.max(1.4, SH * 0.007) * (1 + 0.45 * this.pulse);
    const beam = (ys, col, yOff) => {
      const hot = mixc(col, WHITE, 0.62);
      const path = () => {
        ctx.beginPath();
        const px = j => sx0 + SW * j / (M - 1), py = j => cy + yOff - ys[j] * half;
        ctx.moveTo(px(0), py(0));
        for (let j = 1; j < M - 1; j++) ctx.quadraticCurveTo(px(j), py(j), (px(j) + px(j + 1)) / 2, (py(j) + py(j + 1)) / 2);
        ctx.lineTo(px(M - 1), py(M - 1));
      };
      ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      if (glowK > 0.02) {
        ctx.globalCompositeOperation = 'lighter';
        path(); ctx.strokeStyle = rgba(col, 1); ctx.lineWidth = lw * 7; ctx.globalAlpha = Math.min(1, 0.07 * glowK * (0.7 + 0.5 * I) * bright); ctx.stroke();
        if (!this.low) { path(); ctx.lineWidth = lw * 3.2; ctx.globalAlpha = Math.min(1, 0.18 * glowK * bright); ctx.stroke(); }
        ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      }
      path(); ctx.strokeStyle = rgba(col, 1); ctx.lineWidth = lw * 1.5; ctx.globalAlpha = Math.min(1, 0.88 * bright); ctx.stroke();
      path(); ctx.strokeStyle = rgba(hot, 1); ctx.lineWidth = lw * 0.62; ctx.globalAlpha = Math.min(1, 0.9 * bright); ctx.stroke(); ctx.globalAlpha = 1;
    };
    beam(this.yL, C.p, -off);
    beam(this.yR, C.s, off);
    const vg = ctx.createRadialGradient(cx, cy, Math.min(SW, SH) * 0.3, cx, cy, Math.max(SW, SH) * 0.72); vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.42)'); if (!this.transparent) { ctx.fillStyle = vg; ctx.fillRect(sx0, sy0, SW, SH); }   // HWMP-117: no dark vignette plate
    const rf = ctx.createLinearGradient(0, sy0, 0, sy0 + SH * 0.4); rf.addColorStop(0, 'rgba(255,255,255,0.045)'); rf.addColorStop(1, 'rgba(255,255,255,0)'); ctx.fillStyle = rf; ctx.fillRect(sx0, sy0, SW, SH * 0.4);
    ctx.restore();
    rrect(ctx, sx0 + 0.5, sy0 + 0.5, SW - 1, SH - 1, rad); ctx.lineWidth = Math.max(1, u * 0.004); ctx.strokeStyle = rgba(mixc(C.p, WHITE, 0.4), 0.22); ctx.stroke();
    if (!small) {
      const ty = sy1 - fs * 1.3, dimc = rgba(WHITE, 0.4);
      const lcol = rgba(mixc(C.p, WHITE, 0.55), 0.9), rcol = rgba(mixc(C.s, WHITE, 0.45), 0.9);
      if (!this.fallback) {
        label(ctx, 'CH1 L', sx0 + fs * 1.1, ty, fs * 0.9, lcol, { align: 'left', bold: true, ls: fs * 0.1 });
        label(ctx, 'CH2 R', sx0 + fs * 6.4, ty, fs * 0.9, rcol, { align: 'left', bold: true, ls: fs * 0.1 });
        label(ctx, 'AUTO', sx0 + fs * 11.6, ty, fs * 0.8, dimc, { align: 'left', ls: fs * 0.1 });
      } else {
        label(ctx, 'CH1', sx0 + fs * 1.1, ty, fs * 0.9, lcol, { align: 'left', bold: true, ls: fs * 0.1 });
        label(ctx, 'CH2 DELAY', sx0 + fs * 5.0, ty, fs * 0.8, rcol, { align: 'left', bold: true, ls: fs * 0.08 });
        label(ctx, 'MONO', sx0 + fs * 12.2, ty, fs * 0.8, dimc, { align: 'left', ls: fs * 0.1 });
      }
      const on = this.trigLamp; label(ctx, "TRIG'D", sx1 - fs * 1.1, ty, fs * 0.8, rgba(WHITE, 0.3 + 0.35 * on), { align: 'right', ls: fs * 0.1 });
      const lx = sx1 - fs * 1.1 - fs * 4.6; ctx.beginPath(); ctx.arc(lx, ty, fs * 0.28, 0, Math.PI * 2); ctx.fillStyle = rgba(mixc(C.s, WHITE, 0.2), 0.18 + 0.8 * on); ctx.fill();
    }
    ctx.restore();
  }
}
