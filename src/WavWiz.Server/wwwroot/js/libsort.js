// 0.2.0 items 13-16: Library sorting on every tab, A-Z / Z-A flip, letter strip, grid/list and the Expanded view - all remembered per browser.
// Pure module (no DOM) so node tests can load it.
export const SORTS = {
  artists: [['name', 'Name'], ['albums', 'Most albums'], ['songs', 'Most songs'], ['recent', 'Recently added']],
  albums: [['artist', 'Artist'], ['name', 'Album name'], ['year', 'Year (newest)'], ['oldest', 'Oldest first'], ['longest', 'Longest'], ['recent', 'Recently added'], ['shuffle', 'Shuffle']],
  genres: [['name', 'Name'], ['count', 'Song count']],
  years: [['name', 'Year'], ['count', 'Song count']],
  recent: [['recent', 'Recently added'], ['artist', 'Artist'], ['name', 'Album name'], ['year', 'Year (newest)']],
  folders: [['name', 'Name'], ['count', 'Song count']],
  favorites: [['recent', 'Recently hearted'], ['name', 'Name']],
  remote: [['name', 'Album name'], ['artist', 'Artist'], ['year', 'Year (newest)'], ['server', 'Server order']],
  // 0.6.9 #4: Remote Artists and Remote Recently added get their own sorts (Artists used the album sorts and said "Album name")
  rartists: [['name', 'Name'], ['albums', 'Most albums'], ['server', 'Server order']],
  rrecent: [['recent', 'Recently added'], ['artist', 'Artist'], ['name', 'Album name'], ['year', 'Year (newest)']],
  radio: [['custom', 'My order'], ['name', 'Name'], ['recent', 'Recently added'], ['favorites', 'Favorites first']],
  playlists: [['name', 'Name']],
  songs: [['track', 'Track no.'], ['title', 'Title'], ['length', 'Length'], ['added', 'Date added']],
};
export const DEFAULT_SORT = { artists: 'name', albums: 'artist', genres: 'name', years: 'name', recent: 'recent', folders: 'name', favorites: 'recent', remote: 'name', rartists: 'name', rrecent: 'recent', radio: 'custom', playlists: 'name', songs: 'track' };
export const LIB_KEY = 'wavwiz.libprefs.v1';
const coll = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
export const cmpName = (a, b) => coll.compare(String(a ?? ''), String(b ?? ''));

