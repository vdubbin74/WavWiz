// 0.8.1 HWMP-37 (t2793u, t2794u): an opened saved playlist is always a one-line song list,
// including in the narrow (collapsed) Library column and when the Tiles / grid toggle is on.
// The 0.6.9 wrap-anywhere rule was squeezing titles into a one-letter-per-line stack and the
// name field had no minimum width next to Rename / Play / Delete. Expanding the Library was
// already fine and is unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const www = process.env.WW_WWW || join(here, '../../src/WavWiz.Server/wwwroot');
const css = readFileSync(join(www, 'app.css'), 'utf8');
const pl = readFileSync(join(www, 'js/playlists.js'), 'utf8');
const lib = readFileSync(join(www, 'js/library.js'), 'utf8');

const v069 = css.slice(css.indexOf('/* ---- 0.6.9 Library'));
const hwmp = css.slice(css.indexOf('/* 0.8.1 HWMP-37'));

test('HWMP-37: drawOne wraps the opened playlist in .plpage and keeps a ul.list (never a tile grid)', () => {
  assert.match(pl, /class: 'plpage'/);
  assert.match(pl, /class: 'row wrap plhead'/);
  assert.match(pl, /class: 'grow plname'/);
  assert.match(pl, /h\('ul', \{ class: 'list'/);
  // 0.8.2: the playlist LIST may show tiles (Tiles view), an opened playlist never does
  const one = pl.slice(pl.indexOf('function drawOne'), pl.indexOf('function drawOne') + 6000); assert.ok(pl.includes('function drawOne'));
  assert.doesNotMatch(one.slice(0, one.indexOf('\n  }\n') > 0 ? one.indexOf('\n  }\n') : one.length), /tilegrid/);
  // Opening a playlist is internal to playlists.js; a Tiles pick only reloads this view.
  assert.match(lib, /if \(k === 'radio' \|\| k === 'playlists'\) v\.setFilter\?/);
  assert.match(pl, /reload: \(\) => \(openId \? drawOne\(openId\) : drawList\(\)\)/);
});

test('HWMP-37: playlist detail rows ellipsize on one line, even when Tiles / .libcontent.grid is on', () => {
  assert.match(hwmp, /\.lib \.plpage \.list \.item \.t \.t1\.ell,\s*\n\.lib \.plpage \.list \.item \.t \.t2\.ell\{white-space:nowrap;overflow:hidden;text-overflow:ellipsis/);
  assert.match(hwmp, /overflow-wrap:normal;word-break:normal/);
  assert.match(hwmp, /\.lib \.plpage \.list\{display:block;width:100%/);
  assert.match(hwmp, /\.lib \.plpage \.list \.item\{display:flex;flex-wrap:nowrap/);
  assert.match(hwmp, /\.libcontent\.grid \.plpage \.list/);
  // The override comes after the 0.6.9 wrap-anywhere rule (and the album-page exception it already had).
  const wrapAt = v069.indexOf('.lib .list .item .t .t1.ell');
  const plAt = css.indexOf('.lib .plpage .list .item .t .t1.ell');
  const albAt = v069.indexOf('.lib .albpage .list .item .t .t1.ell');
  assert.ok(wrapAt >= 0 && albAt > wrapAt && plAt > css.indexOf('.lib .albpage .list .item .t .t1.ell'), 'playlist row rule follows the wrap-anywhere rule');
});

test('HWMP-37: the name field has a usable min-width and the action buttons wrap; narrow column tightens rows', () => {
  assert.match(hwmp, /\.lib \.plpage \.plname\{flex:1 1 12em;min-width:min\(100%,12em\)\}/);
  assert.match(hwmp, /\.lib \.plpage \.plhead\{flex-wrap:wrap/);
  assert.match(hwmp, /\.lib\.compact \.plpage \.plname,\s*\n\.libpanel \.lib:not\(\.expanded\) \.plpage \.plname\{flex:1 1 100%/);
  assert.match(hwmp, /\.lib\.compact \.plpage \.list \.item \.dur,\s*\n\.libpanel \.lib:not\(\.expanded\) \.plpage \.list \.item \.dur\{display:none\}/);
  assert.match(hwmp, /\.view \.phone-library \.libextra \.plpage \.list \.item\{flex-wrap:nowrap\}/);
  // The 0.6.9 wrap-anywhere contract for tiles / category rows is left in place.
  assert.match(v069, /\.lib \.tile \.t1\.ell[^{]*\{\s*white-space:normal;overflow:visible;text-overflow:clip;overflow-wrap:anywhere/);
});
