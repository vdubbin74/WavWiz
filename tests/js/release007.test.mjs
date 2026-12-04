import test from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { whatsNewVersion, vge, buildVersion } from './_ver.mjs';   // 0.7.0 item 5c
const js = process.env.JS_DIR;
const imp = n => import(pathToFileURL(`${js}/${n}.js`).href);
const src = n => readFileSync(join(js, n), 'utf8');
const ws = await imp('wsconn');

test('0.0.7 ws: backoff grows, is capped at ~10 s and has jitter', () => {
  assert.equal(ws.backoffMs(0, () => 0.5), 500);
  assert.equal(ws.backoffMs(1, () => 0.5), 1000);
  assert.equal(ws.backoffMs(10, () => 0.5), 10000);
  assert.ok(ws.backoffMs(20, () => 1) <= 12500);
  assert.ok(ws.backoffMs(3, () => 0) < ws.backoffMs(3, () => 1));
});

test('0.0.7 ws: plain http uses ws:// with the ticket in the query; https uses wss://', () => {
  assert.equal(ws.wsUrl('/ws', 'AB', { protocol: 'http:', host: '192.168.1.20:47800' }), 'ws://192.168.1.20:47800/ws?ticket=AB');
  assert.equal(ws.wsUrl('/ws/viz?delayMs=0', 'AB', { protocol: 'https:', host: 'h:1' }), 'wss://h:1/ws/viz?delayMs=0&ticket=AB');
  assert.equal(ws.wsUrl('/ws', null, { protocol: 'http:', host: 'h' }), 'ws://h/ws');
});

test('0.0.7 every live socket goes through wsconn (no raw cookie-only WebSockets left)', () => {
  for (const f of ['main.js', 'room.js', 'viz.js', 'calibrate.js']) assert.doesNotMatch(src(f), /new WebSocket\(/, f);
  assert.match(src('wsconn.js'), /auth\/ws-ticket/);
  assert.match(src('wsconn.js'), /visibilitychange/);
  assert.match(src('wsconn.js'), /pageshow/);
});

test('0.0.7 phone audio: one shared AudioContext, unlock on touchend/click, auto-join default on phones', async () => {
  const s = src('room.js');
  assert.equal((s.match(/new AC\(/g) || []).length, 2);        // only inside sharedCtx (with and without options)
  assert.match(s, /'touchend', 'click'/);
  assert.doesNotMatch(s, /ctx\?\.close\(\)/);
  assert.doesNotMatch(s, /start\.click\(\)/);                     // the device page no longer starts a second PhoneRoom at load
  globalThis.localStorage ??= { getItem: () => null, setItem() {} };
  const room = await imp('phonejoin');
  assert.equal(room.wantsAutoJoin(null, true), true);
  assert.equal(room.wantsAutoJoin('0', true), false);
  assert.equal(room.wantsAutoJoin(null, false), true);          // 0.2.0 item 1: every browser joins, not only phones
  assert.equal(room.wantsAutoJoin('1', false), true);
  assert.equal(room.isPhoneUa('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)'), true);
});

const vc = await imp('vizcore');
const memStore = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) }; };
const tone = (amp, f = 60) => Uint8Array.from({ length: 1024 }, (_, i) => Math.max(0, Math.min(255, Math.round(128 + 127 * amp * Math.sin(2 * Math.PI * f * i / 48000)))));

test('0.0.7 viz list: Waveform river, Speaker cone, Ring first (0.8.1: Particle burst removed); milkdrop maps to Graphic EQ', () => {
  assert.deepEqual(vc.VIZ_LIST.map(([k]) => k).slice(0, 3), ['river', 'needle', 'wavwiz']);   // 0.8.1: Analog needle replaced Speaker cone
  assert.deepEqual(vc.VIZ_LIST.map(([, t]) => t).slice(0, 3), ['Waveform river', 'Analog needle', 'Ring']);
  assert.equal(vc.normEngine('milkdrop'), 'geq'); assert.equal(vc.normEngine('cone'), 'needle'); assert.equal(vc.normEngine(undefined), 'geq');   // 0.8.1: default Graphic EQ
});

test('0.0.7 viz settings: per-look, clamped, saved separately; theme vs custom palette', () => {
  const st = memStore();
  vc.saveSettings('river', { colorMode: 'custom', primary: '#00ff00', intensity: 900, speed: -1, density: 60, shake: false }, st);     // 0.1.3: 0-100 %
  const r = vc.loadSettings('river', st), p = vc.loadSettings('needle', st);
  assert.equal(r.colorMode, 'custom'); assert.equal(r.primary, '#00FF00'); assert.equal(r.intensity, 100); assert.equal(r.speed, 0); assert.equal(r.density, 60); assert.equal(r.shake, 0);
  assert.deepEqual(p, vc.cleanSettings({}, 'needle'));   // 0.0.8: settings carry the look's own effect controls
  assert.deepEqual(vc.palette(r, { accent: '#FF3C00', accent2: '#19C3B1' }).p, [0, 1, 0]);
  const t = vc.palette(p, { accent: '#FF0000', accent2: '#0000FF' }); assert.deepEqual(t.p, [1, 0, 0]); assert.deepEqual(t.s, [0, 0, 1]);
  vc.resetSettings('river', st); assert.equal(vc.loadSettings('river', st).colorMode, 'theme');
});

