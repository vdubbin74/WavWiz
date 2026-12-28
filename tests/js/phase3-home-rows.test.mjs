import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { arrowState, scrollStep, favoriteAlbums, genreCards, yearCards, playlistCards, NEW_HOME_ROWS } from '../../src/WavWiz.Server/wwwroot/premium/homerows.js';

const prem = path.resolve('src/WavWiz.Server/wwwroot/premium');
const read = f => fs.readFileSync(path.join(prem, f), 'utf8');
const app = read('app.js'), css = read('premium.css');

// ---------- glass scroll arrows ----------
test('glass arrows: none when the row fits, no left at the start, no right at the end', () => {
  assert.deepEqual(arrowState(0, 800, 800), { overflow: false, left: false, right: false });
  assert.deepEqual(arrowState(0, 800, 801), { overflow: false, left: false, right: false });   // rounding noise is not overflow
  assert.deepEqual(arrowState(0, 800, 2400), { overflow: true, left: false, right: true });
  assert.deepEqual(arrowState(600, 800, 2400), { overflow: true, left: true, right: true });
  assert.deepEqual(arrowState(1600, 800, 2400), { overflow: true, left: true, right: false });
  assert.deepEqual(arrowState(1599, 800, 2400), { overflow: true, left: true, right: false });
});

test('glass arrows: one click scrolls about one screen, never less than 200 px', () => {
  assert.equal(scrollStep(1000), 850);
  assert.equal(scrollStep(100), 200);
  assert.ok(app.includes('hArrowPress(row, +a.dataset.d)'), 'arrow click goes through hArrowPress');
  assert.ok(app.includes('base + dir * scrollStep(row.clientWidth)'), 'one press still moves one scrollStep');
});

