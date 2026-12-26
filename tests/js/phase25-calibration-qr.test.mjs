// HWMP-114: Premium Calibration - desktop Phone QR / link opens the built-in Premium phone calibration (/?cal=CODE) instead of the legacy
// calmic.html, a "Speakers to calibrate" checklist (Select all / None, zone pre-check, choice carried to the phone), QR card stays inside its
// card, and the three bottom shortcut pills are gone from Settings › Zones & speakers.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const www = path.resolve('src/WavWiz.Server/wwwroot');
const rd = f => fs.readFileSync(path.join(www, f), 'utf8');
const src = f => fs.readFileSync(path.resolve('src/WavWiz.Server', f), 'utf8');
const I = () => '<svg></svg>';

test('Desktop Phone QR / link lands on Premium /?cal=CODE, not /calmic.html', () => {
  const api = src('Api/CalPhoneApi.cs');
  assert.match(api, /PremiumUi \? \$"https:\/\/\{host\}:\{httpsPort\}\/\?cal=\{token\}"/);
  assert.match(api, /PremiumUi \? MicTarget\(l\.Token\) : MicPage/);
  assert.match(src('Program.cs'), /CalPhoneApi\.PremiumUi = true;/);
  assert.doesNotMatch(rd('js/tls-setup.js'), /calmic\.html\?/);
  assert.match(rd('js/tls-setup.js'), /calQ \? `https:\/\/\$\{host\}:\$\{https\}\/\?` \+ calQ/);
  const redir = rd('js/calredirect.js');
  assert.match(redir, /if \(tv && \/\^\[A-Za-z0-9\]\{6\}\$\/\.test\(cal\)/, 'only TV browsers still go to the legacy mic page');
  assert.match(rd('calmic.html'), /<script src="\/js\/calpremium\.js"><\/script>/, 'external script (mic page CSP blocks inline scripts)');
  assert.match(rd('js/calpremium.js'), /location\.replace\('\/\?cal='/);
  const boot = rd('premium/boot.js');
  assert.match(boot, /startLinkedCalibration\(document\.getElementById\('app'\), calCode\)/);
  assert.ok(boot.indexOf('startLinkedCalibration') < boot.indexOf("await import('./app.js')"), 'link page never starts the app (phone never joins as a speaker)');
});

test('premiumCalUrl rewrites a legacy calmic address to Premium', async () => {
  globalThis.location = { href: 'http://127.0.0.1:48538/' };
  const { premiumCalUrl } = await import(path.join(www, 'premium/cal5-ui.js'));
  assert.equal(premiumCalUrl('https://192.168.1.50:47943/calmic.html?cal=ABC234', 'ABC234', true), 'https://192.168.1.50:47943/?cal=ABC234');
  assert.equal(premiumCalUrl('http://192.168.1.50:47942/c/ABC234', 'ABC234', false), 'http://192.168.1.50:47942/c/ABC234');
});

test('Speaker checklist: Select all / None, zone pre-check, and the choice is stored with the phone link', () => {
  const ui = rd('premium/cal5-ui.js'), cal = rd('premium/cal5.js');
  assert.match(ui, /Speakers to calibrate/);
  assert.match(ui, /data-c5="selall">Select all</);
  assert.match(ui, /data-c5="selnone">None</);
  assert.match(cal, /if \(k === 'selall'\)/);
  assert.match(cal, /if \(k === 'selnone'\) \{ st\.sel\.clear\(\); return paint\(\); \}/);
  assert.match(cal, /st\.sel = new Set\(\(g \? members : zs\)\.filter\(z => z\.id !== st\.ref\)/, 'Calibrate zone pre-checks that zone only');
  assert.match(cal, /ref: pick\.ref, ids: pick\.ids/);
  assert.match(api(), /l\.SpeakerIds = ids/);
  assert.match(api(), /p\["picked"\]/);
  assert.match(cal, /if \(lp && Array\.isArray\(lp\.picked\)\) st\.sel = new Set/, 'phone pre-checks the desktop choice');
  function api() { return src('Api/CalPhoneApi.cs'); }
});

test('Results: low-confidence speakers can still be ticked and saved; reference has no checkbox', async () => {
  const { calResultsHtml } = await import(path.join(www, 'premium/cal5-ui.js'));
  const props = [
    { zoneId: 1, zoneName: 'PCBOXV3D', proposedLatencyMs: 0, confidence: 1, commit: true, isReference: true },
    { zoneId: 2, zoneName: 'Kitchen', proposedLatencyMs: 0, confidence: 0.2, commit: false },
  ];
  const html = calResultsHtml({ props, keep: new Map([[1, true], [2, false]]), messages: [], isLowConfidence: p => !p.commit, confText: () => 'low', I });
  assert.doesNotMatch(html, /aria-disabled/);
  assert.equal((html.match(/data-c5="keep"/g) || []).length, 1);
  assert.match(html, /data-c5="commit"/);
});

test('QR card text and URL stay inside the card', () => {
  const css = rd('premium/premium.css');
  assert.match(css, /html\.pm \.cal5 \.c5qrrow>div\{min-width:0;max-width:100%;overflow-wrap:anywhere\}/);
  assert.match(css, /html\.pm \.cal5 \.c5urlbox \.mono\{[^}]*min-width:0;white-space:normal/);
});

test('Settings › Zones & speakers no longer shows the three bottom shortcut pills', () => {
  const app = rd('premium/app.js');
  assert.ok(!app.includes('Now on the Jukebox page</small>'));
  assert.ok(!app.includes('Now in Library › Inputs</small>'));
  assert.ok(!/<div class="links">/.test(app));
});
