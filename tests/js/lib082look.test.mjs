// 0.8.2 library look (approved mockups Dec 6 2026): Home shelves (first tab, default landing), album hero with the cover tint + quality badge,
// artist page (photo / name card, top songs, bio credit, albums newest first), bigger album tiles, skeletons + fade. Pure helpers + wiring + the
// real Library view on the tiny DOM.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { installDom, ev } from './minidom.mjs';

const js = process.env.JS_DIR || new URL('../../src/WavWiz.Server/wwwroot/js', import.meta.url).pathname;
const src = f => readFileSync(join(js, f), 'utf8');
const css = () => readFileSync(join(js, '..', 'app.css'), 'utf8');
const imp = f => import(pathToFileURL(join(js, f)).href);

test('quality badge: lossless bit depth / rate, lossy bitrate, mixed, hi-res flag', async () => {
  const { qualityOf, tileLine, khz } = await imp('libquality.js');
  assert.deepEqual(qualityOf({ fmt: 'FLAC', bits: 24, rate: 96000 }), { fmt: 'FLAC', detail: '24-bit / 96 kHz', lossless: true, hires: true });
  assert.deepEqual(qualityOf({ fmt: 'FLAC', bits: 16, rate: 44100 }), { fmt: 'FLAC', detail: '16-bit / 44.1 kHz', lossless: true, hires: false });
  assert.equal(qualityOf({ fmt: 'MP3', kbps: 320 }).detail, '320 kbps');
  assert.equal(qualityOf({ fmt: 'MP3', mixed: true }).fmt, 'MIXED');
  assert.equal(qualityOf({}), null);
  assert.equal(khz(48000), '48 kHz'); assert.equal(khz(0), '');
  assert.equal(tileLine({ year: 2024, fmt: 'FLAC', bits: 24 }), '2024 · FLAC 24-bit');
  assert.equal(tileLine({ year: 2019, fmt: 'AAC' }), '2019 · AAC');
  assert.equal(tileLine({ fmt: 'FLAC', bits: 16 }), 'FLAC');
});
test('artist quality, "ago" wording, totals', async () => {
  const { artistQuality, playedLabel, addedLabel, lastPlayedLabel, fmtTotal, agoText } = await imp('libquality.js');
  assert.equal(artistQuality([{ fmt: 'FLAC', tracks: 10, bits: 24, rate: 96000 }]).detail, '24-bit / 96 kHz');
  assert.equal(artistQuality([{ fmt: 'FLAC', tracks: 8 }, { fmt: 'MP3', tracks: 2 }]).detail, 'mostly lossless');
  assert.equal(artistQuality([{ fmt: 'MP3', tracks: 8, kbps: 320 }]).detail, '320 kbps');
  assert.equal(artistQuality([{ fmt: 'MP3', tracks: 8 }, { fmt: 'AAC', tracks: 5 }]).detail, 'mixed formats');
  assert.equal(artistQuality([]), null);
  const now = Date.parse('2026-12-06T18:00:00Z'), day = 86400000;
  assert.equal(playedLabel(new Date(now - 2 * 3600000).toISOString(), now), 'Played 2 h ago');
  assert.equal(playedLabel(new Date(now - 30 * 3600000).toISOString(), now), 'Played yesterday');
  assert.equal(agoText(now - 9 * day, now), 'last week');
  assert.equal(addedLabel(new Date(now - 60000).toISOString(), now), 'Added today');
  assert.equal(lastPlayedLabel(null, now), 'Never played');
  assert.equal(lastPlayedLabel(new Date(now - 400 * day).toISOString(), now), 'Last played 1 year ago');
  assert.equal(fmtTotal(2520000), '42 min'); assert.equal(fmtTotal(20460000), '5 h 41 min');
});
test('cover tint favors colorful pixels and lifts dark covers; empty -> null', async () => {
  const { tintOf } = await imp('libquality.js');
  const px = []; for (let i = 0; i < 50; i++) px.push(20, 20, 20, 255); for (let i = 0; i < 10; i++) px.push(220, 40, 60, 255);
  const [r, g, b] = tintOf(px).split(' ').map(Number); assert.ok(r > 150 && r > g * 2 && r > b * 2, 'red wins over the dark grey');
  const dark = []; for (let i = 0; i < 20; i++) dark.push(40, 10, 60, 255); assert.ok(Math.max(...tintOf(dark).split(' ').map(Number)) >= 149, 'lifted');
  const two = []; for (let i = 0; i < 30; i++) two.push(230, 90, 20, 255); for (let i = 0; i < 20; i++) two.push(20, 200, 190, 255);
  const [r2, g2, b2] = tintOf(two).split(' ').map(Number); assert.ok(r2 > 200 && b2 < 60, 'orange + teal cover: orange (the bigger part), not grey ' + [r2, g2, b2]);
  assert.equal(tintOf([0, 0, 0, 0]), null);
});
test('wiring: Home is the first local tab and the default landing; Remote has no Home; artist rows open the artist page', async () => {
  const lib = src('library.js');
  const { libTabs } = await imp('library.js');
  for (const ex of [true, false]) { assert.equal(libTabs(ex, 'local').main[0], 'home'); assert.ok(!libTabs(ex, 'remote').main.includes('home')); }
  assert.match(lib, /\(compact \? S\.libTabC : S\.libTab\) \|\| 'home'/);
  assert.match(lib, /wavwiz\.libHome082\./, 'lands on Home once after the update');
  assert.match(lib, /home: async \(\) => \{ st\.kind = null; return homePage\(pctx\); \}/);
  assert.equal((lib.match(/onclick: \(\) => openArtist\(a\.name\)/g) || []).length, 2, 'artist row + tile');
  assert.match(lib, /premium: true, load: \(\) => tracksPage\(al\)/);
  assert.match(lib, /stationBtn\(S, \{ artist: al\.artist, album: al\.album \}\)/);
  assert.match(lib, /loadingNode\(top, searching\)/, 'skeletons, not "Loading…", for library pages');
  assert.match(lib, /content\.classList\.add\('pm-in'\)/);
  assert.doesNotMatch(lib + src('libpremium.js') + src('libquality.js'), /0\.9\.0/);
});
test('premium module: station seeds the server endpoint, bio credit links out, artist photo falls back to a name card', () => {
  const p = src('libpremium.js');
  assert.match(p, /api\('\/stream\/station', \{ method: 'POST', body: seed \}\)/);
  assert.match(p, /Keep playing is now set to Similar music/);
  assert.match(p, /Bio from Wikipedia \(CC BY-SA\)/);
  assert.match(p, /target: '_blank', rel: 'noopener noreferrer'/);
  assert.match(p, /ban\.classList\.add\('nophoto'\)/);
  assert.match(p, /window\.addEventListener\('wavwiz:art', onArt\)/, 'a bio found later shows up live');
  assert.match(p, /LOOK_KEY = 'wavwiz\.coverLook\.v1', LOOK_MAX = 240/, 'tint + backdrop cached (bounded)');
  assert.match(p, /width = c\.height = 24/, 'tiny canvas pass');
});
test('CSS: theme variables only, phone tweaks on html.handset, hover gated, TV / noblur skip the blur, narrow by container', () => {
  const c = css(), a = c.indexOf('/* ===== 0.8.2 library look'), b = c.indexOf('/* 0.8.1 render 1A: Lacquer');
  assert.ok(a > 0 && b > a, 'the block sits before Lacquer and the shared buttons'); const blk = c.slice(a, b);
  assert.doesNotMatch(blk, /@media \((max|min)-width/);
  assert.match(blk, /@container pm \(max-width:560px\)/);
  assert.match(blk, /html\.handset \.pm-play\{opacity:1/);
  assert.match(blk, /html\.noblur \.pm-hero \.bd,html\.tv \.pm-hero \.bd\{filter:none\}/);
  assert.match(blk, /html\.tv \.libcontent\.pm-in/);
  assert.match(blk, /\.pm-acts \.pm-station \.lb\{display:none\}/, 'phone: Start station icon-only so the buttons fit one row');
  for (const m of blk.matchAll(/^[^@\n{]*:hover[^{]*\{/gm)) assert.fail('ungated hover: ' + m[0]);
  assert.match(c, /@media \(min-width:1101px\)\{\n  \.desk\.libexpanded \.libpanel \.lib\[data-tiles=large\] :is\(\.tg-albums,\.tg-recent,\.tg-favorites,\.tg-playlists\)\{grid-template-columns:repeat\(auto-fill,minmax\(176px,1fr\)\)!important/);
});

// ---- the real Library view on the tiny DOM
const doc = installDom(); doc.defaultView = globalThis;
globalThis.matchMedia ??= q => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
globalThis.getComputedStyle ??= () => ({ overflowY: 'visible', getPropertyValue: () => '' });
globalThis.requestAnimationFrame ??= f => setTimeout(f, 0);
globalThis.cancelAnimationFrame ??= t => clearTimeout(t);
globalThis.CSS ??= { escape: s => String(s).replace(/[^a-zA-Z0-9_-]/g, c => '\\' + c) };
globalThis.CustomEvent ??= class { constructor(t, o) { this.type = t; this.detail = o?.detail; } };
globalThis.IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} };
const wait = ms => new Promise(r => setTimeout(r, ms));
const AL = (album, artist, extra = {}) => ({ album, artist, year: 2024, tracks: 10, artTrackId: 1, fmt: 'FLAC', bits: 24, rate: 96000, addedAt: new Date().toISOString(), ...extra });
const calls = [];
globalThis.fetch = async (url, init = {}) => {
  const u = String(url).replace('/api/v1', ''); calls.push((init.method || 'GET') + ' ' + u + (init.body ? ' ' + init.body : ''));
  let body = '[]';
  if (u.startsWith('/library/home')) body = JSON.stringify({ jump: [{ album: AL('Night Circuits', 'Glass Harbor Signal'), lastPlayed: new Date(Date.now() - 7200000).toISOString(), plays: 5 }],
    recent: [{ album: AL('Static Bloom', 'Quill & Compass'), lastPlayed: null, plays: 0 }, { album: AL('Wide Mirror', 'Alderwick', { fmt: 'MP3', bits: null, rate: 44100, kbps: 320 }), lastPlayed: null, plays: 0 }], rediscover: [], hasRatings: false, hasPlays: true });
  else if (u.startsWith('/smart')) body = JSON.stringify([{ id: 3, name: 'Late night', rules: {}, count: 42 }]);
  else if (u.startsWith('/library/tracks')) body = JSON.stringify([{ id: 11, title: 'Copper Tide', artist: 'Glass Harbor Signal', album: 'Night Circuits', durationMs: 275000, trackNo: 1 }, { id: 12, title: 'Low Orbit Garden', artist: 'Glass Harbor Signal', album: 'Night Circuits', durationMs: 226000, trackNo: 2 }]);
  else if (u.startsWith('/stream/station')) body = JSON.stringify({ ok: true, queued: 12, keepWas: 'off', keep: 'similar' });
  else if (u.startsWith('/favorites')) body = JSON.stringify({ albums: [], tracks: [] });
  return { ok: true, status: 200, json: async () => JSON.parse(body), text: async () => body };
};
const click = el => el.dispatchEvent(ev('click', { target: el }));

test('Home opens first with the shelves; a card opens the album hero; Start station posts the album seed', async () => {
  const { libraryView } = await imp('library.js');
  const S = { auth: { role: 'admin' }, now: null, zones: [], libTab: null, libTabC: null };
  const v = libraryView(S, {}); v.el.getClientRects = () => [{ width: 900, height: 700 }]; doc.body.append(v.el); await v.reload(); await wait(40);
  assert.equal(v.tab, 'home');
  const txt = v.el.querySelector('.libcontent').textContent;
  for (const t of ['Jump back in', 'Recently added', 'Rediscover', 'Your smart playlists', 'Night Circuits', 'Played 2 h ago', 'Added today', 'HI-RES', '42 songs']) assert.ok(txt.includes(t), t);
  assert.ok(txt.includes('Rate songs 4★ or 5★'), 'Rediscover empty state explains how to fill it');
  assert.ok(v.el.className.includes('pm-page'), 'tools + crumbs step aside on Home');
  const card = [...v.el.querySelectorAll('.pm-card')].find(c => c.textContent.includes('Night Circuits')); click(card); await wait(40);
  const page = v.el.querySelector('.pm-albpage'); assert.ok(page, 'album hero page');
  const ht = page.textContent;
  for (const t of ['ALBUM', 'Night Circuits', 'Glass Harbor Signal', '2024', '2 songs, 8 min', 'FLAC', '24-bit / 96 kHz', 'Play', 'Start station', 'Copper Tide', 'RATING']) assert.ok(ht.includes(t), t);
  click(page.querySelector('.pm-station')); await wait(30);
  assert.ok(calls.some(c => c.startsWith('POST /stream/station') && c.includes('"album":"Night Circuits"')), 'station seeded from the album');
});
