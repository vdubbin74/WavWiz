// WavWiz 0.8.1: Library top menu pinned while the list scrolls (phone page), and the Library keeps its scroll position / tab / search
// within a page session (memory only - an app restart starts at the top). Checked live with /workspace/wavwiz-081-work/pv/i6.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const js = process.env.JS_DIR || new URL('../../src/WavWiz.Server/wwwroot/js', import.meta.url).pathname;
const lib = readFileSync(`${js}/library.js`, 'utf8'), css = readFileSync(`${js}/../app.css`, 'utf8');
test('0.8.1: scroll memory is keyed by layout, source, tab, search and open pages; memory only (no storage)', () => {
  const m = lib.match(/export const libScrollKey = (\([^)]*\) => [^\n]+)/); assert.ok(m);
  const key = eval(m[1]);
  const base = { layout: 'p', expanded: false, source: 'local', rsid: '', tab: 'artists', q: '', stack: [] };
  assert.notEqual(key(base), key({ ...base, tab: 'albums' })); assert.notEqual(key(base), key({ ...base, q: 'x' }));
  assert.notEqual(key(base), key({ ...base, stack: [{ title: 'Album' }] })); assert.notEqual(key(base), key({ ...base, layout: 'c' }));
  assert.equal(key({ ...base, stack: [{ title: 'A', load: () => 1 }] }), key({ ...base, stack: [{ title: 'A' }] }));
  assert.match(lib, /const LIB_SCROLL = new Map\(\);/);
  const blk = lib.slice(lib.indexOf('// 0.8.1: scroll memory.'), lib.indexOf('async function draw()'));
  assert.doesNotMatch(blk, /localStorage|sessionStorage/);
  assert.match(blk, /if \(loading \|\| !visible\(\)\) return;/);
  assert.match(lib, /restoreScroll\(\); requestAnimationFrame\(\(\) => \{ if \(my !== drawing\) return; restoreScroll\(\); loading = false; \}\);/);
  assert.match(lib, /st\.dirty = false; const my = \+\+drawing; loading = true;/);
});
test('0.8.1: phone Library top menu is one sticky block; search stays right under the source tabs', () => {
  assert.match(lib, /const topEl = phone \? h\('div', \{ class: 'libtop' \}, srcSlot, searchField, head, tools, countEl, crumbs\) : null;/);
  assert.match(lib, /if \(searchField\.previousElementSibling === srcSlot\) return;/);
  assert.match(css, /\.view \.phone-library>\.libtop\{position:sticky;top:-8px;z-index:6;background:var\(--bg\)/);
});
