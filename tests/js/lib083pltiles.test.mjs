// 0.8.3 t2878u: Playlists Tiles/List is reachable and actually switches the grid,
// including on the phone Library page (html.handset).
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
const sort = readFileSync(join(js, 'libsort.js'), 'utf8');
const imp = f => import(pathToFileURL(join(js, f)).href + '?t=' + Date.now());

test('Playlists Tiles/List follows gridOn on every layout, including the phone', () => {
  assert.match(lib, /if \(k === 'playlists'\) v\.setView\?\.\(gridOn\('playlists'\) \? 'grid' : 'list'\)/);
  assert.doesNotMatch(lib, /!phone && gridOn\('playlists'\)/);
  assert.match(lib, /VIEW_TABS\.includes\(kind\) : GRID_KINDS\.has\(kind\)/);
  assert.doesNotMatch(lib, /canGrid = kind && !phone/);
  assert.match(sort, /VIEW_TABS = \[[^\]]*'playlists'/);
  assert.match(sort, /GRID_KINDS|playlists/); // GRID_KINDS is in library.js
  assert.match(lib, /const GRID_KINDS = new Set\(\[[^\]]*'playlists'/);
});

test('the phone Library playlists adapter forwards setView, chips and counts', () => {
  const wrap = main.slice(main.indexOf('get playlists()'), main.indexOf('get playlists()') + 900);
  assert.match(wrap, /setView: v => view\.setView\(v\)/);
  assert.match(wrap, /counts: \(\) => view\.counts\(\)/);
  assert.match(wrap, /chips: \(\) => view\.chips\(\)/);
  assert.match(main, /if \(k === 'playlists'\) \{ go\('library'\); views\.library\.showTab\('playlists'\); return; \}/);
});

test('phone Playlists tiles are two per row, like albums', () => {
  assert.match(css, /\.view \.phone-library \.tilegrid\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
});

test('setView("grid") renders mosaic tiles and setView("list") restores rows; smart playlists stay a list', async () => {
  const doc = installDom();
  doc.defaultView = globalThis;
  globalThis.matchMedia ??= q => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
  globalThis.requestAnimationFrame ??= f => setTimeout(f, 0);
  globalThis.CustomEvent ??= class { constructor(t, o) { this.type = t; this.detail = o?.detail; } };
  const lists = [
    { id: 1, name: 'Road trip', count: 12, artIds: [11, 12, 13, 14], imported: true, toReview: 2 },
    { id: 2, name: 'Quiet night', count: 4, artIds: [21], imported: false, toReview: 0 },
  ];
  const smart = [{ id: 9, name: 'New this week', count: 8, rules: [] }];
  globalThis.fetch = async url => {
    const u = String(url);
    const body = u.includes('/smart') ? smart : u.includes('/playlists') ? lists : [];
    return { ok: true, status: 200, text: async () => JSON.stringify(body) };
  };
  const { playlistsView } = await imp('playlists.js');
  const v = playlistsView({ auth: { role: 'admin' } }, { deferInitial: true });
  v.setView('grid');
  await v.reload();
  assert.ok(v.el.querySelector('ul.tilegrid.tg-playlists'), 'grid is a playlist tile grid');
  assert.equal(v.el.querySelectorAll('li.tile.pltile').length, 2);
  const tile = v.el.querySelector('li.tile.pltile');
  assert.ok(tile.querySelector('.tileplay'), 'play button');
  assert.ok(tile.querySelector('.tilemore, button.more'), '⋯ menu');
  assert.ok(tile.querySelector('.ap-mos'), 'mosaic art');
  assert.match(tile.textContent, /Imported/);
  assert.match(tile.textContent, /to review/);
  assert.ok(v.el.querySelector('.smart-sec'), 'smart playlists section still renders in tile mode');
  assert.equal(v.el.querySelectorAll('.smart-sec li.tile, .smart-sec .tilegrid').length, 0, 'smart playlists stay a list, not tiles');
  assert.match(v.el.querySelector('.smart-sec').textContent, /New this week/);
  v.setView('list');
  await v.reload();
  assert.ok(v.el.querySelector('ul.list'), 'list view is rows');
  assert.equal(v.el.querySelectorAll('ul.tilegrid.tg-playlists').length, 0);
  assert.ok(v.el.querySelector('.smart-sec'));
});
