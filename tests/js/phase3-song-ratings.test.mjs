import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { itemTrackId, placePopover, rateBodyHtml, RATE_LABEL, installRate5 } from '../../src/WavWiz.Server/wwwroot/premium/rate5.js';

const prem = path.resolve('src/WavWiz.Server/wwwroot/premium');
const read = f => fs.readFileSync(path.join(prem, f), 'utf8');
const app = read('app.js'), css = read('premium.css'), ctx = read('ctxmenu.js'), rate = read('rate5.js');
const I = n => '<svg data-i="' + n + '"></svg>';
const slice = (s, a, b) => { const i = s.indexOf(a); assert.ok(i >= 0, 'missing ' + a); const j = b ? s.indexOf(b, i + a.length) : s.length; return s.slice(i, j < 0 ? s.length : j); };

// ---------- pure helpers ----------
test('itemTrackId uses refId (not the queue row id) and skips radio / remote items', () => {
  assert.equal(itemTrackId({ id: 3, kind: 'track', refId: 53 }), 53);
  assert.equal(itemTrackId({ id: 3, kind: 'radio', refId: 53 }), null);
  assert.equal(itemTrackId({ id: 3, kind: 'remote', refId: null }), null);
  assert.equal(itemTrackId(null), null);
});

test('desktop popover is anchored at the trigger, clamped on screen, flipped above the bottom bar, never centered', () => {
  assert.deepEqual(placePopover(300, 200, 264, 209, 1280, 720), { left: 300, top: 200 });
  const bar = placePopover(122, 680, 264, 209, 1280, 720);          // right-click on the bottom Now Playing bar art
  assert.equal(bar.left, 122); assert.equal(bar.top, 680 - 209 - 8);
  assert.ok(bar.top + 209 <= 712);
  const edge = placePopover(1260, 100, 264, 209, 1280, 720);        // near the right edge stays inside
  assert.equal(edge.left, 1280 - 264 - 8);
  assert.deepEqual(placePopover(0, 0, 264, 209, 1280, 720), { left: 8, top: 8 });
  assert.equal(placePopover(100, 10, 264, 209, 1280, 720, 40).top, 40);   // below a desktop title bar
});

