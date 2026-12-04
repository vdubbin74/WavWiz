// WavWiz 0.8.1 item 13 (t2691u): the CD ripper scrolls to the bottom - one scroller (the pane's .rip-page), Start rip pinned to its bottom
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const css = readFileSync(join(process.env.JS_DIR, '../app.css'), 'utf8');
test('0.8.1: the inner rip page, track card and track list never trap the wheel; actions are sticky on every layout', () => {
  assert.match(css, /\.libextra\[data-extra=rip\]>\.rip-page\{[^}]*overflow:auto\}/);   // the one scroller
  assert.match(css, /\.libextra\[data-extra=rip\] \.rip-page \.rip-page\{flex:none;min-height:0;max-height:none;height:auto;overflow:visible;/);
  assert.match(css, /\.libextra\[data-extra=rip\] \.rip-trackcard\{overflow:visible;height:auto\}/);
  assert.match(css, /\.libextra\[data-extra=rip\] \.rip-tracks\{flex:none;min-height:0;max-height:none;overflow:visible\}/);
  assert.match(css, /\.libextra\[data-extra=rip\] \.rip-actions\{position:sticky;bottom:0;/);
  // the 0.8.1 block comes after the base .rip-* rules so it wins on a wide PC too
  assert.ok(css.indexOf('.libextra[data-extra=rip] .rip-tracks{') > css.indexOf('.rip-tracks{list-style:none'));
});
