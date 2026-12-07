// 0.8.2: Speaker settings must not bump scroll or steal focus when Delay (or another auto-save row) is nudged.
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
const src = f => readFileSync(join(jsDir, f), 'utf8');
const cssText = () => readFileSync(join(www, 'app.css'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));

test('delay auto-save does not refreshAll; paints pin the scroll position', () => {
  const s = src('spkset.js');
  const delay = s.slice(s.indexOf('const delayRow'), s.indexOf('const fineDelay'));
  assert.doesNotMatch(delay, /refreshAll/);
  assert.match(delay, /wavwiz:zonesdata/);
  assert.match(s, /const pinScroll = fn =>/);
  assert.match(s, /root\._patch = nz => \{ pinScroll/);
  assert.match(s, /function paintDirect\(\) \{ pinScroll/);
  assert.match(s, /preventScroll:\s*true/);
  assert.match(cssText(), /\.spk-saved\[hidden\]\{visibility:hidden;display:inline-block!important/);
});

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
// minidom assigns ev.target; Node's Event makes that a getter, so the page's `new Event(...)` must be mutable.
globalThis.Event = class Event {
  constructor(type, init = {}) { this.type = type; this.bubbles = !!init.bubbles; this.defaultPrevented = false; this.target = null; }
};

const calls = [];
globalThis.fetch = async (url, init = {}) => {
  const body = init.body ? (typeof init.body === 'string' ? JSON.parse(init.body) : init.body) : null;
  calls.push({ url: String(url), m: init.method, b: body });
  const m = (init.method || 'GET').toUpperCase();
  if (m === 'GET') return { ok: true, status: 200, text: async () => '[]', json: async () => [] };
  return { ok: true, status: 200, text: async () => '{}', json: async () => ({ ok: true }) };
};

const V = await import(pathToFileURL(join(jsDir, 'volstore.js')).href);
const SK = await import(pathToFileURL(join(jsDir, 'spkset.js')).href + '?t=' + Date.now());
const z0 = { id: 1, name: 'Kitchen', playerId: 'p1', connected: true, enabled: true, volume: 40, muted: false, volCap: 100, volLocked: false, channel: 'both', outputs: [{ deviceId: 'd1', endpointDbId: 1, active: true, connected: true, latencyMs: 10 }], chosenDeviceId: 'd1' };
const S = { auth: { role: 'admin' }, zones: [z0], groups: [] };
const ctl = { act(path, body, method) { calls.push({ url: path, m: method || 'POST', b: body || null }); return Promise.resolve({ ok: true }); }, refreshAll() { calls.push({ url: 'refreshAll' }); } };

function mount() {
  V.bindVol(S);
  const box = document.createElement('div');
  box.className = 'd42-pane';
  box.scrollTop = 160;
  box.scrollLeft = 0;
  const root = SK.speakerSettings(S, ctl, z0, {});
  box.append(root);
  document.body.append(box);
  return { box, root };
}

test('nudge, slider change, typed value and a follow-up patch leave scrollTop and focus alone', async () => {
  calls.length = 0;
  const { box, root } = mount();
  try {
    await sleep(40);
    const num = root.querySelector('input.spk-num');
    const range = root.querySelector('input[aria-label="Delay / sync offset"]');
    const up = root.querySelector('[data-fine="up"]');
    const vol = root.querySelector('input[aria-label="Volume"]');
    assert.ok(num && range && up && vol, 'delay and volume controls are on the page');
    num.focus();
    assert.equal(document.activeElement, num);
    box.scrollTop = 160;

    up.dispatchEvent(ev('pointerdown', { button: 0 }));
    up.dispatchEvent(ev('pointerup', { button: 0 }));
    assert.equal(box.scrollTop, 160, 'scroll stays after a +/- nudge');
    assert.equal(document.activeElement, num, 'the ms field keeps focus after a nudge');

    box.scrollTop = 160;
    range.value = '12';
    range.dispatchEvent(ev('input'));
    range.dispatchEvent(ev('change'));
    assert.equal(box.scrollTop, 160, 'scroll stays after a slider change');

    box.scrollTop = 160;
    num.value = '13';
    num.dispatchEvent(ev('blur'));
    assert.equal(box.scrollTop, 160, 'scroll stays after a typed value');

    box.scrollTop = 160;
    num.focus();
    root._patch({ ...z0, volume: 41, outputs: [{ ...z0.outputs[0], latencyMs: 13 }] });
    assert.equal(box.scrollTop, 160, 'scroll stays after a live patch (as a zones refresh would)');
    assert.equal(document.activeElement, num, 'focus stays after a live patch');

    box.scrollTop = 160;
    vol.dispatchEvent(ev('input'));
    await sleep(20);
    root._patch({ ...z0, volume: 42 });
    assert.equal(box.scrollTop, 160, 'scroll stays after a volume auto-save patch');

    assert.equal(calls.some(c => c.url === 'refreshAll'), false, 'a delay or volume edit does not call refreshAll');
  } finally {
    try { root._destroy(); } catch { /* */ }
    try { root.remove(); } catch { /* */ }
    try { box.remove(); } catch { /* */ }
  }
});
