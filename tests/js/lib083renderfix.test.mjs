// 0.8.3 render fixes found on the 0.8.3 build: Radio / Playlists chips match Local's, the phone A-Z rail sits under the sticky header,
// a compact centered Hi-res chip, playlist collages skip songs without art, short Genre / Country chips, Radio "More stations" as real tiles / rows,
// and no sideways scroll on the phone Library.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { installDom, ev } from './minidom.mjs';

const js = process.env.JS_DIR || new URL('../../src/WavWiz.Server/wwwroot/js', import.meta.url).pathname;
const src = f => readFileSync(join(js, f), 'utf8');
const css = readFileSync(join(js, '..', 'app.css'), 'utf8');
const imp = f => import(pathToFileURL(join(js, f)).href + '?t=' + Date.now());
const wait = ms => new Promise(r => setTimeout(r, ms));
const doc = installDom();
globalThis.matchMedia ??= q => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
globalThis.getComputedStyle ??= () => ({ overflowY: 'visible', zoom: 1, getPropertyValue: () => '' });
globalThis.requestAnimationFrame ??= f => setTimeout(f, 0);
globalThis.cancelAnimationFrame ??= t => clearTimeout(t);
globalThis.CSS ??= { escape: s => String(s).replace(/[^a-zA-Z0-9_-]/g, c => '\\' + c) };
globalThis.CustomEvent ??= class { constructor(t, o) { this.type = t; this.detail = o?.detail; } };
globalThis.IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} };

test('CSS: Radio and Playlists chips use exactly the Local category-chip metrics; the stray brace is gone', () => {
  const ctabs = css.match(/\.tabs\.ctabs button\{padding:(\d+px \d+px);font-size:(\d+px);letter-spacing:([.\d]+px)/);
  assert.ok(ctabs, 'Local chip metrics');
  const mine = css.match(/\.lib \.libhead :is\(\.librad-chips,\.libpl-chips\)>:is\(\.librad-chip,button\)\{padding:([^;]+);font-size:([^;]+);letter-spacing:([^;]+);min-height:0;height:auto\}/);
  assert.ok(mine, 'shared chip metrics rule');
  assert.deepEqual([mine[1], mine[2], mine[3]], [ctabs[1], ctabs[2], ctabs[3]], 'same padding, size and tracking as Local');
  assert.doesNotMatch(css, /\*\/\}\s*\n/, 'no stray closing brace after a comment (it dropped the next rule)');
  assert.match(css, /\.lib \.libhead \.librad-add\{flex:0 0 auto\}/);
});

test('CSS: phone page never scrolls sideways (clip, not hidden, so the sticky header keeps working)', () => {
  assert.match(css, /@supports \(overflow:clip\)\{ \.view \.lib\.phone-library\{overflow-x:clip\} \}/);
  assert.match(css, /\.view \.lib\.phone-library,\.view \.lib\.phone-library>\.libscroll,[^{]*\.radmore\{min-width:0;max-width:100%\}/);
  assert.doesNotMatch(css, /\.view \.lib\.phone-library\{[^}]*overflow-x:hidden/);
});

test('A-Z rail: the phone header height is the rail\'s sticky offset and is taken off its height', () => {
  const s = src('library.js');
  assert.match(s, /querySelector\?\.\(':scope > \.libtop'\)/);
  assert.match(s, /strip\.style\.top = hdr \? Math\.max\(0, \(hdr\.offsetHeight \|\| 0\) - azScrollerPad\(\)\) \+ 'px' : ''/);
  assert.match(s, /if \(hb > lo\) vis = Math\.min\(vis, Math\.max\(0, hi - hb\)\)/);
  assert.match(s, /new ResizeObserver\(azResize\)\.observe\(topEl\)/);
});

test('wsel: data-chip shortens the closed button, the open list keeps the full text', async () => {
  const { wsel } = await imp('wwselect.js');
  const { h } = await imp('util.js');
  const b = wsel({ 'aria-label': 'Genre' }, h('option', { value: '', 'data-chip': 'Genre' }, 'Any genre'), h('option', { value: 'jazz' }, 'jazz'));
  assert.equal(b.querySelector('.wwdd-t').textContent, 'Genre');
  b.value = 'jazz'; assert.equal(b.querySelector('.wwdd-t').textContent, 'jazz');
  b.value = ''; assert.equal(b.querySelector('.wwdd-t').textContent, 'Genre');
  assert.equal(b.options[0].textContent, 'Any genre');
  assert.match(src('radiotab.js'), /'data-chip': 'Genre' \}, 'Any genre'/); assert.match(src('radiotab.js'), /'data-chip': 'Country' \}, 'Any country'/);
});

