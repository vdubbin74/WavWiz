import './stoptimers.mjs';   // HWMP-173: must be first, so every timer an app module starts is tracked
import { after as hwmp173After } from 'node:test';
import { stopTrackedTimers } from './stoptimers.mjs';
// 0.8.1 HWMP-35 rest (t2792u): the remaining volume controls use the shared store (volstore.js).
// Now Playing (this-device + selected-zone sliders), the Jukebox zone bar, and Speaker settings Volume
// all move every other bar at once; Revert on Speaker settings restores the opening level; a drag in
// progress is not overwritten; a fixed 100 % bit-perfect speaker is never moved (HWMP-36).
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { installDom, ev } from './minidom.mjs';

const www = process.env.WWW_DIR || new URL('../../src/WavWiz.Server/wwwroot', import.meta.url).pathname;
const js = process.env.JS_DIR || join(www, 'js');
const rd = f => readFileSync(join(js, f), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const document = installDom(); document.defaultView = globalThis;
const g0 = globalThis;
if (!g0.requestAnimationFrame) g0.requestAnimationFrame = f => setTimeout(f, 0);
if (!g0.cancelAnimationFrame) g0.cancelAnimationFrame = t => clearTimeout(t);
if (!g0.getComputedStyle) g0.getComputedStyle = () => ({ overflowY: 'visible', getPropertyValue: () => '', visibility: 'visible', display: 'block' });
if (!g0.matchMedia) g0.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
if (!g0.CSS) g0.CSS = { escape: s => String(s) };
if (!g0.MutationObserver) g0.MutationObserver = class { observe() {} disconnect() {} };
if (!g0.ResizeObserver) g0.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} };
if (!g0.history) g0.history = { state: null, pushState() {}, replaceState() {}, back() {} };
g0.innerWidth = 1920; g0.innerHeight = 1080;
{ const P = Object.getPrototypeOf(document.createElement('div'));
  Object.defineProperty(P, 'tabIndex', { get() { return this._ti ?? 0; }, set(v) { this._ti = v; }, configurable: true });
  // this-device sliders were taken out of the play bars (0.4.8 F54) but still exist in memory and stay hooked to the store
  const cn = Object.getOwnPropertyDescriptor(P, 'className');
  Object.defineProperty(P, 'className', {
    get() { return cn.get.call(this); },
    set(v) { cn.set.call(this, v); if (String(v).split(/\s+/).includes('myvol') && !globalThis.__myvols.includes(this)) globalThis.__myvols.push(this); },
    configurable: true, enumerable: true
  });
}
globalThis.__myvols = [];
const origCE = document.createElement.bind(document);
document.createElement = function (t) {
  const el = origCE(t);
  const cl = el.classList;
  if (cl && !cl[Symbol.iterator]) cl[Symbol.iterator] = function* () { yield* cl._get(); };
  if (el.style && !el.style.getPropertyValue) { el.style.getPropertyValue = () => ''; el.style.getPropertyPriority = () => ''; }
  return el;
};

const V = await import(pathToFileURL(join(js, 'volstore.js')).href);
const M = await import(pathToFileURL(join(js, 'mixer.js')).href);
const D = await import(pathToFileURL(join(js, 'devices.js')).href);
const SK = await import(pathToFileURL(join(js, 'spkset.js')).href);
const N = await import(pathToFileURL(join(js, 'now.js')).href);
const Z40 = await import(pathToFileURL(join(js, 'zones40.js')).href);

