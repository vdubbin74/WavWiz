// 0.8.2 Announce COLD START (first announcement of a series loses its first words): the banner says "Starting microphone…" until real audio flows, the AudioContext is
// created and resumed in the press in parallel with getUserMedia, and no recorded block is ever dropped.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTalker, LIVE_FALLBACK_MS } from '../../src/WavWiz.Server/wwwroot/js/announcetalk.js';
const here = dirname(fileURLToPath(import.meta.url));
const www = process.env.WW_WWW || join(here, '../../src/WavWiz.Server/wwwroot');

function rig({ gumDelay = 0, resumeNever = false } = {}) {
  const log = [], R = { blocks: null, banner: null, now: 1000, timers: [] };
  const env = {
    holdMs: 250, maxMs: 60000, shortHint: 'x', now: () => R.now,
    setTimeout: (f, ms) => { const t = { f, at: R.now + ms, id: R.timers.length }; R.timers.push(t); return t.id; }, clearTimeout: id => { if (R.timers[id]) R.timers[id].dead = true; },
    setInterval: (f, ms) => { const t = { f, at: R.now + ms, every: ms, id: R.timers.length }; R.timers.push(t); return t.id; }, clearInterval: id => { if (R.timers[id]) R.timers[id].dead = true; },
    secure: () => true, insecure() {}, target: () => 'z', label: () => 'Recording for Den', startLabel: () => 'Starting microphone…', targetAlive: () => true, toast: m => log.push('toast:' + m),
    setButton() {}, setSending() {}, level: x => { let p = 0; for (const v of x) p = Math.max(p, Math.abs(v)); return p; }, pcm: x => x.buffer.slice(0),
    showBanner: label => { R.banner = { label, phase: 'starting', setLevel() {}, setPhase(k, t) { this.phase = k; if (t) this.label = t; log.push('banner:' + k); }, close() {} }; log.push('banner:shown:' + label); return R.banner; },
    duck: () => [], hold() {}, restore() {}, audioSession() {}, isHidden: () => false,
    context: () => { log.push('context'); return { ctx: { sampleRate: 48000, resume: () => { log.push('resume'); return resumeNever ? new Promise(() => {}) : Promise.resolve(); }, close() {} }, shared: false }; },
    getUserMedia: () => { log.push('gum:start'); return new Promise(r => setTimeout(() => { log.push('gum:done'); r({ getTracks: () => [{ stop() {} }] }); }, gumDelay)); },
    buildGraph: (ctx, stream, onBlock) => { log.push('graph'); R.blocks = onBlock; return { disconnect() {} }; },
    openWs: () => ({ send() {}, close() {} }),
  };
  return { env, log, R, talker: createTalker(env), tick: ms => { R.now += ms; for (const t of R.timers) if (!t.dead && t.at <= R.now) { if (t.every) { t.at += t.every; t.f(); } else { t.dead = true; t.f(); } } } };
}
const block = v => Float32Array.from({ length: 2048 }, () => v);

test('the banner starts as "Starting microphone…" and only says Recording once non-silent audio arrives; silent blocks are kept, not dropped', async () => {
  const { talker, R, log } = rig();
  talker.start('tap'); assert.match(log.join('|'), /banner:shown:Starting microphone…/);
  await new Promise(r => setTimeout(r, 20));
  assert.equal(talker.state(), 'live'); assert.equal(R.banner.phase, 'starting');
  R.blocks(block(0)); R.blocks(block(0));                     // iOS: the first blocks can be exact zeros while the microphone warms up
  assert.equal(R.banner.phase, 'starting', 'still not Recording on dead air');
  R.blocks(block(0.05));
  assert.equal(R.banner.phase, 'live'); assert.equal(R.banner.label, 'Recording for Den');
  assert.equal(talker.session.samples, 3 * 2048, 'every block (the silent ones too) is part of the clip');
  assert.equal(talker.session.chunks.length, 3);
  talker.cancel();
});

test('a truly silent microphone still says Recording after the fallback time', async () => {
  const { talker, R, tick } = rig();
  talker.start('tap'); await new Promise(r => setTimeout(r, 20)); R.blocks(block(0));
  tick(LIVE_FALLBACK_MS + 1100);
  assert.equal(R.banner.phase, 'live');
  talker.cancel();
});

test('COLD START: the AudioContext is created and resumed in the press, in parallel with getUserMedia (not after it)', async () => {
  const { talker, log } = rig({ gumDelay: 40 });
  talker.start('tap');
  await new Promise(r => setTimeout(r, 90));
  const seq = log.filter(x => ['context', 'resume', 'gum:start', 'gum:done', 'graph'].includes(x));
  assert.deepEqual(seq.slice(0, 2), ['context', 'gum:start'], 'context first, then the microphone request, in the same press');
  assert.ok(seq.indexOf('context') < seq.indexOf('gum:done') && seq.indexOf('resume') < seq.indexOf('gum:done'), 'context + resume happen while the permission / mic is still opening');
  assert.ok(log.includes('graph'));
  talker.cancel();
});

test('a context whose resume never returns does not add to the mic wait (bounded, and parallel)', async () => {
  const { talker, log, tick } = rig({ resumeNever: true });
  talker.start('tap'); await new Promise(r => setTimeout(r, 20));
  assert.ok(!log.includes('graph'), 'waits for the (bounded) resume');
  tick(2100); await new Promise(r => setTimeout(r, 10));
  assert.ok(log.includes('graph'));
  talker.cancel();
});

test('page wiring: start label + amber starting state + live phase in announce.js / app.css', () => {
  const a = readFileSync(join(www, 'js/announce.js'), 'utf8'), css = readFileSync(join(www, 'app.css'), 'utf8');
  assert.match(a, /export const startLabel = \(\) => 'Starting microphone…'/);
  assert.match(a, /class: 'ann-live starting'/); assert.match(a, /if \(kind === 'live'\) \{ el\.classList\.remove\('starting'\)/);
  assert.match(a, /target: \(\) => announceTarget\(loadPref\(\), getApiZone\(\)\), startLabel, label:/);
  assert.match(css, /\.ann-live\.starting \.ann-dot\{/);
});
