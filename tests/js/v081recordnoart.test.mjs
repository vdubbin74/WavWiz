// 0.8.1 t2730u / t2731u: the Record label with no album art shows initials + the artist on an arc + an off-center mark (under the cover
// layer, so real art hides them), and every record (mini, strips, full NP, phone) takes the picture that really loaded - the artist-photo
// fallback the Queue shows included.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { recInitials, recArcText } from '../../src/WavWiz.Server/wwwroot/js/npstyle.js';
const W = new URL('../../src/WavWiz.Server/wwwroot/', import.meta.url);
const rd = f => readFileSync(new URL(f, W), 'utf8');
const css = rd('app.css'), npart = rd('js/npart.js'), now = rd('js/now.js'), mini = rd('js/mini.js'), prev = rd('js/nppreview.js');

test('t2730u: initials - artist, else title, else a note; "The" skipped; 1-2 letters', () => {
  assert.equal(recInitials('Carl Cox', 'x'), 'CC');
  assert.equal(recInitials('Madonna', ''), 'M');
  assert.equal(recInitials('The Chemical Brothers', ''), 'CB');
  assert.equal(recInitials('', 'Night Drive'), 'ND');
  assert.equal(recInitials('', ''), '\u266A');
  assert.equal(recInitials('Ólafur Arnalds', ''), 'ÓA');
});

test('t2730u: the arc name is upper-case, cut at 26 characters, and long names are squeezed to fit', () => {
  assert.deepEqual(recArcText('Carl Cox'), { text: 'CARL COX', size: 10, fit: 0 });
  const l = recArcText('Kestrel Lane & The Long Night Orchestra');
  assert.ok(l.text.length <= 26 && l.text.endsWith('\u2026')); assert.ok(l.fit > 0 && l.fit <= 124);
});

test('t2730u: label markup + CSS - cover layer on top, accent label, contrasting ink, small records drop the arc', () => {
  assert.match(npart, /h\('div', \{ class: 'pr-plat' \}, recLabel\(\), h\('i', \{ class: 'pr-hole' \}\)\)/);
  assert.match(css, /\.pr-lbl::after\{content:'';position:absolute;inset:0;border-radius:50%;background:var\(--np-cover,none\) center\/cover\}/);
  assert.match(css, /\.pr-lsvg\{[^}]*fill:var\(--accent-ink,#fff\)\}/);
  assert.match(css, /\.pr-lbl\{[^}]*var\(--accent\);/);
  assert.match(css, /@container \(max-width:150px\)\{ \.pr-arc\{display:none\}/);
  assert.match(css, /\.pn-art-record \.pr-lbl\{animation:pnspin 1\.8s linear infinite paused\} \.pn-art-record\.playing \.pr-lbl\{animation-play-state:running\}/, 'spins with the record, freezes on pause');
  assert.match(css, /prefers-reduced-motion:reduce\)\{ \.pn-art-record\.playing \.pr-lbl\{animation:none\}/, 'reduced motion still stops it');
});

test('t2730u: every record surface gets the song text (now.js all five, mini player, Settings preview with fresh arc ids)', () => {
  assert.match(now, /for \(const r of \[pnArt, phoneArt, sArtB\.el, miniArtB\.el, barArtB\.el\]\) setRecordText\(r, ra, rt\);/);
  assert.match(mini, /setRecordText\(artBox\.el, it\?\.artist \|\| '', it\?\.title \|\| ''\);/);
  assert.match(prev, /reidRecords\(panel\);/); assert.match(prev, /setRecordText\(panel, S0\.artist, S0\.title\);/);
});

test('t2731u: records follow the picture that really loaded (artist-photo fallback, src swaps), not a one-time src copy', () => {
  assert.match(npart, /const setCover = node => \{ if \(!node\) return; coverBox\.replaceChildren\(node\); watchCover\(node, u =>/);
  assert.doesNotMatch(npart, /node\.querySelector\?\.\('img'\)\?\.src \|\| node\.src/);
  assert.match(npart, /node\.addEventListener\('load', ev => \{ if \(ev\.target\?\.tagName === 'IMG' && ev\.target\.naturalWidth > 0\)/);
  assert.match(now, /recCov\(phoneArt, phoneArt\); recCov\(pnCover, pnArt\);/, 'the full NP records watch their own cover box');
});
