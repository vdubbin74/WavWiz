// 0.8.1: drag-to-reorder songs in an opened saved playlist (the .plpage list).
// Pure helpers are unit-tested in node. The pointer path is grip-only so a swipe on the
// row still scrolls the page; auto-scroll kicks in near the top or bottom of the scroller.
import { dropIndex, edgeScroll } from './qdrag.js';
import { moveFor } from './qreorder.js';

export { dropIndex, edgeScroll, moveFor };

/** Return a new items array with index `from` moved to `to`, or the same array when that is a no-op. */
export function movePlaylistItems(items, from, to) {
  const n = items?.length || 0;
  if (!n || from < 0 || to < 0 || from >= n || to >= n || from === to) return items;
  const next = items.slice();
  const [x] = next.splice(from, 1);
  next.splice(to, 0, x);
  return next;
}

/** Auto-scroll speed (px per frame) for a pointer at y in a box [top, bottom]. Faster closer to the edge; 0 in the middle. */
export function playlistEdgeScroll(y, top, bottom, zone = 48, max = 20) {
  const h = bottom - top;
  if (h <= 0) return 0;
  const z = Math.max(16, Math.min(zone, Math.floor(h / 3)));
  return edgeScroll(y, top, bottom, z, max);
}

/** A play/queue ref for one playlist row (local track or saved station). */
export function playlistItemRef(x) {
  if (!x || x.refId == null) return null;
  if (x.kind === 'radio') return { kind: 'radio', id: x.refId };
  return { kind: 'tracks', ids: [x.refId] };
}

/** Pure: menu rows for playlist item `i` of `n`. Edit actions are disabled without Control, and at the ends. */
export function playlistMenuItems({ i, n, can = true, kind = 'track', favorite = null } = {}) {
  const ends = !can || n < 2;
  const top = ends || i <= 0, bot = ends || i >= n - 1;
  const hint = !can ? 'Your access is view-only.' : null;
  const fav = favorite || null;
  return [
    { id: 'play', ic: 'play', label: 'Play now', disabled: !can, hint },
    { id: 'next', ic: 'queue', label: 'Play next', disabled: !can, hint },
    { id: 'add', ic: 'plus', label: 'Add to queue', disabled: !can, hint },
    { sep: true },
    { id: 'up', label: 'Move up', disabled: top, hint: top && can && i <= 0 ? 'Already at the top.' : hint },
    { id: 'down', label: 'Move down', disabled: bot, hint: bot && can && i >= n - 1 ? 'Already at the bottom.' : hint },
    { id: 'top', label: 'Move to top', disabled: top, hint: top && can && i <= 0 ? 'Already at the top.' : hint },
    { id: 'bottom', label: 'Move to bottom', disabled: bot, hint: bot && can && i >= n - 1 ? 'Already at the bottom.' : hint },
    { sep: true },
    { id: 'remove', ic: 'del', label: 'Remove from playlist', danger: true, disabled: !can, hint },
    { id: 'library', label: 'Show in Library', disabled: kind === 'radio', hint: kind === 'radio' ? 'Stations are under Radio, not the song library.' : undefined },
    fav,
  ].filter(Boolean);
}

