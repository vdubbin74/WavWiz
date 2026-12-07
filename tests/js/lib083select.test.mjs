// 0.8.3 multi-select songs: Ctrl/Shift-click on a PC, "Select" then tap / long-press on a phone, the selection bar, and dragging a selection.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { installDom, ev } from './minidom.mjs';

const js = process.env.JS_DIR || new URL('../../src/WavWiz.Server/wwwroot/js', import.meta.url).pathname;
const css = readFileSync(join(js, '..', 'app.css'), 'utf8');
const src = f => readFileSync(join(js, f), 'utf8');
const imp = f => import(pathToFileURL(join(js, f)).href);

test('pure helpers: range, list order, and what a click means', async () => {
  const { rangeBetween, inListOrder, selClickAction } = await imp('selection.js');
  assert.deepEqual(rangeBetween([1, 2, 3, 4, 5], 2, 4), [2, 3, 4]);
  assert.deepEqual(rangeBetween([1, 2, 3, 4, 5], 4, 2), [2, 3, 4], 'either direction');
  assert.deepEqual(rangeBetween([1, 2, 3], 9, 2), [2], 'anchor in another list: just the clicked one');
  assert.deepEqual(rangeBetween([1, 2, 3], 1, 9), []);
  assert.deepEqual(inListOrder([30, 10, 20], [10, 20, 30, 40]), [10, 20, 30]);
  assert.deepEqual(inListOrder([30, 99, 10], [10, 30]), [10, 30, 99], 'off-screen picks keep their pick order at the end');
  assert.equal(selClickAction({}), null, 'a plain click is not a selecting click');
  assert.equal(selClickAction({ ctrl: true }), 'toggle');
  assert.equal(selClickAction({ meta: true }), 'toggle');
  assert.equal(selClickAction({ shift: true }), 'toggle', 'no anchor yet: Shift-click just picks the song');
  assert.equal(selClickAction({ shift: true, hasAnchor: true }), 'range');
  assert.equal(selClickAction({ active: true }), 'toggle', 'while selecting, a tap picks / un-picks');
});

function rows(h, n) {
  const ul = h('ul', { class: 'list' });
  const out = [];
  for (let i = 0; i < n; i++) { const t = h('div', { class: 't1' }, 'Song ' + (i + 1)); const li = h('li', { class: 'item songrow' }, t); out.push({ li, t }); ul.append(li); }
  document.body.append(ul);
  return { ul, rows: out };
}
const clickOn = (target, extra = {}) => { let played = 0; const e = ev('click', { stopImmediatePropagation() { this.stopPropagation(); }, ...extra }); target.dispatchEvent(e); return e; };

test('Ctrl-click picks, Shift-click picks the range, a plain click still plays, taps toggle while selecting', async () => {
  installDom();
  const { h } = await imp('util.js');
  const sel = await imp('selection.js');
  sel.clearSel();
  const { rows: rs } = rows(h, 6);
  let played = [];
  rs.forEach(({ li }, i) => { li.addEventListener('click', () => played.push(i)); sel.bindSelectable(li, 100 + i); });
  assert.equal(rs[2].li.getAttribute('data-tid'), '102');

  clickOn(rs[0].t); assert.deepEqual(played, [0], 'plain click = play');
  assert.equal(sel.selCount(), 0);

  clickOn(rs[1].t, { ctrlKey: true });
  assert.deepEqual(sel.selIds(), [101]); assert.deepEqual(played, [0], 'Ctrl-click does not play');
  assert.ok(rs[1].li.classList.contains('selected')); assert.equal(rs[1].li.getAttribute('aria-selected'), 'true');
  assert.ok(document.documentElement.classList.contains('selecting'));

  clickOn(rs[4].t, { shiftKey: true });
  assert.deepEqual(sel.selIds().sort(), [101, 102, 103, 104], 'Shift-click from the last picked song');
  assert.deepEqual(played, [0]);

  clickOn(rs[2].t);   // no modifier, but selecting: a tap toggles
  assert.deepEqual(sel.selIds().sort(), [101, 103, 104]); assert.deepEqual(played, [0]);
  assert.equal(rs[2].li.classList.contains('selected'), false);

  // controls inside a row keep their own job (heart / stars / ⋯)
  const heart = h('button', { class: 'heart' }, '♡'); rs[3].li.append(heart);
  let hearted = 0; heart.addEventListener('click', e => { hearted++; e.stopPropagation(); });
  clickOn(heart); assert.equal(hearted, 1); assert.deepEqual(sel.selIds().sort(), [101, 103, 104], 'a button click does not toggle');

  sel.clearSel();
  assert.equal(sel.selCount(), 0); assert.equal(document.documentElement.classList.contains('selecting'), false);
  assert.equal(rs[1].li.classList.contains('selected'), false);
  clickOn(rs[5].t); assert.deepEqual(played, [0, 5], 'after Clear a plain click plays again');
});

test('rows built after songs were picked come out already picked (a redraw keeps the picks)', async () => {
  installDom();
  const { h } = await imp('util.js'); const sel = await imp('selection.js'); sel.clearSel();
  sel.selectOnly(7);
  const li = h('li', {}); sel.bindSelectable(li, 7);
  assert.ok(li.classList.contains('selected'));
  const li2 = h('li', {}); sel.bindSelectable(li2, 8); assert.equal(li2.classList.contains('selected'), false);
  sel.clearSel();
});

