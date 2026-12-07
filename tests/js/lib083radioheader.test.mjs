// 0.8.3: Radio and Playlists use the same Library header as Local/Remote — the same
// .libsearch field, a chip row in the category slot, the sort + tiles/list row, and
// a count line where "1249 artists" sits. Radio chips = Any genre / Any country / + Add.
// Playlists chips = + New / Save queue / Import….
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { installDom } from './minidom.mjs';

const js = process.env.JS_DIR || new URL('../../src/WavWiz.Server/wwwroot/js', import.meta.url).pathname;
const css = readFileSync(new URL('../../src/WavWiz.Server/wwwroot/app.css', import.meta.url), 'utf8');
const lib = readFileSync(join(js, 'library.js'), 'utf8');
const radio = readFileSync(join(js, 'radiotab.js'), 'utf8');
const playlists = readFileSync(join(js, 'playlists.js'), 'utf8');
const imp = f => import(pathToFileURL(join(js, f)).href + '?t=' + Date.now());
installDom();
globalThis.matchMedia ??= q => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
globalThis.getComputedStyle ??= () => ({ overflowY: 'visible', zoom: 1, getPropertyValue: () => '' });
globalThis.CustomEvent ??= class { constructor(t, o) { this.type = t; this.detail = o?.detail; } };

test('Radio uses the same Library search field as Local (not a second bar); only Inputs hide it', () => {
  assert.match(lib, /const searchField = h\('form', \{ class: 'field libsearch'/);
  assert.match(lib, /searchField\.hidden = st\.source === 'inputs'/);
  assert.doesNotMatch(lib, /searchField\.hidden = \(phone && hideCats\)/);
  assert.match(lib, /export const searchPlaceholder = source => source === 'radio' \? 'Search stations…'/);
  assert.doesNotMatch(radio, /class: 'field libsearch'/);
  assert.doesNotMatch(radio, /placeholder: 'Search (my )?stations/);
  assert.doesNotMatch(radio, /class: 'radsearch'/);
});

test('Radio chip row is Any genre, Any country and + Add, in the Local category slot', () => {
  assert.match(lib, /extras\.radio\?\.chips/);
  assert.match(radio, /class: 'tabs librad-chips'/);
  assert.match(radio, /'aria-label': 'Genre'/);
  assert.match(radio, /'aria-label': 'Country'/);
  assert.match(radio, /'\+ Add'/);
  assert.match(radio, /Stream URL or podcast RSS/);
  assert.match(css, /\.lib \.libhead \.librad-chips,/);
  assert.match(css, /libpl-chips\{display:flex;flex-wrap:nowrap/);
  assert.match(css, /\.view \.phone-library \.libhead \.librad-chip/); assert.match(css, /min-height:44px/);
  assert.doesNotMatch(radio, /data-radadd/);
});

test('tiles/list and sort stay on the Radio and Playlists tools row, including on a phone and while filtering', () => {
  assert.match(lib, /if \(st\.source === 'inputs'\) \{ tools\.replaceChildren\(\); return; \}/);
  assert.doesNotMatch(lib, /phone && st\.source === 'playlists'/);
  assert.match(lib, /if \(st\.q && st\.source !== 'radio' && st\.source !== 'playlists'\) return null/);
  assert.match(lib, /if \(k === 'radio'\) setRadioView\(gridOn\('radio'\) \? 'grid' : 'list'\)/);
});

test('the count line shows “My stations · 37” or “N saved · M more”; large headings are gone', () => {
  assert.match(lib, /function pageCountLabel\(/);
  assert.match(lib, /My stations · \$\{st\.count\}/);
  assert.match(lib, /\$\{c\.shown\} saved · \$\{c\.more\} more/);
  assert.match(radio, /counts: \(\) => lastCounts/);
  assert.doesNotMatch(radio, /radsaved-h/);
  assert.match(playlists, /counts: \(\) => openId \? null : lastCounts/);
  assert.doesNotMatch(playlists, /h\('h2', null, 'Playlists'\)/);
  assert.match(playlists, /chips: \(\) => chips/);
  assert.match(playlists, /'\+ New'/);
  assert.match(playlists, /Save queue/);
  assert.match(playlists, /Import…/);
  assert.match(playlists, /drag them onto the Playlists tab/);
  assert.match(playlists, /⋯ menu or long-press/);
});

test('looksLikeHttpUrl / looksLikePodcastRss / stationNameFromUrl', async () => {
  const { looksLikeHttpUrl, looksLikePodcastRss, stationNameFromUrl } = await imp('radiotab.js');
  assert.equal(looksLikeHttpUrl('https://example.com/stream'), true);
  assert.equal(looksLikeHttpUrl('jazz'), false);
  assert.equal(looksLikeHttpUrl('https://example.com/x and words'), false);
  assert.equal(looksLikePodcastRss('https://feeds.example.com/podcast.rss'), true);
  assert.equal(looksLikePodcastRss('https://example.com/feed/'), true);
  assert.equal(looksLikePodcastRss('https://example.com/stream'), false);
  assert.equal(stationNameFromUrl('https://www.kexp.org/live'), 'kexp.org');
});

test('PC Playlists tab spring-loads after 500 ms while a Library drag hovers it', () => {
  assert.match(lib, /const SPRING_MS = 500/);
  assert.match(lib, /function springToPlaylists\(/);
  assert.match(lib, /springPark\.append\(row\)/);
  assert.match(lib, /payload\?\.lib/);
  assert.match(lib, /data-src=playlists/);
  assert.match(css, /\.libsrc-tabs \[data-src=playlists\]\.lib-spring/);
});
