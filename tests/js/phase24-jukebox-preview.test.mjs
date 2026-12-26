// HWMP-98: Premium Jukebox - Open big screen launches the real classic Modern / Retro CD kiosk (/?jukebox=tv), a live Screen preview
// card on the Jukebox page (desktop + phone), and Votes to skip next to Vote to skip.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const www = path.resolve('src/WavWiz.Server/wwwroot');
const rd = f => fs.readFileSync(path.join(www, f), 'utf8');
const src = f => fs.readFileSync(path.resolve('src', f), 'utf8');

test('Open big screen opens the classic kiosk /?jukebox=tv, not the view-only /jukebox.html TV board', () => {
  const jb = rd('premium/jb5.js');
  assert.ok(jb.includes("const BIG_PATH = '/?jukebox=tv';"));
  assert.ok(!jb.split('\n').some(l => !l.trim().startsWith('//') && l.includes('/jukebox.html')), 'no bare TV board link any more');
  assert.match(jb, /const path = BIG_PATH;/);
  assert.match(jb, /window\.open\(path, 'wavwiz-jukebox'\)/);
  assert.match(jb, /linkPopover\(at, await lanLink\(path\), opened\)/, 'the shown / copied link is the kiosk link');
  assert.match(jb, /async function copyLink\(btn\)[\s\S]*lanLink\(BIG_PATH\)/);
  assert.match(rd('premium/app.js'), /v === 'copy' \? jb5\.copyLink\(a\)/);
});

test('/?jukebox=tv keeps the classic UI (the kiosk) on desktop and phone, and the desktop app opens it in the browser', () => {
  const boot = rd('premium/boot.js');
  assert.match(boot, /const jbDisplay = q\.get\('jukebox'\) === 'tv';/);
  assert.match(boot, /const classic = tv \|\| jbDisplay \|\|/);
  const ui = src('WavWiz.PlayerCore/UiUrl.cs');
  assert.match(ui, /t\.AbsolutePath == "\/" && System\.Text\.RegularExpressions\.Regex\.IsMatch\(t\.Query, @"\[\?&\]jukebox=tv\(&\|\$\)"\)/);
});

test('Screen preview: live same-origin iframe of the kiosk, scaled, no pointer trap, kept across re-renders', () => {
  const jb = rd('premium/jb5.js');
  assert.match(jb, /data-jb5host="preview"/);
  assert.match(jb, /data-jb5pvslot/);   // HWMP-121: the card only holds a slot; the iframe lives in a fixed layer on <body>
  assert.match(jb, /ifr\.src = '\/\?jukebox=tv&preview=1';/);
  assert.match(jb, /const PV_W = 1280, PV_H = 720;/);
  assert.match(jb, /style\.transform = 'scale\(' \+ \(r\.width \/ PV_W\) \+ '\)'/);
  assert.match(jb, /if \(k\.startsWith\('preview'\)\) \{ paintPreview\(kept\)/, 'the kept preview node (and its iframe) is reused on re-render');
  assert.match(jb, /data-jb5copy2/, 'Copy link beside the preview');
  assert.match(jb, /jb5pva[\s\S]*data-v="big">Open big screen/, 'Open big screen beside the preview');
  const css = rd('premium/premium.css');
  assert.match(css, /\.jb5pvlayer iframe\{[^}]*pointer-events:none/);
  assert.match(css, /\.jb5pvlayer iframe\{[^}]*width:1280px;height:720px/);
  // pages: desktop replaces the old mock party screen, phone gets the card too
  const app = rd('premium/app.js');
  assert.match(app, /'<div class="g2"><div>' \+ jb5\.previewHtml\(\) \+ '<\/div>'/);
  assert.ok(!app.includes('<div class="tv"><div class="bg"'), 'old mock screen removed');
  assert.match(jb, /previewHtml\(\) \+ rulesHtml\(\) \+/);
  assert.match(jb, /class="seg jb5pvseg"/, 'phone can switch Modern / Retro CD from the preview');
});

test('Preview mode of the kiosk: shown while the Jukebox is off, no fullscreen, no Getting started; only framable by WavWiz itself', () => {
  const k = rd('js/jukebox-kiosk.js');
  assert.match(k, /export const PREVIEW = /);
  assert.match(k, /if \(PREVIEW && !kiosk\) openKiosk\(S\)/);
  assert.match(k, /if \(!st\.running && !PREVIEW\) \{ closeKiosk\(\); return; \}/);
  assert.match(k, /if \(!PREVIEW\) goFull\(\);/);
  assert.match(k, /player \|\| PREVIEW \|\| !document\.fullscreenEnabled/);
  assert.match(rd('js/main.js'), /if \(JB_PREVIEW\) return;/);
  const host = src('WavWiz.Server/Host/WavWizServer.cs');
  assert.match(host, /X-Frame-Options"\] = JbPreview\(c\.Request\) \? "SAMEORIGIN" : "DENY"/);
  assert.match(host, /JbPreview\(c\.Request\) \? "[^"]*frame-ancestors 'self'/);
  assert.match(host, /r\.Query\["jukebox"\] == "tv" && r\.Query\["preview"\] == "1"/);
});

test('Votes to skip: stepper next to Vote to skip, saved as votesNeeded (server clamps 1-50) and re-read from the server', () => {
  const jb = rd('premium/jb5.js');
  assert.match(jb, /data-jb5host="rules"/);
  const vote = jb.indexOf('<b>Vote to skip<\/b>');
  const vn = jb.indexOf('data-vninput');
  const sw = jb.indexOf('data-votesw');
  assert.ok(vote > 0 && vn > vote && sw > vn, 'Votes to skip sits between the Vote to skip label and its switch');
  assert.match(jb, /put\(\{ votesNeeded: n \}/);
  assert.match(jb, /put\(\{ voteSkip: vs \}/);
  assert.match(jb, /back\.votesNeeded/);
  assert.match(jb, /const VMIN = 1, VMAX = 50;/);
  assert.match(rd('premium/app.js'), /jb5\.rulesHtml\(\) \+/);
  assert.match(src('WavWiz.Server/Features/JukeboxService.cs'), /c\.VotesNeeded = Math\.Clamp\(c\.VotesNeeded, 1, 50\)/);
});
