import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { favoriteAlbums, genreCards, yearCards, playlistCards, HOME_MAX } from '../../src/WavWiz.Server/wwwroot/premium/homerows.js';

const root = path.resolve('src/WavWiz.Server/wwwroot/premium');
const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const api = fs.readFileSync(path.resolve('src/WavWiz.Server/Api/LibraryApi.cs'), 'utf8');

const range = n => Array.from({ length: n }, (_, i) => i);

test('Home rows hold up to 32 items (HOME_MAX), not 16', () => {
  assert.equal(HOME_MAX, 32);
  const fav = { albums: range(40).map(i => ({ artist: 'A' + i, album: 'Al' + i })), tracks: [] };
  assert.equal(favoriteAlbums(fav).length, 32);
  assert.equal(favoriteAlbums({ albums: fav.albums.slice(0, 20), tracks: [] }).length, 20);
  const cats = range(40).map(i => ({ name: 'Genre ' + String.fromCharCode(65 + (i % 26)) + i, albums: i, tracks: i }));
  assert.equal(genreCards(cats).length, 32);
  const years = range(40).map(i => ({ name: String(1970 + i), albums: 1, tracks: 1 }));
  assert.equal(yearCards(years).length, 32);
  assert.equal(yearCards(years)[0].name, '2009', 'newest year first');
  const pls = range(40).map(i => ({ id: i, name: 'P' + i, count: 3 }));
  assert.equal(playlistCards(pls).length, 32);
});

test('Home asks /library/home for 32 per shelf, and the server honours ?limit (default stays 16)', () => {
  assert.match(app, /import \{[^}]*HOME_MAX[^}]*\} from '\.\/homerows\.js'/);
  assert.ok(app.includes("safe('/library/home?limit=' + HOME_MAX)"));
  assert.match(api, /MapGet\("\/library\/home", \(int\? limit\) =>/);
  assert.match(api, /Math\.Clamp\(limit \?\? 16, 1, 60\)/);
});

test('Favorites, Genres, Years and Your playlists still render when /library/home failed or Recently added is empty', () => {
  const start = app.indexOf('function homeShelves()');
  const body = app.slice(start, app.indexOf('const HLISTS', start));
  const failLine = body.split('\n').find(l => l.includes('if (d.failed || !(d.recent || []).length)'));
  assert.ok(failLine, 'early return exists');
  assert.ok(failLine.includes("hNewRows()"), 'early return keeps the four new rows');
  const skel = body.split('\n').find(l => l.includes('if (!d) { loadHome();'));
  assert.ok(skel.includes('hNewRows()'), 'skeleton keeps the four new rows');
  for (const id of ['favorites', 'genres', 'years', 'playlists']) assert.ok(app.includes("hShelf('" + id + "'"), id);
  assert.ok(app.includes("homeExtra('favitems', '/favorites/items')"));
  assert.ok(app.includes("homeExtra('genres', '/library/genres')"));
  assert.ok(app.includes("homeExtra('years', '/library/years')"));
});

test('See all of the stats shelves lists the shelf albums (up to 32 now)', () => {
  assert.match(app, /const albums = \(h\[1\]\(HOME\.d\) \|\| \[\]\)\.map\(x => x\.album\);/);
  assert.match(app, /S\.libList = \{ title: h\[0\], albums \}/);
});

test('no lock emoji remains in the Premium UI; scene lock chips use the outlined SVG lock', () => {
  for (const f of fs.readdirSync(root).filter(f => /\.(js|css|html|svg)$/.test(f))) {
    const s = fs.readFileSync(path.join(root, f), 'utf8');
    assert.ok(!s.includes('\u{1F512}') && !s.includes('\\u{1F512}'), f + ' still has a lock emoji');
  }
  assert.ok(app.includes("opts.push(lockSvg(11) + '<span>Volume Lock</span>')"));
  assert.ok(app.includes("opts.push(lockSvg(11) + '<span>Zone Lock</span>')"));
});