/** Pointer drag on .plgrip only (mouse, pen, touch). A still long-press on the rest of the row stays the menu. */
export function attachPlaylistReorder(list, opts = {}) {
  let session = null, raf = 0, destroyed = false, pending = false, blockedUntil = 0;
  const line = document.createElement('div'); line.className = 'pl-ins'; line.hidden = true; line.setAttribute('aria-hidden', 'true');
  const rows = () => [...list.querySelectorAll(':scope > [data-i]')];
  const allowed = () => !pending && !destroyed && list.isConnected && (opts.can?.() ?? true);
  const zoom = () => Number(getComputedStyle(document.documentElement).zoom) || 1;
  const scrollParent = () => {
    for (let p = list.parentElement; p; p = p.parentElement) {
      if (/(auto|scroll)/.test(getComputedStyle(p).overflowY) && p.scrollHeight > p.clientHeight) return p;
    }
    return document.scrollingElement;
  };
  const viewport = s => {
    const lr = list.getBoundingClientRect(), r = s.scroller === document.scrollingElement ? { top: 0, bottom: innerHeight, left: 0, right: innerWidth } : s.scroller.getBoundingClientRect();
    return { top: Math.max(0, r.top), bottom: Math.min(innerHeight, r.bottom), left: Math.max(0, r.left, lr.left), right: Math.min(innerWidth, r.right, lr.right) };
  };
  const inside = s => { const r = viewport(s), lr = list.getBoundingClientRect(); return s.x >= r.left && s.x <= r.right && s.y >= Math.max(r.top, lr.top) - 12 && s.y <= Math.min(r.bottom, lr.bottom) + 12; };
  const title = row => row?.querySelector('.t1')?.textContent || 'song';
  const valid = () => allowed() && session && session.row.isConnected && rows()[session.from] === session.row;

  function place() {
    const s = session; if (!s?.moved) return;
    if (!valid()) { cancel(); return; }
    if (!inside(s)) { line.hidden = true; s.destination = null; return; }
    const rr = rows(), boxes = rr.map(r => r.getBoundingClientRect()), t = dropIndex(boxes, s.y), mv = moveFor(s.from, t, rr.length);
    s.destination = mv;
    const z = zoom(), lr = list.getBoundingClientRect(), vr = viewport(s);
    const gap = boxes[t]?.top ?? boxes.at(-1)?.bottom ?? lr.top;
    const y = Math.max(vr.top + 2 * z, Math.min(gap, vr.bottom - 2 * z));
    line.classList.toggle('noop', !mv);
    line.style.left = Math.max(vr.left, lr.left) / z + 'px';
    line.style.width = Math.max(0, Math.min(vr.right, lr.right) - Math.max(vr.left, lr.left)) / z + 'px';
    line.style.top = y / z + 'px';
    line.hidden = false;
    if (s.ghost) {
      s.ghost.style.left = Math.max(4, Math.min(s.x / z + 16, innerWidth / z - 200)) + 'px';
      s.ghost.style.top = Math.max(4, Math.min(s.y / z + 16, innerHeight / z - 48)) + 'px';
    }
  }
  function frame() {
    if (!session) return;
    if (!valid()) { cancel(); return; }
    const s = session;
    if (s.moved && inside(s)) {
      const r = viewport(s), z = zoom();
      const v = playlistEdgeScroll(s.y, r.top, r.bottom, 48 * z, 20);
      if (v) s.scroller.scrollTop += v;
      place();
    }
    if (session) raf = requestAnimationFrame(frame);
  }
  function finish() {
    const s = session; if (!s) return null;
    session = null; cancelAnimationFrame(raf); raf = 0;
    window.removeEventListener('pointermove', move, true); window.removeEventListener('pointerup', up, true); window.removeEventListener('pointercancel', pointerCancel, true);
    s.grip.removeEventListener('lostpointercapture', lost);
    window.removeEventListener('keydown', escape, true); window.removeEventListener('resize', cancel); window.removeEventListener('blur', cancel);
    s.row.classList.remove('pl-dragging'); s.ghost?.remove(); line.remove(); line.hidden = true;
    try { if (s.grip.hasPointerCapture(s.id)) s.grip.releasePointerCapture(s.id); } catch { /* detached */ }
    blockedUntil = performance.now() + 400;
    return s;
  }
  function cancel() { finish(); }
  const pointerCancel = ev => { if (ev.pointerId === session?.id) cancel(); };
  const lost = ev => { if (ev.pointerId === session?.id) cancel(); };
  const escape = ev => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopImmediatePropagation(); cancel(); } };
  function move(ev) {
    const s = session; if (!s || ev.pointerId !== s.id) return;
    if (!valid()) { cancel(); return; }
    s.x = ev.clientX; s.y = ev.clientY;
    if (!s.moved && Math.hypot(s.x - s.x0, s.y - s.y0) / zoom() >= 5) {
      s.moved = true; s.row.classList.add('pl-dragging');
      s.ghost = document.createElement('div'); s.ghost.className = 'pl-ghost'; s.ghost.textContent = title(s.row); s.ghost.setAttribute('aria-hidden', 'true');
      document.body.append(s.ghost, line);
    }
    ev.preventDefault(); place();
  }
  function up(ev) {
    if (!session || ev.pointerId !== session.id) return;
    if (!valid()) { cancel(); return; }
    session.x = ev.clientX; session.y = ev.clientY; place();
    const ok = session?.moved && inside(session), dest = session.destination, s = finish();
    if (ok && dest && s) {
      pending = true;
      Promise.resolve(opts.onMove?.(dest)).catch(() => {}).finally(() => { pending = false; });
    }
  }
  function down(ev) {
    const grip = ev.target.closest?.('.plgrip');
    if (!grip || !list.contains(grip) || session || ev.isPrimary === false || ev.button !== 0 || !allowed()) return;
    const row = grip.closest('[data-i]'), from = +row?.dataset.i;
    if (!row || rows()[from] !== row) return;
    session = { row, grip, from, id: ev.pointerId, x: ev.clientX, y: ev.clientY, x0: ev.clientX, y0: ev.clientY, scroller: scrollParent(), moved: false, destination: null };
    ev.preventDefault(); ev.stopPropagation();
    try { grip.setPointerCapture(ev.pointerId); } catch { /* window listeners still own the pointer */ }
    window.addEventListener('pointermove', move, true); window.addEventListener('pointerup', up, true); window.addEventListener('pointercancel', pointerCancel, true);
    grip.addEventListener('lostpointercapture', lost);
    window.addEventListener('keydown', escape, true); window.addEventListener('resize', cancel); window.addEventListener('blur', cancel);
    raf = requestAnimationFrame(frame);
  }
  const clickGuard = ev => { if (performance.now() < blockedUntil && list.contains(ev.target)) { ev.preventDefault(); ev.stopImmediatePropagation(); } };
  list.addEventListener('pointerdown', down);
  list.addEventListener('click', clickGuard, true);
  return { cancel, destroy() {
    cancel(); destroyed = true;
    list.removeEventListener('pointerdown', down); list.removeEventListener('click', clickGuard, true); line.remove();
  } };
}
