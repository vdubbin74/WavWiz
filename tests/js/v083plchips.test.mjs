// 0.8.3 (Trevor): the Playlists sub-row (Playlists / Smart) uses the text-tab look with the crescent accent underline; "+ New ▾" stays an outlined action button.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const www = process.env.WWW_DIR || new URL('../../src/WavWiz.Server/wwwroot', import.meta.url).pathname;
const css = readFileSync(join(www, 'app.css'), 'utf8');
test('Playlists / Smart chips are plain text tabs; the active one has the 2px accent bottom border', () => {
  assert.match(css, /\.lib \.libtabslot>\.tabs\.libpl-chips>button\[data-plkind\]\{background:none;border:0;border-bottom:2px solid transparent;box-shadow:none;color:var\(--ink\)\}/);
  assert.match(css, /\.lib \.libtabslot>\.tabs\.libpl-chips>button\[data-plkind\]\.on\{background:none;border-bottom-color:var\(--hl,var\(--accent\)\)/);
});
test('"+ New" is not a tab: it keeps an outline and is excluded from the underline rule', () => {
  assert.match(css, /\.lib \.libtabslot>\.tabs\.libpl-chips>button\.libpl-new\{background:none;border:1px solid var\(--line\)/);
  assert.ok(!/libpl-chips>button\.libpl-new[^{]*\{[^}]*border-bottom-color/.test(css));
});
test('the new rules come after the older pill rules for these chips', () => {
  const older = css.indexOf('.view .phone-library .libhead .tabs button{');
  const mine = css.indexOf('.lib .libtabslot>.tabs.libpl-chips>button[data-plkind]{');
  assert.ok(older >= 0 && mine > older);
});
