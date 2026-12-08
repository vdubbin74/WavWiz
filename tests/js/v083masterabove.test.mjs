// 0.8.3 (Trevor): "Master has always been above the volume line." The stock (no zone-bar alignment, .dmaster without .f70p) Standard Devices
// master grid stacks MASTER on row 1 and the slider / % / mute / mixer on row 2, on PC only (phone untouched).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const www = process.env.WWW_DIR || new URL('../../src/WavWiz.Server/wwwroot', import.meta.url).pathname;
const css = readFileSync(join(www, 'app.css'), 'utf8');
const P = 'html:not\\(\\.handset\\):not\\(\\.phonelook\\) :is\\(\\.devpanel:not\\(\\.expanded\\),\\.devpanel\\.expanded \\.tcol42\\) \\.dmaster:not\\(\\.f70p\\)';
test('without .f70p the MASTER label spans row 1 and the controls are on row 2', () => {
  assert.match(css, new RegExp(P + '>\\.dlbl\\{grid-column:1\\/-1;grid-row:1\\}'));
  assert.match(css, new RegExp(P + '>\\.dvol-master>\\*:not\\(\\.zs-master\\)\\{grid-row:2\\}'));
  assert.match(css, new RegExp(P + '>\\.dvol-master>:nth-child\\(2\\)\\{grid-column:1;'));
  assert.match(css, new RegExp(P + '>\\.mallrow\\{grid-column:1\\/-1;grid-row:3\\}'));
});
test('the F70b (.f70p) rules still put MASTER on its own line, with the shrinkable track and 28px % slot', () => {
  const S = ':is\\(\\.devpanel:not\\(\\.expanded\\),\\.devpanel\\.expanded \\.tcol42\\) \\.dmaster\\.f70p';
  assert.match(css, new RegExp(S + '>\\.dlbl\\{grid-column:1\\/-1;grid-row:1\\}'));
  assert.ok(css.includes('grid-template-columns:minmax(0,var(--f70w)) 28px 28px 28px!important;column-gap:4px'));
});
