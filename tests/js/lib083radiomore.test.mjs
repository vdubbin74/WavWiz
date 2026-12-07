// 0.8.3: the Radio tab search box filters saved stations, then looks up the station directory under "More stations".
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { installDom, ev } from './minidom.mjs';

const js = process.env.JS_DIR || new URL('../../src/WavWiz.Server/wwwroot/js', import.meta.url).pathname;
const src = f => readFileSync(join(js, f), 'utf8');
const css = () => readFileSync(join(js, '..', 'app.css'), 'utf8');
const imp = f => import(pathToFileURL(join(js, f)).href + '?t=' + Date.now());
const wait = ms => new Promise(r => setTimeout(r, ms));

const doc = installDom();
globalThis.matchMedia ??= q => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
globalThis.getComputedStyle ??= () => ({ overflowY: 'visible', zoom: 1, getPropertyValue: () => '' });
globalThis.requestAnimationFrame ??= f => setTimeout(f, 0);
globalThis.cancelAnimationFrame ??= t => clearTimeout(t);
globalThis.CSS ??= { escape: s => String(s).replace(/[^a-zA-Z0-9_-]/g, c => '\\' + c) };
globalThis.CustomEvent ??= class { constructor(t, o) { this.type = t; this.detail = o?.detail; } };
globalThis.IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} };
globalThis.Image = class { set src(v) { this._src = v; queueMicrotask(() => this.onerror?.()); } get src() { return this._src; } };

const saved = [{ id: 1, name: 'KEXP', url: 'https://kexp.example/stream/', stationuuid: 'aaa' }];

test('isSavedStation matches by stream URL (trailing slash / case) or uuid, and ignores other hits', async () => {
  const { isSavedStation, normStationUrl } = await imp('radiotab.js');
  assert.equal(normStationUrl('https://KEXP.example/stream/'), 'https://kexp.example/stream');
  assert.equal(isSavedStation({ name: 'KEXP', url: 'https://kexp.example/stream' }, saved), true);
  assert.equal(isSavedStation({ name: 'Copy', url: 'https://other.example/x', stationuuid: 'aaa' }, saved), true);
  assert.equal(isSavedStation({ name: 'New', url: 'https://new.example/live', stationuuid: 'zzz' }, saved), false);
});

test('wiring: Radio search uses the directory endpoint, debounces, plays without saving, and Save leaves the heart off', () => {
  const t = src('radiotab.js'), lib = src('library.js');
  assert.match(lib, /source === 'radio' \? 'Search stations…'/);
  assert.match(t, /\/radio\/finder\/search\?name=\$\{encodeURIComponent\(q\)\}&tag=\$\{encodeURIComponent\(tagV\)\}&country=\$\{encodeURIComponent\(countryV\)\}/);
  assert.match(t, /MORE_DEBOUNCE_MS = 350/);
  assert.match(t, /filter\.length >= 2/);
  assert.match(t, /if \(gen !== moreGen\) return/);
  assert.match(t, /kind: 'url', url, name: r\.name/);
  assert.match(t, /api\('\/radio\/finder\/save', \{ method: 'POST', body: r \}\)/);
  assert.match(t, /'More stations'/);
  assert.match(t, /Searching stations…/);
  assert.match(t, /No more stations found\./);
  assert.match(t, /Couldn't reach the station directory\./);
  assert.doesNotMatch(src('radiofinder.js'), /kind: 'url'/);   // Find stations Play path is unchanged
  const c = css();
  assert.match(c, /html\.handset \.radiotab2 \.radmore-acts \.btn,html\.tv \.radiotab2 \.radmore-acts \.btn\{min-height:44px\}/);
});

test('radioTab: two characters looks up the directory, skips saved stations, Play does not save, one letter stays quiet', async () => {
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url).replace('/api/v1', ''); calls.push((init.method || 'GET') + ' ' + u + (init.body ? ' ' + init.body : ''));
    let body = '[]';
    if (u === '/radio' || u.startsWith('/radio?')) body = JSON.stringify(saved);
    else if (u.startsWith('/radio/finder/search')) body = JSON.stringify([
      { name: 'KEXP', url: 'https://kexp.example/stream', stationuuid: 'aaa' },
      { name: 'KEXP Lossless', url: 'https://kexp.example/flac', stationuuid: 'bbb' },
    ]);
    else if (u.startsWith('/radio/finder/tags') || u.startsWith('/radio/finder/countries') || u.startsWith('/radio/finder/favorites') || u === '/podcasts') body = '[]';
    return { ok: true, status: 200, json: async () => JSON.parse(body), text: async () => body };
  };
  const { radioTab, MORE_DEBOUNCE_MS } = await imp('radiotab.js');
  const acts = [];
  const S = { auth: { role: 'admin' }, now: null, zones: [], radio: saved };
  const v = radioTab(S, async (path, body) => { acts.push({ path, body }); return { ok: true }; });
  doc.body.append(v.el);
  await v.reload(); await wait(20);
  assert.ok(v.el.querySelector('.radmine'), 'saved list');
  assert.ok(v.el.querySelector('.radmore[hidden], .radmore'), 'more host');
  v.setFilter('k'); await wait(MORE_DEBOUNCE_MS + 40);
  assert.equal(calls.filter(c => c.includes('/radio/finder/search')).length, 0, 'one letter does not search the directory');
  assert.ok(v.el.querySelector('.radmore').hidden, 'more stays hidden for one letter');

  v.setFilter('ke'); v.setFilter('kex');   // stale "ke" must be dropped
  await wait(MORE_DEBOUNCE_MS + 80);
  const searches = calls.filter(c => c.includes('/radio/finder/search'));
  assert.equal(searches.length, 1, 'one in-flight search after the later query: ' + searches.join(';'));
  assert.ok(searches[0].includes('name=kex'), searches[0]);
  const more = v.el.querySelector('.radmore');
  assert.equal(more.hidden, false);
  const names = [...more.querySelectorAll('.rad-t1')].map(el => el.textContent);
  assert.ok(more.textContent.includes('More stations'), more.textContent);
  assert.deepEqual(names, ['KEXP Lossless'], 'directory hits minus saved: ' + JSON.stringify(names) + ' text=' + more.textContent);

  const play = more.querySelector('button[aria-label="Play KEXP Lossless"]');
  const save = more.querySelector('button[aria-label="Save KEXP Lossless"]');
  assert.ok(play && save, 'Play and Save on the row');
  play.dispatchEvent(ev('click', { target: play })); await wait(20);
  assert.ok(acts.some(a => a.path === '/stream/play' && a.body?.kind === 'url' && a.body?.url === 'https://kexp.example/flac'), 'Play does not save first: ' + JSON.stringify(acts));
  assert.ok(!calls.some(c => c.includes('/radio/finder/save')), 'Play did not POST save');
});
