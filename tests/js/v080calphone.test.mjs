// 0.8.0 t2278u: phone-mic calibration is no longer labeled "in testing" / experimental (app text and docs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
const js = process.env.JS_DIR || join(here, '../../src/WavWiz.Server/wwwroot/js');
const root = join(here, '../..');
const read = p => readFileSync(p, 'utf8');
const label = /(still )?in testing|experimental|\(beta\)/i;

test('calibration UI files carry no testing / experimental label for the phone mic', () => {
  for (const f of ['calibrate.js', 'calmic.js', 'calmic-core.js', 'calguide.js', 'calerrors.js']) assert.doesNotMatch(read(join(js, f)), label, f);
  for (const f of ['calmic.html']) assert.doesNotMatch(read(join(js, '..', f)), label, f);
});
test('About: the iPhone mic page entry no longer says "Still in testing on iPhone"', () => {
  const a = read(join(js, 'about.js'));
  assert.match(a, /\['iPhone mic page', [^\]]*Works on iPhone and Android\.'\]/);
  assert.doesNotMatch(a, /Still in testing on iPhone/);
});
test('README, KNOWN-ISSUES and FIRST-RUN drop the phone-calibration "in testing" note', () => {
  assert.doesNotMatch(read(join(root, 'README.md')), /Phone-mic calibration on an iPhone is still in testing/);
  assert.doesNotMatch(read(join(root, 'KNOWN-ISSUES.md')), /Phone-mic calibration/);
  assert.match(read(join(root, 'docs/FIRST-RUN.md')), /2\. \*\*Use your phone\.\*\* Scan the QR code/);
});
