// 0.8.3: a speaker playing bit-perfect at a FIXED 100 % (saved level often 100) must not count in its zone's level: the zone slider stayed at the
// fixed speaker's 100 and jumped back after every move. The zone level, cap and CAP tags use only the speakers it moves; a zone of only fixed speakers
// shows 100 and is locked; Speaker settings' Max volume is greyed with a reason while the volume is bypassed (cap kept).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { installDom } from './minidom.mjs';

const www = process.env.WWW_DIR || new URL('../../src/WavWiz.Server/wwwroot', import.meta.url).pathname;
const js = process.env.JS_DIR || join(www, 'js');
const rd = f => readFileSync(join(js, f), 'utf8');
const P = await import(pathToFileURL(join(js, 'bplock.js')).href);
const M = await import(pathToFileURL(join(js, 'mixer-core.js')).href);
installDom(); globalThis.window ??= globalThis; globalThis.addEventListener ??= () => {}; globalThis.removeEventListener ??= () => {}; globalThis.dispatchEvent ??= () => true;
const D = await import(pathToFileURL(join(js, 'devices.js')).href);
const T = await import(pathToFileURL(join(js, 'tree42.js')).href);
const B = await import(pathToFileURL(join(js, 'bitperfect.js')).href);

const ON = 'Bit-perfect 44.1 kHz (exclusive)';
const fixedOut = (o = {}) => ({ deviceId: 'd1', active: true, bitPerfect: true, bitPerfectVolume: 'fixed', bitPerfectState: ON, ...o });
const sp = (id, volume, o, extra = {}) => ({ id, enabled: true, volume, volCap: 100, volLocked: false, outputs: [o || { deviceId: 'd' + id, active: true }], ...extra });

test('bplock is pure and agrees with bitperfect.js', () => {
  assert.doesNotMatch(rd('bplock.js'), /^import /m);
  const cases = [fixedOut(), fixedOut({ bitPerfectVolume: 'dac' }), fixedOut({ bitPerfectVolume: 'dac', bitPerfectState: ON + ', this DAC has no volume control: fixed at 100 %' }),
    fixedOut({ bitPerfectState: 'Bit-perfect not active: x' }), fixedOut({ bitPerfectState: null }), fixedOut({ bitPerfect: false }), fixedOut({ active: false }), fixedOut({ bitPerfectCannot: 'no' }), null];
  for (const k of ['bpVolumeLocked', 'bpSkipsProcessing', 'bpFellBack']) for (const c of cases) assert.equal(P[k](c), B[k](c), k + ' ' + JSON.stringify(c));
  for (const c of cases) assert.equal(P.zoneBpLocked({ outputs: c ? [c] : [] }), B.zoneBpLocked({ outputs: c ? [c] : [] }));
});

test('zone level ignores a fixed 100 % bit-perfect speaker (the jump back to 100)', () => {
  const den = [sp(1, 100, fixedOut()), sp(2, 30)];
  assert.equal(M.phoneZoneLevel(den), 30, 'max path: the level the user set, not the fixed speaker\'s 100');
  const zones = [...den, sp(3, 50)], g = { id: 1, deviceIds: [1, 2] };
  assert.equal(D.zoneLevel(zones, g), 30, 'average path');
  assert.equal(M.phoneZoneLevel([sp(1, 100, fixedOut()), sp(2, 30), sp(4, 70)]), 70);
  // DAC volume mode (the DAC's own control) still follows the zone: it counts
  assert.equal(M.phoneZoneLevel([sp(1, 100, fixedOut({ bitPerfectVolume: 'dac' })), sp(2, 30)]), 100);
  // refused exclusive: plays normally, counts
  assert.equal(M.phoneZoneLevel([sp(1, 100, fixedOut({ bitPerfectState: 'Bit-perfect not active: busy' })), sp(2, 30)]), 100);
});

test('a zone of only fixed speakers shows 100 and its bar is locked; it unlocks when one is not fixed', () => {
  const only = [sp(1, 40, fixedOut()), sp(5, 20, fixedOut({ deviceId: 'd5' }))];
  assert.equal(M.phoneZoneLevel(only), 100); assert.equal(D.zoneLevel(only, { deviceIds: [1, 5] }), 100);
  assert.equal(P.allBpLocked(only), true); assert.equal(P.allBpLocked([]), false); assert.equal(M.phoneZoneLevel([]), 0);
  const vol = document.createElement('input'), wrap = document.createElement('div'), bar = { vol, wrap };
  assert.equal(T.lockZoneBar(bar, only, true), true); assert.equal(vol.disabled, true); assert.equal(vol.getAttribute('aria-disabled'), 'true');
  assert.equal(T.lockZoneBar(bar, [sp(1, 40, fixedOut()), sp(2, 30)], true), false); assert.equal(vol.disabled, false); assert.equal(vol.getAttribute('aria-disabled'), null);
  T.lockZoneBar(bar, [sp(2, 30)], false); assert.equal(vol.disabled, true, 'view-only stays disabled');
});

test('CAP: a fixed speaker shows no cap and is left out of the zone cap; the saved cap is kept', () => {
  const capped = sp(1, 100, fixedOut(), { volLocked: true, volCap: 80 });
  assert.equal(D.capOf(capped), null); assert.equal(capped.volCap, 80); assert.equal(capped.volLocked, true);
  assert.equal(D.capOf(sp(2, 30, null, { volLocked: true, volCap: 80 })), 80);
  assert.equal(D.zoneCap([capped, sp(2, 30)], { deviceIds: [1, 2] }), null, 'no CAP tag on the zone from the fixed speaker');
  assert.equal(T.loudestCap([capped, sp(2, 30, null, { volLocked: true, volCap: 70 })]), 70);
  const tags = D.cardTags3({ ...capped, connected: true }).map(x => x.text);
  assert.ok(!tags.some(x => /^CAP/.test(x)), 'no CAP tag on the fixed speaker'); assert.ok(tags.includes('FIXED 100%'), 'it shows its fixed state');
  assert.ok(D.cardTags3({ ...sp(2, 30, null, { volLocked: true, volCap: 80 }), connected: true }).some(x => x.text === 'CAP 80%'));
});

test('capBypass: why Max volume is greyed (fixed / DAC without control), null otherwise', () => {
  assert.match(P.capBypass(sp(1, 50, fixedOut())), /^Bypassed: volume is fixed at 100 %/);
  assert.match(P.capBypass(sp(1, 50, fixedOut({ bitPerfectVolume: 'dac', bitPerfectState: ON + ', this DAC has no volume control: fixed at 100 %' }))), /no volume control/);
  assert.equal(P.capBypass(sp(1, 50, fixedOut({ bitPerfectVolume: 'dac' }))), null, 'DAC volume: the cap still limits the DAC level');
  assert.equal(P.capBypass(sp(1, 50, fixedOut({ bitPerfect: false }))), null);
  assert.equal(P.capBypass(sp(1, 50, fixedOut({ bitPerfectState: 'Bit-perfect not active: x' }))), null);
});

test('wiring: Speaker settings greys Max volume with a hint; zone bars repaint their lock', () => {
  const s = rd('spkset.js');
  assert.match(s, /paintCapBypass\(on \? capBypass\(/); assert.match(s, /spk-caphint/); assert.match(s, /setAttribute\('aria-disabled', 'true'\)/);
  const t = rd('tree42.js');
  assert.equal((t.match(/lockZoneBar\(bar, (boxMs|paneAll)\(\), can\)/g) || []).length, 4);
});
