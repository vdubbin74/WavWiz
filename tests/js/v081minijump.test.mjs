// WavWiz 0.8.1: the phone mini bar's art and text don't jump when the artist line is empty (Nothing playing, radio between songs) or the
// cover loads: both text lines keep their line height and the art box has a fixed size. Look-only (html.handset / html.phonelook).
// Measured with /workspace/wavwiz-081-work/pv/i5.mjs: before, 67px bar + 53px art when empty vs 83px + 69px with an artist; after, 83px + 68px always.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const js = process.env.JS_DIR || new URL('../../src/WavWiz.Server/wwwroot/js', import.meta.url).pathname;
const css = readFileSync(`${js}/../app.css`, 'utf8');
test('0.8.1: phone mini bar keeps both text lines and a fixed art size', () => {
  assert.match(css, /html\.handset #app>\.mini \.t2,html\.phonelook #app>\.mini \.t2\{min-height:1\.4em\}/);
  assert.match(css, /html\.handset #app>\.mini \.t1,html\.phonelook #app>\.mini \.t1\{min-height:1\.4em\}/);
  assert.match(css, /html\.handset #app>\.mini \.npa-box,html\.phonelook #app>\.mini \.npa-box\{--mini-art:68px;height:var\(--mini-art\);width:var\(--mini-art\);flex:none\}/);
  assert.match(css, /\.npa-box\.pn-art-cassette\{width:calc\(var\(--mini-art\) \* 1\.52\);height:var\(--mini-art\)\}/);
  // never width-only: every new rule is gated on handset / phonelook
  const block = css.slice(css.indexOf('/* 0.8.1: the art and text no longer jump.'), css.indexOf('/* 0.8.1: the art and text no longer jump.') + 1600);
  for (const line of block.split('\n').filter(l => l.includes('{') && !l.startsWith('/*'))) assert.match(line, /^html\.handset .*html\.phonelook /, line);
});
