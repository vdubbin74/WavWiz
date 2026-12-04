// 0.8.1: small shared helpers for the Canvas 2D looks (Octave EQ, Phosphor scope): theme/custom colors as 0..255 triples and a few drawing helpers.
// Pure except for the CanvasRenderingContext2D passed in (no DOM access of its own), so node tests can import it.
import { palette } from './vizcore.js';

export const to255 = c => c.map(v => Math.round(Math.max(0, Math.min(1, v)) * 255));
export const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${Math.max(0, Math.min(1, a)).toFixed(3)})`;
export const mixc = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
export const WHITE = [255, 255, 255];
/** The three look colors (+ hot accent and peak-cap color) for these settings: the theme's colors, or the Custom pickers when the look is switched to Custom. */
export function colors2d(settings, theme) {
  const P = palette(settings, theme), p = to255(P.p), s = to255(P.s), a = to255(P.a), hot = mixc(a, WHITE, 0.25);
  return { p, s, a, hot, cap: P.h ? to255(P.h) : hot };
}
/** A rounded rectangle path (works where ctx.roundRect is missing, e.g. older TV browsers). */
export function rrect(ctx, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.arcTo(x + w, y, x + w, y + r, r); ctx.lineTo(x + w, y + h - r); ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
  ctx.lineTo(x + r, y + h); ctx.arcTo(x, y + h, x, y + h - r, r); ctx.lineTo(x, y + r); ctx.arcTo(x, y, x + r, y, r); ctx.closePath();
}
export const MONO = "Consolas,'IBM Plex Mono','SFMono-Regular',Menlo,monospace";
/** Centered / left / right text with optional letter spacing. */
export function label(ctx, s, x, y, px, color, { align = 'center', bold = false, ls = 0 } = {}) {
  ctx.font = `${bold ? 700 : 500} ${Math.max(7, Math.round(px))}px ${MONO}`; ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = 'middle';
  if ('letterSpacing' in ctx) ctx.letterSpacing = ls ? `${ls}px` : '0px';
  ctx.fillText(s, x, y); if (ls && 'letterSpacing' in ctx) ctx.letterSpacing = '0px';
}
