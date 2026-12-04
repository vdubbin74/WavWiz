// 0.8.1 HWMP-20: desktop Devices (Full, Roomy, medium display size, TV, remote) uses the same two rows of three as the phone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const W = new URL('../../src/WavWiz.Server/wwwroot/', import.meta.url);
const rd = f => readFileSync(new URL(f, W), 'utf8');
const css = rd('app.css'), dev = rd('js/devices.js'), tree = rd('js/tree42.js');

test('HWMP-20: Link all is in the master row on every surface, including Roomy and TV', () => {
  assert.match(tree, /export const linkAllInMaster = \(\) => true/);
  assert.doesNotMatch(tree, /c\.contains\('handset'\) && !c\.contains\('tv'\)/);
  assert.match(dev, /const link = linkAllInMaster\(\) \? linkAllButton\(S, ctl, canControl\(S\), ro, ' mall mall-link'\) : null;/);
  assert.match(dev, /h\('div', \{ class: 'mallrow' \+ \(link \? ' mall3' : ''\) \}, allOff, allOn, link\)/);
  // no layout-mode or uiscale gate — Full, Roomy, medium, Auto all use the same row
  assert.doesNotMatch(tree, /linkAllInMaster =[^{]*roomy|linkAllInMaster =[^{]*uiscale/);
});

test('HWMP-20: the six actions are two rows of three, then the counts', () => {
  const start = tree.indexOf('const addZoneBtn');
  const blk = tree.slice(start, tree.indexOf('const move = async', start));
  assert.match(blk, /root\.append\(h\('div', \{ class: 'tree42-add mallrow' \}, addZoneBtn, addSpkBtn, announceButton\(S\)\),/);
  assert.match(blk, /h\('div', \{ class: 'pane-h dsec-h tree42-h' \}/);
  assert.ok(blk.indexOf('tree42-add mallrow') < blk.indexOf('pane-h dsec-h tree42-h'), 'New zone row is above the counts');
  assert.match(css, /\.tree42>\.tree42-add,:is\(\.devpanel:not\(\.expanded\),\.devpanel\.expanded \.tcol42\) \.tree42>\.tree42-add\.mallrow\{margin-top:6px\}/);
  assert.match(css, /tree42-h\{margin-top:10px!important/);
});

test('HWMP-20: mall3 is a 3-column grid that beats the leftover hide rule; Announce caret stays inside the button', () => {
  assert.match(css, /\.dmaster \.mallrow\.mall3,#p-zones \.mallrow\.mall3,\.phonepage \.mallrow\.mall3\{display:grid;grid-template-columns:1fr 1fr 1fr/);
  assert.match(css, /\.dmaster \.mallrow\.mall3 \.linkall,#p-zones \.mallrow\.mall3 \.linkall,\.phonepage \.mallrow\.mall3 \.linkall\{display:inline-flex/);
  assert.match(css, /\.tree42-add\.mallrow \.annwrap \.anntobtn\{flex:none;height:100%;min-height:0;width:20px/);
  assert.doesNotMatch(css, /\.dmaster \.mallrow\.mall3[^{]*\{[^}]*border-radius/, 'button shape is unchanged (not the Buttons setting)');
});
