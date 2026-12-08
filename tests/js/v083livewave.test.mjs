// 0.8.3: live radio's track line - "LIVE · 128 kbps AAC" and a wave that bounces with the 500 Hz / 1 kHz / 2 kHz bands (livecore.js pure, livewave.js loop).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const www = process.env.WWW_DIR || new URL('../../src/WavWiz.Server/wwwroot', import.meta.url).pathname;
const js = process.env.JS_DIR || join(www, 'js');
const rd = f => readFileSync(join(js, f), 'utf8');
const C = await import(pathToFileURL(join(js, 'livecore.js')).href);

test('label: rate + codec, codec only, or just LIVE', () => {
  assert.equal(C.liveLabel({ liveKbps: 128, liveCodec: 'AAC' }), 'LIVE · 128 kbps AAC');
  assert.equal(C.liveLabel({ liveKbps: 64.4, liveCodec: 'MP3' }), 'LIVE · 64 kbps MP3');
  assert.equal(C.liveLabel({ liveCodec: 'AAC' }), 'LIVE · AAC');
  assert.equal(C.liveLabel({ liveKbps: 96 }), 'LIVE · 96 kbps');
  for (const n of [{}, null, undefined, { liveKbps: 0 }, { liveKbps: null, liveCodec: '' }, { liveKbps: 'x' }]) assert.equal(C.liveLabel(n), 'LIVE');
});
test('only a station gets the rate and wave (receivers stay plain LIVE)', () => {
  assert.equal(C.isRadio({ kind: 'radio' }), true); assert.equal(C.isRadio({ kind: 'phone' }), false); assert.equal(C.isRadio({ kind: 'track' }), false); assert.equal(C.isRadio(null), false);
});
test('midEnergy listens to the 500 Hz, 1 kHz and 2 kHz bands only', () => {
  assert.deepEqual(C.MID_BANDS, [4, 5, 6]);
  const lows = [255, 255, 255, 255, 0, 0, 0, 255, 255, 255], mids = [0, 0, 0, 0, 200, 200, 200, 0, 0, 0];
  assert.equal(C.midEnergy(lows), 0); assert.ok(C.midEnergy(mids) > 0.5);
  assert.equal(C.midEnergy(null), 0); assert.equal(C.midEnergy([0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), 0);
  assert.ok(C.midEnergy([0, 0, 0, 0, 250, 250, 250]) > C.midEnergy([0, 0, 0, 0, 120, 120, 120]));
});
test('LiveLevel: loud moves up, quiet settles down, silence is flat, always 0..1', () => {
  const L = new C.LiveLevel(), quiet = [0, 0, 0, 0, 90, 90, 90], loud = [0, 0, 0, 0, 200, 200, 200];
  for (let i = 0; i < 30; i++) L.step(quiet);
  const q = L.step(quiet), l = L.step(loud); assert.ok(l > q + 0.3, `${l} vs ${q}`);
  for (let i = 0; i < 400; i++) { const v = L.step(i % 7 ? loud : quiet); assert.ok(v >= 0 && v <= 1); }
  for (let i = 0; i < 60; i++) L.step(null); assert.equal(L.step(null), 0);
  L.reset(); assert.equal(L.v, 0);
});
test('waveHeights: flat when quiet, taller with level, bounded, deterministic; still look is fixed', () => {
  const env = C.waveEnvelope(120), a = C.waveHeights(env, 0, 0), b = C.waveHeights(env, 1, 0), s1 = C.waveHeights(env, 0.5, 0), s2 = C.waveHeights(env, 0.5, 0);
  assert.equal(env.length, 120); assert.ok(Math.max(...a) <= 0.07); assert.ok(Math.max(...b) > 0.8);
  for (const v of b) assert.ok(v >= 0.06 && v <= 1);
  assert.deepEqual([...s1], [...s2]);
  assert.notDeepEqual([...C.waveHeights(env, 1, 0)], [...C.waveHeights(env, 1, 0.3)]);   // the ripple moves with time
});

// ---- the loop, with a stubbed document / feed ----
function setup({ tv = false, rm = 'off', hidden = false } = {}) {
  const ls = {}, add = (t, f) => (ls[t] ||= []).push(f), fire = t => (ls[t] || []).forEach(f => f());
  const cls = new Set(tv ? ['tv'] : []);
  const ctxCalls = []; const mkCtx = () => ({ setTransform() {}, clearRect() {}, beginPath() { ctxCalls.push('path'); }, roundRect() { ctxCalls.push('bar'); }, rect() { ctxCalls.push('bar'); }, fill() { ctxCalls.push('fill'); } });
  const doc = { hidden, documentElement: { classList: { contains: c => cls.has(c) }, dataset: { rm } },
    createElement: () => { const cv = { style: {}, setAttribute() {}, remove() { cv.removed = true; }, getContext: () => (cv.cx ||= mkCtx()) }; return cv; }, addEventListener: add };
  const rafs = []; let tapOn = 0, tapOff = 0, tapCb = null;
  Object.assign(globalThis, { document: doc, addEventListener: add, devicePixelRatio: 1, performance: { now: () => 0 }, getComputedStyle: () => ({ color: '#b080ff' }),
    requestAnimationFrame: f => rafs.push(f) && rafs.length, cancelAnimationFrame: () => { rafs.length = 0; }, __tap: cb => { tapOn++; tapCb = cb; return () => { tapOff++; }; } });
  delete globalThis.ResizeObserver;
  const mkHost = () => ({ classList: { _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); }, contains(c) { return this._s.has(c); } }, children: [], append(c) { this.children.push(c); }, getBoundingClientRect: () => ({ width: 200, height: 16 }) });
  return { fire, doc, cls, rafs, ctxCalls, mkHost, tap: () => ({ on: tapOn, off: tapOff, cb: tapCb }) };
}
const load = async () => {
  const src = rd('livewave.js').replace("import { spectrumTap } from './viz.js';", 'const spectrumTap = f => globalThis.__tap(f);').replace("'./livecore.js'", JSON.stringify(pathToFileURL(join(js, 'livecore.js')).href));
  return import('data:text/javascript;base64,' + Buffer.from(src + '\n//' + Math.random()).toString('base64'));
};
const frames = (rafs, n, t0 = 1000) => { for (let i = 0; i < n; i++) { const f = rafs.shift(); if (!f) break; f(t0 + i * 40); } };

