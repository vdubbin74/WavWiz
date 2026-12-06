// WavWiz 0.8.2 library batch UI: playlist import helpers, import report groups, smart playlist rules form, ratings wiring (approved mockups Dec 6 2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
globalThis.window = globalThis.window || { addEventListener() {}, dispatchEvent() {} };
globalThis.Element = globalThis.Element || function () {};
const js = process.env.JS_DIR || new URL('../../src/WavWiz.Server/wwwroot/js', import.meta.url).pathname;
const css = () => readFileSync(`${js}/../app.css`, 'utf8'), src = n => readFileSync(`${js}/${n}.js`, 'utf8');
const pi = await import(`${js}/plimport.js`), sp = await import(`${js}/smartpl.js`), rt = await import(`${js}/rating.js`);

test('import: file names, error sheets, why a song needs a look, format pill', () => {
  assert.equal(pi.notPlaylistName('summer-playlist.zip'), true); assert.equal(pi.notPlaylistName('Road Trip.M3U8'), false); assert.equal(pi.notPlaylistName('noext'), false);
  assert.equal(pi.errorKind('That file is empty.'), 'empty'); assert.equal(pi.errorKind('No songs were found in that file.'), 'empty');
  assert.equal(pi.errorKind('Use an M3U, M3U8, PLS, XSPF or CSV file.'), 'unknown'); assert.equal(pi.errorKind('That XSPF file could not be read (it is not valid XML).'), 'xspf');
  assert.equal(pi.errorKind('Cannot reach the WavWiz server.'), null);
  assert.equal(pi.whyLoose({ title: 'Harbor Lights (Live)', artist: 'G', durationMs: 228000 }, { title: 'Harbor Lights', artist: 'G', durationMs: 224000 }), 'Studio version found');
  assert.equal(pi.whyLoose({ title: 'Copper Tide', artist: 'A', durationMs: 242000 }, { title: 'Copper Tide', artist: 'A', durationMs: 240000 }), 'Length differs by 2 s');
  assert.equal(pi.whyLoose({ title: 'Paper Lanterns', durationMs: 321000 }, { title: 'Paper Lanterns', durationMs: 221000 }), 'Length differs by 1:40');
  assert.equal(pi.whyLoose({ title: 'Velvet Loom', artist: 'Alderwick & Wren', durationMs: 192000 }, { title: 'Velvet Loom', artist: 'Alderwick', durationMs: 192000 }), 'Artist name differs');
  assert.deepEqual(pi.fmtInfo({ path: 'D:\\Music\\a.flac', bitrate: 1021, durationMs: 224000 }), { fmt: 'FLAC', lossless: true, line: '1,021 kbps · 3:44' });
  assert.equal(pi.exportUrl(7, 'csv'), '/api/v1/playlists/7/export?format=csv'); assert.equal(pi.exportUrl(7, 'x'), '/api/v1/playlists/7/export?format=m3u8');
});

test('import report: groups keep reviewed rows under Needs a look; Accept all counts only waiting suggestions', () => {
  const g = pi.reportGroups({ items: [{ status: 'matched' }, { status: 'radio' }, { status: 'loose', suggested: { id: 1 } }, { status: 'loose', suggested: null }, { status: 'accepted' }, { status: 'skipped' }, { status: 'missing' }] });
  assert.equal(g.matched.length, 2); assert.equal(g.needs.length, 4); assert.equal(g.missing.length, 1); assert.equal(g.pending, 1); assert.equal(g.waiting, 2);
  const s = src('plimport');
  assert.match(s, /Matched songs are saved in the playlist\. Re-open this report any time from the playlist’s ⋯ menu\./); assert.doesNotMatch(s, /raport/i);
  for (const t of ['Pick another match', 'Use this one', 'LOOKING FOR · LINE ', 'CLOSEST MATCHES', 'Accept all (', 'Export CSV', 'Choose another file', 'Drop a playlist to import', 'Re-open import report', 'Export as M3U8', 'Export as CSV']) assert.ok(s.includes(t), t);
  assert.deepEqual(pi.playlistMenuItems({ id: 1, count: 3, imported: true }, true).map(x => x.id || '-'), ['play', 'shuffle', '-', 'report', 'm3u8', 'csv', '-', 'rename', 'delete']);
  assert.ok(!pi.playlistMenuItems({ id: 1, count: 3, imported: false }, true).some(x => x.id === 'report'), 'no report item on a playlist that was not imported');
});