test('0.0.7 energy features: calm idle, kick fires flash + surge + shake on heavy bass, all decay', () => {
  const f = new vc.Features(); f.mood = 'energetic';          // 0.1.1: the 0.0.8 response lives on as Mood = Energetic (default is Calm)
  for (let i = 0; i < 60; i++) f.push(null, 16.7);
  assert.equal(f.idle, true); assert.ok(f.flash < 0.01 && f.surge < 0.01 && f.shake < 0.01);
  for (let i = 0; i < 40; i++) f.push(tone(0.02), 33);           // quiet bed so the beat average settles
  let kicked = false; for (let i = 0; i < 6 && !kicked; i++) { f.push(tone(0.95), 33); kicked = kicked || f.kick; }
  assert.ok(kicked, 'a loud bass hit is a kick'); assert.equal(f.idle, false);
  assert.ok(f.flash > 0.4 && f.surge > 0.5, `flash ${f.flash} surge ${f.surge}`); assert.ok(f.shake > 0.3, 'heavy bass shakes the camera');
  for (let i = 0; i < 90; i++) f.push(null, 16.7);
  assert.ok(f.flash < 0.05 && f.surge < 0.05 && f.shake < 0.05); assert.equal(f.idle, true);
});

test('0.0.7 particle counts: thousands on desktop and phones, never a few dim dots', () => {
  assert.ok(vc.particleCount(4200, 1, false) >= 4000);
  assert.ok(vc.particleCount(2600, 1, true) >= 2000);
  assert.ok(vc.particleCount(900, 0.25, false) >= 300);
});

test('0.0.7 WebGL looks: WebGL 1 (iOS), additive glow, trails, shockwaves, no eval; CSP drops unsafe-eval; butterchurn gone', () => {
  const g = src('vizgl.js');
  assert.match(g, /getContext\('webgl'/); assert.match(g, /'webgl2'/);      // 0.1.3: WebGL 2 first, WebGL 1 fallback (older iPhones)
  assert.match(g, /blendFunc\(gl\.ONE, gl\.ONE\)/); assert.match(g, /preserveDrawingBuffer: false/);   // 0.0.8: one shared context renders into per-view framebuffers
  for (const c of ['RiverScene', 'RingScene']) assert.match(g, new RegExp('class ' + c));
  assert.doesNotMatch(g, /class (WarpScene|TunnelScene|ConeScene)|STAR_VS/);   // 0.8.1: Speaker cone -> Analog needle (Canvas 2D)   // 0.8.1: Particle burst + Neon tunnel removed
  for (const f of ['vizgl.js', 'viz.js', 'vizcore.js', 'vizpage.js']) assert.doesNotMatch(src(f), /new Function|eval\(/);
  const cs = readFileSync(new URL('../../src/WavWiz.Server/Host/WavWizServer.cs', import.meta.url), 'utf8').replace(/\/\/.*$/gm, '');
  assert.doesNotMatch(cs, /'unsafe-eval'/);
  assert.doesNotMatch(src('viz.js'), /butterchurn|loadVendor/);
});

test('0.0.7 pages: View > Theme… / Visualizer… open pages (desktop + phone); Settings no longer lists themes or looks', () => {
  const m = src('menu.js'), st = src('settings.js'), main = src('main.js');
  // 0.2.1 F8 supersedes: Theme and Visualizer are folded into Settings > Appearance; old routes open it there
  assert.doesNotMatch(m, /'Theme…'|'Visualizer…'/);
  assert.match(st, /appearancePane\(/); assert.match(src('appearance.js'), /themeCard\(\), viz = vizCard\(\)/);   // 0.2.2 T2: sub-sections
  // 0.7.0 item 5c: F125 / 0.6.8-#5 - a real phone has no Visualizer sub-tab, so Visualizer… opens Appearance > Theme there
  // 0.8.1 phone viz (option A): F125 undone - Visualizer… opens Appearance > Visualizer on phones too
  assert.match(main, /if \(k === 'themes' \|\| k === 'visualizer'\) return openSettings\(S, refreshAll, go, k === 'themes' \? 'theme' : 'viz'\)/);
});

test('0.0.7 transport: SVG icon set, no emoji transport glyphs; themed zone Add', () => {
  const n = src('now.js');
  for (const e of ['⏮', '⏭', '🔁', '■', '⇄', '❚❚', '🔈']) assert.ok(!n.includes(`'${e}'`), 'emoji ' + e);
  for (const k of ['play', 'pause', 'prev', 'next', 'shuffle', 'repeat', 'repeatOne', 'stop', 'volume', 'eq']) assert.match(src('icons.js'), new RegExp('\\b' + k + ':'));
  assert.match(src('devices.js'), /accent-o zadd/);
  assert.match(readFileSync(join(js, '../app.css'), 'utf8'), /\.zadd\{[^}]*var\(--accent\)/);
});

test('0.0.7 version strings', () => {
  assert.ok(vge(whatsNewVersion(src('about.js')), '0.0.7'));   // 0.7.0 item 5c: any later release (was a pinned list of versions)
  assert.doesNotMatch(src('about.js'), /butterchurn/);
});
