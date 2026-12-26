// 0.8.2: one search box (grouped results from /library/searchall), Library health, the tag & art editor, Start station / Edit tags on the song menu.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { installDom, ev } from './minidom.mjs';

const js = process.env.JS_DIR || new URL('../../src/WavWiz.Server/wwwroot/js', import.meta.url).pathname;
const src = f => readFileSync(join(js, f), 'utf8');
const css = () => readFileSync(join(js, '..', 'app.css'), 'utf8');
const doc = installDom(); doc.defaultView = globalThis;
globalThis.matchMedia ??= q => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
globalThis.getComputedStyle ??= () => ({ overflowY: 'visible', getPropertyValue: () => '' });
globalThis.requestAnimationFrame ??= f => setTimeout(f, 0);
globalThis.cancelAnimationFrame ??= t => clearTimeout(t);
globalThis.CSS ??= { escape: s => String(s).replace(/[^a-zA-Z0-9_-]/g, c => '\\' + c) };
globalThis.CustomEvent ??= class { constructor(t, o) { this.type = t; this.detail = o?.detail; } };
globalThis.IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} };
globalThis.innerWidth ??= 1440; globalThis.innerHeight ??= 900;
const imp = f => import(pathToFileURL(join(js, f)).href);
const wait = ms => new Promise(r => setTimeout(r, ms));

const SEARCH = { q: 'beatls', tookMs: 3, total: 6, top: { kind: 'artist', name: 'The Beatles', id: 0, key: 'The Beatles' },
  tracks: Array.from({ length: 11 }, (_, i) => ({ id: 100 + i, title: 'Song ' + i, artist: 'The Beatles', album: 'Abbey Road', durationMs: 1000, trackNo: i + 1 })),
  albums: [{ album: 'Abbey Road', artist: 'The Beatles', year: 1969, tracks: 17, artTrackId: 100 }],
  artists: [{ name: 'The Beatles', albums: 1, tracks: 17, artTrackId: 100, artTrackIds: [100] }],
  playlists: [{ id: 5, name: 'Beatles Mix', count: 12, smart: false }, { id: 7, name: 'Beatles Deep Cuts', count: null, smart: true }],
  radio: [{ id: 3, name: 'Beatles Radio', genre: 'Oldies' }] };
const HEALTH = { tracks: 1234, readOnlyNote: 'WavWiz never deletes or moves your files.',
  counts: { duplicates: 1, duplicateFiles: 1, missingTags: 1, missingArt: 1, broken: 1, hidden: 1 },
  duplicates: [{ key: 'k', title: 'Hey Jude', artist: 'The Beatles', durationMs: 431000, files: [
    { id: 1, path: '/m/b/Hey Jude.flac', folder: '/m/b', fmt: 'FLAC', quality: 'FLAC 16-bit / 44.1 kHz', size: 30e6, album: 'Past Masters', hasArt: true, keeper: true },
    { id: 2, path: '/m/a/Hey Jude.mp3', folder: '/m/a', fmt: 'MP3', quality: 'MP3 192 kbps', size: 8e6, album: '1', hasArt: false, keeper: false }] }],
  missingTags: [{ id: 9, path: '/m/x/track01.mp3', folder: '/m/x', title: '', artist: '', album: '', missing: ['artist', 'title', 'album'] }],
  missingArt: [{ artist: 'Ann', album: 'No Cover', tracks: 3, ids: [20, 21, 22], folder: '/m/ann' }],
  broken: [{ path: '/m/bad.flac', error: 'Not a valid FLAC file', seenAt: 'x', noLength: false, id: null }],
  hidden: [{ path: '/m/h.mp3', title: 'Hidden one', artist: 'Bo', reason: 'duplicates', hiddenAt: 'x' }] };
const calls = [];
globalThis.fetch = async (url, init = {}) => {
  const u = String(url).replace('/api/v1', ''); calls.push((init.method || 'GET') + ' ' + u + (init.body ? ' ' + init.body : ''));
  let body = '[]';
  if (u.startsWith('/library/searchall')) body = JSON.stringify(SEARCH);
  else if (u.startsWith('/library/health')) body = JSON.stringify(HEALTH);
  else if (u.startsWith('/library/hide') || u.startsWith('/library/unhide')) body = '{"ok":true,"hidden":1,"shown":1}';
  else if (u.startsWith('/favorites')) body = JSON.stringify({ albums: [], tracks: [] });
  else if (u.startsWith('/library/artist-bio')) body = JSON.stringify({ bio: null, pending: false, online: false });
  return { ok: true, status: 200, json: async () => JSON.parse(body), text: async () => body };
};

