// 0.8.0 rebuild list: medium layout gate, server OS helpers, Linux share / network wording, phone checklist CSS.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { installDom } from './minidom.mjs';
installDom();

const www = process.env.WWW_DIR || new URL('../../src/WavWiz.Server/wwwroot', import.meta.url).pathname;
const js = process.env.JS_DIR || join(www, 'js');
const rd = (p, root = www) => readFileSync(join(root, p), 'utf8');

const { layoutWidth, isMedium, MEDIUM_MIN, MEDIUM_MAX } = await import(join(js, 'panels.js'));
const { serverOs, isWindowsServer, isLinuxServer, rememberServerOs } = await import(join(js, 'serveros.js'));

test('isMedium is 901–1279 layout px and ignores a phone-width window even when zoomed out', () => {
  assert.equal(MEDIUM_MIN, 901);
  assert.equal(MEDIUM_MAX, 1279);
  assert.equal(isMedium(900), false);
  assert.equal(isMedium(901), true);
  assert.equal(isMedium(1000), true);
  assert.equal(isMedium(1150), true);
  assert.equal(isMedium(1279), true);
  assert.equal(isMedium(1280), false);
  assert.equal(layoutWidth(1400, 1.25), 1120);
  assert.equal(isMedium(1400, 1.25), true);   // Display size zoom counts
  assert.equal(isMedium(800, 0.5), false);    // raw inner width <= 900 stays the phone layout
});

test('serverOs defaults to windows, and rememberServerOs fills document.dataset', () => {
  assert.equal(serverOs(undefined), 'windows');
  assert.equal(isWindowsServer(), true);
  assert.equal(isLinuxServer({ serverOs: 'linux' }), true);
  assert.equal(isWindowsServer({ serverOs: 'linux' }), false);
  assert.equal(serverOs({ serverOs: 'other' }), 'other');
  const html = globalThis.document?.documentElement;
  if (html) {
    rememberServerOs({ serverOs: 'linux' });
    assert.equal(html.dataset.serverOs, 'linux');
    assert.equal(isWindowsServer(), false);
    assert.equal(isLinuxServer(), true);
    rememberServerOs({ serverOs: 'windows' });
    assert.equal(html.dataset.serverOs, 'windows');
    assert.equal(isWindowsServer(), true);
  }
});

test('Settings and Network copy swap Windows-only text on Linux', () => {
  const settings = rd('js/settings.js');
  assert.match(settings, /isWindowsServer\(S\.auth\)/);
  assert.match(settings, /linuxShareCard/);
  assert.match(settings, /sudo wavwiz-server add-share/);
  assert.match(settings, /placeholder: win \? 'D:\\\\Music/);
  assert.match(settings, /docs\/LINUX-SHARES\.md/);
  assert.match(settings, /sudo wavwiz-server https/);
  const diag = rd('js/diag.js');
  assert.match(diag, /if \(!win\) return null/);
  assert.match(diag, /wavwiz-firewall\.sh/);
  assert.match(diag, /WavWiz only opens its firewall ports on Private networks/);
  assert.match(diag, /win \? 'WavWiz only opens its firewall ports/);
  const air = rd('js/airplayout.js');
  assert.match(air, /AirPlay 2 speaker output is Windows only/);
  const pin = rd('js/settingsui.js');
  assert.match(pin, /isWindowsServer\(\) \? ' For a fully locked Windows PC/);
  // Remote libraries: do not mention Windows DPAPI when the server is Linux.
  // remoteCard is a top-level function (no S in scope); it must use isWindowsServer() (dataset / auth argument), not S.auth.
  const remote = settings.slice(settings.indexOf('function remoteCard()'), settings.indexOf('\nfunction linuxShareCard()'));
  assert.match(remote, /isWindowsServer\(\) \? 'The password is encrypted by Windows for the WavWiz service on this PC and is never shown again\.'/);
  assert.doesNotMatch(remote, /\bS\.auth\b/);
  assert.match(settings, /The password is stored encrypted on this server and is never shown again\./);
});

test('phone checklist fix is gated on html.handset / html.phonelook, not width alone', () => {
  const css = rd('app.css');
  assert.match(css, /html\.handset #app>\.desk\[data-view=now\]>#p-now,\s*html\.phonelook #app>\.desk\[data-view=now\]>#p-now\{/s);
  assert.match(css, /overflow:auto !important;/);
  assert.match(css, /html\.handset #p-now>\.np-phone-full,\s*html\.phonelook #p-now>\.np-phone-full\{[^}]*height:auto !important;[^}]*min-height:min-content/s);
  assert.match(css, /html\.handset #p-now>\.checklist,\s*html\.phonelook #p-now>\.checklist\{/s);
  assert.match(css, /z-index:3/);
  assert.match(css, /pointer-events:auto/);
  // The width media query must not be the only gate for this fix (it remains for the phone NP layout itself).
  const fix = css.slice(css.indexOf('/* 0.8.0: on a real phone'));
  assert.match(fix, /Never gate this\s+on width alone/);
  assert.doesNotMatch(fix.slice(0, 800), /@media\(max-width/);
});

test('Option C medium layout is in production CSS and applied from main.js', () => {
  const css = rd('app.css');
  assert.match(css, /\.desk\.medium\{/);
  assert.match(css, /\.desk\.medium\.roomy,\s*\.desk\.medium\.tight\{ --rightw:30px; \}/);
  assert.match(css, /\.desk\.medium \.nowcol\.np12\{ display:contents !important; \}/);
  assert.match(css, /\.desk\.medium \.libpanel\{/);
  assert.match(css, /grid-area:1\/1\/2\/2 !important/);
  assert.match(css, /grid-area:2\/1\/3\/2 !important/);
  assert.match(css, /display:contents !important/);
  const main = rd('js/main.js');
  assert.match(main, /desk\.classList\.toggle\('medium', medium\)/);
  assert.match(main, /isMedium\(window\.innerWidth, z\)/);
});

test('phone seek times sit below the bar on html.handset / html.phonelook, not width alone', () => {
  const css = rd('app.css');
  assert.match(css, /html\.handset #p-now \.np-phone-progress,\s*html\.phonelook #p-now \.np-phone-progress\{/);
  assert.match(css, /html\.handset #p-now \.np-phone-times,\s*html\.phonelook #p-now \.np-phone-times\{/);
  const start = css.indexOf('/* 0.8.0: elapsed / remaining sit in their own row');
  assert.ok(start >= 0, 'times-fix comment missing');
  const block = css.slice(start, start + 900);
  assert.match(block, /flex-direction:\s*column/);
  assert.match(block, /gap:\s*8px/);
  assert.match(block, /position:\s*static/);
  assert.doesNotMatch(block.slice(0, 900), /@media\(max-width/);
});
