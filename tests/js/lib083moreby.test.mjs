// 0.8.3 "More by this artist" shelf on an album page: the artist's other albums, the same shelf as Home, nothing at all when there are none.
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
const AL = (album, artist, year = 2024, extra = {}) => ({ album, artist, year, tracks: 10, artTrackId: 1, fmt: 'FLAC', bits: 16, rate: 44100, addedAt: new Date().toISOString(), ...extra });

test('otherAlbums leaves out the album being shown and never builds a shelf for Various Artists', async () => {
  const { otherAlbums } = await imp('libpremium.js');
  const cur = AL('Night Circuits', 'Glass Harbor Signal');
  assert.deepEqual(otherAlbums([cur, AL('Static Bloom', 'Glass Harbor Signal', 2021), AL('Night Circuits', 'Someone Else')], cur).map(a => a.album + '/' + a.artist), ['Static Bloom/Glass Harbor Signal', 'Night Circuits/Someone Else'],
    'same title by another artist is a different album');
  assert.deepEqual(otherAlbums([cur], cur), []);
  assert.deepEqual(otherAlbums(null, cur), []);
  assert.deepEqual(otherAlbums([AL('A', 'Various Artists'), AL('B', 'Various Artists')], AL('A', 'Various Artists')), []);
});

test('moreByShelf: the Home shelf component with the artist name, See all, and no shelf when the artist has no other albums', async () => {
  const { moreByShelf } = await imp('libpremium.js');
  const seen = []; const ctx = { S: { auth: { role: 'admin' } }, openAlbum: a => seen.push(['open', a.album]), seeAll: (t, l) => seen.push(['all', t, l.map(a => a.album)]) };
  const cur = AL('Night Circuits', 'Glass Harbor Signal');
  assert.equal(moreByShelf(ctx, cur, [cur]), null);
  assert.equal(moreByShelf(ctx, cur, []), null);
  const el = moreByShelf(ctx, cur, [cur, AL('Static Bloom', 'Glass Harbor Signal', 2021), AL('Low Tide', 'Glass Harbor Signal', 2019)]);
  assert.ok(el.className.includes('pm-shelf'), 'the shared shelf component');
  assert.equal(el.querySelector('h2').textContent, 'More by Glass Harbor Signal');
  assert.deepEqual(el.querySelectorAll('.pm-card .t1').map(x => x.textContent), ['Static Bloom', 'Low Tide']);
  assert.ok(el.querySelector('.pm-row'), 'scrolls sideways like the others (wheel handler lives on the row)');
  el.querySelector('.all').dispatchEvent(ev('click')); assert.deepEqual(seen.at(-1), ['all', 'More by Glass Harbor Signal', ['Static Bloom', 'Low Tide']]);
  el.querySelector('.pm-card').dispatchEvent(ev('click')); assert.deepEqual(seen.at(-1), ['open', 'Static Bloom']);
});

async function albumPageText(albumsReply) {
  doc.body.replaceChildren();
  const calls = [];
  globalThis.fetch = async (url) => {
    const u = String(url).replace('/api/v1', ''); calls.push(u); let body = '[]';
    if (u.startsWith('/library/home')) body = JSON.stringify({ jump: [{ album: AL('Night Circuits', 'Glass Harbor Signal'), lastPlayed: new Date().toISOString(), plays: 5 }], recent: [{ album: AL('Night Circuits', 'Glass Harbor Signal'), lastPlayed: null, plays: 0 }], rediscover: [] });
    else if (u.startsWith('/library/albums')) body = JSON.stringify(albumsReply);
    else if (u.startsWith('/library/tracks')) body = JSON.stringify([{ id: 11, title: 'Copper Tide', artist: 'Glass Harbor Signal', album: 'Night Circuits', durationMs: 275000, trackNo: 1 }]);
    return { ok: !(albumsReply === 'fail' && u.startsWith('/library/albums')), status: albumsReply === 'fail' && u.startsWith('/library/albums') ? 500 : 200, json: async () => JSON.parse(body), text: async () => body };
  };
  const { libraryView } = await imp('library.js');
  const S = { auth: { role: 'admin' }, now: null, zones: [], libTab: null, libTabC: null };
  const v = libraryView(S, {}); v.el.getClientRects = () => [{ width: 900, height: 700 }]; doc.body.append(v.el); await v.reload(); await wait(40);
  const card = [...v.el.querySelectorAll('.pm-card')].find(c => c.textContent.includes('Night Circuits')); card.dispatchEvent(ev('click', { target: card })); await wait(60);
  return { page: v.el.querySelector('.pm-albpage'), calls };
}

test('the real album page: songs first, then More by <artist> with the other albums; hidden when there are none or the lookup fails', async () => {
  let { page, calls } = await albumPageText([AL('Night Circuits', 'Glass Harbor Signal'), AL('Static Bloom', 'Glass Harbor Signal', 2021)]);
  assert.ok(page, 'album page');
  assert.ok(calls.some(c => c.startsWith('/library/albums?artist=Glass%20Harbor%20Signal')), 'asks for the album artist\'s albums');
  assert.ok(page.textContent.includes('More by Glass Harbor Signal')); assert.ok(page.textContent.includes('Static Bloom'));
  assert.equal(page.querySelectorAll('.pm-shelf .pm-card').length, 1, 'the open album is not in its own shelf');
  assert.ok(page.textContent.indexOf('Copper Tide') < page.textContent.indexOf('More by'), 'under the song list');
  ({ page } = await albumPageText([AL('Night Circuits', 'Glass Harbor Signal')]));
  assert.ok(page && !page.textContent.includes('More by'), 'only album: no shelf');
  ({ page } = await albumPageText('fail'));
  assert.ok(page && page.textContent.includes('Copper Tide') && !page.textContent.includes('More by'), 'lookup failure: the page still opens');
});
