// WavWiz 0.8.1 phone viz (option A, t2701 approved): on a real phone a tap on the Now Playing art square swaps cover / Record <-> the
// chosen visualizer in the same square; Appearance > Visualizer is back on phones (F125 undone).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const js = process.env.JS_DIR || new URL('../../src/WavWiz.Server/wwwroot/js', import.meta.url).pathname;
const rd = n => readFileSync(`${js}/${n}`, 'utf8');
const css = readFileSync(`${js}/../app.css`, 'utf8');
const now = rd('now.js');
const block = (() => { const i = css.indexOf('/* 0.8.1 phone viz (option A)'); assert.ok(i > 0, 'css block'); return css.slice(i, css.indexOf('/* 0.8.0 phone mini bar', i)); })();

test('0.8.1 phone viz: CSS layer is gated on html.handset only (never width, never phonelook) and stays in the art square', () => {
  const rules = block.replace(/\/\*[\s\S]*?\*\//g, '').split('}').map(r => r.trim()).filter(Boolean);
  assert.ok(rules.length >= 5);
  for (const r of rules) {
    const sel = r.split('{')[0].trim();
    if (sel === '.np-phone-viz') { assert.match(r, /display:none/); continue; }   // default: never shown
    assert.match(sel, /^html\.handset /, sel);
  }
  assert.doesNotMatch(block.replace(/\/\*[\s\S]*?\*\//g, ''), /@media|phonelook|max-width|\bvw\b|\bvh\b/);
  assert.match(block, /\.pn-art-viz>\.np-phone-viz\{display:block;position:absolute;inset:0/);
  assert.match(block, /\.pn-art-viz>:not\(\.np-phone-viz\)\{visibility:hidden\}/, 'cover and Record hide under the visualizer');
});

test('0.8.1 phone viz: tap toggles, default cover art, session-only memory, handset-gated', () => {
  assert.match(now, /const PV_KEY = 'wavwiz\.phoneviz';/);
  assert.match(now, /let phoneVizOn = false; try \{ phoneVizOn = sessionStorage\.getItem\(PV_KEY\) === '1'; \}/, 'default = cover art, sessionStorage only');
  assert.doesNotMatch(now, /localStorage\.setItem\(PV_KEY/);
  assert.match(now, /const handsetOn = \(\) => \{ const c = document\.documentElement\.classList; return c\.contains\('handset'\) && !c\.contains\('tv'\); \};/);
  assert.match(now, /function togglePhoneViz\(\) \{\n\s*if \(!handsetOn\(\)\) return;/);
  assert.match(now, /phoneArt\.addEventListener\('click'/);
  assert.match(now, /phoneArt\.addEventListener\('keydown'/);
  assert.match(now, /const hs = handsetOn\(\), showViz = hs && phoneVizOn;/);
  assert.match(now, /phoneArt\.replaceChildren\(npCover\(ait, 768, ''\), phoneRec, phoneVizHost\)/, 'a new cover keeps the viz layer');
});

test('0.8.1 phone viz: the render loop only exists while the visualizer side is on screen', () => {
  const ens = now.slice(now.indexOf('function ensurePhoneViz()'), now.indexOf('function togglePhoneViz()'));
  for (const g of ['showViz', 'phoneLookOn()', 'phoneArt.offsetWidth > 0', '!document.hidden', '!kioskOpen()', '!vizPrefs().forced']) assert.ok(ens.includes(g), g);
  assert.match(ens, /if \(!want\) \{ if \(pviz\) \{ pviz\.destroy\(\); pviz = null; \} return; \}/);
  assert.match(now, /new ResizeObserver\(\(\) => ensurePhoneViz\(\)\)\.observe\(phoneArt\)/, 'leaving Now Playing (art size 0) stops it');
  assert.match(now, /document\.addEventListener\('visibilitychange', \(\) => ensurePhoneViz\(\)\)/);
  assert.match(now, /window\.addEventListener\('wavwiz:viz', \(\) => \{ if \(pviz\)/, 'engine / quality changes follow Settings');
  // the hidden desktop stage never runs a second Viz on a phone
  assert.match(now, /const covered = listCovers\(\)[^\n]*\n\s*\|\| \(document\.documentElement\.classList\.contains\('handset'\) && !document\.documentElement\.classList\.contains\('tv'\)\);/);
});

test('0.8.1 phone viz: Appearance > Visualizer and View > Visualizer open on phones', () => {
  const app = rd('appearance.js'), main = rd('main.js');
  assert.match(app, /export const appSubsFor = \(phone = isPhone\(\)\) => \(void phone, APP_SUBS\);/);
  assert.match(app, /export const appSubFor = \(id, phone = isPhone\(\)\) => \(void phone, id\);/);
  assert.doesNotMatch(app, /saved === 'viz'\) \{ try \{ sessionStorage\.setItem\(SUB_KEY, 'theme'\)/);
  assert.match(main, /openSettings\(S, refreshAll, go, k === 'themes' \? 'theme' : 'viz'\)/);
});
