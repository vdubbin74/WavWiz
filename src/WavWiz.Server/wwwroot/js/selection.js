// 0.8.3: multi-select songs in the Library. One shared selection (a list of local song ids, in the order they were picked) with:
//   PC     Ctrl/Cmd-click toggles a song, Shift-click picks the range from the last one; a plain click still plays / opens.
//   Phone  "Select" in a song's menu / sheet starts selecting; from then on a tap or a long-press toggles. A plain tap outside
//          selecting is unchanged, and so is the long-press menu.
// Rows join in through bindSelectable(); the sticky bar with the actions lives in selbar.js. The pure helpers are unit-tested in node.
const ids = [];                 // picked song ids, in pick order
let anchor = null;              // the last row toggled (Shift-click ranges start here)
const subs = new Set();
const fire = () => { paintRows(); for (const f of [...subs]) { try { f(); } catch { /* a bad listener must not break selecting */ } } };

export const selCount = () => ids.length;
export const selActive = () => ids.length > 0;
export const isSelected = id => ids.includes(id);
export const selIds = () => ids.slice();
export function onSelChange(fn) { subs.add(fn); return () => subs.delete(fn); }
export const isSelectableRef = ref => !!ref && ref.kind === 'tracks' && Array.isArray(ref.ids) && ref.ids.length === 1 && Number.isInteger(ref.ids[0]);

/** Pure: the ids between a and b (both included) in the order of `order`; just [b] when a is not in the list. */
export function rangeBetween(order, a, b) {
  const i = order.indexOf(a), j = order.indexOf(b);
  if (j < 0) return [];
  if (i < 0) return [b];
  const [lo, hi] = i <= j ? [i, j] : [j, i];
  return order.slice(lo, hi + 1);
}
/** Pure: the picked ids sorted by where they sit on screen (`domOrder`); ids that are not on screen keep their pick order at the end. */
export function inListOrder(picked, domOrder) {
  const seen = new Set(), out = [];
  for (const id of domOrder) if (picked.includes(id) && !seen.has(id)) { seen.add(id); out.push(id); }
  for (const id of picked) if (!seen.has(id)) { seen.add(id); out.push(id); }
  return out;
}
/** Pure: what a click on a row does while selecting. 'toggle' | 'range' | null (not a selecting click: play / open as usual). */
export function selClickAction({ ctrl = false, meta = false, shift = false, active = false, hasAnchor = false } = {}) {
  if (shift && hasAnchor) return 'range';
  if (ctrl || meta || shift) return 'toggle';
  return active ? 'toggle' : null;
}

export function toggleSel(id) {
  const i = ids.indexOf(id);
  if (i >= 0) ids.splice(i, 1); else ids.push(id);
  anchor = id; fire();
}
export function addRange(list) {
  for (const id of list) if (!ids.includes(id)) ids.push(id);
  if (list.length) anchor = list[list.length - 1];
  fire();
}
export function selectOnly(id) { ids.length = 0; ids.push(id); anchor = id; fire(); }
export function clearSel() { if (!ids.length && anchor == null) return; ids.length = 0; anchor = null; fire(); }
export const selAnchor = () => anchor;

/** The song ids on screen around a row, in order: the row's own list (a Library list, an album page, search results, a playlist). */
function domOrderOf(el) {
  const scope = el.closest?.('ul,ol,.pm-top') || el.parentNode;
  return [...(scope?.querySelectorAll?.('[data-tid]') || [])].map(n => Number(n.getAttribute('data-tid'))).filter(Number.isInteger);
}
/** All song ids on screen (for acting in list order). */
export function onScreenOrder() {
  return [...document.querySelectorAll('[data-tid]')].map(n => Number(n.getAttribute('data-tid'))).filter(Number.isInteger);
}

function paintRows() {
  if (typeof document === 'undefined') return;
  const on = ids.length > 0;
  document.documentElement.classList.toggle('selecting', on);
  for (const n of document.querySelectorAll('[data-tid]')) {
    const sel = ids.includes(Number(n.getAttribute('data-tid')));
    n.classList.toggle('selected', sel); n.setAttribute('aria-selected', String(sel));
  }
}

/** Make a song row selectable: tags it with its song id and listens (capture, so before the row's own click) for selecting clicks.
 *  Buttons, links and inputs inside the row keep their own job (heart, stars, ⋯). */
export function bindSelectable(el, id) {
  if (!Number.isInteger(id) || !el?.addEventListener) return el;
  el.setAttribute('data-tid', String(id));
  if (ids.includes(id)) { el.classList.add('selected'); el.setAttribute('aria-selected', 'true'); }
  el.addEventListener('mousedown', ev => { if (ev.shiftKey || ev.ctrlKey || ev.metaKey) ev.preventDefault(); });   // no text selection while picking
  el.addEventListener('click', ev => {
    if (ev.target?.closest?.('button,a,input,select,textarea,.more')) return;
    const act = selClickAction({ ctrl: ev.ctrlKey, meta: ev.metaKey, shift: ev.shiftKey, active: selActive(), hasAnchor: anchor != null });
    if (!act) return;
    ev.preventDefault(); ev.stopImmediatePropagation();
    if (act === 'range') addRange(rangeBetween(domOrderOf(el), anchor, id)); else toggleSel(id);
  }, true);
  return el;
}
