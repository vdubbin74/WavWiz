import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Dec 20 2026 (Trevor): the Library search and the top search box still searched remote libraries when Remote was
// unchecked in the Source picker. Both asked every saved remote library (/remote/{sid}/search) whatever the Source
// chips (Local / Remote, stored in wwp.libSources) said. A search now only asks the checked sources.
const prem = path.resolve('src/WavWiz.Server/wwwroot/premium');
const app = fs.readFileSync(path.join(prem, 'app.js'), 'utf8');

const line = prefix => { const i = app.indexOf(prefix); assert.ok(i >= 0, prefix + ' exists'); return app.slice(i, app.indexOf('\n', i)); };
const fnBody = name => { const i = app.indexOf(name); assert.ok(i >= 0, name + ' exists'); return app.slice(i, app.indexOf('\n}\n', i)); };

// the real helpers, run against a fake Source selection
function helpers(sel, sid = 'all', servers = null) {
  const src = [app.slice(app.indexOf('function srcSel()'), app.indexOf('\n}', app.indexOf('function srcSel()')) + 2), line('const srcLocalOnly'), line('const searchRemoteList ='), line('const searchServers =')].join('\n');
  const S = { libSrc: sel }, RM = { sid, servers };
  const calls = [];
  const fetchJson = async u => { calls.push(u); return { servers: [{ id: 'a' }, { id: 'b' }] }; };
  const f = new Function('S', 'RM', 'localStorage', 'fetchJson', src + '\nreturn { searchRemoteList, searchServers };');
  return { ...f(S, RM, { getItem: () => null }, fetchJson), calls };
}
const ids = l => l.map(s => s.id);
const ALL = [{ id: 'a' }, { id: 'b' }];

test('searchRemoteList: only Local checked -> no remote library is searched', () => {
  const h = helpers({ local: true, remote: false });
  assert.deepEqual(h.searchRemoteList(ALL), []);
});

test('searchRemoteList: Remote checked (alone or with Local) -> every saved remote library', () => {
  assert.deepEqual(ids(helpers({ local: true, remote: true }).searchRemoteList(ALL)), ['a', 'b']);
  assert.deepEqual(ids(helpers({ local: false, remote: true }).searchRemoteList(ALL)), ['a', 'b']);
});

test('searchRemoteList: one remote library picked in the Remote browse picker -> only that one; a stale pick falls back to all', () => {
  assert.deepEqual(ids(helpers({ local: true, remote: true }, 'b').searchRemoteList(ALL)), ['b']);
  assert.deepEqual(helpers({ local: true, remote: false }, 'b').searchRemoteList(ALL), []);
  assert.deepEqual(ids(helpers({ local: false, remote: true }, 'gone').searchRemoteList(ALL)), ['a', 'b']);
});

test('searchServers: Remote unchecked -> resolves to [] without even asking /remote/servers', async () => {
  const h = helpers({ local: true, remote: false });
  assert.deepEqual(await h.searchServers(), []);
  assert.deepEqual(h.calls, []);
  const h2 = helpers({ local: true, remote: true });
  assert.deepEqual(ids(await h2.searchServers()), ['a', 'b']);
  assert.deepEqual(h2.calls, ['/remote/servers']);
});

test('Library search results (runSearch, phone typing + Enter): remote libraries only through searchServers, local only while Local is checked', () => {
  const b = fnBody('function runSearch(');
  assert.match(b, /searchServers\(ctl\.signal\)\.then\(list =>/);
  assert.doesNotMatch(b, /fetchJson\('\/remote\/servers'/);
  assert.match(b, /const wantLocal = srcSel\(\)\.local;/);
  assert.match(b, /if \(wantLocal\) fetchJson\('\/library\/searchall\?q=' \+ enc \+ '&limit=' \+ FAST/);
  assert.match(b, /if \(!srcSel\(\)\.local\) \{ f\.full = true; return; \}/);
});

test('desktop top search dropdown (search): remote libraries only through searchServers, local groups only while Local is checked', () => {
  const b = fnBody('async function search(input)');
  assert.match(b, /searchServers\(\)\.then\(list =>/);
  assert.doesNotMatch(b, /fetchJson\('\/remote\/servers'/);
  assert.match(b, /if \(wantLocal\) try \{ local = await fetchJson\('\/library\/searchall/);
  assert.match(b, /if \(wantLocal\) grp\('Playlists'/);
  assert.match(b, /if \(wantLocal\) grp\('Radio'/);
});

test('Retry on a remote library does nothing while Remote is unchecked', () => {
  assert.match(fnBody('function remoteRetry('), /if \(!f \|\| !srcSel\(\)\.remote\) return;/);
});

test('the Source selection is still the Local / Remote chips stored in wwp.libSources', () => {
  assert.match(app, /const SRC_KEY = 'wwp\.libSources';/);
  assert.match(app, /case 'libsrc':/);
});
