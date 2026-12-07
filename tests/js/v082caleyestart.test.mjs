// 0.8.2: Calibrate by ear starts the ms slider at the speaker's already-saved extra delay vs the reference, so a small nudge is possible.
// Skip / close do not write; Save still stores reference latency + the number in the field.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { installDom } from './minidom.mjs';
const js = process.env.JS_DIR || new URL('../../src/WavWiz.Server/wwwroot/js', import.meta.url).pathname;
installDom();
globalThis.window ??= globalThis;
globalThis.addEventListener ??= () => {};
globalThis.removeEventListener ??= () => {};
globalThis.dispatchEvent ??= () => true;
globalThis.CustomEvent ??= class { constructor(t, o) { this.type = t; this.detail = o?.detail; } };
const src = readFileSync(join(js, 'calibrate.js'), 'utf8');
const { earStartMs, earSliderMs, EAR_MS_MIN, EAR_MS_MAX } = await import(pathToFileURL(join(js, 'calibrate.js')).href);

const saved = (ms, extra = {}) => ({ latencyMs: ms, notCalibrated: false, ...extra });

test('earStartMs: a saved delay fills the field as the extra vs the reference', () => {
  assert.equal(EAR_MS_MIN, 0); assert.equal(EAR_MS_MAX, 600);
  assert.equal(earStartMs(saved(130), 0), 130, '130 ms saved, reference at 0 → start at 130');
  assert.equal(earStartMs(saved(150), 20), 130, 'same extra when the reference itself has a delay');
  assert.equal(earStartMs(saved(20.4), 0), 20);
});

test('earStartMs: nothing saved yet (or no output) stays at 0, so a first calibration is unchanged', () => {
  assert.equal(earStartMs(null, 0), 0);
  assert.equal(earStartMs(undefined, 40), 0);
  assert.equal(earStartMs({ latencyMs: 80, notCalibrated: true }, 0), 0, 'an estimated / not-calibrated value is not treated as saved');
  assert.equal(earStartMs(saved(0), 0), 0);
});

test('earStartMs: a saved value above 600 is kept (an older by-ear run); only the slider display and a later edit are clamped', () => {
  assert.equal(earStartMs(saved(10), 50), 0, 'a speaker faster than the reference cannot go below 0 (the slider never could)');
  assert.equal(earStartMs(saved(-5), 0), 0);
  assert.equal(earStartMs(saved(800), 0), 800, 'opening must not rewrite a delay saved when the range went to 1000');
  assert.equal(earSliderMs(800), 600); assert.equal(earSliderMs(-3), 0); assert.equal(earSliderMs(130), 130); assert.equal(earSliderMs(''), 0);
});

test('the By-ear screen prefills the number with the saved value, the slider at most 600, and only clamps when the user moves it; Save still writes reference + the field; Skip and close do not', () => {
  assert.match(src, /const start = earStartMs\(out, base\)/);
  assert.match(src, /type: 'range', min: 0, max: 600, step: 1, value: earSliderMs\(start\)/);
  assert.match(src, /type: 'number', min: 0, max: 600, value: start/);
  assert.match(src, /const clamp = ev => \{ const v = earSliderMs\(ev\.target\.value\); ms\.value = n\.value = v; \}/);
  // Save & next is still the only write of the delay in the by-ear path, and it is still base + the field
  const ear = src.slice(src.indexOf('async function ear()'), src.indexOf('if (!hold) intro()'));
  assert.equal((ear.match(/\/outputs\/\$\{encodeURIComponent\([^)]+\)\}\/latency/g) || []).length, 1);
  assert.match(ear, /latencyMs: base \+ \+n\.value/);
  assert.match(ear, /method: 'ear'/);
  assert.match(ear, /candidateMs: \+n\.value/);
  assert.match(ear, /onclick: \(\) => \{ i\+\+; show\(\); \} }, 'Skip'/);
  assert.ok(!/latency[\s\S]*Skip/.test(ear.split("'Skip'")[0].slice(-200) + 'Skip'), 'Skip does not share the Save handler');
  assert.match(src, /onClose: \(\) => \{ cleanup\(\)/);
  const cleanup = src.slice(src.indexOf('const cleanup ='), src.indexOf('const d = dialog'));
  assert.match(cleanup, /endSession\(\)/);
  assert.ok(!/\/latency/.test(cleanup), 'closing the window does not write a delay');
});
