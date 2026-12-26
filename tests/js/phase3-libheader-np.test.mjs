import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// HWMP-91: compact phone Library header (Local / sort / view on the title row, queue switcher in the Library ••• menu) and
// phone full-screen Now Playing (Cover | Visualizer in the top bar, old zone pill gone, queue + speakers in the ••• menu).
const prem = path.resolve('src/WavWiz.Server/wwwroot/premium');
const app = fs.readFileSync(path.join(prem, 'app.js'), 'utf8');
const css = fs.readFileSync(path.join(prem, 'premium.css'), 'utf8');
const fn = (name) => { const i = app.indexOf('function ' + name + '('); assert.ok(i >= 0, name + ' exists'); return app.slice(i, app.indexOf('\n}\n', i) + 3); };

test('phone Library: Local / sort / view sit on the Library title line, only on the Music tab', () => {
  const lib = fn('phoneLibrary');
  assert.match(lib, /<div class="hdr libhdr91"><div class="eyebrow">' \+ eyebrow \+ '<\/div><div class="libhline"><h1>Library<\/h1>' \+ \(music \? phLibTools\(\) : ''\)/);
  assert.ok(!lib.includes('qChip()'), 'no Queue pill in the phone Library header');
  assert.ok(!lib.includes('<div class="srcrow">'), 'the separate source / sort / view row is gone');
  assert.match(lib, /\(music \? '<div class="pills sc3">/, 'category pills still only on Music');
  const tools = fn('phLibTools');
  assert.match(tools, /srcDrop\(\)/);
  assert.match(tools, /data-lb5="sortsheet"/);
  assert.match(tools, /S\.libPill === 'folders' \|\| S\.libPill === 'fav' \? '' :/, 'no view toggle on Folders / Favorites, as before');
  assert.match(tools, /data-lb5="view"/);
});

test('phone Library: title-row controls are handset-gated and the pinned header still wraps the header rows', () => {
  assert.match(css, /html\.handset \.hdr\.libhdr91 \.libhline\{display:flex/);
  assert.ok(!/html\.phonelook[^{]*libhdr/.test(css), 'phone CSS never on html.phonelook');
  // the phone search box is .srch2 (the old .pm-srch selector never matched it, so the phone header rows were not pinned)
  assert.equal((fn('pinLibrary').match(/\.pm-srch, \.srch2, \.t4row, \.srcrow, \.pills, \.lb5tools/g) || []).length, 2);
});

test('Library ••• menu holds the active queue switcher (phone and desktop); desktop header has no Queue chip', () => {
  assert.match(app, /case 'libtools': \{ const r = a\.getBoundingClientRect\(\); return pop\(r\.right - 250, r\.bottom \+ 8, \[\.\.\.libQueueItems\(\), /);
  const q = fn('libQueueItems');
  assert.match(q, /\{ h: 'Queue' \}/);
  assert.match(q, /on: x\.id === aq/);
  assert.match(q, /localStorage\.setItem\('pm\.queue', x\.id\)/);
  assert.match(q, /\+ New queue/);
  const head = fn('libHeadInner');
  assert.ok(!head.includes('qChip()'), 'desktop Library header no longer shows the Queue chip');
});

test('phone Now Playing: Cover | Visualizer is in the top bar, the zone pill and the bottom pill are gone', () => {
  const np = fn('phoneNp');
  assert.match(np, /<div class="nph"><span class="ibtn" data-act="closenp">' \+ I\('down', 20\) \+ '<\/span>' \+ npPill\(\) \+ '<span class="ibtn" data-act="npmore">/);
  assert.ok(!np.includes('zonepick'), 'no legacy zone pill');
  assert.equal((np.match(/npPill\(\)/g) || []).length, 1, 'npPill only once (top bar)');
  assert.match(css, /html\.handset \.nph \.npill\{position:static/);
});

test('Visualizer style picker opens below the pill on the phone', () => {
  const i = app.indexOf("case 'vizpick'");
  const line = app.slice(i, app.indexOf('\n', i));
  assert.ok(!line.includes('r.top - 20'), 'no upward opening');
  assert.match(line, /r\.bottom \+ 8/);
});

test('Now Playing ••• has queue switching and Pick speakers; desktop Now Playing is Queue-first', () => {
  const i = app.indexOf("case 'npmore'");
  const line = app.slice(i, app.indexOf('\n', i));
  assert.match(line, /\.\.\.npQueueItems\(\)/);
  assert.match(line, /label: 'Pick speakers…'.*S\.spkOpen = true/);
  assert.ok(!line.includes('zonepick') && !line.includes('Choose a zone'));
  const desk = fn('pageNp');
  assert.ok(!desk.includes('Playing from'), 'HWMP-97: the top-left Playing from box is gone');
  assert.match(desk, /<div class="tools"><div class="tools-row"><span class="qspk-pill">' \+ queuePillHtml\(S, I, false\) \+ speakerBtnHtml\(S, I\)/, 'HWMP-97: queue + speakers moved to the bottom-right tools (HWMP-128: one split pill in one row)');
  assert.ok(!desk.includes('Playing in'));
});

test('phone Now Playing on tall phones: controls anchored near the tab bar, cover ring and Visualizer stage enlarged', () => {
  const i = css.indexOf('@media (min-height:740px){\n  html.handset .npw .vrow');
  assert.ok(i >= 0);
  const block = css.slice(i, css.indexOf('\n}\n', i));
  assert.match(block, /\.npw \.vrow\{top:auto;bottom:calc\(92px/);
  assert.match(block, /\.npw \.info\{top:auto;bottom:calc\(272px/);
  assert.match(block, /\.ringw \.cov:not\(\.vizc\)/);
  assert.match(block, /\.ringw \.cov\.vizc\{left:2%;top:2%;width:96%/);
});
