// WavWiz 0.7.3 t2225u / 0.8.0: a narrow PC window looks like the phone.
//  html.phonelook = a real phone (html.handset) OR any window at phone width (max-width:1100px).
//  LOOK rules (sizes, one-line headers, one-column grids, the tab bar on Now Playing, docked sheets) use html.phonelook.
//  Phone-only RESTRICTIONS and touch behavior stay on html.handset — a narrow PC window keeps every desktop feature
//  (pins, Home, the full menus). Never decide what is available from the window width.
//
//  0.8.0: the Option C half-screen desktop stays removed. Phonelook is ≤1100 CSS px or html.handset so a Windows
//  half-snap on a regular 1080p monitor or a 4K TV at 200 % (~960 CSS px, including window chrome) gets the narrow
//  phone look. Full screen at 1280, 1366, 1440 and 1920 stays desktop. A 4K TV at 200 % Windows scaling is 1920 CSS px
//  (devicePixelRatio 2) when maximized, and Appearance > Layout > Roomy still applies.
//
//  The CSS viewport is already in CSS pixels. Do not divide that width by devicePixelRatio, screen.width, or a
//  resolution media query — 1920/2 = 960 would wrongly treat a maximized TV as a half-snap. Display size (--z,
//  html { zoom }) does not shrink window.innerWidth or @media max-width in Chromium / WebView2, so the phonelook
//  decision follows the same CSS px as the media query. The Windows player locks WebView2 page zoom so a persisted
//  or accidental ZoomFactor cannot shrink a maximized 1920 window to 960 and flip the TV into phonelook.
export const NARROW_MAX = 1100;
export const NARROW_MIN = NARROW_MAX + 1;
export const PHONE_LOOK_MQ = `(max-width:${NARROW_MAX}px)`;
export const PHONE_WIDE_MQ = `(min-width:${NARROW_MIN}px)`;
/** Pure: does this window get the phone look? */
export const phoneLook = (realPhone, narrow) => !!realPhone || !!narrow;
/** Pure: narrow layout at this CSS width. `z` (Display size) and `dpr` are accepted so callers can pass them,
 *  but they must not shrink the width: innerWidth is already in CSS px (Windows / WebView2 DPI is already applied). */
export function isNarrowLayout(innerW, z = 1, dpr = 1) {
  void z; void dpr;
  return !(innerW > NARROW_MAX);
}
/** Set html.phonelook now and whenever the window crosses the breakpoint. Returns the current value.
 *  `size` is optional ({ w, z, dpr } or a function); tests omit it and use the media-query match only. */
export function installPhoneLook(realPhone, doc = typeof document !== 'undefined' ? document : null, mm = typeof matchMedia === 'function' ? matchMedia : null, size = null) {
  const root = doc?.documentElement; if (!root) return false;
  let mq = null; try { mq = mm ? mm(PHONE_LOOK_MQ) : null; } catch { mq = null; }
  const paint = () => {
    let narrow = !!mq?.matches;
    try {
      const s = typeof size === 'function' ? size() : size;
      if (s && s.w != null) narrow = isNarrowLayout(s.w, s.z ?? 1, s.dpr ?? 1);
      else if (typeof document !== 'undefined' && doc === document && typeof globalThis.innerWidth === 'number')
        narrow = isNarrowLayout(globalThis.innerWidth, parseFloat(getComputedStyle(root).getPropertyValue('--z')) || 1, globalThis.devicePixelRatio || 1);
    } catch { /* node / tests with a fake document */ }
    const on = phoneLook(realPhone, narrow);
    root.classList.toggle('phonelook', on);
    return on;
  };
  try { mq?.addEventListener ? mq.addEventListener('change', paint) : mq?.addListener?.(paint); } catch { /* old engines */ }
  try { const win = doc?.defaultView; win?.addEventListener?.('resize', paint); } catch { /* node */ }
  return paint();
}
