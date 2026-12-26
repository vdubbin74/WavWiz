import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  activeQueueId, activeQueueObj, speakerTags, speakerBtnHtml, queuePillHtml,
  speakerChecklistHtml, speakersGroupedHtml,
  phoneSpeakerSheetHtml, queueTabsHtml, sceneRecipeCardHtml
} from '../../src/WavWiz.Server/wwwroot/premium/queues5.js';

const www = path.resolve('src/WavWiz.Server/wwwroot/premium');
const appJs = fs.readFileSync(path.join(www, 'app.js'), 'utf8');
const css = fs.readFileSync(path.join(www, 'premium.css'), 'utf8');
const I = (n) => '<svg data-i="' + n + '"></svg>';

function sampleState() {
  return {
    activeQueue: 'default',
    spkOpen: true,
    spkExp: { 1: true },
    qstate: {
      queues: [
        { id: 'default', name: 'House Queue', isDefault: true, isJukebox: false, locked: false, volumeLock: true, volume: 60, deviceIds: [10, 11], zoneIds: [1], state: 'playing', playing: true, trackCount: 6 },
        { id: 'q:rock', name: 'Rock Playlist', isDefault: false, isJukebox: false, locked: false, volumeLock: false, volume: 50, deviceIds: [12], zoneIds: [2], state: 'playing', playing: true, trackCount: 12 },
        { id: 'jukebox', name: 'Jukebox', isDefault: false, isJukebox: true, locked: true, volumeLock: false, volume: 65, deviceIds: [13], zoneIds: [3], state: 'playing', playing: true, trackCount: 4 }
      ],
      zones: [
        { id: 1, name: 'Basement', deviceIds: [10, 11], totalSpeakers: 2, assignedSpeakers: 2, queueId: 'default', queueName: 'House Queue', zoneLock: false, lockedByOther: false, lockedBy: null, volumeLock: true, volume: 60 },
        { id: 2, name: 'Kitchen', deviceIds: [12], totalSpeakers: 1, assignedSpeakers: 1, queueId: 'q:rock', queueName: 'Rock Playlist', zoneLock: false, lockedByOther: false, lockedBy: null, volumeLock: false, volume: 50 },
        { id: 3, name: 'Bathroom', deviceIds: [13], totalSpeakers: 1, assignedSpeakers: 1, queueId: 'jukebox', queueName: 'Jukebox', zoneLock: true, lockedByOther: true, lockedBy: 'Jukebox', volumeLock: false, volume: 65 },
        { id: 4, name: 'Patio', deviceIds: [14], totalSpeakers: 1, assignedSpeakers: 0, queueId: null, queueName: null, zoneLock: false, lockedByOther: false, lockedBy: null, volumeLock: false, volume: 40 }
      ],
      speakers: [
        { id: 10, name: 'PCBOXV3D', playerId: 'pc-1', volume: 60, muted: false, connected: true, enabled: true, queueId: 'default', queueName: 'House Queue', locked: false, lockedBy: null },
        { id: 11, name: 'Credenza', playerId: 'airplay:cred', volume: 45, muted: false, connected: true, enabled: true, queueId: 'default', queueName: 'House Queue', locked: false, lockedBy: null },
        { id: 12, name: 'Kitchen Sonos', playerId: 'airplay:kit', volume: 50, muted: false, connected: true, enabled: true, queueId: 'q:rock', queueName: 'Rock Playlist', locked: false, lockedBy: null },
        { id: 13, name: 'Bathroom Sonos', playerId: 'airplay:bath', volume: 65, muted: false, connected: true, enabled: true, queueId: 'jukebox', queueName: 'Jukebox', locked: true, lockedBy: 'Jukebox' },
        { id: 14, name: 'Patio', playerId: 'airplay:patio', volume: 40, muted: false, connected: true, enabled: true, queueId: null, queueName: null, locked: false, lockedBy: null }
      ]
    }
  };
}

test('Speaker checklist renders checked, expandable multi-speaker, idle, busy-unlocked, busy-locked, Volume Lock, and queue pills', () => {
  const S = sampleState();
  const desk = speakerChecklistHtml(S, I, false);
  const phone = speakerChecklistHtml(S, I, true);

  assert.match(desk, /spk-pop/);
  assert.match(phone, /spk-sheet/);
  assert.match(phone, /sheet-handle/);
  assert.match(desk, /2 of 5 speakers/);
  assert.match(desk, /data-act="spkvollock"/);
  assert.doesNotMatch(desk, /data-act="qvollock"/);
  assert.match(desk, /PCBOXV3D/);
  assert.match(desk, /Credenza/);
  assert.match(desk, /Playing: Rock Playlist/);
  assert.match(desk, /chk-zchips/);
  assert.match(desk, /Everywhere/);
  assert.match(desk, /aria-disabled="true"/);
  assert.match(desk, /data-act="qspk"/);
  assert.match(desk, /\+ New queue/);
  assert.match(desk, /House Queue/);
  assert.match(desk, /Rock Playlist/);
});

