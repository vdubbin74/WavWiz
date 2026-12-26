import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  speakerDspSummary, speakersGroupedHtml
} from '../../src/WavWiz.Server/wwwroot/premium/queues5.js';
import { installZone5 } from '../../src/WavWiz.Server/wwwroot/premium/zone5.js';

const www = path.resolve('src/WavWiz.Server/wwwroot/premium');
const appJs = fs.readFileSync(path.join(www, 'app.js'), 'utf8');
const ctxJs = fs.readFileSync(path.join(www, 'ctxmenu.js'), 'utf8');
const css = fs.readFileSync(path.join(www, 'premium.css'), 'utf8');
const I = (n) => '<svg data-i="' + n + '"></svg>';

function twoSpeakerState() {
  const devL = {
    id: 1, name: 'Floor speaker L', playerId: 'pc-fl', volume: 65, muted: false, connected: true, channel: 'left',
    activeDeviceId: 'dev-fl', outputs: [{ deviceId: 'dev-fl', name: 'USB DAC L', kind: 'usb', active: true, latencyMs: 12 }]
  };
  const devR = {
    id: 2, name: 'Floor speaker R', playerId: 'pc-fr', volume: 72, muted: false, connected: true, channel: 'right',
    activeDeviceId: 'dev-fr', outputs: [{ deviceId: 'dev-fr', name: 'USB DAC R', kind: 'usb', active: true, latencyMs: 18 }]
  };
  const g = { id: 1, name: 'Basement', deviceIds: [1, 2], referenceId: 1, volume: 70, houseOffsetMs: 0 };
  const S = {
    groups: [g],
    devices: [devL, devR],
    qstate: {
      queues: [{ id: 'default', name: 'Main Queue', isDefault: true, deviceIds: [1, 2], zoneIds: [1] }],
      zones: [{ id: 1, name: 'Basement', deviceIds: [1, 2], totalSpeakers: 2, volume: 70, queueName: 'Main Queue' }],
      speakers: [devL, devR]
    },
    dsp: {
      'dev-fr': {
        name: 'Warm',
        bypass: false,
        preset: {
          name: 'Warm',
          trimDb: -1.5,
          balance: -5,
          bass: { gainDb: 2.5, hz: 100 },
          treble: { gainDb: -1.0, hz: 10000 },
          loudness: { enabled: true, curve: 'classic', amount: 100 },
          direct: false
        }
      }
    }
  };
  return { S, g, devL, devR };
}

test('1. pickSpeaker handles both speaker id and speaker object and selects the exact 2nd speaker', () => {
  const { S, g, devR } = twoSpeakerState();
  const z5 = installZone5({
    S,
    api: async () => [],
    esc: s => String(s ?? ''),
    I,
    toast: () => {},
    render: () => {},
    refresh: () => {},
    isPhone: () => false,
    outOf: d => d.outputs[0],
    askName: async () => null,
    menu: () => {},
    openClassic: () => {}
  });

  z5.pickSpeaker(devR.id);
  assert.equal(z5.selected(g)?.id, 2);

  // Even if an object is passed defensively, pickSpeaker extracts .id
  z5.pickSpeaker(devR);
  assert.equal(z5.selected(g)?.id, 2);

  // app.js passes dd.id (not dd) in openspkdsp
  assert.match(appJs, /zone5\.pickSpeaker\(dd\.id\)/);
});

