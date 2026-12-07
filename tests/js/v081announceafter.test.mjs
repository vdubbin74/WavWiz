// 0.8.1 (t2772u-t2773u): Announce is RECORD, THEN PLAY. On the iPhone Home Screen app the announce that played back on the same phone was choppy because the
// zone's copy began playing while the microphone (play-and-record audio session) was still open. Now nothing is sent while the talker talks: the page records
// the whole clip, releases the microphone, waits a moment, and only then sends the finished clip so every target (speakers, zones, browser players, this phone)
// starts together. Cancel sends nothing. The server is unchanged: it plays what arrives, chime first.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createTalker, frames, FRAME_SAMPLES, RELEASE_WAIT_MS, SEND_REASONS } from '../../src/WavWiz.Server/wwwroot/js/announcetalk.js';

const js = process.env.JS_DIR || new URL('../../src/WavWiz.Server/wwwroot/js', import.meta.url).pathname;
const ann = readFileSync(join(js, 'announce.js'), 'utf8'), tk = readFileSync(join(js, 'announcetalk.js'), 'utf8');
const css = readFileSync(join(js, '..', 'app.css'), 'utf8'), about = readFileSync(join(js, 'about.js'), 'utf8');

function world() {
  let t = 1000, id = 1; const timers = new Map(), log = [];
  const W = { log, sockets: [], toasts: [], local: 'playing' };   // W.local: the phone's own copy of the zone stream
  const env = {
    holdMs: 250, maxMs: 60000, shortHint: 'hint', now: () => t,
    setTimeout: (f, ms) => { const i = id++; timers.set(i, { f, at: t + ms, every: 0 }); return i; }, clearTimeout: i => timers.delete(i),
    setInterval: (f, ms) => { const i = id++; timers.set(i, { f, at: t + ms, every: ms }); return i; }, clearInterval: i => timers.delete(i),
    secure: () => true, insecure() {}, target: () => 'g:1', label: x => 'Recording for ' + x, targetAlive: () => true,
    toast: (m, bad) => W.toasts.push(m), setButton: on => log.push('button:' + on), setSending: on => log.push('sending:' + on),
    showBanner: (label, onStop, onCancel) => { const b = { label, onStop, onCancel, level: 0, phase: 'recording', setLevel() {}, setPhase(k) { this.phase = k; log.push('phase:' + k); }, close() { log.push('banner:closed'); } }; W.banner = b; return b; },
    buildGraph: (ctx, stream, onBlock) => { W.feed = x => onBlock(x); return { disconnect() { log.push('graph:disconnected'); } }; },
    level: x => x[0] || 0, pcm: x => Int16Array.from(x, v => Math.round(v * 1000)).buffer,
    duck: () => { W.local = 'muted'; log.push('local:muted'); return { d: 1 }; }, hold: () => {}, audioSession: type => log.push('session:' + type),
    restore: () => { W.local = 'playing'; log.push('local:restored'); },
    isHidden: () => !!W.hiddenNow,
    getUserMedia: () => W.gum ? W.gum() : Promise.resolve({ getTracks: () => [{ stop() { log.push('track:stopped'); } }] }),
    context: () => ({ ctx: { sampleRate: 48000, resume: () => Promise.resolve(), close() { log.push('ctx:closed'); } }, shared: false }),
    openWs: (target, rate) => { const ws = { readyState: 0, sent: [], closed: 0, send(m) { this.sent.push(m); log.push('ws:send'); }, close() { this.closed++; }, msg(o) { this.onmessage?.({ data: JSON.stringify(o) }); } }; W.sockets.push(ws); W.ws = { target, rate }; log.push('ws:open'); return ws; },
  };
  W.talker = createTalker(env);
  W.tick = async ms => { const end = t + ms; for (let i = 0; i < 200; i++) { for (let k = 0; k < 6; k++) await Promise.resolve(); const due = [...timers.entries()].filter(([, x]) => x.at <= end).sort((a, b) => a[1].at - b[1].at)[0]; if (!due) break; const [k, x] = due; t = Math.max(t, x.at); if (x.every) x.at += x.every; else timers.delete(k); x.f(); } t = end; for (let k = 0; k < 6; k++) await Promise.resolve(); };
  W.timers = () => timers.size;
  return W;
}
const record = async (W, blocks = 5) => { W.talker.start('tap'); await W.tick(300); for (let i = 0; i < blocks; i++) W.feed(new Float32Array(2048).fill(0.1)); };

