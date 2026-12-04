// WavWiz 0.8.1 (t2706u): the Last.fm setup says the user needs their own Last.fm API key and links where to create one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const js = process.env.JS_DIR || new URL('../../src/WavWiz.Server/wwwroot/js', import.meta.url).pathname;
test('0.8.1: Last.fm setup notes that an own API key is needed, with the create link (until connected)', () => {
  const s = readFileSync(`${js}/history.js`, 'utf8');
  assert.match(s, /st\.connected \? null : h\('p', \{ class: 'small dim lastfm-keynote' \}, 'You need your own Last\.fm API key: WavWiz does not include one\./);
  assert.match(s, /h\('a', \{ href: 'https:\/\/www\.last\.fm\/api\/account\/create', target: '_blank', rel: 'noopener' \}/);
});
