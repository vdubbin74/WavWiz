import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  lockSvg,
  speakerVolCeiling,
  volSliderHtml,
  speakerChecklistHtml,
  speakersGroupedHtml,
  queueTabsHtml,
  sceneRecipeCardHtml,
} from '../../src/WavWiz.Server/wwwroot/premium/queues5.js';

const prem = path.resolve('src/WavWiz.Server/wwwroot/premium');
const rd = f => fs.readFileSync(path.join(prem, f), 'utf8');
const app = rd('app.js');
const css = rd('premium.css');
const q5 = rd('queues5.js');
const I = (n, sz) => '<svg class="i" width="' + (sz || 16) + '"><use href="#i-' + n + '"/></svg>';

test('HWMP-109: zero emoji lock icons remain anywhere in wwwroot/premium', () => {
  const re = /🔒|🔓|\\uD83D\\uDD12|\\uD83D\\uDD13/;
  for (const f of fs.readdirSync(prem).filter(x => /\.(js|css|html)$/.test(x))) {
    assert.ok(!re.test(rd(f)), f + ' still contains an emoji lock icon');
  }
  const svg = lockSvg(12);
  assert.match(svg, /<svg[^>]*class="i lock-i"[^>]*fill="none"[^>]*stroke="currentColor"/);
});

test('HWMP-109: Speakers picker hides 0-speaker zones, shows expand chevron on 1-speaker zones, and uses outlined SVG lock', () => {
  const S = {
    activeQueue: 'default',
    spkExp: { 2: true },
    devices: [
      { id: 10, name: 'PCBOXV2', volume: 55, connected: true, volLocked: true, volCap: 60 },
      { id: 11, name: 'Sonos Bath', volume: 40, connected: true },
    ],
    qstate: {
      queues: [
        { id: 'default', name: 'Main Queue', isDefault: true, locked: true, volumeLock: true, volume: 100, deviceIds: [10], zoneIds: [2], playing: true },
      ],
      zones: [
        { id: 1, name: 'Empty Room', deviceIds: [], volume: 0 },
        { id: 2, name: 'Office', deviceIds: [10], volume: 100, queueId: 'default', queueName: 'Main Queue', volumeLock: true },
        { id: 3, name: 'Bathroom', deviceIds: [11], volume: 40, queueId: 'q:other', queueName: 'Party', lockedByOther: true, lockedBy: 'Party' },
      ],
      speakers: [
        { id: 10, name: 'PCBOXV2', volume: 55, connected: true, queueId: 'default', volumeCeiling: 60 },
        { id: 11, name: 'Sonos Bath', volume: 40, connected: true, queueId: 'q:other', locked: true },
      ],
    },
  };
  const desk = speakerChecklistHtml(S, I, false);
  assert.ok(!desk.includes('Empty Room'), '0-speaker zone is hidden');
  assert.ok(desk.includes('Office'), '1-speaker zone is shown');
  assert.match(desk, /data-act="qzone" data-qid="default" data-zid="2"/, '1-speaker zone has quick-select pill');
  assert.match(desk, /data-act="qzone" data-qid="default" data-zid="3"/, 'other 1-speaker zone also has quick-select pill');
  assert.ok(desk.includes('chk-spkrow'), 'flat speaker rows render directly without needing to expand a zone');
  assert.ok(desk.includes('vcap-hatch'), 'speaker with Volume Lock renders hatched cap overlay');
  assert.ok(desk.includes('class="i lock-i"'), 'outlined SVG lock used in Speakers picker');
  assert.ok(!desk.includes('🔒'), 'no emoji lock in Speakers picker');

  const phone = speakerChecklistHtml(S, I, true);
  assert.ok(!phone.includes('Empty Room'), '0-speaker zone is hidden on phone sheet too');
  assert.match(phone, /data-act="qzone" data-qid="default" data-zid="2"/, 'phone sheet shows zone quick-select pill on 1-speaker zone');
});

