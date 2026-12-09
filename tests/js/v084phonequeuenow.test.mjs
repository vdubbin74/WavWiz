// 0.8.4 (Trevor): phone (html.handset) only - the Queue tab hides the "Now playing" summary (heading + current-track card); PC / TV keep it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const www = process.env.WWW_DIR || new URL('../../src/WavWiz.Server/wwwroot', import.meta.url).pathname;
const css = readFileSync(www + '/app.css', 'utf8');
const main = readFileSync(www + '/js/main.js', 'utf8');
test('phone Queue hides the Now playing summary', () => {
  assert.match(css, /html\.handset \.phone-queue \.qsummary\{display:none\}/);
});
test('no unscoped rule hides the summary (PC / TV keep it)', () => {
  for (const m of css.matchAll(/([^{}\n]*\.qsummary)\s*\{([^}]*)\}/g)) if (/display:\s*none/.test(m[2])) assert.match(m[1], /html\.handset/, m[1]);
});
test('the summary is still built, and sits between UP NEXT and Tracks', () => {
  assert.match(main, /class: 'qsummary', 'aria-label': 'Now playing summary'/);
  assert.match(main, /upNext\),\s*\n\s*summary, h\('h2', \{ class: 'qrows-heading' \}, 'Tracks'/);
});
