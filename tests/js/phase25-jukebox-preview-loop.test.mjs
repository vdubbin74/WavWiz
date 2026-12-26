// HWMP-121: Jukebox Screen preview - no classic-shell flash on Retro / Modern, no refresh loop when leaving and re-entering Jukebox,
// classic shell hidden before first paint on /?jukebox=tv, and no visualizer background behind the Jukebox settings page.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const www = path.resolve('src/WavWiz.Server/wwwroot');
const rd = f => fs.readFileSync(path.join(www, f), 'utf8');

test('Leaving and re-entering Jukebox cannot reload the preview: the iframe lives outside #app and is never re-created by a render', () => {
  const jb = rd('premium/jb5.js');
  assert.ok(!/<iframe/.test(jb.split('\n').filter(l => !l.trim().startsWith('//')).join('\n')), 'no iframe in the Jukebox page markup (it would be torn down when the page is rebuilt)');
  assert.match(jb, /document\.body\.append\(pvLayer\)/, 'the preview layer is attached to <body>, outside #app');
  assert.match(jb, /if \(pvLayer && pvLayer\.isConnected\) return pvLayer;/, 'the layer / iframe is created once');
  assert.match(jb, /if \(h !== kept\) h\.replaceWith\(kept\)/, 'a kept card is never replaced with itself');
  assert.match(jb, /placePreview\(\);\s*\/\/ HWMP-121: show the kept preview/, 'every mount places or hides the kept preview');
});

test('Toggling Retro / Modern only changes the kiosk inside the kept preview (no reload, no new iframe)', () => {
  const jb = rd('premium/jb5.js');
  assert.equal((jb.match(/ifr\.src = /g) || []).length, 1, 'the preview src is set once, when the iframe is created');
  assert.ok(!/jbstyle[\s\S]{0,200}(reload|\.src\s*=)/.test(jb), 'style changes never reload the preview');
  const app = rd('premium/app.js');
  assert.match(app, /case 'jbstyle': return api\('\/jukebox\/config', \{ method: 'PUT', body: \{ style: a\.dataset\.v \} \}\)/);
});

test('Classic index.html with ?jukebox=tv hides the classic shell before first paint (CSP allows the external script)', () => {
  const html = rd('index.html');
  const i = html.indexOf('/js/jbprehide.js'), j = html.indexOf('/premium/premium.css');
  assert.ok(i > 0 && i < j, 'jbprehide.js is loaded synchronously in <head> before stylesheets');
  assert.match(html, /<script src="\/js\/jbprehide\.js"><\/script>/);
  assert.ok(!/<script>[^<]*jb-prehide/.test(html), 'no inline script (blocked by CSP script-src self)');
  assert.match(html, /html\.jb-prehide #app[^{]*\{visibility:hidden!important\}/);
  assert.match(rd('js/jbprehide.js'), /get\('jukebox'\) === 'tv'\) document\.documentElement\.classList\.add\('jb-prehide'\)/);
  const k = rd('js/jukebox-kiosk.js');
  assert.match(k, /document\.body\.classList\.add\('jb-kiosk'\); document\.documentElement\.classList\.remove\('jb-prehide'\);/, 'shown again once the kiosk is up');
  assert.match(k, /DISPLAY && !PREVIEW && !st\?\.running && !kiosk\) document\.documentElement\.classList\.remove\('jb-prehide'\)/, 'big screen with the Jukebox off still shows its page');
});

test('The Jukebox settings page has no visualizer background (standard Premium surface)', () => {
  for (const f of ['premium/app.js', 'premium/jb5.js']) assert.ok(!rd(f).includes('class="jbvz"'), f + ' does not render the Jukebox visualizer background');
});
