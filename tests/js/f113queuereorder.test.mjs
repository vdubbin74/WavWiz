// WavWiz 0.5.0 F113 - desktop queue table reorders through the pointer path when dndMode() === 'pointer' (Player UA); F46 guards stay.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const js = process.env.JS_DIR || new URL('../../src/WavWiz.Server/wwwroot/js', import.meta.url).pathname;
const src = n => readFileSync(`${js}/${n}.js`, 'utf8'), css = () => readFileSync(`${js}/../app.css`, 'utf8');
test('F113 (0.8.2): row reorder is one pointer path (qrowdrag.js) for every input; rows are not HTML5-draggable', () => {
  const l = src('listtable'), q = src('qrowdrag');
  assert.match(l, /import \{ attachQueueDrag,/);
  assert.match(l, /draggable: 'false'/);
  assert.match(l, /qd = attachQueueDrag\(\{ wrap, tbody, thead: table\.tHead,/);
  assert.match(q, /tbody\.addEventListener\('pointerdown', down\)/);
  assert.match(q, /dragMoved\(s\.x - s\.x0, s\.y - s\.y0, s\.z\)/);
  assert.match(l, /await moveRows\(rows, t\)/);
  assert.match(l, /if \(sort\) await applySortAsOrder\([^;]*\); else await moveRows\(rows, t\)/);
  assert.match(q, /line\.dataset\.label = dropText\(/);
  assert.match(l, /ev\.pointerType !== 'mouse' && !ev\.target\.closest\('\.qgrip'\)/, 'touch / pen start on the grip so a finger still scrolls');
});
test('F113: F46 guards remain (settling, cancel on collapse/resize, no move unless it moved)', () => {
  const l = src('listtable'), q = src('qrowdrag');
  assert.match(l, /if \(rows && !dragging\) return;/);
  assert.match(l, /cancelDrag = \(\) => \{ dragging = null; qd\?\.cancel\(\);/);
  assert.match(l, /if \(dragging \|\| qd\?\.active\) cancelDrag\(\)/);
  assert.match(l, /settling\(\) \|\| dragging/);
  assert.match(q, /if \(!d \|\| !d\.moved\) return;/);
  assert.match(l, /if \(dragging\) return;   \/\/ never redraw under a drag\n    if \(qd\?\.active\) return;/);
});
test('F113: grab cursor + no text selection on queue rows', () => {
  const c = css();
  assert.match(c, /\.qtable tbody tr\[data-i\]\{cursor:grab;user-select:none/);
  assert.match(c, /body\.qrow-dragging,body\.qrow-dragging \*\{cursor:grabbing!important;user-select:none!important/);
});
test('F112 follow-up: airplaydev self() wraps host in an array', () => {
  assert.match(src('airplaydev'), /\.concat\(x\.host \? \[x\.host\] : \[\]\)/);
});
