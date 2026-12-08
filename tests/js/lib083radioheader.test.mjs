// 0.8.3: Radio and Playlists use the same Library header as Local/Remote — the same
// .libsearch field, a chip row in the category slot, the sort + tiles/list row, and
// a count line where "1249 artists" sits. Radio chips = Any genre / Any country / + Add.
// Playlists chips = Playlists / Smart category chips plus a + New ▾ menu.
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
  assert.match(lib, /export const searchPlaceholder = \(source, plKind\) => source === 'radio' \? 'Search stations…'/);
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
  assert.match(css, /:where\([^)]*\.librad-chip[^)]*\):where\(:not\(\.dtag,\.tag,\.chip,\.rtag\)\)\{border-radius:var\(--btn-r\)!important\}/);
  const chipRule = css.match(/\.lib \.libhead \.librad-chip,\.lib \.libhead \.libpl-chips \.librad-chip\{[^}]+\}/)[0];
  assert.doesNotMatch(chipRule, /border-radius:\s*3px/, 'PC Radio/Playlists chips must not hardcode a 3px corner');
  assert.doesNotMatch(chipRule, /font-size:13px/, 'do not force 13px; Local chips inherit 15px via .lib button');
  assert.match(css, /\.lib \.libhead \.librad-chip\.wwdd\{[^}]*font:inherit/);
  const phoneRule = css.match(/\.view \.phone-library \.libhead \.librad-chip,\.view \.phone-library \.libhead \.librad-chip\.wwdd,[^{]+\{[^}]+\}/)[0];
  assert.match(phoneRule, /border-radius:999px/);
  assert.match(phoneRule, /padding:8px 12px/);
  assert.match(phoneRule, /min-height:44px/);
  assert.doesNotMatch(radio, /data-radadd/);
});

test('Radio + Add stays on the row in a tight panel: genre/country share leftover width; + Add does not shrink; one row', () => {
  // Cleanest fix: shrink the two dropdowns (they already ellipsis) and keep + Add at its natural size.
  // Hidden sideways scroll had no affordance, so + Add vanished at the default 1280 CSS-px panel (~269px).
  assert.match(css, /\.lib \.libhead \.librad-chip\.wwdd\{[^}]*flex:0 1 auto;min-width:66px/);   // 0.8.3 render fix: PC chips are content-sized (like Local's), shrink with an ellipsis only when the panel is tight
  assert.match(css, /\.view \.phone-library \.libhead \.librad-chips\{flex:1 1 100%;min-width:0\}/);   // phone: the row takes the page width, genre / country share what + Add leaves
  assert.match(css, /\.lib \.libhead \.librad-add\{flex:0 0 auto\}/);
  assert.match(css, /\.view \.lib \.libhead \.librad-chips \.librad-chip\.wwdd\{flex:1 1 0/);  // beats the 760px .tabs .wwdd{flex:none}
  assert.match(css, /\.view \.phone-library \.libhead \.librad-chips \.librad-chip\.wwdd\.wwsel\{flex:1 1 0/);
  assert.match(css, /libpl-chips\{display:flex;flex-wrap:nowrap/);
  const chips = css.match(/\.lib \.libhead \.librad-chips,\.lib \.libhead \.libpl-chips\{[^}]+\}/)[0];
  assert.match(chips, /flex-wrap:nowrap/);
  assert.doesNotMatch(css, /\.lib \.libhead \.librad-chips[^}]*min-height:[3-9][0-9]px/);
});

test('tiles/list and sort stay on the Radio and Playlists tools row, including on a phone and while filtering', () => {
  assert.match(lib, /if \(st\.source === 'inputs'\) \{ tools\.replaceChildren\(\); return; \}/);
  assert.doesNotMatch(lib, /phone && st\.source === 'playlists'/);
  assert.match(lib, /if \(st\.q && st\.source !== 'radio' && st\.source !== 'playlists'\) return null/);
  assert.match(lib, /if \(k === 'radio'\) setRadioView\(gridOn\('radio'\) \? 'grid' : 'list'\)/);
  assert.match(lib, /if \(k === 'playlists'\) v\.setView\?\.\(gridOn\('playlists'\) \? 'grid' : 'list'\)/);
});

test('0.8.3 amend: the count line shows “37 Stations” / “1 Station” (Title Case), not “My stations · 37”; large headings are gone', () => {
  assert.match(lib, /function pageCountLabel\(/);
  assert.doesNotMatch(lib, /My stations · \$\{/);
  assert.match(lib, /plural\(c\.all, 'station'\)/);
  assert.match(lib, /plural\(c\.shown, 'saved station'\)/);
  assert.match(radio, /counts: \(\) => lastCounts/);
  assert.doesNotMatch(radio, /radsaved-h/);
  assert.match(playlists, /counts: \(\) => openId \? null : lastCounts/);
  assert.doesNotMatch(playlists, /h\('h2', null, 'Playlists'\)/);
  assert.match(playlists, /chips: \(\) => chips\(\)/);
  assert.match(playlists, /'\+ New ▾'/);
  assert.match(playlists, /'data-plkind': k/);
  assert.match(playlists, /tab\('playlists', 'Playlists'\)/);
  assert.match(playlists, /tab\('smart', 'Smart'\)/);
  assert.match(playlists, /Save queue/);
  assert.match(playlists, /Import…/);
  assert.doesNotMatch(playlists, /class: 'librad-chip libpl-save'/);
  assert.doesNotMatch(playlists, /class: 'librad-chip libpl-import/);
  assert.doesNotMatch(playlists, /smartSection/);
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
