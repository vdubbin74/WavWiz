// 0.8.4 (Trevor): Library Home rows on the full app (PC / desktop, not html.handset) no longer scroll sideways from the mouse wheel / trackpad;
// each row gets left / right overlay arrows (hidden at the ends and when the row does not overflow). Phones and TVs are unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installDom, ev } from './minidom.mjs';

const www = process.env.WWW_DIR || new URL('../../src/WavWiz.Server/wwwroot', import.meta.url).pathname;
const js = process.env.JS_DIR || www + '/js';
const imp = async () => import((await import('node:url')).pathToFileURL(`${js}/libpremium.js`).href + '?t=' + Date.now());
const css = readFileSync(www + '/app.css', 'utf8');

let fine = true;
const doc = installDom();
doc.defaultView = globalThis;
globalThis.matchMedia = q => ({ matches: fine && /\(hover:\s*hover\)/.test(q) && /\(pointer:\s*fine\)/.test(q), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
globalThis.getComputedStyle ??= () => ({ overflowY: 'visible', getPropertyValue: () => '' });
globalThis.requestAnimationFrame ??= f => setTimeout(f, 0);
const wheel = (extra = {}) => ev('wheel', { deltaX: 0, deltaY: 0, deltaMode: 0, defaultPrevented: false, ...extra });
const mkShelf = async (n = 8) => {
  const { shelf } = await imp();
  const cards = Array.from({ length: n }, (_, i) => { const d = doc.createElement('div'); d.className = 'pm-card'; d.textContent = 'Card ' + i; return d; });
  const el = shelf('Jump back in', '', cards);
  const row = el.querySelector('.pm-row');
  return { el, row };
};

test('wheel: vertical passes through (page scrolls), sideways is swallowed on PC; phone and TV untouched', async () => {
  const { row } = await mkShelf();
  row.scrollLeft = 200; row.clientWidth = 400; row.scrollWidth = 2000;
  fine = true; doc.documentElement.className = '';
  const v = wheel({ deltaY: 120 }); row.dispatchEvent(v);
  assert.equal(v.defaultPrevented, false, 'vertical wheel is not prevented');
  assert.equal(row.scrollLeft, 200, 'vertical wheel does not move the row');
  const hx = wheel({ deltaX: 80, deltaY: 5 }); row.dispatchEvent(hx);
  assert.equal(hx.defaultPrevented, true, 'sideways trackpad input is swallowed');
  assert.equal(row.scrollLeft, 200);
  for (const cls of ['handset', 'tv']) {
    doc.documentElement.className = cls;
    const e = wheel({ deltaX: 80, deltaY: 5 }); row.dispatchEvent(e);
    assert.equal(e.defaultPrevented, false, cls + ' keeps native behaviour');
  }
  doc.documentElement.className = '';
});

test('shelfArrowState: none without overflow; left hidden at start; right hidden at end', async () => {
  const { shelfArrowState, shelfPage } = await imp();
  assert.deepEqual(shelfArrowState({ scrollLeft: 0, clientWidth: 400, scrollWidth: 400 }), { overflow: false, left: false, right: false });
  assert.deepEqual(shelfArrowState({ scrollLeft: 0, clientWidth: 400, scrollWidth: 2000 }), { overflow: true, left: false, right: true });
  assert.deepEqual(shelfArrowState({ scrollLeft: 500, clientWidth: 400, scrollWidth: 2000 }), { overflow: true, left: true, right: true });
  assert.deepEqual(shelfArrowState({ scrollLeft: 1600, clientWidth: 400, scrollWidth: 2000 }), { overflow: true, left: true, right: false });
  assert.equal(shelfPage({ clientWidth: 1000 }), 850);
  assert.equal(shelfPage({ clientWidth: 100 }), 200);
});

test('overlay arrows: in a wrapper around the row, labelled, hidden until measured, click scrolls one page', async () => {
  const { el, row } = await mkShelf();
  const wrap = el.querySelector('.pm-rowwrap');
  assert.ok(wrap, 'row wrapper');
  assert.equal(wrap.querySelector('.pm-row'), row);
  const l = wrap.querySelector('.pm-ovl-l'), r = wrap.querySelector('.pm-ovl-r');
  assert.ok(l && r, 'both overlay arrows');
  assert.equal(l.getAttribute('aria-label'), 'Scroll left');
  assert.equal(r.getAttribute('aria-label'), 'Scroll right');
  assert.ok(l.hasAttribute('hidden') && r.hasAttribute('hidden'), 'hidden before the row is measured (no overflow known)');
  assert.ok(el.querySelector('.pm-arr'), 'header arrows stay in the DOM (TV)');
  const calls = []; row.scrollBy = o => calls.push(o);
  row.clientWidth = 1000;
  r.dispatchEvent(ev('click', { stopPropagation() {} }));
  l.dispatchEvent(ev('click', { stopPropagation() {} }));
  assert.deepEqual(calls, [{ left: 850, behavior: 'smooth' }, { left: -850, behavior: 'smooth' }]);
});

test('CSS: overlay arrows only on non-handset, non-TV Home; header arrows hidden there; hover / focus shows them', () => {
  assert.match(css, /\.pm-ovl\{display:none\}/);
  assert.match(css, /html:not\(\.handset\):not\(\.tv\) \.pm-home \.pm-ovl\{position:absolute/);
  assert.match(css, /html:not\(\.handset\):not\(\.tv\) \.pm-home \.pm-shelf>\.pm-sh \.pm-arr\{display:none\}/);
  assert.match(css, /\.pm-home \.pm-shelf:hover \.pm-ovl\{opacity:1\}/);
  assert.match(css, /\.pm-rowwrap:focus-within \.pm-ovl/);
  assert.match(css, /top:calc\(4px \+ var\(--cov\) \/ 2\)/);
  assert.doesNotMatch(css, /html\.handset [^{]*\.pm-ovl\{[^}]*display:(grid|flex|block)/);
});

// 0.8.4 follow-up (Trevor): the overlay arrows are half-moon tabs flush with the row edges; the Home row's right fade is a narrow sliver.
test('follow-up CSS: half-moon tabs flush with the row edges (left flat left / rounded right, right mirrored)', () => {
  assert.match(css, /\.pm-home \.pm-ovl-l\{left:-2px;border-radius:0 100% 100% 0 \/ 0 50% 50% 0;border-left:0/);
  assert.match(css, /\.pm-home \.pm-ovl-r\{right:-2px;border-radius:100% 0 0 100% \/ 50% 0 0 50%;border-right:0/);
  assert.match(css, /\.pm-home \.pm-ovl\{[^}]*width:17px;height:56px/);
  assert.doesNotMatch(css, /\.pm-ovl\{[^}]*border-radius:50%/);
});
test('follow-up CSS: Home row right-edge fade is a 16px sliver and is dropped at the end of the row', () => {
  assert.match(css, /\.pm-home \.pm-row\{-webkit-mask-image:linear-gradient\(90deg,#000 calc\(100% - 16px\),transparent\)/);
  assert.match(css, /\.pm-home \.pm-rowwrap\[data-end\]>\.pm-row\{-webkit-mask-image:none;mask-image:none\}/);
});
test('follow-up JS: wrapper gets data-end at the end of the row / without overflow, loses it in the middle', async () => {
  const { el, row } = await mkShelf();
  const wrap = el.querySelector('.pm-rowwrap');
  row.clientWidth = 400; row.scrollWidth = 2000;
  const fire = () => row.dispatchEvent(ev('scroll', {}));
  row.scrollLeft = 2; fire();
  assert.equal(wrap.hasAttribute('data-end'), false);
  row.scrollLeft = 800; fire();
  assert.equal(wrap.hasAttribute('data-end'), false);
  row.scrollLeft = 1600; fire();
  assert.equal(wrap.hasAttribute('data-end'), true);
  row.scrollWidth = 400; row.scrollLeft = 0; fire();
  assert.equal(wrap.hasAttribute('data-end'), true, 'no overflow: no fade');
});