// 0.2.1 F4 + F8: the Expanded Library opens in tiles on every tab (Large tiles by default). Settings > Library > Library view sets the default
// view, the tile size, the default album sort and whether a tab remembers its own Tiles/List choice. All per browser (this device).
export const VIEW_TABS = ['artists', 'albums', 'genres', 'years', 'recent', 'folders', 'favorites', 'remote', 'radio', 'playlists'];
// 0.7.1 t2066u: two sizes. Large (default) = the 0.7.1 look; Medium = one step down. A stored 'small' (0.7.0 and earlier) loads as 'medium'.
export const TILE_SIZES = [['medium', 'Medium'], ['large', 'Large']];
export const DEF_SORTS = [['artist', 'Artist A–Z'], ['name', 'Album A–Z'], ['recent', 'Recently added'], ['year', 'Year']];
export const LIB_VIEW_DEFAULTS = Object.freeze({ defView: 'grid', tileSize: 'large', defSort: 'artist', remember: true });
export function loadLibPrefs(store = globalThis.localStorage) {
  let p = null; try { p = JSON.parse(store?.getItem(LIB_KEY) || 'null'); } catch { /* corrupt */ }
  p = p && typeof p === 'object' ? p : {};
  const D = LIB_VIEW_DEFAULTS;
  const defView = p.defView === 'list' ? 'list' : D.defView, tileSize = p.tileSize === 'small' ? 'medium' : TILE_SIZES.some(([v]) => v === p.tileSize) ? p.tileSize : D.tileSize;
  const defSort = DEF_SORTS.some(([v]) => v === p.defSort) ? p.defSort : D.defSort, remember = p.remember !== false;
  const sort = {}, flip = {}, views = {};
  for (const k of Object.keys(SORTS)) { sort[k] = SORTS[k].some(([v]) => v === p.sort?.[k]) ? p.sort[k] : (k === 'albums' ? defSort : DEFAULT_SORT[k]); flip[k] = p.flip?.[k] === true; }
  // 0.8.1 HWMP-23: Radio's only stored option used to be 'name', but My stations always showed the saved server order. Promote that leftover to My order once.
  if (p.radioSortV !== 2 && (p.sort?.radio == null || p.sort?.radio === 'name') && p.flip?.radio !== true) {
    sort.radio = 'custom'; flip.radio = false;
    try { store?.setItem(LIB_KEY, JSON.stringify({ ...p, sort: { ...(p.sort || {}), radio: 'custom' }, flip: { ...(p.flip || {}), radio: false }, radioSortV: 2 })); } catch { /* private mode */ }
  }
  for (const k of VIEW_TABS) if (p.views?.[k] === 'grid' || p.views?.[k] === 'list') views[k] = p.views[k];
  // compactView = the narrow left panel's own album grid/list choice (0.2.0's single "view" carries over there)
  const compactView = p.compactView === 'grid' || p.compactView === 'list' ? p.compactView : p.view === 'grid' ? 'grid' : 'list';
  return { sort, flip, views, defView, tileSize, defSort, remember, compactView, expanded: p.expanded === true };
}
export function saveLibPrefs(p, store = globalThis.localStorage) {
  const { view, ...rest } = p || {};   // the 0.2.0 global "view" is gone (now compactView + per-tab views)
  try { store?.setItem(LIB_KEY, JSON.stringify({ ...rest, radioSortV: 2 })); } catch { /* private mode */ } void view; return p;
}
/** The Expanded view (grid = tiles, list) of a tab: a session pick, else the tab's remembered pick (when Remember is on), else the default. */
export function tabView(p, kind, session = {}) {
  if (!VIEW_TABS.includes(kind)) return 'list';
  return session[kind] || (p.remember && p.views?.[kind]) || p.defView;
}
/** Settings > Library > Library view: Reset to defaults (keeps sort / flip per tab, forgets remembered views). */
export function resetLibView(p) { return { ...p, ...LIB_VIEW_DEFAULTS, views: {}, sort: { ...p.sort, albums: LIB_VIEW_DEFAULTS.defSort } }; }
/** The name a row is listed (and lettered) by for a sort. */
export function rowName(kind, row, key) {
  if (kind === 'songs') return row.title;
  if (kind === 'artists') return row.name;
  if (kind === 'albums' || kind === 'recent' || (kind === 'favorites' && row.album != null && row.title == null)) return key === 'artist' ? (row.artist ?? row.albumArtist) : row.album;
  return row.name ?? row.title ?? row.album;
}
const num = v => (v == null || v === '' ? -Infinity : Number(v));
/** Sorted copy of rows. Name sorts are A-Z; numeric sorts put the biggest / newest first; flip reverses. shuffle is seeded so redraws keep the order. */
export function sortRows(kind, rows, key, flip = false, seed = 1) {
  const r = rows.slice(); const by = f => r.sort(f);
  const name = (a, b) => cmpName(rowName(kind, a, key), rowName(kind, b, key));
  switch (kind === 'favorites' ? (key === 'name' ? 'name' : 'keep') : key) {
    case 'keep': break;
    case 'name': case 'title': kind === 'years' ? by((a, b) => num(b.name) - num(a.name)) : by(name); break;
    case 'artist': by((a, b) => cmpName(a.artist, b.artist) || num(a.year) - num(b.year) || cmpName(a.album, b.album)); break;
    case 'albums': by((a, b) => b.albums - a.albums || name(a, b)); break;
    case 'songs': case 'count': by((a, b) => b.tracks - a.tracks || name(a, b)); break;
    case 'recent': by((a, b) => String(b.addedAt ?? '').localeCompare(String(a.addedAt ?? '')) || name(a, b)); break;
    case 'year': by((a, b) => num(b.year) - num(a.year) || name(a, b)); break;
    case 'oldest': by((a, b) => (a.year ?? 1e9) - (b.year ?? 1e9) || name(a, b)); break;
    case 'longest': by((a, b) => (b.durationMs ?? 0) - (a.durationMs ?? 0) || name(a, b)); break;
    case 'track': by((a, b) => (a.discNo ?? 0) - (b.discNo ?? 0) || (a.trackNo ?? 1e6) - (b.trackNo ?? 1e6) || name(a, b)); break;
    case 'length': by((a, b) => (b.durationMs ?? 0) - (a.durationMs ?? 0) || name(a, b)); break;
    case 'added': by((a, b) => b.id - a.id); break;   // track ids grow as files are added
    case 'shuffle': { let x = (seed >>> 0) || 1; const rnd = () => ((x = (Math.imul(x, 1664525) + 1013904223) >>> 0) / 4294967296); for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; } break; }
  }
  return flip ? r.reverse() : r;
}
/** Sorts whose order follows the letters (the side A-Z strip only makes sense for these). */
export const isLetterSort = (kind, key) => kind !== 'years' && ['name', 'title', 'artist'].includes(key);
export function letterOf(s) { const c = String(s ?? '').trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').charAt(0).toUpperCase(); return c >= 'A' && c <= 'Z' ? c : '#'; }
export const LETTERS = ['#', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
/** Pack the A–Z rail into `height` px. When every letter fits, all are shown; when short, show every other letter with dots (iPhone-style, first and last kept); when very short, keep first/last and even midpoints with dots in the gaps. Pure. */
export function fitAzLetters(height, letters = LETTERS, minPx = 11) {
  const n = letters.length;
  if (!(height > 0) || n === 0) return letters.map(ch => ({ kind: 'letter', ch }));
  const pick = idxs => {
    const uniq = [...new Set(idxs)].sort((a, b) => a - b);
    const out = [];
    let prev = -1;
    for (const i of uniq) {
      if (prev >= 0 && i > prev + 1) out.push({ kind: 'dot' });
      out.push({ kind: 'letter', ch: letters[i] });
      prev = i;
    }
    return out;
  };
  if (height / n >= minPx) return letters.map(ch => ({ kind: 'letter', ch }));
  const every = [0];
  for (let i = 1; i < n - 1; i += 2) every.push(i);
  if (n > 1) every.push(n - 1);
  if (height / new Set(every).size >= minPx) return pick(every);
  const k = Math.min(n, Math.max(3, Math.floor(height / minPx)));
  const idx = [];
  for (let i = 0; i < k; i++) idx.push(Math.round(i * (n - 1) / Math.max(1, k - 1)));
  return pick(idx);
}
/** Visible CSS-px height of an element given its clientHeight, border-box height, and the visible border-box span in the same coordinates. Pure. */
export function visibleCssHeight(clientHeight, rectHeight, visibleHeight) {
  if (!(clientHeight > 0)) return 0;
  if (!(rectHeight > 0)) return clientHeight;
  const vis = Math.max(0, Math.min(visibleHeight, rectHeight));
  return Math.max(0, Math.round(clientHeight * (vis / rectHeight)));
}
/** letter -> index of the first row with it (rows already sorted). */
export function letterIndex(kind, rows, key) { const m = new Map(); rows.forEach((row, i) => { const l = letterOf(rowName(kind, row, key)); if (!m.has(l)) m.set(l, i); }); return m; }

/** 0.2.1 F13: bold color pair for a genre / year block (deterministic from the name, so a genre keeps its color). Pure. */
export function blockColors(name) {
  let x = 2166136261 >>> 0; for (const ch of String(name ?? '')) x = Math.imul(x ^ ch.charCodeAt(0), 16777619) >>> 0;
  const hue = x % 360, h2 = (hue + 28 + (x >>> 9) % 30) % 360;
  return [`hsl(${hue} 68% 46%)`, `hsl(${h2} 72% 30%)`];
}

/** 0.3.5 J10: genre / year tile art from the active theme only - a pattern (waves, bars, dots, rings), which theme color leads, and the
 * gradient mix, all deterministic from the name (a genre keeps its look on every device; the colors follow the theme). Pure. */
export const TILE_PATTERNS = ['waves', 'bars', 'dots', 'rings'];
export function tileSpec(name) {
  let x = 2166136261 >>> 0; for (const ch of String(name ?? '')) x = Math.imul(x ^ ch.charCodeAt(0), 16777619) >>> 0;
  return { pattern: TILE_PATTERNS[x % 4], lead: (x >>> 3) % 2 ? 2 : 1, mix: 34 + (x >>> 5) % 22, seed: x };
}
/** 0.3.5 J10: "24 songs · 2 albums" (pure). */
export const tileCount = n => `${n.tracks} song${n.tracks === 1 ? '' : 's'} · ${n.albums} album${n.albums === 1 ? '' : 's'}`;
/** 0.3.5 J10: years grouped by decade (newest first unless the list is ascending), keeping the given order inside a decade. Pure. */
export function byDecade(rows) {
  const out = []; let cur = null;
  for (const r of rows) { const y = +r.name; const d = Number.isFinite(y) && y > 0 ? Math.floor(y / 10) * 10 : null; const k = d == null ? 'Unknown' : `${d}s`;
    if (!cur || cur.key !== k) { cur = { key: k, rows: [] }; out.push(cur); } cur.rows.push(r); }
  return out;
}
