// 0.8.4 (Trevor): desktop Devices (PC / Linux / Pi) - the master row label reads "MASTER VOLUME" (the phone's .mvword span is shown) and the label and
// slider start at the left edge of the All off / All on / Link all buttons (no F70b --f70l indent). Phone and TV unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const www = process.env.WWW_DIR || new URL('../../src/WavWiz.Server/wwwroot', import.meta.url).pathname;
const css = readFileSync(join(www, 'app.css'), 'utf8');
const js = readFileSync(join(process.env.JS_DIR || join(www, 'js'), 'devices.js'), 'utf8');
const P = 'html:not\\(\\.handset\\):not\\(\\.phonelook\\):not\\(\\.tv\\) :is\\(\\.devpanel:not\\(\\.expanded\\),\\.devpanel\\.expanded \\.tcol42\\)';

test('one label element: "MASTER" + .mvword " VOLUME", shown on desktop too', () => {
  assert.match(js, /h\('div', \{ class: 'dlbl' \}, 'MASTER', h\('span', \{ class: 'mvword' \}, ' VOLUME'\)\)/);
  assert.match(css, new RegExp(P + ' \\.mvword\\{display:inline\\}'));
  // the rule that hides VOLUME in the slim panel is still there for TV (and comes before the desktop override)
  const hide = css.indexOf('.mvword{display:none}'), show = css.search(new RegExp(P + ' \\.mvword\\{display:inline\\}'));
  assert.ok(hide >= 0 && show > hide);
});

test('desktop: no --f70l indent on the master row, and the buttons row is not pulled back', () => {
  const S = ':is\\(\\.devpanel:not\\(\\.expanded\\),\\.devpanel\\.expanded \\.tcol42\\) \\.dmaster\\.f70p';
  const pad = css.search(new RegExp(P + ' \\.dmaster\\.f70p\\{padding-left:0!important\\}'));
  const mall = css.search(new RegExp(P + ' \\.dmaster\\.f70p>\\.mallrow\\{margin-left:0!important\\}'));
  assert.ok(pad > css.lastIndexOf('padding-left:var(--f70l)!important'), 'override follows the F70b padding');
  assert.ok(mall > css.lastIndexOf('margin-left:calc(-1 * var(--f70l))!important'), 'override follows the F70b negative margin');
  assert.match(css, new RegExp(P + ' \\.dmaster\\.f70p\\{grid-template-columns:minmax\\(0,1fr\\) 28px 28px 28px!important\\}'));
});
