// 0.8.1 t2720u: on a real phone the Devices and Library page titles use the full app's panel header look, and Link all joins the
// All off / All on row. Gated on html.handset (not width), TV excluded; PC, narrow, phone look and TV unchanged.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const W = new URL('../../src/WavWiz.Server/wwwroot/', import.meta.url);
const rd = f => readFileSync(new URL(f, W), 'utf8');
const css = rd('app.css'), dev = rd('js/devices.js'), tree = rd('js/tree42.js'), main = rd('js/main.js');
const blk = css.slice(css.indexOf('/* t2720u: on a real phone'), css.indexOf('/* 0.8.1 ONE SHARED BUTTON STYLE'));

test('t2720u: phone headers match the PC .pane-h title (11px / 800 / 1.6px, accent caps, 34px row + divider), handset-gated', () => {
  assert.match(dev, /h\('h2', \{ class: 'pagetitle' \}, h\('span', \{ class: 'pt-long' \}, 'Devices & zones'\), h\('span', \{ class: 'pt-pc' \}, 'Devices'\)\)/);
  assert.match(main, /h\('header', \{ class: 'libpage-heading' \}, h\('h1', \{ class: 'libtitle' \}, 'Library'\), zone\)/);
  assert.match(blk, /#p-zones>\.pagetitle \.pt-pc\{display:none\}/, 'non-phone keeps "Devices & zones"');
  assert.match(blk, /html\.handset:not\(\.tv\) #p-zones>\.pagetitle,html\.handset:not\(\.tv\) \.view \.phone-library \.libpage-heading h1\{font-size:11px;font-weight:800;letter-spacing:1\.6px;line-height:1\.2;text-transform:uppercase;color:var\(--accent-text,var\(--accent\)\)\}/);
  assert.match(css, /\.pane-h\{display:flex;align-items:center;gap:8px;padding:8px 12px;margin:0 -12px;font-size:11px;font-weight:800;letter-spacing:1\.6px/, 'the PC look it copies');
  for (const r of blk.split('\n').filter(l => /^[^/ ].*\{/.test(l) && !l.startsWith('#p-zones>.pagetitle .pt-pc{'))) assert.match(r, /^html\.handset:not\(\.tv\) /, 'every rule handset-gated: ' + r);
  assert.doesNotMatch(blk, /@media|max-width:\d|min-width:\d+px/, 'never width');
});

test('t2720u: Link all joins All off / All on on a real phone only; ZONES header keeps it elsewhere', () => {
  assert.match(tree, /export const linkAllInMaster = [^\n]*c\.contains\('handset'\) && !c\.contains\('tv'\)/);
  assert.match(tree, /const linkAllBtn = linkAllInMaster\(\) \? null : linkAllButton\(S, ctl, can, ro\);/);
  assert.match(dev, /h\('div', \{ class: 'mallrow' \+ \(link \? ' mall3' : ''\) \}, allOff, allOn, link\)/);
  assert.match(blk, /html\.handset:not\(\.tv\) #p-zones \.mallrow\.mall3 \.linkall\.mall\{display:inline-flex;[^}]*flex:1 1 0;min-width:0/, 'beats the old hide rule, equal thirds');
  assert.match(blk, /html\.handset:not\(\.tv\) #p-zones \.mallrow\.mall3>\.mall\{flex:1 1 0;min-width:0;white-space:nowrap\}/);
  assert.doesNotMatch(blk, /border-radius/, 'shared pill style, no new radius');
});
