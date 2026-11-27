// 0.8.0 t2309u / t2311u: antivirus wording when a helper is missing; Jukebox empty-library and
// same-Wi-Fi reach messages; admin "Wi-Fi name to show guests" and optional WIFI: join QR.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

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
  const html = R('src/WavWiz.Server/wwwroot/jukebox.html');
  assert.match(html, /8000/);
  assert.match(html, /data-ready/);
  assert.match(html, /same Wi-Fi as the server/);
});

test('t2311u: admin Wi-Fi name is empty by default; password is optional, hidden, and stays off guest APIs', () => {
  const svc = R('src/WavWiz.Server/Features/JukeboxService.cs');
  assert.match(svc, /public string WifiName \{ get; set; \} = "";/);
  assert.match(svc, /public string WifiPassword \{ get; set; \} = "";/);
  assert.match(svc, /n\.Remove\("wifiPassword"\)/);
  assert.match(svc, /hasWifiQr = host && WifiQrPayload/);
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
