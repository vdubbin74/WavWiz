// 0.8.0 batch 3: DLNA / UPnP tab in the Add speaker sheet, the DLNA speaker tag, and the pure DLNA row helpers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { installDom, ev } from './minidom.mjs';

const www = process.env.WWW_DIR || new URL('../../src/WavWiz.Server/wwwroot', import.meta.url).pathname;
const js = process.env.JS_DIR || join(www, 'js');
const rd = (p, root = www) => readFileSync(join(root, p), 'utf8');
const doc = installDom();
globalThis.window ??= globalThis;
globalThis.addEventListener ??= () => {};
globalThis.removeEventListener ??= () => {};
globalThis.dispatchEvent ??= ev => { /* window listeners */ return true; };
globalThis.CustomEvent ??= class { constructor(t, o) { this.type = t; this.detail = o?.detail; } };
globalThis.requestAnimationFrame ??= f => setTimeout(f, 0);
globalThis.location ??= { origin: 'http://192.168.1.10:8080' };

const calls = [];
let reply = () => ({});
globalThis.fetch = async (url, init = {}) => {
  calls.push({ url: String(url), method: init.method || 'GET', body: init.body ? JSON.parse(init.body) : null });
  const r = reply(url, init) || {};
  const st = r.__status || 200;
  delete r.__status;
  return { ok: st < 400, status: st, json: async () => r, text: async () => JSON.stringify(r) };
};
const tick = (ms = 30) => new Promise(r => setTimeout(r, ms));
const waitFor = async (fn, tries = 60) => {
  for (let i = 0; i < tries; i++) { const v = fn(); if (v) return v; await tick(20); }
  throw new Error('waitFor timeout');
};

const admin = (extra = {}) => ({ auth: { role: 'admin' }, zones: [], groups: [], ...extra });
const addMod = await import(pathToFileURL(join(js, 'addspeaker.js')).href);
const apMod = await import(pathToFileURL(join(js, 'airplaysetup.js')).href);
const csMod = await import(pathToFileURL(join(js, 'castsetup.js')).href);
const dl = await import(pathToFileURL(join(js, 'dlnasetup.js')).href);
const dev = await import(pathToFileURL(join(js, 'devices.js')).href);
const sheet = () => doc.querySelector('.addspk-dlg');
function reset() { addMod._addSpkReset(); apMod._apReset(); csMod._csReset(); dl._dlReset(); doc.body.querySelectorAll('dialog, .addspk-dlg').forEach(el => el.remove()); calls.length = 0; }

test('0.8.0 DLNA: tabs, speaker kind, counts and the DLNA tag', () => {
  assert.deepEqual(addMod.TABS, ['wavwiz', 'browser', 'airplay', 'cast', 'dlna']);
  assert.equal(addMod.TAB_LABEL.dlna, 'DLNA');
  assert.equal(addMod.speakerKind({ playerId: 'dlna:uuid-1' }), 'dlna');
  assert.equal(addMod.speakerKind({ playerId: 'cast:x' }), 'cast');
  assert.equal(addMod.tabNewCount('dlna', { dlDevs: [{ id: 'a' }, { id: 'b', added: true }] }), 1);
  assert.equal(addMod.tabNewCount('cast', { csDevs: [{ id: 'a' }] }), 1, 'Cast count unchanged');
  assert.deepEqual(dev.outputTag({ playerId: 'dlna:uuid-1' }), { k: 'otype dlna', text: 'DLNA', title: 'DLNA / UPnP speaker added from this PC' });
  assert.match(rd('app.css'), /\.dtag\.otype\.dlna/);
});

test('0.8.0 DLNA: pure row helpers', () => {
  assert.deepEqual(dl.dlRow({ added: true }).pick, false);
  assert.equal(dl.dlRow({ model: 'Denon X', address: '10.0.0.2', volume: false }).note, 'Denon X · 10.0.0.2 · No volume control: WavWiz sets the level');
  assert.equal(dl.dlStatus({}, { busy: 'Connecting…' }).text, 'Testing…');
  assert.equal(dl.dlStatus({}, { heard: 'ask' }).text, '✓ Test sound played');
  assert.equal(dl.dlScanView({ phase: 'done', n: 0 }).title, 'No DLNA speakers found');
  assert.equal(dl.dlScanView({ problem: 'x' }).kind, 'err');
  const m = dl.dlMergeRemembered([{ id: 'a', name: 'A' }], [{ playerId: 'dlna:b', name: 'B', connected: false }, { playerId: 'dlna:a', name: 'A2' }, { playerId: 'cast:c' }]);
  assert.deepEqual(m.map(d => [d.id, !!d.remembered]), [['a', false], ['b', true]]);
  assert.equal(dl.dlProblem({ data: { code: 'transport', title: 'T', text: 'x' } }, 'n').code, 'transport');
});

