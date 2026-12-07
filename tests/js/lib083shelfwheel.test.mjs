// 0.8.3: a vertical mouse wheel over a Library Home shelf scrolls that row sideways on a PC (fine pointer).
import test from 'node:test';
import assert from 'node:assert/strict';
import { installDom, ev } from './minidom.mjs';

const js = process.env.JS_DIR || new URL('../../src/WavWiz.Server/wwwroot/js', import.meta.url).pathname;
const imp = async () => {
  const url = (await import('node:url')).pathToFileURL(`${js}/libpremium.js`).href;
  return import(url + '?t=' + Date.now());
};

let fine = true;
const doc = installDom();
doc.defaultView = globalThis;
globalThis.matchMedia = q => ({ matches: fine && /\(hover:\s*hover\)/.test(q) && /\(pointer:\s*fine\)/.test(q), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
globalThis.getComputedStyle ??= () => ({ overflowY: 'visible', getPropertyValue: () => '' });
globalThis.requestAnimationFrame ??= f => setTimeout(f, 0);
globalThis.cancelAnimationFrame ??= t => clearTimeout(t);
globalThis.CSS ??= { escape: s => String(s).replace(/[^a-zA-Z0-9_-]/g, c => '\\' + c) };
globalThis.CustomEvent ??= class { constructor(t, o) { this.type = t; this.detail = o?.detail; } };
globalThis.IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} };
globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({}), text: async () => '{}' });

const rowAt = (left, width = 400, scroll = 2000) => ({ scrollLeft: left, clientWidth: width, scrollWidth: scroll });
const wheel = (extra = {}) => ev('wheel', { deltaX: 0, deltaY: 0, deltaMode: 0, defaultPrevented: false, ...extra });

test('canShelfWheel: PC fine pointer only; handset and TV stay off', async () => {
  const { canShelfWheel } = await imp();
  const html = doc.documentElement;
  fine = true; html.className = '';
  assert.equal(canShelfWheel(), true);
  fine = false; assert.equal(canShelfWheel(), false);
  fine = true; html.classList.add('handset'); assert.equal(canShelfWheel(), false);
  html.className = 'tv'; assert.equal(canShelfWheel(), false);
  html.className = 'phonelook'; assert.equal(canShelfWheel(), true, 'phonelook on a PC still has a mouse');
  html.className = '';
});

test('shelfWheelDx: vertical wheel moves the row; ends fall through; native deltaX is left alone', async () => {
  const { shelfWheelDx } = await imp();
  const mid = rowAt(400);
  assert.equal(shelfWheelDx(wheel({ deltaY: 80 }), mid), 80);
  assert.equal(shelfWheelDx(wheel({ deltaY: -50 }), mid), -50);
  assert.equal(shelfWheelDx(wheel({ deltaY: 3, deltaMode: 1 }), mid), 120, 'line mode uses a 40 px step');
  assert.equal(shelfWheelDx(wheel({ deltaY: 1, deltaMode: 2 }), mid), 400, 'page mode uses the row width');
  assert.equal(shelfWheelDx(wheel({ deltaX: 90, deltaY: 20 }), mid), 0, 'trackpad / Shift+wheel already going sideways');
  assert.equal(shelfWheelDx(wheel({ deltaY: 80 }), rowAt(0, 400, 400)), 0, 'no overflow');
  assert.equal(shelfWheelDx(wheel({ deltaY: 80 }), rowAt(1600, 400, 2000)), 0, 'at the right end, wheel down falls through');
  assert.equal(shelfWheelDx(wheel({ deltaY: -80 }), rowAt(0)), 0, 'at the left end, wheel up falls through');
  assert.equal(shelfWheelDx(wheel({ deltaY: -80 }), rowAt(1600, 400, 2000)), -80, 'at the right end, wheel up still moves left');
  assert.equal(shelfWheelDx(wheel({ deltaY: 80 }), rowAt(0)), 80, 'at the left end, wheel down still moves right');
});

test('shelf: wheel on a PC row scrolls and prevents the page scroll; arrows and See all stay; phone/TV do not hijack', async () => {
  const { shelf } = await imp();
  const cards = Array.from({ length: 8 }, (_, i) => { const d = doc.createElement('div'); d.className = 'pm-card'; d.textContent = 'Card ' + i; return d; });
  let sawAll = 0;
  const el = shelf('Jump back in', 'Pick up where you left off', cards, { onAll: () => { sawAll++; } });
  const row = el.querySelector('.pm-row');
  assert.ok(row, 'row exists');
  assert.ok(el.querySelector('.all'), 'See all');
  assert.ok(el.querySelector('.pm-arr'), 'scroll arrows');
  assert.equal(el.querySelector('[aria-label="Scroll left"]').getAttribute('aria-label'), 'Scroll left');
  row.scrollLeft = 200; row.clientWidth = 400; row.scrollWidth = 2000;
  // no scrollBy on the mini DOM; arrows must not throw
  row.scrollBy = () => {};

  fine = true; doc.documentElement.className = '';
  const mid = wheel({ deltaY: 100, target: row });
  row.dispatchEvent(mid);
  assert.equal(row.scrollLeft, 300);
  assert.equal(mid.defaultPrevented, true);

  row.scrollLeft = 1600;
  const end = wheel({ deltaY: 80, target: row });
  row.dispatchEvent(end);
  assert.equal(row.scrollLeft, 1600);
  assert.equal(end.defaultPrevented, false, 'at the end the page can scroll');

  const sideways = wheel({ deltaX: 60, deltaY: 10, target: row });
  row.scrollLeft = 200;
  row.dispatchEvent(sideways);
  assert.equal(row.scrollLeft, 200);
  assert.equal(sideways.defaultPrevented, false, 'native horizontal wheel is not double-handled');

  doc.documentElement.className = 'handset';
  const phone = wheel({ deltaY: 100, target: row });
  row.dispatchEvent(phone);
  assert.equal(row.scrollLeft, 200);
  assert.equal(phone.defaultPrevented, false);

  doc.documentElement.className = 'tv';
  const tv = wheel({ deltaY: 100, target: row });
  row.dispatchEvent(tv);
  assert.equal(row.scrollLeft, 200);
  assert.equal(tv.defaultPrevented, false);

  el.querySelector('.all').dispatchEvent(ev('click', { target: el.querySelector('.all') }));
  assert.equal(sawAll, 1);
});