test('a playing station: the wave is added, the feed is tapped, frames draw, and it stops when the station is off', async () => {
  const E = setup(), W = await load(), host = E.mkHost();
  W.setLiveWave(host, true, true);
  assert.ok(host.classList.contains('lw-on')); assert.equal(host.children.length, 1); assert.equal(E.tap().on, 1);
  frames(E.rafs, 3); assert.ok(E.ctxCalls.filter(c => c === 'fill').length >= 2); assert.ok(E.ctxCalls.includes('bar'));
  E.tap().cb(null, true, [0, 0, 0, 0, 200, 200, 200, 0, 0, 0]); frames(E.rafs, 2);
  W.setLiveWave(host, false, true);
  assert.ok(!host.classList.contains('lw-on')); assert.ok(host.children[0].removed); assert.equal(E.tap().off, 1); assert.equal(E.rafs.length, 0);
});
test('paused: one still frame, no feed, no loop; playing again wakes it', async () => {
  const E = setup(), W = await load(), host = E.mkHost();
  W.setLiveWave(host, true, false); assert.equal(E.tap().on, 0); assert.equal(E.rafs.length, 0); assert.ok(E.ctxCalls.includes('fill'));
  W.setLivePlaying(true); assert.equal(E.tap().on, 1); assert.equal(E.rafs.length, 1);
});
test('Reduce motion on: a static wave, no feed and no loop; switching it off (event) starts the loop', async () => {
  const E = setup({ rm: 'on' }), W = await load(), host = E.mkHost();
  W.setLiveWave(host, true, true); assert.equal(E.tap().on, 0); assert.equal(E.rafs.length, 0); assert.ok(E.ctxCalls.includes('fill'), 'still wave drawn');
  E.doc.documentElement.dataset.rm = 'off'; E.fire('wavwiz:reducemotion'); assert.equal(E.tap().on, 1); assert.equal(E.rafs.length, 1);
});
test('TV page (html.tv): static, like the dial LEDs', async () => {
  const E = setup({ tv: true }), W = await load(), host = E.mkHost();
  W.setLiveWave(host, true, true); assert.equal(E.tap().on, 0); assert.equal(E.rafs.length, 0); assert.ok(E.ctxCalls.includes('fill'));
});
test('hidden page pauses; visibility / focus / pageshow / resume / animwake wake it', async () => {
  for (const ev of ['visibilitychange', 'focus', 'pageshow', 'resume', 'wavwiz:animwake']) {
    const E = setup(), W = await load(), host = E.mkHost();
    W.setLiveWave(host, true, true); assert.equal(E.tap().on, 1);
    E.doc.hidden = true; E.fire('visibilitychange'); E.doc.hidden = true; frames(E.rafs, 1); assert.equal(E.tap().off, 1, 'tap released while hidden'); assert.equal(E.rafs.length, 0);
    E.doc.hidden = false; E.fire(ev); assert.equal(E.tap().on, 2, ev + ' wakes the loop'); assert.equal(E.rafs.length, 1);
  }
});
test('repeat calls with the same state do nothing (called on every position tick)', async () => {
  const E = setup(), W = await load(), host = E.mkHost();
  W.setLiveWave(host, true, true); const n = E.ctxCalls.length, t = E.tap().on, r = E.rafs.length;
  for (let i = 0; i < 20; i++) W.setLiveWave(host, true, true); assert.equal(E.ctxCalls.length, n); assert.equal(E.tap().on, t); assert.equal(E.rafs.length, r); assert.equal(host.children.length, 1);
  const other = E.mkHost(); W.setLiveWave(other, false, true); assert.equal(other.children.length, 0);
});

