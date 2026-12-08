// WavWiz 0.7.3 t2225u / 0.8.0: a narrow PC window looks like the phone.
//  html.phonelook = a real phone (html.handset) OR a window at phone width that does not
//  fill its monitor. LOOK rules (sizes, one-line headers, one-column grids, the tab bar
//  on Now Playing, docked sheets) use html.phonelook.
//  Phone-only RESTRICTIONS and touch behavior stay on html.handset — a narrow PC window
//  keeps every desktop feature (pins, Home, the full menus). Never decide what is
//  available from the window width.
//
//  0.8.0: the Option C half-screen desktop stays removed. A Windows half-snap on a
//  regular 1080p monitor or a 4K TV at 200 % (~960 CSS px, including window chrome)
//  still gets the narrow phone look, because that window is only about half of
//  screen.availWidth. A window that fills most of its monitor never gets phonelook
//  unless the screen itself is phone-sized (CSS availWidth ≤ SCREEN_NARROW_MAX).
//  That keeps a 4K TV at 300 % (~1280 CSS px) or 350 % (~1097 CSS px) in the desktop
//  layout when it is maximized / full screen, even if page zoom or Windows scaling
//  has dropped the CSS viewport to ≤1100. A phone-sized screen (and html.handset)
//  still gets the phone look. Full screen at 1280, 1366, 1440 and 1920 stays desktop.
//  Appearance > Layout > Roomy still applies on those full-screen TVs.
//
//  The CSS viewport is already in CSS pixels. Do not divide that width by
//  devicePixelRatio — 1920/2 = 960 would wrongly treat a maximized 4K TV at 200 % as
//  a half-snap. Display size (--z, html { zoom }) does not shrink window.innerWidth
//  or @media max-width in Chromium / WebView2. The Windows player also locks
//  WebView2 page zoom so a persisted ZoomFactor cannot shrink a maximized window
//  on its own; the fill-screen rule is the backstop if the CSS viewport is still
//  ≤1100 while the window fills the monitor (html.wtb-maxed, or inner/outer width
//  ≥ FILL_RATIO of screen.availWidth). Phone-shell CSS follows html.phonelook, not
//  the raw max-width media query, so those two stay in agreement.
export const NARROW_MAX = 1100;
export const NARROW_MIN = NARROW_MAX + 1;
export const PHONE_LOOK_MQ = `(max-width:${NARROW_MAX}px)`;
export const PHONE_WIDE_MQ = `(min-width:${NARROW_MIN}px)`;
/** Fraction of screen.availWidth at which the window is treated as filling the monitor. */
export const FILL_RATIO = 0.85;
/** A window below this fraction of the screen is not maximized, whatever a (possibly stale) flag says. */
export const MAXED_MIN_RATIO = 0.5;
/** CSS screens at or below this are phone-sized. A 4K TV at 350 % is ~1097 and must
 *  not count as a narrow screen (1100 would have left that full-screen TV in phonelook). */
export const SCREEN_NARROW_MAX = 500;
/** Max width of the phonelook content column (Devices, Library, Queue), centered. */
export const PHONE_COL_MAX = 720;
/** Pure: does this window get the phone look? */
export const phoneLook = (realPhone, narrow) => !!realPhone || !!narrow;

const extraOpts = extra => {
  if (extra === true) return { maximized: true, outerW: 0 };
  if (extra && typeof extra === 'object') return { maximized: !!(extra.maximized || extra.filled), outerW: extra.outerW ?? extra.outer ?? 0 };
  return { maximized: false, outerW: 0 };
};

/** Pure: the window spans most of the monitor, or is maximized / fullscreen. */
export function isFillingScreen(innerW, screenW, outerW = 0, maximized = false) {
  const span = Math.max(Number(innerW) || 0, Number(outerW) || 0);
  // 0.8.1: html.wtb-maxed is only believed while the window really is big. The host's Maximize / Restore answer arrives after the page's own
  // resize event, so a restore-down from maximized (1920 -> 560) saw a stale "maximized" and kept the 3-pane desktop layout in a 560 px window.
  if (maximized) return !(screenW > 0 && span > 0 && span < MAXED_MIN_RATIO * screenW);
  return screenW > 0 && span >= FILL_RATIO * screenW;
}

