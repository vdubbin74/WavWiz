// WavWiz 0.8.1: one cap marker style (the zone line's tick + hatch) in the theme ACCENT on zone, speaker, mixer and speaker-settings bars
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const js = process.env.JS_DIR, src = n => readFileSync(join(js, n), 'utf8'), css = readFileSync(join(js, '../app.css'), 'utf8');
test('0.8.1: the cap marker uses the accent, not the second theme color, and capped bars keep their normal track', () => {
  assert.match(css, /\.vbar\.capped::before\{[^}]*background:var\(--accent\);/);
  assert.match(css, /\.vbar\.capped::after\{[^}]*\n?\s*background:repeating-linear-gradient\(-45deg,color-mix\(in srgb,var\(--accent\) 60%/);
  assert.doesNotMatch(css, /\.dc3 \.vbar\.capped\{--voltrack/);
  assert.match(css, /\.dtag\.capped\{border-color:var\(--accent2\)/);   // the CAP n% tag keeps its own style
});
test('0.8.1: speaker settings and the Volume mixer show the same marker and stop at the cap', () => {
  const s = src('spkset.js'), m = src('mixer.js');
  assert.match(s, /const volBar = h\('div', \{ class: 'vbar spk-vbar' \}\)/);
  assert.match(s, /if \(c != null && v > c\) \{ v = c;/);
  assert.match(s, /z\.volCap = v; z\.volLocked = lock; paintCap\(\);/);
  assert.match(m, /class: 'vbar mx-vbar' \+ \(cap != null \? ' capped' : ''\)/);
  assert.match(m, /if \(cap != null && \+r\.value > cap\) r\.value = String\(cap\);/);
});
