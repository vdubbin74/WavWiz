// 0.8.3 faster Add to playlist: recent playlists first (per device), a Find box on a long list, "New playlist…" at the top (creates + adds in one step).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { installDom, ev } from './minidom.mjs';

const js = process.env.JS_DIR || new URL('../../src/WavWiz.Server/wwwroot/js', import.meta.url).pathname;
const src = f => readFileSync(join(js, f), 'utf8');
const imp = f => import(pathToFileURL(join(js, f)).href);
const L = n => Array.from({ length: n }, (_, i) => ({ id: 'p' + (i + 1), name: 'List ' + (i + 1), count: i }));

test('splitPlaylists: recents first (newest first, only ones that still exist, at most 5), then the rest in server order', async () => {
  const { splitPlaylists } = await imp('plmru.js');
  const g = splitPlaylists(L(10), ['p7', 'gone', 'p2', 'p7', 'p9', 'p1', 'p3', 'p4', 'p5']);
  assert.deepEqual(g.recent.map(p => p.id), ['p7', 'p2', 'p9', 'p1', 'p3'], 'five, newest first, duplicates and deleted playlists skipped');
  assert.deepEqual(g.rest.map(p => p.id), ['p4', 'p5', 'p6', 'p8', 'p10'], 'the rest keep the server order');
  assert.equal(g.headed, true);
  const none = splitPlaylists(L(4), []);
  assert.deepEqual(none.recent, []); assert.equal(none.rest.length, 4); assert.equal(none.headed, false, 'no history: no headings');
  const short = splitPlaylists(L(3), ['p3', 'p1']);
  assert.deepEqual(short.recent.map(p => p.id), ['p3', 'p1']); assert.deepEqual(short.rest.map(p => p.id), ['p2']);
  const all = splitPlaylists(L(2), ['p2', 'p1']); assert.equal(all.headed, false, 'everything is recent: no empty "All playlists" group');
  assert.deepEqual(all.recent.map(p => p.id), ['p2', 'p1']);
});

test('splitPlaylists with a filter: matching names only, recent ones first, no headings; ids may be numbers', async () => {
  const { splitPlaylists } = await imp('plmru.js');
  const lists = [{ id: 1, name: 'Road trip' }, { id: 2, name: 'Rock' }, { id: 3, name: 'Chill' }, { id: 4, name: 'Workout rock' }];
  const g = splitPlaylists(lists, [4], ' ROCK ');
  assert.deepEqual(g.rest.map(p => p.id), [4, 2], 'recent match first');
  assert.equal(g.headed, false);
  assert.deepEqual(splitPlaylists(lists, [], 'zzz').rest, []);
  assert.deepEqual(splitPlaylists(lists, [2, 1]).recent.map(p => p.id), [2, 1], 'numeric ids match numeric history');
});

test('bumped / recordMru / readMru: newest first, no duplicates, 8 kept, survives bad storage', async () => {
  installDom();
  const m = await imp('plmru.js');
  assert.deepEqual(m.bumped(['a', 'b', 'c'], 'b'), ['b', 'a', 'c']);
  assert.equal(m.bumped(Array.from({ length: 8 }, (_, i) => 'x' + i), 'new').length, 8);
  assert.deepEqual(m.readMru(), []);
  m.recordMru('p1'); m.recordMru('p2'); m.recordMru('p1');
  assert.deepEqual(m.readMru(), ['p1', 'p2']);
  localStorage.setItem('wavwiz.plMru', '{oops'); assert.deepEqual(m.readMru(), [], 'corrupt value is ignored');
  localStorage.setItem('wavwiz.plMru', '"x"'); assert.deepEqual(m.readMru(), []);
  m.recordMru(null); assert.deepEqual(m.readMru(), []);
});

