// 0.8.1 t2720u: on a real phone the Devices and Library page titles use the full app's panel header look, and Link all joins the
// All off / All on row (t2720u on the phone; HWMP-20 extends that 2x3 to desktop Full / Roomy / medium, TV and remote).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const W = new URL('../../src/WavWiz.Server/wwwroot/', import.meta.url);
const rd = f => readFileSync(new URL(f, W), 'utf8');
const css = rd('app.css'), dev = rd('js/devices.js'), tree = rd('js/tree42.js'), main = rd('js/main.js');
// HWMP-173: later releases (0.8.3 on) added rules that are not phone-only after the t2720u block, before the 0.8.1 marker,
// so the block now ends at the next comment that opens a later block.
const t0 = css.indexOf('/* t2720u: on a real phone'), t1 = css.indexOf('/* 0.8.1 ONE SHARED BUTTON STYLE'), t2 = css.indexOf('\n/* 0.8.', t0 + 10);
const blk = css.slice(t0, t2 > 0 ? Math.min(t1, t2) : t1);

test('t2720u: phone headers match the PC .pane-h title (11px / 800 / 1.6px, accent caps, 34px row + divider), handset-gated', () => {
  assert.match(dev, /h\('h2', \{ class: 'pagetitle' \}, h\('span', \{ class: 'pt-long' \}, 'Devices & zones'\), h\('span', \{ class: 'pt-pc' \}, 'Devices'\)\)/);
  assert.match(main, /h\('header', \{ class: 'libpage-heading' \}, h\('h1', \{ class: 'libtitle' \}, 'Library'\), zone\)/);
  assert.match(blk, /#p-zones>\.pagetitle \.pt-pc\{display:none\}/, 'non-phone keeps "Devices & zones"');
  assert.match(blk, /html\.handset:not\(\.tv\) #p-zones>\.pagetitle,html\.handset:not\(\.tv\) \.view \.phone-library \.libpage-heading h1\{font-size:11px;font-weight:800;letter-spacing:1\.6px;line-height:1\.2;text-transform:uppercase;color:var\(--accent-text,var\(--accent\)\)\}/);
  assert.match(css, /\.pane-h\{display:flex;align-items:center;gap:8px;padding:8px 12px;margin:0 -12px;font-size:11px;font-weight:800;letter-spacing:1\.6px/, 'the PC look it copies');
  for (const r of blk.split('\n').filter(l => /^[^/ ].*\{/.test(l) && !l.startsWith('#p-zones>.pagetitle .pt-pc{'))) assert.match(r, /^html\.handset:not\(\.tv\) /, 'every rule handset-gated: ' + r);
  assert.doesNotMatch(blk, /@media|max-width:\d|min-width:\d+px/, 'never width');
});

test('t2720u / HWMP-20: Link all joins All off / All on on every surface; ZONES header is counts only', () => {
  assert.match(tree, /export const linkAllInMaster = \(\) => true/);
  assert.match(tree, /const linkAllBtn = linkAllInMaster\(\) \? null : linkAllButton\(S, ctl, can, ro\);/);
  assert.match(dev, /h\('div', \{ class: 'mallrow' \+ \(link \? ' mall3' : ''\) \}, allOff, allOn, link\)/);
  assert.match(css, /\.dmaster \.mallrow\.mall3 \.linkall,#p-zones \.mallrow\.mall3 \.linkall,\.phonepage \.mallrow\.mall3 \.linkall\{display:inline-flex/);
  assert.match(css, /\.dmaster \.mallrow\.mall3,#p-zones \.mallrow\.mall3,\.phonepage \.mallrow\.mall3\{display:grid;grid-template-columns:1fr 1fr 1fr/);
  assert.doesNotMatch(css, /\.dmaster \.mallrow\.mall3[^{]*\{[^}]*border-radius/, 'shape stays the shared pill style');
});
