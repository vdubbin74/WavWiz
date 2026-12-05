// 0.8.1 HWMP-35 (t2788u): the browser's own right-click menu (Back, Refresh, Save as, Print, Inspect) never shows in WavWiz - only in a field you
// type in (copy / paste there). Every WavWiz menu (zones, speakers, radio tiles, library and queue rows, title pins) calls preventDefault first;
// this guard runs last (window, bubble phase) and only blocks what nothing else handled.
const TYPED = new Set(['', 'text', 'search', 'email', 'url', 'tel', 'password', 'number']);
/** True when the native menu may open: a text input / textarea / contenteditable (not disabled or read-only). Pure. */
export function nativeMenuOk(t) {
  const e = t?.closest?.('input,textarea,[contenteditable]'); if (!e) return false;
  const tag = String(e.tagName || '').toUpperCase();
  if (tag === 'INPUT') return TYPED.has(String(e.getAttribute('type') || '').toLowerCase()) && !e.disabled;
  if (tag === 'TEXTAREA') return !e.disabled;
  const ce = e.getAttribute('contenteditable'); return ce !== 'false';
}
let installed = false;
export function installCtxGuard(win = typeof window !== 'undefined' ? window : null) {
  if (installed || !win?.addEventListener) return false; installed = true;
  win.addEventListener('contextmenu', ev => { if (ev.defaultPrevented || nativeMenuOk(ev.target)) return; ev.preventDefault(); });
  return true;
}
