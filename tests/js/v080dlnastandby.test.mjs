// 0.8.0: Devices three-state (connected / standby / offline) for DLNA speakers, and the eISCP wake toggle.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { installDom, ev } from './minidom.mjs';

const www = process.env.WWW_DIR || new URL('../../src/WavWiz.Server/wwwroot', import.meta.url).pathname;
const js = process.env.JS_DIR || join(www, 'js');
const rd = (p, root = www) => readFileSync(join(root, p), 'utf8');
installDom();
globalThis.window ??= globalThis;
globalThis.addEventListener ??= () => {};
globalThis.removeEventListener ??= () => {};
globalThis.dispatchEvent ??= () => true;
globalThis.CustomEvent ??= class { constructor(t, o) { this.type = t; this.detail = o?.detail; } };

const d = await import(pathToFileURL(join(js, 'devices.js')).href);
const z40 = await import(pathToFileURL(join(js, 'zones40.js')).href);
const base = { id: 1, name: 'TX-NR626', enabled: true, connected: false, outputs: [], playerId: 'dlna:abc', volume: 50 };

test('0.8.0 DLNA standby: externalStateOf, dotClass, tags, status, zoneDot', () => {
  assert.equal(d.STANDBY_TIP, 'Reachable, not accepting audio yet');
  assert.equal(d.externalStateOf({ ...base, externalState: 'connected', connected: true }), 'connected');
  assert.equal(d.externalStateOf({ ...base, externalState: 'standby' }), 'standby');
  assert.equal(d.externalStateOf({ ...base, externalState: 'offline' }), 'offline');
  assert.equal(d.externalStateOf({ ...base, connected: true }), 'connected');
  assert.equal(d.externalStateOf({ ...base, connected: false }), 'offline');

  assert.equal(d.dotClass({ ...base, externalState: 'connected', connected: true }), 'ok');
  assert.equal(d.dotClass({ ...base, externalState: 'standby' }), 'standby');
  assert.equal(d.dotClass({ ...base, externalState: 'offline' }), 'off');

  const tags = d.cardTags3({ ...base, externalState: 'standby' });
  const st = tags.find(t => t.k === 'standby');
  assert.ok(st, 'STANDBY tag present');
  assert.equal(st.text, 'STANDBY');
  assert.equal(st.title, d.STANDBY_TIP);
  assert.ok(!d.cardTags3({ ...base, connected: true, externalState: 'connected' }).some(t => t.k === 'standby'));

  assert.equal(d.statusLine({ ...base, externalState: 'standby' }), 'Standby');
  assert.match(d.statusLine({ ...base, externalState: 'offline' }), /Offline|Last seen/);

  assert.equal(z40.zoneDot([{ connected: true, externalState: 'connected' }]), 'ok');
  assert.equal(z40.zoneDot([{ connected: false, externalState: 'standby' }]), 'standby');
  assert.equal(z40.zoneDot([{ connected: false, externalState: 'offline' }]), 'off');
  assert.equal(z40.zoneDot([{ connected: false, externalState: 'offline' }, { connected: false, externalState: 'standby' }]), 'standby');
});

test('0.8.0 DLNA standby: CSS and Speaker Settings header / wake toggle', () => {
  const css = rd('app.css');
  assert.match(css, /\.dot\.standby\{[^}]*background:var\(--amber\)/);
  assert.match(css, /\.spk-state\.standby\{[^}]*color:var\(--amber\)/);
  assert.match(css, /\.dtag\.standby\{/);

  const spk = rd('js/spkset.js');
  assert.match(spk, /Wake DLNA device when playing/);
  assert.doesNotMatch(spk, /Wake (TV|receiver|speaker) when playing/);
  assert.match(spk, /export function eiscpWakeRow/);
  assert.match(spk, /st === 'standby' \? 'standby'/);
  assert.match(spk, /Reachable, not accepting audio yet/);
  assert.match(spk, /z\.connected \|\| z\.externalState === 'standby'/);
});

test('0.8.0 DLNA: eiscpWakeRow is hidden unless eiscpWake is boolean', async () => {
  const toastCalls = [];
  globalThis.toast = (m) => toastCalls.push(m);
  let patchBody = null;
  const { eiscpWakeRow, wakeLabel, h } = await import(pathToFileURL(join(js, 'spkset.js')).href + '?t=' + Date.now()).catch(async (e) => {
    // speakerSettings pulls many modules; eiscpWakeRow should still import
    throw e;
  });
  const label = 'Wake DLNA device when playing';
  assert.equal(wakeLabel({}), label);
  assert.equal(wakeLabel({ wakeKind: 'tv' }), label);
  assert.equal(wakeLabel({ wakeKind: 'receiver' }), label);
  assert.equal(wakeLabel({ wakeKind: 'speaker' }), label);
  assert.equal(eiscpWakeRow({ ...base }), null);
  assert.equal(eiscpWakeRow({ ...base, eiscpWake: null }), null);
  const row = eiscpWakeRow({ ...base, id: 9, eiscpWake: true }, { can: true, patch: (b) => { patchBody = b; return Promise.resolve({}); } });
  assert.ok(row);
  assert.equal(row.getAttribute('data-act'), 'eiscp-wake');
  assert.match(row.textContent, /Wake DLNA device when playing/);
  const inp = row.querySelector('input[type="checkbox"]');
  assert.equal(inp.checked, true);
  inp.checked = false;
  inp.dispatchEvent(ev('change'));
  await new Promise(r => setTimeout(r, 20));
  assert.deepEqual(patchBody, { eiscpWake: false });

  const tv = eiscpWakeRow({ ...base, id: 10, eiscpWake: true, wakeKind: 'tv' }, { can: true, patch: () => Promise.resolve({}) });
  assert.match(tv.textContent, /Wake DLNA device when playing/);
  const sp = eiscpWakeRow({ ...base, id: 11, eiscpWake: false, wakeKind: 'speaker' }, { can: true, patch: () => Promise.resolve({}) });
  assert.match(sp.textContent, /Wake DLNA device when playing/);
});
