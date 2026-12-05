// 0.8.1: drag-to-reorder songs in an opened saved playlist, with auto-scroll and a row menu.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { movePlaylistItems, playlistEdgeScroll, playlistMenuItems, playlistItemRef, moveFor, dropIndex } from '../../src/WavWiz.Server/wwwroot/js/plorder.js';

const here = dirname(fileURLToPath(import.meta.url));
const www = process.env.WW_WWW || join(here, '../../src/WavWiz.Server/wwwroot');
const rd = f => readFileSync(join(www, f), 'utf8');
const songs = ['A', 'B', 'C', 'D', 'E'].map((title, i) => ({ kind: 'track', refId: i + 1, title }));

test('playlist reorder: movePlaylistItems rewrites the list and is a no-op at the same index or off the ends', () => {
  assert.deepEqual(movePlaylistItems(songs, 0, 2).map(s => s.title), ['B', 'C', 'A', 'D', 'E']);
  assert.deepEqual(movePlaylistItems(songs, 4, 0).map(s => s.title), ['E', 'A', 'B', 'C', 'D']);
  assert.equal(movePlaylistItems(songs, 2, 2), songs);
  assert.equal(movePlaylistItems(songs, -1, 0), songs);
  assert.equal(movePlaylistItems(songs, 0, 9), songs);
  const a = [{ id: 1 }, { id: 2 }, { id: 3 }];
  const b = movePlaylistItems(a, 2, 0);
  assert.notEqual(b, a);
  assert.deepEqual(a.map(x => x.id), [1, 2, 3], 'the original array is not mutated');
});

test('playlist reorder: moveFor / dropIndex turn a pointer gap into a server move', () => {
  const rows = [0, 40, 80, 120].map(top => ({ top, bottom: top + 40 }));
  assert.equal(dropIndex(rows, 10), 0);
  assert.equal(dropIndex(rows, 65), 2);
  assert.equal(dropIndex(rows, 400), 4);
  assert.deepEqual(moveFor(0, 3, 4), { from: 0, to: 2 });
  assert.equal(moveFor(0, 1, 4), null, 'dropping on the next gap is a no-op');
  assert.deepEqual(moveFor(3, 0, 4), { from: 3, to: 0 });
});

test('playlist auto-scroll: playlistEdgeScroll ramps toward the edge and is 0 in the middle', () => {
  const mid = playlistEdgeScroll(400, 100, 700);
  const nearTop = playlistEdgeScroll(110, 100, 700);
  const atTop = playlistEdgeScroll(100, 100, 700);
  const nearBot = playlistEdgeScroll(690, 100, 700);
  const atBot = playlistEdgeScroll(700, 100, 700);
  assert.equal(mid, 0);
  assert.ok(nearTop < 0 && atTop < nearTop, 'faster closer to the top');
  assert.ok(nearBot > 0 && atBot > nearBot, 'faster closer to the bottom');
  assert.equal(playlistEdgeScroll(150, 100, 190), 0, 'a short box shrinks the band');
  assert.equal(playlistEdgeScroll(5, 10, 10), 0, 'empty box');
});

test('playlist menu items: Play now / next / queue, moves, Remove, Show in Library; ends disable Move', () => {
  const mid = playlistMenuItems({ i: 2, n: 5, can: true, kind: 'track' });
  const ids = mid.filter(x => !x.sep).map(x => x.id);
  assert.deepEqual(ids, ['play', 'next', 'add', 'up', 'down', 'top', 'bottom', 'remove', 'library']);
  assert.equal(mid.find(x => x.id === 'play').label, 'Play now');
  assert.equal(mid.find(x => x.id === 'next').label, 'Play next');
  assert.equal(mid.find(x => x.id === 'add').label, 'Add to queue');
  assert.equal(mid.find(x => x.id === 'remove').label, 'Remove from playlist');
  assert.equal(mid.find(x => x.id === 'remove').danger, true);
  assert.equal(mid.find(x => x.id === 'library').label, 'Show in Library');
  const top = playlistMenuItems({ i: 0, n: 5, can: true });
  assert.equal(top.find(x => x.id === 'up').disabled, true);
  assert.equal(top.find(x => x.id === 'top').disabled, true);
  assert.equal(top.find(x => x.id === 'down').disabled, false);
  const bot = playlistMenuItems({ i: 4, n: 5, can: true });
  assert.equal(bot.find(x => x.id === 'down').disabled, true);
  assert.equal(bot.find(x => x.id === 'bottom').disabled, true);
  const ro = playlistMenuItems({ i: 1, n: 5, can: false });
  assert.ok(ro.filter(x => x.id && x.id !== 'library').every(x => x.disabled));
  const radio = playlistMenuItems({ i: 0, n: 2, can: true, kind: 'radio' });
  assert.equal(radio.find(x => x.id === 'library').disabled, true);
  assert.deepEqual(playlistItemRef({ kind: 'track', refId: 9 }), { kind: 'tracks', ids: [9] });
  assert.deepEqual(playlistItemRef({ kind: 'radio', refId: 3 }), { kind: 'radio', id: 3 });
});

test('playlist drag is wired on the grip, saves with PUT /playlists/:id/items, and keeps ▲▼', () => {
  const t = rd('js/playlists.js'), o = rd('js/plorder.js'), c = rd('js/ctxmenu.js'), m = rd('js/main.js'), s = rd('app.css');
  assert.match(t, /attachPlaylistReorder/);
  assert.match(t, /class: 'num plgrip'/);
  assert.match(t, /api\(`\/playlists\/\$\{id\}\/items`, \{ method: 'PUT', body: \{ items:/);
  assert.match(t, /'Move up'/);
  assert.match(t, /'Move down'/);
  assert.match(t, /attachCtx\(el/);
  assert.match(t, /playlistMenuItems/);
  assert.match(t, /wavwiz:showInLibrary/);
  assert.doesNotMatch(t, /draggable: canControl\(S\)/);
  assert.match(o, /playlistEdgeScroll/);
  assert.match(o, /preventDefault/);
  assert.match(o, /closest\?\.\('\.plgrip'\)/);
  assert.match(c, /\.plgrip/);
  assert.match(m, /wavwiz:showInLibrary/);
  assert.match(s, /html\.handset \.plpage \.plgrip\{min-width:32px;min-height:44px\}/);
  assert.match(s, /\.plpage \.plgrip\{[^}]*touch-action:none/);
  assert.match(s, /\.pl-ins\{position:fixed/);
  // HWMP-37 one-line rows stay.
  assert.match(s, /\.lib \.plpage \.list \.item\{display:flex;flex-wrap:nowrap/);
  assert.match(s, /\.lib \.plpage \.list \.item \.t \.t1\.ell,/);
});
