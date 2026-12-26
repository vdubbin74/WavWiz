// 0.8.0 t2309u / t2311u: antivirus wording when a helper is missing; Jukebox empty-library and
// same-Wi-Fi reach messages; admin "Wi-Fi name to show guests" and optional WIFI: join QR.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

const root = new URL('../../', import.meta.url).pathname;
const R = p => readFileSync(join(root, p), 'utf8');
const js = f => R('src/WavWiz.Server/wwwroot/js/' + f);

test('t2309u: missing helpers name the file and, on Windows, point to antivirus quarantine and an exception', () => {
  const h = R('src/WavWiz.Server/Receivers/HelperHints.cs');
  assert.match(h, /public static string AntivirusFix\(bool windows\)/);
  assert.match(h, /It was likely blocked or removed by antivirus\. Check the quarantine, add an exception for the WavWiz folder/);
  assert.match(h, /WinAccessDenied = 5, WinVirusInfected = 225, WinVirusDeleted = 226/);
  const d = R('src/WavWiz.Server/Api/DiagnosticsApi.cs');
  assert.match(d, /ReinstallHint => WavWiz\.Server\.Receivers\.HelperHints\.AntivirusFix\(OperatingSystem\.IsWindows\(\)\)/);
  assert.match(d, /HelperHints\.MissingDetail\("The AirPlay receiver"/);
  assert.match(d, /HelperHints\.MissingDetail\("librespot"/);
  assert.match(d, /HelperHints\.LooksBlocked\(ap\.LastError\)/);
  assert.match(d, /HelperHints\.LooksBlocked\(sp\.LastError\)/);
  assert.match(d, /HelperHints\.MissingDetail\("wavwiz-hook"/);
  const z = R('src/WavWiz.Server/Receivers/ZoneReceivers.cs');
  assert.match(z, /shortHint/);
  assert.match(R('src/WavWiz.Server/wwwroot/js/settings.js'), /rc\.airplay\.hint/);
  assert.match(R('src/WavWiz.Server/wwwroot/js/devices.js'), /st\.shortHint|st\.hint/);
  assert.match(R('README.md'), /## Antivirus/);
  assert.match(R('docs/FIRST-RUN.md'), /## 11\. Antivirus/);
  assert.match(R('installer/scripts/install-server.ps1'), /Jukebox guest page/);
});

test('t2309u: Jukebox names an empty library, times out a hung fetch, and hints the phone must be on the same Wi-Fi', () => {
  const core = js('jukebox-core.js');
  assert.match(core, /export const SAME_WIFI_HINT = 'Phone must be on the same Wi-Fi as the server\.'/);
  assert.match(core, /export const EMPTY_LIBRARY_HOST/);
  assert.match(core, /export const EMPTY_LIBRARY_GUEST/);
  assert.match(core, /GUEST_FETCH_MS = 8000/);
  assert.match(core, /export function reachHint/);
  assert.match(core, /signal: ac \? ac\.signal/);
  const guest = js('jukebox-guest.js');
  assert.match(guest, /EMPTY_LIBRARY_GUEST/);
  assert.match(guest, /function ended\(/);
  assert.match(guest, /dataset\.ready/);
  assert.match(guest, /!built/);
  assert.match(guest, /SAME_WIFI_HINT/);
  const kiosk = js('jukebox-kiosk.js');
  assert.match(kiosk, /EMPTY_LIBRARY_HOST/);
  assert.match(kiosk, /JUKEBOX_FIREWALL_HINT/);
  assert.match(kiosk, /SAME_WIFI_HINT/);
  assert.match(js('jukebox-view.js'), /EMPTY_LIBRARY_GUEST/);
});

// 0.8.0 (review): the 8 s can't-reach fallback was an inline script, which the CSP (script-src 'self') blocks on every guest load.
const html = () => R('src/WavWiz.Server/wwwroot/jukebox.html');
const fallbackRig = ready => {
  const app = { attrs: ready ? { 'data-ready': '1' } : {}, innerHTML: '<p class="jb-dim">Loading…</p>', getAttribute(k) { return this.attrs[k] ?? null; }, setAttribute(k, v) { this.attrs[k] = String(v); } };
  const timers = [];
  const ctx = { document: { getElementById: id => (id === 'app' ? app : null) }, setTimeout: (f, ms) => { timers.push({ f, ms }); return timers.length; } };
  ctx.window = ctx;
  vm.runInNewContext(R('src/WavWiz.Server/wwwroot/js/jukebox-fallback.js'), ctx);
  return { app, timers };
};

test('jukebox.html runs no inline script (the CSP allows only same-origin script files)', () => {
  const tags = [...html().matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
  assert.ok(tags.length >= 2);
  for (const [, attrs, body] of tags) { assert.match(attrs, /\ssrc="\/js\/[\w-]+\.js"/, 'every script is a file under /js/'); assert.equal(body.trim(), '', 'no inline code'); }
  assert.doesNotMatch(html(), /\son[a-z]+=/i, 'no inline event handlers');
  assert.match(html(), /<script src="\/js\/jukebox-fallback\.js"><\/script>/, 'the fallback is a classic script, so it runs even when the modules fail');
});

test('the can\'t-reach fallback fires after 8 s while the page is still Loading, and stays out of the way once the page is ready', () => {
  const r = fallbackRig(false);
  assert.equal(r.timers.length, 1); assert.equal(r.timers[0].ms, 8000);
  assert.equal(r.app.innerHTML, '<p class="jb-dim">Loading…</p>', 'nothing changes before the timer');
  r.timers[0].f();
  assert.equal(r.app.getAttribute('data-ready'), '1');
  assert.match(r.app.innerHTML, /Can't reach the Jukebox\. Phone must be on the same Wi-Fi as the server\./);
  assert.match(r.app.innerHTML, /Help &gt; Diagnostics/);
  const done = fallbackRig(true); done.timers[0].f();
  assert.equal(done.app.innerHTML, '<p class="jb-dim">Loading…</p>', 'a page that loaded (data-ready) is left alone');
});

test('t2311u: admin Wi-Fi name is empty by default; password is optional, hidden, and stays off guest APIs', () => {
  const svc = R('src/WavWiz.Server/Features/JukeboxService.cs');
  assert.match(svc, /public string WifiName \{ get; set; \} = "";/);
  assert.match(svc, /public string WifiPassword \{ get; set; \} = "";/);
  assert.match(svc, /n\.Remove\("wifiPassword"\)/);
  assert.match(svc, /hasWifiQr = host && c\.WifiQr && WifiQrPayload/);
  assert.match(svc, /wifiName = !string\.IsNullOrWhiteSpace\(c\.WifiName\) \? c\.WifiName\.Trim\(\) : null/);
  assert.match(svc, /WIFI:T:WPA;S:/);
  assert.doesNotMatch(svc, /Log\w*\([^;]*WifiPassword/);
  assert.doesNotMatch(svc, /Log\w*\([^;]*wifiPassword/);
  const api = R('src/WavWiz.Server/Api/JukeboxApi.cs');
  assert.match(api, /CfgDto\(\(c\.Items\["auth"\] as AuthInfo\)\?\.Role == Role\.Admin\)/);
  assert.match(api, /\/jukebox\/wifi-qr\.svg/);
  assert.match(api, /CacheControl = "no-store"/);
  assert.match(api, /do not log the payload/);
  const ui = js('settingsui.js');
  assert.match(ui, /wifiName: '', wifiPassword: ''/);
  assert.match(ui, /Wi-Fi name to show guests/);
  assert.match(ui, /type: 'password'/);
  assert.match(ui, /Show Wi-Fi password/);
  assert.match(ui, /'data-jbk': 'wifiName'/);
  assert.match(ui, /'data-jbk': 'wifiPassword'/);
  const kiosk = js('jukebox-kiosk.js');
  assert.match(kiosk, /joinWifiLabel/);
  assert.match(kiosk, /Join Wi-Fi: /);
  assert.match(kiosk, /\/api\/v1\/jukebox\/wifi-qr\.svg/);
  assert.match(js('jukebox-guest.js'), /Join Wi-Fi: /);
  assert.match(js('jukebox-guest.js'), /class: 'jb-wifi'/);
  assert.match(R('docs/FIRST-RUN.md'), /Wi-Fi name to show guests/);
  assert.match(R('CHANGELOG.md'), /Join Wi-Fi: <name>/);
});
