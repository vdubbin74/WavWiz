// 0.8.1: Analog needle (approved render 2B "Dual Needle + Phase"; replaces Speaker cone). Canvas 2D only - no WebGL - so it runs the same on a
// Raspberry Pi, a TV browser or a phone. Two instruments: a LEVEL dial with a left needle (theme main color) and a right needle (theme second
// color) on a -40 .. +3 dB scale with its own PEAK L / PEAK R lamps, and a PHASE (correlation -1 .. +1) dial with a digital readout. On a tall /
// narrow box (a phone) the phase dial folds into a slim correlation strip under the level dial. Fed by the server's stereo rms / peak and the
// correlation byte (VizHub, 0.8.1); a page without that byte estimates it from how alike L and R are. The needles use the VU meter's mass-spring
// mechanics (Needle). Brass bezels and the warm face are fixed "instrument" colors; needles, the hot zone and lamps follow the theme.
import { Needle } from './vizvu.js';

const DB0 = -40, DB1 = 3;
/** dB -> 0..1 along the level scale (-40 .. +3; a gentle log-ish spread so -20..0 gets the room). Pure; unit-tested. */
export const needlePos = db => { const d = Math.min(DB1 + 1.5, Math.max(DB0 - 2, Number.isFinite(db) ? db : DB0 - 2)); const lin = (d - DB0) / (DB1 - DB0); return Math.max(-0.03, Math.min(1.04, Math.pow(Math.max(0, lin), 1.35) - (lin < 0 ? 0.03 : 0))); };
/** Correlation byte (0..255) -> -1..+1 (127.5 = 0). Pure. */
export const corrOf = b => (Number.isFinite(b) ? Math.max(-1, Math.min(1, b / 127.5 - 1)) : null);
/** No correlation byte (older server): guess from L/R likeness - equal levels read near +1, one side much louder reads lower. Pure. */
export const corrGuess = lr => { if (!lr || !lr.stereo) return 1; const d = Math.abs((lr.rmsL ?? -80) - (lr.rmsR ?? -80)); return Math.max(0, 1 - d / 24); };
/** Wide boxes show two dials side by side; a tall / narrow one shows the level dial over a correlation strip. Pure. */
export const needleLayout = (w, h) => (w / Math.max(1, h) >= 1.35 ? 'wide' : 'tall');

const A0 = -122 * Math.PI / 180, A1 = 58 * Math.PI / 180;          // level dial sweep (radians from straight up)
const angOf = p => A0 + (A1 - A0) * p;
const PA = 68 * Math.PI / 180;                                         // phase dial: -1 .. +1 = -68° .. +68°
const hexOk = v => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
const rgba = (hex, a) => { const p = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)); return `rgba(${p[0]},${p[1]},${p[2]},${a})`; };
const mix = (a, b, t) => { const p = x => [1, 3, 5].map(i => parseInt(x.slice(i, i + 2), 16)), A = p(a), B = p(b); return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join(''); };

