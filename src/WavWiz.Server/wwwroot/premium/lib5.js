// WavWiz Premium r5 Library › Music pills on the real library APIs: /library/artists, /library/genres, /library/years, /library/recent,
// /library/folders?path=, /favorites/items; albums come from the app's S.albums. Every pill has Tiles and List (libsort.js tabView, so the
// Settings › Music › Library view defaults and "remember per tab" apply), a Sort menu, and drill-down (artist / genre / year → its albums).
// Play uses /stream/play nodes (album:, artist:, genre:, year:, folder:) and {kind:'tracks', ids}. Renders: desktop-library-* and phone-library-*.
import { loadLibPrefs, saveLibPrefs, tabView } from '../js/libsort.js';
import { createLibCache } from './libcache.js';
export function installLib5(ctx) {
  const { S, api, esc, I, render, pop, playNode, albumTile, artTrack, albumArt, hero: pmHero, artistPhoto, artistPhotoCss } = ctx;
  const L = S.l5 = { data: {}, loading: {}, filter: null, folder: '', views: {}, sort: {} };
  const KIND = { artists: 'artists', albums: 'albums', genres: 'genres', years: 'years', recent: 'recent', folders: 'folders', fav: 'favorites' };
  const SORTS = { artists: [['name', 'Name A–Z'], ['albums', 'Most albums'], ['recent', 'Recently added']], albums: [['name', 'Name A–Z'], ['artist', 'Artist A–Z'], ['year', 'Year'], ['recent', 'Recently added']],
    genres: [['name', 'Name A–Z'], ['tracks', 'Most songs']], years: [['name', 'Newest first'], ['tracks', 'Most songs']], recent: [['recent', 'Newest']], folders: [['name', 'Name A–Z']], fav: [['name', 'Name A–Z']] };
  const URL = { artists: '/library/artists', genres: '/library/genres', years: '/library/years', recent: '/library/recent', fav: '/favorites/items' };
  // Phase 3: stale-while-revalidate. A category seen before (memory, or localStorage after a reload) is drawn at once; the server is asked in the
  // background and the page redraws only if the list changed. Without a cached copy it behaves as before (Loading… until the answer).
  const CAT = globalThis.__pmLibCatCache || (globalThis.__pmLibCatCache = createLibCache());
  async function load(k, force) {
    const key = k === 'folders' ? 'folders:' + L.folder : k; if (!force && (L.data[key] || L.loading[key])) return;
    const url = k === 'folders' ? '/library/folders' + (L.folder ? '?path=' + encodeURIComponent(L.folder) : '') : URL[k]; if (!url) return;
    const empty = () => k === 'folders' ? { folders: [], tracks: [] } : [];
    const cached = CAT.peek(key);
    if (cached !== undefined && L.data[key] === undefined) { L.data[key] = cached; render(); }
    L.loading[key] = true;
    try {
      const r = await CAT.revalidate(key, '/api/v1' + url);
      L.loading[key] = false;
      if (r.changed || L.data[key] === undefined) { L.data[key] = r.data ?? empty(); render(); }
    } catch {
      L.loading[key] = false;
      if (L.data[key] === undefined) { L.data[key] = empty(); render(); }   // offline: keep showing the cached copy if there is one
    }
  }
  /** Library / art changed on the server: refresh the lists already loaded, quietly (they stay on screen meanwhile). */
  function refreshLoaded() { for (const key of Object.keys(L.data)) { if (key.startsWith('folders:')) continue; if (URL[key]) load(key, true); } }
  const pill = () => S.libPill === 'albums' && L.filter ? 'albums' : S.libPill;
  const view = () => { const k = KIND[pill()]; return L.views[k] || tabView(loadLibPrefs(), k, {}); };
  const sortKey = () => { const p = pill(); return L.sort[p] || (p === 'albums' ? loadLibPrefs().defSort === 'artist' ? 'artist' : loadLibPrefs().defSort : SORTS[p][0][0]); };
  // Dec 14 2026 (Trevor): tapping the checked Sort option flips its direction. Each sort has a natural direction (the one it always had);
  // L.dir[p] = true means "flipped". Saved in localStorage. Labels and the A–Z rail follow the direction.
  const DIRLAB = { name: ['Name A–Z', 'Name Z–A'], artist: ['Artist A–Z', 'Artist Z–A'], year: ['Year newest', 'Year oldest'], recent: ['Recently added', 'Oldest added'],
    albums: ['Most albums', 'Fewest albums'], tracks: ['Most songs', 'Fewest songs'], newest: ['Newest first', 'Oldest first'] };
  try { Object.assign(L.sort, JSON.parse(localStorage.getItem('wwp.libSort') || '{}')); Object.assign(L.dir = {}, JSON.parse(localStorage.getItem('wwp.libSortDir') || '{}')); } catch { L.dir = L.dir || {}; }
  const saveSort = () => { try { localStorage.setItem('wwp.libSort', JSON.stringify(L.sort)); localStorage.setItem('wwp.libSortDir', JSON.stringify(L.dir)); } catch {} };
  const flipped = p => !!L.dir[p];
  const dirLab = (p, sv) => { const d = DIRLAB[sv === 'name' && p === 'years' ? 'newest' : sv] || [sv, sv]; return d[flipped(p) ? 1 : 0]; };
  // ascending = A–Z / oldest first / fewest first for this sort (natural direction of name sorts is ascending, of year/recent/count sorts descending)
  const naturalAsc = (p, sv) => !(sv === 'year' || sv === 'recent' || sv === 'albums' || sv === 'tracks' || p === 'years');
  const ascending = p => naturalAsc(p, sortKey()) !== flipped(p);
  const coll = new Intl.Collator('en-US', { sensitivity: 'base', numeric: true }), cn = (a, b) => coll.compare(String(a ?? ''), String(b ?? ''));
  function sorted(p, rows) {
    const s = sortKey(), r = rows.slice(), f = flipped(p) ? -1 : 1;
    if (p === 'albums' || p === 'fav') return r.sort(s === 'artist' ? (a, b) => f * (cn(a.artist, b.artist) || (a.year || 0) - (b.year || 0)) : s === 'year' ? (a, b) => f * ((b.year || 0) - (a.year || 0) || cn(b.album, a.album)) : s === 'recent' ? (a, b) => f * String(b.addedAt).localeCompare(String(a.addedAt)) : (a, b) => f * cn(a.album, b.album));
    if (s === 'albums') return r.sort((a, b) => f * ((b.albums || 0) - (a.albums || 0))); if (s === 'tracks') return r.sort((a, b) => f * ((b.tracks || 0) - (a.tracks || 0)));
    if (s === 'recent') return r.sort((a, b) => f * String(b.addedAt).localeCompare(String(a.addedAt)));
    return p === 'years' ? r.sort((a, b) => f * (+b.name - +a.name)) : r.sort((a, b) => f * cn(a.name, b.name));
  }
  // Dec 14 2026 (Trevor, iPhone: most artist tiles blank): an artist's artTrackId is its lowest track id, which is often a song without a
  // cover even when another album has one. Try the covers the server lists with embedded art first (artTrackIds), then artTrackId.
  const art1 = x => { const ids = [...new Set([...(x.artTrackIds || []), x.artTrackId].filter(Boolean))]; return ids.length ? ids.slice(0, 3).map(id => artTrack(id)).join(',') : artTrack(null); };
  // Dec 27 2026 (Trevor: "put the artists photos rather than album covers"): an artist tile shows the saved artist photo first. The photo is the top
  // background layer; when the server has none (204) the layers fall through to the album covers (art1), then the generated portrait.
  // /art/artist only serves a photo already saved, so drawing a tile never starts an online lookup.
  const artistTileArt = x => artistPhotoCss(x.name) + ',' + art1(x);
  const artIds = x => [...new Set([...(x.artTrackIds || []), x.artTrackId].filter(Boolean))].join(',');
  const plural = (n, w) => (n || 0).toLocaleString('en-US') + ' ' + w + (n === 1 ? '' : 's');
  function toolbar(PILLS) {
    const p = pill(), lab = dirLab(p, sortKey()) + (ascending(p) ? ' ↑' : ' ↓'), v = view();
    return '<div class="toolbar"><div class="pills">' + PILLS.map(([k, l]) => '<span class="' + (S.libPill === k ? 'on' : '') + '" data-pill="' + k + '">' + l + '</span>').join('') + '</div><div class="row" style="gap:12px"><span class="dim" style="font-size:13px">Sort</span><span class="btn sm ghost" role="button" tabindex="0" data-lb5="sort">' + lab + ' ' + I('down', 14) + '</span>' +
      '<div class="seg"><span role="radio" tabindex="0" aria-label="Tiles" aria-checked="' + (v === 'grid') + '"' + (v === 'grid' ? ' class="on"' : '') + ' data-lb5="view" data-v="grid">' + I('grid', 15) + '</span><span role="radio" tabindex="0" aria-label="List" aria-checked="' + (v === 'list') + '"' + (v === 'list' ? ' class="on"' : '') + ' data-lb5="view" data-v="list">' + I('list', 15) + '</span></div></div></div>';
  }
  const albumRows = rows => '<table class="lb5tbl"><tr><th></th><th>Album</th><th>Artist</th><th>Year</th><th>Songs</th></tr>' + rows.map(a => '<tr class="lb5r" role="button" tabindex="0" data-artist="' + esc(a.artist) + '" data-album="' + esc(a.album) + '"><td><span class="lb5th" data-gk="album" data-gn="' + esc(a.album) + '" data-ga="' + esc(a.artist) + '" style="--cover:' + art1(a) + '"></span></td><td><b>' + esc(a.album) + '</b></td><td>' + esc(a.artist) + (a.tracks != null ? '<span class="phn"> · ' + plural(a.tracks, 'song') + '</span>' : '') + '</td><td>' + (a.year || '') + '</td><td class="sgn">' + (a.tracks ?? '') + '</td><td class="lb5a"><span class="ibtn sm" role="button" tabindex="0" aria-label="Play" data-act="playalbum">' + I('play', 14) + '</span><span class="ibtn sm" role="button" tabindex="0" aria-label="More" data-act="almenu">' + I('dots', 14) + '</span></td></tr>').join('') + '</table>';
  const albums = rows => view() === 'list' ? albumRows(rows) : '<div class="agrid">' + rows.map(albumTile).join('') + '</div>';
  // Phase 3: Years / Genres / Folders tiles show ONE server picture (/art/category): a collage of the category's distinct album covers when it has
  // 2 or more, its single cover, or 204 -> the generated category cover with the full year / full genre or folder name (never one letter).
  const cssUrlCat = u => "url('" + String(u).replace(/'/g, '%27').replace(/[()]/g, c => encodeURIComponent(c)).replace(/&/g, '&amp;') + "')";
  const catCover = (k, v) => cssUrlCat('/api/v1/art/category?kind=' + k + '&name=' + encodeURIComponent(v) + '&size=384');
  const catAttr = (k, v) => ' data-gk="cat" data-gcat="' + k + '" data-gn="' + esc(v) + '"';
  function groupTiles(k, rows, round) {
    if (view() === 'list') return '<table class="lb5tbl lb5grp"><tr><th></th><th>' + (k === 'artist' ? 'Artist' : k === 'genre' ? 'Genre' : 'Year') + '</th><th>Albums</th><th>Songs</th><th></th></tr>' + rows.map(x => '<tr class="lb5r" data-lb5="open" data-k="' + k + '" data-v="' + esc(x.name) + '"><td><span class="lb5th' + (round ? ' rd' : '') + '"' + (round ? ' data-gk="artist" data-gn="' + esc(x.name) + '"' : catAttr(k, x.name)) + ' style="--cover:' + (round ? artistTileArt(x) : catCover(k, x.name)) + '"></span></td><td><b>' + esc(x.name) + '</b></td><td>' + (x.albums ?? '') + '</td><td>' + (x.tracks ?? '') + (x.tracks == null ? '' : '<span class="phn"> song' + (Number(x.tracks) === 1 ? '' : 's') + '</span>') + '</td><td class="lb5a"><span class="ibtn sm" role="button" tabindex="0" aria-label="Play" data-lb5="play" data-k="' + k + '" data-v="' + esc(x.name) + '">' + I('play', 14) + '</span></td></tr>').join('') + '</table>';
    return '<div class="agrid lb5g' + (round ? ' rd' : '') + '">' + rows.map(x => '<div class="lb5t" role="button" tabindex="0" data-lb5="open" data-k="' + k + '" data-v="' + esc(x.name) + '"' + (k === 'artist' ? ' data-artist="' + esc(x.name) + '"' : '') + ' data-artids="' + artIds(x) + '"><div class="art" data-artids="' + artIds(x) + '"' + (round ? ' data-gk="artist" data-gn="' + esc(x.name) + '"' : catAttr(k, x.name)) + ' style="--cover:' + (round ? artistTileArt(x) : catCover(k, x.name)) + '"><div class="ov"><div class="tinyp" role="button" tabindex="0" aria-label="Play" data-lb5="play" data-k="' + k + '" data-v="' + esc(x.name) + '">' + I('play') + '</div></div></div><b>' + esc(x.name) + '</b><span>' + (k === 'artist' ? plural(x.albums, 'album') : plural(x.albums, 'album') + ' · ' + plural(x.tracks, 'song')) + '</span></div>').join('') + '</div>';
  }
  // Dec 14 2026 (Trevor, iPhone): song lists on the phone are two-line rows (title, then "artist · album"), not the desktop table columns
  const phoneSongRows = ts => ts.length ? '<div class="srqlist">' + ts.map(t => '<div class="srqrow lb5r" data-lb5="track" data-v="' + t.id + '"><div class="grow"><b>' + esc(t.title || t.name || '') + '</b><small>' + esc([t.artist, t.album].filter(Boolean).join(' · ')) + '</small></div><span class="ibtn sm" role="button" tabindex="0" aria-label="Play" data-lb5="track" data-v="' + t.id + '">' + I('play', 14) + '</span></div>').join('') + '</div>' : '';
  const trackRows = ts => document.documentElement.classList.contains('handset') ? phoneSongRows(ts) : ts.length ? '<table class="lb5tbl"><tr><th>#</th><th>Title</th><th>Artist</th><th>Album</th><th></th></tr>' + ts.map((t, i) => '<tr class="lb5r" data-lb5="track" data-v="' + t.id + '"><td>' + (i + 1) + '</td><td><b>' + esc(t.title || t.name || '') + '</b></td><td>' + esc(t.artist || '') + '</td><td>' + esc(t.album || '') + '</td><td class="lb5a"><span class="ibtn sm" role="button" tabindex="0" aria-label="Play" data-lb5="track" data-v="' + t.id + '">' + I('play', 14) + '</span></td></tr>').join('') + '</table>' : '';
  const empty = (t) => '<div class="empty">' + t + '</div>';
  // Dec 15 2026 (Trevor: "Genres, years and recently added do not open any songs"): a Genre or Year opens its albums AND its songs. Albums come from the
  // songs themselves (an album's own genre tag is often empty), the songs are listed below, and a song plays from itself to the end of the list.
  const FILT = {};
  const filtKey = f => f.k + ':' + f.v;
  async function loadFilter(f) {
    const key = filtKey(f); if (FILT[key]) return; FILT[key] = 'loading';
    try { FILT[key] = (await api('/library/tracks?' + (f.k === 'genre' ? 'genre=' : 'year=') + encodeURIComponent(f.v))) || []; } catch { FILT[key] = []; }
    render();
  }
  const SHOW = 200;
  function songList(ts, shown) {
    const dots = '<span class="ibtn sm" role="button" tabindex="0" aria-label="More" title="More" data-act="songmenu">' + I('dots', 14) + '</span>', part = ts.slice(0, shown);
    const more = ts.length > shown ? '<div class="lb5more"><span class="btn sm" role="button" tabindex="0" data-lb5="more">Show ' + Math.min(SHOW, ts.length - shown) + ' more songs</span><span class="dim"> ' + shown + ' of ' + ts.length.toLocaleString('en-US') + '</span></div>' : '';
    if (document.documentElement.classList.contains('handset')) return '<div class="srqlist albsongs">' + part.map((t, i) => '<div class="srqrow lb5r" role="button" tabindex="0" data-lb5="track" data-v="' + t.id + '" data-alb="' + i + '"><div class="grow"><b>' + esc(t.title || t.name || '') + '</b><small>' + esc([t.artist, t.album].filter(Boolean).join(' · ')) + '</small></div>' + dots + '</div>').join('') + '</div>' + more;
    return '<table class="lb5tbl albtbl"><tr><th>#</th><th>Title</th><th>Artist</th><th>Album</th><th></th></tr>' + part.map((t, i) => '<tr class="lb5r" role="button" tabindex="0" data-lb5="track" data-v="' + t.id + '" data-alb="' + i + '"><td>' + (i + 1) + '</td><td><b>' + esc(t.title || t.name || '') + '</b></td><td>' + esc(t.artist || '') + '</td><td>' + esc(t.album || '') + '</td><td class="lb5a">' + dots + '</td></tr>').join('') + '</table>' + more;
  }
  // Dec 15 2026 (Trevor): an open artist / genre / year is a hero banner (blurred collage of its covers behind a big title and Play all), then its albums, then its songs.
  function filterHero(f, rows, tr) {
    const covers = rows.slice(0, 12).map(a => [albumArt(a), a.album, a.artist]), loading = f.k !== 'artist' && !tr;
    const nSongs = tr ? tr.length : f.k === 'artist' ? rows.reduce((s, a) => s + (a.tracks || 0), 0) : 0, ph = f.k === 'artist' ? artistPhoto(f.v) : false;
    return pmHero({ kind: f.k, back: '<span class="back-lnk qd5-back" role="button" tabindex="0" data-lb5="back">‹ ' + ({ artist: 'Artists', genre: 'Genres', year: 'Years' }[f.k]) + '</span>', eyebrow: { artist: 'ARTIST', genre: 'GENRE', year: 'YEAR' }[f.k], title: f.v,
      photo: ph ? [artistPhotoCss(f.v), f.v] : null, covers: loading ? [] : covers,
      meta: loading ? 'Loading…' : '<b>' + plural(rows.length, 'album') + '</b>' + (nSongs ? ' · ' + plural(nSongs, 'song') : ''),
      acts: loading ? '' : '<span class="btn pri" role="button" tabindex="0" data-lb5="play" data-k="' + f.k + '" data-v="' + esc(f.v) + '">' + I('play', 15) + ' Play all</span>' });
  }
  function body() {
    const p = pill();
    if (p === 'albums') {
      let rows = S.albums || []; const f = L.filter; let tr = null;
      if (f && f.k !== 'artist') {   // genre / year: the albums that hold its songs, then the songs
        tr = FILT[filtKey(f)];
        if (!tr || tr === 'loading') { loadFilter(f); return filterHero(f, [], null) + empty('Loading…'); }
        const have = new Set(tr.map(t => (t.albumArtist || t.artist) + '\u001f' + t.album)); rows = rows.filter(a => have.has(a.artist + '\u001f' + a.album));
      } else if (f) rows = rows.filter(a => a.artist === f.v || a.albumArtist === f.v);
      const head = f ? filterHero(f, rows, tr) : '';
      if (tr) {
        L.alb = { key: 'f:' + filtKey(f), ids: tr.map(t => t.id) }; const shown = L.shown?.[filtKey(f)] || SHOW;
        return head + (rows.length ? '<h3 class="lb5h">Albums</h3>' + albums(sorted('albums', rows)) : '') + (tr.length ? '<h3 class="lb5h">Songs</h3>' + songList(tr, shown) : empty('No songs here.'));
      }
      return head + (rows.length ? (f ? '<h3 class="lb5h">Albums</h3>' : '') + albums(sorted('albums', rows)) : empty(f ? 'No albums here.' : 'No albums yet. Add a music folder in Settings › Music.'));
    }
    if (p === 'folders') {
      const d = L.data['folders:' + L.folder]; if (!d) { load('folders'); return empty('Loading…'); }
      const up = L.folder ? '<div class="lb5crumb"><span class="chip" role="button" tabindex="0" data-lb5="up" data-v="' + esc(d.parent || '') + '">‹ Up</span><b class="mono">' + esc(L.folder) + '</b><span class="btn sm pri" role="button" tabindex="0" data-lb5="play" data-k="folder" data-v="' + esc(L.folder) + '">' + I('play', 14) + ' Play folder</span></div>' : '';
      const fs = sorted('folders', d.folders || []);
      const fl = view() === 'list' || !fs.length ? fs.map(x => '<div class="lb5fr" role="button" tabindex="0" data-lb5="folder" data-v="' + esc(x.path) + '"><span class="ic">' + I('folder', 18) + '</span><div class="grow"><b>' + esc(x.name) + '</b><small>' + plural(x.tracks, 'song') + '</small></div><span class="ibtn sm" role="button" tabindex="0" aria-label="Play" data-lb5="play" data-k="folder" data-v="' + esc(x.path) + '">' + I('play', 14) + '</span></div>').join('')
        : '<div class="agrid lb5g">' + fs.map(x => '<div class="lb5t" role="button" tabindex="0" data-lb5="folder" data-v="' + esc(x.path) + '"><div class="art"' + catAttr('folder', x.path) + ' style="--cover:' + catCover('folder', x.path) + '"><div class="ov"><div class="tinyp" role="button" tabindex="0" aria-label="Play" data-lb5="play" data-k="folder" data-v="' + esc(x.path) + '">' + I('play') + '</div></div></div><b>' + esc(x.name) + '</b><span>' + plural(x.tracks, 'song') + '</span></div>').join('') + '</div>';
      return up + (fs.length || (d.tracks || []).length ? fl + trackRows(d.tracks || []) : empty('No folders yet. Add a music folder in Settings › Music.'));
    }
    const d = L.data[p]; if (!d) { load(p); return empty('Loading…'); }
    if (p === 'recent') return d.length ? albums(d) : empty('Nothing added yet.');
    if (p === 'fav') { const al = sorted('fav', d.albums || []), tr = d.tracks || []; return al.length || tr.length ? (al.length ? '<h3 class="lb5h">Albums</h3>' + albums(al) : '') + (tr.length ? '<h3 class="lb5h">Songs</h3>' + trackRows(tr) : '') : empty('No favorites yet. Tap the heart on an album or song.'); }
    const k = p === 'artists' ? 'artist' : p === 'genres' ? 'genre' : 'year';
    return d.length ? groupTiles(k, sorted(p, d), p === 'artists') : empty('Nothing here yet.');
  }
  // Dec 15 2026 (Trevor, iPhone): the Sort control wrapped onto three lines and opened a popover. The phone now has one round icon button that opens a bottom
  // sheet (a .pm-sheet, so sheets5.js gives it swipe-down, backdrop tap and Back for free): the same sort keys, a check on the current one and an up/down
  // direction toggle on each row. Same state as the desktop menu (L.sort / L.dir, saved in localStorage); a small caption above the list says what it is sorted by.
  const BASE = { name: 'Name', artist: 'Artist', year: 'Year', recent: 'Recently added', albums: 'Albums', tracks: 'Songs' };
  const natLab = (p, sv) => (DIRLAB[sv === 'name' && p === 'years' ? 'newest' : sv] || [sv, sv])[0];
  function sortCap() {
    const p = pill(); if (p === 'folders' || p === 'fav' || !SORTS[p]) return '';
    const sv = sortKey(), base = p === 'years' && sv === 'name' ? 'Year' : BASE[sv] || sv;
    return '<div class="sortcap5">Sorted by ' + esc(base) + ' ' + (ascending(p) ? '↑' : '↓') + '</div>';
  }
  function sortSheet() {
    const p = pill(); if (!SORTS[p]) return;
    document.querySelectorAll('.pm-pop, .pm-sheet').forEach(x => x.remove());
    const w = document.createElement('div'); w.className = 'pm-sheet pm-sort5';
    const rows = () => SORTS[p].map(([sv]) => { const cur = sortKey() === sv, asc = cur ? ascending(p) : naturalAsc(p, sv), lab = cur ? dirLab(p, sv) : natLab(p, sv);
      return '<div class="s5r' + (cur ? ' on' : '') + '" role="menuitemradio" aria-checked="' + cur + '" tabindex="0" data-sv="' + sv + '"><span class="ck">' + (cur ? I('check', 17) : '') + '</span><b>' + esc(lab) + '</b>' +
        '<span class="dirb" role="button" tabindex="0" data-dir="' + sv + '" aria-label="' + esc(lab) + ': ' + (asc ? 'ascending, tap for descending' : 'descending, tap for ascending') + '">' + (asc ? '↑' : '↓') + '</span></div>'; }).join('');
    w.innerHTML = '<div class="pm-sheet-bg"></div><div class="glass pm-pop pm-sheet-c"><div class="pm-sheet-grip"></div><div class="h">Sort by</div><div class="s5rows">' + rows() + '</div></div>';
    document.body.append(w);
    w.onclick = e => {
      if (e.target.closest('.pm-sheet-bg')) return w.remove();
      const row = e.target.closest('.s5r'); if (!row) return;
      const sv = row.dataset.sv, dir = e.target.closest('[data-dir]');
      if (dir) {   // the arrow: flip this sort's direction (picking the sort first if it is not the current one); the sheet stays open
        if (sortKey() !== sv) { L.sort[p] = sv; L.dir[p] = true; } else L.dir[p] = !L.dir[p];
        saveSort(); render(); w.querySelector('.s5rows').innerHTML = rows(); return;
      }
      if (sortKey() !== sv) { L.sort[p] = sv; L.dir[p] = false; saveSort(); render(); }
      w.remove();
    };
  }
  function act(el) {
    const k = el.dataset.lb5, v = el.dataset.v;
    if (k === 'sortsheet') return sortSheet();
    if (k === 'view') { const kind = KIND[pill()]; L.views[kind] = v; const pr = loadLibPrefs(); if (pr.remember) saveLibPrefs({ ...pr, views: { ...pr.views, [kind]: v } }); return render(); }
    if (k === 'sort') { const r = el.getBoundingClientRect(), p = pill(); return pop(r.left, r.bottom + 4, [{ h: 'Sort' }, ...SORTS[p].map(([sv]) => ({ label: dirLab(p, sv) + (sortKey() === sv ? (ascending(p) ? ' ↑' : ' ↓') : ''), icon: sortKey() === sv ? 'check' : undefined, run: () => {
        // tapping the checked option flips the direction; tapping another picks it in its natural direction
        if (sortKey() === sv) L.dir[p] = !L.dir[p]; else { L.sort[p] = sv; L.dir[p] = false; }
        saveSort(); render(); } }))]); }
    if (k === 'open') { L.filter = { k: el.dataset.k, v, from: S.libPill }; S.libPill = 'albums'; return render(); }
    if (k === 'back') { const f = L.filter; L.filter = null; S.libPill = f?.from || 'albums'; return render(); }
    if (k === 'play') { const n = el.dataset.k; return playNode(n + ':' + v); }
    if (k === 'track') { const i = el.dataset.alb; return i != null && L.alb?.ids?.[+i] === +v ? playNode(null, L.alb.ids.slice(+i)) : playNode(null, [+v]); }   // album page: this song and the rest of the album
    if (k === 'more') { const f = L.filter; if (f) { L.shown = L.shown || {}; L.shown[filtKey(f)] = (L.shown[filtKey(f)] || SHOW) + SHOW; } return render(); }
    if (k === 'folder') { L.folder = v; return render(); }
    if (k === 'up') { L.folder = v; return render(); }
  }
  // Dec 24 2026 (Trevor, phone Genres sorted by Most songs: "Not sure what the a-z scroller does"): the A-Z rail only makes sense when the list on
  // screen is in alphabetical order. Alphabetical: Name A-Z / Z-A (artists, albums, genres, folders, favorites) and albums by Artist A-Z / Z-A.
  // Not alphabetical: song / album counts, year, recently added, and Years ordered by year (its 'name' sort is Newest / Oldest first).
  function abcAlpha() {
    const p = pill(), s = sortKey();
    if (p === 'years' || p === 'recent') return false;
    return s === 'name' || s === 'artist';
  }
  return { toolbar, body, act, view, sortKey, sortCap, abcAlpha, sortLabel: () => dirLab(pill(), sortKey()) + (ascending(pill()) ? ' ↑' : ' ↓'), ascending: () => ascending(pill()), sorted, albumList: albumRows, clearFilter: () => { L.filter = null; }, openFilter: (k, v) => { L.filter = { k, v, from: 'albums' }; S.libPill = 'albums'; }, reload: () => { L.data = {}; }, refresh: refreshLoaded, catCache: CAT };
}
