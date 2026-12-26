import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Dec 20 2026 (HWMP-107; Trevor: "These should show what output is selected on the device like HDMI or analog optical etc not just say speakers",
// "If it's AirPlay put AirPlay", "Or cast dnla etc"): speaker cards show the selected output, and AirPlay speakers say AirPlay 2 or AirPlay 1
// from the real server data (/zones playerKind, /airplay/health kind, /airplay/setup/devices airplay2). The duplicate added AirPlay 2 speaker list
// is gone from Settings > Zones & speakers > AirPlay 2 speakers.
const prem = path.resolve('src/WavWiz.Server/wwwroot/premium');
const app = fs.readFileSync(path.join(prem, 'app.js'), 'utf8');
const panels = fs.readFileSync(path.join(prem, 'panels.js'), 'utf8');
const set5 = fs.readFileSync(path.join(prem, 'set5.js'), 'utf8');
const { speakerOutputLabel, speakerTags, localOutputLabel, airPlayVersionLabel } = await import(path.join(prem, 'queues5.js'));

const pc = (name, kind, extra = {}) => ({ id: 1, name: 'PCBOXV2', playerId: 'pc-1', connected: true, outputs: [{ deviceId: 'o1', name, kind, active: true, ...extra }] });

test('PC / Pi WavWiz Player: the chip names the selected output, never a generic "Speakers"', () => {
  assert.equal(speakerOutputLabel(pc('Speakers (Realtek(R) Audio)', 'analog')), 'Analog');
  assert.equal(speakerOutputLabel(pc('Speakers (2- USB Audio Device)', 'analog')), 'Analog');
  assert.equal(speakerOutputLabel(pc('LG TV (NVIDIA High Definition Audio)', 'hdmi')), 'HDMI');
  assert.equal(speakerOutputLabel(pc('Digital Output (Optical) (Realtek Audio)', 'spdif')), 'Optical');
  assert.equal(speakerOutputLabel(pc('Realtek Digital Output (Realtek(R) Audio)', 'spdif')), 'Optical');
  assert.equal(speakerOutputLabel(pc('SPDIF Out (Something)', 'other')), 'SPDIF');
  assert.equal(speakerOutputLabel(pc('Headphones (Realtek(R) Audio)', 'analog')), 'Headphones');
  assert.equal(speakerOutputLabel(pc('Line Out (Realtek(R) Audio)', 'analog')), 'Line Out');
  assert.equal(speakerOutputLabel(pc('Speakers (FiiO KA3)', 'usb')), 'USB');
  assert.equal(speakerOutputLabel(pc('Speakers (FiiO KA3)', 'usb'), true), 'USB audio');
  assert.equal(speakerOutputLabel(pc('JBL Flip 5', 'bluetooth')), 'Bluetooth');
  assert.equal(speakerOutputLabel(pc('System default output', 'other')), 'System default');
  assert.equal(speakerOutputLabel(pc('bcm2835 Headphones', 'analog')), 'Headphones');
  assert.equal(speakerOutputLabel(pc('Scarlett 2i2', 'other')), 'Scarlett 2i2');
  assert.equal(speakerOutputLabel({ playerId: 'pc-2', outputs: [] }), 'Audio output');
  for (const d of [pc('Speakers (Realtek(R) Audio)', 'analog'), pc('Speakers', 'wired')]) assert.notEqual(speakerOutputLabel(d), 'Speakers');
});

test('the selected output is the active one, else the chosen one', () => {
  const d = { playerId: 'pc-1', chosenDeviceId: 'b', outputs: [{ deviceId: 'a', name: 'Speakers (Realtek)', kind: 'analog' }, { deviceId: 'b', name: 'HDMI Out', kind: 'hdmi' }] };
  assert.equal(speakerOutputLabel(d), 'HDMI');
  d.outputs[0].active = true;
  assert.equal(speakerOutputLabel(d), 'Analog');
});

test('network speakers: AirPlay 2 / AirPlay 1 from real data, AirPlay when unknown; Cast; DLNA', () => {
  assert.equal(speakerOutputLabel({ playerId: 'airplay:a', playerKind: 'AirPlay 2 (buffered AAC)' }), 'AirPlay 2');
  assert.equal(speakerOutputLabel({ playerId: 'airplay:a', playerKind: 'AirPlay 2 (realtime ALAC)' }), 'AirPlay 2');
  assert.equal(speakerOutputLabel({ playerId: 'airplay:a', playerKind: 'AirPlay 1 (RSA)' }), 'AirPlay 1');
  assert.equal(speakerOutputLabel({ playerId: 'airplay:a', playerKind: 'AirPlay 1' }), 'AirPlay 1');
  assert.equal(speakerOutputLabel({ playerId: 'airplay:a' }), 'AirPlay');
  assert.equal(speakerOutputLabel({ playerId: 'airplay:a', playerKind: '' }, false, 'AirPlay 1'), 'AirPlay 1', 'live health kind wins / fills in');
  assert.equal(airPlayVersionLabel(null, undefined), 'AirPlay');
  assert.equal(speakerOutputLabel({ playerId: 'cast:c' }), 'Cast');
  assert.equal(speakerOutputLabel({ playerId: 'dlna:d' }), 'DLNA');
});

test('browser players', () => {
  assert.equal(speakerOutputLabel({ playerId: 'web-1', isWeb: true, name: "Trevor's iPhone" }), 'Browser · phone');
  assert.equal(speakerOutputLabel({ playerId: 'web-2', isWeb: true, name: 'Chrome' }), 'Browser');
});

test('speaker tags (Speaker page, speaker checklist) use the same labels', () => {
  assert.deepEqual(speakerTags({ playerId: 'airplay:a', playerKind: 'AirPlay 1' }).map(t => t.label), ['AirPlay 1']);
  assert.deepEqual(speakerTags({ playerId: 'airplay:a', apHealthKind: 'AirPlay 2 (realtime ALAC)' }).map(t => t.label), ['AirPlay 2']);
  assert.deepEqual(speakerTags({ playerId: 'airplay:a' }).map(t => t.label), ['AirPlay']);
  assert.deepEqual(speakerTags(pc('Speakers (Realtek(R) Audio)', 'analog')).map(t => t.label), ['Analog']);
  assert.deepEqual(speakerTags(pc('Digital Audio (HDMI)', 'hdmi')).map(t => t.label), ['HDMI']);
  assert.equal(localOutputLabel(null), 'Audio output');
});

test('zone speaker cards use speakerOutputLabel and the live AirPlay health kind; /airplay/health kind is kept on the device', () => {
  assert.match(app, /function connOf\(d, phone\) \{[^]*?return speakerOutputLabel\(d, phone, aphOf\(d\)\?\.kind\);/);
  assert.match(app, /speakerOutputLabel, speakerBtnHtml|speakerTags, speakerOutputLabel/);
  assert.match(app, /if \(k\) d\.apHealthKind = k;/);
  assert.ok(!/analog: 'Speakers'/.test(app), 'no generic Speakers label left in app.js');
});

test('Add a speaker: AirPlay rows say AirPlay 2 / AirPlay 1 from the discovery airplay2 flag', () => {
  assert.match(panels, /const apLabel = d => \{ const v = d\.airplay2 \?\? d\.ap2; return v === true \? 'AirPlay 2' : v === false \? 'AirPlay 1' : 'AirPlay'; \};/);
  assert.match(panels, /st\.kind === 'airplay' \? apLabel\(d\) : k\[1\]/);
});

test('Settings > Zones & speakers > AirPlay 2 speakers keeps the toggles and drops the duplicate added-speaker list', () => {
  assert.match(set5, /tgl\('AirPlay 2 speakers'/);
  assert.match(set5, /tgl\('Buffered audio \(AAC\)'/);
  assert.ok(!/ap2\.map\(/.test(set5));
  assert.ok(!/AirPlay 2\/i\.test\(x\.kind/.test(set5));
});
