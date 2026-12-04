// 0.8.0: labeled + New zone / Add speaker / Announce share one equal-width mallrow under the Devices counts header;
// Link all sits at the right edge of the counts line. New zone and Add speaker also live in the Devices menu.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const www = process.env.WWW_DIR || new URL('../../src/WavWiz.Server/wwwroot', import.meta.url).pathname;
const js = process.env.JS_DIR || join(www, 'js');
const rd = (p, root = www) => readFileSync(join(root, p), 'utf8');

const tree = rd('js/tree42.js');
const menu = rd('js/menu.js');
const css = rd('app.css');

test('0.8.0 / HWMP-20: New zone, Add speaker and Announce share one action row; counts (and Link all if shown) sit below', () => {
  assert.match(tree, /h\('span', \{ class: 'zadd-plus', 'aria-hidden': 'true' \}, '\+'\), h\('span', \{ class: 'zadd-lbl' \}, 'New zone'\)/);
  assert.match(tree, /icon\('volume'\), h\('span', \{ class: 'zadd-lbl' \}, 'Add speaker'\)/);
  assert.doesNotMatch(tree, /annBtn\.classList\.add\('mall'\)/);
  assert.match(tree, /h\('div', \{ class: 'tree42-add mallrow' \}, addZoneBtn, addSpkBtn, announceButton\(S\)\)/);
  assert.match(tree, /class: 'btn sm mall zadd-new'/);
  assert.match(tree, /class: 'btn sm mall zadd-spk'/);
  assert.match(tree, /openAddSpeaker\(S, ctl\)/);
  assert.match(tree, /class: 'btn sm linkall tree42-linkall'/);
  assert.match(tree, /Z\.linkAll\(Z\.selectedGroupId\(\), ctl\.refreshAll\)/);
  assert.match(tree, /'aria-label': 'Link all zones'/);
  const addAt = tree.indexOf("class: 'tree42-add mallrow'");
  const hdrAt = tree.indexOf("class: 'pane-h dsec-h tree42-h'");
  assert.ok(addAt > 0 && hdrAt > addAt, 'the New zone row is appended before the counts header');
  const hdr = tree.slice(hdrAt, hdrAt + 400);
  assert.match(hdr, /tree42-n/);
  assert.match(hdr, /linkAllBtn/);
  assert.doesNotMatch(hdr, /announceButton|addZoneBtn|addSpkBtn/);
});

