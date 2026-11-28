// F253 / 0.8.0 phone wrap: on a real phone the outer sheet header is the only title and Done;
// inner Cancel/Done and the truncated "SPEAKER SETTINGS · …" heading are hidden. Desktop is unchanged.
// Outer Back still discards the speaker snapshot (devices.js closeSheetBack -> _discardSession).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
const www = process.env.WW_WWW || join(here, '../../src/WavWiz.Server/wwwroot');
const css = () => readFileSync(join(www, 'app.css'), 'utf8');
const js = () => readFileSync(join(www, 'js/spkset.js'), 'utf8');
const dev = () => readFileSync(join(www, 'js/devices.js'), 'utf8');

test('desktop base .spk-head stays single-row (no global wrap)', () => {
  const s = css();
  assert.match(s, /\.spk-head\{display:flex;align-items:center;gap:10px\}/);
  assert.doesNotMatch(s, /(?<!html\.handset \.pd42-sheet )(?<!\.pd42-sheet )\n?\.spk-head\{[^}]*flex-wrap:wrap/);
});

test('html.handset hides the inner speaker title and Cancel/Done; Rename stays; outer title does not truncate', () => {
  const s = css();
  assert.match(s, /html\.handset \.pd42-sheet \.spk-head \.spk-title/);
  assert.match(s, /html\.handset \.pd42-sheet \.spk-head \.spk-cancel/);
  assert.match(s, /html\.handset \.pd42-sheet \.spk-head \.spk-done/);
  const hide = s.match(/html\.handset \.pd42-sheet \.spk-head \.spk-title,html\.handset \.pd42-sheet \.spk-head \.spk-cancel,html\.handset \.pd42-sheet \.spk-head \.spk-done,html\.handset \.pd42-sheet \.spk-head>\.grow\{([^}]*)\}/);
  assert.ok(hide, 'hide rule');
  assert.match(hide[1], /display:none/);
  assert.match(s, /html\.handset \.pd42-sheet \.pd42-title,html\.handset \.pd42-sheet \.pd42-title\.ell\{[^}]*white-space:normal/);
  assert.doesNotMatch(s.split('html.handset .pd42-sheet .spk-head')[1] || '', /spk-rename\{[^}]*display:none/);
});

test('head still hosts Rename / Previewing / Cancel / Done (DIG session UI; Cancel stays in the tree for desktop and for discard)', () => {
  const s = js();
  assert.match(s, /class: 'spk-head'/);
  assert.match(s, /class: 'small dim spk-preview'/);
  assert.match(s, /data-act': 'spk-cancel'/);
  assert.match(s, /data-act': 'spk-done'/);
  assert.match(s, /data-act': 'spk-rename'/);
});

test('outer Back still discards the speaker snapshot; outer Done still commits', () => {
  const d = dev();
  assert.match(d, /const closeSheetBack = async \(\) =>[\s\S]*?endSheetSession\('discard'\)/);
  assert.match(d, /endSheetSession\('commit'\)/);
  assert.match(d, /data-act': 'pd-close'[\s\S]*?closeSheetBack/);
  assert.match(d, /data-act': 'pd-done'[\s\S]*?closeSheetDone/);
});
