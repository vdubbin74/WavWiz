// Node test (Dec 16 2026): Premium lock screen next / previous track. media5.js must register play / pause / nexttrack / previoustrack / seekto again once the
// silent audio is playing (its 'playing' event, room.js 'wavwiz:silentloop', and sync() while the zone plays), and clear seekbackward / seekforward so iOS
// shows previous / next track instead of its ±10 s skip buttons. Run: node tests/premium/lockscreen-buttons.mjs
import { register } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';
const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, '../../src/WavWiz.Server/wwwroot');
register('data:text/javascript,' + encodeURIComponent("const root=" + JSON.stringify(pathToFileURL(root).href) + ";export function resolve(s,c,n){ if(s.startsWith('/js/')) return n(root+s); return n(s,c);}"));

let fails = 0; const ok = (c, n) => { console.log((c ? 'PASS ' : 'FAIL ') + n); if (!c) fails++; };

// ---- minimal browser stand-ins
const winL = new Map();
const on = (m, t, f) => { if (!m.has(t)) m.set(t, []); m.get(t).push(f); };
const fire = (m, t, ev = {}) => { for (const f of [...(m.get(t) || [])]) f(ev); };
globalThis.addEventListener = (t, f) => on(winL, t, f);
globalThis.removeEventListener = (t, f) => { winL.set(t, (winL.get(t) || []).filter(x => x !== f)); };
const store = new Map(); globalThis.localStorage = { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)) };
const log = [];   // [action, handler] in registration order
Object.defineProperty(globalThis, 'navigator', { value: { mediaSession: { metadata: null, playbackState: 'none', setActionHandler: (a, f) => log.push([a, f]), setPositionState: () => {} } }, configurable: true });
globalThis.MediaMetadata = class { constructor(o) { Object.assign(this, o); } };
globalThis.Blob = class { constructor(p) { this.p = p; } };
globalThis.URL.createObjectURL = () => 'blob:silent';
const audios = [];
globalThis.Audio = class {
  constructor() { this.paused = true; this.dataset = {}; this.L = new Map(); audios.push(this); }
  setAttribute() {} addEventListener(t, f) { on(this.L, t, f); }
  play() { this.paused = false; queueMicrotask(() => fire(this.L, 'playing')); return Promise.resolve(); }
  pause() { this.paused = true; }
};
globalThis.fetch = async () => ({ status: 404, headers: { get: () => '' } });

const { installMedia5 } = await import(pathToFileURL(path.join(root, 'premium/media5.js')).href);
const calls = [];
const S = { now: { state: 'stopped', item: null }, pos: 0 };
const m = installMedia5({ S, api: async (p, o) => { calls.push(p); }, zp: p => p, isPhone: () => true, refresh: () => {}, artUrl: () => '' });
const last = a => { for (let i = log.length - 1; i >= 0; i--) if (log[i][0] === a) return log[i][1]; return undefined; };
const count = a => log.filter(x => x[0] === a).length;
const tick = () => new Promise(r => setTimeout(r, 5));

ok(['play', 'pause', 'nexttrack', 'previoustrack', 'seekto'].every(a => typeof last(a) === 'function'), 'startup: play / pause / nexttrack / previoustrack / seekto registered');
ok(count('seekbackward') === 1 && last('seekbackward') === null && count('seekforward') === 1 && last('seekforward') === null, 'startup: seekbackward / seekforward cleared (null)');

// zone starts playing, first tap unlocks the silent audio -> its 'playing' event registers the handlers again
S.now = { state: 'playing', item: { id: 1, kind: 'track', title: 'Mo Move', artist: 'Underworld' }, durationMs: 414000 };
fire(winL, 'pointerdown'); await tick();
ok(audios.length === 1 && audios[0].paused === false, 'first tap starts the silent audio while the zone plays');
const afterPlaying = count('nexttrack');
ok(afterPlaying >= 2 && count('previoustrack') === afterPlaying, "silent audio 'playing': nexttrack / previoustrack registered again (" + afterPlaying + ")");
ok(last('seekbackward') === null && last('seekforward') === null, "'playing': skip ±10 s still cleared");

// room.js event when this phone is a speaker
let n0 = count('nexttrack'); fire(winL, 'wavwiz:silentloop');
ok(count('nexttrack') === n0 + 1 && count('previoustrack') === n0 + 1 && last('seekbackward') === null, "'wavwiz:silentloop': handlers registered again");

// sync() while playing re-registers; while paused it does not
n0 = count('nexttrack'); m.sync(); ok(count('nexttrack') === n0 + 1 && last('seekforward') === null, 'sync() while playing: handlers registered again');
S.now = { ...S.now, state: 'paused' }; n0 = count('nexttrack'); m.sync(); ok(count('nexttrack') === n0, 'sync() while paused: no re-register');

// handlers still drive the zone
S.now = { ...S.now, state: 'playing' };
await last('nexttrack')(); await last('previoustrack')(); await last('pause')(); await last('play')(); await last('seekto')({ seekTime: 12.5 });
await tick();
ok(JSON.stringify(calls) === JSON.stringify(['/stream/next', '/stream/prev', '/stream/pause', '/stream/resume', '/stream/seek']), 'handlers call /stream/next, /stream/prev, /stream/pause, /stream/resume, /stream/seek: ' + calls.join(' '));
ok(!log.some(([a, f]) => (a === 'seekbackward' || a === 'seekforward') && f !== null), 'seekbackward / seekforward never get a handler');
console.log(fails ? 'RESULT FAIL (' + fails + ')' : 'RESULT PASS'); process.exit(fails ? 1 : 0);