test('Desktop Speakers screen renders with Zone Lock, Volume Lock, audio mode tags, and wheel-scrollable speaker cards', () => {
  const S = sampleState();
  const g = { id: 1, name: 'Basement', deviceIds: [10, 11], volume: 60 };
  const devs = [
    { id: 10, name: 'PCBOXV3D', playerId: 'pc-1', volume: 60, connected: true, outputs: [{ active: true, kind: 'wasapi', bitPerfect: true, latencyMs: 0 }] },
    { id: 11, name: 'Credenza', playerId: 'airplay:cred', volume: 45, connected: true, outputs: [{ active: true, kind: 'airplay', bitPerfect: false, latencyMs: 85 }] }
  ];
  const html = speakersGroupedHtml({ ...S, groups: [g], devices: devs }, I, { isPhone: false, canTalk: true });
  assert.match(html, /data-act="spkvollock"/);
  assert.doesNotMatch(html, /data-act="zvollock"/);
  assert.match(html, /Direct/);
  assert.match(html, /Bit-perfect/);
  assert.match(html, /mode-tag tag-ap">AirPlay</);   // HWMP-107: no version known for this fixture -> plain 'AirPlay', never a guessed 'AirPlay 2'
  assert.match(html, /spk-wheel/);
  assert.match(html, /Delay 85 ms/);
});

test('Phone Speakers screen & Speaker slide-up sheet render clean unified controls', () => {
  const S = sampleState();
  const g = { id: 1, name: 'Basement', deviceIds: [10], volume: 60 };
  const dev = { id: 10, name: 'PCBOXV3D', playerId: 'pc-1', volume: 60, connected: true, outputs: [{ active: true, kind: 'hdmi', bitPerfect: true, latencyMs: 12 }] };
  const zd = speakersGroupedHtml({ ...S, groups: [g], devices: [dev] }, I, { isPhone: true, canTalk: true });
  const sh = phoneSpeakerSheetHtml(dev, g, I);
  assert.match(zd, /data-act="spkvollock"/);
  assert.doesNotMatch(zd, /data-act="zvollock"/);
  assert.match(zd, /HDMI/);
  assert.match(sh, /sheet-handle/);
  assert.match(sh, /Tone \(bass \/ treble\)/);
  assert.match(sh, /Loudness/);
  assert.match(sh, /Calibration/);
});

test('Queue tabs show Jukebox badge, + New queue, and Close queue on any queue while another queue exists (HWMP-122)', () => {
  const S = sampleState();
  const htmlDefault = queueTabsHtml(S, I, false);
  assert.match(htmlDefault, /JUKEBOX/);
  assert.match(htmlDefault, /\+ New queue/);
  assert.match(htmlDefault, /Close queue/, 'Main Queue can be closed while another queue exists');
  const one = sampleState(); one.qstate.queues = one.qstate.queues.filter(q => q.id === 'default'); one.activeQueue = 'default';
  assert.doesNotMatch(queueTabsHtml(one, I, false), /Close queue/, 'the last remaining queue cannot be closed');
  assert.match(htmlDefault, /q-acts5/, 'Rename and Close queue share one action group');

  S.activeQueue = 'q:rock';
  const htmlRock = queueTabsHtml(S, I, false);
  assert.match(htmlRock, /Close queue/);
});

test('Scene recipe card renders clear summary, lock/fade/sleep chips, and clean Run/Edit buttons', () => {
  const html = sceneRecipeCardHtml({
    id: 1,
    name: 'Morning House',
    summary: 'House Radio · Basement (60%), Kitchen (45%)',
    recipe: { volumeLock: true, fadeInSec: 120, sleepMin: 30 }
  });
  assert.match(html, /Morning House/);
  assert.match(html, /House Radio · Basement \(60%\), Kitchen \(45%\)/);
  assert.match(html, /Volume Lock/);
  assert.match(html, /Fade-in 2m/);
  assert.match(html, /Sleep 30m/);
  assert.match(html, />Run</);
  assert.match(html, />Edit</);
});

test('App shell enforces 5-tab phone bar, Zones/Scenes sub-tabs, no Everywhere slider, and main-window desktop Zone detail', () => {
  assert.match(appJs, /const PTABS = \[\['home', 'home', 'Home'\], \['zones', 'rooms', 'Speakers'\], \['library', 'library', 'Library'\], \['queue', 'queue', 'Queue'\], \['settings', 'sliders', 'Settings'\]\]/);
  assert.match(appJs, /zsub-seg/);
  assert.doesNotMatch(appJs, /<div class="glass master"><span>Everywhere<\/span>/);
  assert.doesNotMatch(appJs, /sheetwrap pg-room/);
  assert.doesNotMatch(appJs, /desktopZoneDetailHtml\(|phoneZoneDetailHtml\(/);   // old Zone detail page removed Dec 23 2026
  assert.match(css, /\.spk-pop\{/);
  assert.match(css, /\.spk-sheet\{/);
});
