// 0.8.2: the desktop Queue's drag-reorder (qrowdrag.js). Regression for Trevor's photo: the floating row and the drop line were drawn away from
// the pointer (a Display size / scroll offset), the line's label did not match where the song landed, and extra rows were highlighted.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ghostPos, lineTopInScroller, gapY, edgeSpeed, dragMoved, dropPlan, dropText, insideBox, singleMove, EDGE_ZONE, EDGE_MAX, START_PX } from '../../src/WavWiz.Server/wwwroot/js/qrowdrag.js';
import { dropIndex } from '../../src/WavWiz.Server/wwwroot/js/qdrag.js';

const here = dirname(fileURLToPath(import.meta.url));
const www = process.env.WW_WWW || join(here, '../../src/WavWiz.Server/wwwroot');
const rd = f => readFileSync(join(www, f), 'utf8');

test('queue drag: the floating row keeps the grabbed point under the pointer at any Display size', () => {
  for (const z of [0.8, 1, 1.5, 2, 3]) {
    const g = ghostPos({ x: 600, y: 420, offX: 130, offY: 11, z });
    // left/top are CSS px inside the zoomed page: on screen they land at css * z, so the grabbed point is exactly under the pointer
    assert.ok(Math.abs(g.left * z + 130 - 600) < 1e-9, 'x z=' + z);
    assert.ok(Math.abs(g.top * z + 11 - 420) < 1e-9, 'y z=' + z);
  }
  assert.deepEqual(ghostPos({ x: 50, y: 40, offX: 10, offY: 5 }), { left: 40, top: 35 });
});

test('queue drag: an absolutely placed drop line lands on the real gap when the list is scrolled and zoomed', () => {
  // the old code ignored z: at z=1.5 the line was drawn (gap - top) * 0.5 px too low, and it grew with the scroll
  for (const z of [0.8, 1, 1.5, 2, 3]) for (const scrollTop of [0, 1500, 4000]) {
    const boxTop = 100, gap = 100 + 240 * z, clientTop = 1;
    const css = lineTopInScroller({ gapY: gap, boxTop, scrollTop, z, clientTop });
    const onScreen = boxTop + (clientTop + css - scrollTop) * z;   // where the browser draws an absolute line in a zoomed, scrolled box
    assert.ok(Math.abs(onScreen - gap) < 1e-9, `z=${z} scroll=${scrollTop}`);
  }
});

test('queue drag: gapY / dropIndex pick the gap the pointer is nearest and an empty list has a fallback', () => {
  const boxes = [0, 30, 60, 90].map(top => ({ top, bottom: top + 30 }));
  assert.equal(gapY(boxes, 0), 0); assert.equal(gapY(boxes, 2), 60); assert.equal(gapY(boxes, 4), 120);
  assert.equal(gapY([], 0, 77), 77);
  assert.equal(dropIndex(boxes, 14), 0); assert.equal(dropIndex(boxes, 16), 1); assert.equal(dropIndex(boxes, 400), 4);
});

test('queue drag: edge auto-scroll is a 48 px zone, up to 20 px a frame, scaled by the Display size and never above the max', () => {
  assert.equal(EDGE_ZONE, 48); assert.equal(EDGE_MAX, 20); assert.equal(START_PX, 5);
  assert.equal(edgeSpeed(400, 100, 700), 0, 'middle');
  assert.equal(edgeSpeed(700 - 49, 100, 700), 0, 'just outside the zone');
  assert.ok(edgeSpeed(700 - 47, 100, 700) > 0 && edgeSpeed(700 - 47, 100, 700) <= 2, 'starts slowly at the zone edge');
  assert.equal(edgeSpeed(700, 100, 700), EDGE_MAX); assert.equal(edgeSpeed(100, 100, 700), -EDGE_MAX);
  assert.equal(edgeSpeed(5000, 100, 700), EDGE_MAX, 'a pointer dragged past the edge is clamped');
  assert.equal(edgeSpeed(-300, 100, 700), -EDGE_MAX);
  assert.ok(edgeSpeed(100 + 2 * 48 - 1, 100, 2000, 2) < 0 && edgeSpeed(100 + 2 * 48, 100, 2000, 2) === 0, 'the zone is 48 CSS px = 96 px at 200 %');
  const speeds = [0, 10, 20, 30, 40, 47].map(d => edgeSpeed(100 + d, 100, 700)).map(Math.abs);
  assert.deepEqual(speeds, speeds.slice().sort((a, b) => b - a), 'faster closer to the edge');
});

test('queue drag: a drag starts after 5 CSS px, so a click still plays the row', () => {
  assert.equal(dragMoved(3, 3), false); assert.equal(dragMoved(0, 4.9), false); assert.equal(dragMoved(0, 5), true); assert.equal(dragMoved(3, 4), true);
  assert.equal(dragMoved(0, 9, 2), false, '9 px at 200 % is 4.5 CSS px'); assert.equal(dragMoved(0, 10, 2), true);
});

