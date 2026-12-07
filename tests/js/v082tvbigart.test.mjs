// 0.8.2: TV Now Playing shows a large contain-fit album cover in the empty band above the title/controls.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const www = process.env.WW_WWW || process.env.WWW_DIR || join(here, '../../src/WavWiz.Server/wwwroot');
const js = readFileSync(join(www, 'js/now.js'), 'utf8');
const css = readFileSync(join(www, 'app.css'), 'utf8');

test('now.js builds a TV art band and fills it with the same npCover chain as the thumbnail', () => {
  assert.match(js, /class: 'np-tvart'/);
  assert.match(js, /if \(ait\) tvArt\.replaceChildren\(npCover\(ait, 768/);
  assert.match(js, /else tvArt\.replaceChildren\(\)/);
});

test('the big cover is only on html.tv, contain-fit, and never a cropped fill', () => {
  assert.match(css, /\.np-tvart\{display:none\}/);
  assert.match(css, /html\.tv \.np-vizpanel\{display:flex/);
  assert.match(css, /html\.tv \.np-tvart\{display:flex/);
  assert.match(css, /html\.tv \.nowcol \.np-tvart \.cover img,html\.tv \.nowcol \.np-tvart \.cover \.cimg\{[^}]*object-fit:contain !important/);
  assert.doesNotMatch(css, /html\.tv \.np-tvart[^{]*\{[^}]*object-fit:\s*cover/);
  assert.doesNotMatch(css, /html\.tv \.np-vizpanel\{display:none\}/);
  // Chrome 38 has no CSS grid: cap the bar in vh (definite) and shrink the cover with a vh max so it stays contain-fit.
  assert.match(css, /@supports not \(display: grid\)/);
  assert.match(css, /html\.tv \.np-ctlpanel\{flex:0 0 auto;max-height:50vh\}/);
  assert.match(css, /max-height:46vh !important/);
  // Chrome 38: flex-gap and :is()/display:contents fallbacks (meta spacing, hide duplicate artist, show the transport heart)
  assert.match(css, /@supports not \(display: grid\)[\s\S]*\.np-ctlpanel\.np-flat \.np-aaline>\*\+\*/);
  assert.match(css, /@supports not \(display: grid\)[\s\S]*\.zlink>\*\+\*\{margin-left:3px\}/);
  assert.match(css, /@supports not \(display: grid\)[\s\S]*\.np-ctlpanel\.np-flat \.np-tabletitles>\.t2/);
  assert.match(css, /@supports not \(display: grid\)[\s\S]*\.np-ctlpanel \.np-xheart\{display:inline-flex/);
});
