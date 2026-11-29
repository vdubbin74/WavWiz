// WavWiz 0.7.3 t2225u / 0.8.0: a narrow PC window looks like the phone.
//  html.phonelook = a real phone (html.handset) OR any window in the narrow layout.
//  0.8.0: the Option C half-screen desktop layout (901–1279) is removed. Those widths use the
//  existing narrow phonelook layout (same as ≤900). Display size zoom counts: layout width is
//  CSS px / --z, so 1400 at 125 % is still narrow. Phone-only RESTRICTIONS and touch behavior
//  stay on html.handset — a narrow PC window keeps every desktop feature (pins, Home, the full
//  menus). Never decide what is available from the window width.
export const NARROW_MAX = 1279;
export const PHONE_LOOK_MQ = `(max-width:${NARROW_MAX}px)`;
/** Pure: does this window get the phone look? */
export const phoneLook = (realPhone, narrow) => !!realPhone || !!narrow;
/** Pure: narrow layout at this CSS width and Display size zoom. A window that is still ≤900 CSS px
 *  stays the phone layout even if zoomed out (same floor as before). */
export function isNarrowLayout(innerW, z = 1) {
  const zoom = z > 0 ? z : 1;
  if (!(innerW > 900)) return true;
  return (innerW / zoom) <= NARROW_MAX;
}
/** Set html.phonelook now and whenever the window crosses the breakpoint. Returns the current value.
 *  `size` is optional ({ w, z } or a function); tests omit it and use the media-query match only. */
export function installPhoneLook(realPhone, doc = typeof document !== 'undefined' ? document : null, mm = typeof matchMedia === 'function' ? matchMedia : null, size = null) {
  const root = doc?.documentElement; if (!root) return false;
  let mq = null; try { mq = mm ? mm(PHONE_LOOK_MQ) : null; } catch { mq = null; }
  const paint = () => {
    let narrow = !!mq?.matches;
    try {
      const s = typeof size === 'function' ? size() : size;
      if (s && s.w != null) narrow = isNarrowLayout(s.w, s.z ?? 1);
      else if (typeof document !== 'undefined' && doc === document && typeof globalThis.innerWidth === 'number')
        narrow = isNarrowLayout(globalThis.innerWidth, parseFloat(getComputedStyle(root).getPropertyValue('--z')) || 1);
    } catch { /* node / tests with a fake document */ }
    const on = phoneLook(realPhone, narrow);
    root.classList.toggle('phonelook', on);
    return on;
  };
  try { mq?.addEventListener ? mq.addEventListener('change', paint) : mq?.addListener?.(paint); } catch { /* old engines */ }
  try { const win = doc?.defaultView; win?.addEventListener?.('resize', paint); } catch { /* node */ }
  return paint();
}
