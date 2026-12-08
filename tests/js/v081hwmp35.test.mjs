// 0.8.1 HWMP-35 (t2784u, t2788u-t2790u)
// (1) The Volume mixer no longer closes itself ~0.5 s after opening in a window <= 1100 px: the phone Devices page's hide() ran on every zones refresh
//     while that page was not the shown view and ended the mixer. It stays open at every width, through resizes and refreshes, until Done / Esc.
// (2) One client volume store (volstore.js): a zone / Master move shows on every speaker bar at once (the server's own math), a speaker move on its
//     zone bar; a stale server read cannot put a fresh move back; the slider being dragged and an open Max volume / Delay drawer are left alone.
// (3) Right-click / long-press anywhere on a zone box (the "Queue: <Zone>" header too, zones with speakers, empty and folded zones) opens the zone
//     menu; the browser's own menu never shows outside a text field.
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
if (!g0.getComputedStyle) g0.getComputedStyle = () => ({ overflowY: 'visible', getPropertyValue: () => '' });
if (!g0.matchMedia) g0.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
if (!g0.CSS) g0.CSS = { escape: s => String(s) };
if (!g0.MutationObserver) g0.MutationObserver = class { observe() {} disconnect() {} };
if (!g0.history) g0.history = { state: null, pushState() {}, replaceState() {}, back() {} };
g0.innerWidth = 1920; g0.innerHeight = 1080;
{ const P = Object.getPrototypeOf(document.createElement('div')); const d0 = Object.getOwnPropertyDescriptor(P, 'tabIndex');
  Object.defineProperty(P, 'tabIndex', { get() { return this._ti ?? d0.get.call(this); }, set(v) { this._ti = v; }, configurable: true }); }
if (!Object.getOwnPropertyDescriptor(Object.getPrototypeOf(document.createElement('div')), 'nextElementSibling')) Object.defineProperty(Object.getPrototypeOf(document.createElement('div')), 'nextElementSibling', { get() { let n = this.nextSibling; while (n && n.nodeType !== 1) n = n.nextSibling; return n || null; }, configurable: true });

const V = await import(pathToFileURL(join(js, 'volstore.js')).href);
const M = await import(pathToFileURL(join(js, 'mixer.js')).href);
const D = await import(pathToFileURL(join(js, 'devices.js')).href);
const G = await import(pathToFileURL(join(js, 'ctxguard.js')).href);

const calls = [];
globalThis.fetch = async (url, init = {}) => { calls.push({ url: String(url), m: init.method, b: init.body ? JSON.parse(init.body) : null }); return { ok: true, status: 200, text: async () => (init.method && init.method !== 'GET' ? '{}' : '[]') }; };
const ctl = { act(path, body, method) { calls.push({ url: '/api/v1' + path, m: method || 'POST', b: body || null }); }, refreshAll() {}, setDevSize() {}, toggleDev() {}, toggleDevExpanded() {}, redraw() {} };
const spk = (id, extra = {}) => ({ id, name: `Room ${id}`, playerId: `pc-${id}`, connected: true, enabled: true, volume: 50, muted: false, outputs: [{ deviceId: 'd' + id, active: true, latencyMs: 0, connected: true }], room: { state: 'ok' }, ...extra });
const state = () => ({ auth: { role: 'admin' }, view: 'library', zones: [spk(1, { volume: 40 }), spk(2, { volume: 60 }), spk(3, { volume: 30 }), spk(4, { volume: 70 })],
  groups: [{ id: 7, name: 'Basement', deviceIds: [1, 2], now: { state: 'playing', title: 'Song' } }, { id: 8, name: 'Patio', deviceIds: [] }] });