test('wiring: now.js and mini.js use it for a station only; CSS hides the old line; loop honours the rules', () => {
  const now = rd('now.js'), mini = rd('mini.js'), wave = rd('livewave.js'), css = readFileSync(join(www, 'app.css'), 'utf8');
  assert.match(now, /import \{ isRadio, liveLabel \} from '\.\/livecore\.js'/); assert.match(now, /import \{ setLiveWave \} from '\.\/livewave\.js'/);
  assert.match(now, /live \? \(radio \? liveLabel\(n\) : 'LIVE'\) : ''/);
  assert.match(now, /for \(const x of \[prog, barProg, sProg, pnWave, pnLed, pnEq, phoneSeek\]\) setLiveWave\(x, radio,/);
  for (const el of ['rev', 'sDur', 'phoneDuration', 'pillDur']) assert.ok(new RegExp(`${el}\\.textContent = [^;]*live \\? lab`).test(now) || new RegExp(`${el}[^;]*live \\? lab`).test(now), el);
  assert.doesNotMatch(now.slice(now.indexOf('function tickPos')), /live \? 'LIVE' :/);
  assert.match(mini, /parts\.el2\.textContent = radio \? liveLabel\(n\) : fmtTime\(d\)/); assert.match(mini, /setLiveWave\(parts\.kind === 'line' \? parts\.track/);
  assert.match(wave, /classList\.contains\('tv'\)/); assert.match(wave, /dataset\.rm === 'on'/); assert.match(wave, /visibilitychange/); assert.match(wave, /pageshow/); assert.match(wave, /'resume'/); assert.match(wave, /wavwiz:animwake/);
  assert.match(wave, /FRAME_MS = 33/); assert.match(css, /\.lw-on>:not\(\.livewave\)\{visibility:hidden\}/); assert.match(css, /\.livewave\{[^}]*color:var\(--accent\)/);
});
