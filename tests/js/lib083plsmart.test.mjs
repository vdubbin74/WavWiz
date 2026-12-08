// 0.8.3 t2879u: Smart playlists are a header selection chip, with Tiles/List,
// not a section under the regular Playlists list.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { installDom } from './minidom.mjs';

const js = process.env.JS_DIR || new URL('../../src/WavWiz.Server/wwwroot/js', import.meta.url).pathname;
const css = readFileSync(join(js, '..', 'app.css'), 'utf8');
const lib = readFileSync(join(js, 'library.js'), 'utf8');
const main = readFileSync(join(js, 'main.js'), 'utf8');
const playlists = readFileSync(join(js, 'playlists.js'), 'utf8');
const premium = readFileSync(join(js, 'libpremium.js'), 'utf8');
const imp = f => import(pathToFileURL(join(js, f)).href + '?t=' + Date.now());

test('Playlists header has Playlists / Smart chips and a + New ▾ menu, not separate Save / Import chips', () => {
  assert.match(playlists, /'data-plkind': k/);
  assert.match(playlists, /tab\('playlists', 'Playlists'\)/);
  assert.match(playlists, /tab\('smart', 'Smart'\)/);
  assert.match(playlists, /'\+ New ▾'/);
  assert.match(playlists, /openNewMenu/);
  assert.match(playlists, /New smart playlist…/);
  assert.match(playlists, /Save queue/);
  assert.match(playlists, /Import…/);
  assert.doesNotMatch(playlists, /class: 'librad-chip libpl-save'/);
  assert.doesNotMatch(playlists, /smartSection/);
  // 0.8.3: + New ▾ is the app's standard menu (openCtx rows; phone = action sheet), not a stack of buttons in a popover
  assert.match(playlists, /openCtx\(r\.left, r\.bottom \+ 2, items\.map/);
  assert.match(playlists, /if \(onPhone\(\)\) return openSongSheet\(\{ item: \{ title: 'New' \}/);
  assert.doesNotMatch(playlists, /class: 'plnew-menu'/);
  assert.match(css, /\.tg-playlists \.tilebadge\.smart/);
});

test('the selected chip is remembered and the phone adapter forwards setKind', () => {
  assert.match(playlists, /export const LIB_PLKIND_KEY = 'wavwiz\.libPlKind'/);
  assert.match(playlists, /setKind, kind: \(\) => kind/);
  const wrap = main.slice(main.indexOf('get playlists()'), main.indexOf('get playlists()') + 1100);
  assert.match(wrap, /setKind: k => view\.setKind\(k\)/);
  assert.match(wrap, /kind: \(\) => view\.kind\(\)/);
  assert.match(lib, /searchPlaceholder = \(source, plKind\)/);
  assert.match(lib, /Search smart playlists…/);
  assert.match(lib, /unit = smart \? 'smart playlist' : 'playlist'/);
});

test('Home See all on Your smart playlists opens Playlists > Smart; spring-load lands on regular Playlists', () => {
  assert.match(premium, /openPlaylists\?\.\(\{ smart: true \}\)/);
  assert.match(lib, /openPlaylists: opts => \{ extras\.playlists\?\.setKind\?\.\(opts\?\.smart \? 'smart' : 'playlists'\)/);
  assert.match(lib, /land on regular Playlists/);
  assert.match(lib, /extras\.playlists\?\.setKind\?\.\('playlists'\)/);
});

test('setKind("smart") draws smart tiles (badge, play, ⋯, no drop), list restores rows, regular view has no Smart section', async () => {
  const store = { _s: {}, getItem(k) { return this._s[k] ?? null; }, setItem(k, v) { this._s[k] = String(v); } };
  installDom();
  globalThis.localStorage = store;   // after installDom — minidom also installs a localStorage
  globalThis.matchMedia ??= q => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
  globalThis.requestAnimationFrame ??= f => setTimeout(f, 0);
  globalThis.CustomEvent ??= class { constructor(t, o) { this.type = t; this.detail = o?.detail; } };
  const lists = [{ id: 1, name: 'Road trip', count: 12, artIds: [11, 12, 13, 14], imported: true, toReview: 2 }];
  const smart = [{ id: 9, name: 'New this week', count: 8, rules: { items: [{ field: 'genre', op: 'contains', value: 'rock' }] } }];
  globalThis.fetch = async url => {
    const u = String(url);
    const body = u.includes('/smart') && !u.includes('/playlists') ? (u.endsWith('/smart') || u.includes('/smart?') || /\/smart$/.test(u.split('?')[0]) || u.includes('/api/v1/smart') ? smart : smart)
      : u.includes('/playlists') ? lists : [];
    // /smart vs /playlists
    const data = u.includes('/api/v1/smart') ? smart : u.includes('/playlists') ? lists : [];
    return { ok: true, status: 200, text: async () => JSON.stringify(data) };
  };
  const { playlistsView, loadPlKind, LIB_PLKIND_KEY } = await imp('playlists.js');
  const v = playlistsView({ auth: { role: 'admin' } }, { deferInitial: true });
  v.setView('grid');
  await v.reload();
  assert.equal(v.kind(), 'playlists');
  assert.ok(v.el.querySelector('ul.tilegrid.tg-playlists'));
  assert.equal(v.el.querySelectorAll('.smart-sec, .plsmart-tile').length, 0, 'regular view has no Smart section');
  assert.equal(v.counts().kind, 'playlists');
  const row = v.chips();
  assert.equal(row.querySelector('[data-plkind="playlists"]').classList.contains('on'), true);
  assert.equal(row.querySelector('[data-plkind="smart"]').classList.contains('on'), false);
  assert.match(row.textContent, /\+ New/);
  assert.doesNotMatch(row.textContent, /Save queue|Import/);

  v.setKind('smart');
  v.setView('grid');
  await v.reload();
  assert.equal(v.kind(), 'smart');
  assert.equal(loadPlKind(store), 'smart');
  assert.equal(store.getItem(LIB_PLKIND_KEY), 'smart');
  assert.ok(v.el.querySelector('ul.tilegrid.tg-playlists'));
  assert.equal(v.el.querySelectorAll('li.plsmart-tile').length, 1);
  const tile = v.el.querySelector('li.plsmart-tile');
  assert.ok(tile.querySelector('.tileplay'));
  assert.ok(tile.querySelector('.tilemore, button.more'));
  assert.ok(tile.querySelector('.tilebadge.smart'));
  assert.match(tile.textContent, /New this week/);
  assert.equal(tile.getAttribute('data-pdrop'), null, 'smart tiles are not drop targets');
  assert.equal(v.counts().kind, 'smart');
  assert.equal(v.counts().all, 1);
  const chips2 = v.chips();
  assert.equal(chips2.querySelector('[data-plkind="smart"]').classList.contains('on'), true);
  assert.equal(chips2.querySelector('[data-plkind="playlists"]').classList.contains('on'), false);

  v.setView('list');
  await v.reload();
  assert.ok(v.el.querySelector('ul.list'));
  assert.equal(v.el.querySelectorAll('ul.tilegrid').length, 0);
  assert.match(v.el.querySelector('.qsrcpill.smart').textContent, /Smart/);
  assert.match(v.el.textContent, /New this week/);
});
