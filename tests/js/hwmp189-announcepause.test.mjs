// Dec 25 2026: after a press-to-talk announcement on the iPhone, the radio stayed paused. Premium's lock-screen Pause handler (media5.js)
// sent /stream/pause for the Pause iOS sends when the announcement microphone interrupts the audio. It is now dropped while the announcement
// is open and for a few seconds after; the user's own Pause / Play still reach the zone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { notePhone, guardAnnounce, isAnnounceHold, ANNOUNCE_TAIL_MS, WAIT_MS } from '../../src/WavWiz.Server/wwwroot/js/phonepause.js';
const src = f => readFileSync(new URL('../../src/WavWiz.Server/wwwroot/' + f, import.meta.url), 'utf8');
const fresh = () => ({ active: false, ctxState: 'running', interruptedAt: 0, resumedAt: 0, hiddenAt: 0, silentPaused: false, skipped: [], announceOpen: false, announceSending: false, announceEndedAt: 0 });
// fire a guarded handler at t0; `during` runs inside the short wait
function fire(s, kind, t0, during) {
  let now = t0; const calls = [], timers = [];
  const h = guardAnnounce(kind, () => calls.push(kind), { s, clock: () => now, timer: fn => timers.push(fn) });
  h();
  if (timers.length) { now += WAIT_MS; during?.(s, now); timers.forEach(fn => fn()); }
  return { calls, delayed: timers.length > 0 };
}

test('pause during recording, even on a phone that is only a remote (not a speaker), is not sent to the zone', () => {
  const s = fresh(); notePhone('announce-start', null, 1000, s);
  assert.equal(s.active, false);
  assert.deepEqual(fire(s, 'pause', 3000).calls, []);
  assert.equal(s.skipped.at(-1).why, 'announce');
});
test('recording ends, clip is sent and played: pause stays dropped until the announcement is done, then through the tail', () => {
  const s = fresh(); notePhone('announce-start', null, 1000, s);
  notePhone('announce-mic-end', null, 20000, s);          // microphone released
  notePhone('announce-send', null, 20400, s);             // clip going out
  assert.deepEqual(fire(s, 'pause', 30000).calls, [], 'long clip still playing');
  notePhone('announce-done', null, 32000, s);
  assert.deepEqual(fire(s, 'pause', 32000 + ANNOUNCE_TAIL_MS - 1000).calls, [], 'late Pause right after the announcement');
  assert.deepEqual(fire(s, 'pause', 32000 + ANNOUNCE_TAIL_MS + WAIT_MS + 1000).calls, ['pause'], 'a user Pause later works');
});
test('cancelled recording (nothing sent): tail runs from the microphone release', () => {
  const s = fresh(); notePhone('announce-start', null, 1000, s); notePhone('announce-mic-end', null, 5000, s);
  assert.equal(isAnnounceHold(s, 6000), true);
  assert.deepEqual(fire(s, 'pause', 6000).calls, []);
  assert.equal(isAnnounceHold(s, 5000 + ANNOUNCE_TAIL_MS + 1), false);
});
test('with no announcement, Pause and Play run at once, unchanged (speaker or remote phone)', () => {
  const s = fresh();
  let r = fire(s, 'pause', 1000); assert.deepEqual(r.calls, ['pause']); assert.equal(r.delayed, false);
  r = fire(s, 'play', 1000); assert.deepEqual(r.calls, ['play']); assert.equal(r.delayed, false);
  notePhone('active', 'running', 1, s);
  r = fire(s, 'pause', 2000); assert.deepEqual(r.calls, ['pause']); assert.equal(r.delayed, false);
  assert.equal(guardAnnounce('nexttrack', 'fn'), 'fn');
});
test('a system Play after the announcement does not resume a zone the user had paused', () => {
  const s = fresh(); notePhone('announce-start', null, 1000, s); notePhone('announce-mic-end', null, 4000, s);
  assert.deepEqual(fire(s, 'play', 4500).calls, []);
});
test('wiring: Premium lock-screen play/pause use the announcement guard; announce.js reports start, mic release, send and done', () => {
  const m = src('premium/media5.js'), a = src('js/announce.js');
  assert.match(m, /set\('play', guardAnnounce\('play', \(\) => call\('\/stream\/resume'\)\)\)/);
  assert.match(m, /set\('pause', guardAnnounce\('pause', guardMedia\('pause', \(\) => call\('\/stream\/pause'\)\)\)\)/);
  assert.match(a, /notePhone\(type === 'play-and-record' \? 'announce-start' : 'announce-mic-end'\)/);
  assert.match(a, /notePhone\(on \? 'announce-send' : 'announce-done'\)/);
});
