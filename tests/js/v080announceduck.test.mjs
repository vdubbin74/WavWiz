// 0.8.0 t2558u: pressing Announce on an iPhone playing as a speaker briefly blasted the music.
// Cause: the talker set audioSession to play-and-record and called getUserMedia while the phone's
// Web Audio gain was still up; iOS's session switch bypasses the gain (or resets the silent
// <audio> keeper to volume 1). Fix: duck local playback to 0 first, keep it muted while talking,
// ramp back after, and never restore a media element to 1.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const js = process.env.JS_DIR || new URL('../../src/WavWiz.Server/wwwroot/js', import.meta.url).pathname;
const ann = readFileSync(join(js, 'announce.js'), 'utf8');
const tk = readFileSync(join(js, 'announcetalk.js'), 'utf8');   // 0.8.1: the talker's step ORDER lives in announcetalk.js; the steps themselves are injected from announce.js
const room = readFileSync(join(js, 'room.js'), 'utf8');

const pure = name => {
  const m = ann.match(new RegExp(`export function ${name}\\b[\\s\\S]*?\\n}\\n`))
    || ann.match(new RegExp(`export const ${name} = .*\\n`));
  assert.ok(m, name);
  return m[0].replace('export ', '');
};
const P = new Function(
  pure('RESTORE_RAMP_SEC') + pure('SILENT_EL_VOL') + pure('mediaVolumeToSave') + pure('asAudioParam') + pure('holdLocal') + pure('duckLocal') + pure('restoreLocal')
  + '\nreturn { RESTORE_RAMP_SEC, SILENT_EL_VOL, mediaVolumeToSave, asAudioParam, holdLocal, duckLocal, restoreLocal };'
)();

function mockGain(value) {
  const calls = [];
  const g = {
    value,
    cancelScheduledValues(t) { calls.push(['cancel', t]); },
    setValueAtTime(v, t) { this.value = v; calls.push(['set', v, t]); },
    linearRampToValueAtTime(v, t) { this.value = v; calls.push(['ramp', v, t]); },
  };
  return { gain: g, calls };
}

test('0.8.0 t2558u: mediaVolumeToSave never returns 1 (the iOS session-switch default)', () => {
  assert.equal(P.mediaVolumeToSave(0.01), 0.01);
  assert.equal(P.mediaVolumeToSave(0), 0);
  assert.equal(P.mediaVolumeToSave(0.99), 0.99);
  assert.equal(P.mediaVolumeToSave(1), P.SILENT_EL_VOL);
  assert.equal(P.mediaVolumeToSave(undefined), P.SILENT_EL_VOL);
  assert.equal(P.mediaVolumeToSave(NaN), P.SILENT_EL_VOL);
  assert.equal(P.mediaVolumeToSave(-1), P.SILENT_EL_VOL);
  assert.ok(P.SILENT_EL_VOL < 1);
});

test('0.8.0 t2558u: duckLocal mutes the phone gain and the silent element, remembering the real levels', () => {
  const g = mockGain(0.0316);                 // volumeToGain(~40)
  const roomObj = { _announceDucked: false };
  const el = { volume: 0.01 };
  const saved = P.duckLocal([{ gain: g.gain, ctx: { currentTime: 1.5 }, room: roomObj }, { element: el }], 1.5);
  assert.equal(g.gain.value, 0);
  assert.equal(el.volume, 0);
  assert.equal(el.muted, true);
  assert.equal(roomObj._announceDucked, true);
  assert.deepEqual(g.calls, [['cancel', 1.5], ['set', 0, 1.5]]);
  assert.equal(saved.length, 2);
  assert.equal(saved[0].prev, 0.0316);
  assert.equal(saved[1].prev, 0.01);
});

test('0.8.0 t2558u: if the silent element already reset to 1, duck saves the designed volume, not 1', () => {
  const el = { volume: 1 };
  const saved = P.duckLocal([{ element: el }]);
  assert.equal(el.volume, 0);
  assert.equal(el.muted, true);
  assert.equal(saved[0].prev, P.SILENT_EL_VOL);
  assert.equal(saved[0].wasMuted, false);
  assert.notEqual(saved[0].prev, 1);
});

