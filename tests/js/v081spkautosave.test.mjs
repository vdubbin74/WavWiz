// 0.8.1: Speaker settings auto-save — debounce, last-write coalescing, Revert, failure, wiring.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pathToFileURL } from 'node:url';
import { installDom, ev } from './minidom.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const www = process.env.WW_WWW || process.env.WWW_DIR || join(here, '../../src/WavWiz.Server/wwwroot');
const jsDir = process.env.JS_DIR || join(www, 'js');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const src = f => readFileSync(join(jsDir, f), 'utf8');
const css = () => readFileSync(join(www, 'app.css'), 'utf8');

const A = await import(pathToFileURL(join(jsDir, 'spkautosave.js')).href + '?t=' + Date.now());

test('text debounce: rapid later() sends only the last value; flush sends now; cancel drops it', async () => {
  const got = [];
  const d = A.textDebounce(v => got.push(v), 40);
  d.later(1); d.later(2); d.later(3);
  assert.equal(d.pending, true);
  await sleep(20);
  assert.deepEqual(got, []);
  await sleep(40);
  assert.deepEqual(got, [3]);
  d.later(4);
  d.flush();
  assert.deepEqual(got, [3, 4]);
  assert.equal(d.pending, false);
  d.later(5); d.cancel();
  await sleep(50);
  assert.deepEqual(got, [3, 4]);
});

test('speakerWriter: one in-flight, last write for a key wins, next change retries a failure', async () => {
  const log = [];
  let release, started;
  const gate = new Promise(r => { release = r; });
  const w = A.speakerWriter({
    onSaved: k => log.push('ok:' + k),
    onError: (e, k) => log.push('err:' + k + ':' + e.message)
  });
  const start = new Promise(r => { started = r; });
  w.enqueue('vol', async () => { log.push('run-a'); started(); await gate; });
  await start;   // first write is in flight, then a newer vol replaces anything waiting
  w.enqueue('vol', async () => { log.push('run-b'); });
  w.enqueue('mute', async () => { log.push('run-mute'); });
  release();
  await w.flush();
  assert.ok(log.includes('run-a'));
  assert.ok(log.includes('run-b'));
  assert.ok(log.includes('run-mute'));
  assert.ok(log.includes('ok:vol'));
  assert.ok(log.includes('ok:mute'));
  // the first vol write is superseded — only the last vol reports ok
  assert.equal(log.filter(x => x === 'ok:vol').length, 1);

  let fail = true;
  const w2 = A.speakerWriter({
    onSaved: k => log.push('ok2:' + k),
    onError: (e, k) => log.push('err2:' + k)
  });
  w2.enqueue('eq', async () => { if (fail) throw new Error('no'); });
  await w2.flush();
  assert.equal(w2.failed, true);
  assert.ok(log.includes('err2:eq'));
  fail = false;
  w2.enqueue('eq', async () => {});
  await w2.flush();
  assert.equal(w2.failed, false);
  assert.ok(log.includes('ok2:eq'));
});

test('snapDiff / snapChanged: Revert enablement ignores a still-loading EQ; volume and mute count', () => {
  const z = { name: 'Kitchen', volume: 40, muted: false, volCap: 100, volLocked: false, channel: 'both', outputs: [{ deviceId: 'd1', latencyMs: 10, active: true }] };
  const open = A.snapSpeaker(z, z.outputs[0], null);
  assert.equal(A.snapChanged(open, A.snapSpeaker(z, z.outputs[0], null)), false);
  const mid = A.snapSpeaker({ ...z, volume: 18 }, z.outputs[0], null);
  assert.deepEqual(A.snapDiff(open, mid), ['volume']);
  const withEq = A.snapSpeaker(z, z.outputs[0], { cur: { bass: { gainDb: 2 } } });
  assert.equal(A.snapChanged(open, withEq), false, 'eq still null on one side is not a change');
  assert.equal(A.SAVED_TEXT, 'Saved ✓');
  assert.equal(A.FAIL_TEXT, "Couldn't save, retry");
  assert.equal(A.TEXT_MS, 600);
  assert.equal(A.SAVED_FADE_MS, 1500);
});

