// WavWiz 0.8.1 item 9: zone volume = the loudest speaker on every layout, a cap marker on the zone line, the mixer opens active zones
import test from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const js = process.env.JS_DIR;
const imp = n => import(pathToFileURL(`${js}/${n}.js`).href);
const src = n => readFileSync(join(js, n), 'utf8');
globalThis.Element ??= class {};

test('0.8.1: every Devices layout uses the loudest-speaker zone bar (PC no longer averages)', () => {
  assert.match(src('devices.js'), /phoneMaxBars: true \};/);
  assert.doesNotMatch(src('devices.js'), /phoneMaxBars: X\.size === 'phone'/);
});

test('0.8.1: zone drag scales the others proportionally and each stops at its own cap', async () => {
  const { scaleTo, groupLevel } = await imp('mixer-core');
  assert.equal(groupLevel([20, 40, 30]), 40);
  assert.deepEqual(scaleTo([20, 40, 30], 80, [100, 100, 50]), [40, 80, 50]);
  assert.deepEqual(scaleTo([20, 40, 30], 20), [10, 20, 15]);
});

test('0.8.1: the zone line cap marker = the highest cap when every speaker is capped', async () => {
  const { loudestCap } = await imp('tree42');
  assert.equal(loudestCap([{ volLocked: true, volCap: 60 }, { volLocked: true, volCap: 80 }]), 80);
  assert.equal(loudestCap([{ volLocked: true, volCap: 60 }, { volLocked: false, volCap: 50 }]), null);
  assert.equal(loudestCap([]), null);
  const t = src('tree42.js');
  assert.match(t, /const phoneCap = phoneMaxBars \? loudestCap\(phoneMs\)/);
  assert.match(t, /phoneMax \? loudestCap\(paneMs\) : zoneCap/);
});

test('0.8.1: the Volume mixer opens active zones and gives back the saved folds when it closes', () => {
  const t = src('tree42.js');
  assert.match(t, /if \(mx\) \{ if \(MX_FOLD\.has\(k\)\) return MX_FOLD\.get\(k\); if \(boxActive\(box\)\) return false; \} return folds\.has\(k\);/);
  assert.match(t, /if \(mx\) \{ MX_FOLD\.set\(k, !!v\);[^\n]*return; \}/);
  assert.match(t, /addEventListener\('wavwiz:mixermode', e => \{ if \(!e\.detail\?\.on\) MX_FOLD\.clear\(\); \}\)/);
});
