// 0.8.2: song rows in a skinny Library (side panel at 200-300 % scaling, half-snapped window) stack instead of crushing the title.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
const www = process.env.WW_WWW || join(here, '../../src/WavWiz.Server/wwwroot');
const rd = f => readFileSync(join(www, f), 'utf8');
const css = () => rd('app.css');
const block = (c, head) => { const i = c.lastIndexOf(head); assert.ok(i >= 0, head + ' missing'); let d = 0, j = c.indexOf('{', i); const s = j; for (; j < c.length; j++) { if (c[j] === '{') d++; else if (c[j] === '}' && --d === 0) break; } return c.slice(s, j + 1); };

test('local and remote song rows carry the songrow marker (search, album page, folders, favorites share one row maker)', () => {
  const lib = rd('js/library.js');
  assert.match(lib, /const el = h\('li', \{ class: 'item songrow' \+ \(on \? ' playing' : ''\)/, 'songRow (search results, album page, folder songs, favorites)');
  assert.match(lib, /rsongDrag\(h\('li', \{ class: 'item songrow'/, 'remote library song rows');
});

test('css: the song list is its own size container and rows stack below 300px of list width', () => {
  const c = css();
  assert.match(c, /\.list:has\(>\.item\.songrow\)\{container:songs \/ inline-size\}/);
  const b = block(c, '@container songs (max-width:300px)');
  assert.match(b, /\.songrow\{display:grid;grid-template-columns:22px auto auto auto minmax\(0,1fr\) auto/);
  assert.match(b, /\.songrow>\.t\{grid-column:2 \/ 6;grid-row:1/, 'title + artist take the full width of the first line');
  assert.match(b, /white-space:nowrap;overflow:hidden;text-overflow:ellipsis;overflow-wrap:normal;word-break:normal/, 'ellipsis, never one letter per line');
  for (const k of ['heart', 'lb-chip', 'dur']) assert.match(b, new RegExp('\\.songrow>\\.' + k + '\\{grid-column:\\d;grid-row:2'), k + ' sits on the second line');
  assert.match(b, /\.songrow>\.more\{grid-column:6;grid-row:1 \/ span 2/);
});

test('css: phones (html.handset) and wide desktop rows are not touched; every compact rule is gated', () => {
  const c = css();
  const b = block(c, '@container songs (max-width:300px)');
  const rules = b.slice(1, -1).split('\n').map(s => s.trim()).filter(Boolean);
  assert.ok(rules.length >= 7);
  for (const r of rules) assert.match(r, /^html:not\(\.handset\) \.lib /, r.slice(0, 60));
  assert.match(c, /@container pm \(max-width:300px\)\{html:not\(\.handset\) \.pm-albpage \.pm-th\{display:none\}\}/, 'the one-line column header goes with the one-line rows');
  assert.match(c, /@container sr \(max-width:240px\)\{html:not\(\.handset\) \.sr-top\{/, 'Top result card in the skinniest panel');
  assert.doesNotMatch(b, /@media/, 'container width only, not the window width');
});