test('pickPlaylist draws New playlist… first, Recent / All playlists, a Find box only on a long list; adding remembers the playlist', async () => {
  installDom();
  globalThis.matchMedia ??= q => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} });
  globalThis.innerWidth = 1000; globalThis.innerHeight = 800;
  globalThis.getComputedStyle = () => ({ getPropertyValue: () => '' });
  const posts = []; let lists = L(12);
  globalThis.fetch = async (url, init) => {
    const u = String(url), m = init?.method || 'GET';
    if (m === 'GET' && u.endsWith('/playlists')) return { ok: true, status: 200, headers: { get: () => 'application/json' }, text: async () => JSON.stringify(lists), json: async () => lists };
    posts.push([u, m, init?.body]); const out = u.endsWith('/playlists') ? { id: 'pNEW', name: 'x' } : { added: 3 };
    return { ok: true, status: 200, headers: { get: () => 'application/json' }, text: async () => JSON.stringify(out), json: async () => out };
  };
  const m = await imp('plmru.js'); m.recordMru('p9'); m.recordMru('p4');
  const ui = await imp('ui.js');
  const picker = await ui.pickPlaylist({ auth: { role: 'admin' } }, ui.refTracks([1, 2, 3]));
  const box = picker.el, kids = [...box.children].filter(c => !c.classList.contains('pl-end'));
  assert.equal(kids[1].textContent, 'New playlist…', 'New playlist… sits right under the title');
  assert.ok(box.querySelector('.pl-find'), 'a 12-playlist list has a Find box');
  const sec = box.querySelectorAll('.pl-sec').map(x => x.textContent); assert.deepEqual(sec, ['Recent', 'All playlists']);
  const names = box.querySelectorAll('.pl-item').map(b => b.querySelector('.grow').textContent);
  assert.deepEqual(names.slice(0, 3), ['List 4', 'List 9', 'List 1'], 'newest recent first, then the rest in order');
  assert.equal(names.length, 12);
  // filtering
  const find = box.querySelector('.pl-find'); find.value = '1'; find.dispatchEvent(ev('input'));
  assert.deepEqual(box.querySelectorAll('.pl-item').map(b => b.querySelector('.grow').textContent), ['List 1', 'List 10', 'List 11', 'List 12']);
  assert.equal(box.querySelectorAll('.pl-sec').length, 0);
  find.value = 'qqq'; find.dispatchEvent(ev('input')); assert.equal(box.querySelectorAll('.pl-item').length, 0); assert.ok(box.querySelector('.pl-none'));
  find.value = '9'; find.dispatchEvent(ev('input'));
  box.querySelector('.pl-item').click(); await new Promise(r => setTimeout(r, 10));
  assert.ok(posts.some(p => p[0].endsWith('/playlists/p9/items')), 'adds to the playlist');
  assert.deepEqual(m.readMru()[0], 'p9'); assert.equal(m.readMru()[1], 'p4');
  picker.close?.();

  // a short list: no Find box; type a name -> creates the playlist and adds in one step
  lists = L(3); posts.length = 0;
  const p2 = await ui.pickPlaylist({ auth: { role: 'admin' } }, ui.refTracks([5]));
  assert.equal(p2.el.querySelector('.pl-find'), null);
  p2.el.querySelector('.pl-newbtn').click();
  const nm = p2.el.querySelector('.pl-new input'); nm.value = '  Fresh mix '; nm.dispatchEvent(ev('keydown', { key: 'Enter' }));
  await new Promise(r => setTimeout(r, 20));
  assert.deepEqual(posts.map(p => [p[0].replace(/^.*\/api\/v1/, ''), p[1]]).filter(p => p[0].includes('playlists')), [['/playlists', 'POST'], ['/playlists/pNEW/items', 'POST']].map(([a, b]) => [a.replace(/^.*(?=\/playlists)/, ''), b]));
  assert.equal(m.readMru()[0], 'pNEW', 'the new playlist is the most recent');
});

test('wiring: every Add to playlist path goes through pickPlaylist (song, album, artist, queue, selection) and the CSS styles the new rows', () => {
  const ui = src('ui.js'), css = readFileSync(join(js, '..', 'app.css'), 'utf8');
  assert.match(ui, /import \{ readMru, recordMru, splitPlaylists, FILTER_AFTER \} from '\.\/plmru\.js'/);
  assert.match(ui, /recordMru\(id\)/);
  for (const f of ['library.js', 'libpremium.js', 'queuemenu.js', 'selbar.js']) assert.match(src(f), /pickPlaylist\(/, f);
  assert.match(css, /\.pldrop \.pl-sec\{/); assert.match(css, /\.pldrop \.pl-find\{/);
});