test('0.8.0 t2558u: restoreLocal ramps the gain back to the saved level (including a valid 1) and never sets the element to 1', () => {
  const g = mockGain(0);
  const roomObj = { _announceDucked: true };
  const el = { volume: 0 };
  P.restoreLocal([
    { kind: 'gain', gain: g.gain, prev: 0.0316, room: roomObj },
    { kind: 'element', element: el, prev: 0.01 },
  ], { now: 4, rampSec: 0.2 });
  assert.equal(roomObj._announceDucked, false);
  assert.deepEqual(g.calls, [['cancel', 4], ['set', 0, 4], ['ramp', 0.0316, 4.2]]);
  assert.equal(el.volume, 0.01);
  assert.equal(el.muted, false);

  const gFull = mockGain(0);
  P.restoreLocal([{ kind: 'gain', gain: gFull.gain, prev: 1 }], { now: 0, rampSec: 0.2 });
  assert.deepEqual(gFull.calls[gFull.calls.length - 1], ['ramp', 1, 0.2], 'a 100% zone gain of 1 is a real level and is restored');

  const elReset = { volume: 0, muted: true };
  P.restoreLocal([{ kind: 'element', element: elReset, prev: 1, wasMuted: false }]);
  assert.equal(elReset.volume, P.SILENT_EL_VOL);
  assert.notEqual(elReset.volume, 1);
  assert.equal(elReset.muted, false);

  const gMiss = mockGain(0.5);
  P.restoreLocal([{ kind: 'gain', gain: gMiss.gain, prev: undefined }], { rampSec: 0 });
  assert.equal(gMiss.gain.value, 0, 'a missing gain level restores to 0, never 1');
});

test('0.8.0 t2558u: duck is a no-op without local playback, and applyGain stays muted while ducked', () => {
  assert.deepEqual(P.duckLocal([]), []);
  assert.deepEqual(P.duckLocal(null), []);
  P.restoreLocal(null);
  P.restoreLocal([]);
  assert.match(room, /applyGain\(\) \{ if \(this\._announceDucked\) return;/);
});

test('0.8.0 t2558u: talker ducks before the session switch and getUserMedia, restores after, and reuses the shared AudioContext', () => {
  const start = tk.slice(tk.indexOf('async function run(my)'), tk.indexOf('function onBlock('));
  const duckAt = start.indexOf('env.duck()');
  const sessAt = start.indexOf("env.audioSession('play-and-record')");
  const gumAt = start.indexOf('env.getUserMedia()');
  assert.ok(duckAt >= 0 && sessAt > duckAt && gumAt > sessAt, 'duck, then play-and-record, then getUserMedia');
  const hold1 = start.indexOf('env.hold()', sessAt);
  const hold2 = start.indexOf('env.hold()', gumAt);
  assert.ok(hold1 > sessAt && hold1 < gumAt, 're-assert mute after the session switch, before getUserMedia');
  assert.ok(hold2 > gumAt, 're-assert mute after getUserMedia in case iOS remounted the graph');
  // the injected steps are the same ducking helpers
  assert.match(ann, /duck: \(\) => duckLocal\(localPlaybackTargets\(\), peekSharedCtx\(\)\?\.currentTime \|\| 0\)/);
  assert.match(ann, /hold: \(\) => holdLocal\(localPlaybackTargets\(\), peekSharedCtx\(\)\?\.currentTime \|\| 0\)/);
  assert.match(ann, /restore: \(saved, \{ ctx, shared \}\) => restoreLocal\(saved, \{ now: shared \? \(ctx\?\.currentTime \|\| 0\) : 0 \}\)/);   // shared ctx: ramp on its clock
  assert.match(ann, /navigator\.audioSession\.type = type/);
  const rel = tk.slice(tk.indexOf('function teardown('), tk.indexOf('function stopTracks('));
  const sessBack = rel.indexOf("env.audioSession('playback')");
  const restAt = rel.indexOf('env.restore(my.ducked');
  assert.ok(sessBack >= 0 && restAt > sessBack, 'session returns to playback while still muted, then the gain ramps up');
  assert.match(tk, /if \(my\.ctx && !my\.shared\) safe\(\(\) => my\.ctx\.close\(\)\)/, 'a shared context is never closed');
});

test('0.8.0 t2561u: iOS ignores element.volume, so duck/restore use muted, and the talker still ducks on pointerdown before the mic', () => {
  const el = { volume: 0.01, muted: false };
  P.duckLocal([{ element: el }]);
  assert.equal(el.muted, true);
  el.volume = 1;                 // iOS would have ignored the volume=0 write
  assert.equal(el.muted, true, 'muted still silences the element when volume is ignored');
  P.restoreLocal([{ kind: 'element', element: el, prev: 0.01, wasMuted: false }]);
  assert.equal(el.muted, false);
  assert.equal(el.volume, 0.01);

  const start = tk.slice(tk.indexOf('async function run(my)'), tk.indexOf('function onBlock('));
  assert.match(start, /my\.ducked = env\.duck\(\)/);
  const duckAt = start.indexOf('my.ducked = env.duck()');
  const sessAt = start.indexOf("env.audioSession('play-and-record')");
  const gumAt = start.indexOf('env.getUserMedia()');
  assert.ok(duckAt >= 0 && duckAt < sessAt && sessAt < gumAt);
  assert.match(ann, /btn\.addEventListener\('pointerdown'[\s\S]*?t\.start\('hold'\)/);   // a mouse still ducks on the press; a phone tap ducks on the click (toggle -> start)
  assert.match(ann, /export function asAudioParam\(/);
  assert.match(ann, /export function holdLocal\(/);
  assert.match(room, /sharedDevice\?\.gain\) t\.push\(\{ gain: sharedDevice\.gain/);
});
