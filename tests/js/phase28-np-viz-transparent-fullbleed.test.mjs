// HWMP-117 (Dec 20 2026, Trevor t3578u / t3579u): full-screen Now Playing Visualizer floats transparently over the blurred album art (no black box),
// the blurred backdrop is edge to edge in the right pane (no dark strip beside the left rail); follow-ups: themed round X instead of Close,
// themed Queue button, themed bottom-bar Play/Pause, live radio wave full width.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const www = path.resolve('src/WavWiz.Server/wwwroot');
const rd = f => fs.readFileSync(path.join(www, f), 'utf8');
const app = rd('premium/app.js'), css = rd('premium/premium.css'), viz5 = rd('premium/viz5.js');
const viz = rd('js/viz.js'), gl = rd('js/vizgl.js'), deck = rd('js/vizdeck.js'), scope = rd('js/vizscope.js'), needle = rd('js/vizneedle.js'), vu = rd('js/vizvu.js'), lw = rd('js/livewave.js');
const fn = (src, name) => { const i = src.indexOf('function ' + name + '('); assert.ok(i >= 0, name + ' exists'); return src.slice(i, src.indexOf('\n}\n', i) + 3); };

test('Now Playing visualizer hosts mount the classic visualizer in transparent mode (Jukebox backdrop unchanged)', () => {
  assert.match(viz5, /host\.dataset\.vzp \? \{ preview: true \} : \{ crisp: true, transparent: true \}/);
  assert.match(viz, /transparent = false \} = \{\}\)/);
  assert.match(viz, /getContext\('2d', \{ alpha: this\.transparent \}\)/, 'alpha canvas for the transparent view');
  assert.match(viz, /this\.canvas\.style\.background = this\.transparent \? 'transparent' : BG/);
  assert.match(viz, /paintDark\(\) \{ try \{ if \(this\.transparent\) \{ this\.ctx\.clearRect\(0, 0, this\.canvas\.width, this\.canvas\.height\); return; \}/);
  assert.match(css, /html\.pm \.cov\.vizc,html\.pm \.cov\.vizc \.vizcanvas\{background:transparent!important/);
});

test('every 2D look skips its dark plate in transparent mode; scope trails fade with destination-out', () => {
  assert.match(deck, /if \(this\.transparent\) ctx\.clearRect\(0, 0, w, h\); else \{ ctx\.fillStyle = bg;/);
  assert.match(needle, /if \(!this\.transparent\) \{ ctx\.fillStyle = bg; ctx\.fillRect\(0, 0, w, h\); \}/);
  assert.match(vu, /if \(this\.transparent\) ctx\.clearRect\(0, 0, w, h\); else \{ ctx\.fillStyle = '#05070a';/);
  assert.match(scope, /if \(this\.transparent\) ctx\.clearRect\(0, 0, w, h\);/);
  assert.match(scope, /ctx\.globalCompositeOperation = 'destination-out'; ctx\.fillStyle = 'rgba\(0,0,0,'/);
  assert.match(scope, /if \(!this\.transparent\) \{ ctx\.fillStyle = vg;/);
  for (const s of [deck, scope, needle]) assert.match(s, /this\.transparent = !!opts\.transparent/);
  for (const e of ['needle', 'SCENES_2D', 'VuScene']) assert.ok(viz.includes('transparent: this.transparent'), e + ' gets the flag');
});

test('GPU looks: shared context keeps alpha and the composite turns the dark background into transparency only for transparent views', () => {
  assert.match(gl, /const opts = \{ alpha: true,/);
  assert.match(gl, /uniform float u_clear;/);
  assert.match(gl, /if \(u_clear > 0\.5\) \{/);
  assert.match(gl, /present\(t, post = null\) \{ const transparent = !!this\.transparentView/); assert.match(viz, /g\.transparentView = this\.transparent;/);
  assert.match(gl, /u_clear: transparent \? 1 : 0/);
  assert.match(gl, /gl_FragColor = vec4\(col, 1\.0\);/, 'opaque views still write alpha 1');
  assert.match(viz, /g\.present\(this\.target, this\.postFor\(\)\)/); assert.match(viz, /if \(this\.scene\) this\.scene\.transparent = this\.transparent;/);
});

test('full-screen Now Playing backdrop starts at the right edge of the left rail and fills the right pane', () => {
  assert.match(app, /<main class="main pg-' \+/);
  assert.match(css, /html\.pm main\.pg-np > \.amb\{left:0;right:0;top:0;bottom:0\}/);
  assert.match(css, /\.pg-np \.amb\{position:absolute;left:104px;right:0;top:0;bottom:0;overflow:hidden\}/);
  assert.match(css, /\.pg-np \.amb \.b\{position:absolute;inset:-120px;/, 'blur bleed past all four edges');
  assert.match(css, /\n\.amb\{position:absolute;inset:0;overflow:hidden\}/, 'phone backdrop full viewport');
});

test('full-screen Now Playing bottom-right: themed Queue button and compact round X instead of Close', () => {
  const desk = fn(app, 'pageNp');
  assert.match(desk, /<span class="ibtn npx npclose" data-act="closenp" title="Close" aria-label="Close" role="button">' \+ I\('x', 18\)/);
  assert.ok(!desk.includes("'Close</span>"), 'no Close text');
  assert.match(css, /html\.pm:not\(\.handset\) \.pg-np \.npclose\{position:absolute;top:40px;right:26px/, 'HWMP-128: the round X now sits in the top-right corner');
});

test('bottom Now Playing bar Play/Pause follows the theme (desktop bar and phone mini player)', () => {
  assert.match(css, /html\.pm \.bar \.bctl \.btns \.pp,html\.pm\.handset \.mp \.pbtn\{color:var\(--on-accent,#fff\);background:linear-gradient\(180deg,color-mix\(in srgb,var\(--accent\) 86%,#fff\),var\(--accent\)\)/);
  assert.match(css, /\.mp \.pbtn:hover\{box-shadow:0 0 0 3px color-mix\(in srgb,var\(--accent\)/);
});

test('live radio wave uses the layout width, so the scaled desktop Now Playing stage no longer shrinks it', () => {
  assert.match(lw, /const W = Math\.round\(host\.clientWidth \|\| r\.width\)/);
  assert.ok(!lw.includes('const W = Math.round(r.width)'));
});
