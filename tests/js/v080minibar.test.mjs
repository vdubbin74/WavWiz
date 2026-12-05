// 0.8.0: phone / phonelook Now Playing banner — art fills the left side; title, artist
// and on-zone stay in one text column. Desktop .mp is unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(new URL('../../src/WavWiz.Server/wwwroot', import.meta.url).pathname);
const css = fs.readFileSync(path.join(root, 'app.css'), 'utf8');
const now = fs.readFileSync(path.join(root, 'js/now.js'), 'utf8');
const i = css.lastIndexOf('/* 0.8.0 phone mini bar');
assert.ok(i > 0, 'phone mini bar block present');
const noHover = s => s.replace(/@media \(hover:hover\) and \(pointer:fine\)\{[^{}]*\{[^{}]*\}\}/g, '');   // 0.8.1 (t2776u): hover-only rules sit in a media query; the checks are about the rest
const block = noHover(css.slice(i));
const media = block.match(/@media[^{]+/g) || [];

test('phone mini bar block uses html.handset / html.phonelook and has no width media query', () => {
  assert.equal(media.length, 0);
  assert.match(block, /html\.handset #app>\.mini,html\.phonelook #app>\.mini\{/);
  assert.doesNotMatch(block, /@media\s*\(/);
});

test('mini-bar markup: art is a sibling of the open button and the zone picker is not inside a button', () => {
  assert.match(now, /class: 'mini-art'/);
  assert.match(now, /miniCover, miniOpen, h\('div', \{ class: 'mini-zone' \}, zoneLink\('zl-phone'\)\), miniPlay\)/);
  assert.match(now, /class: 'mini-open'[\s\S]*?h\('div', \{ class: 'grow' \}, miniT, miniS\)\)/);
  assert.doesNotMatch(now, /mini-open'[\s\S]{0,200}miniCover, h\('div', \{ class: 'grow'/);
  // play button and zone picker still stop the section's open-Now-Playing click
  assert.match(now, /class: 'tbtn play mini-play'[\s\S]*?stopPropagation/);
  assert.match(now, /zoneLink\('zl-phone'\)/);
});

test('art fills the left side at nearly full height with a 6px inset and its own corners; on-zone is in the text column with ellipsis', () => {
  assert.match(block, /#app>\.mini>\.mini-art[\s\S]*?grid-row:1\/-1/);
  assert.match(block, /#app>\.mini>\.mini-art\{[^}]*padding:6px 0 6px 6px;box-sizing:border-box/);
  assert.match(block, /#app>\.mini \.npa-box\{[^}]*height:100%;width:auto;aspect-ratio:1\/1[^}]*border-radius:8px/);
  assert.doesNotMatch(block, /border-radius:11px 0 0 11px/);
  assert.match(block, /#app>\.mini \.npa-box\.pn-art-cassette\{[^}]*aspect-ratio:1\.52\/1/);
  assert.match(block, /#app>\.mini>\.mini-open\{[^}]*grid-column:2;grid-row:1/);
  assert.match(block, /#app>\.mini>\.mini-zone\{[^}]*grid-column:2;grid-row:2[^}]*padding:0 0 8px/);
  assert.doesNotMatch(block, /padding-left:54px/);
  assert.match(block, /#app>\.mini \.zl-phone\{[^}]*text-overflow:ellipsis;white-space:nowrap/);
});

test('play button stays 44px; desktop mini player size rules are not in this block', () => {
  assert.match(block, /#app>\.mini>\.mini-play\{[^}]*width:44px;height:44px;min-width:44px;min-height:44px/);
  assert.doesNotMatch(block, /\.mp /);
  assert.doesNotMatch(block, /\.mp-artbox/);
  assert.match(css, /\.mp \.mp-artbox\{--npa:56px/);
  assert.match(css, /body\.minibody \.mp:not\(\.slim\) \.mp-artbox\{--npa:44px/);
});