test('while recording NOTHING is sent: no socket, no audio frame, the phone\'s own copy stays muted, the banner says it is recording', async () => {
  const W = world(); await record(W, 40);
  assert.equal(W.talker.state(), 'live'); assert.equal(W.sockets.length, 0); assert.equal(W.local, 'muted');
  assert.match(W.banner.label, /^Recording for /); assert.equal(W.banner.phase, 'live');   // 0.8.2: starting -> live when audio flows
  assert.ok(!W.log.includes('ws:open') && !W.log.includes('ws:send'));
});

test('the order is the point: mic tracks stopped, graph and context released, audio session back to playback, a wait, THEN the socket opens and the clip goes out', async () => {
  const W = world(); await record(W); W.talker.stop(null, 'tap');
  const i = n => W.log.indexOf(n);
  assert.ok(i('track:stopped') >= 0 && i('graph:disconnected') >= 0 && i('ctx:closed') >= 0 && i('session:playback') >= 0, 'released at once');
  assert.equal(W.sockets.length, 0, 'not yet'); assert.equal(W.talker.state(), 'sending'); assert.equal(W.banner.phase, 'sending');
  await W.tick(RELEASE_WAIT_MS - 50); assert.equal(W.sockets.length, 0, 'still waiting for iOS to leave play-and-record');
  await W.tick(100); assert.equal(W.sockets.length, 1);
  assert.ok(i('ws:open') > i('track:stopped') && i('ws:open') > i('session:playback') && i('ws:open') > i('ctx:closed'));
  const ws = W.sockets[0]; ws.msg({ type: 'ready' }); await W.tick(0);
  assert.equal(ws.sent.at(-1), 'end'); assert.equal(ws.sent.length, 2, 'five 2048-sample blocks fit one frame, then end');
  assert.equal(ws.sent[0].byteLength, 5 * 2048 * 2, 'the whole clip, every sample, in order');
  assert.equal(W.local, 'playing', 'the phone\'s own copy comes back only now, together with the server\'s duck');
  ws.msg({ type: 'done' }); await W.tick(0);
  assert.equal(W.talker.state(), 'idle'); assert.equal(W.ws.target, 'g:1'); assert.equal(W.ws.rate, 48000); assert.equal(W.timers(), 0); assert.equal(ws.closed, 1);
});

test('one announcement = one socket = one copy: no second path to the originating phone (no double playback)', async () => {
  const W = world(); await record(W); W.talker.stop(null, 'tap'); await W.tick(RELEASE_WAIT_MS + 10); W.sockets[0].msg({ type: 'ready' }); W.sockets[0].msg({ type: 'ready' }); await W.tick(0);
  assert.equal(W.sockets.length, 1); assert.equal(W.sockets[0].sent.filter(m => m === 'end').length, 1, 'a repeated "ready" does not resend');
});

test('cancel sends nothing, from the banner, from cancel(), and when the page is hidden; the mic is released and the music comes back', async () => {
  for (const how of ['banner', 'api', 'hidden']) {
    const W = world(); await record(W);
    if (how === 'banner') W.banner.onCancel(); else if (how === 'api') assert.equal(W.talker.cancel(), true); else W.talker.onHidden();
    await W.tick(RELEASE_WAIT_MS * 3);
    assert.equal(W.sockets.length, 0, how); assert.equal(W.talker.state(), 'idle'); assert.ok(W.log.includes('track:stopped')); assert.equal(W.local, 'playing'); assert.equal(W.timers(), 0);
    assert.equal(W.log.filter(x => x === 'banner:closed').length, 1);
  }
  assert.equal(world().talker.cancel(), false, 'nothing to cancel');
  assert.deepEqual(SEND_REASONS, ['stop', 'tap', 'banner', 'timeout']);
});

test('a tap with nothing recorded sends nothing', async () => {
  const W = world(); W.talker.start('tap'); await W.tick(300); W.talker.stop(null, 'tap'); await W.tick(1000);
  assert.equal(W.sockets.length, 0); assert.match(W.toasts.at(-1), /Nothing was recorded/); assert.equal(W.talker.state(), 'idle');
});

test('while "Sending" a new press waits; once it is out the next announcement works', async () => {
  const W = world(); await record(W); W.talker.stop(null, 'tap');
  assert.equal(W.talker.start('hold'), null, 'sending: a press is ignored'); assert.equal(W.talker.state(), 'sending');
  await W.tick(RELEASE_WAIT_MS + 10); W.sockets[0].msg({ type: 'ready' }); W.sockets[0].msg({ type: 'done' }); await W.tick(0);
  assert.equal(W.talker.state(), 'idle'); assert.ok(W.talker.start('tap')); await W.tick(300); assert.equal(W.talker.state(), 'live');
});

