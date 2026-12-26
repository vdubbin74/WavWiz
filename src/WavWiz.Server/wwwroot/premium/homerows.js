// HWMP-69 (Trevor, Dec 15 2026): desktop Home rows get round frosted-glass arrows over the edge tiles instead of the small header arrows.
// Pure helpers (tested in tests/js/phase3-home-rows.test.mjs); app.js wires them to the Home shelves.

/** Which glass arrows a row shows: none when the row fits, no left arrow at the start, no right arrow at the end. */
export function arrowState(scrollLeft, clientWidth, scrollWidth, eps = 2) {
  const max = Math.max(0, (scrollWidth || 0) - (clientWidth || 0));
  if (max <= eps) return { overflow: false, left: false, right: false };
  const x = Math.max(0, scrollLeft || 0);
  return { overflow: true, left: x > eps, right: x < max - eps };
}

/** One arrow click scrolls about one screen of tiles (a little less, so a tile stays as a landmark). */
export function scrollStep(clientWidth) { return Math.max(200, Math.round((clientWidth || 0) * 0.85)); }

/** HWMP-111: Home rows hold (and See all shows) up to 32 items when the library has that many. */
export const HOME_MAX = 32;

/** The four Home rows added in Phase 3 (in the order they appear, after the existing shelves). */
export const NEW_HOME_ROWS = [
  ['favorites', 'Favorites', 'Albums and songs you marked as favorites'],
  ['genres', 'Genres', 'Browse your library by genre'],
  ['years', 'Years', 'Browse your library by release year'],
  ['playlists', 'Your playlists', 'Playlists you made or imported'],
];

/** Favorites row items: favorite albums first (newest favorite first), then the albums of favorite songs not already listed.
 *  Each item is an album-shaped object ({ artist, album, artTrackId, ... }). */
export function favoriteAlbums(fav, max = HOME_MAX) {
  const out = [], seen = new Set();
  const add = a => { if (!a || !a.album) return; const k = (a.artist || '') + '\u001f' + a.album; if (seen.has(k)) return; seen.add(k); out.push(a); };
  for (const a of (fav && Array.isArray(fav.albums) ? fav.albums : [])) add(a);
  for (const t of (fav && Array.isArray(fav.tracks) ? fav.tracks : [])) add({ artist: t.albumArtist || t.artist || '', album: t.album || '', artTrackId: t.artTrackId || t.id || 0, year: t.year ?? null });
  return out.slice(0, max);
}

/** Genres: the ones with the most albums first (ties A–Z). Years: newest first. Empty / unnamed entries dropped. */
export function genreCards(list, max = HOME_MAX) {
  return (Array.isArray(list) ? list : []).filter(x => x && String(x.name || '').trim())
    .sort((a, b) => (b.albums || 0) - (a.albums || 0) || String(a.name).localeCompare(String(b.name))).slice(0, max);
}
export function yearCards(list, max = HOME_MAX) {
  return (Array.isArray(list) ? list : []).filter(x => x && /^\d{4}$/.test(String(x.name || '')))
    .sort((a, b) => (+b.name) - (+a.name)).slice(0, max);
}

/** Playlists row: your own / imported playlists (smart playlists have their own shelf), with songs first. */
export function playlistCards(list, max = HOME_MAX) {
  return (Array.isArray(list) ? list : []).filter(p => p && !p.smart && (p.count ?? p.tracks ?? 1) > 0).slice(0, max);
}

/** HWMP-180 (Trevor, Dec 24 2026: "I dont need favorites just saving is good enough" / "Radio play counts or most recent"): the Home
 *  "Recent radio stations" row shows every saved station (GET /radio), not favorites. Order: most recently played first (lastPlayedAt);
 *  same last-played time: higher play count first; stations with no recorded play come after all played ones, in the Radio library's order.
 *  Capped like the other rows. */
export function recentStations(list, max = HOME_MAX) {
  const rows = (Array.isArray(list) ? list : []).map((r, i) => ({ r, i })).filter(x => x.r && x.r.id != null);
  const t = r => { const v = r.lastPlayedAt ? Date.parse(r.lastPlayedAt) : NaN; return Number.isFinite(v) ? v : null; };
  const played = rows.filter(x => t(x.r) != null), never = rows.filter(x => t(x.r) == null);
  played.sort((a, b) => (t(b.r) - t(a.r)) || ((+b.r.playCount || 0) - (+a.r.playCount || 0)) || (a.i - b.i));
  return played.concat(never).map(x => x.r).slice(0, max);
}
