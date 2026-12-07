// 0.8.1 (t2743u-t2745u): the Announce talker lets go of the microphone every time. On the iPhone Home Screen app the pill "Talking to ..." and the
// orange microphone dot stayed after an announcement, and the SECOND announcement locked the mic on. The talker (announcetalk.js) is now ONE state
// machine per page that records every resource it opens and releases them all in one idempotent teardown; these tests drive it with mocks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createTalker, MAX_TALK_MS, RESUME_WAIT_MS, WATCHDOG_MS, RELEASE_WAIT_MS, SEND_DONE_MS } from '../../src/WavWiz.Server/wwwroot/js/announcetalk.js';

const js = process.env.JS_DIR || new URL('../../src/WavWiz.Server/wwwroot/js', import.meta.url).pathname;
const ann = readFileSync(join(js, 'announce.js'), 'utf8');

function world(over = {}) {
  let t = 1000, nextId = 1; const timers = new Map();
  const W = { toasts: [], phases: [], streams: [], graphs: [], banners: [], ctxs: [], sockets: [], buttons: [], sessions: [], restores: 0, ducks: 0, alive: true, secureOk: true, insecure: 0 };
  W.shared = { id: 'shared', closed: 0, resume: () => Promise.resolve(), close() { this.closed++; }, sampleRate: 48000, currentTime: 1 };
  W.useShared = false; W.gum = () => { const tracks = [{ stopped: 0, stop() { this.stopped++; } }]; const s = { tracks, getTracks: () => tracks }; W.streams.push(s); return Promise.resolve(s); };
  W.resume = () => Promise.resolve();
  const env = {
    holdMs: 250, maxMs: MAX_TALK_MS, shortHint: 'hint',
    now: () => t,
    setTimeout: (f, ms) => { const id = nextId++; timers.set(id, { f, at: t + ms, every: 0 }); return id; }, clearTimeout: id => { timers.delete(id); },
    setInterval: (f, ms) => { const id = nextId++; timers.set(id, { f, at: t + ms, every: ms }); return id; }, clearInterval: id => { timers.delete(id); },
    secure: () => W.secureOk, insecure: () => { W.insecure++; },
    target: () => 'g:1', label: x => 'Talking to ' + x, targetAlive: () => W.alive,
    toast: (m, bad) => W.toasts.push([m, !!bad]),
    setButton: on => W.buttons.push(on),
    showBanner: (label, onStop, onCancel) => { const b = { label, onStop, onCancel, closed: 0, level: 0, setLevel(p) { this.level = p; }, setPhase(k) { W.phases.push(k); }, close() { this.closed++; } }; W.banners.push(b); return b; },
    buildGraph: (ctx, stream, onBlock) => { if (W.graphThrows) throw new Error('graph boom'); const g = { ctx, stream, onBlock, disconnected: 0, disconnect() { this.disconnected++; } }; W.graphs.push(g); return g; },
    level: x => x[0] || 0, pcm: x => new Int16Array(x.length).buffer,
    duck: () => { W.ducks++; return { d: W.ducks }; }, hold: () => {}, audioSession: type => { W.session = type; },
    restore: () => { W.restores++; },
    getUserMedia: () => W.gum(),
    context: () => { if (W.useShared) return { ctx: W.shared, shared: true }; const c = { closed: 0, sampleRate: 48000, currentTime: 0, resume: () => W.resume(), close() { this.closed++; } }; W.ctxs.push(c); return { ctx: c, shared: false }; },
    openWs: (target, rate) => { const ws = { readyState: 0, sent: [], closed: 0, send(m) { this.sent.push(m); }, close() { this.closed++; this.readyState = 3; }, open() { this.readyState = 1; }, msg(o) { this.onmessage?.({ data: JSON.stringify(o) }); } }; W.sockets.push(ws); return ws; },
    ...over,
  };
  const talker = createTalker(env);
  W.talker = talker;
  W.tick = async (ms = 0) => { // advance the fake clock, firing due timers in order, letting promises settle between
    const end = t + ms; for (let i = 0; i < 200; i++) { await settle(); const due = [...timers.entries()].filter(([, x]) => x.at <= end).sort((a, b) => a[1].at - b[1].at)[0]; if (!due) break; const [id, x] = due; t = Math.max(t, x.at); if (x.every) x.at += x.every; else timers.delete(id); x.f(); }
    t = end; await settle();
  };
  W.timerCount = () => timers.size;
  return W;
}
const settle = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };
const stopped = W => W.streams.every(s => s.tracks.every(x => x.stopped >= 1));
const live = async (W, mode = 'hold') => { const my = W.talker.start(mode); await W.tick(300); return my; };
// 0.8.1 (t2773u): record, then play - a live session has NO socket; a finished one opens it after the mic is released
const talk = async (W, mode = 'hold') => { const my = await live(W, mode); W.graphs.at(-1)?.onBlock(new Float32Array([0.5, 0.1])); return my; };
const sendOut = async W => { await W.tick(RELEASE_WAIT_MS + 10); const ws = W.sockets.at(-1); ws.open(); ws.msg({ type: 'ready' }); await settle(); ws.msg({ type: 'done' }); await settle(); return ws; };
const allReleased = W => {
  assert.ok(stopped(W), 'every MediaStreamTrack stopped');
  assert.ok(W.graphs.every(g => g.disconnected >= 1), 'every audio node disconnected');
  assert.ok(W.banners.every(b => b.closed >= 1), 'every banner closed');
  assert.ok(W.ctxs.every(c => c.closed >= 1), 'every AudioContext we opened closed');
  assert.equal(W.shared.closed, 0, 'the phone speaker\'s shared AudioContext is never closed');
  assert.equal(W.talker.state(), 'idle'); assert.equal(W.talker.session, null);
  assert.equal(W.buttons.at(-1), false, 'the button is not left pressed');
  assert.equal(W.session, 'playback', 'the audio session goes back to playback');
  assert.equal(W.restores, W.ducks, 'the phone music is restored once per duck');
  assert.ok(W.timerCount() <= W.sockets.filter(s => !s.closed).length, 'no timer is left running but the socket close grace');
};