/** Pure: narrow layout at this CSS width. `z` (Display size) and `dpr` are accepted so
 *  callers can pass them, but they must not shrink the width: innerWidth is already in
 *  CSS px (Windows / WebView2 DPI is already applied).
 *  `screenW` is screen.availWidth in CSS px. `extra` may be `{ outerW, maximized }`
 *  (or `true` for maximized). A window that fills most of a non-phone screen stays desktop. */
export function isNarrowLayout(innerW, z = 1, dpr = 1, screenW = 0, extra = null) {
  void z; void dpr;
  const { maximized, outerW } = extraOpts(extra);
  if (isFillingScreen(innerW, screenW, outerW, maximized) && !(screenW > 0 && screenW <= SCREEN_NARROW_MAX))
    return false;
  return !(innerW > NARROW_MAX);
}

/** 0.8.3: the desktop layout's own CSS sits in @media (min-width:1101px) blocks (and phone-width tweaks in (max-width:1100px) ones). When a window
 *  that fills its monitor keeps the desktop layout with a CSS viewport of 1100 or less (a 4K TV at 350 %, or WebView2 / browser page zoom on top of
 *  300 % / 250 %), the script said "desktop" but those media blocks said "phone width": the expanded Library lost Up next (base grid: Library + a 0 px
 *  column + the Devices rail, bottom bar shown) and Roomy's rules never applied, so Roomy looked like Full. While that happens the width breakpoint is
 *  re-pointed to the desktop: min-width:1101px blocks match, max-width:1100px blocks do not. Everything is put back as soon as the window is wider
 *  again or really gets the phone look. Other breakpoints (1280 px etc.) keep using the real width. Pure over the CSSOM it is given. */
const WIDE_RE = /\(\s*min-width\s*:\s*1101px\s*\)/i, NARROW_RE = /\(\s*max-width\s*:\s*1100px\s*\)/i;
const wideSaved = new Map();   // CSSMediaRule -> original mediaText
/** Pure: one media list's text as the desktop sees it ("(min-width: 1101px)" -> "all", "... and (max-width: 1100px)" -> "not all"). null = unchanged. */
export function wideMediaText(text) {
  const parts = String(text || '').split(','), out = [];
  let changed = false;
  for (const raw of parts) {
    const m = raw.trim();
    if (NARROW_RE.test(m)) { out.push('not all'); changed = true; continue; }
    if (WIDE_RE.test(m)) { const rest = m.replace(/\s*and\s*\(\s*min-width\s*:\s*1101px\s*\)/ig, '').replace(/\(\s*min-width\s*:\s*1101px\s*\)\s*and\s*/ig, '').trim(); out.push(WIDE_RE.test(rest) || !rest ? 'all' : rest); changed = true; continue; }
    out.push(m);
  }
  return changed ? out.join(', ') : null;
}
function eachMediaRule(rules, fn) {
  for (const r of Array.from(rules || [])) {
    if (r && r.media && typeof r.media.mediaText === 'string' && r.cssRules) fn(r);
    if (r && r.cssRules) eachMediaRule(r.cssRules, fn);
  }
}
/** Turn the desktop width remap on / off for every same-origin style sheet of `doc`. Returns how many media rules are remapped now. */
export function setWideMedia(on, doc = typeof document !== 'undefined' ? document : null) {
  if (!doc) return 0;
  if (!on) { for (const [r, t] of wideSaved) { try { r.media.mediaText = t; } catch { /* sheet gone */ } } wideSaved.clear(); try { doc.documentElement?.classList.remove('widemedia'); } catch { /* node */ } return 0; }
  for (const sh of Array.from(doc.styleSheets || [])) {
    let rules = null; try { rules = sh.cssRules; } catch { rules = null; }   // a cross-origin sheet cannot be read: skip it
    eachMediaRule(rules, r => { if (wideSaved.has(r)) return; const t = r.media.mediaText, n = wideMediaText(t); if (n == null) return; try { r.media.mediaText = n; wideSaved.set(r, t); } catch { /* read-only */ } });
  }
  try { doc.documentElement?.classList.add('widemedia'); } catch { /* node */ }
  return wideSaved.size;
}
/** Pure: does a desktop-layout window need the remap? (not the phone look, and the CSS viewport is at phone width) */
export const needsWideMedia = (phonelookOn, innerW) => !phonelookOn && Number(innerW) > 0 && Number(innerW) <= NARROW_MAX;

