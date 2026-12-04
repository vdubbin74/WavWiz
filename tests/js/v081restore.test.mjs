// 0.8.1: restore-down from maximized (the caption button) must give the narrow phonelook layout.
// The Player host answers Maximize / Restore with {cmd:'win',state} AFTER the page's own resize event, so html.wtb-maxed was still set when the
// layout was re-evaluated at 560 px and the 3-pane desktop stayed. Two guards: a stale maximized flag is ignored on a small window, and the
// state message re-runs the layout (resize) once the class changes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { installDom } from './minidom.mjs';
installDom();

const www = process.env.WWW_DIR || new URL('../../src/WavWiz.Server/wwwroot', import.meta.url).pathname;
const js = process.env.JS_DIR || join(www, 'js');
const { isNarrowLayout, isFillingScreen, MAXED_MIN_RATIO } = await import(join(js, 'phonelook.js'));

test('a stale maximized flag does not keep a small restored window on the desktop layout', () => {
  assert.equal(isNarrowLayout(560, 1, 1, 1920, { maximized: true, outerW: 576 }), true, '1920 -> 560 restore-down');
  assert.equal(isNarrowLayout(900, 1, 1, 1920, { maximized: true }), true);
  assert.equal(isNarrowLayout(1000, 1, 1, 1920, { maximized: true }), false, 'a flag on a window over half the screen is still believed');
  assert.equal(isFillingScreen(560, 1920, 576, true), false);
  assert.ok(MAXED_MIN_RATIO > 0 && MAXED_MIN_RATIO <= 0.85);
});

test('real maximized windows are unchanged (TV, 4K 300 % / 350 %, no screen info)', () => {
  assert.equal(isNarrowLayout(1920, 1, 1, 1920, { maximized: true }), false);
  assert.equal(isNarrowLayout(1024, 1, 3, 1280, { maximized: true }), false);
  assert.equal(isNarrowLayout(1097, 1, 3.5, 1097, { maximized: true }), false);
  assert.equal(isNarrowLayout(1024, 1, 1, 0, { maximized: true }), false, 'no screen width: the flag stands');
  assert.equal(isNarrowLayout(430, 1, 3, 430, { maximized: true }), true, 'phone-sized screen stays phonelook');
});

test('titlebar setState re-runs the layout when the maximized state changes (and only then)', () => {
  const src = readFileSync(join(js, 'titlebar.js'), 'utf8');
  assert.match(src, /was = root\.classList\.contains\('wtb-maxed'\)/);
  assert.match(src, /if \(was !== on\) \{ try \{ window\.dispatchEvent\(new Event\('resize'\)\)/);
});

test('Roomy only: the slide-over Devices panel keeps a 380 px minimum; full / medium sizing untouched', () => {
  const css = readFileSync(join(www, 'app.css'), 'utf8');
  assert.match(css, /\.desk\.roomy\{--roomydevmin:380px\}/);
  assert.match(css, /\.desk\.roomy\.roomyopen \.devpanel\{[^}]*width:clamp\(var\(--roomydevmin\),calc\(26vw \/ var\(--z,1\)\),440px\)/);
  assert.match(css, /\.desk\.roomy \.devpanel\.devglide:not\(\.expanded\)>\.devbody\{width:clamp\(var\(--roomydevmin\),27%,440px\)\}/);
  assert.match(css, /\.desk\.roomy\.devfull \.devpanel\.expanded \.dexp-main\.e42\{grid-template-columns:clamp\(200px,calc\(20vw \/ var\(--z,1\)\),340px\) minmax\(0,1fr\) var\(--roomydevmin\)!important\}/);
  assert.match(css, /\.desk\.tight \.devpanel\{[^}]*width:clamp\(300px,calc\(26vw/, 'tight (Auto) panel keeps its own sizing');
  assert.match(css, /\.desk\.devfull \.devpanel\.expanded \.dexp-main\.e42,\.desk\.roomy\.devfull \.devpanel\.expanded \.dexp-main\.e42\{grid-template-columns:clamp\(250px/, 'full sizing rule unchanged');
});