test('HWMP-109: Volume Lock hatched overlay renders past cap% on speaker sliders (desktop & phone)', () => {
  const S = {
    qstate: {
      zones: [{ id: 1, name: 'Living Room', volume: 100, volumeLock: true, zoneLock: false, queueId: 'default', queueName: 'Main Queue' }],
      speakers: [{ id: 10, name: 'PCBOXV2', volume: 48, volumeCeiling: 60 }],
    },
  };
  const g = { id: 1, name: 'Living Room', volume: 100, deviceIds: [10] };
  const dev = { id: 10, name: 'PCBOXV2', volume: 48, connected: true, outputs: [] };
  assert.equal(speakerVolCeiling(dev, S), 60);
  const slider = volSliderHtml(48, 'class="pm-rng" data-act="spkvol" data-did="10"', 60);
  assert.match(slider, /class="vcap-wrap" style="--cap:60%"/);
  assert.match(slider, /class="vcap-hatch"/);
  assert.match(slider, /data-cap="60"/);

  // Dec 23 2026 (Trevor, t3871u): the old Zone detail page was removed; these checks now use the Speakers screen cards.
  const SS = { ...S, groups: [g], devices: [dev] };
  const desk = speakersGroupedHtml(SS, I, { isPhone: false, canTalk: true });
  assert.ok(desk.includes('vcap-hatch'), 'desktop Speakers screen speaker slider shows hatched cap overlay');

  const phone = speakersGroupedHtml(SS, I, { isPhone: true, canTalk: true });
  assert.ok(phone.includes('vcap-hatch'), 'phone Speakers screen speaker slider shows hatched cap overlay');
});

test('HWMP-109: Zone settings drops redundant Speakers in this zone list and adds real controls (desktop & phone)', () => {
  const S = {
    qstate: {
      zones: [{ id: 1, name: 'Basement', volume: 70, volumeLock: false, zoneLock: true, queueId: 'default', queueName: 'Main Queue' }],
      speakers: [{ id: 10, name: 'PCBOXV2', volume: 70 }],
    },
  };
  const g = { id: 1, name: 'Basement', volume: 70, deviceIds: [10] };
  const dev = { id: 10, name: 'PCBOXV2', volume: 70, connected: true, outputs: [] };

  // Dec 23 2026 (Trevor, t3871u): the old Zone detail page is gone; zone controls live on the Speakers screen (queue pill) and in Zone settings.
  assert.ok(!q5.includes('desktopZoneDetailHtml') && !q5.includes('phoneZoneDetailHtml'), 'old Zone detail page removed');
  for (const html of [speakersGroupedHtml({ ...S, groups: [g], devices: [dev] }, I, { isPhone: false, canTalk: true }), speakersGroupedHtml({ ...S, groups: [g], devices: [dev] }, I, { isPhone: true, canTalk: true })]) {
    assert.ok(!html.includes('Speakers in this zone'), 'redundant static checkmark list removed');
    assert.ok(html.includes('data-act="zpickqueue"'), 'Playing queue picker present');
    assert.ok(!html.includes('data-act="zvollock"'), 'Zone-level Volume Lock removed in favor of per-speaker Volume Lock');
    assert.ok(html.includes('data-act="spkvollock"'), 'Per-speaker Volume Lock present');
    assert.ok(!html.includes('data-act="zcal"'), 'no Calibrate button on the zone header');
  }
  assert.ok(app.includes('data-zs="queue"'), 'Zone settings: Playing queue');
  assert.ok(app.includes('data-zs="rename"'), 'Zone settings: rename');
  assert.ok(app.includes('zs-lock'), 'Zone settings: Zone Lock toggle kept');
  assert.ok(app.includes('data-zs="delete"'), 'Zone settings: Delete zone');
});

