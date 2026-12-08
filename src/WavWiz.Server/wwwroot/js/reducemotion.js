// 0.8.3 (Trevor: the Now Playing record / CD / Tape art and the Analog dial tick LEDs stood still while music played).
// Windows WebView2 reports prefers-reduced-motion: reduce when Windows "Animation effects" is off (common after remote desktop / performance
// settings), which silently froze every music-driven animation. New in-app setting "Reduce motion" (Settings > Appearance > Effects):
//   off (default) = these music-driven animations always run; on = always still; windows = follow the Windows / browser setting.
// Stored on this device (localStorage). The result is published as <html data-rm="off|on">, which the CSS reads.
export const RM_KEY = 'wavwiz.reducemotion';
export const RM_CHOICES = [['off', 'Off'], ['windows', 'Follow Windows'], ['on', 'On']];
const norm = v => (v === 'on' || v === 'windows' ? v : 'off');
export function loadReduceMotion(store = globalThis.localStorage) { try { return norm(store?.getItem(RM_KEY)); } catch { return 'off'; } }
const osReduce = () => { try { return !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };
/** true = hold music-driven animations still. */
export function reduceMotion(choice = loadReduceMotion()) { return choice === 'on' || (choice === 'windows' && osReduce()); }
export function applyReduceMotion() {
  const root = globalThis.document?.documentElement; if (!root) return;
  root.dataset.rm = reduceMotion() ? 'on' : 'off';
  try { globalThis.dispatchEvent?.(new CustomEvent('wavwiz:reducemotion', { detail: root.dataset.rm })); } catch { /* no CustomEvent */ }
}
export function saveReduceMotion(v) { try { globalThis.localStorage?.setItem(RM_KEY, norm(v)); } catch { /* private mode */ } applyReduceMotion(); }
try { globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').addEventListener?.('change', applyReduceMotion); } catch { /* older engines */ }
try { globalThis.addEventListener?.('storage', ev => { if (ev.key === RM_KEY) applyReduceMotion(); }); } catch { /* no window */ }
applyReduceMotion();

// 0.8.3: wake music-driven CSS animations when the page comes back (WebView2 occlusion / minimize / remote desktop can leave them paused).
// A one-frame <html data-animwake> drops the animation (CSS) and removing it starts it again; JS loops (visualizers, dial LEDs) get 'wavwiz:animwake'.
function wakeAnims() {
  const root = globalThis.document?.documentElement; if (!root || globalThis.document.hidden) return;
  applyReduceMotion();
  root.setAttribute('data-animwake', '');
  const done = () => { root.removeAttribute('data-animwake'); try { globalThis.dispatchEvent?.(new Event('wavwiz:animwake')); } catch { /* no Event */ } };
  if (typeof globalThis.requestAnimationFrame === 'function') globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(done)); else setTimeout(done, 32);
}
try {
  const doc = globalThis.document;
  doc?.addEventListener?.('visibilitychange', wakeAnims);
  globalThis.addEventListener?.('focus', wakeAnims); globalThis.addEventListener?.('pageshow', wakeAnims); doc?.addEventListener?.('resume', wakeAnims);
} catch { /* no window */ }
