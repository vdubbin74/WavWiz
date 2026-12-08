// 0.8.3 Hi-res chip on Local Albums / Recently added: the same hi-res test as the badge, a session filter, the count follows, and the chip sits
// where it cannot make a header taller (count line on a phone / side panel, tools row on Expanded / wide).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { installDom, ev } from './minidom.mjs';

const js = process.env.JS_DIR || new URL('../../src/WavWiz.Server/wwwroot/js', import.meta.url).pathname;
const css = readFileSync(join(js, '..', 'app.css'), 'utf8');
const imp = f => import(pathToFileURL(join(js, f)).href);
const doc = installDom(); doc.defaultView = globalThis;
globalThis.matchMedia ??= q => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
globalThis.getComputedStyle ??= () => ({ overflowY: 'visible', getPropertyValue: () => '' });
globalThis.requestAnimationFrame ??= f => setTimeout(f, 0);
globalThis.cancelAnimationFrame ??= t => clearTimeout(t);
globalThis.CSS ??= { escape: s => String(s).replace(/[^a-zA-Z0-9_-]/g, c => '\\' + c) };
globalThis.CustomEvent ??= class { constructor(t, o) { this.type = t; this.detail = o?.detail; } };
globalThis.IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} };
const wait = ms => new Promise(r => setTimeout(r, ms));
const AL = (album, extra = {}) => ({ album, artist: 'Art', year: 2024, tracks: 10, artTrackId: 1, fmt: 'FLAC', bits: 16, rate: 44100, addedAt: new Date().toISOString(), ...extra });
const ALBUMS = [AL('CD Rip'), AL('Studio 24', { bits: 24, rate: 96000 }), AL('Rate Only', { bits: 16, rate: 96000 }), AL('Bits Only', { bits: 24, rate: 44100 }), AL('MP3 Pile', { fmt: 'MP3', bits: null, rate: 44100, kbps: 320 }),
  AL('Lossy High Rate', { fmt: 'AAC', bits: null, rate: 96000 }), AL('Mixed Bag', { mixed: true, bits: 24, rate: 96000 }), AL('Exactly 48', { bits: 16, rate: 48000 })];
globalThis.fetch = async (url) => {
  const u = String(url).replace('/api/v1', ''); let body = '[]';
  if (u.startsWith('/library/albums')) body = JSON.stringify(ALBUMS);
  else if (u.startsWith('/library/recent')) body = JSON.stringify(ALBUMS);
  return { ok: true, status: 200, json: async () => JSON.parse(body), text: async () => body };
};
const titles = v => v.el.querySelectorAll('.libcontent .t1').map(x => x.textContent).sort();
async function open(opts, tab = 'albums') {
  doc.body.replaceChildren();
  const { libraryView } = await imp('library.js');
  const S = { auth: { role: 'admin' }, now: null, zones: [], libTab: tab, libTabC: tab };
  const v = libraryView(S, opts); v.el.getClientRects = () => [{ width: 900, height: 700 }]; doc.body.append(v.el); v.showTab(tab); await wait(60);
  return v;
}
const click = el => el.dispatchEvent(ev('click', { target: el }));

test('isHires: lossless and 24-bit or above 48 kHz; lossy, mixed and exactly 48 kHz / 16-bit are not', async () => {
  const { isHires } = await imp('libquality.js');
  assert.deepEqual(ALBUMS.filter(isHires).map(a => a.album), ['Studio 24', 'Rate Only', 'Bits Only']);
  assert.equal(isHires({}), false); assert.equal(isHires(null), false);
});

test('wide / Expanded: the chip is in the tools row after the order button, filters the albums, the count follows, off shows everything again', async () => {
  const v = await open({});
  assert.equal(titles(v).length, 8);
  const tools = v.el.querySelector('.libtools'); const chip = tools.querySelector('.libhires');
  assert.ok(chip, 'chip in the tools row'); assert.equal(v.el.querySelector('.libcount .libhires'), null);
  const kids = tools.children; assert.ok([...kids].indexOf(chip) > [...kids].indexOf(tools.querySelector('.libflip')), 'right after the A–Z order button');
  assert.equal(chip.getAttribute('aria-pressed'), 'false');
  click(chip); await wait(60);
  assert.deepEqual(titles(v), ['Bits Only', 'Rate Only', 'Studio 24']);
  const on = v.el.querySelector('.libtools .libhires'); assert.equal(on.getAttribute('aria-pressed'), 'true'); assert.ok(on.className.includes(' on'));
  click(on); await wait(60);
  assert.equal(titles(v).length, 8); assert.equal(v.el.querySelector('.libtools .libhires').getAttribute('aria-pressed'), 'false');
});

test('phone / side panel: the chip lives in the count line (never the tools row), shows 3 albums when on', async () => {
  for (const opts of [{ phone: true }, { compact: true }]) {
    const v = await open(opts);
    assert.equal(v.el.querySelector('.libtools .libhires'), null, JSON.stringify(opts));
    const chip = v.el.querySelector('.libcount .libhires'); assert.ok(chip, 'chip in the count line ' + JSON.stringify(opts));
    assert.ok(v.el.querySelector('.libcount').className.includes('withrs'), 'the same flex line the Remote library dropdown uses');
    assert.equal(v.el.querySelector('.libcount .libcn').textContent, '8 Albums');
    click(chip); await wait(60);
    assert.deepEqual(titles(v), ['Bits Only', 'Rate Only', 'Studio 24']);
    assert.equal(v.el.querySelector('.libcount .libcn').textContent, '3 Albums');
  }
});

test('no hi-res albums: says so and keeps the chip so it can be turned off; other tabs have no chip', async () => {
  const keep = ALBUMS.splice(0, ALBUMS.length, AL('CD Rip'), AL('MP3 Pile', { fmt: 'MP3', bits: null }));
  const v = await open({});
  click(v.el.querySelector('.libhires')); await wait(60);
  assert.ok(v.el.querySelector('.libcontent').textContent.includes('No hi-res albums here'));
  assert.ok(v.el.querySelector('.libhires'), 'chip still there to switch off');
  ALBUMS.splice(0, ALBUMS.length, ...keep);
  const r = await open({}, 'recent'); assert.ok(r.el.querySelector('.libhires'), 'Recently added has it too');
  const a = await open({}, 'artists'); assert.equal(a.el.querySelector('.libhires'), null, 'Artists: no chip');
});

test('wiring + CSS: the count-line chip keeps the line height (18px inside the 17px line, centered, wide tap area); on-state follows the accent', () => {
  assert.match(css, /\.libcount \.libhires\{position:relative;flex:none;box-sizing:border-box;height:18px;min-height:0;margin:-1px 0 -1px auto;padding:0 8px;font-size:11px;line-height:16px;white-space:nowrap;align-self:center\}/);
  assert.match(css, /\.libcount \.libhires::before\{content:'';position:absolute;left:-4px;right:-4px;top:-11px;bottom:-11px\}/);
  assert.match(css, /\.lib \.libhires\.on\{background:var\(--panel2\);color:var\(--accent-text,var\(--accent\)\);border-color:var\(--accent\)/);
  const lib = readFileSync(join(js, 'library.js'), 'utf8');
  assert.match(lib, /hiresOnly && hiresHere\(kind\)/); assert.match(lib, /let hiresOnly = false;/, 'a session filter, not a saved preference');
  assert.match(lib, /\(k === 'albums' \|\| k === 'recent'\)/);
});