test('search: one call to the index, a Top result, then Songs (8 + Show all), Artists, Albums, Playlists and Radio, in best-match order', async () => {
  const { libraryView } = await imp('library.js');
  const S = { auth: { role: 'admin' }, now: null, zones: [], libTab: 'albums', libTabC: 'artists' };
  const v = libraryView(S, { compact: true }); v.el.getClientRects = () => [{ width: 300, height: 600 }]; doc.body.append(v.el); await v.reload(); await wait(30);
  const search = v.el.querySelector('input[type="search"]'); search.value = 'beatls'; search.dispatchEvent(ev('input', { target: search })); await wait(330);
  assert.ok(calls.some(c => c.startsWith('GET /library/searchall?q=beatls')), 'asks the search index');
  const secs = [...v.el.querySelectorAll('.sr-sec')].map(x => x.dataset.sr);
  assert.deepEqual(secs, ['top', 'songs', 'artists', 'albums', 'playlists', 'radio']);
  const top = v.el.querySelector('.sr-top'); assert.equal(top.dataset.kind, 'artist'); assert.match(top.textContent, /Artist/); assert.match(top.textContent, /The Beatles/);
  assert.equal(v.el.querySelectorAll('.sr-songs li.item').length, 8, 'eight songs first');
  const more = v.el.querySelector('.sr-more'); assert.match(more.textContent, /Show all 11 songs/);
  more.dispatchEvent(ev('click', { target: more })); assert.equal(v.el.querySelectorAll('.sr-songs li.item').length, 11);
  assert.equal(v.el.querySelector('.sr-songs .t1').textContent, 'Song 0', 'best match first (not the Songs sort)');
  assert.match(v.el.querySelector('.sr-pls').textContent, /Smart playlist/);
  assert.match(v.el.querySelector('.sr-radios').textContent, /Beatles Radio/);
  // a radio result plays the station
  const rr = v.el.querySelector('.sr-radio'); rr.dispatchEvent(ev('click', { target: rr })); await wait(10);
  assert.ok(calls.some(c => c.startsWith('POST /stream/play') && c.includes('"kind":"radio"') && c.includes('"id":3')));
  v.el.remove();
});