test('start then stop releases the track, the nodes, the context and the button, THEN sends the clip: the banner reads Sending until it is out', async () => {
  const W = world(); await talk(W);
  assert.equal(W.talker.state(), 'live'); assert.equal(W.banners.length, 1); assert.equal(W.sockets.length, 0, 'nothing leaves the page while recording');
  W.graphs[0].onBlock(new Float32Array([0.2])); assert.equal(W.sockets.length, 0);
  W.talker.stop(null, 'stop'); await settle();
  assert.ok(stopped(W), 'the tracks are stopped first'); assert.equal(W.session, 'playback'); assert.equal(W.sockets.length, 0, 'still no socket: the mic is released, iOS gets a moment');
  assert.equal(W.talker.state(), 'sending'); assert.deepEqual(W.phases, ['live', 'sending']);   // 0.8.2: 'live' once real audio arrived, then 'sending'
  const ws = await sendOut(W);
  assert.equal(ws.sent.length, 2, 'one frame with the whole clip, then end'); assert.equal(ws.sent[0].byteLength, 3 * 2); assert.equal(ws.sent.at(-1), 'end');
  allReleased(W);
});

test('start, stop, start, stop - five cycles - every track, node, context and banner of every cycle is released', async () => {
  for (const shared of [false, true]) {
    const W = world(); W.useShared = shared;
    for (let i = 0; i < 5; i++) {
      await talk(W); assert.equal(W.talker.state(), 'live', 'cycle ' + i);
      W.talker.stop(null, 'stop'); await settle(); await sendOut(W);
      assert.equal(W.talker.state(), 'idle', 'idle after cycle ' + i);
    }
    assert.equal(W.streams.length, 5); assert.equal(W.graphs.length, 5); assert.equal(W.banners.length, 5);
    assert.ok(stopped(W)); assert.ok(W.graphs.every(g => g.disconnected >= 1)); assert.ok(W.banners.every(b => b.closed === 1));
    assert.ok(W.sockets.every(s => s.closed >= 1), 'every socket closed');
    assert.equal(W.shared.closed, 0); if (!shared) assert.ok(W.ctxs.every(c => c.closed === 1));
    assert.equal(W.restores, 5); assert.equal(W.session, 'playback'); assert.equal(W.timerCount(), 0);
  }
});

