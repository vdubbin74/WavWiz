// 0.8.3 Home shelves from the play stats: On repeat, Haven't heard in a while, Top rated (hidden when empty), on the tiny DOM.
import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { installDom, ev } from './minidom.mjs';

const js = process.env.JS_DIR || new URL('../../src/WavWiz.Server/wwwroot/js', import.meta.url).pathname;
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
const AL = (album, artist, extra = {}) => ({ album, artist, year: 2024, tracks: 10, artTrackId: 1, fmt: 'FLAC', bits: 16, rate: 44100, addedAt: new Date().toISOString(), ...extra });
const ago = d => new Date(Date.now() - d * 86400000).toISOString();
let home = {};
globalThis.fetch = async (url) => {
  const u = String(url).replace('/api/v1', ''); let body = '[]';
  if (u.startsWith('/library/home')) body = JSON.stringify(home);
  return { ok: true, status: 200, json: async () => JSON.parse(body), text: async () => body };
};
const base = () => ({ jump: [], recent: [{ album: AL('Static Bloom', 'Quill'), lastPlayed: null, plays: 0 }], rediscover: [], hasRatings: false, hasPlays: false });
async function openHome() {
  const { libraryView } = await imp('library.js');
  const S = { auth: { role: 'admin' }, now: null, zones: [], libTab: null, libTabC: null };
  const v = libraryView(S, {}); v.el.getClientRects = () => [{ width: 900, height: 700 }]; doc.body.append(v.el); await v.reload(); await wait(40);
  return v;
}
const heads = v => v.el.querySelectorAll('.pm-sh h2').map(x => x.textContent);

test('label helpers: plays and rated-song counts, singular and plural', async () => {
  const { playsLabel, ratedLabel } = await imp('libquality.js');
  assert.equal(playsLabel(1), '1 play'); assert.equal(playsLabel(6), '6 plays');
  assert.equal(ratedLabel(1), '1 song rated 4★+'); assert.equal(ratedLabel(3), '3 songs rated 4★+');
});

test('Home shows On repeat, Top rated and Haven’t heard in a while with their cards, in the planned order', async () => {
  home = { ...base(), jump: [{ album: AL('Night Circuits', 'Glass Harbor'), lastPlayed: ago(0.1), plays: 5 }],
    onRepeat: [{ album: AL('Heavy Rotation', 'Art'), lastPlayed: ago(1), plays: 6 }, { album: AL('Steady', 'Art'), lastPlayed: ago(3), plays: 1 }],
    topRated: [{ album: AL('Five Star', 'Art'), lastPlayed: null, plays: 2 }],
    stale: [{ album: AL('Loved Long Ago', 'Art'), lastPlayed: ago(130), plays: 4 }], hasRatings: true, hasPlays: true };
  const v = await openHome();
  assert.deepEqual(heads(v), ['Jump back in', 'On repeat', 'Recently added', 'Top rated', 'Rediscover', 'Haven’t heard in a while']);
  const txt = v.el.querySelector('.libcontent').textContent;
  for (const t of ['Heavy Rotation', '6 plays', '1 play', 'Five Star', '2 songs rated 4★+', 'Loved Long Ago', 'Last played 4 months ago', 'last 30 days', '3+ times']) assert.ok(txt.includes(t), t);
  const sec = [...v.el.querySelectorAll('.pm-shelf')].find(s => s.querySelector('h2').textContent === 'On repeat');
  assert.ok(sec.textContent.includes('See all'), 'See all like the other shelves');
  assert.ok(sec.querySelector('.pm-row'), 'the same shelf row (wheel side-scroll lives on it)');
});

test('a shelf with nothing to show is left out (no empty-state text); older servers without the fields still work', async () => {
  home = { ...base(), onRepeat: [], topRated: [], stale: [] };
  let v = await openHome();
  assert.deepEqual(heads(v), ['Jump back in', 'Recently added', 'Rediscover']);
  const t1 = v.el.querySelector('.libcontent').textContent;
  for (const t of ['On repeat', 'Top rated', 'Haven’t heard']) assert.ok(!t1.includes(t), t);
  home = base(); delete home.onRepeat; delete home.stale; delete home.topRated;
  v = await openHome();
  assert.ok(heads(v).includes('Recently added')); assert.ok(!heads(v).includes('On repeat'));
});
