// 0.8.2: adding a Radio station never turns its heart on (Find stations Save / Play, + Add station by URL, podcast episode, playlist import).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '../../src/WavWiz.Server');
const www = process.env.WW_WWW || join(root, 'wwwroot');
const rd = f => readFileSync(join(root, f), 'utf8');
const wd = f => readFileSync(join(www, f), 'utf8');

test('server: every radio_station INSERT leaves favorite off unless the client sent favorite:true on the plain add', () => {
  const finder = rd('Features/RadioFinderService.cs');
  const ins = finder.match(/INSERT INTO radio_station\([^)]*\) VALUES\(([^)]*)\)/);
  assert.ok(ins, 'finder save INSERT');
  assert.match(ins[1], /\$g,0,\$l/, 'Find stations Save/Play inserts favorite = 0');
  assert.doesNotMatch(finder, /INSERT INTO radio_station[^"]*VALUES\([^)]*,1,/);
  // plain add (+ Add station / podcast episode): favorite only when the body says so, and no client sends it
  assert.match(rd('Api/PlaybackApi.cs'), /\("\$f", b\.Bool\("favorite"\) == true \? 1 : 0\)/);
  // playlist import: column default (0)
  assert.match(rd('Library/PlaylistImportService.cs'), /INSERT INTO radio_station\(name,url\) VALUES/);
  assert.match(rd('Db.cs'), /favorite INTEGER NOT NULL DEFAULT 0/);
});

test('server: an already-saved station is returned untouched (its heart is never changed by Save / Play)', () => {
  const f = rd('Features/RadioFinderService.cs'), body = f.slice(f.indexOf('public long SaveToLibrary'), f.indexOf('public object Podcasts'));
  assert.doesNotMatch(body.slice(0, body.indexOf('return _db.Insert')), /SET favorite/);
});

test('client: no add path sends favorite: true; the heart stays the PUT /radio/{id} toggle', () => {
  for (const f of ['radiotab.js', 'radiofinder.js', 'radiostation.js']) assert.doesNotMatch(wd('js/' + f), /favorite:\s*true/, f);
  assert.match(wd('js/radiostation.js'), /act\(`\/radio\/\$\{r\.id\}`, \{ favorite: !r\.favorite \}, 'PUT'\)/);
  assert.match(wd('js/radiotab.js'), /api\('\/radio', \{ method: 'POST', body: \{ name: stationNameFromUrl\(u\), url: u \} \}\)/);
  assert.match(wd('js/radiofinder.js'), /body: \{ name: e\.title, url: e\.url, genre: 'podcast' \}/);
});