/** Live window measurements for isNarrowLayout / installPhoneLook. */
export function windowLayout(win = typeof globalThis !== 'undefined' ? globalThis : null, root = typeof document !== 'undefined' ? document.documentElement : null) {
  let z = 1;
  try { if (root && typeof getComputedStyle === 'function') z = parseFloat(getComputedStyle(root).getPropertyValue('--z')) || 1; } catch { /* node */ }
  let fullscreen = false;
  try { fullscreen = !!(typeof document !== 'undefined' && document.fullscreenElement) || !!(typeof matchMedia === 'function' && matchMedia('(display-mode: fullscreen)').matches); } catch { /* node */ }
  return {
    w: win?.innerWidth,
    z,
    dpr: win?.devicePixelRatio || 1,
    screenW: win?.screen?.availWidth || 0,
    outerW: win?.outerWidth || 0,
    maximized: !!(root?.classList?.contains('wtb-maxed') || fullscreen)
  };
}

/** Set html.phonelook now and whenever the window crosses the breakpoint. Returns the current value.
 *  `size` is optional ({ w, z, dpr, screenW, outerW, maximized } or a function); tests omit it
 *  and use the media-query match only. */
export function installPhoneLook(realPhone, doc = typeof document !== 'undefined' ? document : null, mm = typeof matchMedia === 'function' ? matchMedia : null, size = null) {
  const root = doc?.documentElement; if (!root) return false;
  let mq = null; try { mq = mm ? mm(PHONE_LOOK_MQ) : null; } catch { mq = null; }
  const paint = () => {
    let narrow = !!mq?.matches;
    try {
      const s = typeof size === 'function' ? size() : size;
      if (s && s.w != null) narrow = isNarrowLayout(s.w, s.z ?? 1, s.dpr ?? 1, s.screenW ?? s.screen ?? 0, s);
      else if (typeof document !== 'undefined' && doc === document && typeof globalThis.innerWidth === 'number')
        narrow = isNarrowLayout(globalThis.innerWidth, parseFloat(getComputedStyle(root).getPropertyValue('--z')) || 1, globalThis.devicePixelRatio || 1, globalThis.screen?.availWidth || 0, windowLayout(globalThis, root));
    } catch { /* node / tests with a fake document */ }
    const on = phoneLook(realPhone, narrow);
    let prev = false; try { prev = !!root.classList.contains('phonelook'); } catch { prev = false; }
    root.classList.toggle('phonelook', on);
    try { if (typeof document !== 'undefined' && doc === document) setWideMedia(needsWideMedia(on, globalThis.innerWidth), doc); } catch { /* node */ }   // 0.8.3
    if (prev !== on) {
      try { (doc.defaultView || globalThis).dispatchEvent?.(new CustomEvent('wavwiz:phonelook', { detail: on })); } catch { /* node */ }
    }
    return on;
  };
  try { mq?.addEventListener ? mq.addEventListener('change', paint) : mq?.addListener?.(paint); } catch { /* old engines */ }
  try { const win = doc?.defaultView; win?.addEventListener?.('resize', paint); } catch { /* node */ }
  try { globalThis.chrome?.webview?.addEventListener('message', ev => { if (ev?.data?.cmd === 'win') paint(); }); } catch { /* not the Player */ }
  // 0.8.3: a style sheet that loads later (a lazy panel's CSS) gets the same desktop width remap
  try { if (typeof MutationObserver === 'function' && doc === document && doc.head) new MutationObserver(ms => { if (!root.classList.contains('widemedia')) return; for (const m of ms) for (const n of m.addedNodes) if (n.tagName === 'LINK' || n.tagName === 'STYLE') { n.addEventListener?.('load', () => setWideMedia(true, doc)); setWideMedia(true, doc); } }).observe(doc.head, { childList: true }); } catch { /* old engines */ }
  return paint();
}
