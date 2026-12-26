import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { installZone5 } from '../../src/WavWiz.Server/wwwroot/premium/zone5.js';

const www = path.resolve('src/WavWiz.Server/wwwroot/premium');
const css = fs.readFileSync(path.join(www, 'premium.css'), 'utf8');
const cal5Src = fs.readFileSync(path.join(www, 'cal5.js'), 'utf8');
const appSrc = fs.readFileSync(path.join(www, 'app.js'), 'utf8');
const I = n => '<svg data-i="' + n + '"></svg>';

function makeStorage() {
  const m = new Map();
  return {
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: k => m.delete(k),
  };
}

function makeFixture({ inZone = true } = {}) {
  const dev1 = {
    id: 1, name: 'Kitchen', playerId: 'pc-1', volume: 60, muted: false, connected: true, reference: true, channel: 'both',
    activeDeviceId: 'dev-1', outputs: [{ deviceId: 'dev-1', name: 'USB DAC', kind: 'usb', active: true, latencyMs: 10 }]
  };
  const dev2 = {
    id: 2, name: 'Living Room', playerId: 'dlna:tv1', volume: 50, muted: false, connected: true, reference: false, channel: 'both',
    activeDeviceId: 'dlna:tv1', outputs: [{ deviceId: 'dlna:tv1', name: 'LG TV', kind: 'other', active: true, latencyMs: 40 }]
  };
  const g = inZone
    ? { id: 10, name: 'Main', deviceIds: [1, 2], referenceId: 1, volume: 60, houseOffsetMs: 0 }
    : { id: 0, name: 'Speakers', deviceIds: [2], referenceId: null, volume: 50, houseOffsetMs: 0 };
  const S = {
    groups: inZone ? [g] : [],
    devices: [dev1, dev2],
    dsp: {},
  };
  return { S, g, dev1, dev2 };
}

test('PEQ gain input clamps max to +12 dB and min to -24 dB', async () => {
  globalThis.localStorage = makeStorage();
  const { S, g } = makeFixture();
  const listeners = {};
  const rootEl = { addEventListener: (type, fn) => { listeners[type] = fn; }, querySelector: () => null };
  const z5 = installZone5({
    S,
    api: async url => url === '/dsp/presets' ? [] : null,
    esc: s => String(s ?? ''),
    I,
    toast: () => {},
    render: () => {},
    refresh: () => {},
    isPhone: () => false,
    outOf: d => d.outputs[0],
    askName: async () => null,
    menu: () => {},
    openClassic: () => {},
  });
  z5.pickSpeaker(1);
  await z5.load(g, true);
  z5.Z.cur.peq = [{ on: true, type: 'peak', hz: 1000, gainDb: 0, q: 1 }];
  z5.install(rootEl, () => g);

  const mkTarget = val => ({
    classList: { contains: c => c === 'z5in' },
    dataset: { peq: '0', f: 'gainDb' },
    value: String(val),
    closest: () => null,
  });
  listeners.change({ target: mkTarget('24') });
  assert.equal(z5.Z.cur.peq[0].gainDb, 12, 'PEQ boost clamps at +12 dB');
  listeners.change({ target: mkTarget('-30') });
  assert.equal(z5.Z.cur.peq[0].gainDb, -24, 'PEQ cut clamps at -24 dB');
});

