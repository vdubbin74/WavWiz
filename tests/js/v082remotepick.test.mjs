// 0.8.2: Remote tab = ONE library dropdown on the results-count line (no per-library header rows), "All remote libraries" with 2+, saved in the rsid pref.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
const www = process.env.WW_WWW || join(here, '../../src/WavWiz.Server/wwwroot');
const lib = readFileSync(join(www, 'js/library.js'), 'utf8'), css = readFileSync(join(www, 'app.css'), 'utf8');
const fn = (s, head) => { const i = s.indexOf(head); assert.ok(i >= 0, head + ' missing'); let d = 0, j = s.indexOf('{', i); const a = j; for (; j < s.length; j++) { if (s[j] === '{') d++; else if (s[j] === '}' && --d === 0) break; } return s.slice(a, j + 1); };

test('no per-library header row on a Remote page; an offline library says so in one line', () => {
  const page = fn(lib, 'async function remoteServerPage');
  assert.doesNotMatch(page, /const head = /);
  assert.doesNotMatch(page, /Remote library'\)/);
  assert.match(page, /sv\.label}: \$\{e\.message\} Your local library is not affected/);
});

test('one dropdown: each library by name + "All remote libraries" for 2+, one library = a label, saved in rsid', () => {
  const pick = fn(lib, 'function rsPick()');
  assert.match(pick, /st\.source !== 'remote' \|\| !RS\.length \|\| st\.stack\.length/);
  assert.match(pick, /many = RS\.length >= 2/);
  assert.match(pick, /\[RS_ALL, 'All remote libraries'\], \.\.\.RS\.map/);
  assert.match(pick, /libsrvone/);
  assert.match(pick, /saveRsid\(\)/);
  assert.match(lib, /const RS_ALL = 'all'/);
  assert.match(lib, /st\.rsid === RS_ALL && RS\.length >= 2\) \{ saveRsid\(\); return remoteAllPage\(\)/);
});

test('the dropdown sits on the count line (side panel / phone) or right of the count in the tools row (expanded) - never its own row', () => {
  assert.match(fn(lib, 'function paintCount'), /countEl\.classList\.toggle\('withrs'/);
  assert.match(lib, /if \(expanded\) kids\.push\(rsPick\(\)\)/);
  assert.doesNotMatch(fn(lib, 'function drawTools').slice(0, 700), /Remote server/);
  assert.match(css, /\.libcount\.withrs\{display:flex;[^}]*justify-content:space-between/);
});

test('All remote libraries: rows keep their own server id (play / menus / drag / open), name in the tooltip, songs stay per library', () => {
  for (const m of ['ralbumRow', 'rartistRow', 'ralbumTile', 'rartistTile']) assert.match(lib, new RegExp(`const ${m} = sid0 => \\w+ => \\{ const sid = sid0 \\?\\? \\w+\\._sid`), m);
  const all = fn(lib, 'async function remoteAllPage');
  assert.match(all, /_sid: RS\[i\]\.id, _lab: RS\[i\]\.label/);
  assert.match(all, /Promise\.allSettled/);
  assert.match(fn(lib, 'function rlist'), /li\.title = `\$\{art \? x\.name : x\.album\} - \$\{x\._lab\}`/);
  const find = fn(lib, 'async function remoteFindAll');
  assert.match(find, /Songs - \$\{sv\.label\}/);
  assert.match(lib, /if \(sid === RS_ALL\) return remoteFindAll\(q\)/);
});
