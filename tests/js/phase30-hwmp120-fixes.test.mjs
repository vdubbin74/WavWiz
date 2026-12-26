import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { inputCardHtml } from '../../src/WavWiz.Server/wwwroot/premium/inp5.js';
import { speakerChecklistHtml, speakersGroupedHtml, speakerVolCeiling } from '../../src/WavWiz.Server/wwwroot/premium/queues5.js';

const app = fs.readFileSync('src/WavWiz.Server/wwwroot/premium/app.js', 'utf8');
const css = fs.readFileSync('src/WavWiz.Server/wwwroot/premium/premium.css', 'utf8');
const player5 = fs.readFileSync('src/WavWiz.Server/wwwroot/premium/player5.js', 'utf8');
const inpSvc = fs.readFileSync('src/WavWiz.Server/Inputs/InputService.cs', 'utf8');
const I = (n) => '<i-' + n + '/>';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

test('#1 Radio Now Playing prioritizes live ICY track title and uses single-line scrolling marquee in full-screen NP', () => {
  assert.match(app, /const nowTitle = n => isRadio\(n\?\.item\)\s*\?\s*\(n\?\.liveSong \|\| n\?\.liveTitle \|\| n\?\.item\?\.title/);
  assert.match(app, /if \(isRadio\(n\?\.item\)\) \{\s*const st = n\?\.item\?\.title \|\| '';\s*if \(n\?\.liveSong && n\?\.liveArtist\) return n\.liveArtist/);
  assert.match(app, /<div class="info"><h1>' \+ ttl\(nowTitle\(n\)\) \+ '<\/h1>' \+ npSubLine\(n, true\)/);
  assert.match(app, /<div class="info"><h1>' \+ ttl\(nowTitle\(n\)\) \+ '<\/h1>' \+ npSubLine\(n, true, true\)/);
  assert.match(css, /html\.pm \.pg-np \.info\{max-width:min\(760px,calc\(100% - 48px\)\)/);
  assert.match(css, /html\.pm \.pg-np \.info h1\{white-space:nowrap;overflow:hidden/);
});

test('#2/#7/#9 Unified volume model: NO zone volume, per-speaker Volume Lock only, Queue master volume, no duplicate zone subtitle', () => {
  const S = {
    activeQueue: 'default',
    spkExp: { 1: true },
    devices: [{ id: 10, name: 'PCBOXV3D', volume: 50, volLocked: true, volCap: 0 }],
    qstate: {
      queues: [{ id: 'default', name: 'Main Queue', isDefault: true, volume: 50, volumeLock: false, deviceIds: [10], zoneIds: [1], playing: true }],
      zones: [{ id: 1, name: 'Basement', deviceIds: [10], queueId: 'default', queueName: 'Main Queue', zoneLock: false, volumeLock: false, volume: 50 }],
      speakers: [{ id: 10, name: 'PCBOXV3D', volume: 50, connected: true, enabled: true, queueId: 'default', volumeCeiling: null }]
    }
  };
  assert.equal(speakerVolCeiling(S.devices[0], S), null);
  S.qstate.speakers[0].volumeCeiling = 45;
  assert.equal(speakerVolCeiling(S.devices[0], S), 45);

  const chk = speakerChecklistHtml(S, I, false);
  assert.ok(!chk.includes('data-act="qvollock"'), 'no Queue Volume Lock toggle');
  assert.ok(!chk.includes('data-act="zvolv2"'), 'no Zone volume slider in speaker checklist');
  assert.ok(chk.includes('data-act="spkvollock"'), 'per-speaker Volume Lock button present');

  const g = { id: 1, name: 'Basement', deviceIds: [10] };
  const dev = { id: 10, name: 'PCBOXV3D', playerId: 'pc-1', volume: 50, connected: true, outputs: [] };
  // Dec 23 2026 (Trevor, t3871u): the old Zone detail page was removed; check the Speakers screen instead.
  const SS = { ...S, groups: [g], devices: [dev] };
  const dzd = speakersGroupedHtml(SS, I, { isPhone: false, canTalk: true });
  const pzd = speakersGroupedHtml(SS, I, { isPhone: true, canTalk: true });
  for (const h of [dzd, pzd]) {
    assert.ok(!h.includes('data-act="zvolv2"'), 'no Zone volume slider on the Speakers screen');
    assert.ok(!h.includes('data-act="zvollock"'), 'no Zone Volume Lock toggle on the Speakers screen');
    assert.ok(h.includes('data-act="spkvollock"'), 'per-speaker Volume Lock on speaker row');
    assert.ok(!h.includes('playing Main Queue'), '#9 duplicate playing queue subtitle removed');
  }
  assert.ok(!app.includes('data-act="zvolv2"'), 'no Zone volume slider left anywhere in app.js');
});

test('#3 & #5 Inputs card uses Play/Stop to active queue (no Play here/Everywhere), server routes queueId, and WavWiz Player desktop window never opens /ws/room', () => {
  const loop = { id: 'i1', kind: 'loopback', name: 'PCBOXV3D · Speakers', enabled: true, playing: false, pc: 'PCBOXV3D' };
  const h = inputCardHtml(loop, { I, esc, adm: true, queueName: 'Main Queue' });
  assert.ok(h.includes('>Play</span>'), 'single Play button');
  assert.ok(!h.includes('Play here'), 'no Play here button');
  assert.ok(!h.includes('Everywhere'), 'no Everywhere button');
  assert.match(app, /case 'inplay': \{ const qid = activeQueueId\(S\); return act\('\/inputs\/' \+ id \+ '\/play', \{ queueId: qid, zoneId: qid \}/);
  assert.match(inpSvc, /if \(_s\.Registry\.Exists\(zone\)\) cond = _s\.Registry\.Get\(zone\)/);
  assert.match(player5, /if \(isPlayerUa\(\)\) \{/);
  assert.match(app, /player5\?\.isPlayerApp\?\.\(\) \? '' :/);
});

test('#4 Loopback settings popover (.pm-panel) clamps max-height to viewport and scrolls cleanly at 1280x720', () => {
  assert.match(css, /\.pm-pop\.pm-panel\{[^}]*max-height:calc\(100vh - 56px\)/);
  assert.match(css, /\.pm-pn-b\{[^}]*overflow-y:auto/);
  assert.match(app, /if \(p\.classList\.contains\('pm-panel'\)\) p\.style\.maxHeight = maxH \+ 'px';/);
});

test('#6 & #8 Radio station click & Library right-click menus use active Queue model (no legacy zone queues)', () => {
  assert.match(app, /const name = S\.qstate\?\.queues\?\.length \? activeQueueObj\(S\)\.name : curGroup\(\)\?\.name;/);
  assert.match(app, /const playingId = isRadio\(S\.now\?\.item\) \? \(S\.now\.item\.radioId \?\? S\.now\.item\.refId \?\? null\) : null;/);
  const qim = app.slice(app.indexOf('function queueInMenu('), app.indexOf('const zpOf ='));
  assert.ok(qim.includes('S.qstate?.queues'), 'queueInMenu lists active queues');
  assert.ok(!qim.includes('zoneItems('), 'queueInMenu no longer lists legacy zones');
  assert.ok(!qim.includes('zpOf('), 'queueInMenu no longer posts to legacy zone playbackId');
});
