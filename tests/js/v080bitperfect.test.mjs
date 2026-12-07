// 0.8.0 batch 4: the per-output Bit-perfect card in Speaker settings (state line, chips, volume choice) and its wiring into spkset.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { installDom } from './minidom.mjs';

const www = process.env.WWW_DIR || new URL('../../src/WavWiz.Server/wwwroot', import.meta.url).pathname;
const js = process.env.JS_DIR || join(www, 'js');
installDom();
const B = await import(pathToFileURL(join(js, 'bitperfect.js')).href);
const src = readFileSync(join(js, 'bitperfect.js'), 'utf8'), spk = readFileSync(join(js, 'spkset.js'), 'utf8'), css = readFileSync(join(www, 'app.css'), 'utf8');

test('bpLine: off, cannot, starting, active, refused, fixed', () => {
  assert.equal(B.bpLine(null).cls, 'dim');
  assert.deepEqual(B.bpLine({ bitPerfect: false }), { cls: 'dim', text: '' });
  assert.match(B.bpLine({ bitPerfectCannot: 'Bluetooth always re-encodes the sound, so it can’t be bit-perfect.' }).text, /Bluetooth/);
  assert.equal(B.bpLine({ bitPerfect: true, active: true }).text, 'Starting…');
  const ok = B.bpLine({ bitPerfect: true, bitPerfectState: 'Bit-perfect 44.1 kHz (exclusive)' });
  assert.equal(ok.cls, 'ok'); assert.equal(ok.text, '● Bit-perfect 44.1 kHz (exclusive)'); assert.equal(ok.note, '');
  assert.equal(B.bpLine({ bitPerfect: true, bitPerfectState: 'Bit-perfect not active: another app is using this DAC in exclusive mode' }).cls, 'warn');
  const fx = B.bpLine({ bitPerfect: true, bitPerfectState: 'Bit-perfect 96 kHz (exclusive), this DAC has no volume control: fixed at 100 %' });
  assert.equal(fx.text, '● Bit-perfect 96 kHz (exclusive)'); assert.match(fx.note, /amplifier/);
});

test('bpChips: rate and no processing (the volume choice is the segmented control, not a chip - 0.8.2); none when off, impossible or fallen back', () => {
  assert.deepEqual(B.bpChips({ bitPerfect: false }), []);
  assert.deepEqual(B.bpChips({ bitPerfect: true, bitPerfectCannot: 'x' }), []);
  assert.deepEqual(B.bpChips({ bitPerfect: true, bitPerfectState: 'Bit-perfect 44.1 kHz (exclusive)' }).map(c => c[1]), ['44.1 kHz', 'No processing']);
  assert.deepEqual(B.bpChips({ bitPerfect: true, bitPerfectVolume: 'fixed' }).map(c => c[1]), ['Native rate', 'No processing']);
  assert.deepEqual(B.BP_VOL.map(v => v[0]), ['dac', 'fixed']);
});

test('card saves through the API and spkset places it after Direct and greys the DSP while on', () => {
  assert.ok(src.includes('/bitperfect') && /method:\s*'PUT'|'PUT'/.test(src), 'PUT /outputs/{id}/bitperfect');
  assert.ok(spk.includes("from './bitperfect.js'") && spk.includes('bpCard._paint()') && spk.includes("'spk-bp-on'"));
  assert.ok(css.includes('.spkset.spk-bp-on .spk-dsp') && css.includes('.spk-bp-vol'));
  assert.ok(!/html:not\(\.handset\)[^{]*spk-bp/.test(css), 'phone rules gate on html.handset only');
});