test('queue drag: the label number is the position the row really ends in, matching the server move', () => {
  // dragging row 9 (#10) to the gap before row 14 lands it at #14 (index 13): "Move here: #14", one move 9 -> 13
  const p = dropPlan(161, [9], 14);
  assert.equal(p.pos, 14); assert.equal(p.noop, false);
  assert.deepEqual(singleMove(9, 14, 161), { from: 9, to: 13 });
  assert.equal(p.order.indexOf(9) + 1, 14);
  assert.equal(dropText(p), 'Move here: #14');
  // upwards: gap before row 3
  assert.equal(dropPlan(161, [9], 3).pos, 4); assert.deepEqual(singleMove(9, 3, 161), { from: 9, to: 3 });
  // the two gaps next to the row are no-ops, and say so
  for (const t of [9, 10]) { const q = dropPlan(161, [9], t); assert.equal(q.noop, true, 't=' + t); assert.equal(q.pos, 10); assert.equal(singleMove(9, t, 161), null); assert.equal(dropText(q), 'Stays at #10'); }
  // the end of the list
  assert.equal(dropPlan(161, [9], 161).pos, 161); assert.deepEqual(singleMove(9, 161, 161), { from: 9, to: 160 });
  // a block of three songs: the label names the count and the first song's new place
  const b = dropPlan(20, [3, 4, 5], 12);
  assert.deepEqual(b.order.slice(9, 12), [3, 4, 5]); assert.equal(b.pos, 10); assert.equal(b.count, 3);
  assert.equal(dropText(b), 'Move 3 songs here: #10');
  assert.equal(dropText({ pos: 1, noop: false, count: 1, sorted: true }), 'Drop to apply this sort');
  // every single-row drop: label position === the server move's destination + 1 (or both say "stays")
  for (let n = 1; n < 9; n++) for (let from = 0; from < n; from++) for (let t = 0; t <= n; t++) {
    const q = dropPlan(n, [from], t), m = singleMove(from, t, n);
    assert.equal(q.noop, m === null, `n=${n} from=${from} t=${t}`);
    assert.equal(q.pos, (m ? m.to : from) + 1, `n=${n} from=${from} t=${t}`);
  }
});

test('queue drag: letting go outside the queue (more than 12 px away) is not a drop', () => {
  const r = { left: 10, right: 1000, top: 40, bottom: 600 };
  assert.equal(insideBox(500, 300, r), true); assert.equal(insideBox(5, 300, r), true); assert.equal(insideBox(500, 612, r), true);
  assert.equal(insideBox(500, 640, r), false); assert.equal(insideBox(-40, 300, r), false); assert.equal(insideBox(500, 2, r), false);
});

test('queue drag: wiring - one pointer path, rows are never natively draggable, one drop line, source tint, no hover wash', () => {
  const l = rd('js/listtable.js'), q = rd('js/qrowdrag.js'), c = rd('app.css');
  assert.match(l, /import \{ attachQueueDrag, singleMove,/);
  assert.match(l, /qd = attachQueueDrag\(\{ wrap, tbody, thead: table\.tHead,/);
  assert.match(l, /draggable: 'false'/); assert.doesNotMatch(l, /addEventListener\('dragstart'/); assert.doesNotMatch(l, /addEventListener\('dragend'/);
  assert.match(l, /if \(sort\) await applySortAsOrder\([^;]*\); else await moveRows\(rows, t\)/, 'a showing sort still asks first');
  assert.match(l, /one = new Set\(selIdx\)\.size === 1 \? singleMove\(selIdx\[0\], t, n\)/, 'one row = one server move');
  assert.match(l, /lineTopInScroller\(\{ gapY: gy, boxTop: wr\.top, scrollTop: wrap\.scrollTop, z, clientTop: wrap\.clientTop \}\)/, 'Library -> queue line is zoom-correct too');
  assert.doesNotMatch(l, /insLine\.style\.top = \(y - wr\.top \+ wrap\.scrollTop - 1\)/, 'the unzoomed line math is gone');
  assert.match(q, /e\.key === 'Escape'/); assert.match(q, /requestAnimationFrame\(frame\)/); assert.match(q, /place\(\);\s*\/\/ also while the pointer is still/);
  assert.match(q, /ghostPos\(\{ x: s\.x, y: s\.y, offX: s\.offX, offY: s\.offY, z \}\)/);
  assert.match(c, /\.qdrop-line\{position:fixed;z-index:1401/); assert.match(c, /\.qdrag-ghost\{position:fixed/);
  assert.match(c, /\.qtable tr\.qdrag-src td\{opacity:\.45/);
  assert.match(c, /@media \(hover:hover\) and \(pointer:fine\)\{body\.qrow-dragging \.qtable tbody tr:not\(\.qdrag-src\):hover td\{background:transparent\}\}/);
  assert.match(c, /body\.qrow-dragging \.qtable tbody tr\.cur:not\(\.qdrag-src\) td\{background:transparent/);
});

test('queue drag: the phone queue uses the same 48 px / 20 px-a-frame auto-scroll', () => {
  assert.match(rd('js/qreorder.js'), /edgeScroll\(s\.y, r\.top, r\.bottom, 48 \* z, 20\)/);
});
