// WavWiz 0.8.2: Analog dials - the tick ring around each dial is a live per-band level meter
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const js = process.env.JS_DIR, src = n => readFileSync(join(js, n), 'utf8'), css = () => readFileSync(join(js, '..', 'app.css'), 'utf8');
test('0.8.2 rings: each dial gets a ring canvas fed by the existing per-band meter (no new audio path, no rAF loop)', () => {
  const v = src('eqview.js');
  assert.match(v, /class: 'eqd-leds'/);
  assert.match(v, /function stepRings\(now\)[\s\S]*meter\[i\]/);
  assert.match(v, /if \(rings\.length\) stepRings\(now\);\s*paintMeters\(\);/);
  const ring = v.slice(v.indexOf('Analog dials: live tick rings'), v.indexOf('const tmp10'));
  assert.doesNotMatch(ring, /requestAnimationFrame|setInterval|fetch\(|WebSocket/);
});
test('0.8.2 rings: 27 ticks over the dial sweep, smooth attack / release, no peak-hold tick', () => {
  const v = src('eqview.js');
  assert.match(v, /RN = 27, RSWEEP = 270/);
  assert.doesNotMatch(v, /RHOLD|rpAt|peak tick/);
  assert.match(v, /Math\.exp\(-dt \/ 0\.03\)/); assert.match(v, /Math\.exp\(-dt \/ 0\.1\)/);
  // LED-bar peak hold (peaks / peakAt) stays; the ring itself has no peak tick
  const ring = v.slice(v.indexOf('Analog dials: live tick rings'), v.indexOf('const tmp10'));
  assert.doesNotMatch(ring, /peaks\[|peakAt|rp\[/);
});
test('0.8.2 rings: static look on a TV and with reduced motion; ticks never take a click', () => {
  const v = src('eqview.js'), c = css();
  assert.match(v, /classList\.contains\('tv'\)/); assert.match(v, /prefers-reduced-motion: reduce/);
  assert.match(c, /\.eqd-leds\{display:none;[^}]*pointer-events:none/);
  assert.match(c, /\.eqarea\.eqr-on \.eqd-leds\{display:block\}/);
  assert.match(c, /\.eqarea\.eqr-on \.eqd-ring line\{opacity:0\}/);
});
test('0.8.2 rings: dial drag, dblclick, keys and Lock EQ code is untouched', () => {
  const v = src('eqview.js');
  assert.match(v, /dblclick', ev => \{ if \(isLocked\) return; ev\.preventDefault\(\); set\(i, 0\)/);
  assert.match(v, /pointerdown', ev => \{ if \(isLocked\) return;/);
});