export class NeedleScene {
  constructor(opts = {}) { this.kind = '2d'; this.preview = !!opts.preview; this.transparent = !!opts.transparent; this.n = [new Needle(), new Needle()]; this.c = new Needle(); this.lamp = [0, 0]; this.corr = 1; this.t = 0; this.configure(opts); }
  configure({ settings, theme } = {}) { if (settings) this.settings = settings; if (theme) this.theme = theme; this.fx = this.settings?.fx || {}; this.noGlow = !!(settings?.noGlow ?? this.noGlow); }
  colors() {
    const t = this.theme || {}, a = hexOk(t.accent) ? t.accent : '#FF3C00', b = hexOk(t.accent2) ? t.accent2 : '#12D6C2', hot = hexOk(t.hot) ? t.hot : a;
    return { L: a, R: b, hot, cream: '#ffe3a8', ink: '#f3dcae' };
  }
  step(dt, f) {
    const fx = this.fx, speed = fx.needle ?? 1, zeta = fx.bounce ?? 0.5, hold = (fx.peakHold ?? 1) * 900;
    const lr = f.lr || { rmsL: -80, rmsR: -80, pkL: -80, pkR: -80 }, audible = !f.idle && Math.max(lr.rmsL, lr.rmsR) > -70;
    const sens = 20 * Math.log10(Math.max(0.25, f.sensitivity || 1));
    const vals = [lr.rmsL, lr.rmsR], pks = [lr.pkL, lr.pkR];
    for (let i = 0; i < 2; i++) {
      const target = audible ? needlePos(vals[i] + 6 + sens) : needlePos(-80);
      if (audible && f.kick) this.n[i].v += (0.4 + (f.bass || 0)) * 1.6 * (i ? 0.92 : 1);
      this.n[i].step(target, dt, speed, zeta, 0.3);
      if (audible && pks[i] + sens > -0.5) this.lamp[i] = hold; else this.lamp[i] = Math.max(0, this.lamp[i] - dt);
    }
    const c = audible ? (Number.isFinite(f.corr) ? f.corr : corrGuess(lr)) : 0;
    this.c.step((c + 1) / 2, dt, speed * 0.6, 0.9, 0.2); this.corr = Math.max(-1, Math.min(1, this.c.x * 2 - 1));
  }
  draw2d(ctx, w, h, dt, f) {
    this.t += dt; this.step(dt, f);
    const C = this.colors(), dpr = 1;
    ctx.save(); ctx.clearRect(0, 0, w, h);
    const bg = ctx.createRadialGradient(w / 2, h * 0.45, 0, w / 2, h * 0.45, Math.max(w, h) * 0.75); bg.addColorStop(0, '#1b1e22'); bg.addColorStop(1, '#0b0d0f');
    if (!this.transparent) { ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h); }   // HWMP-117: the dials float over the blurred album art
    if (needleLayout(w, h) === 'wide') {
      const R = Math.min(h * 0.43, w * 0.27), R2 = R * 0.72, gap = R * 0.18, tot = R * 2 + R2 * 2 + gap, x0 = (w - tot) / 2;
      this.level(ctx, x0 + R, h / 2, R, C); this.phaseDial(ctx, x0 + R * 2 + gap + R2, h / 2, R2, C);
    } else {
      const R = Math.min(w * 0.44, h * 0.36), cy = Math.max(R + 6, h * 0.44 - R * 0.05);
      this.level(ctx, w / 2, cy, R, C); this.strip(ctx, w / 2 - R * 1.02, cy + R + Math.max(8, R * 0.08), R * 2.04, Math.max(26, R * 0.3), C);
    }
    void dpr; ctx.restore();
  }
  bezel(ctx, cx, cy, R, face) {
    const g = ctx.createLinearGradient(cx - R, cy - R, cx + R, cy + R); g.addColorStop(0, '#f7e5a8'); g.addColorStop(0.25, '#c9a14e'); g.addColorStop(0.5, '#7d5a22'); g.addColorStop(0.75, '#dcb866'); g.addColorStop(1, '#8a6428');
    if (!this.noGlow) { ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = R * 0.12; ctx.shadowOffsetY = R * 0.04; }
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fillStyle = g; ctx.fill(); if (!this.noGlow) ctx.restore();
    const fg = ctx.createRadialGradient(cx, cy + R * 0.3, 0, cx, cy + R * 0.3, R * 1.1);
    if (face === 'cool') { fg.addColorStop(0, '#12403f'); fg.addColorStop(0.5, '#0f2124'); fg.addColorStop(1, '#080b0d'); } else { fg.addColorStop(0, '#64461f'); fg.addColorStop(0.5, '#2a1f12'); fg.addColorStop(1, '#0a0c0e'); }
    ctx.beginPath(); ctx.arc(cx, cy, R * 0.9, 0, Math.PI * 2); ctx.fillStyle = fg; ctx.fill();
  }
  text(ctx, s, x, y, px, color, { bold = true, mono = false, ls = 0 } = {}) {
    ctx.font = `${bold ? 700 : 400} ${Math.max(7, px)}px ${mono ? "Consolas,'IBM Plex Mono',monospace" : "'Segoe UI','Noto Sans',system-ui,sans-serif"}`;
    ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    if (ls && 'letterSpacing' in ctx) ctx.letterSpacing = `${ls}px`;
    ctx.fillText(s, x, y); if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
  }
  hand(ctx, cx, cy, len, ang, color, wpx) {
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(ang);
    if (!this.noGlow) { ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = wpx * 2; ctx.shadowOffsetX = wpx * 0.8; ctx.shadowOffsetY = wpx; }
    ctx.beginPath(); ctx.moveTo(-wpx * 0.9, len * 0.14); ctx.lineTo(-wpx * 0.35, -len); ctx.lineTo(wpx * 0.35, -len); ctx.lineTo(wpx * 0.9, len * 0.14); ctx.closePath();
    ctx.fillStyle = color; ctx.fill(); ctx.restore();
  }
  hub(ctx, cx, cy, r) {
    const g = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.35, 0, cx, cy, r); g.addColorStop(0, '#fff6d2'); g.addColorStop(0.4, '#c9a14e'); g.addColorStop(1, '#5e4216');
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fillStyle = g; ctx.fill(); ctx.beginPath(); ctx.arc(cx, cy, r * 0.38, 0, Math.PI * 2); ctx.fillStyle = '#1a140b'; ctx.fill();
  }
  lampAt(ctx, x, y, r, on, color, label, px) {
    const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.35, 0, x, y, r);
    if (on) { g.addColorStop(0, '#fff2e8'); g.addColorStop(0.35, color); g.addColorStop(1, mix(color, '#000000', 0.7)); } else { g.addColorStop(0, '#4a3a37'); g.addColorStop(1, '#1a1413'); }
    if (on && !this.noGlow) { ctx.save(); ctx.shadowColor = color; ctx.shadowBlur = r * 2.2; }
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = g; ctx.fill(); if (on && !this.noGlow) ctx.restore();
    ctx.beginPath(); ctx.arc(x, y, r * 1.18, 0, Math.PI * 2); ctx.strokeStyle = '#b8954a'; ctx.lineWidth = Math.max(1, r * 0.18); ctx.stroke();
    this.text(ctx, label, x, y + r * 2.4, px, rgba('#f3dcae', 0.75), { mono: true, ls: 1 });
  }
  level(ctx, cx, cy, R, C) {
    this.bezel(ctx, cx, cy, R, 'warm');
    const rs = R * 0.7, lw = Math.max(1.5, R * 0.018);
    // scale arc: theme second color, the 0 .. +3 hot zone in the theme main color
    const p0 = needlePos(0);
    ctx.lineCap = 'butt';
    ctx.beginPath(); ctx.arc(cx, cy, rs, angOf(0) - Math.PI / 2, angOf(p0) - Math.PI / 2); ctx.strokeStyle = C.R; ctx.lineWidth = lw; ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, rs * 0.985, angOf(p0) - Math.PI / 2, angOf(1) - Math.PI / 2); ctx.strokeStyle = C.L; ctx.lineWidth = lw * 3.2; ctx.stroke();
    for (const db of [-40, -35, -30, -25, -20, -15, -10, -7, -5, -3, -1, 0, 1, 2, 3]) {
      const a = angOf(needlePos(db)) - Math.PI / 2, major = [-40, -30, -20, -10, -5, 0, 3].includes(db), r0 = rs * (major ? 0.9 : 0.94), r1 = rs * 1.0;
      ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      ctx.strokeStyle = db > 0 ? C.L : C.cream; ctx.lineWidth = major ? lw * 1.3 : lw * 0.8; ctx.stroke();
      if (major) this.text(ctx, db > 0 ? `+${db}` : String(db), cx + Math.cos(a) * rs * 0.78, cy + Math.sin(a) * rs * 0.78, R * 0.075, db > 0 ? mix(C.L, '#ffffff', 0.25) : C.cream, { mono: true });
    }
    this.text(ctx, 'LEVEL', cx, cy - R * 0.3, R * 0.075, rgba('#f3dcae', 0.85), { ls: Math.max(2, R * 0.03) });
    this.text(ctx, 'L ▬', cx - R * 0.17, cy - R * 0.18, R * 0.06, mix(C.L, '#ffffff', 0.2), { mono: true });
    this.text(ctx, 'R ▬', cx + R * 0.17, cy - R * 0.18, R * 0.06, mix(C.R, '#ffffff', 0.1), { mono: true });
    this.lampAt(ctx, cx - R * 0.27, cy + R * 0.47, R * 0.045, this.lamp[0] > 0, C.L, 'PEAK L', R * 0.042);
    this.lampAt(ctx, cx + R * 0.27, cy + R * 0.47, R * 0.045, this.lamp[1] > 0, C.R, 'PEAK R', R * 0.042);
    this.hand(ctx, cx, cy, rs * 1.04, angOf(this.n[1].x), C.R, Math.max(2, R * 0.016));
    this.hand(ctx, cx, cy, rs * 1.04, angOf(this.n[0].x), C.L, Math.max(2, R * 0.017));
    this.hub(ctx, cx, cy, R * 0.07);
    this.glare(ctx, cx, cy, R);
  }
  glare(ctx, cx, cy, R) {
    const g = ctx.createLinearGradient(0, cy - R * 0.9, 0, cy); g.addColorStop(0, 'rgba(255,255,255,.13)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.beginPath(); ctx.ellipse(cx, cy - R * 0.42, R * 0.78, R * 0.46, 0, Math.PI, 0); ctx.fillStyle = g; ctx.fill();
  }
  phaseDial(ctx, cx, cy, R, C) {
    this.bezel(ctx, cx, cy, R, 'cool');
    const rs = R * 0.72, lw = Math.max(1.5, R * 0.03);
    ctx.beginPath(); ctx.arc(cx, cy, rs, -PA - Math.PI / 2, -Math.PI / 2); ctx.strokeStyle = C.L; ctx.lineWidth = lw * 1.6; ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, rs, -Math.PI / 2, PA - Math.PI / 2); ctx.strokeStyle = C.R; ctx.lineWidth = lw * 1.6; ctx.stroke();
    for (let i = -4; i <= 4; i++) { const a = PA * i / 4 - Math.PI / 2, r0 = rs * (i % 2 ? 0.92 : 0.86); ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); ctx.lineTo(cx + Math.cos(a) * rs, cy + Math.sin(a) * rs); ctx.strokeStyle = C.cream; ctx.lineWidth = lw * 0.6; ctx.stroke(); }
    this.text(ctx, '−1', cx + Math.cos(-PA - Math.PI / 2) * rs * 1.16, cy + Math.sin(-PA - Math.PI / 2) * rs * 1.02 + R * 0.08, R * 0.1, C.cream, { mono: true });
    this.text(ctx, '0', cx, cy - rs * 0.8, R * 0.1, C.cream, { mono: true });
    this.text(ctx, '+1', cx + Math.cos(PA - Math.PI / 2) * rs * 1.16, cy + Math.sin(PA - Math.PI / 2) * rs * 1.02 + R * 0.08, R * 0.1, C.cream, { mono: true });
    this.text(ctx, 'PHASE', cx, cy - R * 0.3, R * 0.1, rgba('#f3dcae', 0.85), { ls: Math.max(2, R * 0.03) });
    this.text(ctx, 'CORRELATION', cx, cy - R * 0.19, R * 0.055, rgba('#f3dcae', 0.6), { mono: true, ls: 1 });
    this.text(ctx, 'OUT', cx - R * 0.45, cy + R * 0.3, R * 0.06, mix(C.L, '#ffffff', 0.2), { mono: true, ls: 1 });
    this.text(ctx, 'MONO', cx + R * 0.45, cy + R * 0.3, R * 0.06, mix(C.R, '#ffffff', 0.1), { mono: true, ls: 1 });
    this.hand(ctx, cx, cy, rs * 1.02, PA * this.corr, C.R, Math.max(2, R * 0.022));
    this.hub(ctx, cx, cy, R * 0.09);
    const bw = R * 0.62, bh = R * 0.2, bx = cx - bw / 2, by = cy + R * 0.44;
    ctx.fillStyle = '#b8954a'; ctx.fillRect(bx - 2, by - 2, bw + 4, bh + 4); ctx.fillStyle = '#0d0b06'; ctx.fillRect(bx, by, bw, bh);
    this.text(ctx, (this.corr >= 0 ? '+' : '−') + Math.abs(this.corr).toFixed(2), cx, by + bh / 2, bh * 0.62, '#ffcb3d', { mono: true });
    this.glare(ctx, cx, cy, R);
  }
  strip(ctx, x, y, w, h, C) {
    const g = ctx.createLinearGradient(x, y, x + w, y + h); g.addColorStop(0, '#f7e5a8'); g.addColorStop(0.5, '#7d5a22'); g.addColorStop(1, '#dcb866');
    ctx.fillStyle = g; ctx.fillRect(x, y, w, h); ctx.fillStyle = '#0f2124'; ctx.fillRect(x + 3, y + 3, w - 6, h - 6);
    const x0 = x + w * 0.08, x1 = x + w * 0.92, xm = (x0 + x1) / 2, ty = y + h * 0.36, th = Math.max(3, h * 0.13), xp = c => xm + (x1 - xm) * c;
    ctx.fillStyle = C.L; ctx.fillRect(x0, ty, xm - x0, th); ctx.fillStyle = C.R; ctx.fillRect(xm, ty, x1 - xm, th);
    const px = xp(this.corr); ctx.beginPath(); ctx.moveTo(px - h * 0.14, ty - h * 0.22); ctx.lineTo(px + h * 0.14, ty - h * 0.22); ctx.lineTo(px, ty); ctx.closePath(); ctx.fillStyle = C.R; ctx.fill();
    ctx.fillRect(px - 1, ty, 2, h * 0.3);
    const fs = Math.max(7, h * 0.22), ly = y + h * 0.76;
    this.text(ctx, '−1', x0, ly, fs, C.cream, { mono: true }); this.text(ctx, '0', xm, ly, fs, C.cream, { mono: true }); this.text(ctx, '+1', x1, ly, fs, C.cream, { mono: true });
    if (w > 220) { this.text(ctx, 'OUT OF PHASE', (x0 + xm) / 2, ly, fs * 0.8, mix(C.L, '#ffffff', 0.2), { mono: true, ls: 1 }); this.text(ctx, 'MONO-SAFE', (xm + x1) / 2, ly, fs * 0.8, mix(C.R, '#ffffff', 0.1), { mono: true, ls: 1 }); }
  }
}
