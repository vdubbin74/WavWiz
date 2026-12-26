// HWMP-133 (Trevor, Dec 21 2026, 0.1.12 on the 300% 4K TV): Speakers popover density, darker frosted popovers, Queue volume slider,
// themed dropdowns instead of native <select>, Play after loopback, Edit scene footer + - / + slider buttons, Jukebox Wi-Fi badge placement.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
const W = path.resolve('src/WavWiz.Server/wwwroot');
const rd = p => fs.readFileSync(path.join(W, p), 'utf8');

test('Speakers popover: one compact row per speaker and a taller popover at 720 px', () => {
  const css = rd('premium/premium.css');
  assert.match(css, /\.spk-pop \.chk-spkrow\{flex-direction:row/);
  assert.match(css, /\.spk-pop\{max-height:calc\(100vh - 104px\)/);
  assert.match(rd('premium/queues5.js'), /chk-spktop/);
});

test('Popovers, panels and sheets use a darker frosted surface (never milky white)', () => {
  const css = rd('premium/premium.css');
  const m = css.match(/html\.pm \.glass\.pm-pop,[^{]*\{[^}]*background:([^;]+);/);
  assert.ok(m, 'dark popover rule');
  assert.match(m[1], /rgba\(17,19,23,var\(--pop-a\)\)/);
  assert.match(css, /--pop-a:clamp\(\.8,/);
});

test('Queue volume: native range inputs are left to the browser (custom track handler skips <input>)', () => {
  const app = rd('premium/app.js');
  const i = app.indexOf("const el = e.target.closest?.(VSL.sel); if (!el) return;");
  assert.ok(i > 0);
  assert.match(app.slice(i, i + 700), /if \(el\.matches\('input'\)\) return;/);
});

test('Every native <select> in Premium gets the themed in-app dropdown; the select stays as the value holder', () => {
  const s = rd('premium/select5.js');
  assert.match(rd('premium/app.js'), /installSelect5\(\)/);
  assert.match(s, /role', 'listbox'/);
  assert.match(s, /dispatchEvent\(new Event\('change', \{ bubbles: true \}\)\)/);
  assert.match(s, /'Escape'/);
  assert.match(s, /ArrowDown/);
  assert.match(s, /pointerdown/);
  const css = rd('premium/premium.css');
  assert.match(css, /select\.dd5-native\{/);
  assert.match(css, /\.dd5-menu \.dd5-o>span\{[^}]*text-overflow:ellipsis/);
  // the selects that exist in Premium are plain single selects (the helper upgrades all of them)
  for (const f of ['sched5.js', 'zone5.js']) assert.doesNotMatch(rd('premium/' + f), /<select[^>]*multiple/);
});

test('Edit scene: spaced footer buttons and - / + fine-tune buttons on each speaker volume slider', () => {
  const s = rd('premium/sched5.js'), css = rd('premium/premium.css');
  assert.match(s, /class="sc5pm" data-spm="-1"/);
  assert.match(s, /class="sc5pm" data-spm="1"/);
  assert.match(s, /data-spm\]'\)/);
  assert.match(css, /html\.pm \.sc5 \.sc5b\{[^}]*gap:10px 12px/);
  assert.match(css, /html\.pm \.pm-pop\.sc5\{width:480px/);
});

test('Play after loopback: bare POST /stream/play restarts a non-empty stopped queue', () => {
  const cs = fs.readFileSync(path.resolve('src/WavWiz.Server/Api/PlaybackApi.cs'), 'utf8');
  assert.match(cs, /b\.Str\("kind"\) == null\) && cd\.Queue\(\)\.Count > 0/);
});

test('Modern Jukebox: Join Wi-Fi badge sits in the bottom-right join row, left of the song QR; troubleshooting lines removed', () => {
  const k = rd('js/jukebox-kiosk.js'), css = rd('jukebox.css');
  assert.match(k, /wifiBadge, jQr\)\)/);
  assert.doesNotMatch(k, /'No app, no login'/);
  assert.doesNotMatch(k, /JUKEBOX_FIREWALL_HINT\)\)/);
  assert.ok(k.indexOf("const wifiBadge = h(") < k.indexOf('wifiBadge, jQr'), 'badge declared before use');
  assert.match(css, /\.jb-stage \.jb-wificorner\{position:static;/);
});
