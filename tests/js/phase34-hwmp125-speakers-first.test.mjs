import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { speakersGroupedHtml, speakerChecklistHtml } from '../../src/WavWiz.Server/wwwroot/premium/queues5.js';
globalThis.Element = globalThis.Element || { prototype: {} };
const { zoneMatchState } = await import('../../src/WavWiz.Server/wwwroot/premium/sched5.js');

const prem = path.resolve('src/WavWiz.Server/wwwroot/premium');
const app = fs.readFileSync(path.join(prem, 'app.js'), 'utf8');
const sched = fs.readFileSync(path.join(prem, 'sched5.js'), 'utf8');
const css = fs.readFileSync(path.join(prem, 'premium.css'), 'utf8');
const cs = fs.readFileSync(path.resolve('src/WavWiz.Server/Features/ScheduleService.cs'), 'utf8');
const I = (name) => '<svg data-i="' + name + '"></svg>';

function sampleS() {
  return {
    activeQueue: 'default',
    zCol: {},
    groups: [
      { id: 1, name: 'Basement', deviceIds: [10, 11] },
      { id: 2, name: 'Kitchen', deviceIds: [12] },
    ],
    devices: [
      { id: 10, name: 'PCBOXV3D', playerId: 'pc-1', volume: 50, connected: true, outputs: [{ active: true, kind: 'wasapi', bitPerfect: true, latencyMs: 0 }] },
      { id: 11, name: 'Sonos Basement', playerId: 'airplay:b1', volume: 35, connected: true, volLocked: true, volCap: 60, outputs: [{ active: true, kind: 'airplay', latencyMs: 40 }] },
      { id: 12, name: 'Kitchen Era 100', playerId: 'airplay:k1', volume: 40, connected: true, outputs: [{ active: true, kind: 'airplay', latencyMs: 0 }] },
      { id: 13, name: 'Patio Portable', playerId: 'dlna:p1', volume: 25, connected: false, outputs: [{ active: true, kind: 'dlna', latencyMs: 0 }] },
    ],
    qstate: {
      queues: [
        { id: 'default', name: 'Main Queue', volume: 45, playing: true, deviceIds: [10, 11] },
        { id: 'q:2', name: 'Kitchen Radio', volume: 40, playing: false, deviceIds: [12] },
      ],
      zones: [
        { id: 1, name: 'Basement', deviceIds: [10, 11], queueId: 'default', queueName: 'Main Queue' },
        { id: 2, name: 'Kitchen', deviceIds: [12], queueId: 'q:2', queueName: 'Kitchen Radio' },
      ],
      speakers: [
        { id: 10, name: 'PCBOXV3D', volume: 50, connected: true, queueId: 'default', queueName: 'Main Queue' },
        { id: 11, name: 'Sonos Basement', volume: 35, connected: true, queueId: 'default', queueName: 'Main Queue', volumeCeiling: 60 },
        { id: 12, name: 'Kitchen Era 100', volume: 40, connected: true, queueId: 'q:2', queueName: 'Kitchen Radio' },
        { id: 13, name: 'Patio Portable', volume: 25, connected: false, queueId: null, queueName: null },
      ],
    },
  };
}

