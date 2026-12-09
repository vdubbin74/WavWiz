// 0.8.4 (Trevor): Library Home cards follow Settings > Library > Tile size and match the grid column width of the other tabs
// (PC side panel 3 / 4 columns, phone 2 / 3); the expanded Library keeps its 132 / 112 fixed tiles.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
const css = readFileSync(new URL('../../src/WavWiz.Server/wwwroot/app.css', import.meta.url), 'utf8');
test('Home cards = one grid column of the Albums / Artists grid', () => {
  assert.match(css, /\.lib\.compact:not\(\[data-tiles=medium\]\) \.pm-home,[^{]*\{--cov:calc\(\(100cqw \+ 4px - 2 \* var\(--pmgap\)\) \/ 3\)\}/);
  assert.match(css, /\.lib\.compact\[data-tiles=medium\] \.pm-home,[^{]*\{--pmgap:6px;--cov:calc\(\(100cqw \+ 4px - 3 \* var\(--pmgap\)\) \/ 4\)\}/);
  assert.match(css, /\.view \.lib\.phone-library \.pm-home\{--pmgap:12px;--cov:calc\(\(100cqw \+ 4px - 1 \* var\(--pmgap\)\) \/ 2\)\}/);
  assert.match(css, /\.view \.lib\.phone-library\[data-tiles=medium\] \.pm-home\{--pmgap:10px;--cov:calc\(\(100cqw \+ 4px - 2 \* var\(--pmgap\)\) \/ 3\)\}/);
});
test('expanded Library Home unchanged (132 / 112)', () => {
  assert.match(css, /\.lib\.expanded\[data-tiles=large\] \.pm-root\{--cov:132px;--tile:132px\}/);
  assert.match(css, /\.lib\.expanded\[data-tiles=medium\] \.pm-root\{--cov:112px;--tile:112px\}/);
  assert.doesNotMatch(css, /\.lib\.expanded[^{]*\.pm-home\{--cov/);
});