test('HWMP-109: Normal Zones page has Unassigned speakers, Plays audio / Remote only, Pause all / Play all, no generic speaker icon, and dedicated lock pill row', () => {
  assert.ok(app.includes('function unassignedSpeakersHtml('), 'Unassigned speakers helper exists');
  const pz = app.slice(app.indexOf('function pageZones()'), app.indexOf('function pageZonesEdit()'));
  assert.ok(pz.includes('speakersGroupedHtml(S, I, { isPhone: false'), 'desktop Speakers renders unified grouped speakers including Ungrouped');
  assert.ok(pz.includes('Plays audio') && pz.includes('Remote only'), 'desktop Zones surfaces Plays audio / Remote only outside Edit mode');
  assert.ok(pz.includes('pausePlayAllBtn(false)'), 'desktop Zones uses Pause all / Play all toggle');
  assert.ok(!pz.includes('chk-ico'), 'desktop Zone cards removed generic speaker icon');
  assert.ok(!pz.includes('zoneLockPillsHtml(zi)'), 'unified Speakers screen has no Zone Lock pills');

  const pzt = app.slice(app.indexOf('function phoneZonesTab()'), app.indexOf('function phoneSet5()'));
  assert.ok(pzt.includes('speakersGroupedHtml(S, I, { isPhone: true'), 'phone Speakers renders unified grouped speakers including Ungrouped');
  assert.ok(pzt.includes('pausePlayAllBtn(true)'), 'phone Speakers uses Pause all / Play all toggle');
  assert.ok(!pzt.includes('chk-ico'), 'phone Speakers removed generic speaker icon');
  assert.ok(!pzt.includes('zoneLockPillsHtml(zi)'), 'phone Speakers has no Zone Lock pills');
});

test('HWMP-109: Phone Settings > Zones & speakers opens settings subpage (zonesadv) with Calibration, and dead phoneZonesLegacy is removed', () => {
  const ps = app.slice(app.indexOf('function phoneSettings()'), app.indexOf('function phoneZonesTab()'));
  assert.ok(ps.includes('data-act="psub" data-v="zonesadv"'), 'phone Settings Zones & speakers row opens psub=zonesadv');
  assert.ok(!ps.includes('data-go="zones"'), 'phone Settings Zones & speakers row no longer bounces to bottom Zones tab');
  assert.ok(!app.includes('function phoneZonesLegacy('), 'dead unreachable phoneZonesLegacy removed');

  const ps5 = app.slice(app.indexOf('function phoneSet5()'), app.indexOf('function phoneAccounts()'));
  assert.ok(ps5.includes("S.psub === 'zonesadv'"), 'phoneSet5 handles zonesadv');
  assert.ok(ps5.includes('zonesSettingsTopCards() + set5.zonesAdv(true)'), 'phone Settings > Zones & speakers renders Pair, Add speaker, Calibration & Delay defaults');
  assert.ok(ps5.includes('data-fb="settings"'), 'phone Settings > Zones & speakers navigates back to Settings');
});

test('HWMP-109: Speakers picker CSS uses theme variables (no hardcoded #12d6c2 or rgba(255,107,61) on controls)', () => {
  assert.ok(!css.includes('.pm-rng{flex:1;min-width:70px;accent-color:#12d6c2'), '.pm-rng no longer hardcoded teal');
  assert.ok(!css.includes('.vl-lbl{font-size:12px;font-weight:600;color:#12d6c2}'), '.vl-lbl no longer hardcoded teal');
  assert.ok(!css.includes('.chk-sub.on{color:#b8ebe5}'), '.chk-sub.on no longer hardcoded teal');
  assert.match(css, /\.pm-rng\{[^}]*accent-color:var\(--hl/);
  assert.match(css, /\.vcap-hatch\{[^}]*repeating-linear-gradient\(45deg[^}]*repeating-linear-gradient\(-45deg/);
  assert.match(css, /\.zd-wrap\.zd-lit > \.zq-bg/);
});

test('HWMP-109: queueTabsHtml and sceneRecipeCardHtml use outlined SVG lock', () => {
  const qt = queueTabsHtml({ activeQueue: 'q1', qstate: { queues: [{ id: 'q1', name: 'Locked Q', locked: true, deviceIds: [1] }] } }, I, false);
  assert.ok(qt.includes('class="i lock-i"') && !qt.includes('🔒'));
  const sc = sceneRecipeCardHtml({ id: 1, name: 'Party', recipe: { volumeLock: true, zoneLock: true } });
  assert.ok(sc.includes('class="i lock-i"') && !sc.includes('🔒'));
});
