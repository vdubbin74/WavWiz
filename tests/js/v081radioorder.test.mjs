// 0.8.1 t2732u: My stations can be reordered; the order is stored on the server and is the same on every client.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { moveStation, moveStationTo, moveForDrop, applyRadioOrder, sortStationIds, sortStations, isRadioFlipSort, gridDropIndex, stationMoveItems } from '../../src/WavWiz.Server/wwwroot/js/radorder.js';
const here = dirname(fileURLToPath(import.meta.url));
const www = process.env.WW_WWW || join(here, '../../src/WavWiz.Server/wwwroot');
const rd = f => readFileSync(join(www, f), 'utf8');
const js = f => rd('js/' + f), css = () => rd('app.css');
const stations = [
  { id: 1, name: 'Zebra FM', favorite: false },
  { id: 2, name: 'Alpha FM', favorite: true },
  { id: 3, name: 'Mid FM', favorite: false },
];

test('t2732u: move up / down / top / bottom and a drag drop rewrite the id list', () => {
  const ids = [1, 2, 3];
  assert.deepEqual(moveStation(ids, 2, 'up'), [1, 3, 2]);
  assert.deepEqual(moveStation(ids, 0, 'up'), ids, 'already at the top is a no-op (same array)');
  assert.deepEqual(moveStation(ids, 0, 'bottom'), [2, 3, 1]);
  assert.deepEqual(moveStation(ids, 2, 'top'), [3, 1, 2]);
  assert.deepEqual(moveStationTo(ids, 0, 2), [2, 3, 1]);
  assert.equal(moveForDrop(0, 1, 3), null, 'dropping on the next gap is a no-op');
  assert.deepEqual(moveForDrop(0, 3, 3), { from: 0, to: 2 });
});

test('t2732u: a saved order is applied, unknown ids are ignored, new stations stay at the end', () => {
  assert.deepEqual(applyRadioOrder(stations, [3, 1]).map(r => r.id), [3, 1, 2]);
  assert.deepEqual(applyRadioOrder(stations, []).map(r => r.name), ['Zebra FM', 'Alpha FM', 'Mid FM'], 'empty list keeps the incoming order');
  assert.deepEqual(sortStationIds(stations, 'az'), [2, 3, 1]);
  assert.deepEqual(sortStationIds(stations, 'recent'), [3, 2, 1]);
  assert.deepEqual(sortStationIds(stations, 'favorites'), [2, 3, 1]);
});

test('t2732u: move menu items match the F203 queue labels and disable at the ends or while a search is on', () => {
  const mid = stationMoveItems(1, 3);
  assert.deepEqual(mid.map(x => x.id), ['up', 'down', 'top', 'bottom']);
  assert.equal(mid.filter(x => x.disabled).length, 0);
  assert.equal(stationMoveItems(0, 3).find(x => x.id === 'up').disabled, true);
  assert.equal(stationMoveItems(2, 3).find(x => x.id === 'bottom').disabled, true);
  const f = stationMoveItems(1, 3, { filtered: true });
  assert.ok(f.every(x => x.disabled));
  assert.equal(f[0].hint, 'Clear the search to reorder.');
});

test('t2732u: grid drop index — left of a tile inserts before, past the last in a row inserts after', () => {
  const row = (i, x) => ({ left: x, right: x + 100, top: 0, bottom: 80 });
  const boxes = [row(0, 0), row(1, 110), row(2, 220)];
  assert.equal(gridDropIndex(boxes, 20, 40), 0);
  assert.equal(gridDropIndex(boxes, 170, 40), 2);          // right half of the middle tile
  assert.equal(gridDropIndex(boxes, 280, 40), 3);          // past the last tile
  assert.equal(gridDropIndex(boxes, 50, 120), 3);          // below the row
});

