// 0.8.2: pointer drag-to-reorder for the desktop Queue table (listtable.js). It replaces the browser's own HTML5 row drag
// (whose drag picture and drop line drifted away from the pointer under Display size / scroll) with the same rules as the
// 0.8.1 playlist drag (plorder.js): the floating copy of the row is held where it was grabbed, ONE drop line sits at the
// gap where the song will really land, edge auto-scroll (48 px zone, up to 20 px a frame), a 5 px start threshold, Esc cancels.
// The geometry is pure (unit tested in node, no DOM); attachQueueDrag() is the DOM part.
//
// Units: pointer events and getBoundingClientRect() are viewport pixels. The app's Display size is html{zoom}, so a
// position:fixed left/top and an absolutely positioned top are in CSS pixels = viewport pixels / zoom, and scrollTop is
// in CSS pixels as well. Every conversion below goes through that one zoom factor `z`.
import { reorder, movesFor, dropIndex } from './qdrag.js';
import { playlistEdgeScroll } from './plorder.js';
import { moveFor } from './qreorder.js';

export const EDGE_ZONE = 48, EDGE_MAX = 20, START_PX = 5;

/** The effective page zoom at `el` (Display size): currentCSSZoom where supported, else html's computed zoom, else 1. */
export function cssZoom(el = globalThis.document?.documentElement) {
  const a = Number(el?.currentCSSZoom); if (a > 0) return a;
  try { const b = Number(getComputedStyle(globalThis.document.documentElement).zoom); if (b > 0) return b; } catch { /* node */ }
  return 1;
}
/** Has the pointer moved far enough (5 CSS px) from where it went down to start a drag? */
export const dragMoved = (dx, dy, z = 1) => Math.hypot(dx, dy) / (z || 1) >= START_PX;
/** CSS left/top for the fixed floating row so the grabbed point (offX, offY inside the row, viewport px) stays under the pointer. */
export const ghostPos = ({ x, y, offX = 0, offY = 0, z = 1 }) => ({ left: (x - offX) / z, top: (y - offY) / z });
/** CSS `top` of a line inside a scrolling box (position:absolute in a position:relative scroller) for a gap at viewport y `gapY`. */
export const lineTopInScroller = ({ gapY, boxTop, scrollTop = 0, z = 1, clientTop = 0 }) => (gapY - boxTop) / z - clientTop + scrollTop;
/** Viewport y of the gap before row t (boxes = row rects), or after the last row, or `fallback` for an empty list. */
export const gapY = (boxes, t, fallback = 0) => (!boxes.length ? fallback : t < boxes.length ? boxes[t].top : boxes[boxes.length - 1].bottom);
/** Auto-scroll speed (CSS px per frame, negative = up) for a pointer at viewport y inside [top, bottom]; y is clamped so it never exceeds EDGE_MAX. */
export function edgeSpeed(y, top, bottom, z = 1) { return playlistEdgeScroll(Math.max(top, Math.min(bottom, y)), top, bottom, EDGE_ZONE * z, EDGE_MAX); }
/** Where the drop will land: the queue order after moving rows `sel` to gap t, the 1-based position of the first moved row, and whether nothing changes. */
export function dropPlan(n, sel, t) {
  const order = reorder(n, sel, t), mv = movesFor([...Array(n).keys()], order);
  const first = Math.min(...sel);
  return { order, pos: order.indexOf(first) + 1, noop: mv.length === 0, count: new Set(sel).size };
}
/** The single server move ({from, to}: remove at from, insert at to) for one row dragged to gap t, or null when it stays put. Same rule as plorder's moveFor. */
export const singleMove = (from, t, n) => moveFor(from, t, n);
/** The drop line's label. */
export function dropText({ pos, noop, count, sorted = false }) {
  if (sorted) return 'Drop to apply this sort';
  return noop ? `Stays at #${pos}` : count > 1 ? `Move ${count} songs here: #${pos}` : `Move here: #${pos}`;
}
/** Is the pointer inside the queue (the box +/- 12 px)? Letting go outside cancels. */
export const insideBox = (x, y, r, slack = 12) => x >= r.left - slack && x <= r.right + slack && y >= r.top - slack && y <= r.bottom + slack;

