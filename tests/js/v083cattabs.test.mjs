// 0.8.3 (Trevor): the Library CATEGORY row uses the Expanded text-tab look (plain labels, crescent accent underline on the active tab,
// same as the Local / Remote / Radio / Playlists source tabs) in the Standard PC panel and on the phone too. Paint only: no size change.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const dir = process.env.JS_DIR || new URL('../../src/WavWiz.Server/wwwroot/js', import.meta.url).pathname;
const css = readFileSync(join(dir, '../app.css'), 'utf8');
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const STD = '.lib.compact .tabs.ctabs>button';
const PH = '.view .phone-library .libtabslot>.tabs:not(.libsrc-tabs)>button';

test('0.8.3 category row: Standard PC and phone category tabs are plain text (no pill fill / outline), bottom border reserved', () => {
  const re = new RegExp(esc(STD) + ',' + esc(PH) + '\\{([^}]*)\\}');
  const m = css.match(re); assert.ok(m, 'category text-tab rule');
  assert.match(m[1], /background:none/); assert.match(m[1], /border:0;border-bottom:2px solid transparent/); assert.match(m[1], /box-shadow:none/);
  assert.doesNotMatch(m[1], /padding|font-size|min-height|width:|height:|overflow/, 'paint only, sizing untouched');
});

test('0.8.3 category row: the active tab gets the accent crescent underline and ink text, like the expanded xtabs', () => {
  const re = new RegExp(esc(STD + '.on') + ',' + esc(PH + '.on') + '\\{([^}]*)\\}');
  const m = css.match(re); assert.ok(m, 'active rule');
  assert.match(m[1], /background:none/); assert.match(m[1], /border-bottom-color:var\(--hl,var\(--accent\)\)/); assert.match(m[1], /color:var\(--ink\)/);
  assert.match(css, /\.lib\.expanded \.xtabs button\.on\{background:none;color:var\(--ink\);border-bottom-color:var\(--hl,var\(--accent\)\)/, 'the expanded look it copies');
});

test('0.8.3 category row: the new rules come after the older pill rules they override and before the shared button-style block', () => {
  const at = css.indexOf(STD + ',');
  assert.ok(at > css.lastIndexOf('.view .phone-library .libhead .tabs button.on{'), 'after the phone pill rules');
  assert.ok(at > css.indexOf('.libpanel button,.lib button,.wwdd{'), 'after the Library button surface rule');
  assert.ok(at < css.indexOf('/* 0.8.1 t2726u'), 'outside the checked 0.8.1 blocks');
});

test('0.8.3 category row: crescent corners stay the shared pill radius (the tabs button shape token is unchanged)', () => {
  assert.match(css, /:root\{--btn-r:999px;/);
  assert.match(css, /:where\(\.btn,\.chipbtn,button\.chip,\.tabs button,/);
});
