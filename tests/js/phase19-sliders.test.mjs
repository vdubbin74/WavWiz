import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Dec 20 2026 (Trevor): the repeated "Scroll to fine-tune" captions are noise; sliders should glow in the theme color on hover,
// fine-tune with the mouse wheel, and volume sliders get compact - / + buttons that only show on hover or just after an adjustment.
const prem = path.resolve('src/WavWiz.Server/wwwroot/premium');
const rd = f => fs.readFileSync(path.join(prem, f), 'utf8');
const app = rd('app.js'), css = rd('premium.css'), q5 = rd('queues5.js'), sl = rd('sliders5.js');

test('No repeated "Scroll to fine-tune" caption under volume sliders', () => {
  for (const f of fs.readdirSync(prem).filter(f => /\.(js|css|html)$/.test(f))) assert.ok(!rd(f).includes('Scroll to fine-tune'), f + ' still has the caption');
  assert.match(q5, /spk-wheel/, 'speaker sliders keep their mouse-wheel fine-tuning class');
  assert.match(app, /input\.pm-rng\.spk-wheel/, 'the speaker slider wheel handler stays');
});

test('Slider hover glow uses the theme colors on range inputs, tracks and the seek bar', () => {
  const block = css.slice(css.indexOf('HWMP-104'));
  assert.ok(block.length > 100, 'HWMP-104 CSS block exists');
  assert.match(block, /@media \(hover:hover\) and \(pointer:fine\)/, 'glow only for mouse / desktop');
  assert.match(block, /html\.pm input\[type=range\]:hover[^{]*\{filter:drop-shadow\([^}]*var\(--hl/);
  assert.match(block, /\.track\[data-act="seek"\]|\.track:hover/);
  assert.match(block, /\[data-act="gvol"\]:hover \.track/);
  assert.match(block, /box-shadow:[^}]*var\(--accent\)/);
});

test('- / + fine-tune buttons: added around every volume slider, hidden at rest, shown on hover or briefly after adjusting, no layout shift', () => {
  assert.match(app, /import \{ installSliders5 \} from '\.\/sliders5\.js'/);
  assert.match(app, /installSliders5\(\{ nudgeTrack: \(el, delta\) => vslNudge\(el, delta\), seekBy: seekNudge \}\)/);
  for (const sel of ['data-act="spkvol"', 'data-act="qvol"', 'data-act="gvol"', 'data-act="svol"', 'data-act="master"']) assert.ok(sl.includes(sel), 'decorates ' + sel);
  assert.match(sl, /matchMedia\('\(hover: hover\) and \(pointer: fine\)'\)/, 'buttons are desktop / mouse only');
  assert.match(sl, /new MutationObserver\(soon\)/, 'sliders added by later renders get the buttons too');
  assert.match(sl, /SHOW_MS = 2500/);
  const block = css.slice(css.indexOf('HWMP-104'));
  assert.match(block, /html\.pm \.sl-pm\{[^}]*opacity:0;pointer-events:none/, 'hidden at rest');
  assert.match(block, /html\.pm \.sl-ft:hover>\.sl-pm[^{]*\.sl-ft\.sl-show>\.sl-pm[^{]*\{opacity:1;pointer-events:auto\}/, 'shown on hover or after an adjustment');
  // HWMP-157 (Trevor, Dec 23 2026): the hover-only .sl-pm buttons are replaced by the always-visible Speaker card - / + buttons (.ft-step),
  // so hiding .sl-pm is intended; no other rule may hide .sl-pm with display:none.
  assert.match(css, /html\.pm \.sl-ft>\.sl-pm\{display:none!important\}/, 'old hover buttons hidden in favour of the always-visible - / + buttons');
  assert.ok(!/\.sl-pm\{[^}]*display:none/.test(block.replace('html.pm .sl-ft>.sl-pm{display:none!important}', '')), 'space stays reserved (no display:none), so nothing shifts');
  assert.match(block, /html\.pm \.sl-ft\{display:flex/);
});

test('- / + and wheel use the same volume handlers as dragging', () => {
  assert.match(sl, /el\.dispatchEvent\(new Event\('input', \{ bubbles: true \}\)\)/);
  assert.match(sl, /el\.dispatchEvent\(new Event\('change', \{ bubbles: true \}\)\)/);
  const nudge = app.slice(app.indexOf('function vslNudge('), app.indexOf('const seekNudgeTimers'));
  assert.match(nudge, /vslApply\(key, v\); vslPaint\(key, v\)/);
  assert.match(nudge, /vslSend\(d, true\)/);
  assert.match(nudge, /zoneCeil\(g\)/);
  assert.match(nudge, /spkCeil\(d, g\)/);
  assert.match(app, /const host = el\.closest\('\.sl-ft'\) \|\| el\.closest\('\.vcap-wrap'\) \|\| el;[\s\S]{0,80}querySelector\('\.chk-pct'\)/, 'percentage label still updates inside the wrapper');
});

test('Mouse wheel fine-tunes sliders only while hovering them, and does not double-step sliders that already do', () => {
  assert.match(sl, /document\.addEventListener\('wheel', ev => \{/);
  assert.match(sl, /t\.closest\('input\[type=range\]'\)/);
  assert.match(sl, /ev\.preventDefault\(\)/);
  assert.match(sl, /input\.pm-rng\.spk-wheel'\) \|\| el\.matches\?\.\('\[data-z5r\]'\) \|\| el\.hasAttribute\?\.\('data-v'\)\) return/, 'existing wheel handlers are not doubled');
  assert.match(sl, /seekBy\?\.\(seek, dir\)/);
  assert.match(sl, /new KeyboardEvent\('keydown'/, 'settings sliders step through their arrow-key handling');
  assert.match(sl, /Math\.abs\(acc\) < 30/, 'small trackpad deltas add up to one step');
});
