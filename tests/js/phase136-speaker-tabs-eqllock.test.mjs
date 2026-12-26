import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { installZone5 } from '../../src/WavWiz.Server/wwwroot/premium/zone5.js';

// Dec 21 2026 (Trevor): Speaker settings consolidated into Sound + Output & sync, four per-speaker controls added to Output & sync,
// ungrouped speakers open without throwing, and an EQ Lock on Sound (desktop + phone) kept per speaker in localStorage.
const prem = path.resolve('src/WavWiz.Server/wwwroot/premium');
const z5src = fs.readFileSync(path.join(prem, 'zone5.js'), 'utf8');
const app = fs.readFileSync(path.join(prem, 'app.js'), 'utf8');
const css = fs.readFileSync(path.join(prem, 'premium.css'), 'utf8');
const I = n => '<svg data-i="' + n + '"></svg>';

const store = new Map();
globalThis.localStorage = { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
globalThis.document = { querySelector: () => null, querySelectorAll: () => [] };

function state() {
  const dev = { id: 7, name: 'Chrome on Linux', playerId: 'web-1', volume: 60, connected: true, channel: 'both', link: 'wifi',
    outputs: [{ deviceId: 'dev-7', name: 'Browser audio', active: true, latencyMs: 0 }] };
  const S = { groups: [], devices: [dev], dsp: {} };
  return { S, dev, g: { id: 0, name: 'Speakers', deviceIds: [7] } };
}
async function panel(tab) {
  const { S, dev, g } = state();
  const calls = [];
  const z = installZone5({ S, api: async (u, o) => { calls.push([u, o]); return u === '/dsp/presets' ? [] : null; }, esc: s => String(s ?? ''), I, toast: () => {}, render: () => {}, refresh: () => {},
    isPhone: () => false, outOf: d => d.outputs[0], askName: async () => null, menu: () => {}, openClassic: () => {}, moveSpeaker: () => {}, forgetSpeaker: () => {} });
  z.pickSpeaker(dev.id);
  await z.load(g, true);
  await new Promise(r => setTimeout(r, 20));
  z.Z.tab = tab;
  return { z, g, S, dev, calls };
}

test('Speaker settings has two tabs: Sound and Output & sync; timing/output aliases map to Output & sync', async () => {
  const { z, g } = await panel('sound');
  const h = z.right(g);
  const tabs = [...h.matchAll(/data-z5="tab" data-v="([a-z]+)">[^]*?<\/span>/g)].map(m => m[1]);
  assert.deepEqual(tabs, ['sound', 'output']);
  assert.match(h, /Output &amp; sync/);
  assert.doesNotMatch(h, /Timing &amp; sync<\/span>/);
  for (const alias of ['timing', 'output', 'outputs']) {
    z.Z.tab = alias;
    const o = z.right(g);
    assert.match(o, /data-v="output" aria-selected="true"|class="on" role="tab" tabindex="0" aria-selected="true" data-z5="tab" data-v="output"/, alias);
    assert.match(o, /Delay \/ sync offset/, alias);
  }
  assert.match(z5src, /case 'tab': Z\.tab = v === 'timing' \|\| v === 'outputs' \? 'output' : v;/);
});

test('Sound tab: Bypass info card gone, Direct (no processing) beside FIR filter, EQ Lock button in the EQ header', async () => {
  const { z, g } = await panel('sound');
  const h = z.right(g);
  assert.doesNotMatch(h, /<h4>Bypass<\/h4>/);
  assert.doesNotMatch(z5src, /<h4>Bypass<\/h4>/);
  const fir = h.indexOf('<h4>FIR filter'), direct = h.indexOf('<h4>Direct (no processing)');
  assert.ok(fir > 0 && direct > fir, 'Direct follows FIR in the same row');
  assert.match(h.slice(h.lastIndexOf('<div class="rg2">', fir), direct), /^<div class="rg2">/);
  for (const t of ['Equalizer · 10 bands', '<h4>Tone<', '<h4>Level<', '<h4>Loudness', '<h4>Parametric EQ', '<h4>Room correction']) assert.ok(h.includes(t), t);
  assert.match(h, /class="btn sm z5lockbtn" role="button"[^>]*data-z5="eqlock"[^>]*>.*Lock<\/span>/);
  assert.doesNotMatch(h, /data-eqlk/);
});

test('Output & sync: Output device, Channel, Delay, Calibrate | Bit-perfect, Connection & sync health, Reference speaker, Speaker; with test sound, Move to zone, Forget speaker', async () => {
  const { z, g, calls } = await panel('output');
  const h = z.right(g);
  const order = [...h.matchAll(/<h4>([^<']+)/g)].map(m => m[1]);
  assert.deepEqual(order, ['Output device', 'Channel', 'Delay / sync offset', 'Calibrate', 'Bit-perfect', 'Connection &amp; sync health', 'Reference speaker', 'Speaker']);
  assert.doesNotMatch(h, /Direct \(no processing\)/);
  assert.match(h, /data-z5="spktest"[^>]*>.*Play test sound/);
  assert.match(h, /data-z5="movezone"[^>]*>Move to zone…/);
  assert.match(h, /data-z5="forget"[^>]*>Forget speaker…/);
  assert.match(h, /data-z5health="7"/);
  assert.ok(calls.some(([u]) => u === '/zones/7/health'), 'fetches GET /zones/{id}/health');
  assert.match(h, /Browser|Wi-Fi/);
  assert.match(css, /html\.handset \.r5 \.z5outcols\{grid-template-columns:1fr\}/);
});

test('EQ Lock: toggles, persists per speaker in localStorage, marks Sound controls locked and blocks edits', async () => {
  store.clear();
  const { z, g, dev } = await panel('sound');
  const ev = { clientX: 10, clientY: 10 };
  const btn = { dataset: { z5: 'eqlock' }, closest: () => null, classList: { add() {}, remove() {} } };
  await z.act(btn, ev, g);
  assert.equal(store.get('wavwiz.premium.eqLock.7'), '1');
  let h = z.right(g);
  assert.match(h, /class="z5eqlk" data-eqlk="1"/);
  assert.match(h, /z5lockbtn on"[^>]*aria-pressed="true"[^>]*>.*Locked<\/span>/);
  assert.match(h, /z5lknote/);
  // a locked Sound control is ignored
  const flat = { dataset: { z5: 'loud' }, closest: sel => sel === '.z5eqlk' ? {} : null };
  z.Z.cur.loudness.enabled = false;
  await z.act(flat, ev, g);
  assert.equal(z.Z.cur.loudness.enabled, false, 'Loudness not toggled while locked');
  await z.act(btn, ev, g);
  assert.equal(store.has('wavwiz.premium.eqLock.7'), false);
  h = z.right(g);
  assert.doesNotMatch(h, /data-eqlk/);
  await z.act(flat, ev, g);
  assert.equal(z.Z.cur.loudness.enabled, true, 'Loudness toggles again when unlocked');
  // per speaker: another speaker is not locked
  store.set('wavwiz.premium.eqLock.8', '1');
  assert.doesNotMatch(z.right(g), /data-eqlk/);
  assert.equal(dev.id, 7);
});

test('EQ Lock on phone Speaker page, phone EQ sub-page and speaker sheet; locked controls pass scrolling through', () => {
  assert.match(z5src, /<div class="z5sec-lbl z5seclock">Sound' \+ lockBtn\(d\)/);
  assert.equal((z5src.match(/z5sublock/g) || []).length, 2, 'phone EQ and filters sub-pages');
  assert.match(z5src, /<h4 class="sec grow">Advanced audio<\/h4>' \+ lockBtn\(d\)/);
  assert.match(z5src, /localStorage\.getItem\(eqLockKey\(d\)\)/);
  assert.match(z5src, /'wavwiz\.premium\.eqLock\.'/);
  assert.match(css, /\.z5eqlk\[data-eqlk\] \[data-z5r\][^}]*pointer-events:none!important;touch-action:pan-y/);
  assert.match(css, /\.z5eqlk\[data-eqlk\] \.z5lockbtn[^}]*pointer-events:auto!important/);
  assert.match(css, /\.z5lockbtn\.on\{[^}]*#f0be50/);
  assert.match(z5src, /if \(el\.closest\('\.z5eqlk\[data-eqlk\]'\)\) return;\s+\/\/ EQ Lock/);
  assert.match(z5src, /if \(el\.closest\('\.z5eqlk\[data-eqlk\]'\)\) return; ev\.preventDefault\(\);/, 'wheel over a locked slider scrolls the page');
});

test('Ungrouped speaker: selSpk tolerates no zone, and zone5 clicks / sliders get a stand-in group', () => {
  assert.match(app, /const selSpk = g => \{ const id = zone5 && zone5\.Z\.spk; if \(!g \|\| id == null\) return null;/);
  assert.match(app, /if \(z5el && zone5 && \(S\.open != null \|\| S\.openSpk != null\)\)/);
  assert.match(app, /zone5\.install\(document, \(\) => S\.open != null \?[^;]*S\.openSpk != null \? \{ id: 0, name: 'Speakers', deviceIds: \[Number\(S\.openSpk\)\] \}/);
  // behaviour of the guard itself
  const speakersOf = g => [].filter(d => (g.deviceIds || []).includes(d.id));
  const zone5 = { Z: { spk: 7 } };
  const selSpk = g => { const id = zone5 && zone5.Z.spk; if (!g || id == null) return null; return speakersOf(g).find(d => String(d.id) === String(id)) || null; };
  assert.equal(selSpk(null), null);
  assert.doesNotThrow(() => selSpk(undefined));
});
