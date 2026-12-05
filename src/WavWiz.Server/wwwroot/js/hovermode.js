// WavWiz 0.8.1 (t2776u-t2777u) one-tap rule for touch. iOS Safari treats the FIRST tap on an element as a "hover" when :hover rules or mouseover / mouseenter /
// pointerenter handlers change what is visible (a row's menu or play button appears, a submenu opens, a preview recolors) - and then it does NOT send the click, so
// the person has to tap twice. Hover effects are therefore only for a real mouse: CSS wraps every :hover rule in @media (hover:hover) and (pointer:fine) (see
// tests/js/v081hover.test.mjs), and script-driven hover effects ask canHover() first. No imports: the unit tests load it alone.
export const HOVER_QUERY = '(hover:hover) and (pointer:fine)';
/** True when the primary input can really hover (a mouse or trackpad). A phone or tablet (touch) is false. Unknown environments count as hover-capable. */
export function canHover(mm = globalThis.matchMedia) {
  try { return typeof mm === 'function' ? !!mm.call(globalThis, HOVER_QUERY).matches : true; } catch { return true; }
}
/** For pointer events (pointerenter / pointerover): only a mouse hovers; touch and pen taps are clicks. */
export const isMouseEvent = ev => !ev || !ev.pointerType || ev.pointerType === 'mouse';
/** Is this click a finger tap (Announce: tap to start, tap to stop) and not the click that follows a mouse hold? Pure, so it is unit-tested. */
export const isTapClick = (pointerType, clickPointerType, touchLook) => pointerType === 'touch' || clickPointerType === 'touch' || (!pointerType && !!touchLook);
