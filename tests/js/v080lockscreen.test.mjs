// 0.8.0 t2279u: iPhone lock-screen progress line jumped between 0 and the real position.
// Cause: the 1-second looping silent keep-alive <audio> seeked to 0 every second; iOS refreshed Now Playing from it.
// Deterministic harness only; NOT proof of iPhone lock-screen behavior.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const js = process.env.JS_DIR || join(dirname(fileURLToPath(import.meta.url)), '../../src/WavWiz.Server/wwwroot/js');
const src = f => readFileSync(join(js, f), 'utf8');
globalThis.Element = class {}; globalThis.document = { createElement: () => ({}) };
let clock = 10000; const positions = [], listeners = {};
Object.defineProperty(globalThis, 'performance', { value: { now: () => clock }, configurable: true });
globalThis.window = globalThis; globalThis.addEventListener = (t, f) => { (listeners[t] ||= []).push(f); };
globalThis.MediaMetadata = class { constructor(o) { Object.assign(this, o); } };
globalThis.Image = class {};
const ms = { metadata: null, playbackState: 'none', setActionHandler() {}, setPositionState(p) { positions.push(p); } };
Object.defineProperty(globalThis, 'navigator', { value: { mediaSession: ms }, configurable: true });
const art = await import(pathToFileURL(join(js, 'art.js')).href);
const { silentWav, SILENT_SECONDS } = await import(pathToFileURL(join(js, 'silentwav.js')).href);

test('silent keep-alive clip is a valid 60 s 8 kHz 8-bit mono WAV of pure silence (not a 1 s loop)', () => {
  const b = silentWav(), dv = new DataView(b), str = (o, n) => String.fromCharCode(...new Uint8Array(b, o, n));
  assert.equal(SILENT_SECONDS, 60);
  assert.equal(str(0, 4), 'RIFF'); assert.equal(str(8, 8), 'WAVEfmt '); assert.equal(str(36, 4), 'data');
  assert.equal(dv.getUint16(22, true), 1); assert.equal(dv.getUint32(24, true), 8000); assert.equal(dv.getUint16(34, true), 8);
  assert.equal(dv.getUint32(40, true), 60 * 8000); assert.equal(b.byteLength, 44 + 60 * 8000); assert.equal(dv.getUint32(4, true), b.byteLength - 8);
  assert.ok(new Uint8Array(b, 44).every(v => v === 0x80), 'unsigned 8-bit silence');
});

test('a silent-element loop/restart re-sends the real lock-screen position immediately (no wait for the 1 s throttle)', () => {
  const item = { kind: 'track', id: 'q1', refId: 5, title: 'T', artist: 'A', album: 'B' };
  const now = { item, state: 'playing', positionMs: 90000, durationMs: 240000 };
  art.setMediaSession(now, {}, 90000);
  positions.length = 0; clock += 300;   // inside the 1 s throttle: a normal tick would be skipped
  art.updateMediaSessionPosition(now, 90300, false); assert.equal(positions.length, 0, 'normal tick throttled');
  for (const f of listeners['wavwiz:silentloop'] || []) f();
  assert.equal(positions.length, 1, 'loop event forces a write');
  assert.ok(Math.abs(positions[0].position - 90.3) < 0.05, 'real position, not 0: ' + positions[0].position);
  assert.equal(positions[0].duration, 240);
  art.setMediaSession({ state: 'stopped', item: null }); positions.length = 0;
  assert.equal(art.reassertMediaSessionPosition(), false, 'nothing to re-assert after a stop'); assert.equal(positions.length, 0);
});

test('room.js wiring: uses silentWav (no 1 s inline WAV) and fires wavwiz:silentloop on seeked + playing', () => {
  const r = src('room.js');
  assert.match(r, /import \{ silentWav \} from '\.\/silentwav\.js'/);
  assert.match(r, /const buf = silentWav\(\);/);
  assert.doesNotMatch(r, /const sr = 8000, n = sr, buf = new ArrayBuffer/, 'old 1-second clip gone');
  assert.match(r, /window\.dispatchEvent\(new CustomEvent\('wavwiz:silentloop'\)\)/);
  assert.match(r, /silentEl\.addEventListener\?\.\('seeked', relock\); silentEl\.addEventListener\?\.\('playing', relock\);/);
  assert.match(r, /silentEl\.loop = true/, 'still loops (keeps the phone playing as media)');
});