test('HWMP-125: Unified Speakers screen renders collapsible Zone group headers, speaker cards with active queue pills, and Ungrouped section', () => {
  const S = sampleS();
  const desk = speakersGroupedHtml(S, I, { isPhone: false, canTalk: true });
  assert.match(desk, /data-zgrp="1"/);
  assert.match(desk, /<h3>Basement<\/h3>/);
  assert.match(desk, /2 speakers/);
  assert.match(desk, /data-act="zpickqueue" data-zid="1"/);
  // HWMP-155: the zone header button became a neutral pill showing the zone's queue name.
  assert.match(desk, /class="spg-zqpill on" data-act="zpickqueue" data-zid="1"[^>]*>.*Main Queue/);
  assert.doesNotMatch(desk, /Send all to queue/);
  assert.match(desk, /data-act="talk" data-target="1"/);
  assert.match(desk, /Hold to talk/);
  // Trevor, Dec 23 2026 (t3868u): the Calibrate button left the PC zone header; Calibrate stays in the zone ••• menu.
  assert.doesNotMatch(desk, /data-act="zcal"/);
  assert.doesNotMatch(desk, /Calibrate/);
  assert.match(desk, /data-act="zonemenu" data-id="1"/);
  assert.match(desk, /PCBOXV3D/);
  assert.match(desk, /Sonos Basement/);
  assert.match(desk, /Kitchen Era 100/);
  // HWMP-155: the per-speaker queue pills moved into each speaker's ••• menu (Queue · <name>).
  assert.doesNotMatch(desk, /spg-qpill/);
  assert.match(desk, /vcap-hatch/);
  assert.match(desk, /data-act="spkvollock"/);
  assert.match(desk, /data-zgrp="ungrouped"/);
  assert.match(desk, /<h3>Ungrouped<\/h3>/);
  assert.match(desk, /Patio Portable/);
  assert.doesNotMatch(desk, /Zone Lock/);
  assert.doesNotMatch(desk, /data-act="zonelock"/);
  assert.doesNotMatch(desk, /in other queue/);

  S.zCol = { '1': true };
  const collapsed = speakersGroupedHtml(S, I, { isPhone: false, canTalk: true });
  assert.match(collapsed, /data-zgrp="1"/);
  assert.doesNotMatch(collapsed, /PCBOXV3D/);
  assert.match(collapsed, /Kitchen Era 100/);

  S.zCol = {};
  const ph = speakersGroupedHtml(S, I, { isPhone: true, canTalk: true });
  assert.match(ph, /spg-wrap spg-ph/);
  assert.match(ph, /pspk-card spg-card/);
  assert.match(ph, /Patio Portable/);
});

test('HWMP-125: Queue speaker picker has Zone 1-tap shortcut pills (Everywhere, zones) + flat individual speakers', () => {
  const S = sampleS();
  const html = speakerChecklistHtml(S, I, false);
  assert.match(html, /class="chk-zchips"/);
  assert.match(html, /data-act="qall" data-qid="default"[^>]*>Everywhere<\/button>/);
  assert.match(html, /class="chk-zchip on" data-act="qzone" data-qid="default" data-zid="1"[^>]*>Basement<\/button>/);
  assert.match(html, /class="chk-zchip" data-act="qzone" data-qid="default" data-zid="2"[^>]*>Kitchen<\/button>/);
  assert.match(html, /data-act="qspk" data-qid="default" data-did="10"/);
  assert.match(html, /data-act="qspk" data-qid="default" data-did="13"/);
  assert.match(html, /Patio Portable/);
});

test('HWMP-125: Alarms, Schedules & Scenes use Speakers-first picker with Zone 1-tap shortcuts, target volumes on Play, lit Enabled toggle & unclipped Save footer', () => {
  assert.equal(zoneMatchState([1, 2], new Set(['1', '2'])), 'on');
  assert.equal(zoneMatchState([1, 2], new Set(['1'])), 'part');
  assert.equal(zoneMatchState([1, 2], new Set(['3'])), '');
  assert.match(sched, /<div class="lb2">Speakers<\/div>/);
  assert.match(sched, /data-spk="' \+ d\.id/);
  assert.match(sched, /if \(play \|\| a === 'volumes'\)/, 'target volume sliders shown for Play something AND Set volumes');
  assert.match(sched, /data-target-volumes/);
  assert.match(sched, /sc5zchips/);
  assert.match(sched, /data-szk=/);
  assert.match(css, /html\.pm \.pm-pop div\.sw\.on,html\.pm \.al5 \.sw\.on,html\.pm \.sc5 \.sw\.on\{background:var\(--accent\)!important/);
  assert.match(css, /html\.pm \.pm-pop\.pm-panel\.al5 \.al5f\{position:sticky;bottom:0/);
  assert.match(cs, /explicitTargets/);
  assert.match(cs, /QueuesOfDevices\(stopDevs\)/);
});

test('HWMP-125: Rail, phone tabs, routes, and Settings use Speakers-first labels and support Ungrouped speakers', () => {
  assert.match(app, /\['zones', 'Speakers', 'rooms'\]/);
  assert.match(app, /\['zones', 'rooms', 'Speakers'\]/);
  assert.match(app, /Speakers &amp; zones/);
  assert.match(app, /if \(r === 'speakers'\) r = 'zones';/);
  assert.doesNotMatch(app, /Put this speaker in a zone first\./);
  assert.match(app, /case 'spkqpick':/);
  assert.match(app, /case 'qall':/);
  assert.match(app, /case 'zcol':/);
});
