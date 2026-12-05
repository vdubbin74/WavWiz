// F253 / 0.8.1 phone wrap: on a real phone the outer sheet header is the title and Back
// (which just closes; speaker settings auto-save). Inner Close is hidden with the truncated
// "SPEAKER SETTINGS · …" heading; Revert and Saved ✓ stay visible. Desktop is unchanged.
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

test('html.handset hides the inner speaker title and Close; Revert and Saved stay; Rename stays; outer title does not truncate', () => {
  const s = css();
  assert.match(s, /html\.handset \.pd42-sheet \.spk-head \.spk-title/);
  assert.match(s, /html\.handset \.pd42-sheet \.spk-head \.spk-close/);
  const hide = s.match(/html\.handset \.pd42-sheet \.spk-head \.spk-title,html\.handset \.pd42-sheet \.spk-head \.spk-close,html\.handset \.pd42-sheet \.spk-head>\.grow\{([^}]*)\}/);
  assert.ok(hide, 'hide rule');
  assert.match(hide[1], /display:none/);
  assert.doesNotMatch(hide[0], /spk-revert|spk-saved/);
  assert.match(s, /html\.handset \.pd42-sheet \.pd42-title,html\.handset \.pd42-sheet \.pd42-title\.ell\{[^}]*white-space:normal/);
  assert.doesNotMatch(s.split('html.handset .pd42-sheet .spk-head')[1] || '', /spk-rename\{[^}]*display:none/);
});

test('head hosts Rename / Saved / Revert / Close (auto-save; no Done or Cancel)', () => {
  const s = js();
  assert.match(s, /class: 'spk-head'/);
  assert.match(s, /class: 'spk-saved'/);
  assert.match(s, /data-act': 'spk-revert'/);
  assert.match(s, /data-act': 'spk-close'/);
  assert.match(s, /data-act': 'spk-rename'/);
  assert.doesNotMatch(s, /data-act': 'spk-cancel'/);
  assert.doesNotMatch(s, /data-act': 'spk-done'/);
});

test('outer Back flushes pending speaker writes and closes; it does not discard', () => {
  const d = dev();
  assert.match(d, /const closeSheetBack = async \(\) =>[\s\S]*?endSheetSession\('flush'\)/);
  assert.doesNotMatch(d, /endSheetSession\('discard'\)/);
  assert.match(d, /data-act': 'pd-close'[\s\S]*?closeSheetBack/);
});