test('plMosaic: a cover that fails is replaced by the next candidate; too few -> one cover; none -> the note', async () => {
  const { plMosaic } = await imp('playlists.js');
  const ids = [1, 2, 3, 4, 5, 6, 7, 8];
  const m = plMosaic({ artIds: ids }, 'cover lg plmos', 384);
  const imgs = () => [...m.querySelectorAll('img')];
  assert.equal(imgs().length, 4); assert.ok(m.querySelector('.ap-mos').className.includes('n4'));
  imgs()[0].dispatchEvent(ev('error')); imgs()[1].dispatchEvent(ev('error'));   // two songs without art
  assert.equal(imgs().length, 4, 'still four quadrants');
  assert.ok(imgs()[0].getAttribute('src').includes('/art/track/5') && imgs()[1].getAttribute('src').includes('/art/track/6'), 'next candidates took their place');
  // out of candidates: lose one quadrant -> fewer than four -> one cover
  for (let i = 0; i < 10; i++) { const x = imgs()[0]; if (!x) break; x.dispatchEvent(ev('error')); if (m.querySelector('.ap-mos')?.className.includes('n1')) break; }
  assert.ok(!m.querySelector('.ap-mos') || m.querySelector('.ap-mos').className.includes('n1'), 'collapsed to one cover');
  const one = plMosaic({ artIds: [9, 10] }, 'cover sm', 96); one.querySelector('img').dispatchEvent(ev('error'));
  assert.ok(one.querySelector('img').getAttribute('src').includes('/art/track/10'), 'a failed single cover tries the next song');
  one.querySelector('img').dispatchEvent(ev('error'));
  assert.equal(one.querySelector('.ap-mos'), null, 'no art at all: the placeholder');
  assert.equal(one.querySelector('img'), null);
});

test('Radio More stations: real tiles (play overlay + save heart) or saved-station rows, and a tiles/list switch re-lays them', async () => {
  const saved = [{ id: 1, name: 'KEXP', url: 'https://kexp.example/stream/', stationuuid: 'aaa' }];
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url).replace('/api/v1', ''); calls.push((init.method || 'GET') + ' ' + u);
    let body = '[]';
    if (u === '/radio' || u.startsWith('/radio?')) body = JSON.stringify(saved);
    else if (u.startsWith('/radio/finder/search')) body = JSON.stringify([
      { name: 'Lofi One', url: 'https://lofi.example/1', stationuuid: 'b1' }, { name: 'Lofi Two', url: 'https://lofi.example/2', stationuuid: 'b2' }]);
    return { ok: true, status: 200, json: async () => JSON.parse(body), text: async () => body };
  };
  const { radioTab, MORE_DEBOUNCE_MS } = await imp('radiotab.js');
  const { setRadioView } = await import(pathToFileURL(join(js, 'radiostation.js')).href);   // the same instance radiotab.js imports (no cache-bust query)
  const S = { auth: { role: 'admin' }, now: null, zones: [], radio: saved };
  setRadioView('grid');
  const v = radioTab(S, async () => ({ ok: true }));
  doc.body.append(v.el); await v.reload(); await wait(20);
  v.setFilter('lofi'); await wait(MORE_DEBOUNCE_MS + 80);
  const more = v.el.querySelector('.radmore');
  assert.equal(more.querySelectorAll('.tile.radtile').length, 2, 'tiles');
  assert.equal(more.querySelectorAll('.tile .tileplay').length, 2, 'play overlay on the art');
  assert.equal(more.querySelectorAll('.tileart .heart').length, 2, 'save heart on the art');
  assert.equal(more.querySelectorAll('li.item').length, 0);
  assert.ok(!more.querySelector('.radmore-acts'), 'no big Play / Save pill buttons any more');
  setRadioView('list'); await v.reload(); await wait(20);
  assert.equal(more.querySelectorAll('.tile').length, 0, 'switched to rows');
  assert.equal(more.querySelectorAll('li.item.radrow').length, 2);
  assert.equal(more.querySelectorAll('li.item .heart').length, 2);
  assert.ok(more.querySelector('ul.list'), 'the same list the saved rows use');
  setRadioView(null);
});

test('a picked Genre / Country chip keeps the .on look over the wwdd field chrome', () => {
  const css = readFileSync(join(import.meta.dirname, '../../src/WavWiz.Server/wwwroot/app.css'), 'utf8');
  const base = css.indexOf('.lib .libhead .librad-chip.wwdd{');
  const on = css.indexOf('.lib .libhead .librad-chip.wwdd.on{');
  assert.ok(base > 0 && on > base, 'the .on rule must come after the base wwdd rule');
});
