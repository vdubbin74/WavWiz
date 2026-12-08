// 0.8.3: remote (Navidrome / Subsonic) songs can be added to saved WavWiz playlists (mixed with local). The client no longer blocks them,
// and a saved remote song keeps its location when the playlist is reordered.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const dir = (process.env.JS_DIR || new URL('../../src/WavWiz.Server/wwwroot/js/', import.meta.url).pathname).replace(/\/?$/, '/');
const ui = readFileSync(dir + 'ui.js', 'utf8'), pl = readFileSync(dir + 'playlists.js', 'utf8');
test('no client-side "remote songs cannot go in playlists" block remains', () => {
  for (const s of [ui, pl]) { assert.ok(!s.includes('REMOTE_PL_MSG')); assert.ok(!/isRemoteRef\([^)]*\)\s*(\?\s*toast|return toast)/.test(s)); }
  assert.ok(!/disabled: isRemoteRef/.test(ui));
});
test('reorder sends the remote song location back to the server', () => {
  assert.match(pl, /x\.kind === 'remote' \? \{ kind: 'remote', location: x\.location/);
});