test('0.8.0: Link all on the counts header keeps the original tooltip, disabled-when-linked and canControl gating', () => {
  // HWMP-20: the button is built by linkAllButton(); the counts header uses it only when linkAllInMaster() is false (it is now always true)
  assert.match(tree, /return \(S\.groups \|\| \[\]\)\.length < 2 \? null : ro\(h\('button', \{ type: 'button', class: 'btn sm linkall tree42-linkall' \+ cls/);
  assert.match(tree, /const linkAllBtn = linkAllInMaster\(\) \? null : linkAllButton\(S, ctl, can, ro\);/);
  assert.match(tree, /title: Z\.allLinked\(S\.groups\) \? 'Every zone already plays the same music' : 'Make every zone play the music of the zone you are controlling'/);
  assert.match(tree, /disabled: Z\.allLinked\(S\.groups\) \? '' : null/);
  assert.match(tree, /Link all'\)\), can, 'Your access is view-only\.'\)/);
  assert.doesNotMatch(tree, /h\('div', \{ class: 'tree42-add mallrow' \}[^\n]*linkAllBtn/);
});

test('0.8.0 / HWMP-20: the master mallrow is All off / All on / Link all when linkAllInMaster() is true', () => {
  const dev = rd('js/devices.js');
  assert.match(dev, /const link = linkAllInMaster\(\) \? linkAllButton\(S, ctl, canControl\(S\), ro, ' mall mall-link'\) : null;/);
  assert.match(dev, /h\('div', \{ class: 'mallrow' \+ \(link \? ' mall3' : ''\) \}, allOff, allOn, link\)/);
  assert.doesNotMatch(dev, /h\('div', \{ class: 'mallrow' \}, allOff, allOn, linkAllBtn\)/);
  assert.match(css, /\.dmaster \.mallrow \.linkall,#p-zones \.mallrow \.linkall,\.phonepage \.mallrow \.linkall\{display:none\}/);
});

test('0.8.0 / HWMP-20: New zone draft lands under the counts (below the two action rows), not between the rows', () => {
  assert.match(tree, /const draftBefore = \(\) => root\.querySelector\('\.tree42-h'\)\?\.nextSibling \?\? root\.querySelector\('\.tree42-add'\)\?\.nextSibling;/);
  assert.match(tree, /inlineDraft\(root, \{ before: draftBefore\(\)/);
});

test('0.8.0: admin gating on the Devices buttons is unchanged (ro(..., admin) — disabled, not hidden)', () => {
  assert.match(tree, /const addZoneBtn = ro\(h\('button', \{ type: 'button', class: 'btn sm mall zadd-new'/);
  assert.match(tree, /const addSpkBtn = ro\(h\('button', \{ type: 'button', class: 'btn sm mall zadd-spk'/);
  assert.match(tree, /h\('span', \{ class: 'zadd-lbl' \}, 'New zone'\)\), admin\)/);
  assert.match(tree, /h\('span', \{ class: 'zadd-lbl' \}, 'Add speaker'\)\), admin\)/);
  assert.doesNotMatch(tree, /admin \? h\('div', \{ class: 'tree42-add'/);
});

test('0.8.0: Devices menu has New zone and Add speaker, admin-only, opening the same actions', () => {
  const block = menu.split('    devices: [')[1].split('\n    ],')[0];
  assert.match(block, /\['New zone', \(\) => ctl\.openNew\('zone'\), \(\) => !admin\(\)/);
  assert.match(block, /\['Add speaker', \(\) => import\('\.\/addspeaker\.js'\)\.then\(m => m\.openAddSpeaker\(S, ctl\)\)/);
  assert.match(block, /\['Add speaker'[\s\S]*?\(\) => !admin\(\)\]/);
  const labels = [...block.matchAll(/\['([^']+)'/g)].map(x => x[1]);
  assert.ok(labels.indexOf('Devices & zones') < labels.indexOf('New zone'));
  assert.ok(labels.indexOf('New zone') < labels.indexOf('Add speaker'));
  assert.ok(labels.indexOf('Add speaker') < labels.indexOf('Master volume'));
});

test('0.8.0: New zone, Add speaker and Announce are equal-width mallrow items matching All off / All on', () => {
  assert.match(css, /\.tree42-add\.mallrow\{display:grid;grid-template-columns:1fr 1fr 1fr;align-items:stretch;gap:6px/);
  assert.match(css, /\.tree42-add\.mallrow :is\(\.zadd-new,\.zadd-spk\)\{height:var\(--fld-h-sm,28px\)/);
  assert.match(css, /\.tree42-add\.mallrow \.annwrap\{display:flex;align-items:stretch;min-width:0;margin:0;width:auto;height:var\(--fld-h-sm,28px\)/);
  assert.match(css, /\.tree42-add\.mallrow \.annwrap \.annbtn\{[^}]*color:var\(--accent-text,var\(--accent\)\)/);
  assert.match(css, /\.tree42-add\.mallrow \.annwrap \.anntobtn\{[^}]*width:20px;padding:0;border-left:0;border-radius:0 3px 3px 0/);
  assert.match(css, /\.tree42-h:has\(\.tree42-linkall\)\{display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px/);
  assert.match(css, /\.tree42-h:has\(\.tree42-linkall\) \.tree42-n\{grid-column:1\/3/);
  assert.match(css, /\.tree42-h \.tree42-linkall\{grid-column:3;justify-self:stretch;width:100%/);
  assert.match(css, /\.tree42>\.pane-h\.dsec-h\.tree42-h\{margin-left:0;margin-right:0;padding-left:0;padding-right:0/);
  assert.doesNotMatch(css, /\.devpanel \.tree42-h :is\(\.zadd-new,\.zadd-spk\)\{width:26px/);
  assert.doesNotMatch(css, /html\.phonelook \.tree42-h :is\(\.zadd-new,\.zadd-spk\)\{width:32px!important/);
  assert.match(css, /html\.phonelook \.tree42-add\.mallrow :is\(\.zadd-new,\.zadd-spk,\.annwrap\)\{height:32px!important;min-height:32px!important/);
  assert.match(css, /html\.phonelook \.tree42-add\.mallrow \.annwrap \.anntobtn\{height:32px;min-height:32px;width:26px\}/);
  assert.match(css, /html\.phonelook \.tree42-h \.tree42-linkall\{height:32px;min-height:32px/);
});
