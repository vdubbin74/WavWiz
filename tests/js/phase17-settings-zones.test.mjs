import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Dec 20 2026 (HWMP-108): Settings › Zones & speakers had a stub "Keep zones in sync" card and a second "Calibration" card, plus a dead
// "Play from phones & Macs" card. Now there is ONE Calibration card with the real calibration flow inline (no popover), and Delay defaults
// gets AirPlay / DLNA default delays (airplay.defaultLatencyMs, dlna.defaultLatencyMs).
const root = path.resolve('src');
const prem = path.join(root, 'WavWiz.Server/wwwroot/premium');
const rd = f => fs.readFileSync(path.join(prem, f), 'utf8');
const app = rd('app.js'), set5 = rd('set5.js'), cal5 = rd('cal5.js'), ui = rd('cal5-ui.js'), pc5 = rd('pc5.js');
const cs = f => fs.readFileSync(path.join(root, f), 'utf8');

const wired = new Set([...app.match(/const CLASSIC_WIRED = new Set\(\[([^\]]*)\]\)/)[1].matchAll(/'([^']+)'/g)].map(m => m[1]));

test('Settings has no leftover stub "Keep zones in sync" or "Play from phones & Macs" cards', () => {
  for (const src of [app, set5, pc5, rd('panels.js')]) {
    assert.doesNotMatch(src, /Keep zones in sync/);
    assert.doesNotMatch(src, /Play from phones &amp; Macs/);
  }
});

test('zero dead greyed-out classic stubs in Settings (desktop groups, phone Settings, phone Zones, set5, pc5)', () => {
  const stubs = src => [...src.matchAll(/data-act="classic" data-what="' \+ (\w+)|data-act="classic" data-what="([^"]+)"|data-what="' \+ w \+/g)].map(m => m[2]).filter(Boolean);
  // desktop Settings › Zones & speakers
  const zones = app.slice(app.indexOf("if (k === 'zones') cards ="), app.indexOf("if (k === 'zones') cards += set5"));
  // phone Settings and phone Zones & speakers
  const phoneSet = app.slice(app.indexOf('function phoneSettings()'), app.indexOf('function phoneSet5()'));
  const settingsSrc = [zones, phoneSet, set5, pc5, rd('bk5.js'), rd('share5.js'), rd('look5.js'), rd('mus5.js')].join('\n');
  for (const w of stubs(settingsSrc)) assert.ok(wired.has(w), 'Settings classic action "' + w + '" is wired, not a greyed-out stub');
  // dynamic Getting started steps
  const steps = pc5.match(/const steps = \[([\s\S]*?)\];/)[1];
  for (const m of steps.matchAll(/, '([^']+)', '[^']*'\]/g)) assert.ok(wired.has(m[1]), 'Getting started "' + m[1] + '" is wired');
  assert.doesNotMatch(set5, /data-act="classic"/, 'set5 has no classic actions at all');
  // the greying rule only marks actions openClassic does not handle
  assert.match(app, /if \(!CLASSIC_WIRED\.has\(w\) && !\(w === 'scenes' && isPhone\(\)\)\)/);
  const oc = app.slice(app.indexOf('function openClassic('), app.indexOf('function comingSoon('));
  for (const w of wired) if (w !== 'jukebox') assert.ok(oc.includes("'" + w + "'"), 'openClassic handles ' + w);
});

test('one unified Calibration card with the calibration flow inline', () => {
  assert.equal((set5.match(/card\('Calibration'/g) || []).length, 1);
  assert.equal((app.match(/<h3>Calibration<\/h3>/g) || []).length, 0);
  assert.match(set5, /data-s5n="bt\.defaultLatencyMs"/);
  assert.match(set5, /<div class="s5cal" data-s5cal><\/div>/);
  assert.match(set5, /slider\('calibration\.testLevelDb'/);
  assert.match(app, /cal5\?\.mountInline\?\.\(root\)/);
  assert.match(app, /el\.hasAttribute\('data-s5cal'\)/, 'the inline flow survives page re-renders');
  assert.match(cal5, /mountInline: mountAll/);
  assert.match(cal5, /prefs\['calibration\.micDefault'\]/);
  assert.match(cal5, /levelDb: st\.levelDb \?\? -12/, 'the saved test sound level is used');
  assert.match(ui, /\(inline \? '' : btn\('Cancel', 'close', 'ghost'\)\)/);
  // the inline start screen still offers This PC's mic / phone / By ear, the microphone picker and Start calibration
  assert.match(ui, /\['pc', pcLabel\], \['ear', 'By ear'\]/);
  assert.match(ui, /data-c5="mic"/);
  assert.match(ui, /'Start calibration'/);
});

test('AirPlay / DLNA delay defaults: UI fields, persisted keys, applied to uncalibrated speakers', () => {
  assert.match(set5, /<b>AirPlay speaker \(typical\)<\/b>[\s\S]*?data-s5n="airplay\.defaultLatencyMs" value="' \+ v\('airplay\.defaultLatencyMs', 0\)/);
  assert.match(set5, /<b>DLNA speaker \(typical\)<\/b>[\s\S]*?data-s5n="dlna\.defaultLatencyMs" value="' \+ v\('dlna\.defaultLatencyMs', 0\)/);
  assert.match(set5, /root\.addEventListener\('change'[\s\S]*?put\(\{ \[n\.dataset\.s5n\]: x \}, 'Saved'\)/, 'saved automatically on edit');
  const sys = cs('WavWiz.Server/Api/SystemApi.cs');
  assert.match(sys, /\["airplay\.defaultLatencyMs"\] = \(0, 1000\), \["dlna\.defaultLatencyMs"\] = \(0, 1000\)/);
  assert.match(sys, /TryGetProperty\("airplay\.defaultLatencyMs"[\s\S]*?ExternalPatched\?\.Invoke\(z\.PlayerId\)/);
  const zm = cs('WavWiz.Server/Zones/ZoneManager.cs');
  assert.match(zm, /AirPlayDefaultLatencyMs = SettingD\("airplay\.defaultLatencyMs", 0\), DlnaDefaultLatencyMs = SettingD\("dlna\.defaultLatencyMs", 0\)/);
  const look = cs('WavWiz.Core/Calibration/CalibrationLookup.cs');
  assert.match(look, /deviceKey\.StartsWith\("airplay:"/);
  assert.match(look, /deviceKey\.StartsWith\("dlna:"/);
  assert.match(look, /ap \? opt\.AirPlayDefaultLatencyMs : dl \? opt\.DlnaDefaultLatencyMs/);
  for (const f of ['WavWiz.Server/AirPlay/AirPlaySpeakers.cs', 'WavWiz.Server/Dlna/DlnaSpeakers.cs'])
    assert.match(cs(f), /!o\.NotCalibrated \|\| z\.HouseOffsetMs != 0 \|\| o\.LatencyMs != 0/);
});