const calls = [];
globalThis.fetch = async (url, init = {}) => {
  calls.push({ url: String(url), m: init.method, b: init.body ? (typeof init.body === 'string' ? JSON.parse(init.body) : init.body) : null });
  return { ok: true, status: 200, text: async () => '[]', json: async () => [] };
};
const ctl = { act(path, body, method) { calls.push({ url: path, m: method || 'POST', b: body || null }); }, refreshAll() {}, go() {}, openEq() {}, runShortcut() {}, goHome() {}, setDevSize() {}, toggleDev() {}, toggleDevExpanded() {}, redraw() {} };
const out = (id, extra = {}) => ({ deviceId: 'd' + id, active: true, latencyMs: 0, connected: true, ...extra });
const spk = (id, extra = {}) => ({ id, name: `Room ${id}`, playerId: 'p' + id, connected: true, enabled: true, volume: 50, muted: false, outputs: [out(id)], room: { state: 'ok' }, ...extra });
const bpOut = (id) => out(id, { bitPerfect: true, bitPerfectVolume: 'fixed', bitPerfectState: 'Bit-perfect 44.1 kHz (exclusive)' });
const fire = (el, type, extra = {}) => el.dispatchEvent(ev(type, extra));
const input = (el, v) => { el.value = String(v); fire(el, 'input'); };
const mxIn = (root, id) => root.querySelector(`.mx-vol[data-mx-id="${id}"] input`);
const mxPct = (root, id) => root.querySelector(`.mx-vol[data-mx-id="${id}"] .mx-pct`)?.textContent;
function state(extra = {}) {
  return { auth: { role: 'admin' }, view: 'library', now: { state: 'playing', title: 'Song', artist: 'A', durationMs: 120000, positionMs: 1000, item: { title: 'Song', artist: 'A' } }, queue: [],
    zones: [spk(1, { volume: 40, mine: true, playerId: 'me' }), spk(2, { volume: 80 }), spk(3, { volume: 30 })],
    groups: [{ id: 7, name: 'Basement', deviceIds: [1, 2], now: { state: 'playing', title: 'Song' } }],
    jb: { own: true, showInDevices: true, running: true, deviceIds: [3], now: { state: 'stopped' } }, ...extra };
}
function panel(S) { V.bindVol(S); const p = D.devicesPanel(S, ctl); document.body.append(p.el); p.draw(); return p; }

afterEach(() => { try { M.setMixer(false); } catch { /* */ } document.querySelectorAll('.spkset, .devpanel, .nowcol, .np-ctlpanel, .ctxmenu').forEach(e => e.remove?.()); });

// ---------------------------------------------------------------- store: locked speakers
test('store: volSpeaker and setLocal refuse to move a fixed 100 % bit-perfect speaker', () => {
  const S = state(); S.zones[0].outputs = [bpOut(1)]; V.bindVol(S);
  assert.equal(V.shownLevel(S.zones[0]), 100); assert.equal(S.zones[0].volume, 40);
  assert.equal(V.volSpeaker(1, 10), 100); assert.equal(S.zones[0].volume, 40, 'saved level kept');
  V.setLocal({ 1: 15, 2: 50 }); assert.equal(S.zones[0].volume, 40); assert.equal(S.zones[1].volume, 50);
  assert.deepEqual(V.unlocked(S.zones).map(z => z.id), [2, 3]);
});

