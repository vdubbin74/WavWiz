// 0.8.1 t2746u / t2747u / t2749u: the playing-zone edge wave is one seamless path inside the card's left trim.
// On the iPhone Home Screen app an expanded playing card showed a tall wavy line hanging outside the
// border, with visible steps about every tile (the SVG path's period was 44px in a 40px tile), a faint
// ghost copy to the right, an orange glow bleeding past the rounded edge, and the speaker-row drag
// tick sitting in the wave column. These tests lock the tile math, the clip and the containment.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.env.JS_DIR || new URL('../../src/WavWiz.Server/wwwroot/js', import.meta.url).pathname;
const css = readFileSync(join(dir, '../app.css'), 'utf8');

const W = ':is(html[data-edgelight="wave"], html:not([data-edgelight])) .tree42 .qb42.playing > .cgrip69';
const masks = [...css.matchAll(/mask-image: url\("data:image\/svg\+xml,([^"]+)"\)/g)].map(m => decodeURIComponent(m[1]));
const waveMasks = masks.filter(m => /viewBox='0 0 14 40'/.test(m));

test('0.8.1 t2746u: the wave tile is 14×40 and the mask-size and drift use that same period', () => {
  const unique = [...new Set(waveMasks)];
  assert.equal(unique.length, 2, 'two wave masks (main color and second color); -webkit-mask-image repeats each');
  // use unique masks below
  waveMasks.length = 0; unique.forEach(m => waveMasks.push(m));
  for (const m of waveMasks) {
    assert.match(m, /<svg xmlns='http:\/\/www\.w3\.org\/2000\/svg' width='14' height='40' viewBox='0 0 14 40'>/);
  }
  const block = css.slice(css.indexOf(W + ' {'));
  const rules = block.slice(0, block.indexOf('@keyframes ww-lp-weave'));
  assert.match(rules, /mask-size: 14px 40px;/);
  assert.match(css, /@keyframes ww-lp-drift \{ 0% \{ translate: 0 0; \} 100% \{ translate: 0 40px; \} \}/);
  assert.match(rules, /top: -40px/);  // one extra tile above the trim, so the 40px drift never leaves a gap
});

test('0.8.1 t2746u: each ribbon meets itself at y=0 and y=40, so tiled copies join with no step', () => {
  // A closed ribbon: the right edge is x0+w at both y=0 and y=40, the left edge is x0-w at both.
  // First cubic of each half uses the same x at start and end of the tile, with control points a half-wave apart on the two masks.
  const core = /M([\d.]+) 0 C ([\d.]+) 6\.667 [\d.]+ 13\.333 \1 20 C ([\d.]+) 26\.667 [\d.]+ 33\.333 \1 40 L ([\d.]+) 40 C [\d.]+ 33\.333 [\d.]+ 26\.667 \4 20 C [\d.]+ 13\.333 [\d.]+ 6\.667 \4 0 Z/;
  const cores = waveMasks.map(m => {
    const list = [...m.matchAll(/<path d='([^']+)' fill='#000' fill-opacity='1'\/>/g)].map(x => x[1]);
    assert.equal(list.length, 1, 'one crisp core path per mask');
    const g = list[0].match(core);
    assert.ok(g, 'core path is a closed 40px ribbon: M x 0 … x 40 L xL 40 … xL 0 Z — start x equals end x');
    return { right: Number(g[1]), peak: Number(g[2]), trough: Number(g[3]), left: Number(g[4]) };
  });
  assert.equal(cores[0].right, cores[1].right);
  assert.equal(cores[0].left, cores[1].left);
  assert.equal(cores[0].peak, cores[1].trough, 'the second line is the first inverted: they weave');
  assert.equal(cores[0].trough, cores[1].peak);
  // The whole ribbon (glow included) stays inside the 14px tile, even at the 1.06 swell
  for (const m of waveMasks) {
    const xs = [...m.matchAll(/[MLC] ?(-?[\d.]+)/g)].map(x => Number(x[1]));
    const lo = Math.min(...xs), hi = Math.max(...xs);
    assert.ok(lo >= 0 && hi <= 14, `glow paths stay in 0..14, got ${lo}..${hi}`);
    const mid = 5.5, scale = 1.06;
    assert.ok(mid - (mid - lo) * scale >= 0 && mid + (hi - mid) * scale <= 14,
      `swell to 1.06 still stays in the trim (lo=${lo}, hi=${hi})`);
  }
});

test('0.8.1 t2747u: the wave is clipped to the trim — no hang-over, no glow bleed, no overlap with the speaker drag tick', () => {
  const start = css.indexOf(W + ' {');
  assert.ok(start > 0);
  const grip = css.slice(start, css.indexOf(W + '::before,' , start));
  assert.match(grip, /overflow: hidden;/);
  assert.match(grip, /clip-path: none;/);
  assert.match(grip, /box-shadow: none;/);
  assert.doesNotMatch(grip, /inset\(0 -6px/);
  const layers = css.slice(css.indexOf(W + '::before,\n' + W + '::after'), css.indexOf(W + '::before { background'));
  assert.match(layers, /left: 0; right: 0; width: auto;/);
  assert.doesNotMatch(layers, /left: -2px/);
  assert.doesNotMatch(layers, /width: 14px/);
  // Speaker drag tick is a 3px strip inside the card, not in the 14px trim
  assert.match(css, /\.tree42 \.sp42 > \.dgrip42 \{\n  width: 3px !important;/);
  assert.match(css, /\.tree42 \.zsp42 \{ padding-left: 8px; \}/);
});

test('0.8.1 t2746u: collapsed and expanded playing cards share the same wave rules (full-height trim, fixed px tile)', () => {
  // The trim is pinned to the outer card, top to bottom, whether the zone is folded or open
  assert.match(css, /\.tree42 \.cgrip69,[\s\S]*?position: absolute !important;[\s\S]*?left: 0;[\s\S]*?top: 0;[\s\S]*?bottom: 0;/);
  assert.doesNotMatch(css, /zfold42[^{]*cgrip69/);
  assert.doesNotMatch(css, /\.qb42\.playing > \.cgrip69[^{]*height:\s*\d+%/);
});
