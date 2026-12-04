// 0.8.1 t2724u: the phone's expanded Now Playing track bar follows the Track bar pick (line / wave / led / eq) like the PC panel and the
// Settings preview; the layers are drawn only, a tap still seeks on .np-phone-seek.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const W = new URL('../../src/WavWiz.Server/wwwroot/', import.meta.url);
const rd = f => readFileSync(new URL(f, W), 'utf8');
const css = rd('app.css'), now = rd('js/now.js');

test('t2724u: phone seek carries data-seek from the saved prefs and repaints on change', () => {
  assert.match(now, /const paintPhoneSeek = \(\) => \{ const p = loadNpPrefs\(\); phoneSeek\.dataset\.seek = p\.seek; for \(const \[k, v\] of Object\.entries\(npVars\(p\)\)\) phoneSeek\.style\.setProperty\(k, v\); \};/);
  assert.match(now, /paintPhoneSeek\(\); window\.addEventListener\('wavwiz:npstyle', paintPhoneSeek\);/);
});

test('t2724u: same bars as the PC (waveBars / eqBars, clip = played part), tap still seeks', () => {
  assert.match(now, /for \(const box of \[pWaveBase, pWaveTop\]\) box\.replaceChildren\(\.\.\.hs\.map/);
  assert.match(now, /for \(const box of \[pEqBase, pEqTop\]\) box\.replaceChildren\(\.\.\.es\.map/);
  assert.match(now, /phoneFill\.style\.width = pLedFill\.style\.width = frac \* 100 \+ '%'; pWaveClip\.style\.clipPath = pEqClip\.style\.clipPath = `inset\(0 \$\{100 - frac \* 100\}% 0 0\)`;/);
  assert.match(now, /onclick: ev => \{ if \(canSeekPhone\(\)\) seekFrac\(fracAt\(phoneSeek, ev\)\); \} \}, phoneFill,/);
  assert.match(css, /\.np-phone-sk\{display:none;position:absolute;left:0;right:0;pointer-events:none\}/, 'layers never take the tap');
});

test('t2724u: CSS shows one layer per pick and hides the plain line (beats the nested phonelook rules)', () => {
  assert.match(css, /\.np-phone-seek\[data-seek=wave\]>\.np-phone-skwave,\.np-phone-seek\[data-seek=eq\]>\.np-phone-skeq\{display:block;top:2px;bottom:2px\}/);
  assert.match(css, /\.np-phone-seek\[data-seek=led\]>\.np-phone-skled\{display:block;/);
  assert.match(css, /\.np-phone-seek\.np-phone-seek:is\(\[data-seek=wave\],\[data-seek=eq\],\[data-seek=led\]\)::before,\.np-phone-seek\.np-phone-seek:is\(\[data-seek=wave\],\[data-seek=eq\],\[data-seek=led\]\)>i\{display:none\}/);
});
