// WavWiz 0.8.1 render 3: Analog dials, the 4th EQ look
import test from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const js = process.env.JS_DIR, imp = n => import(pathToFileURL(`${js}/${n}.js`).href), src = n => readFileSync(join(js, n), 'utf8');
const css = () => readFileSync(join(js, '..', 'app.css'), 'utf8');
test('0.8.1 dials: a 4th EQ style that saves and loads; LED bars stays the default', async () => {
  const m = await imp('eqstyle');
  assert.equal(m.EQ_STYLES.length, 4); assert.equal(m.EQ_STYLES[3][0], 'dials');
  const mem = new Map(), st = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)) };
  assert.equal(m.loadEqPrefs(st).style, 'led');
  m.saveEqPrefs({ style: 'dials', glow: 50 }, st); assert.equal(m.loadEqPrefs(st).style, 'dials');
});
test('0.8.1 dials: ±135° sweep at ±12 dB; relative drag 0.15 dB per pixel, clamped, 0.5 dB steps', async () => {
  const m = await imp('eqstyle');
  assert.equal(m.dialAngle(0), 0); assert.equal(m.dialAngle(12), 135); assert.equal(m.dialAngle(-12), -135); assert.equal(m.dialAngle(6), 67.5); assert.equal(m.dialAngle(40), 135);
  assert.equal(m.dialDb(-2, 40), 4); assert.equal(m.dialDb(0, -20), -3); assert.equal(m.dialDb(10, 100), 12); assert.equal(m.dialDb(-11, -100), -12); assert.equal(m.dialDb(0, 3), 0.5);
});
test('0.8.1 dials: knobs are real sliders; a press alone changes nothing; double-click = 0 dB; Lock EQ ignores them', () => {
  const v = src('eqview.js');
  assert.match(v, /class: 'eqd', \.\.\.sliderAttrs\(i\)/);
  assert.match(v, /if \(style !== 'dials'\) set\(i, at\(ev\)\)/);
  assert.match(v, /dblclick', ev => \{ if \(isLocked\) return; ev\.preventDefault\(\); set\(i, 0\)/);
  assert.match(v, /pointerdown', ev => \{ if \(isLocked\) return;/);
});
test('0.8.1 dials: theme colors only (accent boost, accent2 cut); five per row on a phone or a narrow EQ', () => {
  const c = css(), tail = c.slice(c.indexOf('0.8.1 render 3: Analog dials'));
  assert.match(tail, /\.eqd-arc\{fill:none;stroke:var\(--accent\)/);
  assert.match(tail, /\.eqd\[data-dir=neg\] \.eqd-arc\{stroke:var\(--accent2\)/);
  assert.match(tail, /html\.handset \.eqa-dials\{grid-template-columns:repeat\(5,/);
  assert.match(tail, /@container eqa \(max-width:560px\)\{ \.eqa-dials\{grid-template-columns:repeat\(5,/);
  assert.doesNotMatch(tail.slice(0, tail.indexOf('.pgrid-eq .pg-prev .eqa-dials')), /\b\d+(\.\d+)?v[hw]\b/);
});
