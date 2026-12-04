// 0.8.1 t2722u: on a real phone every Settings sub-tab row is ONE swipe row (no scroll bar, chosen chip scrolled into view) and
// "Reset this section" sits on its own right-aligned line below. html.handset only; PC / narrow / 300% keep tabs + Reset on one row.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const W = new URL('../../src/WavWiz.Server/wwwroot/', import.meta.url);
const rd = f => readFileSync(new URL(f, W), 'utf8');
const css = rd('app.css'), util = rd('js/util.js'), app = rd('js/appearance.js'), st = rd('js/settings.js');

test('t2722u: phone sub-tabs are one swipe row, no wrap, no visible scroll bar', () => {
  assert.match(css, /html\.handset \.appnav\.subtabs\{flex-wrap:nowrap;overflow-x:auto;overflow-y:hidden;row-gap:0;scrollbar-width:none;/);
  assert.match(css, /html\.handset \.appnav\.subtabs::-webkit-scrollbar\{display:none\}/);
  assert.match(css, /html\.handset \.appnav\.subtabs>button\{flex:none\}/);
  assert.doesNotMatch(css, /html\.handset \.appnav\.subtabs\{flex-wrap:wrap/, 'the old wrap is gone');
});

test('t2722u: Reset this section gets its own right-aligned line on the phone only', () => {
  assert.match(css, /html\.handset \.subbar\{flex-wrap:wrap;row-gap:8px\}/);
  assert.match(css, /html\.handset \.subbar>\.subtabs\{flex:1 0 100%\}/);
  assert.match(css, /html\.handset \.subbar-slot\{flex:1 0 100%;justify-content:flex-end\}/);
  assert.match(css, /\.subbar\{display:flex;align-items:center;gap:10px;min-width:0;margin:0 0 12px\}/, 'PC row unchanged');
});

test('t2722u: the chosen chip scrolls into view (handset only), Appearance and Devices', () => {
  assert.match(util, /export function chipIntoView\(btn\) \{\n  if \(typeof document === 'undefined' \|\| !document\.documentElement\?\.classList\?\.contains\('handset'\)\) return;/);
  assert.doesNotMatch(util.slice(util.indexOf('export function chipIntoView')), /scrollIntoView/, 'never scrolls the page');
  assert.match(app, /requestAnimationFrame\(\(\) => chipIntoView\(nav\.querySelector\('button\.on'\)\)\);/);
  assert.match(st, /requestAnimationFrame\(\(\) => chipIntoView\(body\.querySelector\('\.devsub button\.on'\)\)\);/);
});
