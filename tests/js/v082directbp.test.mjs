// 0.8.2: Direct (no processing) and Bit-perfect no longer look like two live switches. While Bit-perfect skips all processing the Direct card is grayed with a note
// (its saved value is kept); when Bit-perfect fell back to the shared path Direct is live and the card says it applies. The DAC volume choice shows once.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const js = process.env.JS_DIR || new URL('../../src/WavWiz.Server/wwwroot/js', import.meta.url).pathname;
const bp = readFileSync(join(js, 'bitperfect.js'), 'utf8').replace(/^import .*$/m, '');
const B = await import('data:text/javascript,' + encodeURIComponent("const h=()=>({}),api=()=>{},toast=()=>{};" + bp));
const spk = readFileSync(join(js, 'spkset.js'), 'utf8'), css = readFileSync(join(js, '..', 'app.css'), 'utf8');

test('bpSkipsProcessing / bpFellBack: really on (or armed) vs refused by the device vs off / impossible', () => {
  const on = { bitPerfect: true, bitPerfectState: 'Bit-perfect 96 kHz (exclusive)' }, armed = { bitPerfect: true, bitPerfectState: null };
  const fell = { bitPerfect: true, bitPerfectState: 'Bit-perfect not active: another app is using this DAC in exclusive mode' };
  assert.equal(B.bpSkipsProcessing(on), true); assert.equal(B.bpFellBack(on), false);
  assert.equal(B.bpSkipsProcessing(armed), true, 'on but idle: it will skip the processing the moment the output is used');
  assert.equal(B.bpSkipsProcessing(fell), false); assert.equal(B.bpFellBack(fell), true);
  for (const o of [null, undefined, { bitPerfect: false }, { bitPerfect: true, bitPerfectCannot: 'This device cannot' }]) { assert.equal(B.bpSkipsProcessing(o), false); assert.equal(B.bpFellBack(o), false); }
});

test('chips: none on a fallback, never a volume chip (the DAC volume | Fixed 100 % control shows it once)', () => {
  const fell = { bitPerfect: true, bitPerfectState: 'Bit-perfect not active: x' };
  assert.deepEqual(B.bpChips(fell), []);
  for (const v of ['dac', 'fixed']) assert.ok(!B.bpChips({ bitPerfect: true, bitPerfectVolume: v, bitPerfectState: 'Bit-perfect 48 kHz (exclusive)' }).some(c => c[0] === 'bp-vol'));
});

test('spkset: the Direct card is locked while bit-perfect skips processing, keeps the saved value, and is live again on a fallback', () => {
  assert.match(spk, /const lockD = bp; directCard\.classList\.toggle\('bp-gray', lockD\); directCard\.classList\.toggle\('bp-fallback', fell\)/);
  assert.match(spk, /directOn\.disabled = lockD/);
  assert.ok(!/directOn\.classList\.toggle\('on', (bp|on)\b/.test(spk), 'the pill shows the saved Direct value, not the bit-perfect state');
  assert.match(spk, /const bp = bpSkipsProcessing\(cur\(\)\), fell = bpFellBack\(cur\(\)\)/);
  assert.match(spk, /directBpNote\.textContent = lockD \? DIRECT_BP_NOTE : fell \? \(dOn \? DIRECT_BP_FALLBACK_NOTE : DIRECT_BP_FALLBACK_OFF_NOTE\) : ''/);
  assert.match(B.DIRECT_BP_NOTE, /^Bit-perfect already skips all processing/); assert.match(B.DIRECT_BP_FALLBACK_NOTE, /Direct applies/); assert.match(B.DIRECT_BP_FALLBACK_OFF_NOTE, /Turn Direct on/);
  assert.match(css, /\.spk-direct\.bp-gray>:not\(\.spk-direct-bpnote\)\{opacity:\.45\}/);
});

test('0.8.2 leftovers: Direct chips hidden while bit-perfect is engaged, the Volume hint matches the real (locked) state, the segmented control shows Fixed 100 % for a DAC with no volume', () => {
  assert.match(spk, /directChips\.replaceChildren\(\.\.\.\(dOn && !lockD \? directChipList\(z\) : \[\]\)/);
  assert.match(spk, /bp \? \(bpVolumeLocked\(cur\(\)\) \? 'Bit-perfect: fixed at 100 %, use your amplifier’s volume\.' : 'Bit-perfect: Volume moves the DAC’s own control\.'\)/);
  const noVol = { bitPerfect: true, active: true, bitPerfectVolume: 'dac', bitPerfectState: 'Bit-perfect 48 kHz (exclusive), this DAC has no volume control: fixed at 100 %' };
  assert.equal(B.bpVolumeLocked(noVol), true); assert.equal(B.bpVolumeLocked({ ...noVol, bitPerfectState: 'Bit-perfect 48 kHz (exclusive)' }), false);
  assert.match(bp, /bpVolumeLocked\(o\) \? 'fixed' : \(o\?\.bitPerfectVolume \|\| 'dac'\)/);
});
