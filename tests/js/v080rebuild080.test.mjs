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

const { layoutWidth, isTight } = await import(join(js, 'panels.js'));
const { serverOs, isWindowsServer, isLinuxServer, rememberServerOs } = await import(join(js, 'serveros.js'));
const { PHONE_LOOK_MQ, NARROW_MAX, isNarrowLayout, phoneLook } = await import(join(js, 'phonelook.js'));

test('isNarrowLayout covers ≤1279 (and Display size zoom); Option C is gone', () => {
  assert.equal(NARROW_MAX, 1279);
  assert.equal(PHONE_LOOK_MQ, '(max-width:1279px)');
  assert.equal(isNarrowLayout(900), true);
  assert.equal(isNarrowLayout(901), true);
  assert.equal(isNarrowLayout(1000), true);
  assert.equal(isNarrowLayout(1150), true);
  assert.equal(isNarrowLayout(1279), true);
  assert.equal(isNarrowLayout(1280), false);
  assert.equal(layoutWidth(1400, 1.25), 1120);
  assert.equal(isNarrowLayout(1400, 1.25), true);   // Display size zoom counts (was Option C medium)
  assert.equal(isNarrowLayout(800, 0.5), true);     // raw inner width ≤900 stays the phone layout even if zoomed out
  assert.equal(phoneLook(false, true), true);
  assert.equal(phoneLook(false, false), false);
  assert.equal(isTight(1000, 1, 1, 'auto'), false);
  assert.equal(isTight(1150, 1, 1, 'auto'), false);
  assert.equal(isTight(1279, 1, 1, 'auto'), false);
  assert.equal(isTight(1400, 1.25, 1, 'auto'), false);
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

test('Option C medium layout is removed; medium widths use the narrow phonelook layout', () => {
  const css = rd('app.css');
  assert.doesNotMatch(css, /\.desk\.medium\{/);
  assert.doesNotMatch(css, /HWMP-7 Option C/);
  // Settings phone-sheet / F100 follow the 1279 phonelook breakpoint, but the F16 two-column
  // card grid is desktop-only (≥1280). Leaving it at 901px packed two setrows into a narrow
  // phonelook dialog and Library View overlapped. Phone row style (label | control) is unchanged.
  assert.match(css, /@media \(max-width:1279px\)\{\s*dialog\.settings-dlg\{overflow-x:hidden\}/);
  assert.match(css, /dialog\.settings-dlg>header\{flex-wrap:wrap;row-gap:6px\}/);
  assert.match(css, /@media \(max-width:1279px\)\{\s*dialog\.settings-dlg\{width:calc\(100vw/);
  assert.match(css, /@media \(min-width:1280px\)\{\s*\.settings-sec\.on:not\(\[data-g=appearance\]\)\{display:grid;grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.doesNotMatch(css, /@media \(min-width:901px\)\{\s*\.settings-sec\.on:not\(\[data-g=appearance\]\)\{display:grid;grid-template-columns:repeat\(2/);
  const main = rd('js/main.js');
  assert.doesNotMatch(main, /isMedium\(/);
  assert.doesNotMatch(main, /desk\.classList\.toggle\('medium'/);
  assert.match(main, /isNarrowLayout\(window\.innerWidth/);
  assert.match(main, /matchMedia\(PHONE_LOOK_MQ\)\.addEventListener\('change'/);
  // Phone-only feature gating is unchanged (not width alone)
  assert.match(main, /classList\.toggle\('handset', isRealPhone\(\)\)/);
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
