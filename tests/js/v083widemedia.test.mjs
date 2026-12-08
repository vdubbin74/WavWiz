// 0.8.3: a full-screen window that keeps the desktop layout with a CSS viewport of 1100 or less (4K TV at 350 %, or page zoom on top of 300 % / 250 %)
// had the script's "desktop" and the CSS (min-width:1101px) blocks disagree: expanded Library without Up next, Roomy that looked like Full, the queue
// opening full screen. The width breakpoint is re-pointed to the desktop while that happens, and put back afterwards.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const www = process.env.WWW_DIR || new URL('../../src/WavWiz.Server/wwwroot', import.meta.url).pathname;
const js = process.env.JS_DIR || join(www, 'js');
const P = await import(pathToFileURL(join(js, 'phonelook.js')).href);

test('wideMediaText: desktop width blocks match, phone width blocks do not, others untouched', () => {
  assert.equal(P.wideMediaText('(min-width: 1101px)'), 'all');
  assert.equal(P.wideMediaText('(min-width:1101px)'), 'all');
  assert.equal(P.wideMediaText('(max-height: 800px) and (min-width: 1101px)'), '(max-height: 800px)');
  assert.equal(P.wideMediaText('(min-width: 1101px) and (hover: hover)'), '(hover: hover)');
  assert.equal(P.wideMediaText('(max-width: 1100px)'), 'not all');
  assert.equal(P.wideMediaText('(max-width: 1100px), (max-height: 520px)'), 'not all, (max-height: 520px)');
  assert.equal(P.wideMediaText('(max-width: 1100px) and (max-height: 700px)'), 'not all');
  for (const t of ['(min-width: 1280px)', '(hover: hover) and (pointer: fine)', '(prefers-reduced-motion: reduce)', '(max-width: 700px)']) assert.equal(P.wideMediaText(t), null, t);
});

test('needsWideMedia: only a desktop-layout window at phone width', () => {
  assert.equal(P.needsWideMedia(false, 1024), true); assert.equal(P.needsWideMedia(false, 1100), true);
  assert.equal(P.needsWideMedia(false, 1101), false); assert.equal(P.needsWideMedia(false, 1920), false);
  assert.equal(P.needsWideMedia(true, 1024), false, 'the phone look keeps the phone CSS');
  assert.equal(P.needsWideMedia(false, 0), false);
});

test('setWideMedia remaps nested media rules once and restores them exactly', () => {
  const rule = t => ({ media: { mediaText: t }, cssRules: [] });
  const a = rule('(min-width: 1101px)'), b = rule('(max-width: 1100px), (max-height: 520px)'), c = rule('(min-width: 1280px)'), inner = rule('(max-width: 1100px)');
  const sup = { cssRules: [inner] };   // e.g. @supports { @media ... }
  const cls = new Set();
  const doc = { styleSheets: [{ cssRules: [a, b, c, sup] }, { get cssRules() { throw new Error('cross-origin'); } }], documentElement: { classList: { add: k => cls.add(k), remove: k => cls.delete(k) } } };
  assert.equal(P.setWideMedia(true, doc), 3);
  assert.equal(a.media.mediaText, 'all'); assert.equal(b.media.mediaText, 'not all, (max-height: 520px)'); assert.equal(c.media.mediaText, '(min-width: 1280px)'); assert.equal(inner.media.mediaText, 'not all');
  assert.ok(cls.has('widemedia'));
  assert.equal(P.setWideMedia(true, doc), 3, 'idempotent');
  assert.equal(P.setWideMedia(false, doc), 0);
  assert.equal(a.media.mediaText, '(min-width: 1101px)'); assert.equal(b.media.mediaText, '(max-width: 1100px), (max-height: 520px)'); assert.equal(inner.media.mediaText, '(max-width: 1100px)');
  assert.ok(!cls.has('widemedia'));
});

test('wiring: installPhoneLook applies it; the expanded Library Up next column narrows below ~1120 px instead of vanishing', () => {
  const s = readFileSync(join(js, 'phonelook.js'), 'utf8');
  assert.match(s, /setWideMedia\(needsWideMedia\(on, globalThis\.innerWidth\), doc\)/);
  const css = readFileSync(join(www, 'app.css'), 'utf8');
  assert.match(css, /\.desk\.libexpanded\{--rightw:clamp\(min\(380px,calc\(34vw \/ var\(--z,1\)\)\),calc\(25vw \/ var\(--z,1\)\),520px\)!important/);
});