test('EQ Lock blocks phone sheet Profile row and Revert button, and tab switch preserves dirty preview', async () => {
  globalThis.localStorage = makeStorage();
  const { S, g } = makeFixture();
  const calls = [];
  const toasts = [];
  let menuOpened = false;
  const z5 = installZone5({
    S,
    api: async (url, opts) => { calls.push({ url, opts }); return url === '/dsp/presets' ? [{ id: 1, name: 'Warm', json: {} }] : {}; },
    esc: s => String(s ?? ''),
    I,
    toast: (m, err) => toasts.push({ m, err }),
    render: () => {},
    refresh: () => {},
    isPhone: () => false,
    outOf: d => d.outputs[0],
    askName: async () => null,
    menu: () => { menuOpened = true; },
    openClassic: () => {},
  });
  z5.pickSpeaker(1);
  await z5.load(g, true);

  // Make an unsaved Sound change
  z5.Z.cur.trimDb = -3.5;
  z5.Z.dirty = true;

  // Switch to Output & sync and back to Sound; force-reload same speaker must NOT drop dirty preview
  await z5.act({ dataset: { z5: 'tab', v: 'output' }, closest: () => null, getBoundingClientRect: () => ({ left: 0, bottom: 0 }) }, null, g);
  assert.equal(z5.Z.tab, 'output');
  await z5.load(g, true);
  assert.equal(z5.Z.dirty, true);
  assert.equal(z5.Z.cur.trimDb, -3.5);
  await z5.act({ dataset: { z5: 'tab', v: 'sound' }, closest: () => null, getBoundingClientRect: () => ({ left: 0, bottom: 0 }) }, null, g);
  assert.equal(z5.Z.cur.trimDb, -3.5);
  assert.equal(z5.Z.dirty, true);

  // Lock EQ for speaker 1
  await z5.act({ dataset: { z5: 'eqlock' }, closest: () => null, getBoundingClientRect: () => ({ left: 0, bottom: 0 }) }, null, g);

  // Sheet HTML marks Profile row and Revert button as locked
  const sheetHtml = z5.sheet(g);
  assert.match(sheetHtml, /data-act="profiles"[^>]*|z5locked[^>]*data-act="profiles"/);
  assert.match(sheetHtml, /z5locked"[^>]*data-act="profiles"|aria-disabled="true" data-act="profiles"/);
  assert.match(sheetHtml, /data-z5="revert"/);
  assert.match(sheetHtml, /ghost z5locked"[^>]*data-z5="revert"[^>]*aria-disabled="true"/);

  // Attempting Profile menu while locked is blocked
  await z5.profile(g, { x: 10, y: 10 });
  assert.equal(menuOpened, false, 'Profile menu must not open while EQ Lock is on');

  // Attempting Revert (even outside .z5eqlk, as in .z5dirty) while locked is blocked
  const beforeRevertCalls = calls.length;
  await z5.act({ dataset: { z5: 'revert' }, closest: () => null, getBoundingClientRect: () => ({ left: 0, bottom: 0 }) }, null, g);
  assert.equal(z5.Z.dirty, true, 'Revert must be blocked while EQ Lock is on');
  assert.equal(z5.Z.cur.trimDb, -3.5);
  assert.equal(calls.length, beforeRevertCalls);
});

test('Phone back arrow saves unsaved Sound changes and ungrouped speaker hides Change the reference', async () => {
  globalThis.localStorage = makeStorage();
  const { S, g } = makeFixture({ inZone: false });
  const saved = [];
  const z5 = installZone5({
    S,
    api: async (url, opts) => {
      if (opts?.method === 'POST' || opts?.method === 'PUT') saved.push({ url, method: opts.method, body: opts.body });
      if (url === '/dsp/presets' && !opts) return [];
      if (url === '/dsp/presets' && opts?.method === 'POST') return { id: 99 };
      return {};
    },
    esc: s => String(s ?? ''),
    I,
    toast: () => {},
    render: () => {},
    refresh: () => {},
    isPhone: () => true,
    outOf: d => d.outputs[0],
    askName: async () => null,
    menu: () => {},
    openClassic: () => {},
  });
  z5.pickSpeaker(2);
  await z5.load(g, true);
  z5.Z.sub = 'speaker';

  const phoneHtml = z5.phone(g);
  const sheetHtml = z5.sheet(g);
  assert.doesNotMatch(phoneHtml, /Change the reference/, 'Phone Speaker page hides Change the reference for ungrouped speaker');
  assert.doesNotMatch(sheetHtml, /Change the reference/, 'Phone sheet hides Change the reference for ungrouped speaker');
  assert.match(phoneHtml, /Not in a zone/);

  // Make dirty edit and tap back arrow -> must save before clearing Z.sub
  z5.Z.cur.bass.gainDb = 3;
  z5.Z.dirty = true;
  await z5.act({ dataset: { z5: 'back' }, closest: () => null, getBoundingClientRect: () => ({ left: 0, bottom: 0 }) }, null, g);
  assert.equal(z5.Z.sub, null);
  assert.equal(z5.Z.dirty, false);
  assert.ok(saved.some(c => c.url === '/dsp/presets' && c.method === 'POST'), 'Back arrow saved preset');
  assert.ok(saved.some(c => c.url.startsWith('/dsp/assignments/') && c.method === 'PUT'), 'Back arrow assigned preset');
});

test('Calibrate buttons pass selected speaker ID and cal5 pre-selects only that speaker', async () => {
  globalThis.localStorage = makeStorage();
  const { S, g } = makeFixture({ inZone: true });
  // Add a 3rd speaker so pre-selecting just speaker 2 is distinguishable from whole zone
  const dev3 = {
    id: 3, name: 'Patio', playerId: 'pc-3', volume: 50, muted: false, connected: true, reference: false, channel: 'both',
    activeDeviceId: 'dev-3', outputs: [{ deviceId: 'dev-3', name: 'DAC 3', kind: 'usb', active: true, latencyMs: 15 }]
  };
  S.devices.push(dev3);
  g.deviceIds.push(3);

  const classicCalls = [];
  const z5 = installZone5({
    S,
    api: async url => url === '/dsp/presets' ? [] : null,
    esc: s => String(s ?? ''),
    I,
    toast: () => {},
    render: () => {},
    refresh: () => {},
    isPhone: () => false,
    outOf: d => d.outputs[0],
    askName: async () => null,
    menu: () => {},
    openClassic: (what, at, targetId) => classicCalls.push({ what, targetId }),
  });
  z5.pickSpeaker(2);
  await z5.load(g, true);
  for (const k of ['cal', 'calphone', 'calear']) {
    await z5.act({ dataset: { z5: k }, closest: () => null, getBoundingClientRect: () => ({ left: 0, bottom: 0 }) }, null, g);
  }
  assert.deepEqual(classicCalls, [
    { what: 'calibrate', targetId: 2 },
    { what: 'calphone', targetId: 2 },
    { what: 'calear', targetId: 2 },
  ]);

  // Verify app.js forwards targetId and cal5.js pre-selects ONLY that speaker (re-picking ref if needed)
  assert.match(appSrc, /function openClassic\(what, at, targetId\)/);
  assert.match(appSrc, /cal5\.open\(og, at, null, targetId != null \? \{ targetId \} : null\)/);
  assert.match(appSrc, /cal5\.phone\(og, at, targetId\)/);
  assert.match(appSrc, /cal5\.ear\(og, at, targetId\)/);
  assert.match(cal5Src, /const tid = prefs && prefs\.targetId != null \? Number\(prefs\.targetId\) : null;/);
  assert.match(cal5Src, /st\.sel = new Set\(tid !== st\.ref \? \[tid\] : \[\]\);/);
  assert.match(cal5Src, /phone: \(g, at, targetId\) => phone\(null, g, at, targetId\)/);
  assert.match(cal5Src, /ear: \(g, at, targetId\) => \{/);
});

test('REW import notes are rendered in Room correction card and Speaker actions buttons wrap in CSS', async () => {
  globalThis.localStorage = makeStorage();
  const { S, g } = makeFixture();
  const z5 = installZone5({
    S,
    api: async url => url === '/dsp/presets' ? [] : null,
    esc: s => String(s ?? ''),
    I,
    toast: () => {},
    render: () => {},
    refresh: () => {},
    isPhone: () => false,
    outOf: d => d.outputs[0],
    askName: async () => null,
    menu: () => {},
    openClassic: () => {},
  });
  z5.pickSpeaker(1);
  await z5.load(g, true);
  z5.Z.cur.room = { enabled: true, name: 'rew.txt', preampDb: -2, bands: [{ type: 'peak', hz: 80, gainDb: -4, q: 3 }] };
  z5.Z.rewNotes = ['Skipped 2 disabled filters', 'Capped at 20 filters'];
  const html = z5.right(g);
  assert.match(html, /z5rewnotes/);
  assert.match(html, /Skipped 2 disabled filters/);
  assert.match(html, /Capped at 20 filters/);

  // roomdel clears notes
  await z5.act({ dataset: { z5: 'roomdel' }, closest: () => null, getBoundingClientRect: () => ({ left: 0, bottom: 0 }) }, null, g);
  assert.equal(z5.Z.rewNotes.length, 0);

  // CSS wraps Speaker actions button row cleanly
  assert.match(css, /.z5spkacts .bts{[^}]*flex-wrap:wrap/);
});
