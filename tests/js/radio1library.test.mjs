// RADIO-1 (Nov 9 2026): Radio Library layout - My stations first (Library tiles/list), quiet collapsed Add station / Add podcast,
// full-width finder with Genre + Country pickers (server /radio/finder/tags + /countries), empty state, themed remove ✕.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
const www = process.env.WW_WWW || join(here, '../../src/WavWiz.Server/wwwroot');
const js = rel => readFileSync(join(www, 'js', rel), 'utf8');
const css = () => readFileSync(join(www, 'app.css'), 'utf8');

test('RADIO-1 My stations section comes before the finder and keeps Library tiles/list', () => {
  const t = js('radiotab.js');
  assert.match(t, /'radcol radsaved'[\s\S]*findSec/, 'saved stations first in the page');
  assert.match(t, /tilegrid tg-radio' : 'list'/);
  assert.match(t, /savedStationTile/);
  assert.match(js('radiostation.js'), /savedStationTile|stationArt/);
});

test('RADIO-1 / 0.8.3: + Add lives on the header chip row; Find stations form and bottom add toggles are gone', () => {
  const t = js('radiotab.js'), f = js('radiofinder.js');
  assert.match(t, /class: 'tabs librad-chips'/);
  assert.match(t, /'\+ Add'/);
  assert.match(t, /Stream URL or podcast RSS/);
  assert.doesNotMatch(t, /data-radadd/);
  assert.doesNotMatch(t, /toggle\('station', 'Add station'\)/);
  assert.doesNotMatch(f, /class: 'radsearch'/);
  assert.doesNotMatch(f, /emptyState/);
  assert.doesNotMatch(f, /'Add feed'/, 'finder does not render an always-open podcast form');
  assert.match(f, /reloadPods: loadPods/);
});

test('RADIO-1 / 0.8.3: Genre and Country pickers live in the Radio header chip row and are fed by the server lists', () => {
  const t = js('radiotab.js');
  assert.match(t, /wsel\(\{ 'aria-label': 'Genre'/);
  assert.match(t, /wsel\(\{ 'aria-label': 'Country'/);
  assert.match(t, /api\('\/radio\/finder\/tags\?limit=80'\)/);
  assert.match(t, /api\('\/radio\/finder\/countries'\)/);
  assert.match(t, /pinCountries\(cs\)/);
  assert.match(t, /tag=\$\{encodeURIComponent\(tagV\)\}&country=\$\{encodeURIComponent\(countryV\)\}/);
});

test('RADIO-1 / RADIO-2: no danger ✕ on stations; podcast remove stays ww-close; padding + phone sizes in CSS', () => {
  const t = js('radiotab.js'), f = js('radiofinder.js'), s = css();
  assert.doesNotMatch(t, /class: '[^']*danger|'btn sm danger'|'btn danger'/); assert.doesNotMatch(f, /class: '[^']*danger/);
  assert.doesNotMatch(t, /ww-close/);
  assert.match(f, /class: 'btn ww-close', 'aria-label': 'Remove podcast /);
  assert.match(s, /\/\* ===== RADIO-1/);
  assert.match(s, /\.radiotab2 \.radadd\{margin-top:20px\}/);
  assert.match(s, /\.radiotab2 \.btn\.quiet\{background:transparent/);
  assert.match(s, /\.lib \.libhead \.librad-chips/);
  assert.match(s, /\.view \.phone-library \.libhead \.librad-chip/);
});
