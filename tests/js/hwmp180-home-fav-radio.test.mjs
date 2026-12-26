// HWMP-180 (Trevor, Dec 24 2026): Home "Recent radio stations" shelf (saved stations, recently played first; not favorites).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { recentStations, HOME_MAX } from '../../src/WavWiz.Server/wwwroot/premium/homerows.js';

const prem = path.resolve('src/WavWiz.Server/wwwroot/premium');
const app = fs.readFileSync(path.join(prem, 'app.js'), 'utf8');
const css = fs.readFileSync(path.join(prem, 'premium.css'), 'utf8');

test('recent stations: all saved stations, most recently played first, ties by play count, never played last in library order', () => {
  const list = [
    { id: 1, favorite: true, lastPlayedAt: null, playCount: 0 },
    { id: 2, favorite: false, lastPlayedAt: '2026-12-24T20:00:00.0000000+00:00', playCount: 1 },
    { id: 3, favorite: false, lastPlayedAt: '2026-12-24T23:30:00.0000000+00:00', playCount: 2 },
    { id: 4, favorite: true },
    { id: 5, favorite: false, lastPlayedAt: '2026-12-24T20:00:00.0000000+00:00', playCount: 7 },
    { id: 6, favorite: false, lastPlayedAt: '2026-12-23T10:00:00.0000000+00:00', playCount: 40 },
    null, { favorite: true },
  ];
  assert.deepEqual(recentStations(list).map(r => r.id), [3, 5, 2, 6, 1, 4]);
  assert.deepEqual(recentStations(null), []);
  assert.deepEqual(recentStations(undefined), []);
  // nothing played yet: Radio library order, favorites flag ignored
  assert.deepEqual(recentStations([{ id: 8 }, { id: 2, favorite: true }, { id: 5 }]).map(r => r.id), [8, 2, 5]);
  const many = Array.from({ length: 50 }, (_, i) => ({ id: i + 1 }));
  assert.equal(recentStations(many).length, HOME_MAX);
});

test('shelf sits right after Favorites, titled "Recent radio stations", hidden when empty, with See all', () => {
  const i = app.indexOf("hShelf('favorites', 'Favorites'");
  const j = app.indexOf("(rst.length ? hShelf('recentradio', 'Recent radio stations', 'Your saved stations, recently played first', rst.map(hRadioCard), true) : '')");
  const k = app.indexOf("(gen.length ? hShelf('genres'");
  assert.ok(i > 0 && j > i && k > j, 'Favorites -> Recent radio stations -> Genres');
  assert.match(app, /pls = playlistCards\(S\.playlists\), rst = recentStations\(S\.radio\)/);
  assert.match(app, /if \(id === 'recentradio'\) \{ S\.libTab = 'radio'; go\('library'\); return; \}/);
  assert.ok(!/Favorite radio|favradio|favoriteStations/.test(app));
});

test('station tiles use the Radio library logo/placeholder and the same playradio action', () => {
  const f = app.slice(app.indexOf('function hRadioCard(r)'), app.indexOf('function hNewRows()'));
  assert.match(f, /data-act="playradio" data-id="' \+ r\.id/);
  assert.match(f, /stLogo\(r\)/);
  assert.match(f, /initials\(r\.name\)/);
  assert.match(f, /grad\(i\)/);
  assert.ok(!/draggable/.test(f));
  assert.match(app, /case 'playradio': return act\(zp\('\/stream\/play'\), \{ kind: 'radio', id: \+id \}\);/);
  assert.match(css, /html\.pm \.hc\.hstn \.art\{[^}]*background-image:var\(--stg\)!important/);
});

test('directory Play still plays an unsaved station by URL and never saves it', () => {
  const f = app.slice(app.indexOf('async function radioSaveFound('), app.indexOf('async function radioFind('));
  assert.match(f, /kind: 'url', url: s\.url/);
  assert.match(f, /kind: 'radio', id: have\.id/);
  const play = f.slice(f.indexOf('if (play) {'), f.indexOf('if (!have) await api'));
  assert.ok(!/finder\/save/.test(play), 'Play branch does not save');
});