test('playlists list: Open became the ⋯ menu, row tap opens, pills, Import button + hint (drop sentence hidden on a phone)', () => {
  const s = src('playlists');
  assert.doesNotMatch(s, /'Open'\)/); assert.match(s, /openPlaylistMenu\(S, p, more, drawList\)/); assert.match(s, /pill\('Imported', 'accent'\)/); assert.match(s, /to review`, 'warn'\)/);
  assert.match(s, /'Import…'/); assert.match(s, /attachDropImport\(/);
  assert.match(css(), /html\.handset \.lb-hint-drop\{display:none\}/);
});

test('smart playlists: fields, presets (Rediscover = 4+ stars, not played in 6 months), any/all, limit + sort round trip, no rule cap', () => {
  assert.deepEqual(sp.FIELDS.map(f => f[1]), ['Artist', 'Album artist', 'Album', 'Genre', 'Year / decade', 'Rating', 'Favorite', 'Play count', 'Last played', 'Date added', 'Length', 'Format', 'Folder']);
  assert.deepEqual(sp.PRESETS.map(p => p.name), ['Recently added', 'Most played', 'Never played', 'Favorites', 'Rediscover']);
  const red = sp.PRESETS[4].rules; assert.deepEqual(red.items, [{ field: 'rating', op: 'atleast', value: '4' }, { field: 'lastplayed', op: 'notinlast', value: '180' }]);
  const st = sp.formFromRules(red); st.match = 'any'; for (let i = 0; i < 12; i++) st.items.push(sp.newRule('genre'));
  const r = sp.rulesFromForm(st); assert.equal(r.match, 'any'); assert.equal(r.items.length, 14); assert.equal(r.limit, 100); assert.equal(r.sort, 'random');
  st.limited = false; assert.deepEqual([sp.rulesFromForm(st).limit, sp.rulesFromForm(st).sort], [null, null]);
  assert.equal(sp.valueKind('rating', 'atleast'), 'stars'); assert.equal(sp.valueKind('rating', 'unrated'), 'none'); assert.equal(sp.valueKind('year', 'between'), 'range'); assert.equal(sp.valueKind('lastplayed', 'never'), 'none');
  assert.equal(sp.ruleSummary(red), 'Rating at least 4★ • Last played not in the last 180 days • 100 songs, random pick');
  assert.equal(sp.ruleSummary({ match: 'any', items: [{ field: 'favorite', op: 'is' }, { field: 'genre', op: 'contains', value: 'Jazz' }] }), 'Favorite or Genre contains Jazz');
  assert.equal(sp.ruleSummary({ genre: 'Rock', genreMatch: 'equals', yearMin: 1990, yearMax: 1999 }), 'Genre is Rock • 1990-1999', '0.8.1 summary still works');
  assert.equal(sp.ago(null), 'Never played'); assert.equal(sp.ago(new Date(Date.now() - 212 * 86400000).toISOString()), '212 days ago');
  assert.doesNotMatch(src('smartpl'), /up to 5/);
});

test('ratings: one shared map, chips on library rows, Rate row in menus, phone Now Playing uses the chip + popover (05c), bar stars after the heart', () => {
  assert.equal(rt.getRating(5), 0); assert.equal(rt.starsLabel(4), '4 of 5 stars'); assert.equal(rt.starsLabel(0), 'Not rated');
  assert.match(src('library'), /heartBtn\(S, 'track', t\.id, t\.title\), Number\.isInteger\(t\.id\) \? rateChip\(t\.id\) : null, h\('span', \{ class: 'dur' \}/);
  const ui = src('ui'); assert.match(ui, /\{ id: '__rate', label: 'Rate' \}/); assert.match(ui, /Clear rating/); assert.match(ui, /class: 'lb-rate-sheet'/);
  const now = src('now'); assert.match(now, /rateChipButton\(S, rateId\)/); assert.match(now, /sHeart, sRate, sShuffle/); assert.doesNotMatch(now, /lb-npstars/, 'no big star row on the phone (05 was not picked)');
  assert.match(src('main'), /m\.type === 'ratings'/); assert.match(src('main'), /m\.type === 'playlists'/);
  assert.match(src('songsheet'), /if \(top\) list\.append\(top\);/);
});

test('library batch CSS: phone rules on html.handset (no width media queries), narrow dialogs by container, light-scheme colors', () => {
  const c = css(), b = c.slice(c.indexOf('/* ===== 0.8.2 library batch'), c.indexOf('/* 0.8.1 ONE SHARED BUTTON STYLE') > c.indexOf('/* ===== 0.8.2 library batch') ? c.indexOf('/* 0.8.1 ONE SHARED BUTTON STYLE') : undefined);
  assert.ok(b.length > 2000); assert.doesNotMatch(b.slice(0, b.indexOf('/* 0.8.1') > 0 ? b.indexOf('/* 0.8.1') : b.length), /@media \((max|min)-width/);
  assert.match(b, /html\.handset \.lb-row\{grid-template-columns:minmax\(0,1fr\)/); assert.match(b, /@container lbd \(max-width:760px\)/);
  assert.match(b, /:root\[data-scheme=light\]\{--lb-ok:/);
});
