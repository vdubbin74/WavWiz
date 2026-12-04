// 0.7.1 t2052u / t2055u: Settings > Appearance > Zone edge light. Six styles, default Waveform, per device (localStorage), applied live as
// html[data-edgelight]; reduced motion = a static lit edge; transform / opacity animations only; a short card gets no smear.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
const dir = process.env.JS_DIR || new URL('../../src/WavWiz.Server/wwwroot/js', import.meta.url).pathname;
const css = readFileSync(join(dir, '../app.css'), 'utf8'), rd = f => readFileSync(join(dir, f), 'utf8');
const mem = () => { const m = new Map(); return { getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; };

test('styles, default and persistence', async () => {
  const e = await import(pathToFileURL(join(dir, 'edgelight.js')).href);
  assert.deepEqual(e.EDGE_STYLES.map(([id, nm]) => nm), ['Waveform', 'Light pipe', 'Heartbeat', 'Heartthrob', 'Gradient', 'Off']);
  const st = mem(); assert.equal(e.loadEdge(st), 'wave', 'default Waveform');
  for (const id of ['pipe', 'heartbeat', 'heartthrob', 'gradient', 'off', 'wave']) { assert.equal(e.applyEdge(id, st), id); assert.equal(e.loadEdge(st), id); }
  assert.equal(e.applyEdge('bogus', st), 'wave'); st.setItem(e.EDGE_KEY, 'nope'); assert.equal(e.loadEdge(st), 'wave');
});
test('Appearance row: Zone edge light radios apply live; reset + reapply include it; main.js loads it at boot', () => {
  const ap = rd('appearance.js');
  assert.match(ap, /'Zone edge light'/); assert.match(ap, /role: 'radiogroup', 'aria-label': 'Zone edge light'/);
  assert.match(ap, /'data-edge': id, title: tip, onclick: \(\) => \{ applyEdge\(id\); draw\(\); \}/);
  assert.match(rd('settingsui.js'), /THEME_RESET_KEYS = \[[^\]]*'wavwiz\.edgelight'\]/);
  assert.match(rd('settings.js'), /el\.applyEdge\?\.\(el\.loadEdge\(\)\)/);
  assert.match(rd('main.js'), /import '\.\/edgelight\.js';/);
  assert.match(rd('edgelight.js'), /document\.documentElement\.dataset\.edgelight = s;/);
});
test('CSS: one rule per style on the playing trim; Waveform is the default and uses a fixed px wavelength; no smear on short cards', () => {
  const sel = id => new RegExp(`html\\[data-edgelight="${id}"\\]\\)?[^{]*\\.qb42\\.playing > \\.cgrip69::after \\{`);
  for (const id of ['pipe', 'heartbeat', 'heartthrob', 'gradient', 'wave', 'off']) assert.match(css, sel(id), id);
  assert.match(css, /:is\(html\[data-edgelight="wave"\], html:not\(\[data-edgelight\]\)\)/, 'Waveform without the attribute too');
  // t2057u / t2058u: Waveform = two interwoven wave lines (main + second theme color), only on PLAYING zones
  const W = ':is(html[data-edgelight="wave"], html:not([data-edgelight])) .tree42 .qb42.playing > .cgrip69';
  assert.ok(css.includes(W + '::before { background: var(--accent); -webkit-mask-image: url("data:image/svg+xml,'), 'line 1: theme main color through an SVG wave mask');
  assert.ok(css.includes(W + '::after { background: var(--accent2); -webkit-mask-image: url("data:image/svg+xml,'), 'line 2: theme second color');
  const masks = [...css.matchAll(/mask-image: url\("data:image\/svg\+xml,([^"]+)"\)/g)].map(m => decodeURIComponent(m[1]));
  // 0.8.1 t2746u/t2747u: a filled ribbon whose period is exactly the 40px tile (the path meets itself at y=0 and y=40), half a wave apart
  const A = 'M6.4 0 C 10.4 6.667 10.4 13.333 6.4 20 C 2.4 26.667 2.4 33.333 6.4 40 L 4.6 40 C 0.6 33.333 0.6 26.667 4.6 20 C 8.6 13.333 8.6 6.667 4.6 0 Z';
  const B = 'M6.4 0 C 2.4 6.667 2.4 13.333 6.4 20 C 10.4 26.667 10.4 33.333 6.4 40 L 4.6 40 C 8.6 33.333 8.6 26.667 4.6 20 C 0.6 13.333 0.6 6.667 4.6 0 Z';
  assert.ok(masks.some(m => m.includes(A)) && masks.some(m => m.includes(B)), 'the two lines are half a wave apart (woven)');
  const mA = masks.find(m => m.includes(A));
  assert.match(mA, /width='14' height='40' viewBox='0 0 14 40'/, 'the SVG canvas is exactly one 40px tile, 14px trim wide');
  assert.match(mA, /fill-opacity='0\.22'/); assert.match(mA, /fill-opacity='0\.45'/); assert.match(mA, /fill-opacity='1'/);  // soft glow under a crisp core, all inside the trim
  assert.match(css, /mask-size: 14px 40px;/, 'mask-size matches the SVG tile and the 40px drift, so joins stay seamless at any DPR');
  assert.match(css, /animation: ww-lp-weave 1\.4s ease-in-out infinite alternate, ww-lp-drift 2\.8s linear infinite;/);
  assert.ok(css.includes(W + '::after { background: var(--accent2);') && /::after \{ background: var\(--accent2\);[^}]*animation-delay: -1\.4s, 0s; \}/.test(css), 'the second line is half a cycle behind: they take turns');
  assert.match(css, /@keyframes ww-lp-weave \{ 0% \{ scale: 1\.06 1; opacity: 1; \} 100% \{ scale: \.82 1; opacity: \.5; \} \}/, 'swing + brightness: scale and opacity only, swing stays inside the trim');
  assert.match(css, /@keyframes ww-lp-drift \{ 0% \{ translate: 0 0; \} 100% \{ translate: 0 40px; \} \}/, 'slow drift of exactly one wavelength: seamless');
  assert.match(css, /cgrip69 \{\n  --ww-trim-w: 14px; opacity: 1; overflow: hidden; clip-path: none;/, 'clipped to the 14px trim and the card\'s rounded left edge; no glow bleed');
  assert.match(css, /left: 0; right: 0; width: auto; top: -40px/, 'the layers fill the trim only (they do not hang outside the card)');
  assert.ok(!/\.qb42:not\(\.playing\)[^{]*cgrip69::(before|after)[^{]*\{[^}]*mask-image/.test(css) && !css.includes('.qb42.idle > .cgrip69::before'), 'idle / empty zones: plain edge, no wave');
  const Wh = 'html.handset:is([data-edgelight="wave"], :not([data-edgelight])) .tree42 .qb42.playing > .cgrip69';
  assert.ok(css.includes(Wh + '::before, ' + Wh + '::after { opacity: .9 !important; scale: 1 1; translate: 0 0; }'), 'phone reduced motion: the glowing wave stands still');
  assert.match(css, /--lp-t: clamp\(8px, 22%, 64px\)/, 'Light pipe head scales with the card (was 28% with a 28px floor = a smear on a 42px card)');
  assert.doesNotMatch(css, /@keyframes ww-pipe/, 'the old top-animating travel is gone');
  const kf = [...css.matchAll(/@keyframes ww-lp-[a-z]+ \{([^\n]*)\}/g)].map(m => m[1]).join(' ');
  assert.doesNotMatch(kf, /\b(top|height|left|box-shadow|filter|background)\s*:/, 'transform / opacity only');
  assert.match(css, /html\[data-edgelight="off"\] \.tree42 \.qb42\.playing > \.cgrip69::after \{ opacity: 0; animation: none; \}/);
});
test('reduced motion: static lit edge on a real phone (html.handset); desktop keeps the chosen motion', () => {
  const i = css.indexOf('@media (prefers-reduced-motion: reduce) {\n  html.handset .tree42 .qb42.playing > .cgrip69'); assert.ok(i > 0, 'phone freeze is gated on html.handset');
  const b = css.slice(i, css.indexOf('\n}\n', i));
  assert.match(b, /html\.handset \.tree42 \.qb42\.playing > \.cgrip69, html\.handset \.tree42 \.qb42\.playing > \.cgrip69::after, html\.handset \.tree42 \.qb42\.playing > \.cgrip69::before \{ animation: none !important; \}/);
  assert.match(b, /html\.handset \.tree42 \.qb42\.playing > \.cgrip69::after, html\.handset \.tree42 \.qb42\.playing > \.cgrip69::before \{ opacity: 0 !important; \}/);
  assert.match(b, /html\.handset \.tree42 \.qb42\.playing > \.cgrip69 \{ opacity: 1 !important; \}/);
  assert.doesNotMatch(b, /html \.tree42 \.qb42\.playing > \.cgrip69, html \.tree42/);
  assert.match(css, /\.qb42\.playing > \.cgrip69::after \{\n  top: 0;[^}]*pointer-events: none;/, 'the light never takes the pointer');
  assert.match(rd('tree42.js'), /closest\('\.zgut42,\.cgrip69'\)/, 'drag still starts on the trim');
});
