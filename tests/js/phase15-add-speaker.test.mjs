import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Dec 20 2026 (Trevor): the Add a speaker popover jumped when switching tabs; Add to was a raw native <select>;
// already-added speakers (Show added) had no Remove. Also the desktop top search dropdown threw
// "Cannot access 'wantLocal' before initialization" (TDZ from f3dfd0b).
const prem = path.resolve('src/WavWiz.Server/wwwroot/premium');
const panels = fs.readFileSync(path.join(prem, 'panels.js'), 'utf8');
const css = fs.readFileSync(path.join(prem, 'premium.css'), 'utf8');
const app = fs.readFileSync(path.join(prem, 'app.js'), 'utf8');
const addPanel = panels.slice(panels.indexOf('async function addSpeakerPanel('), panels.indexOf('// ---------------- Backup'));

test('Add a speaker popover is placed once and keeps its top-left corner on later repaints (tab clicks)', () => {
  assert.match(addPanel, /fit: place \} = panel\('Add a speaker', at\)/);
  assert.match(addPanel, /if \(!pin \|\| pinW !== innerWidth \|\| pinH !== innerHeight \|\| \(!pinned && st\.busy !== 'search'\)\) \{/, 'placed on open, pinned once the first search is done, re-placed only on resize');
  assert.match(addPanel, /pin = \{ left: p\.style\.left, top: p\.style\.top \}; pinW = innerWidth; pinH = innerHeight; if \(st\.busy !== 'search'\) pinned = true;/);
  assert.match(addPanel, /if \(t \+ h > limit\) t = Math\.max\(topMin, limit - h\);/, 'kept above the bottom Now Playing bar');
  assert.match(addPanel, /if \(limit - t < want\) t = Math\.max\(topMin, limit - want\);/, 'uses the room above the click when the space down to the bar is short');
  assert.match(addPanel, /p\.style\.left = pin\.left; p\.style\.top = pin\.top;/);
  // repaints go through the pinning fit, never straight to placeAt
  assert.ok(!/\bplace\(\)/.test(addPanel.replace(/place\(\); measureLimit\(\);/, '')), 'place() only inside the first-placement branch');
  assert.match(addPanel, /p\.style\.maxHeight = Math\.max\(240, limit - t\) \+ 'px'; p\.style\.overflowY = 'auto';/, 'a pinned popover that grows scrolls inside instead of moving');
  assert.match(addPanel, /r\.top > innerHeight \/ 2 && r\.top < b\) b = r\.top - 8;/, 'the bottom bar top is the lower limit');
});

test('Add to zone uses a Premium dark picker, not a native <select>', () => {
  assert.ok(!/<select[^>]*data-zone/.test(addPanel), 'no native select');
  assert.match(addPanel, /data-pickbtn aria-haspopup="listbox" aria-expanded="/);
  assert.match(addPanel, /<div class="a5pkm" role="listbox"/);
  assert.match(addPanel, /data-zv="/);
  assert.match(addPanel, /\['none', 'Unassigned \(no zone\)'\]/);
  assert.match(addPanel, /\['new', 'New zone…'\]/);
  assert.match(addPanel, /const chooseZone = v => \{ st\.to = v; setPick\(false, true\); \};/);
  assert.match(addPanel, /if \(e\.key === 'Escape'\) \{ e\.preventDefault\(\); e\.stopPropagation\(\); return setPick\(false, true\); \}/, 'Escape closes the list, not the popover');
  assert.match(addPanel, /e\.key === 'ArrowDown' \|\| e\.key === 'ArrowUp'/);
  assert.match(css, /html\.pm \.pm-pop \.a5pkm\{display:block;[^}]*background:#171b1f/);
  assert.match(css, /html\.pm \.pm-pop \.a5pk\{position:relative;display:block/);
});

test('Show added: already-added speakers get a Remove button that removes them and refreshes the list', () => {
  assert.match(addPanel, /removable \? '<span class="a5added">Added<\/span><button type="button" class="btn sm a5rm" data-remove="' \+ esc\(id\) \+ '">Remove<\/button>'/);
  assert.match(addPanel, /d\.added \|\| !!d\.block, '', !!d\.added\)\)\.join/, 'network: only really added speakers are removable');
  assert.match(addPanel, /inZone\(z\.id\), '', inZone\(z\.id\)\)\)\.join/, 'WavWiz Player / Browser: in a zone = added');
  assert.match(addPanel, /const rm = e\.target\.closest\('\[data-remove\]'\)/);
  assert.match(addPanel, /api\('\/players\/' \+ encodeURIComponent\(st\.kind \+ ':' \+ id\), \{ method: 'DELETE' \}\)/, 'AirPlay / Cast / DLNA: same call as Forget speaker');
  assert.match(addPanel, /api\('\/groups\/' \+ g\.id, \{ method: 'PATCH', body: \{ name: g\.name, deviceIds: g\.deviceIds\.filter\(x => x !== zid\) \} \}\)/, 'local players leave their zone');
  assert.match(addPanel, /toast\('Speaker removed'\); await refreshAll\(\); return search\(false\);/);
});