test('0.8.0 DLNA: sheet tab searches, Test asks "Did you hear it?", Add posts the new zone', async () => {
  reset();
  reply = url => {
    if (String(url).includes('/dlna/setup/devices')) return { running: true, devices: [{ id: 'uuid-den', name: 'Denon AVR', address: '10.0.0.62', model: 'Denon AVR', volume: true }] };
    if (String(url).includes('/dlna/setup/test')) return { ok: true, kind: 'DLNA (Denon)', name: 'Denon AVR' };
    if (String(url).includes('/dlna/setup/add')) return { ok: true, id: 'dlna:uuid-den', zoneId: 9, groupId: 4 };
    return {};
  };
  addMod.openAddSpeaker(admin(), { refreshAll() {} }, 'dlna');
  const row = await waitFor(() => sheet()?.querySelector('.apsetup-row[data-kind="dlna"]'));
  assert.ok(calls.some(c => c.url.includes('/dlna/setup/devices?refresh=1')), 'opening the tab searches');
  assert.match(row.textContent, /Denon AVR/); assert.match(row.textContent, /DLNA · UPnP/);
  assert.match(sheet().querySelector('[data-addspk-tab="dlna"]').textContent, /DLNA1/);
  row.querySelector('[data-act="dlna-test"]').dispatchEvent(ev('click'));
  await waitFor(() => sheet().querySelector('[data-act="dlna-heard"]'));
  assert.ok(calls.some(c => c.url.includes('/dlna/setup/test') && c.body.key === 'uuid-den'));
  assert.match(sheet().textContent, /few seconds on a DLNA speaker/);
  sheet().querySelector('[data-act="dlna-heard"]').dispatchEvent(ev('click'));
  const addBtn = await waitFor(() => sheet().querySelector('[data-act="dlna-add"]'));
  addBtn.dispatchEvent(ev('click'));
  await waitFor(() => calls.some(c => c.url.includes('/dlna/setup/add')));
  assert.deepEqual(calls.find(c => c.url.includes('/dlna/setup/add')).body, { key: 'uuid-den', newZone: 'Denon AVR' });
  reset();
});

test('0.8.0 DLNA: closing the sheet leaves a test-only connection', async () => {
  reset();
  reply = url => String(url).includes('/dlna/setup/devices') ? { devices: [{ id: 'k1', name: 'K', address: '10.0.0.5' }] } : { ok: true, kind: 'DLNA speaker' };
  addMod.openAddSpeaker(admin(), {}, 'dlna');
  const row = await waitFor(() => sheet()?.querySelector('.apsetup-row[data-kind="dlna"]'));
  row.querySelector('[data-act="dlna-test"]').dispatchEvent(ev('click'));
  await waitFor(() => sheet().querySelector('[data-act="dlna-heard"]'));
  dl.dlSheetDetach();
  await waitFor(() => calls.some(c => c.url.includes('/dlna/setup/cancel') && c.body.key === 'k1'));
  reset();
});

test('0.8.0 t2286u: tab strip edge fade sides (pure) and CSS', () => {
  assert.deepEqual(addMod.fadeSides(0, 390, 390), { l: false, r: false }, 'fits: no fade');
  assert.deepEqual(addMod.fadeSides(0, 390, 470), { l: false, r: true });
  assert.deepEqual(addMod.fadeSides(40, 390, 470), { l: true, r: true });
  assert.deepEqual(addMod.fadeSides(80, 390, 470), { l: true, r: false });
  const css = rd('app.css');
  assert.match(css, /\.addspk-tabs\.fade-r\{[^}]*mask-image/); assert.match(css, /\.addspk-tabs\.fade-l\{[^}]*mask-image/); assert.match(css, /\.addspk-tabs\.fade-l\.fade-r\{/);
  assert.match(rd('js/addspeaker.js'), /onscroll: ev => tabFade\(/);
});
