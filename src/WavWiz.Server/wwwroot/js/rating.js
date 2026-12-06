// 0.8.2 library batch, phase 2: 0-5 star ratings on songs. Stored on the server (GET/PUT /ratings) so every browser shows the same stars; one shared map
// like the favorites set (fav.js). Rating needs Control or Admin access. Every chip / star row on the page repaints when a rating changes.
import { h, api, toast } from './util.js';
const canControl = S => !!S?.auth && S.auth.role !== 'view';   // same rule as ui.js canControl (kept local so node tests can import this module)

const map = new Map(); let loading = null;
export const STAR_PATH = 'M12 3.6l2.5 5.3 5.8.8-4.2 4.1 1 5.8L12 16.7 6.9 19.6l1-5.8L3.7 9.7l5.8-.8z';
export const getRating = id => map.get(String(id)) || 0;
export function loadRatings(force = false) {
  if (loading && !force) return loading;
  loading = api('/ratings').then(rows => { map.clear(); for (const r of rows || []) map.set(String(r.trackId), r.stars); paintAll(); return map; }).catch(() => map);
  return loading;
}
function paintAll() {
  if (typeof document === 'undefined') return;
  for (const c of document.querySelectorAll('[data-rate]')) c._paint?.();
  window.dispatchEvent(new CustomEvent('wavwiz:rated'));
}
/** Sets 1-5 stars (0 clears). Optimistic; puts the old value back if the server says no. */
export async function setRating(S, id, stars) {
  if (!canControl(S)) { toast('Only Control or Admin access can rate songs.', true); return; }
  const k = String(id), old = map.get(k) || 0; stars = Math.max(0, Math.min(5, stars | 0));
  if (stars) map.set(k, stars); else map.delete(k); paintAll();
  try { await api('/ratings', { method: 'PUT', body: { trackId: Number(id), stars } }); }
  catch (e) { if (old) map.set(k, old); else map.delete(k); paintAll(); toast(e.message, true); }
}
/** Pure: the label for n stars. */
export const starsLabel = n => n ? `${n} of 5 stars` : 'Not rated';

export function starSvg() { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', STAR_PATH); s.append(p); return s; }

/** A row of 5 star buttons (cls: '' small | 'menu' | 'big'). Tapping the current number of stars again clears it. With trackId it follows the shared map;
 *  `value` + `onPick` makes it a plain input (the smart playlist rule). */
export function starsEl(S, { trackId = null, value = 0, onPick = null, cls = '', label = 'Rating' } = {}) {
  const w = h('span', { class: 'lb-stars ' + cls, role: 'radiogroup', 'aria-label': label });
  let cur = trackId != null ? getRating(trackId) : value;
  const btns = [1, 2, 3, 4, 5].map(i => { const b = h('button', { type: 'button', role: 'radio', 'aria-label': i + (i === 1 ? ' star' : ' stars'), onclick: ev => { ev.stopPropagation(); pick(i === cur ? 0 : i); } }); b.append(starSvg()); return b; });
  const paint = () => { if (trackId != null) cur = getRating(trackId); btns.forEach((b, i) => { b.classList.toggle('on', i < cur); b.setAttribute('aria-checked', String(i + 1 === cur)); }); w.title = starsLabel(cur); };
  const pick = n => { if (trackId != null) { if (!canControl(S)) return toast('Only Control or Admin access can rate songs.', true); setRating(S, trackId, n); } else { cur = n; paint(); onPick?.(n); } };
  if (trackId != null) { w.dataset.rate = String(trackId); w._paint = paint; if (!canControl(S)) btns.forEach(b => { b.disabled = true; b.title = 'Only Control or Admin access can rate songs.'; }); }
  w.append(...btns); w.set = n => { cur = n; paint(); }; paint();
  return w;
}

/** The small "★ 4" count on a song row (dim outline star when not rated). */
export function rateChip(trackId, n = null) {
  const c = h('span', { class: 'lb-chip', 'data-rate': n == null ? String(trackId) : null });
  const paint = () => { const v = n ?? getRating(trackId); c.className = 'lb-chip' + (v ? '' : ' none'); c.title = starsLabel(v); c.replaceChildren(starSvg(), v ? String(v) : ''); };
  c._paint = paint; paint(); return c;
}

/** Phone Now Playing (approved alternative 05c): a star chip beside the heart; tap opens a small popover with 5 big stars and Clear. */
export function rateChipButton(S, trackId) {
  const wrap = h('span', { class: 'lb-rwrap' });
  const b = h('button', { type: 'button', class: 'lb-rchip', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'data-rate': String(trackId) });
  let pop = null;
  const close = () => { pop?.remove(); pop = null; b.setAttribute('aria-expanded', 'false'); document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', esc, true); };
  const outside = ev => { if (!wrap.contains(ev.target)) close(); };
  const esc = ev => { if (ev.key === 'Escape') { ev.preventDefault(); close(); b.focus(); } };
  b._paint = () => { const v = getRating(trackId); b.replaceChildren(starSvg(), v ? String(v) : ''); b.classList.toggle('none', !v); b.setAttribute('aria-label', 'Rate this song, ' + starsLabel(v).toLowerCase()); };
  b.onclick = ev => {
    ev.stopPropagation(); if (pop) return close();
    if (!canControl(S)) return toast('Only Control or Admin access can rate songs.', true);
    pop = h('div', { class: 'lb-pop', role: 'dialog', 'aria-label': 'Rate this song' }, starsEl(S, { trackId, cls: 'big', label: 'Rate this song' }),
      h('button', { type: 'button', class: 'lb-clear', onclick: e => { e.stopPropagation(); setRating(S, trackId, 0); close(); } }, 'Clear'));
    wrap.append(pop); b.setAttribute('aria-expanded', 'true'); pop.querySelector('button')?.focus({ preventScroll: true });
    setTimeout(() => { document.addEventListener('pointerdown', outside, true); document.addEventListener('keydown', esc, true); }, 0);
  };
  b._paint(); wrap.append(b); wrap.close = close; return wrap;
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') window.addEventListener('wavwiz:ratings', () => loadRatings(true));   // another browser rated a song
