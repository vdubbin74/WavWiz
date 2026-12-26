import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { categorySvg, wrapLabel, coverSvg, initials } from '../../src/WavWiz.Server/wwwroot/js/gencover.js';
import { createLibCache, LIBCACHE_PREFIX } from '../../src/WavWiz.Server/wwwroot/premium/libcache.js';

const www = new URL('../../src/WavWiz.Server/wwwroot/', import.meta.url).pathname;
const read = p => fs.readFileSync(www + p, 'utf8');
const texts = svg => [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map(m => m[1]).filter(t => t !== '♫');

test('generated Year covers show the full 4-digit year, never a single character', () => {
  assert.equal(initials('1998'), '1');   // the old album-initials cover is why a year showed as "1"
  for (const y of ['1998', '2005', '1970']) {
    const t = texts(categorySvg('year', y));
    assert.deepEqual(t, [y]);
  }
});

test('generated Genre covers show the full genre name, wrapped between words, never one letter', () => {
  assert.deepEqual(texts(categorySvg('genre', 'Electronic')), ['Electronic']);
  assert.deepEqual(texts(categorySvg('genre', 'Classic Rock')), ['Classic', 'Rock']);
  const multi = texts(categorySvg('genre', 'Alternative &amp; Indie Rock'.replace('&amp;', '&')));
  assert.equal(multi.join(' ').replace(/&amp;/g, '&'), 'Alternative & Indie Rock');
  assert.deepEqual(wrapLabel('Singer-Songwriter'), ['Singer-Songwriter']);
  assert.ok(texts(categorySvg('genre', 'Jazz')).every(t => t.length > 1));
  // long single words shrink instead of being cut
  const size = +categorySvg('genre', 'Singer-Songwriter').match(/font-weight="700" font-size="([\d.]+)"/)[1];
  assert.ok(size < 13 && size >= 7);
  // original gencover style kept: theme gradient + waves + note, no logo image
  const svg = categorySvg('genre', 'Electronic');
  assert.match(svg, /var\(--accent\)/); assert.match(svg, /<path /); assert.doesNotMatch(svg, /<image|logo/i);
  // album covers unchanged
  assert.match(coverSvg('Low Tide Radio', 'X'), /LT/);
});

test('category generated covers are cached but each copy gets its own gradient ids', () => {
  const a = categorySvg('year', '1998'), b = categorySvg('year', '1998');
  const ida = a.match(/id="([^"]+)"/)[1], idb = b.match(/id="([^"]+)"/)[1];
  assert.notEqual(ida, idb);
  assert.equal(a.replace(/c\w+x\w+/g, ''), b.replace(/c\w+x\w+/g, ''));
});

test('Premium Years / Genres / Folders tiles use the one category picture and the category fallback', () => {
  const lib5 = read('premium/lib5.js'), app = read('premium/app.js');
  assert.match(lib5, /\/api\/v1\/art\/category\?kind=/);
  assert.match(lib5, /data-gk="cat"/);
  assert.match(app, /categorySvg\(el\.dataset\.gcat/);
  assert.ok(app.includes(`[data-gk="cat"]`));
});

test('browsing no longer re-asks the server for art already known to be missing', () => {
  const app = read('premium/app.js');
  assert.doesNotMatch(app, /setInterval\(\(\) => \{ if \(!document\.hidden && ARTQ\.miss\.size\) artRetryMisses/);
  assert.match(app, /if \(known\) \{\s*\/\/ Phase 3/);
});

// ---------- client stale-while-revalidate ----------
function memStorage() {
  const m = new Map();
  return { m, get length() { return m.size; }, key: i => [...m.keys()][i] ?? null, getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => { m.set(k, String(v)); }, removeItem: k => { m.delete(k); } };
}
const resp = (status, body, etag) => ({ status, ok: status >= 200 && status < 300, headers: { get: h => h.toLowerCase() === 'etag' ? etag ?? null : null }, text: async () => body == null ? '' : JSON.stringify(body) });

test('SWR: first load fetches and stores; later loads show the cached list at once and revalidate with the ETag', async () => {
  const st = memStorage(); let calls = [];
  let answer = resp(200, [{ name: '1998' }], '"e1"');
  const c1 = createLibCache({ storage: st, fetch: async (u, init) => { calls.push(init.headers); return answer; } });
  assert.equal(c1.peek('years'), undefined);
  const r = await c1.revalidate('years', '/api/v1/library/years');
  assert.equal(r.changed, true); assert.deepEqual(r.data, [{ name: '1998' }]);
  assert.ok(st.m.has(LIBCACHE_PREFIX + 'years'));

  // a reload: new cache object, same storage -> cached copy available immediately
  const c2 = createLibCache({ storage: st, fetch: async (u, init) => { calls.push(init.headers); return resp(304, null); } });
  assert.deepEqual(c2.peek('years'), [{ name: '1998' }]);
  const r2 = await c2.revalidate('years', '/api/v1/library/years');
  assert.equal(r2.notModified, true); assert.equal(r2.changed, false);
  assert.equal(calls.at(-1)['If-None-Match'], '"e1"');
});

test('SWR: a changed list is reported as changed; unchanged content with a new ETag is not', async () => {
  const st = memStorage(); let answer = resp(200, [1, 2], '"a"');
  const c = createLibCache({ storage: st, fetch: async () => answer });
  await c.revalidate('genres', 'u');
  answer = resp(200, [1, 2], '"b"');
  assert.equal((await c.revalidate('genres', 'u')).changed, false);
  answer = resp(200, [1, 2, 3], '"c"');
  const r = await c.revalidate('genres', 'u');
  assert.equal(r.changed, true); assert.deepEqual(c.peek('genres'), [1, 2, 3]);
});

test('SWR: network errors keep the cached copy; concurrent revalidations share one request', async () => {
  const st = memStorage(); let n = 0;
  const c = createLibCache({ storage: st, fetch: async () => { n++; await new Promise(r => setTimeout(r, 5)); return resp(200, ['x'], '"1"'); } });
  await Promise.all([c.revalidate('recent', 'u'), c.revalidate('recent', 'u')]);
  assert.equal(n, 1);
  const bad = createLibCache({ storage: st, fetch: async () => { throw new Error('offline'); } });
  await assert.rejects(bad.revalidate('recent', 'u'));
  assert.deepEqual(bad.peek('recent'), ['x']);
});

test('SWR: storage quota errors and broken storage never throw', async () => {
  const st = memStorage();
  st.setItem = () => { throw Object.assign(new Error('quota'), { name: 'QuotaExceededError' }); };
  const c = createLibCache({ storage: st, fetch: async () => resp(200, [1], '"1"') });
  const r = await c.revalidate('artists', 'u');
  assert.deepEqual(r.data, [1]); assert.deepEqual(c.peek('artists'), [1]);   // memory cache still works
  const blocked = { get length() { throw new Error('blocked'); }, key() { throw new Error('blocked'); }, getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }, removeItem() { throw new Error('blocked'); } };
  const c2 = createLibCache({ storage: blocked, fetch: async () => resp(200, [2], null) });
  assert.equal(c2.peek('albums'), undefined);
  assert.deepEqual((await c2.revalidate('albums', 'u')).data, [2]);
  // oversized lists stay in memory only
  const st2 = memStorage();
  const big = Array.from({ length: 60000 }, (_, i) => 'album name ' + i);
  const c3 = createLibCache({ storage: st2, fetch: async () => resp(200, big, null) });
  await c3.revalidate('albums', 'u');
  assert.equal(st2.m.has(LIBCACHE_PREFIX + 'albums'), false);
});

test('lib5 draws cached categories first and refreshes them on library changes', () => {
  const lib5 = read('premium/lib5.js'), app = read('premium/app.js');
  assert.match(lib5, /CAT\.peek\(key\)/); assert.match(lib5, /CAT\.revalidate\(key/);
  assert.match(app, /m\.type === 'library'\) lib5\?\.refresh\?\.\(\)/);
  assert.match(app, /albumsSWR\(\)/);
});