test('a long clip goes out in frames of FRAME_SAMPLES at most, in order, nothing lost', () => {
  const chunks = Array.from({ length: 30 }, (_, i) => Int16Array.from({ length: 2048 }, () => i).buffer);
  const out = frames(chunks); assert.ok(out.length > 1); assert.ok(out.every(f => f.byteLength / 2 <= FRAME_SAMPLES));
  const all = new Int16Array(out.reduce((n, f) => n + f.byteLength / 2, 0)); let o = 0; for (const f of out) { all.set(new Int16Array(f), o); o += f.byteLength / 2; }
  assert.equal(all.length, 30 * 2048); assert.equal(all[0], 0); assert.equal(all[2048 * 7 + 5], 7); assert.equal(all.at(-1), 29);
  assert.deepEqual(frames([]), []);
});

test('contract: no live-streaming path is left - blocks are only kept while recording, the socket opens in the send phase, Cancel + Send + Sending exist in the UI', () => {
  assert.doesNotMatch(tk, /my\.ws\b/, 'the recording owns no socket');
  assert.match(tk, /my\.chunks\.push\(env\.pcm\(x\)\)/);
  assert.match(tk, /env\.setTimeout\(\(\) => openSend\(sd\), RELEASE_WAIT_MS\)/);
  assert.match(ann, /export const STOP_LABEL = 'Send'/); assert.match(ann, /export const CANCEL_LABEL = 'Cancel'/); assert.match(ann, /export const SENDING_LABEL = 'Sending…'/);
  assert.match(ann, /class: 'ann-cancel'/); assert.match(ann, /ev\.key === 'Escape'/); assert.match(ann, /setPhase: \(kind, text\) =>/);
  assert.match(ann, /'Recording for every zone'|Recording for \$\{zoneName/);
  assert.match(css, /\.ann-live\.sending :is\(\.ann-cancel,\.ann-stop,\.ann-meter,\.ann-hint\)\{display:none\}/);
  assert.match(css, /html\.phonelook \.ann-live \.ann-cancel\{/, 'phone look is gated on html.phonelook, never a width query');
  assert.match(about, /Nothing plays while you are still talking/);
});

test('the server relay is unchanged: it plays what arrives, chime first, then the voice, then ends (the page sends "end" after the whole clip)', () => {
  const api = readFileSync(new URL('../../src/WavWiz.Server/Api/AnnounceApi.cs', import.meta.url), 'utf8');
  assert.match(api, /s\.Announce\.Push\(ses, msg, rate\)/); assert.match(api, /== "end"/);
});

test('iOS can flip the page to hidden while its microphone permission sheet is up: a soft hide while the mic is OPENING does not cancel the first tap', async () => {
  let give; const W = world(); W.gum = () => new Promise(r => { give = r; });
  W.talker.start('tap'); await W.tick(50); assert.equal(W.talker.state(), 'starting');
  W.talker.onHidden(false); assert.equal(W.talker.state(), 'starting', 'still waiting for the mic');
  W.hiddenNow = false; give({ getTracks: () => [{ stop() { W.log.push('track:stopped'); } }] }); await W.tick(300);
  assert.equal(W.talker.state(), 'live', 'the page is visible again by the time the mic arrives: it records');
  W.feed(new Float32Array(2048).fill(0.1)); W.talker.stop(null, 'tap'); await W.tick(RELEASE_WAIT_MS + 10); assert.equal(W.sockets.length, 1);
});
test('...but a page that is STILL hidden when the mic arrives is dropped, and a real page hide (pagehide / freeze) or a hide while recording cancels at once', async () => {
  let give; let W = world(); W.gum = () => new Promise(r => { give = r; });
  W.talker.start('tap'); await W.tick(50); W.talker.onHidden(false); W.hiddenNow = true; give({ getTracks: () => [{ stop() { W.log.push('track:stopped'); } }] }); await W.tick(300);
  assert.equal(W.talker.state(), 'idle'); assert.ok(W.log.includes('track:stopped')); assert.equal(W.sockets.length, 0);
  W = world(); W.talker.start('tap'); await W.tick(300); assert.equal(W.talker.state(), 'live'); W.talker.onHidden(false); assert.equal(W.talker.state(), 'idle', 'hidden during recording');
  W = world(); W.gum = () => new Promise(r => { give = r; }); W.talker.start('tap'); await W.tick(50); W.talker.onHidden(true); assert.equal(W.talker.state(), 'idle', 'pagehide while opening');
});
test('a press while the last clip is still being sent is not silent: it says so', async () => {
  const W = world(); await record(W); W.talker.stop(null, 'tap');
  assert.equal(W.talker.start('tap'), null); assert.match(W.toasts.at(-1), /still being sent/);
});
