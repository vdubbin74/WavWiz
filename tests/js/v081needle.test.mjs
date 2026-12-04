// WavWiz 0.8.1 render 2B: Analog needle (Dual Needle + Phase) replaces Speaker cone
import test from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const js = process.env.JS_DIR, imp = n => import(pathToFileURL(`${js}/${n}.js`).href), src = n => readFileSync(join(js, n), 'utf8');
globalThis.Element ??= class {};
test('0.8.1: Analog needle is in the list where Speaker cone was; saved cone choices move to it', async () => {
  const vc = await imp('vizcore');
  assert.deepEqual(vc.VIZ_LIST[1], ['needle', 'Analog needle']);
  assert.equal(vc.normEngine('cone'), 'needle');
  assert.ok(vc.VIZ_BLURB.needle && !vc.VIZ_BLURB.cone);
  assert.deepEqual(vc.FX.needle.map(d => d[0]), ['needle', 'bounce', 'peakHold']);
  assert.doesNotMatch(src('vizgl.js'), /ConeScene|const CONE/);
});
test('0.8.1: needle math - scale, correlation byte, guess and layout', async () => {
  const n = await imp('vizneedle');
  assert.equal(n.needlePos(-40), 0); assert.ok(Math.abs(n.needlePos(3) - 1) < 1e-9);
  assert.ok(n.needlePos(-10) < n.needlePos(-5) && n.needlePos(-5) < n.needlePos(0));
  assert.equal(n.corrOf(255), 1); assert.equal(n.corrOf(0), -1); assert.ok(Math.abs(n.corrOf(127.5)) < 1e-9); assert.equal(n.corrOf(undefined), null);
  assert.equal(n.corrGuess({ stereo: true, rmsL: -20, rmsR: -20 }), 1); assert.ok(n.corrGuess({ stereo: true, rmsL: -10, rmsR: -40 }) < 0.5);
  assert.equal(n.needleLayout(1000, 400), 'wide'); assert.equal(n.needleLayout(390, 420), 'tall');
});
test('0.8.1: the needle is always Canvas 2D (Pi / TV safe), reads the correlation byte, and needles follow the theme', () => {
  const v = src('viz.js'), s = src('vizneedle.js');
  assert.match(v, /if \(this\.engine === 'needle'\) \{ this\.freeTarget\(\); this\.scene = new NeedleScene\(/);
  assert.match(v, /feed\.corr = u\.length >= 1040 \? corrOf\(u\[1039\]\) : null;/);
  assert.match(v, /this\.features\.corr = fresh \? feed\.corr : null;/);
  assert.match(s, /L: a, R: b/);   // left needle = theme main color, right = second color
});