test('the SECOND press while the first is running never opens a second microphone, and a stale release from the first press cannot touch the next one', async () => {
  const W = world(); const first = await live(W);
  assert.equal(W.talker.start('hold'), first, 'the same session comes back');
  assert.equal(W.streams.length, 1, 'getUserMedia ran once');
  W.talker.stop(first); await settle(); assert.equal(W.talker.state(), 'idle');
  const second = await live(W);
  assert.notEqual(second, first);
  assert.equal(W.talker.stop(first), false, 'a late pointerup / lostpointercapture of the first press is ignored');
  assert.equal(W.talker.state(), 'live');
  W.talker.stop(second); await settle(); allReleased(W);
});

test('a phone tap toggles: tap starts, tap stops and sends, tap starts again', async () => {
  const W = world();
  assert.equal(W.talker.toggle(), true); await W.tick(10); W.graphs[0].onBlock(new Float32Array([0.3])); assert.equal(W.talker.state(), 'live');
  assert.equal(W.sockets.length, 0, 'a recording never opens the socket');
  assert.equal(W.talker.toggle(), false); await settle(); assert.equal(W.talker.state(), 'sending'); await sendOut(W); assert.equal(W.talker.state(), 'idle');
  assert.equal(W.talker.toggle(), true); await W.tick(10); W.graphs[1].onBlock(new Float32Array([0.3])); assert.equal(W.talker.state(), 'live');
  W.banners.at(-1).onStop(); await settle(); await sendOut(W); assert.equal(W.talker.state(), 'idle', 'tapping the banner sends it');
  allReleased(W);
});

test('the banner always carries a Send that releases the microphone and a Cancel that sends nothing', async () => {
  const W = world(); await talk(W);
  assert.equal(typeof W.banners[0].onStop, 'function'); assert.equal(typeof W.banners[0].onCancel, 'function'); W.banners[0].onStop(); await settle(); await sendOut(W);
  allReleased(W);
});

test('a hold shorter than the hold time is a mis-tap - nothing sent, everything released, a hint', async () => {
  const W = world(); W.talker.start('hold'); W.talker.stop(null, 'stop'); await W.tick(500);
  assert.equal(W.sockets.length, 0); assert.deepEqual(W.toasts.at(-1), ['hint', false]); allReleased(W);
});

test('let go while the microphone is still opening: the late stream is stopped the moment it arrives', async () => {
  let give; const W = world({ getUserMedia: () => new Promise(r => { give = r; }) });
  W.talker.start('hold'); await W.tick(400); W.talker.stop(null, 'stop'); await settle();
  assert.equal(W.talker.state(), 'idle'); assert.equal(W.sockets.length, 0); assert.equal(W.banners[0].closed, 1, 'the banner is already gone');
  const tracks = [{ stopped: 0, stop() { this.stopped++; } }]; give({ getTracks: () => tracks }); await settle();
  assert.equal(tracks[0].stopped, 1, 'the late track was stopped'); assert.equal(W.graphs.length, 0, 'no nodes built after the release');
  assert.equal(W.banners.length, 1, 'no banner appears after the release');
});

