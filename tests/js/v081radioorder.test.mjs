// 0.8.1 t2732u: My stations can be reordered; the order is stored on the server and is the same on every client.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { moveStation, moveStationTo, moveForDrop, applyRadioOrder, sortStationIds, sortStations, isRadioFlipSort, gridDropIndex, dropLineRect, stationMoveItems } from '../../src/WavWiz.Server/wwwroot/js/radorder.js';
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
  assert.match(t, /pointerDropTarget/, 'the My stations list is a drop target, so a tile drag can reorder or go to the Queue');
  assert.match(t, /dropLineRect/);
  assert.match(t, /ev\.target\.closest\('\.radgrip'\)/, 'list reorder still starts from the grip');
  assert.match(r, /attachCtx\(el, \(\) => stationMenuItems\(r,/);
  assert.doesNotMatch(r, /tileReorder/, 'saved tiles keep the library drag payload (Queue / zone drops)');
  assert.match(r, /if \(can && ref\) wireStationDrag\(el, ref, r\.name || 'Station'\)/);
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
  assert.doesNotMatch(t, /rad-libsort|rad-libflip|setRadioSort|toggleRadioFlip/);
  assert.match(lib, /canFlip = sk !== 'radio' \|\| \(P\.sort\[sk\] && P\.sort\[sk\] !== 'custom'\)/);
  assert.match(lib, /if \(st\.source === 'inputs'\) \{ tools\.replaceChildren\(\); return; \}/);
  assert.doesNotMatch(lib, /phone && \(st\.source === 'radio' \|\| st\.source === 'playlists'\)/);
  assert.doesNotMatch(s, /html\.handset \.radiotab2 \.radsaved-acts,html\.tv \.radiotab2 \.radsaved-acts\{display:flex\}/);
  assert.match(s, /\.radiotab2 \.radsaved-acts\{display:none\}/);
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

test('HWMP-23: a tile drag reorders in any sort, shows a vertical or horizontal line, and still drops on the Queue', () => {
  const t = js('radiotab.js'), r = js('radiostation.js'), s = css();
  assert.match(r, /if \(can && ref\) wireStationDrag\(el, ref, r\.name || 'Station'\)/, 'saved tiles are library drag sources again');
  assert.match(r, /effectAllowed = 'copyMove'/);
  assert.match(r, /im\.draggable = false/, 'station art is not a native image drag');
  assert.match(t, /pointerDropTarget\(list/);
  assert.match(t, /acceptRef\(p\?\.ref\)/);
  assert.match(t, /dropEffect = 'move'/);
  assert.match(t, /canReorder/);
  assert.match(t, /adoptMyOrder/);
  assert.match(t, /const allIds = \(\) => viewRows\(\)\.map\(r => r\.id\)/, 'a drag uses the visible sort as the starting order');
  assert.match(t, /p\.sort = \{ \.\.\.p\.sort, radio: 'custom' \}/);
  assert.match(s, /\.rad-ins\.vert\{width:3px/);
  assert.match(s, /-webkit-user-drag:none/);
  assert.doesNotMatch(s, /\.radiotab2 \.tile \.radgrip\{[^}]*position:absolute/);
});

test('HWMP-23: dropLineRect is a vertical accent between tiles in a grid row, and a horizontal line in a list', () => {
  const row = (x, y = 0) => ({ left: x, right: x + 100, top: y, bottom: y + 80 });
  const boxes = [row(0), row(110), row(220)];
  const a = dropLineRect(boxes, 0, { grid: true });
  assert.equal(a.vertical, true);
  assert.equal(a.left, 0);
  assert.equal(a.top, 0);
  assert.equal(a.height, 80);
  assert.equal(a.width, 3);
  const mid = dropLineRect(boxes, 1, { grid: true });
  assert.equal(mid.vertical, true);
  assert.equal(mid.left, 105, 'centered in the gap between tile 0 and tile 1');
  assert.equal(mid.height, 80);
  const end = dropLineRect(boxes, 3, { grid: true });
  assert.equal(end.vertical, true);
  assert.equal(end.left, 320, 'after the last tile in the row');
  const list = dropLineRect(boxes, 1, { grid: false, list: { left: 0, width: 400, top: 0, bottom: 80 } });
  assert.equal(list.vertical, false);
  assert.equal(list.top, 0, 'horizontal line at the top of the target row');
  assert.equal(list.left, 0);
  assert.equal(list.width, 400);
  assert.equal(list.height, 3);
  const after = dropLineRect(boxes, 3, { grid: false });
  assert.equal(after.vertical, false);
  assert.equal(after.top, 80, 'below the last row');
  // wrap: same insertion index, pointer y picks end of previous row or start of next
  const wrap = [row(0, 0), row(110, 0), row(220, 0), row(0, 100), row(110, 100)];
  const atEnd = dropLineRect(wrap, 3, { grid: true, y: 40 });
  assert.equal(atEnd.left, 320);
  assert.equal(atEnd.top, 0);
  const atStart = dropLineRect(wrap, 3, { grid: true, y: 120 });
  assert.equal(atStart.left, 0);
  assert.equal(atStart.top, 100);
  assert.equal(dropLineRect([], 0), null);
});

test('HWMP-23: a drag in Name order seeds My order from the visible list, then applies the drop', () => {
  const visible = sortStations(stations, 'name').map(r => r.id); // Alpha, Mid, Zebra = 2, 3, 1
  assert.deepEqual(visible, [2, 3, 1]);
  // drop Zebra (index 2) before Alpha (gap 0) → Zebra, Alpha, Mid
  const mv = moveForDrop(2, 0, visible.length);
  assert.deepEqual(mv, { from: 2, to: 0 });
  assert.deepEqual(moveStationTo(visible, mv.from, mv.to), [1, 2, 3]);
  // dropping on the same gap is a no-op, so My order is not rewritten for a cancelled hover
  assert.equal(moveForDrop(0, 1, 3), null);
});