test('2. phone single scrollable Speaker page renders Volume, Sound, Timing & Calibration, Output & Device without slide-up sheet', () => {
  const { S, g, devR } = twoSpeakerState();
  const z5 = installZone5({
    S,
    api: async () => [],
    esc: s => String(s ?? ''),
    I,
    toast: () => {},
    render: () => {},
    refresh: () => {},
    isPhone: () => true,
    outOf: d => d.outputs[0],
    askName: async () => null,
    menu: () => {},
    openClassic: () => {}
  });
  z5.pickSpeaker(devR.id);
  z5.Z.sub = 'speaker';
  z5.Z.dev = 'dev-fr';
  z5.Z.cur = {
    name: 'Warm', trimDb: -1.5, preampDb: 0, autoPreamp: true, bypass: false, direct: false, balance: -5,
    channel: 'right', graphicDb: [3, 2.5, 1.5, 0.5, 0, 0, -0.5, -1, -1, -1.5],
    bass: { gainDb: 2.5, hz: 100 }, treble: { gainDb: -1, hz: 10000 },
    loudness: { enabled: true, refVolume: 80, curve: 'classic', amount: 100 },
    limiter: { enabled: true, ceilingDb: -0.3, releaseMs: 120, lookaheadMs: 0 },
    peq: [], room: { enabled: false, bands: [] }, fir: { enabled: false }
  };

  const html = z5.phone(g);
  assert.match(html, /z5spk-page/);
  assert.match(html, /Floor speaker R/);
  assert.match(html, /Basement/);
  assert.match(html, /data-act="spkmenu"/);
  assert.match(html, /data-act="spkvol"/);
  assert.match(html, /Test sound/);
  assert.match(html, /Equalizer/);
  assert.match(html, /Tone &amp; level/);
  assert.match(html, /Delay \/ sync offset/);
  assert.match(html, /Calibrate/);
  assert.match(html, /Output &amp; channel/);
  // Dec 21 2026: the redundant Max volume slider was removed from the Speaker Output / Device pages (Volume Lock stays on the Speakers page padlock)
  assert.doesNotMatch(html, /Max volume/);
  assert.match(html, /Rename/);
  assert.match(html, /Move to zone/);
  assert.doesNotMatch(html, /spk-sheet/);

  // app.js no longer renders phoneSpeakerSheetHtml slide-up
  assert.doesNotMatch(appJs, /phoneSpeakerSheetHtml\(spkDev/);
});

test('3. speaker cards render real saved DSP values instead of hardcoded placeholders', () => {
  const { S, g, devL, devR } = twoSpeakerState();
  const sumR = speakerDspSummary(devR, S);
  assert.equal(sumR.loaded, true);
  assert.equal(sumR.eq, 'EQ Warm');
  assert.equal(sumR.tone, 'Tone +2.5 / −1');
  assert.equal(sumR.trim, 'Trim −1.5 dB');
  assert.equal(sumR.balance, 'Balance L5');
  assert.equal(sumR.loudness, 'Loudness On');
  assert.equal(sumR.delay, 18);

  const deskHtml = speakersGroupedHtml({ ...S, groups: [g], devices: [devL, devR] }, I, { isPhone: false, canTalk: true });
  // Dec 20 2026: EQ / Trim / Delay tags are compact pills on the device-type tag line (no combined Tone / Balance chips)
  assert.match(deskHtml, /class="mode-tag dsp-tag"[^>]*>EQ Warm</);
  assert.match(deskHtml, /class="mode-tag dsp-tag"[^>]*>Trim −1\.5 dB</);
  assert.match(deskHtml, /Delay 18 ms/);

  const phoneHtml = speakersGroupedHtml({ ...S, groups: [g], devices: [devL, devR] }, I, { isPhone: true, canTalk: true });
  assert.match(phoneHtml, /EQ Warm/);
  assert.match(phoneHtml, /Trim −1\.5 dB/);
  assert.doesNotMatch(phoneHtml, /EQ Flat/);
});

test('4. desktop speaker ••• button passes data-dev and right-click/long-press selector covers .spk-card and .pspk-card', () => {
  const { S, g, devL, devR } = twoSpeakerState();
  const deskHtml = speakersGroupedHtml({ ...S, groups: [g], devices: [devL, devR] }, I, { isPhone: false, canTalk: true });
  assert.match(deskHtml, /data-act="spkmenu"[^>]*data-did="2"[^>]*data-dev="2"/);
  assert.match(appJs, /case 'spkmenu':[^}]*a\.dataset\.dev \|\| a\.dataset\.did/);
  assert.match(ctxJs, /\.spk-card\[data-dev\]/);
  assert.match(ctxJs, /\.pspk-card\[data-dev\]/);
});

test('5. phone Zone detail ••• button (zonemenu) is wired in app.js', () => {
  const { S, g, devL } = twoSpeakerState();
  // Dec 23 2026 (Trevor, t3871u): the old phone Zone detail page was removed; the zone ••• is on the Speakers screen zone header.
  const phoneHtml = speakersGroupedHtml({ ...S, groups: [g], devices: [devL] }, I, { isPhone: true, canTalk: true });
  assert.match(phoneHtml, /data-act="zonemenu" data-id="1"/);
  assert.match(appJs, /case 'zonemenu':/);
  assert.match(appJs, /Rename zone/);
  assert.match(appJs, /Delete zone/);
});

test('6. dead .pg-zones .ghost mockup rule is removed and .r5 .rng label column fits Max volume', () => {
  assert.doesNotMatch(css, /\.pg-zones \.ghost\{position:absolute/);
  assert.match(css, /\.zd-spksettings \.cd\{/);
  assert.match(css, /html\.pm \.r5 \.rng\{grid-template-columns:minmax\(78px,auto\)/);
});
