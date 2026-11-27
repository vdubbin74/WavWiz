// 0.8.0 t2288u / t2289u (phone): holding a zone / speaker in Devices never selects text or shows the iOS callout, a visible grip sits inside the
// existing left trims (zero added width), and the zone trim takes a finger from an invisible band beside it; the drag still edge-scrolls.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { installDom } from './minidom.mjs';

const www = process.env.WWW_DIR || new URL('../../src/WavWiz.Server/wwwroot', import.meta.url).pathname;
const js = process.env.JS_DIR || join(www, 'js');
installDom();
const T = await import(pathToFileURL(join(js, 'tree42.js')).href);
const css = readFileSync(join(www, 'app.css'), 'utf8'), src = readFileSync(join(js, 'tree42.js'), 'utf8');

test('inEdgeHit: the band is the trim plus the card padding beside it, not the inner card', () => {
  assert.equal(T.EDGE_HIT, 18);
  assert.ok(T.inEdgeHit(21, 21) && T.inEdgeHit(36, 21) && T.inEdgeHit(39, 21), 'trim and padding');
  assert.ok(T.inEdgeHit(19, 21), '2 px slack outside');
  assert.ok(!T.inEdgeHit(40, 21) && !T.inEdgeHit(10, 21), 'not the zone card (x 39+) or outside the box');
});

const fakeDom = (handset, target, { left = 21, box = true } = {}) => {
  const grip = { getBoundingClientRect: () => ({ left, width: 6 }) };
  const root = {};
  const card = { parentElement: root, querySelector: q => (/cgrip69/.test(q) ? grip : null) };
  const tgt = { closest: q => (q === '[data-card]' ? (box ? card : null) : target.skip && q.includes('button') ? {} : null) };
  const doc = { documentElement: { classList: { contains: c => c === 'handset' && handset } } };
  return { grip, root, tgt, doc };
};

test('edgeGrip: phone touch in the band gives the zone trim; mouse, PC, controls and the inner card do not', () => {
  let d = fakeDom(true, {});
  assert.equal(T.edgeGrip({ pointerType: 'touch', clientX: 34, target: d.tgt }, d.root, d.doc), d.grip);
  assert.equal(T.edgeGrip({ pointerType: 'mouse', clientX: 34, target: d.tgt }, d.root, d.doc), null, 'desktop mouse unchanged');
  assert.equal(T.edgeGrip({ pointerType: 'touch', clientX: 60, target: d.tgt }, d.root, d.doc), null, 'outside the band');
  d = fakeDom(false, {}); assert.equal(T.edgeGrip({ pointerType: 'touch', clientX: 34, target: d.tgt }, d.root, d.doc), null, 'html.handset only');
  d = fakeDom(true, { skip: true }); assert.equal(T.edgeGrip({ pointerType: 'touch', clientX: 34, target: d.tgt }, d.root, d.doc), null, 'a button / the zone card / a speaker keeps its own handling');
  d = fakeDom(true, {}, { box: false }); assert.equal(T.edgeGrip({ pointerType: 'touch', clientX: 34, target: d.tgt }, d.root, d.doc), null);
});

test('blockTreeSelect: selectstart is cancelled in the tree on a phone, never in a text field, never on PC; attached once', () => {
  const run = (handset, field) => {
    let fn = null, n = 0; const root = { addEventListener: (t, f) => { if (t === 'selectstart') { fn = f; n++; } } };
    const doc = { documentElement: { classList: { contains: c => c === 'handset' && handset } } };
    T.blockTreeSelect(root, doc); T.blockTreeSelect(root, doc); assert.equal(n, 1);
    let prevented = false; fn({ target: { closest: q => (field && q === T.SELECT_OK ? {} : null) }, preventDefault: () => { prevented = true; } });
    return prevented;
  };
  assert.equal(run(true, false), true); assert.equal(run(true, true), false); assert.equal(run(false, false), false);
  assert.match(src, /function attachDrag\(root, S, move\) \{\n  blockTreeSelect\(root\);/);
  assert.match(src, /closest\('\.zgut42,\.cgrip69'\) \|\| edgeGrip\(ev, root\)/, 'the zone drag takes the band');
  assert.match(src, /startPointerDrag\(ev, grab, [^\n]*autoScroll: \(\) => devScroller\(root\)/, 'and still edge-scrolls');
});

test('CSS: the whole tree is no-select / no-callout on a phone (text fields excepted); grips add no width', () => {
  assert.match(css, /html\.handset \.tree42,html\.handset \.tree42 \*:not\(input\):not\(textarea\):not\(\[contenteditable\]\)\{-webkit-user-select:none;user-select:none;-webkit-touch-callout:none\}/);
  const zone = css.match(/html\.handset \.tree42 > \[data-card\] > \.cgrip69\{([^}]*)\}/)?.[1]; assert.ok(zone, 'zone grip rule');
  assert.match(zone, /background-image:url\("data:image\/svg\+xml/); assert.doesNotMatch(zone.replace(/url\("[^"]*"\)/, ''), /(^|;)(width|padding|margin|flex|left|right)[a-z-]*:/, 'zone grip: dots only');
  const spk = css.match(/html\.handset \.tree42 \.sp42 > \.dgrip42::before\{([^}]*)\}/)?.[1]; assert.ok(spk, 'speaker grip rule');
  assert.match(spk, /position:absolute/); assert.match(spk, /pointer-events:none/); assert.match(spk, /var\(--ink/, 'a defined theme var (not --text)');
  assert.doesNotMatch(css.match(/html\.handset \.tree42 \.sp42 > \.dgrip42\{([^}]*)\}/)[1], /width|margin|flex/, 'the tick keeps its 3 px + 8 px');
});
