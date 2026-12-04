// WavWiz 0.8.1 (t2702u): the phone Now Playing collapse chevron is round on every theme. It looked square with an orange outline because
// opening Now Playing focuses it (for screen readers) and its focus ring used the square --radius; the unfocused button was already round.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const js = process.env.JS_DIR || new URL('../../src/WavWiz.Server/wwwroot/js', import.meta.url).pathname;
const css = readFileSync(`${js}/../app.css`, 'utf8'), main = readFileSync(`${js}/main.js`, 'utf8');
test('0.8.1: collapse chevron round focused and unfocused, same 44px tap target, no ring flash on open', () => {
  const rules = [...css.matchAll(/[^{}]*\.np-phone-collapse[^{}]*\{[^}]*\}/g)].map(m => m[0]);
  assert.ok(rules.length >= 2);
  for (const r of rules) assert.doesNotMatch(r, /border-radius:var\(--radius/, r.trim().slice(0, 80));
  assert.match(css, /\.np-phone-head \.np-phone-collapse:focus-visible\{[^}]*border-radius:50%/);
  assert.match(css, /\.np-phone-head button\{[^}]*border-radius:50%/);
  assert.match(css, /\.np-phone-full button\{[^}]*min-height:44px;min-width:44px/, 'tap target unchanged');
  assert.match(main, /querySelector\('\.np-phone-collapse'\)\?\.focus\(\{ preventScroll: true, focusVisible: false \}\)/);
});
