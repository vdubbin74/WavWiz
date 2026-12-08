// 0.8.3: Remote > Artists grid tiles carry the same round accent play button (.tile .tileplay) as Local artist tiles,
// and it plays the artist's remote tracks through the existing {kind:'remote', server, artist} path.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const dir = (process.env.JS_DIR || new URL('../../src/WavWiz.Server/wwwroot/js/', import.meta.url).pathname).replace(/\/?$/, '/');
const src = readFileSync(dir + 'library.js', 'utf8');
const line = src.split('\n').find(l => l.includes('const rartistTile = sid0'));
assert.ok(line, 'rartistTile exists');
const tile = src.slice(src.indexOf('const rartistTile = sid0'), src.indexOf('const rartistTile = sid0') + 700);
assert.match(tile, /class: 'tileart rnd' \}, cover\(a\.artUrl, 'lg rnd'[^)]*\), playBtn\(\{ kind: 'remote', server: sid, artist: a\.id \}, a\.name\)\)/, 'remote artist tile has the play button inside the round photo');
const local = src.slice(src.indexOf('const artistTile = a =>'), src.indexOf('const artistTile = a =>') + 600);
assert.match(local, /playBtn\(ref, a\.name\)/, 'local artist tile keeps its play button');
const pb = src.match(/const playBtn = [^\n]*/)[0];
assert.match(pb, /class: 'tileplay'/, 'playBtn uses .tileplay');
assert.match(pb, /ev\.stopPropagation\(\); playNow\(ref\)/, 'playBtn plays the ref without opening the tile');
console.log('v083rartistplay ok');