test('glass arrows: round frosted-glass overlays on each desktop row; the old header arrows are gone', () => {
  assert.ok(!app.includes('class="harr"'), 'old header arrows removed');
  assert.match(app, /class="hrowwrap"><span class="hglass hglass-l"[^>]*data-act="hscroll" data-d="-1"/);
  assert.match(app, /<div class="hrow" role="list">/);
  assert.match(app, /class="hglass hglass-r"[^>]*data-act="hscroll" data-d="1"/);
  const g = css.slice(css.indexOf('html.pm .hglass{'));
  assert.match(g, /border-radius:50%/);
  assert.match(g, /backdrop-filter:blur\(/);
  assert.match(css, /html\.pm \.hglass\{[^}]*pointer-events:none/, 'hidden arrows never block tile clicks');
  assert.match(css, /\.hrowwrap\.hl:hover>\.hglass-l/, 'left arrow fades in on row hover only when not at the start');
  assert.match(css, /\.hrowwrap\.hr:hover>\.hglass-r/, 'right arrow fades in on row hover only when not at the end');
  assert.match(css, /html\.handset \.hglass\{display:none\}/, 'phone keeps plain swiping');
  assert.match(css, /html\.pm \*\{scrollbar-width:none/, 'no scrollbars');
});

test('glass arrows: arrow state is refreshed after render, on row scroll and on resize', () => {
  assert.match(app, /syncHomeArrows\(root\);/);
  assert.match(app, /t\.classList\.contains\('hrow'\) && !homeArrowRaf/);
  assert.match(app, /addEventListener\('resize', \(\) => \{ if \(!homeArrowRaf\)/);
});

test('Home row scroll position is still kept per shelf across rebuilds (25adffb), with the row inside its wrapper', () => {
  assert.match(app, /pmHomeX\.set\(sid, t\.scrollLeft\)/);
  assert.match(app, /root\.querySelectorAll\('\.hshelf\[data-shelf\] \.hrow'\)\.forEach\(r => \{ const v = pmHomeX\.get\(r\.closest\('\.hshelf'\)\.dataset\.shelf\)/);
  assert.ok(app.indexOf('pmHomeX.get(r.closest') < app.indexOf('syncHomeArrows(root);'), 'arrows sync after the scroll restore');
});

// ---------- four new Home rows ----------
test('four new Home rows: Favorites, Genres, Years, Your playlists (none of them existed before)', () => {
  assert.deepEqual(NEW_HOME_ROWS.map(r => r[0]), ['favorites', 'genres', 'years', 'playlists']);
  for (const id of ['favorites', 'genres', 'years', 'playlists']) assert.ok(app.includes("hShelf('" + id + "'"), id + ' row rendered');
  // existing shelves stay
  for (const id of ['jump', 'onRepeat', 'recent', 'topRated', 'rediscover', 'stale', 'smart']) assert.ok(app.includes("'" + id + "'"), id);
  assert.match(app, /homeExtra\('favitems', '\/favorites\/items'\)/);
  assert.match(app, /homeExtra\('genres', '\/library\/genres'\)/);
  assert.match(app, /homeExtra\('years', '\/library\/years'\)/);
});

test('new Home rows hide cleanly when empty (no empty shells)', () => {
  assert.match(app, /fav\.length \? hShelf\('favorites'/);
  assert.match(app, /gen\.length \? hShelf\('genres'/);
  assert.match(app, /yrs\.length \? hShelf\('years'/);
  assert.match(app, /pls\.length \? hShelf\('playlists'/);
  assert.deepEqual(favoriteAlbums(null), []);
  assert.deepEqual(favoriteAlbums({ tracks: [], albums: [] }), []);
  assert.deepEqual(genreCards(undefined), []);
  assert.deepEqual(yearCards([]), []);
  assert.deepEqual(playlistCards([]), []);
});

test('Favorites row: favorite albums first, then albums of favorite songs, no duplicates', () => {
  const fav = {
    albums: [{ artist: 'M83', album: "Hurry Up, We're Dreaming", artTrackId: 5 }],
    tracks: [
      { id: 9, artist: 'The xx', albumArtist: 'The xx', album: 'xx', year: 2009 },
      { id: 10, artist: 'M83', albumArtist: 'M83', album: "Hurry Up, We're Dreaming" },
      { id: 11, artist: 'X', albumArtist: '', album: '' }],
  };
  const r = favoriteAlbums(fav);
  assert.deepEqual(r.map(a => a.album), ["Hurry Up, We're Dreaming", 'xx']);
  assert.equal(r[1].artTrackId, 9);
});

test('Genres by most albums, Years newest first, playlists skip smart and empty ones', () => {
  assert.deepEqual(genreCards([{ name: 'Jazz', albums: 2 }, { name: 'Rock', albums: 9 }, { name: '', albums: 4 }, { name: 'Blues', albums: 2 }]).map(x => x.name), ['Rock', 'Blues', 'Jazz']);
  assert.deepEqual(yearCards([{ name: '1998' }, { name: '2005' }, { name: '0' }, { name: '' }, { name: '1970' }]).map(x => x.name), ['2005', '1998', '1970']);
  assert.deepEqual(playlistCards([{ id: 1, name: 'A', count: 3 }, { id: 2, name: 'Empty', count: 0 }, { id: 3, name: 'S', count: 4, smart: true }]).map(p => p.name), ['A']);
});

test('new Home rows open the matching Library view; category play uses genre:/year: nodes', () => {
  assert.match(app, /case 'hcat': .*lib5\.openFilter\(a\.dataset\.k, a\.dataset\.v\)/);
  assert.match(app, /case 'hcatplay': .*node: a\.dataset\.k \+ ':' \+ a\.dataset\.v/);
  assert.match(app, /favorites: 'fav', genres: 'genres', years: 'years'/);
  assert.match(app, /data-gk="cat" data-gcat="' \+ k \+ '"/, 'category tiles fall back to the generated full-name cover');
  assert.match(app, /\/api\/v1\/art\/category\?kind=/);
});

// ---------- phone Home header ----------
test('phone Home header: no logo, title flush left, icon order search, clock, pencil', () => {
  const i = app.indexOf('function phoneHome()');
  const hdr = app.slice(i, app.indexOf('\n', app.indexOf('<div class="hdr', i)));
  assert.match(hdr, /<div class="hdr phhome"><div class="grow"><div class="eyebrow">/);
  assert.ok(!/emblem|logo/i.test(hdr), 'no WavWiz logo in the phone Home header');
  const order = ['data-act="phsearch"', 'data-what="scenes"', 'data-act="zoneedit"'].map(k => hdr.indexOf(k));
  assert.ok(order[0] > 0 && order[0] < order[1] && order[1] < order[2], 'search, clock, pencil');
  assert.match(css, /html\.handset \.pg > \.hdr\.phhome\{flex-wrap:nowrap/);
  assert.match(css, /html\.handset \.pg > \.hdr > \.ibtn\{flex:none\}/);
});

// ---------- Home is music-only (Dec 19 2026, Trevor: zones have their own page) ----------
const fnBody = name => { const i = app.indexOf('function ' + name + '() {'); assert.ok(i > 0, name); return app.slice(i, app.indexOf('\n}\n', i)); };

test('desktop Home: no zone cards, no "Your zones" header, no Scenes strip; opens into music suggestions with Pause all', () => {
  const body = fnBody('pageHome');
  assert.ok(!body.includes('Your zones'), 'no "Your zones" title');
  assert.match(body, /<h1>Home<\/h1>/);
  assert.ok(!/class="room|class="grid"|data-act="openzone"|Add a zone or speaker/.test(body), 'no zone cards');
  assert.ok(!/class="scn"|data-act="newscene"|data-act="zoneedit"|Edit zones/.test(body), 'no scenes strip / Edit zones');
  assert.ok(body.includes('data-act="pauseall"'), 'Pause all stays in the desktop Home header');
  assert.ok(body.includes('homeShelves()'), 'music suggestion rows');
  assert.ok(!/<img|emblem|logo/i.test(body), 'no WavWiz logo in the Home header');
});

test('phone Home: no zone cards, no "Your zones" header, no scenes / + New / Pause all strip', () => {
  const body = fnBody('phoneHome');
  assert.ok(!body.includes('Your zones'), 'no "Your zones" title');
  assert.match(body, /<h1>Home<\/h1>/);
  assert.ok(!/class="zc|data-act="openzone"|zeditbar/.test(body), 'no zone cards');
  assert.ok(!/class="scn"|New scene|New zone|data-act="pauseall"/.test(body), 'no quick strip on Home');
  assert.ok(body.includes('homeShelves()'), 'music suggestion rows');
});

test('Zones and Scenes tabs keep their controls: Pause all and + New zone on phone Zones, New zone on desktop Zones', () => {
  const zt = app.slice(app.indexOf('function phoneZonesTab()'), app.indexOf('const PPAGES'));
  assert.ok(zt.includes('pausePlayAllBtn(true)') && app.includes('data-act="pauseall"') && app.includes('data-act="playall"'), 'phone Zones tab has Pause all / Play all');
  assert.ok(zt.includes('data-act="newzone"'), 'phone Zones tab has + New zone');
  assert.ok(zt.includes('pageScenes()'), 'phone Zones tab still has the Scenes sub-tab');
  assert.ok(fnBody('pageZones').includes('data-act="newzone"'), 'desktop Zones page has New zone');
  assert.ok(app.includes('function pageScenes()') && app.includes('function phoneScenes()'), 'Scenes pages intact');
  assert.match(app, /case 'zoneedit': if \(S\.route === 'home'\) \{ S\.zoneEdit = false; return go\('zones'\); \}/, 'phone Home pencil opens the Zones tab');
});

// ---------- visualizer hosts ----------
test('Phase 1 parked-Library morph fix still keeps live nodes (visualizer canvases not recreated on polls)', () => {
  const idx = app.indexOf('if (libKeep && libKeep.parked && !libRestoreScroll)');
  assert.ok(idx > 0);
  const block = app.slice(idx, idx + 1000);
  assert.ok(block.includes('if (canMorph && liveKids.length)'));
  assert.ok(block.indexOf('morphKids(root, liveKids') < block.indexOf('for (const n of liveKids) n.remove()'));
  assert.match(app, /el\.hasAttribute\('data-vz5'\)/);
  assert.match(app, /el\.tagName === 'CANVAS'/);
});

// ---------- Home recommendation tiles: right-click / long-press menus like the Library (Dec 19 2026, Trevor) ----------
const ctx = read('ctxmenu.js');
test('Home tiles carry the attributes the shared context menu matches (albums, Favorites, Genres, Years, playlists, smart playlists)', () => {
  assert.match(app, /class="hc" role="listitem" tabindex="0" draggable="true" data-act="hopen" data-artist="[^"]*" data-album="/, 'album tiles (Jump back in, On repeat, Recently added, Top rated, Rediscover, Haven\'t heard, Favorites)');
  assert.match(app, /class="hc hcat" role="listitem" tabindex="0" data-act="hcat" data-k="' \+ k \+ '" data-v="/);
  assert.match(app, /data-act="hpl" data-pl="/, 'Your playlists tiles');
  assert.match(app, /class="hc" role="listitem" tabindex="0" data-act="hsmart" data-id="/);
});

test('Home album tiles get the Library album menu: Play, Play next, Add to queue, Add to queue in…, Add to playlist…, Go to artist, Favorite', () => {
  assert.ok(ctx.includes("t.closest('.al[data-album], .hc[data-album]')"));
  const m = ctx.slice(ctx.indexOf("t.closest('.al[data-album], .hc[data-album]')"), ctx.indexOf('// radio'));
  for (const l of ['Play', 'Play next', 'Add to queue', 'Add to queue in…', 'Add to playlist…', 'Go to artist', 'Favorite']) assert.ok(m.includes("'" + l + "'"), l);
});

test('Home Genres / Years tiles get the Library genre / year menu; playlist tiles already match [data-pl]', () => {
  assert.ok(ctx.includes("t.closest('[data-lb5=open], [data-lb5=folder], .hc.hcat[data-k]')"));
  const m = ctx.slice(ctx.indexOf('.hc.hcat[data-k]'), ctx.indexOf('.bk5row'));
  for (const l of ['Play', 'Play next', 'Add to queue', 'Add to queue in…', 'Add to playlist…', 'Show albums']) assert.ok(m.includes("'" + l + "'") || m.includes(l), l);
  assert.ok(ctx.includes("t.closest('[data-pl]')"));
});

test('Home smart playlist tiles get Play, Play next, Add to queue, Add to queue in… (kind smart)', () => {
  const i = ctx.indexOf(`.hc[data-act="hsmart"]`);
  assert.ok(i > 0 && i < ctx.indexOf("t.closest('[data-pl]')"), 'smart tiles matched before the playlist rule');
  const m = ctx.slice(i, ctx.indexOf('// playlists (tiles)'));
  for (const l of ['Play', 'Play next', 'Add to queue', 'Add to queue in…']) assert.ok(m.includes("label: '" + l + "'"), l);
  assert.ok(m.includes("kind: 'smart'"));
});

test('context menus stay anchored at the pointer on desktop and a bottom sheet on phone (shared by Home and Library)', () => {
  assert.match(ctx, /if \(isPhone\(\)\) sheet\(items\); else \{ pop\(x, y, items\); keys\(\); \}/);
  assert.match(ctx, /root\.addEventListener\('contextmenu'/);
});