test('search: an older server without /library/searchall still gets the plain find results', () => {
  const l = src('library.js');
  assert.match(l, /api\('\/library\/searchall\?q='/);
  assert.match(l, /!Array\.isArray\(r\.tracks\)\) \{ const f = await api\('\/library\/find\?q='/);
});

test('tag editor helpers: only changed fields are sent; Look it up turns into per-song changes and a before / after list', async () => {
  const m = await imp('tagedit.js');
  const a = { dataset: { dirty: '1' }, value: ' New Album ' }, b = { dataset: {}, value: 'untouched' }, c = { dataset: { dirty: '1' }, value: '' };
  assert.deepEqual(m.changedFields({ album: a, artist: b, genre: c }), { album: 'New Album', genre: '' });
  const cand = { proposals: [{ id: 1, before: { title: 'come together', trackNo: '1' }, after: { title: 'Come Together', trackNo: '1' } }, { id: 2, before: { title: 'Same' }, after: { title: 'Same' } }] };
  assert.deepEqual(m.proposalChanges(cand), [{ id: 1, fields: { title: 'Come Together' } }]);
  assert.deepEqual(m.diffRows(cand, id => 'S' + id), [{ id: 1, song: 'S1', field: 'title', before: 'come together', after: 'Come Together' }]);
  assert.deepEqual(m.EDIT_FIELDS.map(x => x[0]), ['title', 'artist', 'albumArtist', 'album', 'trackNo', 'discNo', 'year', 'genre']);
});

test('tag editor: read-only files are explained and saved in WavWiz; covers from a file or the Cover Art Archive; undo last edit; Admin only', () => {
  const t = src('tagedit.js');
  assert.match(t, /These files are read-only/); assert.match(t, /saves your changes in its own database instead/);
  assert.match(t, /type: 'file', accept: 'image\/jpeg,image\/png,image\/webp'/);
  assert.match(t, /api\('\/tags\/lookup'/); assert.match(t, /Before → after/); assert.match(t, /'Use these'/);
  assert.match(t, /api\(`\/tags\/jobs\/\$\{info\.lastEdit\}\/undo`/); assert.match(t, /'Undo last edit'/);
  assert.match(t, /if \(!isAdmin\(S\)\) return toast\(ADMIN_HINT, true\)/);
  assert.match(t, /writeFiles: write\.checked/);
});

test('health: duplicates show the keeper and quality; Hide / Show again / Open folder / Copy path / Fix tags / CSV; never a delete', async () => {
  const { healthView, folderOf } = await imp('health.js');
  assert.equal(folderOf('/m/a/b.mp3'), '/m/a'); assert.equal(folderOf('C:\\Music\\x.flac'), 'C:\\Music');
  const S = { auth: { role: 'admin' } };
  const v = healthView(S); doc.body.append(v.el); await v.reload(); await wait(10);
  const txt = () => v.el.textContent;
  assert.match(txt(), /Library health/); assert.match(txt(), /1,234 songs checked/);
  assert.ok(v.el.querySelector('.hl-file.keep .hl-keep'), 'the keeper is marked'); assert.match(txt(), /FLAC 16-bit/); assert.match(txt(), /MP3 192 kbps/);
  assert.equal(v.el.querySelector('a[href="/api/v1/library/health.csv"]').getAttribute('download'), 'wavwiz-library-health.csv');
  const tabs = [...v.el.querySelectorAll('.hl-tabs button')]; assert.deepEqual(tabs.map(b => b.dataset.k), ['duplicates', 'missingTags', 'missingArt', 'broken', 'hidden']);
  // the keeper has no Hide button; the other copy does
  assert.ok(![...v.el.querySelectorAll('.hl-file.keep button')].some(b => b.textContent === 'Hide'));
  assert.ok([...v.el.querySelectorAll('.hl-file')].filter(f => !f.classList.contains('keep')).some(f => [...f.querySelectorAll('button')].some(b => b.textContent === 'Hide')));
  for (const k of ['missingTags', 'missingArt', 'broken', 'hidden']) { const b = [...v.el.querySelectorAll('.hl-tabs button')].find(x => x.dataset.k === k); b.dispatchEvent(ev('click', { target: b })); }
  assert.match(txt(), /Show again/);
  const show = [...v.el.querySelectorAll('button')].find(b => b.textContent === 'Show again'); show.dispatchEvent(ev('click', { target: show })); await wait(10);
  assert.ok(calls.some(c => c.startsWith('POST /library/unhide') && c.includes('/m/h.mp3')));
  const h = src('health.js');
  assert.doesNotMatch(h, /method: 'DELETE'|unlink|delete file/i, 'nothing is ever deleted');
  assert.match(h, /nothing is deleted/); assert.match(h, /wavwiz:openfolder/); assert.match(h, /navigator\.clipboard\.writeText/);
  assert.match(h, /import\('\.\/tagedit\.js'\)\.then\(m => m\.openTagEditor/);
  v.el.remove();
});

test('health: a viewer is told it needs Control; non-admins see Hide / Fix tags disabled with the admin hint', async () => {
  const { healthView } = await imp('health.js');
  const v1 = healthView({ auth: { role: 'view' } }); await v1.reload(); assert.match(v1.el.textContent, /needs Control access/);
  const v2 = healthView({ auth: { role: 'control' } }); await v2.reload(); await wait(10);
  const hide = [...v2.el.querySelectorAll('button')].find(b => b.textContent === 'Hide'); assert.ok(hide.disabled); assert.match(hide.title, /administrator/);
});

test('song menu: Start station (a rolling queue from this song) and Edit tags… (Admin; disabled with the hint for others)', async () => {
  const { songMenuItems } = await imp('ui.js');
  const a = songMenuItems({ auth: { role: 'admin' } }, 42, 'X'); assert.deepEqual(a.map(x => x.id), ['station', 'edittags']); assert.ok(!a[1].disabled);
  const c = songMenuItems({ auth: { role: 'control' } }, 42, 'X'); assert.ok(c[1].disabled); assert.match(c[1].hint, /administrator/);
  const u = src('ui.js'); assert.match(u, /m\.startStation\(S, \{ trackId: id \}\)/);
  assert.equal((u.match(/\.\.\.songItems\(\)/g) || []).length, 2, 'desktop menu and phone song sheet');
  assert.match(src('library.js'), /label: 'Edit album tags…', onclick: \(\) => import\('\.\/tagedit\.js'\)/);
});

test('wiring: Library health is a Library tool tab (desktop), a phone page and a menu item that a phone shows; Open folder lands in Folders', () => {
  const l = src('library.js'), m = src('main.js'), menu = src('menu.js');
  assert.match(l, /\['health', 'Library health'\]/); assert.match(l, /EXTRA_TABS = new Set\(\[[^\]]*'health'/);
  assert.match(m, /views\.health = healthView\(S\)/); assert.match(m, /health: healthView\(S\), cleanup/); assert.match(m, /health: 'Library health'/);
  assert.match(m, /k === 'tags' \|\| k === 'health' \|\| k === 'cleanup'/);
  assert.match(menu, /\['Library health', \(\) => go\('health'\), \(\) => !control\(\)\],/, 'not hidden on html.handset');
  assert.match(m, /addEventListener\('wavwiz:openfolder'/); assert.match(l, /openFolder\(path\) \{/);
  assert.match(src('playlists.js'), /open: id => \{ filter = ''; setKind\('playlists'\); openId = id;/);
});

test('CSS: theme variables, hover gated, narrow by container, phone tweaks on html.handset', () => {
  const c = css(), a = c.indexOf('/* ===== 0.8.2 search, Library health, tag & art editor'), b = c.indexOf('/* 0.8.1 render 1A: Lacquer');
  assert.ok(a > 0 && b > a); const blk = c.slice(a, b);
  assert.doesNotMatch(blk, /@media \((max|min)-width/);
  for (const m of blk.matchAll(/^[^@\n{]*:hover[^{]*\{/gm)) assert.fail('ungated hover: ' + m[0]);
  assert.match(blk, /@container sr \(max-width:420px\)/); assert.match(blk, /@container hl \(max-width:560px\)/); assert.match(blk, /@container te \(max-width:520px\)/);
  assert.match(blk, /html\.handset \.te-f input\{font-size:16px\}/, 'no iOS zoom on focus');
  assert.doesNotMatch(blk, /[;{]color:#[0-9a-f]{3,6}[;}]/i, 'text colors come from the theme');
});
