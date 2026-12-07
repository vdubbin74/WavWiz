// 0.8.2: range sliders that accept the mouse wheel get a tasteful accent hover glow on fine pointers only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const www = process.env.WW_WWW || process.env.WWW_DIR || join(here, '../../src/WavWiz.Server/wwwroot');
const css = readFileSync(join(www, 'app.css'), 'utf8');

test('hover glow is under hover:hover and pointer:fine, uses a plain accent color, and is still for reduced motion', () => {
  const i = css.indexOf('/* 0.8.2: a clearer accent glow on hover');
  assert.ok(i > 0, 'glow block present');
  const block = css.slice(i, i + 4000);
  assert.match(block, /@media \(hover:hover\) and \(pointer:fine\)/);
  assert.match(block, /input\[type=range\]:not\(:disabled\):not\(\[aria-disabled=true\]\):not\(\[data-locked="1"\]\):hover/);
  assert.match(block, /filter:drop-shadow\(0 0 8px var\(--accent\)\)/);
  assert.match(block, /::-webkit-slider-thumb\{box-shadow:0 0 0 3px var\(--bg\),0 0 14px var\(--accent\)/);
  assert.match(block, /\.eqb:hover\{box-shadow:0 0 12px var\(--accent\)\}/);
  assert.doesNotMatch(block, /color-mix\(/);
  assert.match(block, /prefers-reduced-motion:reduce/);
  assert.match(block, /transition:none/);
  const outside = css.slice(0, i) + css.slice(i + 4000);
  assert.doesNotMatch(outside, /input\[type=range\]:hover\{filter:drop-shadow/);
});