const fire = (el, type, extra = {}) => el.dispatchEvent(ev(type, extra));
const input = (el, v) => { el.value = String(v); fire(el, 'input'); };
const mxIn = (root, id) => root.querySelector(`.mx-vol[data-mx-id="${id}"] input`);
const mxPct = (root, id) => root.querySelector(`.mx-vol[data-mx-id="${id}"] .mx-pct`).textContent;
const zoneIn = root => root.querySelector('section.qb42 .qb42-vol input');
function panel(S) { V.bindVol(S); const p = D.devicesPanel(S, ctl); document.body.append(p.el); p.draw(); return p; }

// ---------------------------------------------------------------- (1) the mixer stays open
test('(1) hide() of the phone Devices page no longer ends the Volume mixer (it ran on every zones refresh in windows <= 1100 px)', () => {
  const dev = rd('devices.js'), i = dev.indexOf('  function hide() {'), body = dev.slice(i, dev.indexOf('\n  }\n', i));
  assert.ok(i > 0); assert.doesNotMatch(body, /setMixer\(false\)/);
  assert.doesNotMatch(dev, /isMixerOpen\(\) && window\.innerWidth <= NARROW_MAX\) setMixer\(false\)/);
});

for (const w of [390, 700, 1000, 1100, 1280, 1920]) {
  test(`(1) the mixer stays open at ${w} px through Devices redraws, zones refreshes and resize events (Done / Esc still close it)`, () => {
    g0.innerWidth = w; const S = state(); const p = panel(S); const v = D.devicesView(S, ctl); document.body.append(v.el);
    M.setMixer(true);
    for (const view of ['library', 'now', 'devices', 'queue']) { S.view = view; v.draw(); p.draw(); for (let k = 0; k < 3; k++) { window.dispatchEvent({ type: 'resize' }); v.draw(); } }
    S.zones = S.zones.map(z => ({ ...z })); v.draw(); p.draw();   // a "zones" push: fresh rows
    assert.equal(M.isMixerOpen(), true, `still open at ${w}px`);
    document.dispatchEvent({ type: 'keydown', key: 'Escape', bubbles: true, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } });
    assert.equal(M.isMixerOpen(), false, 'Esc closes it');
    M.setMixer(true); M.setMixer(false); assert.equal(M.isMixerOpen(), false, 'Done (setMixer false) closes it');
    v.el.remove(); p.el.remove(); g0.innerWidth = 1920;
  });
}

// ---------------------------------------------------------------- (2) the store: server math, holds
test('store: shiftZone mirrors ZoneManager.DevicesVolume (offsets kept below 0 through the virtual levels, room caps applied)', () => {
  assert.deepEqual(V.shiftZone([40, 60], 70).real, [60, 80], 'the average lands on the target, the balance is kept');
  const a = V.shiftZone([10, 50], 0); assert.deepEqual(a.real, [0, 20]); assert.deepEqual(a.virt, [-20, 20]);
  assert.deepEqual(V.shiftZone(a.real, 30, [], a.virt).real, [10, 50], 'back up: the clamped speaker comes back to its offset (Valid virtual levels)');
  assert.deepEqual(V.shiftZone([40, 60], 90, [100, 70]).real, [80, 70], 'a locked max volume caps the write');
  assert.deepEqual(V.shiftZone([], 50), { virt: [], real: [] });
});
test('store: scaleMaster mirrors ZoneManager.Master (proportional to the loudest; from silence all equal the target; caps)', () => {
  assert.deepEqual(V.scaleMaster([40, 80], 40), [20, 40]);
  assert.deepEqual(V.scaleMaster([0, 0], 30), [30, 30]);
  assert.deepEqual(V.scaleMaster([50, 100], 100, [40]), [40, 100]);
});
test('store: a stale /zones read cannot put a fresh local move back for HOLD_MS; after that the server wins', () => {
  const S = state(); V.bindVol(S); const t0 = Date.now();
  V.setLocal({ 1: 77 }, t0);
  const fresh = S.zones.map(z => ({ ...z, volume: z.id === 1 ? 40 : z.volume })); V.reconcile(fresh, t0 + 200);
  assert.equal(fresh[0].volume, 77, 'held');
  const later = S.zones.map(z => ({ ...z, volume: z.id === 1 ? 41 : z.volume })); V.reconcile(later, t0 + V.HOLD_MS + 10);
  assert.equal(later[0].volume, 41, 'server value after the hold'); assert.deepEqual(V.heldIds(t0 + V.HOLD_MS + 10), []);
});
test('store: previewMaster scales one gesture from the levels it started on; volSpeaker caps and sends latest-wins', async () => {
  const S = state(); V.bindVol(S); const t = Date.now();
  V.previewMaster(35, t); V.previewMaster(70, t + 50);
  assert.deepEqual(S.zones.map(z => z.volume), [40, 60, 30, 70], 'back at the start level = the start levels (no drift)');
  S.zones[0].volLocked = true; S.zones[0].volCap = 45; calls.length = 0;
  assert.equal(V.volSpeaker(1, 90, 5), 45); await sleep(40);
  assert.ok(calls.some(c => c.url.endsWith('/zones/1') && c.m === 'PATCH' && c.b.volume === 45));
});

