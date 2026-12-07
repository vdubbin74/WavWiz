// 0.8.3: "Add to playlist" remembers the playlists you used last (per device, in localStorage) and puts them first in the picker.
// Pure helpers only (no DOM) so the ordering is easy to test; ui.js pickPlaylist draws the picker.
const KEY = 'wavwiz.plMru';
export const MRU_KEEP = 8;      // how many ids are remembered
export const MRU_SHOW = 5;      // how many appear under "Recent"
export const FILTER_AFTER = 8;  // a Find box appears when there are more playlists than this

/** Remembered playlist ids, newest first. */
export function readMru() {
  try { const a = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(a) ? a.filter(x => typeof x === 'string' || Number.isInteger(x)) : []; } catch { return []; }
}
/** Pure: `ids` with `id` moved to the front (no duplicates, at most MRU_KEEP). */
export const bumped = (ids, id) => [id, ...ids.filter(x => String(x) !== String(id))].slice(0, MRU_KEEP);
/** Remember that a playlist was just used. */
export function recordMru(id) {
  if (id == null) return;
  try { localStorage.setItem(KEY, JSON.stringify(bumped(readMru(), id))); } catch { /* private mode: the picker just has no Recent group */ }
}
/**
 * Pure: how the picker lists playlists.
 *  - no filter: `recent` = the remembered playlists that still exist (newest first, at most `show`), `rest` = everything else in server order.
 *    When nothing is left for `rest` (a short list) there are no group headings, just recents first.
 *  - with a filter: matching names only, recents first; no headings.
 * `headed` says whether to draw the "Recent" / "All playlists" headings.
 */
export function splitPlaylists(lists, mru = [], q = '', show = MRU_SHOW) {
  const byId = new Map(lists.map(p => [String(p.id), p]));
  const seen = new Set(), recentAll = [];
  for (const id of mru) { const p = byId.get(String(id)); if (p && !seen.has(String(p.id))) { seen.add(String(p.id)); recentAll.push(p); } }
  const f = String(q || '').trim().toLowerCase();
  if (f) {
    const hit = p => String(p.name || '').toLowerCase().includes(f);
    return { recent: [], rest: [...recentAll.filter(hit), ...lists.filter(p => !seen.has(String(p.id)) && hit(p))], headed: false };
  }
  const recent = recentAll.slice(0, show);
  const inRecent = new Set(recent.map(p => String(p.id)));
  const rest = lists.filter(p => !inRecent.has(String(p.id)));
  return { recent, rest, headed: recent.length > 0 && rest.length > 0 };
}