test('popover body: Favorite toggle, 5 stars with accent active state, Clear rating disabled when unrated', () => {
  const un = rateBodyHtml({ fav: false, stars: 0, I });
  assert.match(un, /data-r5="fav" aria-pressed="false"/); assert.match(un, /Add to Favorites/);
  assert.equal((un.match(/data-r5="star"/g) || []).length, 5);
  assert.match(un, /data-r5="clear" disabled>Clear rating/);
  const rated = rateBodyHtml({ fav: true, stars: 4, I });
  assert.match(rated, /class="r5-fav on" data-r5="fav" aria-pressed="true"/);
  assert.equal((rated.match(/r5-star on/g) || []).length, 4);
  assert.match(rated, /4 of 5 stars/); assert.doesNotMatch(rated, /data-r5="clear" disabled/);
  assert.match(css, /\.r5-card \.r5-star\.on\{color:var\(--accent/);
  const ro = rateBodyHtml({ fav: false, stars: 0, canControl: false, I });
  assert.match(ro, /disabled title="Only Control or Admin access/);
});

// ---------- triggers ----------
test('right-click / long-press on Now Playing art (bottom bar, phone mini player, full Now Playing page) opens the ratings popover / sheet', () => {
  assert.match(ctx, /const NP_ART = '\.bar \.art, \.mp \.art, \.pg-np \.cov, \.npw \.cov';/);
  assert.match(ctx, /const art = t\.closest\?\.\(NP_ART\);\s*\n\s*if \(art && rate5\) \{ const song = npSong\(\); if \(song\) \{[^}]*return rate5\.open\(song, \{ x, y, anchor: art \}\); \} \}/);
  // the same open() is reached by desktop contextmenu and by the phone long-press timer
  assert.match(ctx, /root\.addEventListener\('contextmenu'[\s\S]*open\(e\.target, e\.clientX, e\.clientY\)/);
  assert.match(ctx, /lp = setTimeout\(\(\) => \{ lp = null; if \(open\(t, x, y\)\)/);
  assert.match(app, /installContextMenus\(\{ rate5, /);
});

test('desktop popover is a clamped .pm-pop at the trigger; phone is a .pm-sheet bottom sheet; only one open at a time', () => {
  assert.match(rate, /p\.className = 'glass pm-pop pm-rate5 r5-card'/);
  assert.match(rate, /w\.className = 'pm-sheet pm-rate5'/);
  assert.match(rate, /placePopover\(x, y, p\.offsetWidth, p\.offsetHeight/);
  assert.match(rate, /function closeOthers\(\) \{ document\.querySelectorAll\('\.pm-pop, \.pm-sheet'\)\.forEach\(p => p\.remove\(\)\); \}/);
  assert.doesNotMatch(rate, /translate\(-50%/);
  // phone sheets get swipe / backdrop / Back dismissal from sheets5.js because they are .pm-sheet
  assert.match(read('sheets5.js'), /const SHEET = '\.pm-sheet, \.zsheet(, \.spk-sheet)?';/);   // HWMP-153 added the phone Speakers sheet
  assert.match(rate, /pm-sheet-bg/);
  assert.match(css, /html\.handset \.pm-rate5 \.pm-sheet-c\.r5-card/);
});

// ---------- menus ----------
test('every song ••• / context menu includes "Rate & favorite ›" opening the same popover / sheet', () => {
  assert.equal(RATE_LABEL, 'Rate & favorite ›');
  const lib = slice(ctx, "const sr = t.closest('[data-lb5=track]');", '// playlists (tiles)');
  assert.match(lib, /\.\.\.rateItem\(\{ id, title,/);
  const queue = slice(ctx, "const qr = t.closest('.qr[data-qi]');", '// songs (Library song rows');
  assert.match(queue, /\.\.\.rateItem\(qs > 0/);
  const np = slice(ctx, '// Now Playing (bar / full screen)', '// Premium r5: artist');
  assert.match(np, /\.\.\.rateItem\(npSong\(\)\)/);
  assert.match(ctx, /label: 'Rate & favorite ›', icon: 'star', more: true, run: \(\) => rate5\.open\(song,/);
  assert.doesNotMatch(lib, /Add to Favorites/, 'the old one-way Add to Favorites item is replaced by the popover toggle');
  // song ••• buttons open the row context menu, so they get the same item
  assert.match(app, /case 'songmenu': \{ const row = a\.closest\('tr, \.srqrow'\)[\s\S]*?'contextmenu'/);
});

// ---------- clean Now Playing ----------
test('Now Playing bar / mini player / Now Playing page stay clean: no heart, no star chip, no star badge on art', () => {
  const bar = slice(app, 'function bar() {', 'const livePos');
  const mini = slice(app, 'function phoneMini() {', 'function phoneHome');
  // HWMP-173: 0.1.17 put the Settings search index (keywords include "sample rate") between pageNp and the Settings marker,
  // so the slice now ends where pageNp itself ends, at its closing brace.
  const npPage = slice(app, 'function pageNp() {', '\n}\n') + '\n}';
  const phoneNp = slice(app, 'function phoneNp() {', 'function phoneLibrary');
  for (const [n, s] of [['bar', bar], ['mini', mini], ['np page', npPage], ['phone np', phoneNp]]) {
    assert.doesNotMatch(s, /heart/i, n + ' has no heart');
    assert.doesNotMatch(s, /r5-|\brat(e|ing)|\bstars?\b|I\('star'/i, n + ' has no star chip / badge');
  }
  assert.doesNotMatch(css, /\.bar [^{]*\.(heart|r5-badge)|\.art[^{]*\.r5-badge/);
});

// ---------- behaviour against the real endpoints (tiny DOM stub) ----------
function mkEl(tag = 'div') {
  const el = { tag, className: '', children: [], attrs: {}, dataset: {}, style: {}, listeners: {}, isConnected: true, innerHTML: '',
    setAttribute(k, v) { this.attrs[k] = v; }, addEventListener(t, f) { (this.listeners[t] ||= []).push(f); },
    append(...c) { this.children.push(...c); }, remove() { this.isConnected = false; const i = document.body.children.indexOf(this); if (i >= 0) document.body.children.splice(i, 1); },
    contains(x) { return x === this; }, closest() { return null }, offsetWidth: 264, offsetHeight: 209,
    querySelector(sel) { return sel === '.r5-body' ? (this._body ||= mkEl()) : null; },
    querySelectorAll() { return []; } };
  return el;
}
const document = { body: mkEl('body'), createElement: mkEl, querySelectorAll: () => [], addEventListener() {}, removeEventListener() {}, documentElement: { classList: { contains: () => false } } };
globalThis.document = document; globalThis.innerWidth = 1280; globalThis.innerHeight = 720;
globalThis.MutationObserver = class { observe() {} };

test('Favorite toggle, 1-5 star rating and Clear rating hit PUT /favorites and PUT /ratings and repaint', async () => {
  const calls = [], changed = [];
  const api = async (p, o = {}) => { calls.push([o.method || 'GET', p, o.body]); if (p === '/ratings' && !o.method) return [{ trackId: 53, stars: 2 }]; if (p === '/favorites' && !o.method) return []; return { ok: true }; };
  const r5 = installRate5({ S: {}, isPhone: () => false, api, toast: () => {}, I, esc: s => String(s ?? ''), role: () => 'admin', onChanged: k => changed.push(k) });
  assert.equal(r5.open({ id: 53, title: 'Day Bird', artist: 'Broke For Free' }, { x: 120, y: 680 }), true);
  await new Promise(r => setTimeout(r, 5));
  const pop = document.body.children.find(e => e.className.includes('pm-rate5'));
  assert.ok(pop); assert.match(pop.innerHTML, /Day Bird/); assert.match(pop.innerHTML, /Broke For Free/);
  assert.equal(pop.style.top, (680 - 209 - 8) + 'px', 'placed after painting, flipped above the bar');
  const body = pop.querySelector('.r5-body');
  assert.equal((body.innerHTML.match(/r5-star on/g) || []).length, 2, 'loads the saved rating');
  const click = (ds) => pop.listeners.click[0]({ target: { closest: () => ({ dataset: ds }) }, stopPropagation() {} });
  click({ r5: 'star', n: '5' }); await new Promise(r => setTimeout(r, 5));
  assert.deepEqual(calls.at(-1), ['PUT', '/ratings', { trackId: 53, stars: 5 }]);
  assert.equal((body.innerHTML.match(/r5-star on/g) || []).length, 5);
  click({ r5: 'clear' }); await new Promise(r => setTimeout(r, 5));
  assert.deepEqual(calls.at(-1), ['PUT', '/ratings', { trackId: 53, stars: 0 }]);
  assert.match(body.innerHTML, /data-r5="clear" disabled/);
  click({ r5: 'fav' }); await new Promise(r => setTimeout(r, 5));
  assert.deepEqual(calls.at(-1), ['PUT', '/favorites', { kind: 'track', ref: '53', on: true }]);
  assert.match(body.innerHTML, /aria-pressed="true"/);
  click({ r5: 'fav' }); await new Promise(r => setTimeout(r, 5));
  assert.deepEqual(calls.at(-1), ['PUT', '/favorites', { kind: 'track', ref: '53', on: false }]);
  assert.deepEqual(changed, ['ratings', 'ratings', 'favorites', 'favorites'], 'Home Favorites / Top rated rows refresh after each change');
  r5.close(); assert.equal(r5.isOpen(), false);
});

test('Home rows and Library Favorites stay in sync when ratings / favorites change elsewhere', () => {
  assert.match(app, /m\.type === 'ratings' \|\| m\.type === 'favorites'\) \{ rate5\?\.reload\(\); HOME\.at = 0; loadHome\(true\); if \(m\.type === 'favorites'\) lib5\?\.refresh\?\.\(\); \}/);
  assert.match(app, /onChanged: kind => \{ HOME\.at = 0; loadHome\(true\); if \(kind === 'favorites'\) lib5\?\.refresh\?\.\(\); \}/);
});
