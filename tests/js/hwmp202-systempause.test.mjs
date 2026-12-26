// Dec 25 2026 10:44 PM (Trevor: "ignore the pause regardless and only interrupt the phone"): switching to another app that plays audio on an
// iPhone set to Plays audio paused the queue the phone was controlling. Premium's lock-screen Pause now uses the same guardMedia as the classic
// screens: a Pause that belongs to an interruption / going to the background is dropped whether or not this phone is in the queue; only the
// phone's own audio is interrupted (by iOS). A Pause the user presses with the app in front still pauses the queue. Announcement guard kept.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { notePhone, guardAnnounce, guardMedia, WAIT_MS, WINDOW_MS } from '../../src/WavWiz.Server/wwwroot/js/phonepause.js';
const src = f => readFileSync(new URL('../../src/WavWiz.Server/wwwroot/' + f, import.meta.url), 'utf8');
const fresh = () => ({ active: false, ctxState: 'running', interruptedAt: 0, resumedAt: 0, hiddenAt: 0, silentPaused: false, skipped: [], announceOpen: false, announceSending: false, announceEndedAt: 0 });
// the Premium pause chain: guardAnnounce('pause', guardMedia('pause', pause)). `before` runs before the action, `during` inside the waits
function fire(s, t0, { before, during } = {}) {
  let now = t0; const calls = [], timers = [];
  before?.(s, now);
  const opts = { s, clock: () => now, timer: fn => timers.push(fn) };
  const h = guardAnnounce('pause', guardMedia('pause', () => calls.push('pause'), opts), opts);
  h();
  const delayed = timers.length > 0;
  for (let i = 0; i < 4 && timers.length; i++) { const batch = timers.splice(0); now += WAIT_MS; during?.(s, now); batch.forEach(fn => fn()); }
  return { calls, delayed };
}

test('Plays audio: app switch (page hidden / pagehide) -> the queue is NOT paused, whether the hidden event comes before or after the Pause', () => {
  const s = fresh(); notePhone('active', 'running', 1, s);
  assert.deepEqual(fire(s, 100000, { before: st => notePhone('hidden', null, 100000, st) }).calls, []);
  const s2 = fresh(); notePhone('active', 'running', 1, s2);
  assert.deepEqual(fire(s2, 100000, { during: st => notePhone('hidden', null, 100000, st) }).calls, []);
});
test('Plays audio: another app takes the audio (silent element paused by iOS, or AudioContext interrupted) -> queue NOT paused', () => {
  const s = fresh(); notePhone('active', 'running', 1, s);
  assert.deepEqual(fire(s, 100000, { before: st => notePhone('silent-pause', null, 100000, st) }).calls, []);
  const s2 = fresh(); notePhone('active', 'running', 1, s2);
  assert.deepEqual(fire(s2, 100000, { during: st => notePhone('ctx', 'interrupted', 100000, st) }).calls, []);
  const s3 = fresh(); notePhone('active', 'running', 1, s3); notePhone('ctx', 'suspended', 100000, s3);
  assert.deepEqual(fire(s3, 100500).calls, []);
});
test('a Pause the user presses with the app in front and nothing interrupted still pauses the queue', () => {
  const s = fresh(); notePhone('active', 'running', 1, s);
  assert.deepEqual(fire(s, 100000).calls, ['pause']);
});
test('Control only (phone not a speaker): unchanged, the Pause goes straight through', () => {
  const s = fresh(); notePhone('hidden', null, 100000, s);
  const r = fire(s, 100000);
  assert.deepEqual(r.calls, ['pause']); assert.equal(r.delayed, false);
});
test('announcement guard still drops the microphone Pause, and a user Pause after the tail still works', () => {
  const s = fresh(); notePhone('announce-start', null, 1000, s);
  assert.deepEqual(fire(s, 3000).calls, []);
  assert.equal(s.skipped.at(-1).why, 'announce');
  notePhone('announce-done', null, 4000, s);
  assert.deepEqual(fire(s, 20000).calls, ['pause']);
  const s2 = fresh(); notePhone('active', 'running', 1, s2); notePhone('announce-start', null, 1000, s2);
  assert.deepEqual(fire(s2, 3000).calls, [], 'speaker phone during recording');
});
test('wiring: Premium lock-screen pause keeps the announcement guard and adds guardMedia; play unchanged', () => {
  const m = src('premium/media5.js');
  assert.match(m, /set\('play', guardAnnounce\('play', \(\) => call\('\/stream\/resume'\)\)\)/);
  assert.match(m, /set\('pause', guardAnnounce\('pause', guardMedia\('pause', \(\) => call\('\/stream\/pause'\)\)\)\)/);
  assert.doesNotMatch(m, /outsideQueue|phoneOutsideControlled/);
});
void WAIT_MS; void WINDOW_MS;
