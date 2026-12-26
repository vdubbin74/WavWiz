// HWMP-156: AirPlay on/off switch next to Spotify Connect (Settings > Speakers & zones), and no duplicate
// "Open Phone & HTTPS" start button in calibration when the amber HTTPS warning already has one.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { calStartHtml } from '../../src/WavWiz.Server/wwwroot/premium/cal5-ui.js';

const root = path.resolve('.');
const rd = p => fs.readFileSync(path.join(root, p), 'utf8');
const I = n => '<svg data-i="' + n + '"></svg>';
const zs = [
  { id: 10, name: 'PCBOXV3D', playerId: 'pc-1', connected: true, outputs: [{ active: true }] },
  { id: 11, name: 'Kitchen Sonos', playerId: 'airplay:sonos-kitchen', connected: true, outputs: [{ active: true }] },
  { id: 12, name: 'Bathroom Sonos', playerId: 'airplay:sonos-bath', connected: true, outputs: [{ active: true }] }
];
const count = (h, re) => (h.match(re) || []).length;
const mk = how => ({ ref: 10, sel: new Set([11, 12]), how, quality: 'quick', testVolume: 100, pc: 'pc-1', mic: null, pcs: [{ playerId: 'pc-1', name: 'PCBOXV3D', mics: [] }] });

for (const inline of [true, false]) {
  test(`phone over HTTP, Phone mic (inline=${inline}): exactly one "Open Phone & HTTPS", inside the warning`, () => {
    const h = calStartHtml(mk('phone'), { zs, groups: [], isPhone: true, isSecureContext: false, I, inline });
    assert.match(h, /HTTPS needed for this phone/);
    assert.equal(count(h, /Open Phone &amp; HTTPS/g), 1);
    assert.equal(count(h, /data-c5="start"/g), 0);
    assert.match(h, /c5bact">[^]*Open Phone &amp; HTTPS/);
    if (!inline) assert.match(h, /data-c5="close"/);   // popover keeps Cancel
  });
  test(`other modes keep their start button (inline=${inline})`, () => {
    const cases = [
      [mk('phone'), { isPhone: true, isSecureContext: true }, 'Continue with this phone'],
      [mk('phone'), { isPhone: false, isSecureContext: true }, 'Show phone QR &amp; link'],
      [mk('pc'), { isPhone: true, isSecureContext: false }, 'Start calibration'],
      [mk('ear'), { isPhone: true, isSecureContext: false }, 'Start by ear'],
    ];
    for (const [st, env, label] of cases) {
      const h = calStartHtml(st, { zs, groups: [], ...env, I, inline });
      assert.equal(count(h, /data-c5="start"/g), 1, label);
      assert.ok(h.includes('>' + label + '<'), label);
    }
  });
}

test('AirPlay row has a switch (same style as Spotify Connect), saved as airplay.enabled', () => {
  const s = rd('src/WavWiz.Server/wwwroot/premium/set5.js');
  assert.match(s, /<b>AirPlay<\/b>[^]*?sw\(apOn && rc\?\.enabled !== false, 'airplay', 'AirPlay'\)/);
  assert.match(s, /case 'airplay': return put\(\{ 'airplay\.enabled'/);
  assert.doesNotMatch(s, /<span class="chip' \+ \(rc\?\.running \? ' teal' : ''\)/);
});

test('server: airplay.enabled is an admin bool setting that stops/starts the house AirPlay receiver', () => {
  const api = rd('src/WavWiz.Server/Api/SystemApi.cs');
  assert.match(api, /"spotify\.enabled", "airplay\.enabled"/);
  assert.match(api, /AirPlayReceiver\.EnabledKey, out _\)\) \{ if \(s\.ZoneRecv != null\) s\.ZoneRecv\.Sync\(\)/);
  const rx = rd('src/WavWiz.Server/Receivers/AirPlayReceiver.cs');
  assert.match(rx, /SettingOn => _s\.Db\.Setting\(EnabledKey\) != "false"/);   // missing = on
  assert.match(rx, /public void Start\(\) \{ if \(Enabled\)/);
  assert.match(rd('src/WavWiz.Server/Receivers/ZoneReceivers.cs'), /if \(!h\.HouseEnabled\) \{ if \(h\.Running\) \{ h\.Stop\(\)/);
});