// ---------------------------------------------------------------- (2) live bars in the mixer
afterEach(() => { try { M.setMixer(false); } catch { /* */ } });
test('(2) mixer: moving the ZONE slider moves every speaker bar and % at once (no exit / re-enter)', async () => {
  const S = state(); M.setMixer(true); const p = panel(S);
  assert.equal(zoneIn(p.el).value, '60', 'zone line = the loudest speaker (c469ee1)'); assert.equal(mxIn(p.el, 1).value, '40'); assert.equal(mxIn(p.el, 2).value, '60');
  calls.length = 0; input(zoneIn(p.el), 30);   // 60 -> 30: every speaker x0.5, at once (before any send)
  assert.equal(mxIn(p.el, 1).value, '20'); assert.equal(mxIn(p.el, 2).value, '30');
  assert.equal(mxPct(p.el, 1), '20%'); assert.equal(mxPct(p.el, 2), '30%');
  assert.deepEqual([S.zones[0].volume, S.zones[1].volume], [20, 30], 'the live rows hold the new levels');
  await sleep(250); assert.ok(calls.some(c => c.url.endsWith('/zones/1') && c.b?.volume === 20) && calls.some(c => c.url.endsWith('/zones/2') && c.b?.volume === 30), 'and each speaker is sent its level');
  M.setMixer(false); p.el.remove();
});
test('(2) mixer: a speaker move updates its zone bar, and a server push (another device) repaints the bars in place', () => {
  const S = state(); M.setMixer(true); const p = panel(S); const zb = zoneIn(p.el), row1 = p.el.querySelector('.sp42[data-device-id="1"]');
  input(mxIn(p.el, 1), 20); mxIn(p.el, 1)._volAt = 0;
  assert.equal(zb.value, '60', 'zone line = loudest (20 / 60)'); input(mxIn(p.el, 2), 50); mxIn(p.el, 2)._volAt = 0; assert.equal(zb.value, '50', 'the zone bar follows the speaker');
  const fresh = S.zones.map(z => ({ ...z, volume: z.id === 2 ? 90 : z.volume })); V.reconcile(fresh, Date.now() + V.HOLD_MS + 10); S.zones = fresh; V.paintVolumes();   // after the hold: the server's level
  assert.equal(mxIn(p.el, 2).value, '90'); assert.equal(zb.value, '90');
  assert.equal(p.el.querySelector('.sp42[data-device-id="1"]'), row1, 'patched in place, not re-rendered');
  M.setMixer(false); p.el.remove();
});
test('(2) mixer: the speaker slider being dragged is not clobbered by a zone move; an open Max volume / Delay drawer survives', () => {
  const S = state(); M.setMixer(true); const p = panel(S);
  p.el.querySelector('.sp42[data-device-id="2"] .mx-chev').click();
  const dr = p.el.querySelector('.mx-drawer[data-id="2"]'); assert.equal(dr.hidden, false, 'drawer open');
  const s1 = mxIn(p.el, 1); input(s1, 25);   // the user is moving speaker 1 right now
  input(zoneIn(p.el), 80);
  assert.equal(s1.value, '25', 'the dragged slider keeps the value under the finger');
  assert.equal(p.el.querySelector('.mx-drawer[data-id="2"]'), dr, 'same drawer node'); assert.equal(dr.hidden, false, 'still open');
  M.syncMixerDrawers(p.el); assert.equal(p.el.querySelector('.mx-drawer[data-id="2"]').hidden, false, 'still open after a drawer sync');
  M.setMixer(false); p.el.remove();
});
test('(2) Devices: the Master slider and a zone move repaint the plain speaker % and the zone bar without a re-render', () => {
  const S = state(); const p = panel(S); const pct = id => p.el.querySelector(`.sp42[data-device-id="${id}"] .sp42-v`).textContent;
  const master = p.el.querySelector('.dvol-master input'); assert.ok(master, 'master slider');
  input(master, 35);   // loudest on = 70 -> x0.5
  assert.equal(pct(1), '20%'); assert.equal(pct(2), '30%'); assert.equal(zoneIn(p.el).value, '30');
  p.el.remove();
});
test('(2) wiring: refreshZones reconciles + paints in place; the mixer and the zone / master bars go through the store', () => {
  const main = rd('main.js'), tree = rd('tree42.js'), mixer = rd('mixer.js'), dev = rd('devices.js');
  assert.match(main, /reconcileVol\(z\); S\.zones = z; S\.groups = g;[^\n]*paintVolumes\(\);/);
  assert.match(main, /bindVol\(S\);/);
  assert.match(mixer, /volSpeaker\(z\.id, v\)/); assert.match(mixer, /return watchVol\(wrap,/);
  assert.match(tree, /const lm = unlocked\(livePhoneMs\(\)\); phoneWriter\.apply\(lm, \+bar\.vol\.value\); touched\(lm\.map\(z => z\.id\)\); \}\);/); assert.match(tree, /watchVol\(bar\.wrap, \(\) => \{? ?bar\.patch\(boxLevel\(\), phoneCap\)/);
  assert.match(dev, /previewMaster\(\+ev\.target\.value\)/);
  assert.match(rd('media.js'), /previewMaster\(next\)/);
});

// ---------------------------------------------------------------- (3) zone menus + the browser menu guard
const ctxItems = () => [...document.querySelectorAll('.ctxmenu .ctx-item')].map(i => i.textContent.trim());
const clearCtx = () => document.querySelectorAll('.ctxmenu').forEach(m => m.remove());
const rclick = el => { const e = ev('contextmenu', { clientX: 5, clientY: 5, target: el }); el.dispatchEvent(e); return e; };
test('(3) right-click on the "Queue: <Zone>" header / padding of a zone WITH speakers opens the zone menu (not the browser menu)', () => {
  const S = state(); const p = panel(S); clearCtx();
  for (const sel of ['section.qb42 .qb42-trow', 'section.qb42 .qb42-head', 'section.qb42 .qb42-t']) {
    clearCtx(); const e = rclick(p.el.querySelector(sel));
    assert.ok(e.defaultPrevented, sel + ': browser menu blocked'); assert.ok(ctxItems().includes('Mute'), sel + ': zone menu ' + ctxItems().join('/'));
  }
  clearCtx(); rclick(p.el.querySelector('section.qb42 .sp42[data-device-id="1"] .sp42-nt'));
  assert.ok(ctxItems().some(t => /Move to zone/.test(t)), 'a speaker row keeps its own speaker menu');
  clearCtx(); p.el.remove();
});
test('(3) empty zones and the Unassigned speakers: right-click opens their menu', () => {
  const S = state(); const p = panel(S); clearCtx();
  const empty = p.el.querySelector('section.qb42.empty42[data-leader-id="8"]'); assert.ok(empty, 'empty zone box');
  const e = rclick(empty); assert.ok(e.defaultPrevented); assert.ok(ctxItems().includes('Mute') || ctxItems().length > 0, 'empty zone menu');
  clearCtx(); const un = p.el.querySelector('.un42 .sp42[data-device-id="3"]'); assert.ok(un, 'unassigned row'); rclick(un);
  assert.ok(ctxItems().length > 0, 'unassigned speaker menu'); clearCtx(); p.el.remove();
});
test('(3) phone: a still long-press on the zone header (zone with speakers) opens the zone menu; moving the finger (a drag) does not', async () => {
  document.documentElement.classList.add('handset');
  const S = state(); const p = panel(S); clearCtx();
  const head = p.el.querySelector('section.qb42 .qb42-t');
  head.dispatchEvent(ev('pointerdown', { pointerType: 'touch', clientX: 10, clientY: 10 })); await sleep(650);
  assert.ok(ctxItems().includes('Mute'), 'long-press = zone menu: ' + ctxItems().join('/'));
  clearCtx();
  head.dispatchEvent(ev('pointerdown', { pointerType: 'touch', clientX: 10, clientY: 10 })); head.dispatchEvent(ev('pointermove', { pointerType: 'touch', clientX: 40, clientY: 10 })); await sleep(650);
  assert.equal(ctxItems().length, 0, 'a moved finger is a drag, not a menu');
  const row = p.el.querySelector('section.qb42 .sp42[data-device-id="1"] .sp42-nt');
  row.dispatchEvent(ev('pointerdown', { pointerType: 'touch', clientX: 10, clientY: 10 })); await sleep(650);
  assert.ok(ctxItems().some(t => /Move to zone/.test(t)), 'a speaker row long-press keeps the speaker menu (one menu, not the zone one too)');
  clearCtx(); document.documentElement.classList.remove('handset'); p.el.remove();
});
test('(3) every zone box shape wires the zone menu on the whole box (regression guard for a53c022 wiring only the inner card)', () => {
  const tree = rd('tree42.js');
  assert.match(tree, /const boxCtx = \(b, el\) => \{ zoneCtx\(b\.leader, el\); return el; \};/);
  assert.match(tree, /const boxEls = model\.boxes\.map\(b => \[rank\(b\), boxCtx\(b, rank\(b\) === 2 \? \(b\.kind === 'linked' \? linkedEmptyBox\(b\) : emptyBox\(b\.leader, false, b\)\) : queueBox\(b\)\),/, 'queue / folded / offline / empty / linked-empty boxes all go through it');
});
test('(3) guard: the browser menu only opens in a text field; anything a WavWiz menu handled stays handled', () => {
  const mk = (tag, attrs = {}) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
  assert.equal(G.nativeMenuOk(mk('div')), false);
  assert.equal(G.nativeMenuOk(mk('input')), true); assert.equal(G.nativeMenuOk(mk('input', { type: 'search' })), true);
  assert.equal(G.nativeMenuOk(mk('input', { type: 'range' })), false, 'a volume slider is not a text field');
  assert.equal(G.nativeMenuOk(mk('input', { type: 'text', disabled: '' })), false);
  assert.equal(G.nativeMenuOk(mk('textarea')), true);
  const ce = mk('div', { contenteditable: 'true' }), inner = mk('span'); ce.append(inner); assert.equal(G.nativeMenuOk(inner), true);
  const ls = []; const win = { addEventListener: (t, f) => ls.push([t, f]) };
  assert.equal(G.installCtxGuard(win), true); assert.equal(G.installCtxGuard(win), false, 'once');
  const run = target => { const e = { type: 'contextmenu', target, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } }; ls[0][1](e); return e.defaultPrevented; };
  assert.equal(run(mk('div')), true, 'blocked on a plain area (Back / Refresh / Print / Inspect never show)');
  assert.equal(run(mk('input')), false, 'a text field keeps copy / paste');
  assert.match(rd('main.js'), /installCtxGuard\(\);/);
});
