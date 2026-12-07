// WavWiz 0.8.2 library look: pure helpers (no DOM, no imports, so node tests load them directly). Quality badges, "2 days ago" wording,
// album / artist totals and the cover tint math. The DOM side is libpremium.js.

/** Lossless format families (the server's FmtSql names). */
export const LOSSLESS = new Set(['FLAC', 'ALAC', 'WAV', 'AIFF', 'APE', 'WV']);
/** 44100 -> "44.1 kHz", 96000 -> "96 kHz", nothing -> "". */
export const khz = hz => { const n = Number(hz); if (!(n > 0)) return ''; const k = n / 1000; return (Number.isInteger(k) ? String(k) : (Math.round(k * 10) / 10).toString()) + ' kHz'; };
/** An album row ({fmt, mixed, bits, rate, kbps}) -> the badge: {fmt: 'FLAC', detail: '24-bit / 96 kHz', lossless, hires}; lossy -> '320 kbps'; several formats -> 'MIXED'. Null when unknown. */
export function qualityOf(a = {}) {
  const fmt = a.mixed ? 'MIXED' : String(a.fmt || '').toUpperCase(); if (!fmt) return null;
  const lossless = !a.mixed && LOSSLESS.has(fmt);
  let detail = '';
  if (lossless) detail = [a.bits > 0 ? a.bits + '-bit' : '', khz(a.rate)].filter(Boolean).join(' / ');
  else if (!a.mixed && a.kbps > 0) detail = a.kbps + ' kbps';
  const hires = lossless && ((a.bits || 0) >= 24 || (a.rate || 0) > 48000);
  return { fmt, detail, lossless, hires };
}
/** 0.8.3 Hi-res chip: lossless with a bit depth of 24 or more, or a sample rate above 48 kHz (the same test as the HI-RES badge). */
export const isHires = a => !!qualityOf(a || {})?.hires;
/** The short quality text under an album tile: "FLAC 24-bit" (hi-res bit depth only), "FLAC", "MP3". */
export function tileQuality(a = {}) { const q = qualityOf(a); if (!q) return ''; return q.lossless && (a.bits || 0) >= 24 ? `${q.fmt} ${a.bits}-bit` : q.fmt; }
/** The album tile's third line: "2024 · FLAC 24-bit" (either half may be missing). */
export const tileLine = a => [a?.year || null, tileQuality(a) || null].filter(Boolean).join(' · ');
/** Artist page: the format mix [{fmt, tracks, bits, rate, kbps}] (most songs first) -> {fmt, detail}: "FLAC · lossless" / "mostly lossless" / "320 kbps" / "mixed formats". */
export function artistQuality(formats = []) {
  const known = (formats || []).filter(f => f && f.fmt); const tot = known.reduce((n, f) => n + (f.tracks || 0), 0); if (!tot) return null;
  const top = known[0], ll = known.filter(f => LOSSLESS.has(f.fmt)).reduce((n, f) => n + (f.tracks || 0), 0) / tot;
  let detail;
  if (ll >= 1) detail = known.length === 1 ? (qualityOf(top)?.detail || 'lossless') : 'lossless';
  else if (ll >= 0.5) detail = 'mostly lossless';
  else if (known.length === 1) detail = top.kbps > 0 ? top.kbps + ' kbps' : '';
  else detail = 'mixed formats';
  return { fmt: top.fmt, detail, lossless: LOSSLESS.has(top.fmt) };
}
/** "just now", "12 min ago", "3 h ago", "yesterday", "4 days ago", "last week", "3 weeks ago", "last month", "9 months ago", "1 year ago", "3 years ago". */
export function agoText(iso, now = Date.now()) {
  const t = typeof iso === 'number' ? iso : Date.parse(iso); if (!Number.isFinite(t)) return '';
  const m = Math.max(0, now - t) / 60000, hr = m / 60, d = hr / 24;
  if (m < 1) return 'just now'; if (m < 60) return `${Math.round(m)} min ago`; if (hr < 24) return `${Math.round(hr)} h ago`;
  if (d < 2) return 'yesterday'; if (d < 7) return `${Math.floor(d)} days ago`; if (d < 14) return 'last week'; if (d < 31) return `${Math.floor(d / 7)} weeks ago`;
  const mo = Math.floor(d / 30.44); if (mo < 12) return mo <= 1 ? 'last month' : `${mo} months ago`;
  const y = Math.floor(d / 365.25); return y <= 1 ? '1 year ago' : `${y} years ago`;
}
const sameDay = (a, b) => { const x = new Date(a), y = new Date(b); return x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth() && x.getDate() === y.getDate(); };
export const playedLabel = (iso, now = Date.now()) => iso ? 'Played ' + agoText(iso, now) : '';
export const addedLabel = (iso, now = Date.now()) => { const t = Date.parse(iso); if (!Number.isFinite(t)) return ''; return sameDay(t, now) ? 'Added today' : 'Added ' + agoText(t, now); };
export const lastPlayedLabel = (iso, now = Date.now()) => iso ? 'Last played ' + agoText(iso, now) : 'Never played';
/** 0.8.3 Home shelves: "6 plays" (On repeat) and "2 songs rated 4★+" (Top rated). */
export const playsLabel = n => `${n} play${n === 1 ? '' : 's'}`;
export const ratedLabel = n => `${n} song${n === 1 ? '' : 's'} rated 4★+`;
/** 2520000 -> "42 min", 20460000 -> "5 h 41 min". */
export function fmtTotal(ms) { const min = Math.max(1, Math.round((Number(ms) || 0) / 60000)); return min >= 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min} min`; }
/** Cover tint from RGBA pixels (a tiny downsample). Colorful, bright pixels are sorted into 12 hue buckets and the strongest bucket wins (an
 *  orange-and-teal cover gives orange or teal, never the grey their average would be); a dark result is lifted so it reads on the backdrop.
 *  Returns "r g b" (for rgb(var(--tint))) or null for an empty picture. */
export function tintOf(px) {
  const bins = Array.from({ length: 12 }, () => [0, 0, 0, 0]); let R = 0, G = 0, B = 0, W = 0;
  for (let i = 0; i + 3 < px.length; i += 4) {
    if (px[i + 3] < 128) continue;
    const r = px[i], g = px[i + 1], b = px[i + 2], mx = Math.max(r, g, b), mn = Math.min(r, g, b), c = mx - mn;
    const w = Math.pow(c / 255 + 0.05, 2) * (mx / 255 + 0.02); R += r * w; G += g * w; B += b * w; W += w;
    if (c < 24) continue;   // greys have no hue
    let hue = mx === r ? ((g - b) / c) % 6 : mx === g ? (b - r) / c + 2 : (r - g) / c + 4; if (hue < 0) hue += 6;
    const k = Math.min(11, Math.floor(hue * 2)), bn = bins[k]; bn[0] += r * w; bn[1] += g * w; bn[2] += b * w; bn[3] += w;
  }
  if (!(W > 0)) return null;
  const top = bins.reduce((a, b) => b[3] > a[3] ? b : a);
  let t = top[3] > W * 0.12 ? [top[0] / top[3], top[1] / top[3], top[2] / top[3]] : [R / W, G / W, B / W];
  const m = Math.max(...t); if (m < 150) t = t.map(v => Math.min(255, v * 150 / Math.max(m, 1)));
  return t.map(v => Math.round(v)).join(' ');
}