test('fieldHold: a touched key is held, then released', () => {
  const h = A.fieldHold(30);
  const t0 = 1_000_000;
  h.touch('delay', t0);
  assert.equal(h.isHeld('delay', t0 + 10), true);
  assert.equal(h.isHeld('volume', t0 + 10), false);
  assert.equal(h.isHeld('delay', t0 + 40), false);
  h.touch('delay', t0);
  h.clear('delay');
  assert.equal(h.isHeld('delay', t0 + 10), false);
});

// ---- wiring: Done/Cancel gone; Close + Revert + Saved; phone back flushes; CSS ----
test('speaker settings wiring: Close and Revert replace Done/Cancel; auto-save helpers are used', () => {
  const s = src('spkset.js');
  assert.match(s, /from '\.\/spkautosave\.js'/);
  assert.match(s, /data-act': 'spk-close'/);
  assert.match(s, /data-act': 'spk-revert'/);
  assert.match(s, /SAVED_TEXT|Saved ✓/);
  assert.doesNotMatch(s, /data-act': 'spk-done'/);
  assert.doesNotMatch(s, /data-act': 'spk-cancel'/);
  assert.match(s, /speakerWriter/);
  assert.match(s, /textDebounce/);
  assert.match(s, /fieldHold/);
});

test('phone sheet Back / Esc flush instead of discarding; outer Done is hidden on a speaker sheet', () => {
  const d = src('devices.js');
  assert.match(d, /endSheetSession\('flush'\)/);
  assert.doesNotMatch(d, /endSheetSession\('discard'\)/);
  assert.match(d, /data-act': 'pd-close'/);
  const c = css();
  assert.match(c, /pd42-sheet:has\(\.spkset\)[\s\S]{0,80}\.pd42-done\{[^}]*display:\s*none/);
});

test('html.handset hides the inner title and Close, but keeps Revert and Saved ✓', () => {
  const s = css();
  const hide = s.match(/html\.handset \.pd42-sheet \.spk-head \.spk-title,html\.handset \.pd42-sheet \.spk-head \.spk-close,html\.handset \.pd42-sheet \.spk-head>\.grow\{([^}]*)\}/);
  assert.ok(hide, 'handset hide rule for title/close/grow');
  assert.match(hide[1], /display:\s*none/);
  assert.doesNotMatch(hide[0], /spk-revert|spk-saved/);
  assert.match(s, /\.spk-saved\{/);
  assert.match(s, /\.spk-saved\.is-err\{/);
});

// ---- live speakerSettings: Revert + failure ----
const document = installDom();
document.defaultView = globalThis;
if (!globalThis.requestAnimationFrame) globalThis.requestAnimationFrame = f => setTimeout(f, 0);
if (!globalThis.cancelAnimationFrame) globalThis.cancelAnimationFrame = t => clearTimeout(t);
if (!globalThis.getComputedStyle) globalThis.getComputedStyle = () => ({ overflowY: 'visible', getPropertyValue: () => '', visibility: 'visible', display: 'block' });
if (!globalThis.matchMedia) globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
if (!globalThis.CSS) globalThis.CSS = { escape: s => String(s) };
if (!globalThis.MutationObserver) globalThis.MutationObserver = class { observe() {} disconnect() {} };
if (!globalThis.ResizeObserver) globalThis.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} };
if (!globalThis.history) globalThis.history = { state: null, pushState() {}, replaceState() {}, back() {} };

const calls = [];
let failNext = null;
globalThis.fetch = async (url, init = {}) => {
  const body = init.body ? (typeof init.body === 'string' ? JSON.parse(init.body) : init.body) : null;
  calls.push({ url: String(url), m: init.method, b: body });
  if (failNext && String(url).includes(failNext)) {
    failNext = null;
    return { ok: false, status: 500, text: async () => 'no', json: async () => { throw new Error('Could not save'); } };
  }
  const m = (init.method || 'GET').toUpperCase();
  if (m === 'GET') return { ok: true, status: 200, text: async () => '[]', json: async () => [] };
  return { ok: true, status: 200, text: async () => '{}', json: async () => ({ ok: true }) };
};

const V = await import(pathToFileURL(join(jsDir, 'volstore.js')).href);
const SK = await import(pathToFileURL(join(jsDir, 'spkset.js')).href + '?t=' + Date.now());
const ctl = { act(path, body, method) { if (failNext && String(path).includes(failNext)) { failNext = null; return Promise.reject(new Error('Could not save')); } calls.push({ url: path, m: method || 'POST', b: body || null }); return Promise.resolve({ ok: true }); }, refreshAll() {} };
const z0 = { id: 1, name: 'Kitchen', playerId: 'p1', connected: true, enabled: true, volume: 40, muted: false, volCap: 100, volLocked: false, channel: 'both', outputs: [{ deviceId: 'd1', endpointDbId: 1, active: true, connected: true, latencyMs: 10 }], chosenDeviceId: 'd1' };
const S = { auth: { role: 'admin' }, zones: [z0], groups: [] };

test('Speaker settings: Revert is off until a change, then restores the opening values and saves them', async () => {
  V.bindVol(S);
  calls.length = 0;
  const root = SK.speakerSettings(S, ctl, z0, {});
  document.body.append(root);
  await sleep(40);
  const revert = root.querySelector('[data-act="spk-revert"]');
  const close = root.querySelector('[data-act="spk-close"]');
  const cap = root.querySelector('input[aria-label="Max volume"]');
  assert.ok(revert && close && cap);
  assert.equal(revert.disabled, true);
  assert.equal(root.querySelector('[data-act="spk-done"]'), null);
  assert.equal(root.querySelector('[data-act="spk-cancel"]'), null);
  cap.value = '70'; cap.dispatchEvent(ev('input')); cap.dispatchEvent(ev('change'));
  assert.equal(cap.value, '70');
  assert.equal(revert.disabled, false, 'Revert is live after a change');
  await sleep(20);
  await root._revertSession();
  assert.equal(cap.value, '100', 'Revert restores the opening max volume');
  assert.ok(calls.some(c => String(c.url).includes('/volcap') && (c.b?.cap === 100 || c.b?.cap === '100' || (c.b && +c.b.cap === 100))), 'Revert saves the opening cap: ' + JSON.stringify(calls.slice(-8)));
  await sleep(20);
  assert.equal(revert.disabled, true, 'Revert turns off after a successful restore');
  root._destroy?.(); root.remove();
});

test('Speaker settings: a failed save keeps the value and shows Couldn\'t save, retry; the next change retries', async () => {
  const z = { ...z0, outputs: z0.outputs.map(o => ({ ...o })) };
  S.zones = [z];
  V.bindVol(S);
  calls.length = 0;
  const root = SK.speakerSettings(S, ctl, z, {});
  document.body.append(root);
  await sleep(40);
  const mute = root.querySelector('.spk-mute');
  failNext = '/zones/1';
  mute.click();
  await sleep(30);
  await root._flushSession?.();
  const st = root.querySelector('.spk-saved');
  assert.ok(st, 'status el');
  assert.match(st.textContent, /Couldn't save, retry/);
  assert.equal(st.classList.contains('is-err'), true);
  assert.equal(mute.getAttribute('aria-pressed'), 'true', 'the new mute value is kept');
  failNext = null;
  mute.click();   // unmute — retries
  await sleep(30);
  await root._flushSession?.();
  assert.equal(st.classList.contains('is-err'), false);
  assert.match(st.textContent, /Saved/);
  root._destroy?.(); root.remove();
});