/**
 * Attach the mouse / pen / touch row drag to a Queue table.
 * opts: wrap (the scrolling box), tbody, thead (sticky header, optional), canStart(ev, tr) -> {rows:[indexes]} | null,
 * sorted() -> bool (a sort is showing: a drop asks to apply it instead of moving), onDrop(rows, t) -> Promise, onStart(), onEnd(),
 * rowAt(tr) -> index.  Returns { cancel, destroy, active }.
 */
export function attachQueueDrag(opts) {
  const { wrap, tbody } = opts;
  let s = null, raf = 0, destroyed = false;
  const line = document.createElement('div'); line.className = 'qdrop-line'; line.hidden = true; line.setAttribute('aria-hidden', 'true');
  const rowsEls = () => [...tbody.querySelectorAll('tr[data-i]')];
  const viewport = () => {
    const r = wrap.getBoundingClientRect(), head = opts.thead?.getBoundingClientRect?.();
    const top = Math.max(0, r.top, head && head.bottom > r.top && head.bottom < r.bottom ? head.bottom : 0);   // the sticky header covers the first rows
    return { top, bottom: Math.min(innerHeight, r.bottom), left: Math.max(0, r.left), right: Math.min(innerWidth, r.right), box: r };
  };
  const valid = () => !destroyed && s && wrap.isConnected && s.row.isConnected;
  const makeGhost = (row, count) => {
    const r = row.getBoundingClientRect(), z = s.z, g = document.createElement('div'); g.className = 'qdrag-ghost'; g.setAttribute('aria-hidden', 'true');
    const tbl = document.createElement('table'); tbl.className = 'qtable';
    const body = document.createElement('tbody'), c = row.cloneNode(true);
    c.removeAttribute('id'); c.querySelectorAll('[id]').forEach(n => n.removeAttribute('id'));
    c.querySelectorAll('.rm').forEach(n => n.remove());
    c.className = 'qghost-row'; c.removeAttribute('draggable'); c.removeAttribute('data-i');
    // copy the live cell widths so every column lines up exactly as in the queue
    [...row.cells].forEach((td, k) => { const t = c.cells[k]; if (t) t.style.width = td.getBoundingClientRect().width / z + 'px'; });
    body.append(c); tbl.append(body); g.append(tbl);
    g.style.width = r.width / z + 'px'; g.style.height = r.height / z + 'px';
    if (count > 1) { const b = document.createElement('span'); b.className = 'qdrag-count'; b.textContent = `${count} songs`; g.append(b); }
    return g;
  };
  function place() {
    if (!s?.moved) return;
    if (!valid()) { cancel(); return; }
    const z = s.z, v = viewport();
    // the floating row: the grabbed point stays under the pointer
    const gp = ghostPos({ x: s.x, y: s.y, offX: s.offX, offY: s.offY, z });
    s.ghost.style.left = gp.left + 'px'; s.ghost.style.top = Math.max(0, gp.top) + 'px';
    if (!insideBox(s.x, s.y, v.box)) { line.hidden = true; s.t = null; s.ghost.classList.add('out'); return; }
    s.ghost.classList.remove('out');
    const els = rowsEls(), boxes = els.map(e => e.getBoundingClientRect());
    const t = dropIndex(boxes, s.y), n = els.length, plan = dropPlan(n, s.rows, t), sorted = !!opts.sorted?.();
    s.t = t; s.plan = plan;
    // ONE line, fixed to the viewport (above the floating row), at the real gap, kept inside the visible part of the queue
    const gy = Math.max(v.top + 1.5 * z, Math.min(gapY(boxes, t, v.top), v.bottom - 1.5 * z));
    line.style.left = v.left / z + 'px'; line.style.width = Math.max(0, v.right - v.left) / z + 'px'; line.style.top = gy / z + 'px';
    line.classList.toggle('noop', plan.noop && !sorted); line.classList.toggle('label-below', gy < v.top + 24 * z);
    line.dataset.at = String(t); line.dataset.label = dropText({ ...plan, sorted });
    line.hidden = false;
  }
  function frame() {
    if (!s) return;
    if (!valid()) { cancel(); return; }
    if (s.moved) {
      const v = viewport(), box = v.box;
      if (insideBox(s.x, s.y, box)) { const sp = edgeSpeed(s.y, v.top, v.bottom, s.z); if (sp) wrap.scrollTop += sp; }
      place();   // also while the pointer is still: the rows moved under it
    }
    raf = requestAnimationFrame(frame);
  }
  function finish() {
    const d = s; if (!d) return null;
    s = null; cancelAnimationFrame(raf); raf = 0;
    window.removeEventListener('pointermove', move, true); window.removeEventListener('pointerup', up, true); window.removeEventListener('pointercancel', cancelEv, true);
    window.removeEventListener('keydown', esc, true); window.removeEventListener('resize', cancel); window.removeEventListener('blur', cancel);
    d.ghost?.remove(); line.remove(); line.hidden = true;
    document.body.classList.remove('qrow-dragging'); tbody.querySelectorAll('tr.qdrag-src').forEach(r => r.classList.remove('qdrag-src'));
    opts.onEnd?.(d); return d;
  }
  function cancel() { finish(); }
  const cancelEv = e => { if (e.pointerId === s?.id) cancel(); };
  const esc = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); cancel(); } };
  function move(e) {
    if (!s || e.pointerId !== s.id) return;
    if (!valid()) { cancel(); return; }
    s.x = e.clientX; s.y = e.clientY;
    if (!s.moved) {
      if (!dragMoved(s.x - s.x0, s.y - s.y0, s.z)) return;
      if (opts.canMove && !opts.canMove()) { cancel(); return; }
      s.moved = true; opts.onStart?.(s);
      s.ghost = makeGhost(s.row, s.rows.length); document.body.append(s.ghost, line);
      document.body.classList.add('qrow-dragging'); getSelection?.()?.removeAllRanges?.();
      rowsEls().forEach(r => r.classList.toggle('qdrag-src', s.rows.includes(+r.dataset.i)));
    }
    e.preventDefault(); place();
  }
  function up(e) {
    if (!s || e.pointerId !== s.id) return;
    if (valid() && s.moved) { s.x = e.clientX; s.y = e.clientY; place(); }
    const d = finish();
    if (!d || !d.moved) return;
    // swallow the click that follows a real drag so it does not also jump to / play the row
    const eat = c => { c.stopPropagation(); c.preventDefault(); }; addEventListener('click', eat, { capture: true, once: true }); setTimeout(() => removeEventListener('click', eat, true), 0);
    if (d.t == null) return;   // let go outside the queue: nothing moves
    opts.onDrop?.(d.rows, d.t, d);
  }
  function down(e) {
    if (s || destroyed || e.button > 0 || !e.isPrimary) return;
    const tr = e.target.closest?.('tr[data-i]'); if (!tr || !tbody.contains(tr)) return;
    const st = opts.canStart?.(e, tr); if (!st) return;
    if (e.pointerType !== 'mouse') e.preventDefault();
    const z = cssZoom(wrap), r = tr.getBoundingClientRect();
    s = { id: e.pointerId, row: tr, rows: st.rows, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, z, offX: e.clientX - r.left, offY: e.clientY - r.top, moved: false, t: null, ghost: null };
    window.addEventListener('pointermove', move, true); window.addEventListener('pointerup', up, true); window.addEventListener('pointercancel', cancelEv, true);
    window.addEventListener('keydown', esc, true); window.addEventListener('resize', cancel); window.addEventListener('blur', cancel);
    raf = requestAnimationFrame(frame);
  }
  tbody.addEventListener('pointerdown', down);
  return { cancel, get active() { return !!s; }, destroy() { cancel(); destroyed = true; tbody.removeEventListener('pointerdown', down); line.remove(); } };
}
