import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  phoneCalMode, friendlyCalError, buildStepItems, isAirPlaySpeaker,
  calStartHtml, calPhoneDirectHtml, calPhoneHttpsHtml, calDesktopQrHtml,
  calProgressHtml, calErrorHtml, calResultsHtml
} from '../../src/WavWiz.Server/wwwroot/premium/cal5-ui.js';

const www = path.resolve('src/WavWiz.Server/wwwroot/premium');
const cal5Js = fs.readFileSync(path.join(www, 'cal5.js'), 'utf8');
const appJs = fs.readFileSync(path.join(www, 'app.js'), 'utf8');
const css = fs.readFileSync(path.join(www, 'premium.css'), 'utf8');
const I = (n) => '<svg data-i="' + n + '"></svg>';

const sampleSpeakers = [
  { id: 10, name: 'PCBOXV3D', playerId: 'pc-1', connected: true, outputs: [{ active: true }] },
  { id: 11, name: 'Kitchen Sonos', playerId: 'airplay:sonos-kitchen', connected: true, outputs: [{ active: true }] },
  { id: 12, name: 'Bathroom Sonos', playerId: 'airplay:sonos-bath', connected: true, outputs: [{ active: true }] }
];
const sampleGroups = [
  { id: 1, name: 'Basement', deviceIds: [10] },
  { id: 2, name: 'Kitchen', deviceIds: [11] },
  { id: 3, name: 'Bathroom', deviceIds: [12] }
];

test('phoneCalMode routes phone+HTTPS to in-app mic, phone+HTTP to needs-https, and desktop to qr', () => {
  assert.equal(phoneCalMode({ isPhone: true, isSecureContext: true }), 'in-app');
  assert.equal(phoneCalMode({ isPhone: true, isSecureContext: false }), 'needs-https');
  assert.equal(phoneCalMode({ isPhone: false, isSecureContext: true }), 'qr');
  assert.equal(phoneCalMode({ isPhone: false, isSecureContext: false }), 'qr');
});

test('Phone on HTTPS renders direct "Use this phone" flow with NO QR code and keeps Copy link for another phone', () => {
  const st = { ref: 10, sel: new Set([11, 12]), how: 'phone', quality: 'quick', testVolume: 100, pc: null, mic: null, pcs: [] };
  const start = calStartHtml(st, { zs: sampleSpeakers, groups: sampleGroups, isPhone: true, isSecureContext: true, I });
  assert.match(start, /Use this phone/);
  assert.match(start, /Ready on this phone/);
  assert.match(start, /Continue with this phone/);
  assert.match(start, /AirPlay \/ Sonos/);
  assert.doesNotMatch(start, /qr.svg|Scan with your phone/i);
  assert.doesNotMatch(start, /Rooms?/i);

  const direct = calPhoneDirectHtml({ ref: sampleSpeakers[0], targets: sampleSpeakers.slice(1), testVolume: 100, quality: 'quick', I });
  assert.match(direct, /Allow mic &amp; start/);
  assert.match(direct, /data-c5="start-this-phone"/);
  assert.match(direct, /Copy link for another phone/);
  assert.doesNotMatch(direct, /qr.svg|Scan with your phone/i);
});

test('Phone on plain HTTP shows plain-language HTTPS prompt with direct Phone & HTTPS settings link', () => {
  const html = calPhoneHttpsHtml({ I });
  assert.match(html, /Secure HTTPS connection needed/);
  assert.match(html, /data-c5="gohttps"/);
  assert.match(html, /Open Phone &amp; HTTPS settings/);
  assert.match(html, /data-c5="copylink"/);
  assert.doesNotMatch(html, /qr.svg/i);
});

test('Desktop keeps QR code flow alongside Copy link button', () => {
  const st = { ref: 10, sel: new Set([11, 12]), how: 'phone', quality: 'quick', testVolume: 100, pc: null, mic: null, pcs: [] };
  const start = calStartHtml(st, { zs: sampleSpeakers, groups: sampleGroups, isPhone: false, isSecureContext: true, I });
  assert.match(start, /Use your phone/);
  assert.match(start, /Show phone QR &amp; link/);

  const qr = calDesktopQrHtml({ token: 'tok123', url: 'https://192.168.1.50:8443/calmic.html?cal=tok123', statusText: 'Waiting for your phone…', I });
  assert.match(qr, /qr.svg/);
  assert.match(qr, /Scan with your phone/);
  assert.match(qr, /data-c5="copylink"/);
});

test('friendlyCalError translates raw SESSION_FAILED and offline jargon into plain language with next step', () => {
  const e1 = friendlyCalError("SESSION_FAILED · that zone's player is offline");
  assert.doesNotMatch(e1.title + ' ' + e1.body, /SESSION_FAILED/i);
  assert.match(e1.title, /offline/i);
  assert.match(e1.hint, /Zones/i);

  const e2 = friendlyCalError('that AirPlay/Sonos speaker is offline - reconnect it in Zones & speakers');
  assert.match(e2.title, /AirPlay \/ Sonos speaker is offline/);

  const e3 = friendlyCalError('NOT_HEARD');
  assert.match(e3.title, /too quiet/i);
  assert.doesNotMatch(e3.hint, /room/i);

  const errCard = calErrorHtml({ raw: 'SESSION_FAILED · offline', isPhone: true, I });
  assert.doesNotMatch(errCard, /SESSION_FAILED/);
  assert.match(errCard, /resumed automatically/i);
});

test('Per-speaker progress list includes Reference speaker, each target speaker, and Review & apply delay step', () => {
  const steps = buildStepItems(sampleSpeakers[0], sampleSpeakers.slice(1));
  assert.equal(steps.length, 4);
  assert.equal(steps[0].name, 'PCBOXV3D');
  assert.equal(steps[0].role, 'Reference speaker');
  assert.equal(steps[1].name, 'Kitchen Sonos');
  assert.equal(steps[1].role, 'AirPlay / Sonos');
  assert.equal(steps[3].key, 'apply');
  assert.equal(isAirPlaySpeaker(sampleSpeakers[1]), true);
  assert.equal(isAirPlaySpeaker(sampleSpeakers[0]), false);

  steps[0].status = 'done';
  steps[1].status = 'measuring';
  const html = calProgressHtml({
    title: 'Calibrating with this phone',
    stepsList: steps,
    pct: 45,
    statusText: 'Listening to Kitchen Sonos',
    subText: 'Keep the space quiet…',
    guidePrompt: null,
    log: ['Clock synced (4.2 ms round trip)', 'PCBOXV3D: heard'],
    I
  });
  assert.match(html, /c5steplist/);
  assert.match(html, /Measured/);
  assert.match(html, /Measuring…/);
  assert.match(html, /Kitchen Sonos/);
});

test('cal5.js calls requestMicSync synchronously inside click handler and app.js wires goHttps', () => {
  assert.match(cal5Js, /requestMicSync\(\{ nav: navigator \}\)/);
  assert.match(appJs, /goHttps:/);
  assert.match(css, /.c5steplist/);
  assert.match(css, /html.handset .pm-sheet-c.cal5/);
});
