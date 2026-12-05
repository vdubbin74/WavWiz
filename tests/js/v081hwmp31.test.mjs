// 0.8.1 HWMP-31: the Volume mixer stays quick and its speaker chevrons stay reliable.
// - volume writes are latest-wins (one request in flight per target, the newest value follows) and never awaited by the UI
// - state refreshes coalesce (a "zones" push + a 1 s tick used to start 5 fetches each, unbounded)
// - the mixer's zone folds are part of the tree signature (a collapse redrew nothing for up to 10 s)
// - each speaker's chevron toggles the drawer that is in the page, also after a push swapped the row; the open state survives
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { installDom, ev } from './minidom.mjs';

const www = process.env.WWW_DIR || new URL('../../src/WavWiz.Server/wwwroot', import.meta.url).pathname;
const js = process.env.JS_DIR || join(www, 'js');
const rd = f => readFileSync(join(js, f), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
installDom();
if (!Element.prototype.nextElementSibling) Object.defineProperty(Element.prototype, 'nextElementSibling', { get() { let n = this.nextSibling; while (n && n.nodeType !== 1) n = n.nextSibling; return n || null; } });
const L = await import(pathToFileURL(join(js, 'latest.js')).href);
const M = await import(pathToFileURL(join(js, 'mixer.js')).href);
const T = await import(pathToFileURL(join(js, 'tree42.js')).href);

test('sendLatest: one in flight per key, calls meanwhile collapse into the newest, which is sent next', async () => {
  const sent = []; let release;
  const slow = v => () => { sent.push(v); return new Promise(r => { release = r; }); };
  const t0 = Date.now();
  const first = L.sendLatest('k', slow(1));
  for (let v = 2; v <= 40; v++) L.sendLatest('k', slow(v));   // a slider drag: 39 more writes while the first has not answered
  assert.ok(Date.now() - t0 < 50, 'never waits for the request (a slow or dead renderer cannot delay the caller)');
  await sleep(0); assert.deepEqual(sent, [1], 'only one request in flight');
  release(); await sleep(10);
  assert.deepEqual(sent, [1, 40], 'the 38 in between were dropped: the newest follows');
  release(); await first;
  assert.equal(L.pendingSends(), 0);
});

test('sendLatest: a request that never answers cannot freeze the slider (STALL), and errors reach onError', async () => {
  const sent = []; const errs = [];
  L.sendLatest('hang', () => { sent.push('a'); return new Promise(() => {}); }, e => errs.push(e), 40);
  L.sendLatest('hang', () => { sent.push('b'); return Promise.resolve(); }, e => errs.push(e), 40);
  await sleep(120); assert.deepEqual(sent, ['a', 'b'], 'the newest goes after the stall');
  const bad = L.sendLatest('err', () => Promise.reject(new Error('boom')), e => errs.push(e.message), 40); await bad; assert.ok(errs.includes('boom'));
  await sleep(60); assert.equal(L.pendingSends(), 0);
});

test('coalesced: any number of calls while one runs make exactly one more run; the promise resolves after that run', async () => {
  let runs = 0, fin = 0; const f = L.coalesced(async () => { runs++; await sleep(30); fin++; });
  const ps = [f(), f(), f(), f(), f(), f(), f()];
  await Promise.all(ps); assert.equal(runs, 2); assert.equal(fin, 2);
  await f(); assert.equal(runs, 3, 'idle again: next call runs at once');
  const g = L.coalesced(async () => { throw new Error('x'); }); const keep = console.error; console.error = () => {}; try { await g(); await g(); } finally { console.error = keep; }
});

test('levelKey: only absolute level writes are latest-wins; toggles and relative moves are never dropped', () => {
  assert.equal(L.levelKey('/zones/7', 'PATCH', { volume: 40 }), 'PATCH /zones/7');
  assert.equal(L.levelKey('/zones/7', 'PATCH', { muted: true }), null);
  assert.equal(L.levelKey('/zones/7', 'PATCH', { volume: 40, muted: false }), null);
  assert.equal(L.levelKey('/groups/3/volume', 'POST', { set: 55 }), 'POST /groups/3/volume');
  assert.equal(L.levelKey('/zones/master', 'POST', { set: 55 }), 'POST /zones/master');
  assert.equal(L.levelKey('/zones/master', 'POST', { delta: 5 }), null);
  assert.equal(L.levelKey('/zones/7/volcap', 'PUT', { cap: 80, locked: true }), 'PUT /zones/7/volcap');
  assert.equal(L.levelKey('/groups/3/mute', 'POST', { muted: true }), null);
  assert.equal(L.levelKey('/zones/7', 'PATCH', undefined), null);
});

test('wiring: act() sends levels latest-wins without awaiting; zone / status refreshes are coalesced; the mixer slider uses sendLatest', () => {
  const main = rd('main.js'), mixer = rd('mixer.js');
  assert.match(main, /const lk = levelKey\(path, method, body\); if \(lk\) \{ sendLatest\(lk, \(\) => api\(path, \{ method, body \}\)[^\n]*return; \}/);
  assert.match(main, /function refreshZones\(\) \{ return \(_rz \|\|= coalesced\(refreshZonesRun\)\)\(\); \}/);
  assert.match(main, /function refreshStatus\(\) \{ return \(_rs \|\|= coalesced\(refreshStatusRun\)\)\(\); \}/);
  assert.match(mixer, /volSpeaker\(z\.id, v\)/); assert.match(readFileSync(join(js, 'volstore.js'), 'utf8'), /sendLatest\(`PATCH \/zones\/\$\{id\}`/);   // HWMP-35: the mixer slider sends through the volume store (same latest-wins key)
  assert.match(mixer, /sendLatest\(`PUT latency/); assert.match(mixer, /sendLatest\(`PUT \/zones\/\$\{z\.id\}\/volcap`/);
});

test('mixer slider input: a drag sends few requests, one at a time, the last value last (dead renderer = request never answers)', async () => {
  const calls = []; let live = 0, maxLive = 0;
  globalThis.fetch = (url, init) => { calls.push({ url, v: JSON.parse(init.body).volume }); live++; maxLive = Math.max(maxLive, live); return new Promise(res => setTimeout(() => { live--; res({ ok: true, text: async () => '{}' }); }, 60)); };
  M.setMixer(true);
  const z = { id: 5, name: 'Onkyo', connected: true, volume: 79, outputs: [] }, vol = M.mixVol({ auth: { role: 'admin' } }, z);
  const inp = vol.querySelector('input'); inp.disabled = false;
  for (let v = 79; v >= 20; v--) { inp.value = String(v); inp.dispatchEvent(ev('input')); if (v % 10 === 0) await sleep(100); }
  await sleep(400);
  assert.ok(calls.length >= 1 && calls.length <= 8, `coalesced: ${calls.length} requests for 60 input events`);
  assert.equal(maxLive, 1, 'one in flight');
  assert.equal(calls.at(-1).v, 20, 'the newest value is what the server ends on');
  assert.equal(z.volume, 20, 'painted at once');
  M.setMixer(false);
});

test('mixer fold: the zone folds of the mode are part of the tree signature', () => {
  assert.equal(typeof T.mxFoldSig, 'function'); assert.equal(T.mxFoldSig(), '');
  const dev = rd('devices.js');
  assert.match(dev, /return a \+ '\|' \+ b \+ '\|' \+ mxFoldSig\(\); \};/);
  assert.match(rd('tree42.js'), /MX_FOLD\.set\(k, !!v\); try \{ window\.dispatchEvent\(new CustomEvent\('wavwiz:devredraw'\)\)/);
});

const S = { auth: { role: 'admin' }, zones: [] };
const mkRow = (z, ctl = {}) => { const row = document.createElement('div'); row.className = 'sp42 mx-sp'; row.setAttribute('data-device-id', String(z.id)); const dr = M.mixDrawer(S, ctl, z); row.append(M.mixChev(z, dr)); return { row, dr }; };
const state = (host, id) => { const row = host.querySelector(`.sp42[data-device-id="${id}"]`), b = row.querySelector('.mx-chev'), d = row.nextElementSibling; return { exp: b.getAttribute('aria-expanded'), open: b.classList.contains('open'), hidden: d.hidden, disabled: !!b.disabled }; };

test('chevron: a dead ("—") speaker and a DLNA renderer both open; the chevron is never disabled', () => {
  M.setMixer(true); const host = document.createElement('div');
  const zs = [{ id: 11, name: 'iPhone 18 Pro', connected: false, volume: 50, outputs: [{ deviceId: 'a', active: true, latencyMs: 0 }] }, { id: 12, name: 'Onkyo', connected: true, volume: 79, kind: 'dlna', outputs: [{ deviceId: 'b', active: true, latencyMs: 0 }] }];
  for (const z of zs) { const { row, dr } = mkRow(z); host.append(row, dr); }
  for (const z of zs) { const st0 = state(host, z.id); assert.equal(st0.disabled, false); assert.equal(st0.hidden, true);
    host.querySelector(`.sp42[data-device-id="${z.id}"] .mx-chev`).click(); const st = state(host, z.id); assert.deepEqual([st.exp, st.open, st.hidden], ['true', true, false], z.name); }
  const dead = host.querySelector('.mx-drawer[data-id="11"]'); assert.equal(dead.querySelector('.mv-delay').disabled, true, 'delay of an offline speaker is off');
  assert.notEqual(dead.querySelector('.mv-cap').disabled, true, 'its Max volume still works (admin)');
  M.setMixer(false);
});

test('chevron: the open state survives a state push that swaps the row (and a stale chevron still toggles the drawer in the page)', () => {
  M.setMixer(true); const host = document.createElement('div'); const z = { id: 21, name: 'Server', connected: true, volume: 79, outputs: [{ deviceId: 'c', active: true, latencyMs: 5 }] };
  const a = mkRow(z); host.append(a.row, a.dr);
  a.row.querySelector('.mx-chev').click(); assert.equal(a.dr.hidden, false, 'opened');
  // a websocket push re-renders: the row is replaced by a fresh one built while the drawer is remembered open; its own drawer is never inserted
  const b = mkRow({ ...z, muted: true }); a.row.replaceWith(b.row);
  assert.equal(b.row.querySelector('.mx-chev').getAttribute('aria-expanded'), 'true', 'the fresh chevron shows the remembered open state');
  assert.equal(host.querySelector('.mx-drawer[data-id="21"]'), a.dr, 'the page still holds the old drawer');
  M.syncMixerDrawers(host); assert.equal(a.dr.hidden, false, 'sync keeps it open');
  b.row.querySelector('.mx-chev').click();   // close from the fresh chevron: must close the drawer that is in the page, not the detached copy
  assert.equal(a.dr.hidden, true, 'the drawer in the page closed'); assert.equal(b.row.querySelector('.mx-chev').getAttribute('aria-expanded'), 'false');
  b.row.querySelector('.mx-chev').click(); assert.equal(a.dr.hidden, false, 'and opens again');
  // drift repair: the DOM says closed while the memory says open
  a.dr.hidden = true; b.row.querySelector('.mx-chev').classList.remove('open'); M.syncMixerDrawers(host);
  assert.equal(a.dr.hidden, false); assert.ok(b.row.querySelector('.mx-chev').classList.contains('open'));
  M.setMixer(false); assert.equal(M.isDrawerOpen(21), false, 'leaving the mode forgets the open drawers');
});

test('chevron: max volume and delay inside the drawer save through latest-wins (same calls as before)', async () => {
  const calls = []; globalThis.fetch = (url, init) => { calls.push({ url: String(url), m: init.method, b: init.body ? JSON.parse(init.body) : null }); return Promise.resolve({ ok: true, text: async () => '{}' }); };
  M.setMixer(true); const z = { id: 31, name: 'Server', playerId: 'p31', connected: true, volume: 79, mine: true, outputs: [{ deviceId: 'd31', active: true, latencyMs: 20 }] };
  const dr = M.mixDrawer({ auth: { role: 'admin' }, zones: [] }, {}, z);
  const cap = dr.querySelector('.mv-cap'); cap.value = '85'; cap.dispatchEvent(ev('input'));
  const dly = dr.querySelector('.mv-delay'); dly.value = '90'; dly.dispatchEvent(ev('input'));
  await sleep(450);
  assert.ok(calls.some(c => c.url.endsWith('/zones/31/volcap') && c.m === 'PUT' && c.b.cap === 85 && c.b.locked === true), 'max volume saved');
  assert.ok(calls.some(c => c.url.includes('/outputs/d31/latency') && c.m === 'PUT' && c.b.latencyMs === 90), 'delay saved');
  M.setMixer(false);
});

test('Roomy: the mixer slides Devices out (it stayed on its bar and showed nothing)', () => {
  const main = rd('main.js');
  assert.match(main, /else if \(desk\?\.classList\.contains\('roomy'\) && !desk\.classList\.contains\('roomyopen'\) && P6\.exp !== 'dev'\) setDevSize\('standard'\);/);
  assert.match(main, /P6\.dev === 'rail' && P6\.exp !== 'dev'\) setDevSize\('standard'\)/, 'the Full rail case is unchanged');
});
