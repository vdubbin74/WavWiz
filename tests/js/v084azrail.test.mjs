// 0.8.4 (Trevor): the A–Z rail shows on every name-sorted Library list, Local and Remote, artists and albums (no 20 / 40 item threshold),
// and a re-sort no longer hides the rail before the new list is ready (the tiles grew, then shrank when the rail came back).
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
const root = new URL('../../src/WavWiz.Server/wwwroot/', import.meta.url);
const js = readFileSync((process.env.JS_DIR ? process.env.JS_DIR.replace(/\/?$/, '/') : new URL('js/', root).pathname) + 'library.js', 'utf8');
const css = readFileSync(new URL('app.css', root), 'utf8');

test('Local lists: the A–Z rail has no item-count threshold', () => {
  assert.match(js, /if \(isLetterSort\(kind, key\) && sorted\.length > 0\)/);
  assert.doesNotMatch(js, /expanded \? 20 : 40/);
});
test('Remote lists: same rule as Local', () => {
  assert.match(js, /if \(lk && sorted\.length > 0\)/);
});
test('draw() does not hide the rail before the new list commits', () => {
  const line = js.split('\n').find(l => l.includes('const my = ++drawing; loading = true;'));
  assert.ok(line);
  assert.doesNotMatch(line, /strip\.hidden = true/);
  assert.match(js, /if \(stripPlan\) \{ strip\._azIdx = stripPlan; paintAz\(stripPlan\); strip\.hidden = false; \}\s*\n\s*else \{ strip\._azIdx = null; strip\.hidden = true;/);
});
test('a hidden A–Z rail keeps its place (visibility, not display:none); Radio / Playlists / Inputs still drop it', () => {
  assert.match(css, /\.libscroll>\.azstrip\[hidden\]\{display:flex;visibility:hidden;pointer-events:none\}/);
  assert.match(css, /\.lib\.extratab \.libscroll>\.azstrip\[hidden\]\{display:none\}/);
});

// 0.8.4 follow-up (Trevor): Library Home has no A-Z rail, so only Home stops reserving the rail's space; the rail-bearing lists keep it.
test('follow-up: only Library Home drops the hidden rail reservation; other lists still keep it', () => {
  assert.match(css, /\.libscroll>\.azstrip\[hidden\]\{display:flex;visibility:hidden;pointer-events:none\}/);
  assert.match(css, /\.libscroll>\.libcontent\.pm-homeview\+\.azstrip\[hidden\]\{display:none\}/);
  assert.match(js, /content\.classList\.toggle\('pm-homeview', !!content\.querySelector\('\.pm-home'\)\)/);
});
