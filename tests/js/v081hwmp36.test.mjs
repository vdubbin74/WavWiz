// 0.8.1 HWMP-36: bit-perfect at a FIXED 100 % - the speaker's Volume bar shows 100 % and is locked (UI and server agree), the saved level is kept and
// comes back when bit-perfect goes off, and the zone / Master sliders do not move that speaker (the server skips it; volstore mirrors the rule).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { installDom } from './minidom.mjs';

const www = process.env.WWW_DIR || new URL('../../src/WavWiz.Server/wwwroot', import.meta.url).pathname;
const js = process.env.JS_DIR || join(www, 'js');
const rd = f => readFileSync(join(js, f), 'utf8');
installDom(); globalThis.window ??= globalThis; globalThis.addEventListener ??= () => {}; globalThis.removeEventListener ??= () => {}; globalThis.dispatchEvent ??= () => true;
const B = await import(pathToFileURL(join(js, 'bitperfect.js')).href);
const V = await import(pathToFileURL(join(js, 'volstore.js')).href);

const ON = 'Bit-perfect 44.1 kHz (exclusive)';
const out = (o = {}) => ({ deviceId: 'd1', active: true, bitPerfect: true, bitPerfectVolume: 'fixed', bitPerfectState: ON, ...o });

test('bpVolumeLocked: only while really playing bit-perfect at a fixed 100 %', () => {
  assert.equal(B.bpVolumeLocked(out()), true);                                                       // Fixed 100 %, playing
  assert.equal(B.bpVolumeLocked(out({ bitPerfectVolume: 'dac' })), false);                           // DAC volume: the slider moves the DAC
  assert.equal(B.bpVolumeLocked(out({ bitPerfectVolume: 'dac', bitPerfectState: ON + ', this DAC has no volume control: fixed at 100 %' })), true);   // DAC without a control
  // the user's report: exclusive refused ("not active") - nothing is at 100 %, the slider stays live
  assert.equal(B.bpVolumeLocked(out({ bitPerfectState: "Bit-perfect not active: the device could not be opened exclusively (Could not load type 'ExtensiblePcm')" })), false);
  assert.equal(B.bpVolumeLocked(out({ bitPerfectState: null })), false);                              // not reported yet ("Starting…")
  assert.equal(B.bpVolumeLocked(out({ bitPerfect: false })), false);                                  // off
  assert.equal(B.bpVolumeLocked(out({ bitPerfectCannot: 'Bluetooth always re-encodes the sound, so it can’t be bit-perfect.' })), false);
  assert.equal(B.bpVolumeLocked(out({ active: false })), false);                                      // another output of this speaker is in use
  assert.equal(B.bpVolumeLocked(null), false); assert.equal(B.bpVolumeLocked(undefined), false);
  assert.equal(B.zoneBpLocked({ outputs: [out({ active: false, deviceId: 'x' }), out()] }), true);
  assert.equal(B.zoneBpLocked({ outputs: [] }), false); assert.equal(B.zoneBpLocked(null), false);
});

const sp = (id, vol, o) => ({ id, enabled: true, volume: vol, volCap: 100, outputs: [o || { deviceId: 'd' + id, active: true }] });
test('volstore: zone and Master moves skip a fixed bit-perfect speaker, like the server', () => {
  const S = { zones: [sp(1, 32, out()), sp(2, 60), sp(3, 40)], groups: [{ id: 9, deviceIds: [1, 2, 3] }] };
  V.bindVol(S);
  assert.equal(V.masterNow(), 60, 'the master level is the loudest speaker that is not fixed');
  const t = Date.now();
  const m = V.previewMaster(30, t);
  assert.deepEqual(Object.keys(m).sort(), ['2', '3']); assert.equal(S.zones[0].volume, 32); assert.equal(m[2], 30); assert.equal(m[3], 20);
  V.bindVol(S);
  const z = V.previewZone(S.groups, 10);
  assert.deepEqual(Object.keys(z).sort(), ['2', '3']); assert.equal(S.zones[0].volume, 32);
  // not fixed (refused / DAC volume): moves like any speaker
  const S2 = { zones: [sp(1, 32, out({ bitPerfectState: 'Bit-perfect not active: x' })), sp(2, 60)], groups: [{ id: 9, deviceIds: [1, 2] }] };
  V.bindVol(S2); assert.deepEqual(Object.keys(V.previewMaster(30, Date.now() + 5000)).sort(), ['1', '2']);
});

test('speaker settings: the Volume bar is locked at 100 % for fixed bit-perfect and the saved level comes back', () => {
  const s = rd('spkset.js'), v = rd('volstore.js');
  assert.match(s, /import \{ bitPerfectCard, bpVolumeLocked(, [A-Za-z_, ]+)? \} from '\.\/bitperfect\.js'/);
  assert.match(s, /paintVolLock\(bpVolumeLocked\(cur\(\)\)\)/);
  const fn = s.slice(s.indexOf('function paintVolLock'), s.indexOf('function paintDirect'));
  assert.match(fn, /r\.value = '100'/); assert.match(fn, /r\.disabled = true/); assert.match(fn, /'100%'/);
  assert.match(fn, /r\.value = String\(Math\.round\(z\.volume\)\)/, 'unlocking puts the saved level back');
  assert.doesNotMatch(fn, /z\.volume\s*=[^=]/, 'the saved level is never rewritten while locked');
  assert.match(v, /zoneBpLocked/);
});

test('shownLevel: 100 for a fixed bit-perfect speaker (rows and mixer bars), its own level otherwise; mixer bar is locked', () => {
  const S = { zones: [sp(1, 32, out()), sp(2, 60)] }; V.bindVol(S);
  assert.equal(V.shownLevel(S.zones[0]), 100); assert.equal(V.shownLevel(S.zones[1]), 60); assert.equal(S.zones[0].volume, 32, 'the saved level is untouched');
  const m = rd('mixer.js'), t = rd('tree42.js');
  assert.match(m, /disabled: off \|\| !canControl\(S\) \|\| zoneBpLocked\(z\) \|\| undefined/);
  assert.match(m, /r\.disabled = !lz\.connected \|\| !canControl\(S\) \|\| lock;/);
  assert.match(t, /shownLevel\(z\)\}%/);
});