test('let go while AudioContext.resume() is still pending (the stuck-banner case): no nodes, no banner, track stopped, context closed', async () => {
  let go; const W = world(); W.resume = () => new Promise(r => { go = r; });
  W.talker.start('hold'); await W.tick(50);
  assert.equal(W.talker.state(), 'starting'); W.talker.stop(null, 'tap'); await settle();
  assert.equal(W.talker.state(), 'idle'); go(); await W.tick(RESUME_WAIT_MS + 10);
  assert.equal(W.graphs.length, 0, 'no graph built on a released session'); assert.equal(W.banners.length, 1); assert.equal(W.banners[0].closed, 1);
  assert.ok(stopped(W)); assert.equal(W.ctxs[0].closed, 1);
});

test('a resume() that never settles does not keep the announcement (or the mic) hanging: it goes live after the wait', async () => {
  const W = world(); W.resume = () => new Promise(() => {});
  W.talker.start('hold'); await W.tick(RESUME_WAIT_MS + 500); assert.equal(W.talker.state(), 'live'); W.talker.cancel(); await settle(); allReleased(W);
});

test('error: the microphone is refused / not found - banner and button come back, nothing leaks', async () => {
  const W = world({ getUserMedia: () => Promise.reject(Object.assign(new Error('no'), { name: 'NotAllowedError' })) });
  W.talker.start('hold'); await W.tick(10);
  assert.match(W.toasts.at(-1)[0], /microphone is blocked/); assert.equal(W.talker.state(), 'idle'); assert.equal(W.banners[0].closed, 1); assert.equal(W.buttons.at(-1), false); assert.equal(W.restores, W.ducks);
  assert.equal(W.session, 'playback');
});

test('error anywhere in the recording releases: graph build, a bad audio block, a hidden page - and sends nothing', async () => {
  let W = world(); W.graphThrows = true; W.talker.start('hold'); await W.tick(400); assert.match(W.toasts.at(-1)[0], /graph boom/); allReleased(W);
  W = world(); await live(W); W.graphs[0].onBlock({ get length() { throw new Error('block boom'); } }); await settle(); assert.match(W.toasts.at(-1)[0], /block boom/); assert.equal(W.sockets.length, 0); allReleased(W);
});

test('a finished clip that cannot be sent: the server refuses (busy), the socket errors, closes, never answers - the page recovers each time', async () => {
  let W = world(); await talk(W); W.talker.stop(null, 'stop'); await W.tick(RELEASE_WAIT_MS + 10); W.sockets[0].msg({ type: 'error', message: 'Someone else is announcing right now' }); await settle();
  assert.match(W.toasts.at(-1)[0], /Someone else/); assert.equal(W.sockets[0].sent.length, 0); allReleased(W);
  W = world(); await talk(W); W.talker.stop(null, 'stop'); await W.tick(RELEASE_WAIT_MS + 10); W.sockets[0].onerror(); await settle(); assert.match(W.toasts.at(-1)[0], /Could not reach/); allReleased(W);
  W = world(); await talk(W); W.talker.stop(null, 'stop'); await W.tick(RELEASE_WAIT_MS + 10); W.sockets[0].open(); W.sockets[0].msg({ type: 'ready' }); W.sockets[0].onclose(); await settle(); allReleased(W);
  W = world(); await talk(W); W.talker.stop(null, 'stop'); await W.tick(RELEASE_WAIT_MS + 8000 + 100); assert.match(W.toasts.at(-1)[0], /Could not reach/); allReleased(W);
  W = world({ openWs: () => { throw new Error('ws boom'); } }); await talk(W); W.talker.stop(null, 'stop'); await W.tick(RELEASE_WAIT_MS + 10); assert.match(W.toasts.at(-1)[0], /Could not reach/); allReleased(W);
});

