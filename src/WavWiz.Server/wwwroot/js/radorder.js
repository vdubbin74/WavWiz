// 0.8.1 t2732u: pure helpers for the My stations order (custom list on the server). No DOM, so node tests can import this file.
/** Move station at index `i` to a new place. how: 'up' | 'down' | 'top' | 'bottom'. Returns a new id list, or the same array when nothing changes. */
export function moveStation(ids, i, how) {
  const n = ids.length; if (i < 0 || i >= n) return ids;
  let to = i;
  if (how === 'up') to = i - 1; else if (how === 'down') to = i + 1; else if (how === 'top') to = 0; else if (how === 'bottom') to = n - 1; else return ids;
  return moveStationTo(ids, i, to);
}
/** Drag drop: move index `from` to index `to` (both 0..n-1). */
export function moveStationTo(ids, from, to) {
  const n = ids.length;
  if (from < 0 || from >= n || to < 0 || to >= n || from === to) return ids;
  const next = ids.slice(); const [x] = next.splice(from, 1); next.splice(to, 0, x); return next;
}
/** Insertion index 0..n for dragging row `from` to a gap `t` (0..n, "before row t"), or null when the order would not change. */
export function moveForDrop(from, t, n) {
  if (from < 0 || from >= n) return null; const to = t > from ? t - 1 : t; return to === from || to < 0 || to >= n ? null : { from, to };
}
/** Apply a saved id list: named ids first, anything not named keeps its incoming relative order after them. */
export function applyRadioOrder(stations, orderIds) {
  const rows = stations || [], order = orderIds || [];
  if (!order.length) return rows.slice();
  const pos = new Map(); order.forEach((id, i) => { if (!pos.has(id)) pos.set(id, i); });
  return rows.map((r, i) => [pos.has(r.id) ? pos.get(r.id) : Infinity, i, r]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(x => x[2]);
}
/** Rewrite the id list: 'az' (name A–Z), 'recent' (newest / highest id first), 'favorites' (favorites first, then A–Z). */
export function sortStationIds(stations, mode) {
  const rows = (stations || []).slice();
  const name = r => (r.name || '').toLocaleLowerCase();
  if (mode === 'az') rows.sort((a, b) => name(a).localeCompare(name(b)) || a.id - b.id);
  else if (mode === 'recent') rows.sort((a, b) => b.id - a.id);
  else if (mode === 'favorites') rows.sort((a, b) => (b.favorite ? 1 : 0) - (a.favorite ? 1 : 0) || name(a).localeCompare(name(b)) || a.id - b.id);
  else return rows.map(r => r.id);
  return rows.map(r => r.id);
}
/** Insertion index in a wrapping tile grid (or a single-column list) from pointer position and item boxes. */
export function gridDropIndex(boxes, x, y) {
  if (!boxes.length) return 0;
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i], midX = (b.left + b.right) / 2, lastInRow = i === boxes.length - 1 || boxes[i + 1].top > b.bottom - 4;
    if (y < b.top) return i;
    if (y <= b.bottom) {
      if (x <= midX) return i;
      if (lastInRow) return i + 1;
    }
  }
  return boxes.length;
}

/** Pixel box for the insert line at insertion index `t` (0..n).
 *  grid: a vertical accent between tiles in a row (at a row wrap, the pointer y picks the end of the previous row or the start of the next).
 *  otherwise: a horizontal line across the list (or across the item boxes). */
export function dropLineRect(boxes, t, { grid = false, x = 0, y = 0, list = null } = {}) {
  if (!boxes.length) return null;
  const n = boxes.length;
  const i = Math.max(0, Math.min(n, t | 0));
  if (!grid) {
    const left = list ? list.left : Math.min(...boxes.map(b => b.left));
    const width = list ? list.width : (Math.max(...boxes.map(b => b.right)) - left);
    const top = i < n ? boxes[i].top : boxes[n - 1].bottom;
    return { left, top, width, height: 3, vertical: false };
  }
  let b, left;
  if (i === 0) { b = boxes[0]; left = b.left; }
  else if (i === n) { b = boxes[n - 1]; left = b.right; }
  else {
    const prev = boxes[i - 1], next = boxes[i];
    const sameRow = next.top < prev.bottom - 4;
    if (sameRow) {
      left = (prev.right + next.left) / 2;
      const top = Math.min(prev.top, next.top);
      const bottom = Math.max(prev.bottom, next.bottom);
      return { left, top, width: 3, height: bottom - top, vertical: true };
    }
    if (y < (prev.bottom + next.top) / 2) { b = prev; left = prev.right; }
    else { b = next; left = next.left; }
  }
  return { left, top: b.top, width: 3, height: b.bottom - b.top, vertical: true };
}

/** Menu rows for Move up / down / top / bottom. disabled + hint when the station cannot move, or when a search filter is on. */
export function stationMoveItems(i, n, { can = true, filtered = false } = {}) {
  const blocked = !can || filtered || n < 2;
  const hint = filtered ? 'Clear the search to reorder.' : null;
  const top = blocked || i <= 0, bot = blocked || i >= n - 1;
  return [
    { id: 'up', label: 'Move up', disabled: top, hint: top && !blocked && i <= 0 ? 'Already at the top.' : hint },
    { id: 'down', label: 'Move down', disabled: bot, hint: bot && !blocked && i >= n - 1 ? 'Already at the bottom.' : hint },
    { id: 'top', label: 'Move to top', disabled: top, hint: top && !blocked && i <= 0 ? 'Already at the top.' : hint },
    { id: 'bottom', label: 'Move to bottom', disabled: bot, hint: bot && !blocked && i >= n - 1 ? 'Already at the bottom.' : hint },
  ];
}

/** Display-sort My stations without rewriting the saved server order. `custom` keeps the incoming (saved) order. flip reverses Name / Recently added / Favorites first. */
export const RADIO_SORTS = [['custom', 'My order'], ['name', 'Name'], ['recent', 'Recently added'], ['favorites', 'Favorites first']];
export const isRadioFlipSort = key => key && key !== 'custom';
export function sortStations(stations, key, flip = false) {
  const rows = (stations || []).slice();
  if (key === 'custom' || !key) return rows;
  const mode = key === 'name' ? 'az' : key;
  const ids = sortStationIds(rows, mode);
  const byId = new Map(rows.map(r => [r.id, r]));
  const out = ids.map(id => byId.get(id)).filter(Boolean);
  return flip && isRadioFlipSort(key) ? out.reverse() : out;
}
