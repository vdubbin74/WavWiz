// HWMP-142 (Trevor, Dec 21 2026, t3723u-t3726u): Now Playing Speakers popover rows use a strict fixed-column grid with a
// two-line name / zone column so every volume slider has the same width and edges; all - / + buttons use the sleek neutral
// round phone style; Volume Lock buttons are smaller (22px in the popover, 24px on Speaker cards).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const www = path.resolve('src/WavWiz.Server/wwwroot/premium');
const css = fs.readFileSync(path.join(www, 'premium.css'), 'utf8');
const rule = sel => {
  let i = css.lastIndexOf(sel + '{');
  assert.ok(i >= 0, 'missing rule ' + sel);
  return css.slice(i, css.indexOf('}', i) + 1);
};

test('Speakers popover rows are a fixed-column grid with a two-line left column', () => {
  assert.match(css, /\.spk-pop \.chk-spkrow\{display:grid;grid-template-columns:minmax\(0,1fr\) \d+px/);

  const vol = css.slice(css.indexOf('.spk-pop .chk-spkvol{display:grid'));
  assert.match(css, /\.spk-pop \.chk-spkvol\{display:grid;grid-template-columns:minmax\(0,1fr\) 30px/);;
  assert.match(vol, /width:\d+px/);
  // - / + slots are reserved columns inside the slider wrapper, so hovering never changes the slider width
  assert.match(rule('.spk-pop .chk-spkvol .sl-ft'), /grid-template-columns:18px minmax\(0,1fr\) 18px/);
  assert.match(css, /\.spk-pop \.chk-spkvol \.sl-ft > input\[type=range\],\.spk-pop \.chk-spkvol \.sl-ft > \.vcap-wrap\{width:100%;min-width:0/);
  const meta = rule('.spk-pop .chk-spkmeta');
  assert.match(meta, /flex-direction:column/);
  for (const sel of ['.spk-pop .chk-spkmeta b', '.spk-pop .chk-spkmeta .chk-sub'])
    assert.match(rule(sel), /min-width:0[^}]*overflow:hidden;text-overflow:ellipsis;white-space:nowrap/, sel);
});

test('every - / + button uses the sleek neutral round style with no accent glow', () => {
  const pm = rule('html.pm .sl-pm');
  assert.match(pm, /width:18px;height:18px/);
  assert.match(pm, /border-radius:50%/);
  assert.match(pm, /border:1px solid rgba\(255,255,255,\.16\)/);
  assert.match(pm, /background:rgba\(255,255,255,\.07\)/);
  assert.doesNotMatch(pm, /var\(--accent\)|var\(--hl/);
  const pmh = rule('html.pm .sl-pm:hover');
  assert.match(pmh, /background:rgba\(255,255,255,\.15\);border-color:rgba\(255,255,255,\.28\)/);
  assert.doesNotMatch(pmh, /box-shadow:0|var\(--accent\)/);
  const sc = css.slice(css.indexOf('html.pm .sc5r .sc5pm{flex:none'));
  assert.match(sc, /width:22px;height:22px/);
  assert.match(sc, /border-radius:50%/);
  assert.doesNotMatch(rule('html.pm .sc5r .sc5pm:hover:not\(:disabled\)'), /var\(--accent\)/);
  const step = rule('html.handset .pspk-vol .spg-step');
  assert.match(step, /width:22px;height:22px/);
  assert.match(step, /border-radius:50%/);
  assert.match(step, /border:1px solid rgba\(255,255,255,\.16\)/);
});

test('Volume Lock buttons are smaller: 22px in the Speakers popover, 24px on Speaker cards', () => {
  assert.match(rule('html.pm .spklk'), /width:24px;height:24px/);
  assert.match(rule('html.pm:not\(.handset\) .spg-list .spk-card.spg-card > .spg-ctl .spklk'), /width:24px;height:24px/);
  assert.match(rule('.spk-pop .chk-spkvol > .spklk'), /width:22px;height:22px/);
  assert.match(rule('.spk-pop .chk-spkvol > .spklk .lock-i,.spk-pop .chk-spkvol > .spklk.on .lock-i'), /width:12px/);
  assert.match(rule('html.pm .spklk.on'), /box-shadow:none/);
  assert.match(rule('html.handset .spklk::after'), /position:absolute;inset:-6px/);
});
