// HWMP-129 (Trevor, Dec 21 2026): Home shelves follow the Library's Small / Medium / Large tile size (Settings > Music > Library view,
// html[data-pmtiles] from localStorage pm.libTileSize). Medium keeps the old Home card widths.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const prem = path.resolve('src/WavWiz.Server/wwwroot/premium');
const rd = f => fs.readFileSync(path.join(prem, f), 'utf8');

test('Home shelves follow the Small / Medium / Large tile size setting', () => {
  const css = rd('premium.css'), mus = rd('mus5.js'), app = rd('app.js');
  // same setting and storage key as the Library; applied to <html data-pmtiles> on load and when the setting changes
  assert.match(mus, /PM_TILE_KEY = 'pm\.libTileSize'/);
  assert.match(mus, /document\.documentElement\.dataset\.pmtiles = pmTileSize\(\)/);
  assert.match(mus, /k === 'tileSize'\) \{[^\n]*applyPmTileSize\(\)/);
  assert.match(app, /applyPmTileSize\(\)/);
  // every Home card kind is a .hc inside .hshelves, so the shelf rules reach album, smart playlist, genre / year and playlist cards
  for (const fn of ['function hCard(', 'function hSmart(', 'function hCatCard(', 'function hPlCard(']) {
    const i = app.indexOf(fn); assert.ok(i > 0, fn); assert.match(app.slice(i, i + 400), /class="hc[ "]/, fn + ' renders .hc');
  }
  // Medium = the previous Home sizes (desktop 168px, phone 136px)
  assert.match(css, /html\.pm \.hshelves\{--hw:168px;--hcov:var\(--hw\)/);
  assert.match(css, /html\.pm\.handset \.hshelves\{--hw:136px/);
  // Small is smaller, Large is bigger, on desktop and phone
  assert.match(css, /html\.pm\[data-pmtiles="small"\] \.hshelves\{--hw:128px/);
  assert.match(css, /html\.pm\[data-pmtiles="large"\] \.hshelves\{--hw:216px/);
  assert.match(css, /html\.pm\.handset\[data-pmtiles="small"\] \.hshelves\{--hw:104px/);
  assert.match(css, /html\.pm\.handset\[data-pmtiles="large"\] \.hshelves\{--hw:184px/);
  assert.match(css, /html\.pm \.hshelves \.hc\{flex-basis:var\(--hw\)\}/);
  assert.match(css, /html\.pm \.hshelves \.hrow\{gap:var\(--hgap\)\}/);
  // the frosted scroll arrows stay centred on the cover at every size
  assert.match(css, /\.hglass\{[^}]*var\(--hcov, 168px\)/);
});