test('t2732u: desktop has a drag handle; phone (html.handset) and TV hide it; every surface gets the move menu; order is PUT /radio/order', () => {
  const t = js('radiotab.js'), r = js('radiostation.js'), o = js('radorder.js'), m = js('main.js'), s = css(), api = readFileSync(join(here, '../../src/WavWiz.Server/Api/PlaybackApi.cs'), 'utf8');
  assert.match(r, /radGrip/);
  assert.match(o, /Move up/);
  assert.match(o, /Move to bottom/);
  assert.match(r, /stationMoveItems\(index, count/);
  assert.match(t, /api\('\/radio\/order', \{ method: 'PUT', body: \{ order: ids \} \}/);
  assert.match(t, /handlesOk/);
  assert.match(t, /contains\('handset'\)/);
  assert.match(t, /contains\('tv'\)/);
  assert.doesNotMatch(t, /openSort|radsort/);
  assert.match(t, /adoptMyOrder/);
  assert.match(t, /sortStations/);
  assert.match(t, /attachStationReorder/);
  assert.match(t, /wavwiz:radio/);
  assert.match(m, /m\.type === 'radio'/);
  assert.match(s, /html\.handset \.radiotab2 \.radgrip,html\.tv \.radiotab2 \.radgrip\{display:none\}/);
  assert.match(s, /\.radgrip\{/);
  assert.match(api, /MapPut\("\/radio\/order"/);
  assert.match(api, /MapGet\("\/radio\/order"/);
  assert.match(api, /RadioOrder\.Save/);
  assert.match(api, /Req\(Role\.Control\)/);
});

test('t2733u: large tiles use the same saved order; the whole desktop tile is the grab (no art overlay handle); list rows keep a grip; Move menu stays', () => {
  const t = js('radiotab.js'), r = js('radiostation.js'), s = css();
  const tile = r.slice(r.indexOf('export function savedStationTile('), r.indexOf('export function savedStationRow('));
  const row = r.slice(r.indexOf('export function savedStationRow('));
  assert.doesNotMatch(tile, /radGrip\(r\)/, 'saved tiles have no ⋮⋮ handle on the art');
  assert.match(row, /r\._grip \? radGrip\(r\)/, 'list rows keep a plain row grip');
  assert.match(tile, /data-station': String\(r\.id\)/);
  assert.match(tile, /data-i': r\._i/);
  assert.match(t, /grid \? savedStationTile\(rec, playing, opts\) : savedStationRow\(rec, playing, opts\)/, 'tiles and rows share the same ordered records');
  assert.match(t, /tilegrid tg-radio/);
  assert.match(t, /gridDropIndex/);
  assert.match(t, /ev\.target\.closest\('\.radtile\[data-station\]'\)/, 'reorder drag starts from the tile');
  assert.match(t, /ev\.target\.closest\('\.radgrip'\)/, 'list reorder still starts from the grip');
  assert.match(r, /attachCtx\(el, \(\) => stationMenuItems\(r,/);
  assert.match(r, /tileReorder/);
  assert.match(s, /\.radiotab2 \.rad-ord \.tile\.radtile\{cursor:grab/);
  assert.doesNotMatch(s, /\.radiotab2 \.tile \.radgrip\{[^}]*position:absolute/);
  assert.match(s, /html\.handset \.radiotab2 \.radgrip,html\.tv \.radiotab2 \.radgrip\{display:none\}/);
  assert.match(s, /html\.handset \.radiotab2 \.tilegrid\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
});

test('HWMP-23: Radio sort options live in the Library dropdown; My stations has no Sort button', () => {
  const t = js('radiotab.js'), l = js('libsort.js'), o = js('radorder.js'), lib = js('library.js'), s = css();
  assert.match(l, /radio: \[\['custom', 'My order'\], \['name', 'Name'\], \['recent', 'Recently added'\], \['favorites', 'Favorites first'\]\]/);
  assert.match(l, /radio: 'custom'/);
  assert.match(o, /export function sortStations/);
  assert.match(o, /export const isRadioFlipSort = key => key && key !== 'custom'/);
  assert.doesNotMatch(t, /openSort|Sort stations|btn sm quiet radsort/);
  assert.match(t, /adoptMyOrder/);
  assert.match(t, /rad-libsort/);
  assert.match(t, /RADIO_SORTS/);
  assert.match(lib, /canFlip = sk !== 'radio' \|\| \(P\.sort\[sk\] && P\.sort\[sk\] !== 'custom'\)/);
  assert.match(lib, /phone && st\.source === 'playlists'/);
  assert.doesNotMatch(lib, /phone && \(st\.source === 'radio' \|\| st\.source === 'playlists'\)/);
  assert.match(s, /html\.handset \.radiotab2 \.radsaved-acts,html\.tv \.radiotab2 \.radsaved-acts\{display:flex\}/);
});

test('HWMP-23: sortStations keeps a custom (saved) order and can display Name / Recent / Favorites, with flip', () => {
  const custom = [{ id: 3, name: 'Mid FM', favorite: false }, { id: 1, name: 'Zebra FM', favorite: false }, { id: 2, name: 'Alpha FM', favorite: true }];
  assert.deepEqual(sortStations(custom, 'custom').map(r => r.id), [3, 1, 2]);
  assert.deepEqual(sortStations(custom, 'custom', true).map(r => r.id), [3, 1, 2], 'My order ignores flip');
  assert.deepEqual(sortStations(custom, 'name').map(r => r.id), [2, 3, 1]);
  assert.deepEqual(sortStations(custom, 'name', true).map(r => r.id), [1, 3, 2]);
  assert.deepEqual(sortStations(custom, 'recent').map(r => r.id), [3, 2, 1], 'recent is newest / highest id first');
  assert.deepEqual(sortStations(custom, 'favorites').map(r => r.id), [2, 3, 1]);
  assert.equal(isRadioFlipSort('custom'), false);
  assert.equal(isRadioFlipSort('name'), true);
});