test('hidden page (visibilitychange / pagehide / freeze): the microphone is released and the recording is dropped, not sent', async () => {
  const W = world(); await talk(W);
  W.talker.onHidden(); await W.tick(RELEASE_WAIT_MS + 100); assert.equal(W.sockets.length, 0, 'nothing sent'); allReleased(W);
  assert.doesNotThrow(() => W.talker.onHidden(), 'nothing running: harmless');
});

test('timeout: nothing records longer than the safety limit (60 s); what was recorded is sent', async () => {
  assert.equal(MAX_TALK_MS, 60000);
  const W = world(); await talk(W);
  await W.tick(MAX_TALK_MS - 1000); assert.equal(W.talker.state(), 'live');
  await W.tick(1500); assert.match(W.toasts.at(-1)[0], /reached 60 seconds, so it was sent/); assert.equal(W.talker.state(), 'sending'); await sendOut(W); allReleased(W);
});

test('the zone going away ends the announcement (after two failed checks, so a blip does not)', async () => {
  const W = world(); await live(W);
  W.alive = false; await W.tick(WATCHDOG_MS); assert.equal(W.talker.state(), 'live'); W.alive = true; await W.tick(WATCHDOG_MS * 3); assert.equal(W.talker.state(), 'live', 'a blip is forgiven');
  W.alive = false; await W.tick(WATCHDOG_MS * 3); assert.match(W.toasts.at(-1)[0], /zone is gone/); assert.equal(W.sockets.length, 0, 'a cancelled recording sends nothing'); allReleased(W);
});

test('a server socket that never answers "done" is closed after the failsafe wait', async () => {
  const W = world(); await talk(W); W.talker.stop(null, 'stop'); await W.tick(RELEASE_WAIT_MS + 10); const ws = W.sockets[0]; ws.open(); ws.msg({ type: 'ready' }); await settle();
  assert.equal(ws.closed, 0); await W.tick(SEND_DONE_MS + 100); assert.equal(ws.closed, 1); assert.equal(W.timerCount(), 0); allReleased(W);
});

test('an insecure page offers the secure set-up and starts nothing', () => {
  const W = world(); W.secureOk = false; assert.equal(W.talker.start('hold'), null); assert.equal(W.insecure, 1); assert.equal(W.streams.length, 0); assert.equal(W.talker.state(), 'idle');
});

test('contract: ONE page talker - buttons bind to it, a redraw cannot orphan a session; touch taps toggle, mouse holds; hidden page releases', () => {
  assert.match(ann, /export function pageTalker\(\)/);
  assert.doesNotMatch(ann, /function talker\(btn\)/, 'no per-button talker any more');
  assert.match(ann, /const t = pageTalker\(\);/);
  assert.match(ann, /if \(t\.state\(\) !== 'idle'\) \{ btn\.classList\.add\('talking'\)/, 'a redrawn button shows the running state');
  assert.match(ann, /if \(lastType === 'touch'\) return;/);
  assert.match(ann, /installTapDelegate\(\);/); assert.match(ann, /pageTalker\(\)\.toggle\(\)/);   // 0.8.1 (t2775u): the tap is ONE page-level click listener (v081hover)
  assert.match(ann, /\['pointerup', 'pointercancel', 'lostpointercapture', 'touchcancel'\]/);
  assert.match(ann, /t\.stop\(p\)/, 'a release only stops the press that started it');
  assert.match(ann, /visibilitychange[\s\S]*?onHidden/); assert.match(ann, /'pagehide'[\s\S]*?onHidden/);
  assert.doesNotMatch(ann, /onServerIdle/, 'a server event no longer ends a recording');
  assert.match(ann, /onCancel\?\.\(\)/, 'Cancel');
  assert.match(ann, /class: 'ann-stop'/); assert.match(ann, /el\.addEventListener\('click'[\s\S]*?onStop\(\)/);
  assert.match(ann, /for \(const n of \[src, proc, sink\]\) \{ try \{ n\.disconnect\(\)/, 'the mic source node is disconnected (WebKit keeps the orange dot while it is connected)');
});
