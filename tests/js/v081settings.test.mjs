// WavWiz 0.8.1 item 7: Settings fixes (phone edge-light gap, Spectrum glow slider squeezed to 0 px on a phone, Lock EQ held everywhere)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const W = new URL('../../src/WavWiz.Server/wwwroot/', import.meta.url);
const read = p => readFileSync(new URL(p, W), 'utf8');
const css = read('app.css');

test('0.8.1: the edge-light text block is not 240px tall in the phone column', () => {
  assert.match(css, /html\.handset \.setrow\.edgelight>\.grow\{flex:0 0 auto;min-width:0\}/);
});

test('0.8.1: the Settings Spectrum glow row wraps so the slider keeps a real track', () => {
  assert.match(read('js/appearance.js'), /class: 'row eqglowset'/);
  assert.match(css, /\.eqglowset\{flex-wrap:wrap\}/);
  assert.match(css, /\.eqglowset>input\[type=range\]\{flex:1 1 160px;min-width:140px\}/);
});

test('0.8.1: Lock EQ holds in the speaker settings, the EQ dialog knobs, Settings and against wheel / keys', () => {
  const spk = read('js/spkset.js'), eq = read('js/eq.js'), ap = read('js/appearance.js'), sl = read('js/slider.js');
  assert.match(spk, /locked: !tune \|\| loadEqLock\(\)/);
  assert.match(spk, /\[bass, treble, trim\]\.forEach\(e => e\.classList\.toggle\('eqlocked', v\)\)/);
  assert.match(spk, /addEventListener\('wavwiz:eqlock', onLock\)/);
  assert.match(eq, /\[mainHost, adv\.el, lower\.querySelector\('\.eqknobs'\)\]\) el\?\.classList\.toggle\('eqlocked', !!v\)/);
  assert.match(eq, /addEventListener\('wavwiz:eqlock', onLock\)/);
  assert.match(ap, /if \(v !== loadEqLock\(\)\) saveEqLock\(v\)/);
  assert.match(ap, /addEventListener\('wavwiz:eqlock'/);
  assert.match(sl, /if \(locked\(r\)\) return;[^\n]*\n\s*ev\.preventDefault\(\);/);
  assert.match(sl, /addEventListener\('keydown', ev => \{ if \(isRange\(ev\.target\) && locked\(ev\.target\)/);
  assert.match(css, /\.eqlocked input\[type=range\]\{pointer-events:none\}/);
});
