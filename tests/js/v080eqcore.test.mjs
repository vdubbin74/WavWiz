// 0.8.0 batch 6: browser speakers follow the new DSP - parametric bands, room correction, loudness curves and FIR (the same math as WavWiz.Dsp).
import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const www = process.env.WWW_DIR || new URL('../../src/WavWiz.Server/wwwroot', import.meta.url).pathname;
const js = process.env.JS_DIR || join(www, 'js');
const E = await import(pathToFileURL(join(js, 'roomeq.js')).href);
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);

test('normPreset: new fields with the server ranges; old presets unchanged', () => {
  const o = E.normPreset({ graphicDb: [1], loudness: { enabled: true, refVolume: 70 } });
  assert.deepEqual(o.peq, []); assert.equal(o.room.enabled, false); assert.equal(o.fir.enabled, false); assert.equal(o.loudness.curve, 'classic'); assert.equal(o.loudness.amount, 100);
  const n = E.normPreset({ peq: Array.from({ length: 30 }, () => ({ type: 'bogus', hz: 1e9, gainDb: 99, q: -1 })), loudness: { curve: 'equal', amount: 999 }, Room: { Enabled: true, PreampDb: -40, Bands: [{ Type: 'notch', Hz: 50, Q: 30 }] } });
  assert.equal(n.peq.length, 16); assert.deepEqual(n.peq[0], { on: true, type: 'peak', hz: 22000, gainDb: 12, q: 0.1 });
  assert.equal(n.loudness.curve, 'equal'); assert.equal(n.loudness.amount, 150); assert.equal(n.room.preampDb, -24); assert.equal(n.room.bands[0].type, 'notch');
});

test('coeffs: low-pass / high-pass are -3 dB at the corner (Q 0.707), notch is deep at its frequency', () => {
  near(E.magDb(E.coeffs('lowpass', 1000, 0, 0.707), 1000), -3.01, 0.05, 'LP'); assert.ok(E.magDb(E.coeffs('lowpass', 1000, 0, 0.707), 100) > -0.1);
  near(E.magDb(E.coeffs('highpass', 30, 0, 0.707), 30), -3.01, 0.05, 'HP'); assert.ok(E.magDb(E.coeffs('highpass', 30, 0, 0.707), 10) < -15);
  assert.ok(E.magDb(E.coeffs('notch', 50, 0, 30), 50) < -40); assert.ok(E.magDb(E.coeffs('notch', 50, 0, 30), 60) > -1);
  near(E.magDb(E.coeffs('peak', 1000, -6, 2), 1000), -6, 0.01, 'peak alias');
});

test('eqPlan: room correction first (own preamp), parametric bands as exact IIR, off bands skipped, auto pre-gain counts parametric boosts only', () => {
  const p = { autoPreamp: false, peq: [{ type: 'peak', hz: 1000, gainDb: -6, q: 2 }, { on: false, type: 'peak', hz: 3000, gainDb: 6, q: 2 }, { type: 'highpass', hz: 30, q: 0.707 }], room: { enabled: true, preampDb: -3, bands: [{ type: 'peak', hz: 63.5, gainDb: -8, q: 5 }] } };
  const plan = E.eqPlan({ preset: p });
  assert.equal(plan.filters[0].hz, 63.5); assert.ok(plan.filters[0].iir);
  assert.equal(plan.filters.filter(f => f.iir).length, 3);
  near(plan.preGainDb, -3, 1e-9, 'room preamp');
  near(E.planResponseDb(plan, 1000), -9, 0.1, 'peq at 1k incl. room preamp');
  assert.equal(E.eqPlan({ preset: { ...p, room: { ...p.room, enabled: false } } }).preGainDb, 0);
  assert.equal(E.eqPlan({ preset: { ...p, bypass: true } }), null);
  const boost = E.eqPlan({ preset: { peq: [{ type: 'peak', hz: 200, gainDb: 8, q: 1 }] } }); near(boost.preGainDb, -4, 0.1, 'auto');
  const cut = E.eqPlan({ preset: { room: { enabled: true, bands: [{ type: 'peak', hz: 200, gainDb: 8, q: 1 }] } } }); near(cut.preGainDb, 0, 1e-9, 'room is not auto pre-gained');
});

test('loudness curves match DspProgram.LoudnessGains', () => {
  assert.deepEqual(E.loudnessGains(0, 80), [10, 3]);
  assert.deepEqual(E.loudnessGains(0, 80, 'equal', 100), [15, 4]);
  assert.deepEqual(E.loudnessGains(0, 80, 'gentle', 50), [2.5, 0.75]);
  const plan = E.eqPlan({ preset: { autoPreamp: false, loudness: { enabled: true, refVolume: 80, curve: 'equal' } } }, 40);
  const lo = plan.filters.find(f => f.type === 'lowshelf'); assert.equal(lo.hz, 180); assert.equal(lo.q, 0.5); assert.ok(lo.iir);
});

test('FIR: taps decode, ride outside the plan key, resample keeping gain', () => {
  const f = new Float32Array([0.5, 0.25, 0, -0.125]), u = new Uint8Array(f.buffer); let bin = ''; for (const b of u) bin += String.fromCharCode(b);
  const taps = btoa(bin);
  assert.deepEqual(Array.from(E.decodeTaps(taps)[0]), [0.5, 0.25, 0, -0.125]);
  assert.equal(E.decodeTaps(taps, 2)[1][1], -0.125);
  const plan = E.eqPlan({ preset: { fir: { enabled: true, rate: 48000, channels: 1, hash: 'abc', taps } } });
  assert.ok(plan.fir && plan.fir.taps[0].length === 4 && plan.fir.peak === 0);
  assert.ok(!JSON.stringify(plan).includes('0.25') && JSON.stringify(plan).includes('"key":"abc"'), 'taps are not in the JSON key');
  assert.equal(E.eqPlan({ preset: { fir: { enabled: true, hash: 'abc' } } }), null);   // no taps (old server / unknown hash): no FIR
  const d = new Float32Array(64); d[10] = 1; const up = E.resampleTaps(d, 48000, 96000);
  near(up.reduce((a, b) => a + b, 0), 1, 0.001, 'DC gain'); assert.equal(up.length, (64 + 48) * 2);
});