// Runs the real desktop dropdown search() with stubs: it must not throw and must draw the dropdown.
function runSearch(src) {
  const start = src.indexOf('async function search(input) {');
  const end = src.indexOf('\n}\n', start) + 3;
  const body = src.slice(start, end);
  const drawn = [];
  const input = { value: 'mo', closest: () => ({ getBoundingClientRect: () => ({ left: 0, bottom: 0 }) }) };
  const env = {
    SQ: { seq: 0 }, S: { playlists: [], radio: [], libSearch: null },
    document: { querySelectorAll: () => [], querySelector: () => null, createDocumentFragment: () => ({}) },
    root: { contains: () => true, querySelector: () => null },
    lc: s => String(s).toLowerCase(), localMatches: () => ({ albums: [], artists: [] }),
    srcSel: () => ({ local: true, remote: false }), searchServers: async () => [],
    fetchJson: async () => ({ tracks: [] }), pop: () => drawn.push('pop'), placeBelow: () => {},
    inputSel: () => 'input', I: () => '', esc: s => s, act: () => {}, zp: s => s, render: () => {},
  };
  const f = new Function(...Object.keys(env), body + '\nreturn search;')(...Object.values(env));
  return f(input).then(() => drawn);
}

test('Desktop top search dropdown: wantLocal is declared before show() reads it (no TDZ ReferenceError)', async () => {
  const fn = app.slice(app.indexOf('async function search(input) {'), app.indexOf('\n}\n', app.indexOf('async function search(input) {')));
  const decl = fn.indexOf('const wantLocal = srcSel().local');
  assert.ok(decl >= 0 && decl < fn.indexOf('const show = (r, note) =>'), 'declared before show()');
  assert.equal((fn.match(/const wantLocal/g) || []).length, 1);
  assert.ok(fn.indexOf('show(null, \'Searching…\')') > decl);
  const drawn = await runSearch(app);
  assert.ok(drawn.length >= 1, 'dropdown drawn');
});

test('Desktop top search dropdown: the old declaration order really threw the TDZ error', async () => {
  const declLine = "  const wantLocal = srcSel().local;   // Remote only in the Source picker: local songs / albums / artists / playlists / radio stay out\n";
  const fixed = app.replace(declLine, '');
  const old = fixed.replace('  const rem = []; let local = null, note = null, pending = 0, localDone = false;\n', '  const rem = []; let local = null, note = null, pending = 0, localDone = false;\n' + declLine);
  await assert.rejects(runSearch(old), /wantLocal/);
});

test('Add to list opens upward when there is not enough room below, and is capped so every option stays visible', () => {
  assert.match(addPanel, /const up = below < need && above > below;/);
  assert.match(addPanel, /pk\.classList\.toggle\('up', up\);/);
  assert.match(addPanel, /if \(need > room\) m\.style\.maxHeight = Math\.floor\(room\) \+ 'px';/);
  assert.match(css, /html\.pm \.pm-pop \.a5pkm\{display:block;position:absolute;left:0;right:0;top:calc\(100% \+ 4px\)/);
  assert.match(css, /html\.pm \.pm-pop \.a5pk\.up \.a5pkm\{top:auto;bottom:calc\(100% \+ 4px\)\}/);
  assert.match(addPanel, /list\.style\.maxHeight = Math\.max\(96, list\.offsetHeight - over\)/, 'found list scrolls on its own so Add to stays in view');
});
