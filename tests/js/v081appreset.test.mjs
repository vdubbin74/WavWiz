// WavWiz 0.8.1: Settings > Appearance "Reset this section" resets ONLY the open sub-tab (keys resolved at click time, Undo kept).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const js = process.env.JS_DIR || new URL('../../src/WavWiz.Server/wwwroot/js', import.meta.url).pathname;
const rd = n => readFileSync(`${js}/${n}`, 'utf8');
const keyOf = (file, re) => { const m = rd(file).match(re); assert.ok(m, file); return m[1]; };

test('0.8.1: each Appearance sub-tab has its own reset keys, matching the keys its controls save to', async () => {
  const src = rd('settingsui.js');
  const block = src.slice(src.indexOf('export const APP_RESET_KEYS'), src.indexOf('export const APP_RESET_NAMES'));
  const keys = id => [...block.match(new RegExp(`\\b${id}: \\[([^\\]]*)\\]`))[1].matchAll(/'([^']+)'/g)].map(m => m[1]);
  const theme = keys('theme'), viz = keys('viz'), eq = keys('eq'), np = keys('np');
  assert.deepEqual(np, [keyOf('npstyle.js', /NP_KEY = '([^']+)'/)]);
  assert.deepEqual(eq, [keyOf('eqstyle.js', /EQ_KEY = '([^']+)'/)]);
  assert.ok(!eq.includes(keyOf('eqstyle.js', /EQ_LOCK_KEY = '([^']+)'/)), 'the EQ lock is never reset');
  for (const [f, re] of [['theme.js', /const KEY = '([^']+)'/], ['uiscale.js', /SCALE_KEY = '([^']+)'/], ['panels.js', /LAYOUT_KEY = '([^']+)'/], ['sliderstyle.js', /SLIDER_KEY = '([^']+)'/], ['edgelight.js', /EDGE_KEY = '([^']+)'/], ['minifit.js', /OPACITY_KEY = '([^']+)'/]])
    assert.ok(theme.includes(keyOf(f, re)), f);
  for (const re of [/SETTINGS_KEY = '([^']+)'/, /SETTINGS_KEY_V1 = '([^']+)'/, /REACT_KEY = '([^']+)'/, /REACT_KEY_V1 = '([^']+)'/, /POST_KEY = '([^']+)'/]) assert.ok(viz.includes(keyOf('vizcore.js', re)), String(re));
  assert.ok(viz.includes(keyOf('viz.js', /const KEY = '([^']+)'/)));
  const all = [theme, viz, eq, np].flat(); assert.equal(new Set(all).size, all.length, 'no key belongs to two sub-tabs');
  assert.match(src, /export const appResetFor = sub => \{ const id = APP_RESET_KEYS\[sub\] \? sub : 'theme';/);
});

test('0.8.1: the reset bar resolves the keys at click time and names the sub-tab; Settings passes the open sub-tab and stays on it', () => {
  const ui = rd('settingsui.js'), st = rd('settings.js');
  const click = ui.slice(ui.indexOf("onclick: async () => {", ui.indexOf('export function resetBar')), ui.indexOf("'Reset this section');"));
  assert.match(click, /const pick = typeof local === 'function' \? local\(\) : null;/);
  assert.match(click, /keep\[k\] = localStorage\.getItem\(k\)/); assert.match(click, /localStorage\.removeItem\(k\)/);
  assert.match(click, /undoToast\(`\$\{what\} options are back to their defaults\.`/);
  assert.match(st, /local: id === 'appearance' \? \(\) => appResetFor\(app\?\.current\?\.\(\)\) : null/);
  assert.match(st, /const sub = app\?\.current\?\.\(\); reapplyLooks\(\); draw\(\)\.then\(\(\) => \{ if \(sub\) app\?\.select\?\.\(sub\); \}\)/);
  assert.match(rd('appearance.js'), /current: \(\) => cur/);
});

test('0.8.1: Undo is clickable over the Settings dialog (toast goes into the open modal), and "(default)" marks the real first-run default', () => {
  assert.match(rd('settingsui.js'), /const host = \[\.\.\.document\.querySelectorAll\('dialog\[open\]'\)\]\.pop\(\) \|\| document\.body; host\.append\(t\);/);
  const a = rd('appearance.js'); assert.match(a, /name: name \+ \(id === NP_DEFAULT\[key\] \? ' \(default\)' : ''\)/); assert.doesNotMatch(a, /id === list\[0\]\[0\] \? ' \(default\)'/);
});
