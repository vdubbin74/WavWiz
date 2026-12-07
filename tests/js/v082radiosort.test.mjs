// 0.8.2: the hamburger-menu Radio page (non-wide layouts) gets the same sort control as the Library Radio tab.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
const www = process.env.WW_WWW || join(here, '../../src/WavWiz.Server/wwwroot');
const rd = f => readFileSync(join(www, f), 'utf8');

test('standalone Radio page mounts with the sort header; the hosted Library tab does not', () => {
  const main = rd('js/main.js'), rt = rd('js/radiotab.js');
  assert.match(main, /views\.radio\s*=\s*radioTab\(S, act, \{ standalone: true \}\)/);
  assert.match(rt, /export function radioTab\(S, act, \{ standalone = false \} = \{\}\)/);
  assert.match(rt, /standalone \? ' radstandalone' : ''/);
  assert.match(rt, /standalone && all >= 2/, 'controls only show on the standalone page and only with 2+ stations');
});

test('uses the Library radio sorts, its libprefs storage and the themed menu', () => {
  const rt = rd('js/radiotab.js');
  assert.match(rt, /import \{[^}]*\bSORTS\b[^}]*\} from '\.\/libsort\.js'/);
  assert.match(rt, /import \{ openCtx \} from '\.\/ctxmenu\.js'/);
  assert.match(rt, /SORTS\.radio/);
  assert.match(rt, /saveLibPrefs/);
  assert.match(rt, /dispatchEvent\(new CustomEvent\('wavwiz:libprefs'/);
  assert.match(rt, /standalone\)\s*window\.addEventListener\('wavwiz:libprefs'/, 'stays in sync with the Library tab');
  assert.match(rt, /if \(!dragging\) drawMine\(false\)/, 'a drag in flight is not repainted');
  assert.match(rt, /A–Z ↓/); assert.match(rt, /Z–A ↑/);
});

test('css: header controls only on the standalone page; the hosted tab keeps them hidden; phone-only sizing is html.handset', () => {
  const css = rd('app.css');
  assert.match(css, /\.radiotab2 \.radsaved-acts\{display:none\}/);
  assert.match(css, /\.radiotab2\.radstandalone \.radsaved-acts\{display:inline-flex/);
  assert.match(css, /html\.handset \.radiotab2\.radstandalone \.radsaved-acts \.wwdd,html\.handset \.radiotab2\.radstandalone \.radsaved-acts \.libflip\{min-height:40px\}/);
  assert.doesNotMatch(css, /\.radsaved-acts[^{]*\{[^}]*position:\s*fixed/);
});