test('attachItem: a local song row is selectable, shows Select in its menu, and drags every picked song in list order', async () => {
  installDom();
  globalThis.matchMedia ??= q => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} });
  const { h } = await imp('util.js'); const sel = await imp('selection.js'); sel.clearSel();
  const ui = await imp('ui.js');
  const S = { auth: { role: 'admin' } };
  const ul = h('ul', { class: 'list' }); document.body.append(ul);
  const els = [10, 11, 12, 13].map(id => ui.attachItem(S, h('li', { class: 'item songrow' }, h('div', { class: 't1' }, 'S' + id)), ui.refTracks([id]), 'S' + id));
  els.forEach(e => ul.append(e));
  assert.equal(els[0].getAttribute('data-tid'), '10');
  // an album (node ref) and a remote song are not selectable
  const al = ui.attachItem(S, h('li', {}), ui.refNode('album:x\u001fy'), 'Album'); assert.equal(al.getAttribute('data-tid'), null);
  const rm = ui.attachItem(S, h('li', {}), { kind: 'remote', server: 's', songs: [] }, 'Remote'); assert.equal(rm.getAttribute('data-tid'), null);
  // view-only users cannot pick
  const vo = ui.attachItem({ auth: { role: 'view' } }, h('li', {}), ui.refTracks([5]), 'V'); assert.equal(vo.getAttribute('data-tid'), null);

  const drag = el => { const store = {}; const dt = { setData(k, v) { store[k] = v; }, getData: k => store[k], types: [], setDragImage() {} };
    el.dispatchEvent(ev('dragstart', { dataTransfer: dt })); el.dispatchEvent(ev('dragend')); return store[ui.MIME] && JSON.parse(store[ui.MIME]); };
  assert.deepEqual(drag(els[2]), { kind: 'tracks', ids: [12] }, 'nothing picked: one song');
  sel.toggleSel(13); sel.toggleSel(11); sel.toggleSel(12);   // picked out of order
  assert.deepEqual(drag(els[3]), { kind: 'tracks', ids: [11, 12, 13] }, 'a picked song drags all picked, in list order');
  assert.deepEqual(drag(els[0]), { kind: 'tracks', ids: [10] }, 'an unpicked song drags only itself');
  sel.clearSel();
});

test('selection bar: shows count + actions, acts on the picked songs in list order, clears itself, Esc and Clear clear', async () => {
  installDom();
  const calls = [];
  globalThis.fetch = async (url, init) => { calls.push([String(url), init?.method, init?.body]); return { ok: true, status: 200, text: async () => '{}' }; };
  const { h } = await imp('util.js'); const sel = await imp('selection.js'); sel.clearSel();
  const { selectionBar, selRef, selLabel } = await imp('selbar.js');
  const bar = selectionBar({ auth: { role: 'control' } }); document.body.append(bar);
  assert.equal(bar.hidden, true, 'hidden until something is picked');
  const ul = h('ul', {}); [1, 2, 3].forEach(id => { const li = h('li', {}); sel.bindSelectable(li, id); ul.append(li); }); document.body.append(ul);
  sel.toggleSel(3); sel.toggleSel(1);
  assert.equal(bar.hidden, false);
  assert.equal(bar.querySelector('.selcount').textContent, '2 selected'); assert.equal(selLabel(1), '1 selected');
  assert.deepEqual(selRef(), { kind: 'tracks', ids: [1, 3] });
  assert.deepEqual([...bar.querySelectorAll('button')].map(b => b.getAttribute('data-act')), ['clear', 'next', 'queue', 'playlist']);
  bar.querySelector('[data-act="queue"]').dispatchEvent(ev('click')); await new Promise(r => setTimeout(r, 5));
  const q = calls.find(c => c[0].includes('/queue/add')); assert.ok(q, 'Add to queue called');
  assert.deepEqual(JSON.parse(q[2]), { kind: 'tracks', ids: [1, 3] });
  assert.equal(sel.selCount(), 0, 'cleared after the action'); assert.equal(bar.hidden, true);
  sel.toggleSel(2); calls.length = 0;
  bar.querySelector('[data-act="next"]').dispatchEvent(ev('click')); await new Promise(r => setTimeout(r, 5));
  assert.deepEqual(JSON.parse(calls.find(c => c[0].includes('/queue/add'))[2]), { kind: 'tracks', ids: [2], next: true });
  sel.toggleSel(2);
  bar.querySelector('[data-act="clear"]').dispatchEvent(ev('click')); assert.equal(sel.selCount(), 0);
  sel.toggleSel(1);
  document.dispatchEvent(ev('keydown', { key: 'Escape', target: document.body })); assert.equal(sel.selCount(), 0, 'Esc clears');
});

test('wiring: library mounts the bar and starts every new page with nothing picked; menus, phone sheet, playlists and CSS', () => {
  const lib = src('library.js'), ui = src('ui.js'), pl = src('playlists.js');
  assert.match(lib, /selectionBar\(S\)/); assert.match(lib, /scrollEl, selBar, kbPad/);
  assert.match(lib, /if \(fresh\) clearSel\(\)/);
  assert.match(lib, /select: false/, 'the single Top result card is not a pickable row');
  assert.match(ui, /bindSelectable\(el, tid\)/);
  assert.match(ui, /id: 'select', label: selLabel\(\)/);
  assert.match(ui, /longPress\(el, ev => \(tid != null && selActive\(\) \? toggleSel\(tid\) : openMenu\(ev\)\)\)/);
  assert.match(ui, /dragRef\(\)/); assert.match(ui, /multi\(\)/);
  assert.match(pl, /bindSelectable\(el, x\.refId\)/); assert.match(pl, /id: 'select'/);
  assert.match(css, /\.selbar\{position:sticky;bottom:6px/);
  assert.match(css, /\.item\.selected,\.pm-tr\.selected\{/);
  assert.match(css, /html\.handset \.selbar/);
});
