// 0.8.2 artwork polish: playlist mosaics + Playlists grid tiles, genre/year collage + whole-word names + bottom-right count chip,
// station fallback covers. Artwork/CSS only: structure, clicks and list views stay as they were.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { installDom } from './minidom.mjs';

const js = process.env.JS_DIR || new URL('../../src/WavWiz.Server/wwwroot/js', import.meta.url).pathname;
const src = f => readFileSync(join(js, f), 'utf8');
const CSS = readFileSync(join(js, '..', 'app.css'), 'utf8');
const doc = installDom(); doc.defaultView = globalThis;
globalThis.matchMedia ??= q => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
globalThis.requestAnimationFrame ??= f => setTimeout(f, 0);
globalThis.IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} };
const imp = f => import(pathToFileURL(join(js, f)).href);
const polish = (() => { const a = CSS.indexOf('/* ===== 0.8.2 artwork polish'); assert.ok(a > 0, 'polish block present'); const b = CSS.indexOf('/* 0.8.1 render 1A: Lacquer', a); return CSS.slice(a, b); })();

test('plMosaic: 2x2 from the first four art ids, one cover for 1-3, the note glyph for none', async () => {
  const { plMosaic } = await imp('playlists.js');
  const four = plMosaic({ artIds: [1, 2, 3, 4, 5] }, 'cover lg plmos', 384);
  const m = four.querySelector('.ap-mos'); assert.ok(m && m.className.includes('n4'));
  const imgs = m.querySelectorAll('img'); assert.equal(imgs.length, 4);
  assert.ok(imgs[0].getAttribute('src').includes('/art/track/1') && imgs[0].getAttribute('src').includes('size=384'));
  const one = plMosaic({ artIds: [7, 8] }, 'cover sm', 96); assert.ok(one.querySelector('.ap-mos').className.includes('n1')); assert.equal(one.querySelectorAll('img').length, 1);
  const none = plMosaic({ artIds: [] }, 'cover sm', 96); assert.equal(none.querySelector('.ap-mos'), null);
});

test('Playlists grid tiles keep the row behaviour (menu, long-press, drop target, play) and the list rows stay', () => {
  const s = src('playlists.js');
  const tile = s.slice(s.indexOf('function plTile'), s.indexOf('function plTile') + 2400);
  for (const k of ["'contextmenu'", 'longPress(el', 'dropTarget(el', "class: 'tileplay'", 'openPlaylistMenu', "'Imported'", 'to review']) assert.ok(tile.includes(k), k);
  assert.ok(s.includes("tilegrid tg-playlists"), 'grid view renders a tile grid');
  assert.ok(src('library.js').includes("v.setView?.(gridOn('playlists') ? 'grid' : 'list')"), 'Playlists Tiles/List follows the saved view on every layout, including the phone');
  assert.ok(CSS.includes(':is(.tg-albums,.tg-recent,.tg-favorites,.tg-playlists)'), 'playlist tiles use the album tile grid size');
});

test('artist/album/playlist /playlists reply carries artIds; no per-playlist art fetch', () => {
  const s = src('playlists.js'); assert.ok(s.includes('p.artIds')); assert.ok(!/api\(`\/playlists\/\$\{p\.id\}\/art/.test(s));
});

test('genre / year names wrap only between words; long words shrink to fit; ellipsis last', () => {
  const s = src('library.js');
  assert.ok(s.includes("'gnt' + (wl > 6 ? ' fit' : '')") && s.includes('--wl:${wl}'));
  assert.match(polish, /overflow-wrap:normal;word-break:normal;hyphens:none/);
  assert.match(polish, /\.gnt\.fit\{font-size:clamp\(/);
  assert.ok(!/break-all|overflow-wrap:anywhere|hyphens:auto/.test(polish), 'no mid-word breaks in the polish block');
});

test('count chip sits bottom-right (absolute) and leaves room for the play button', () => {
  assert.match(polish, /\.gcount\{position:absolute;right:8px;bottom:8px;max-width:calc\(100% - 64px\)/);
  assert.match(polish, /@media \(hover:hover\) and \(pointer:fine\)\{html:not\(\.handset\) \.lib \.tile \.gblock\.j10 \.gcount\{max-width:calc\(100% - 16px\)\}\}/);
});

test('polish block: hover only behind a fine pointer, no width media queries, motion off on TV / reduced motion', () => {
  assert.ok(!/@media \((max|min)-width/.test(polish));
  const bare = polish.replace(/@media \(hover:hover\) and \(pointer:fine\)\{[^]*?\}\}/g, ''); assert.ok(!bare.includes(':hover'), 'no bare :hover');
  assert.ok(polish.includes('html.tv :is(') && CSS.includes('@media (prefers-reduced-motion:reduce){.lib .tile .cover.loading'));
  assert.ok(polish.includes('.cover .ap-mos{position:absolute;inset:0'), 'mosaic images are laid out 2x2, not stacked');
});

test('station fallback: the themed generated cover, numbers left out of the initials', async () => {
  const { stationGenName } = await imp('art.js');
  assert.equal(stationGenName('KEXP 90.3'), 'KEXP');
  assert.equal(stationGenName('BBC Radio 6 Music'), 'BBC Radio Music');
  assert.equal(stationGenName('101.1'), '101.1');
  assert.equal(stationGenName(''), 'Radio');
  assert.ok(src('radiostation.js').includes('station: r.name'));
});
