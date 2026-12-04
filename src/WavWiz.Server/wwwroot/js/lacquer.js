// WavWiz 0.8.1 render 1A "Lacquer" (approved): the premium look. Soft lacquered panels, cards and buttons in the theme's own colors
// (app.css html.lacq). The tag / chip style is unchanged on purpose (receiver-style 9 px caps, square corners, 1 px outline).
// Settings > Appearance > Theme > Soft effects: Auto (default) / On / Off. Off - and Auto on a TV browser or a Raspberry Pi - adds
// html.noblur: no backdrop blur, no blurred shadows or glows, solid surfaces. A per-device choice saved in localStorage, followed across tabs.
import { tvMode } from './tv.js';
export const SOFTFX_KEY = 'wavwiz.softfx';
export const SOFTFX = [['auto', 'Auto', 'On, except on a TV browser or a Raspberry Pi'], ['on', 'On', 'Blur and glow everywhere'], ['off', 'Off', 'Solid surfaces, no blur or glow (lighter for slow devices)']];
export const normSoftFx = v => (SOFTFX.some(([id]) => id === v) ? v : 'auto');
/** Pure: a Raspberry Pi (or other small ARM Linux board) browser. */
export const isPiUa = (ua = globalThis.navigator?.userAgent || '') => /Raspbian|Raspberry|\bCrOS armv7l|Linux armv7l|Linux armv8l|Linux aarch64/i.test(ua) && !/Android/i.test(ua);
/** Pure: are the soft effects (blur / glow) on for this device? */
export const softFxOn = (pref, { tv = false, pi = false } = {}) => { const p = normSoftFx(pref); return p === 'on' || (p === 'auto' && !tv && !pi); };
export function loadSoftFx(store = globalThis.localStorage) { try { return normSoftFx(store?.getItem(SOFTFX_KEY)); } catch { return 'auto'; } }
function paint(pref) {
  if (typeof document === 'undefined' || !document.documentElement) return;
  const el = document.documentElement; let tv = false; try { tv = tvMode(); } catch { /* old */ }
  el.classList.add('lacq');
  el.classList.toggle('noblur', !softFxOn(pref, { tv, pi: isPiUa() }));
  el.dataset.softfx = normSoftFx(pref);
}
export function applySoftFx(v, store = globalThis.localStorage) {
  const s = normSoftFx(v);
  try { store?.setItem(SOFTFX_KEY, s); } catch { /* private mode */ }
  paint(s); try { window.dispatchEvent(new CustomEvent('wavwiz:softfx', { detail: s })); } catch { /* node */ }
  return s;
}
if (typeof document !== 'undefined' && document.documentElement) {
  paint(loadSoftFx());
  globalThis.addEventListener?.('storage', ev => { if (ev.key === SOFTFX_KEY || ev.key == null) paint(loadSoftFx()); });
}
