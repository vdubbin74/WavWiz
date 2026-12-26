// 0.8.3: live radio's track line. While a station plays, the position line (every Now Playing layout, the bottom bar, the phone, the condensed player and the mini)
// becomes a thin wave in the theme color that bounces with the vocal / mid range (the 500 Hz, 1 kHz and 2 kHz bands of the shared /ws/viz feed; instrumentals move it too).
// ONE shared loop (about 30 fps, one path per wave) runs only while a wave is on screen, the page is visible, the stream is playing and motion is allowed.
//   Reduce motion (Settings > Appearance > Effects, <html data-rm="on">) and a TV page (html.tv, like the dial LEDs): the same wave, held still.
//   Wakes on visibilitychange, focus, pageshow, resume and 'wavwiz:animwake' / 'wavwiz:reducemotion' (like the other loops).
import { spectrumTap } from './viz.js';
import { LiveLevel, waveEnvelope, waveHeights } from './livecore.js';

const BAR = 2.2, STEP = 4.5, FRAME_MS = 33;
const waves = new Map();            // host element -> { cv, w, h, env, n }
const lvl = new LiveLevel(); let ro = null;
let playing = false, raf = 0, untap = null, last = 0, bytes = null, audible = false, lvNow = 0, started = false, colorAt = 0;
const doc = () => globalThis.document, root = () => doc()?.documentElement;
const still = () => { const r = root(); return !r || r.classList.contains('tv') || r.dataset.rm === 'on'; };   // TV: still, like the dial LEDs
const hiddenPage = () => !!doc()?.hidden;
const motionOn = () => playing && !hiddenPage() && !still() && waves.size > 0;

function mk(host) {
  const cv = doc().createElement('canvas'); cv.className = 'livewave'; cv.setAttribute('aria-hidden', 'true');
  host.append(cv); host.classList.add('lw-on'); return { cv, w: 0, h: 0, env: null, n: 0, dpr: 1, color: '', hs: null };
}
/** Turns a host's position line into the live wave (on = true) or back (on = false). Safe to call on every paint. */
export function setLiveWave(host, on, isPlaying = true) {
  if (!host || !doc()) return;
  const has = waves.has(host), p = !!isPlaying; if (on === has && p === playing) return;      // nothing changed (called on every position tick)
  if (on && !has) { waves.set(host, mk(host)); wire(); ro?.observe(host); }
  else if (!on && has) { const w = waves.get(host); w.cv.remove(); host.classList.remove('lw-on'); waves.delete(host); ro?.unobserve(host); }
  playing = p; refresh();
}
/** The stream is paused / playing (the wave rests at a thin line while paused). */
export function setLivePlaying(p) { playing = !!p; refresh(); }

function size(w, host, skipOff) {
  const r = host.getBoundingClientRect(), vh = globalThis.innerHeight || 1e9, vw = globalThis.innerWidth || 1e9;
  if (skipOff && (r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw)) { w.w = 0; return false; }      // moving wave only: skip what is scrolled / docked off screen (a still wave is drawn once, wherever it is)
  // HWMP-117 (Trevor, Dec 20 2026): the layout width, not the on-screen rect: desktop full-screen Now Playing scales its design stage by
  // --npk, so getBoundingClientRect().width is the scaled width and the wave canvas (styled to that many CSS px) came out npk x too narrow.
  const W = Math.round(host.clientWidth || r.width), H = Math.max(12, Math.min(18, Math.round(host.clientHeight || r.height) || 18)), dpr = Math.min(2, globalThis.devicePixelRatio || 1);
  if (!W) { w.w = 0; return false; }
  if (W !== w.w || H !== w.h || dpr !== w.dpr) {
    w.w = W; w.h = H; w.dpr = dpr; w.cv.width = Math.round(W * dpr); w.cv.height = Math.round(H * dpr); w.cv.style.width = W + 'px'; w.cv.style.height = H + 'px';
    w.n = Math.max(1, Math.floor(W / STEP)); w.env = waveEnvelope(w.n); w.hs = new Float64Array(w.n);
  }
  return true;
}
function draw(t) {
  const now = globalThis.performance?.now?.() ?? 0, recolor = now - colorAt > 1500; if (recolor) colorAt = now;
  const mo = motionOn(), lv = mo ? lvNow : (playing ? 0.5 : 0);             // held still = a calm mid-height wave; paused = a thin line
  for (const [host, w] of waves) {
    if (!size(w, host, mo)) continue;
    const cx = w.cv.getContext('2d'); if (!cx) continue;
    if (recolor || !w.color) w.color = globalThis.getComputedStyle?.(w.cv).color || '#ffffff';
    cx.setTransform(w.dpr, 0, 0, w.dpr, 0, 0); cx.clearRect(0, 0, w.w, w.h); cx.fillStyle = w.color;
    const hs = waveHeights(w.env, lv, mo ? t : 0, w.hs), gap = (w.w - (w.n - 1) * STEP - BAR) / 2;
    cx.beginPath();
    for (let i = 0; i < w.n; i++) { const bh = Math.max(2, hs[i] * w.h), x = gap + i * STEP, y = (w.h - bh) / 2; if (cx.roundRect) cx.roundRect(x, y, BAR, bh, BAR / 2); else cx.rect(x, y, BAR, bh); }
    cx.fill();
  }
}
function frame(ts) {
  raf = 0; if (!motionOn()) { refresh(); return; }      // hidden / stopped meanwhile: let go of the feed
  raf = globalThis.requestAnimationFrame(frame);
  if (ts - last < FRAME_MS) return; last = ts;
  lvNow = audible ? lvl.step(bytes) : lvl.step(null);
  draw(ts / 1000);
}
function refresh() {
  if (motionOn()) {
    if (!untap) untap = spectrumTap((win, aud, bands) => { audible = !!aud; bytes = bands || null; });
    if (!raf && globalThis.requestAnimationFrame) raf = globalThis.requestAnimationFrame(frame);
  } else {
    if (untap) { untap(); untap = null; } if (raf) { globalThis.cancelAnimationFrame?.(raf); raf = 0; } lvl.reset(); lvNow = 0; audible = false; bytes = null;
    if (waves.size) draw(0);                                  // one still frame (paused / reduced motion / TV / hidden)
  }
}
function wire() {
  if (started) return; started = true;
  const d = doc(), g = globalThis, wake = () => { if (raf) { g.cancelAnimationFrame?.(raf); raf = 0; } refresh(); };   // hidden -> let go of the feed; visible -> start again
  d.addEventListener('visibilitychange', wake); g.addEventListener('focus', wake); g.addEventListener('pageshow', wake); d.addEventListener('resume', wake);
  g.addEventListener('wavwiz:animwake', wake); g.addEventListener('wavwiz:theme', () => { colorAt = -1e9; if (!motionOn()) draw(0); }); g.addEventListener('wavwiz:npstyle', () => { colorAt = -1e9; if (!motionOn()) draw(0); });
  if (g.ResizeObserver) ro = new g.ResizeObserver(() => { if (waves.size && !motionOn()) draw(0); }), [...waves.keys()].forEach(x => ro.observe(x)); g.addEventListener('wavwiz:reducemotion', wake); g.addEventListener('resize', () => { if (waves.size && !motionOn()) draw(0); });
}