// ---------------------------------------------------------------- wiring
test('wiring: Now Playing, Jukebox and Speaker settings go through the volume store', () => {
  const now = rd('now.js'), tree = rd('tree42.js'), spk = rd('spkset.js');
  assert.match(now, /volSpeaker\(z\.id, v\)/);
  assert.match(now, /watchVol\(r, \(\) => \{ const z = me\(\)/);
  assert.match(now, /for \(const \[i, z\] of base\.zs\.entries\(\)\) volSpeaker\(z\.id, next\[i\]\)/);
  assert.match(now, /const live = unlocked\(zs\)/);
  assert.match(now, /watchVol\(wrap, \(\) => drawZoneVol\(\)/);
  assert.match(now, /syncVol\(z \? shownLevel\(z\) : 0\)/);
  assert.match(tree, /const lm = unlocked\(phoneZoneMembers\(S\.zones, jbIdsLive\(\)\)\); jbWriter\.apply/);
  assert.match(tree, /watchVol\(bar\.wrap, \(\) => bar\.patch\(jbLevel\(\), null\)/);
  assert.match(tree, /const lm = unlocked\(livePhoneMs\(\)\)/);
  assert.match(spk, /setLocal\(\{ \[z\.id\]: v \}\); putVolRaw\(v\)/);
  assert.match(spk, /setLocal\(\{ \[z\.id\]: z\.volume \}\)/);
  assert.match(spk, /watchVol\(vol,/);
  assert.match(spk, /if \(volLocked\) return/);
});

// ---------------------------------------------------------------- Jukebox zone bar
test('Jukebox zone bar: a move updates its speaker bar at once, and a speaker move updates the Jukebox bar; a drag is not overwritten', () => {
  const S = state(); M.setMixer(true); const p = panel(S);
  const jbBar = p.el.querySelector('section.qb42.jb42 .qb42-vol input');
  assert.ok(jbBar, 'Jukebox volume bar is in the tree');
  assert.equal(+jbBar.value, 30, 'level = the one Jukebox speaker');
  input(jbBar, 60);
  assert.equal(S.zones[2].volume, 60); assert.equal(mxIn(p.el, 3).value, '60'); assert.equal(mxPct(p.el, 3), '60%');
  jbBar._volAt = 0; input(mxIn(p.el, 3), 15); mxIn(p.el, 3)._volAt = 0; V.paintVolumes();
  assert.equal(+jbBar.value, 15, 'the Jukebox bar follows the speaker');
  // a drag in progress on the Jukebox bar is not clobbered by a speaker move
  input(jbBar, 40);
  S.zones[2].volume = 99; V.paintVolumes();
  assert.equal(+jbBar.value, 40, 'busy Jukebox slider keeps the value under the finger');
  p.el.remove();
});
test('Jukebox / zone move skips a fixed bit-perfect speaker in that zone', () => {
  const S = state(); S.zones[2].outputs = [bpOut(3)]; S.zones[2].volume = 30; V.bindVol(S);
  M.setMixer(true); const p = panel(S);
  const jbBar = p.el.querySelector('section.qb42.jb42 .qb42-vol input');
  input(jbBar, 80);
  assert.equal(S.zones[2].volume, 30, 'locked Jukebox speaker not scaled');
  assert.equal(V.shownLevel(S.zones[2]), 100);
  p.el.remove();
});

// ---------------------------------------------------------------- Speaker settings Revert / auto-save
async function openSheet(S, z) {
  V.bindVol(S);
  const root = SK.speakerSettings(S, ctl, z, {});
  document.body.append(root);
  await sleep(40);   // loadReal finishes and takeSnap() captures the opening level
  return root;
}
test('Speaker settings: a Volume drag previews every other bar live; Revert restores the opening level everywhere', async () => {
  const S = state(); M.setMixer(true); const p = panel(S);
  const root = await openSheet(S, S.zones[0]);
  const inp = root.querySelector('input[aria-label="Volume"]'), revert = root.querySelector('[data-act="spk-revert"]');
  assert.equal(inp.value, '40'); assert.equal(revert.disabled, true);
  input(inp, 18);
  assert.equal(S.zones[0].volume, 18, 'live row already at the preview');
  assert.equal(mxIn(p.el, 1).value, '18', 'the mixer follows while dragging');
  assert.equal(revert.disabled, false, 'Revert is live');
  await root._revertSession();
  assert.equal(S.zones[0].volume, 40, 'Revert restores the saved level');
  mxIn(p.el, 1)._volAt = 0; V.paintVolumes();
  assert.equal(mxIn(p.el, 1).value, '40', 'other bars snap back');
  assert.equal(inp.value, '40', 'the sheet slider snaps back');
  p.el.remove(); root.remove();
});
test('Speaker settings: auto-save keeps the new level; an external move paints the idle slider; a drag in progress is not overwritten', async () => {
  const S = state(); M.setMixer(true); const p = panel(S);
  const root = await openSheet(S, S.zones[0]);
  const inp = root.querySelector('input[aria-label="Volume"]');
  input(inp, 27); await root._commitSession();
  assert.equal(S.zones[0].volume, 27); assert.equal(mxIn(p.el, 1).value, '27');
  // idle sheet: a mixer move paints the Speaker settings slider
  input(mxIn(p.el, 1), 55); mxIn(p.el, 1)._volAt = 0; V.paintVolumes();
  assert.equal(+inp.value, 55, 'external update paints the idle sheet');
  // mid-drag: not clobbered
  input(inp, 12);
  S.zones[0].volume = 90; V.paintVolumes();
  assert.equal(+inp.value, 12, 'the slider being dragged is left alone');
  p.el.remove(); root.remove();
});
test('Speaker settings: a locked bit-perfect Volume bar stays at 100 % and is not moved by the store', async () => {
  const S = state(); S.zones[0].outputs = [bpOut(1)];
  const root = await openSheet(S, S.zones[0]);
  const inp = root.querySelector('input[aria-label="Volume"]');
  // paintDirect / paintVolLock runs after loadReal
  assert.equal(inp.value, '100'); assert.equal(inp.disabled, true);
  assert.equal(S.zones[0].volume, 40, 'saved level kept under the lock');
  input(inp, 20);
  assert.equal(S.zones[0].volume, 40, 'putVol is a no-op while locked');
  V.setLocal({ 1: 10 }); assert.equal(S.zones[0].volume, 40);
  root.remove();
});

// ---------------------------------------------------------------- Now Playing
function mountNow(S) {
  globalThis.__myvols = [];
  V.bindVol(S);
  Z40.init(S, ctl);
  Z40.select('g:7');
  const n = N.createNow(S, ctl);
  document.body.append(n.el);
  // skip n.draw() (art / generated-cover needs a real DOM); drawMine paints the volume sliders
  // this-device sliders are built but not mounted (0.4.8 F54); append them so watchVol can paint
  for (const r of globalThis.__myvols) if (!r.isConnected) document.body.append(r);
  n.drawMine?.();
  return n;
}
test('Now Playing this-device slider: a move updates the mixer bar, a store move paints the slider, a drag is not overwritten; locked stays at 100', () => {
  const S = state(); M.setMixer(true); const p = panel(S);
  let n;
  try { n = mountNow(S); } catch (e) { assert.ok(false, 'createNow: ' + e.message); }
  const mine = [...document.querySelectorAll('.myvol'), ...globalThis.__myvols].filter((x, i, a) => a.indexOf(x) === i);
  assert.ok(mine.length >= 1, 'this-device sliders exist (' + mine.length + ')');
  const r = mine[0];
  if (!document.body.contains(r)) document.body.append(r);
  input(r, 25);
  assert.equal(S.zones[0].volume, 25); assert.equal(mxIn(p.el, 1).value, '25');
  input(mxIn(p.el, 1), 44); mxIn(p.el, 1)._volAt = 0;
  for (const x of mine) x._volAt = 0;
  V.paintVolumes();
  assert.equal(+r.value, 44, 'the Now Playing slider follows the mixer');
  input(r, 11);
  S.zones[0].volume = 99; V.paintVolumes();
  assert.equal(+r.value, 11, 'a drag in progress is not overwritten');
  // locked this-device slider stays at 100 and is not moved
  S.zones[0].outputs = [bpOut(1)]; S.zones[0].volume = 40; r._volAt = 0; V.paintVolumes();
  assert.equal(+r.value, 100); assert.equal(r.disabled, true);
  input(r, 20); assert.equal(S.zones[0].volume, 40, 'locked this-device slider does not write');
  p.el.remove();
});
test('Now Playing zone slider: a zone move updates every speaker bar, a speaker move updates the zone bar, locked speakers are skipped', () => {
  const S = state(); M.setMixer(true); const p = panel(S);
  try { mountNow(S); } catch (e) { assert.ok(false, 'createNow: ' + e.message); }
  const r = document.querySelector('.np-zvol');
  assert.ok(r, 'selected-zone slider exists');
  assert.equal(r.disabled, false, 'zone slider is enabled once a zone is selected');
  input(r, 20);
  assert.equal(S.zones[0].volume, 10, '40 scaled 80->20 => x0.25 → 10');
  assert.equal(S.zones[1].volume, 20);
  assert.equal(mxIn(p.el, 1).value, '10'); assert.equal(mxIn(p.el, 2).value, '20');
  input(mxIn(p.el, 2), 8); mxIn(p.el, 2)._volAt = 0; r._volAt = 0; V.paintVolumes();
  // zone level = max of members (10 and 8) = 10
  assert.equal(+r.value, 10, 'zone bar follows a speaker move, got ' + r.value);
  // a locked member is left alone when the zone bar moves
  S.zones[0].outputs = [bpOut(1)]; S.zones[0].volume = 10; S.zones[1].volume = 40; r._volAt = 0; V.paintVolumes();
  input(r, 20);
  assert.equal(S.zones[0].volume, 10, 'locked zone member is not scaled');
  assert.equal(S.zones[1].volume, 20, 'unlocked member scales 40->20');
  p.el.remove();
});

// HWMP-173: every check above passed, but app timers (slider-fill sweep, setup poll, calibration poll, viz feed) kept the
// process alive until the 120 s timeout. Clear them once the file's tests are done so the file exits.
hwmp173After(() => { stopTrackedTimers(); });
