// 0.8.3 (Trevor): the Analog dial tick LEDs and the CD / record / tape art stood still, then came back by themselves.
// Shared cause: they were gated on the raw prefers-reduced-motion media query (WebView2 reports "reduce" when Windows Animation effects
// are off, e.g. over remote desktop) and nothing restarted them when the window came back. Now: an in-app Reduce motion setting
// (default Off), a matchMedia change listener, and a wake on visibility / focus / pageshow / resume. Every EQ surface reads the saved EQ style.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const js = process.env.JS_DIR || new URL('../../src/WavWiz.Server/wwwroot/js', import.meta.url).pathname;
const rd = f => readFileSync(join(js, f), 'utf8');
const css = readFileSync(join(js, '..', 'app.css'), 'utf8');

test('Reduce motion: Off (default) never holds animations still, On always does, Follow Windows reads the media query', async () => {
  const mem = new Map(); const store = { getItem: k => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)) };
  let reduce = true;
  globalThis.matchMedia = () => ({ get matches() { return reduce; }, addEventListener() {} });
  const m = await import(pathToFileURL(join(js, 'reducemotion.js')).href);
  assert.equal(m.loadReduceMotion(store), 'off', 'default Off');
  assert.equal(m.reduceMotion('off'), false, 'Off: Windows "reduce" no longer freezes anything');
  assert.equal(m.reduceMotion('on'), true);
  assert.equal(m.reduceMotion('windows'), true); reduce = false; assert.equal(m.reduceMotion('windows'), false);
  assert.deepEqual(m.RM_CHOICES.map(c => c[1]), ['Off', 'Follow Windows', 'On']);
});

test('dial LEDs: gated on the in-app setting (not the raw media query), off on TV, repainted when the page comes back', () => {
  const ev = rd('eqview.js');
  assert.match(ev, /const ringsOn = \(\) => style === 'dials' && !globalThis\.document\?\.documentElement\.classList\.contains\('tv'\) && !reduceMotion\(\);/);
  assert.doesNotMatch(ev, /ringsOn = [^\n]*prefers-reduced-motion/);
  assert.match(ev, /addEventListener\?\.\('visibilitychange'/); assert.match(ev, /addEventListener\?\.\('focus', repaint\)/);
  assert.match(ev, /ringMq\.addEventListener\?\.\('change', syncRingMode\)/, 'media query changes are re-read');
});

test('art spin: runs unless Reduce motion is On, and is woken after a hidden / occluded window comes back', () => {
  assert.match(css, /html:not\(\[data-rm="on"\]\) \.pn-art-record\.playing \.pr-lbl\{animation:pnspin 1\.8s linear infinite !important;animation-play-state:running !important\}/);
  assert.match(css, /html:not\(\[data-rm="on"\]\) \.pn-art-disc\.playing \.pn-cover,/);
  assert.match(css, /html\[data-animwake\] \.pn-art-disc\.playing \.pn-cover,/);
  const rm = rd('reducemotion.js');
  for (const e of ['visibilitychange', 'focus', 'pageshow', 'resume']) assert.match(rm, new RegExp(`addEventListener\\?\\.\\('${e}', wakeAnims\\)`));
  assert.match(rd('viz.js'), /window\.addEventListener\('wavwiz:animwake', this\._wk\)/, 'visualizers restart too');
  assert.match(rd('appearance.js'), /'Reduce motion'/);
});

test('every EQ surface builds from the saved EQ style and follows a change', () => {
  for (const f of ['spkset.js', 'centerview.js', 'phonesound.js', 'eq.js', 'appearance.js']) assert.match(rd(f), /loadEqPrefs\(\)/, f);
  const sp = rd('spkset.js');
  assert.match(sp, /window\.addEventListener\('wavwiz:eqstyle', onSpkStyle\); window\.addEventListener\('storage', onSpkStyle\);/);
  assert.match(rd('appearance.js'), /window\.addEventListener\('wavwiz:eqstyle', onAppStyle\)/);
});
