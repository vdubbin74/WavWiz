import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Dec 20 2026 (Trevor): "I don't like how the zone cards all are different sizes. They should also display what's playing also with art.
// Think that would make them look more vibrant like the old cards changed colors with the album art"
const prem = path.resolve('src/WavWiz.Server/wwwroot/premium');
const app = fs.readFileSync(path.join(prem, 'app.js'), 'utf8');
const css = fs.readFileSync(path.join(prem, 'premium.css'), 'utf8');
const fn = (name) => { let i = app.indexOf('function ' + name + '('); if (i < 0) i = app.indexOf('const ' + name + ' ='); assert.ok(i >= 0, name + ' exists'); return app.slice(i, app.indexOf('\n}\n', i) + 3); };

test('Zone cards show the queue the zone plays (queue-first), with album art, title and artist', () => {
  const pick = fn('zoneQueueNow');
  assert.match(pick, /S\.qstate\?\.zones/);
  assert.match(pick, /zi\?\.queueId/);
  assert.match(pick, /S\.qNow\?\.\[(?:zi\.queueId|qid)\]/, 'reads the queue stream, not the old zone group');
  assert.ok(!pick.includes('g.now'), 'never the old per-zone group now');
  const load = fn('loadZoneNows');
  assert.match(load, /\/stream\?zoneId=' \+ encodeURIComponent\(id\)/);
  assert.match(app, /await loadZoneNows\(\);/);
  const row = fn('zoneNowRow');
  assert.match(row, /class="zq-art"/);
  assert.match(row, /artOf\(n\)/);
  assert.match(row, /data-gk="album"/, 'generated cover fallback painter');
  assert.match(row, /zq-now idle/, 'idle zones keep the same row');
  const desk = fn('pageZones'), phone = fn('phoneZonesTab');
  assert.match(desk, /speakersGroupedHtml\(/);
  assert.match(phone, /speakersGroupedHtml\(/);
});

test('Zone cards: uniform height, one speaker-chip line, volume pinned to the bottom, album-art wash', () => {
  assert.match(css, /\.zq-grid\{align-items:stretch\}/);
  assert.match(css, /\.zq-card,html\.handset \.ph-zcard\{position:relative;overflow:hidden;isolation:isolate;display:flex;flex-direction:column\}/);
  assert.match(css, /\.zq-card \.zq-vol,html\.handset \.ph-zcard \.zq-vol\{margin-top:auto/);
  assert.match(css, /\.zq-card \.zq-names\{flex-wrap:nowrap;overflow:hidden;height:24px/);
  assert.match(css, /\.zq-now\{[^}]*height:64px/);
  assert.match(css, /\.zq-art\{position:relative;width:46px;height:46px/, 'thumbnail stays square (its cover layer is positioned against it)');
  assert.match(css, /\.zq-bg\{[^}]*filter:blur\(34px\) saturate\(1\.9\)/);
  assert.match(css, /\.zq-veil\{[^}]*linear-gradient/);
  assert.match(css, /html\.handset \.ph-zcard \.grow > b\{display:block\}/, 'phone: status stays on its own line under short zone names');
});
