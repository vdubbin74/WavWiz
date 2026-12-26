// HWMP-146 (Trevor, Dec 22 2026, phone): the Library A-Z rail must stop at the bottom of the pinned Library header (.lib-stick)
// when scrolled down, instead of sliding up to the safe top. The desktop rail (abcFitDesktop) is unchanged.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
const js = readFileSync(new URL('../../src/WavWiz.Server/wwwroot/premium/app.js', import.meta.url), 'utf8');
const body = name => { const i = js.indexOf('function ' + name + '('); assert.ok(i >= 0, 'missing ' + name); const j = js.indexOf('\n}\n', i); return js.slice(i, j); };
test('phone A-Z rail: top is clamped below the pinned Library header', () => {
  const phone = body('abcFit');
  assert.match(phone, /if \(!isPhone\(\)\) return abcFitDesktop\(rail\);/);
  assert.match(phone, /pg\.querySelector\('\.lib-stick'\)/);
  assert.match(phone, /top = Math\.max\(top, stick\.getBoundingClientRect\(\)\.bottom \+ 6\)/);
  // bottom limit (above mini player / tab bar) unchanged
  assert.match(phone, /for \(const sel of \['\.mp', '\.tabs'\]\)/);
});
test('desktop A-Z rail fit is untouched', () => {
  const desk = body('abcFitDesktop');
  assert.doesNotMatch(desk, /HWMP-146/);
  assert.match(desk, /top = Math\.max\(top, stickB \+ 6\)/);
});
