import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { speakersGroupedHtml } from '../../src/WavWiz.Server/wwwroot/premium/queues5.js';

const prem = path.resolve('src/WavWiz.Server/wwwroot/premium');
const css = fs.readFileSync(path.join(prem, 'premium.css'), 'utf8');
const app = fs.readFileSync(path.join(prem, 'app.js'), 'utf8');
const I = (name) => '<svg data-i="' + name + '"></svg>';

function sampleS() {
  return {
    activeQueue: 'default', zCol: {},
    groups: [{ id: 1, name: 'Basement', deviceIds: [10, 11] }, { id: 2, name: 'Kitchen', deviceIds: [12] }],
    devices: [
      { id: 10, name: 'PCBOXV3D', playerId: 'pc-1', volume: 52, connected: true, outputs: [{ active: true, kind: 'hdmi', bitPerfect: true, latencyMs: 0 }] },
      { id: 11, name: 'Sonos Basement', playerId: 'airplay:b1', volume: 38, connected: true, volLocked: true, volCap: 60, outputs: [{ active: true, kind: 'airplay', latencyMs: 45 }] },
      { id: 12, name: 'Kitchen Era 100', playerId: 'airplay:k1', volume: 35, connected: true, outputs: [{ active: true, kind: 'airplay', latencyMs: 20 }] },
      { id: 13, name: 'Patio Portable', playerId: 'dlna:p1', volume: 28, connected: false, outputs: [{ active: true, kind: 'dlna', latencyMs: 0 }] },
    ],
    qstate: {
      queues: [{ id: 'default', name: 'Main Queue', volume: 45, playing: true }, { id: 'q:2', name: 'Kitchen Radio', volume: 40, playing: false }],
      zones: [],
      speakers: [
        { id: 10, name: 'PCBOXV3D', volume: 52, connected: true, queueId: 'default', queueName: 'Main Queue' },
        { id: 11, name: 'Sonos Basement', volume: 38, connected: true, queueId: 'default', queueName: 'Main Queue', volumeCeiling: 60 },
        { id: 12, name: 'Kitchen Era 100', volume: 35, connected: true, queueId: 'q:2', queueName: 'Kitchen Radio' },
        { id: 13, name: 'Patio Portable', volume: 28, connected: false, queueId: null, queueName: null },
      ],
    },
  };
}

test('HWMP-126: desktop Speakers cards use fixed grid columns (icon | name | slider | % + lock + menu) with tags on a bottom strip (HWMP-155: queue pill moved to the ••• menu)', () => {
  const html = speakersGroupedHtml(sampleS(), I, { isPhone: false, canTalk: true });
  const cards = html.split('<div class="card spk-card spg-card"').slice(1);
  assert.equal(cards.length, 4);
  for (const c of cards) {
    const order = ['spg-ico', 'class="spg-namecol"', 'class="spk-cvol spg-vol"', 'class="spg-ctl"', 'class="mode-tags spk-tagstrip5"'].map(k => c.indexOf(k));
    assert.ok(order.every(i => i >= 0), 'every desktop card has icon, name, slider, controls and tag strip');
    assert.ok(!c.includes('spg-qslot') && !c.includes('spg-qpill'), 'HWMP-155: no queue pill on the card');
    assert.deepEqual([...order].sort((a, b) => a - b), order, 'columns appear in grid order');
    // % + Volume Lock + ••• live together in the right-hand control column, outside the slider column.
    assert.doesNotMatch(c.slice(order[2], order[3]), /chk-pct|spklk/);
    const ctl = c.slice(order[3], order[4]);
    assert.match(ctl, /chk-pct/);
    assert.match(ctl, /data-act="spkvollock"/);
    assert.match(ctl, /data-act="spkmenu"/);
    assert.doesNotMatch(c, /spk-cleft|spk-cchips|spg-namerow/);
  }
  assert.match(html, /vcap-hatch/, 'Volume Lock hatched cap still rendered');

  const rule = css.match(/html\.pm:not\(\.handset\) \.spg-list \.spk-card\.spg-card\{display:grid;grid-template-columns:([^;]+);/);
  assert.ok(rule, 'desktop grouped speaker card grid rule exists');
  const cols = rule[1].trim().split(/\s+(?![^(]*\))/);
  assert.equal(cols.length, 5, 'five strict columns');
  // HWMP-155: the queue slot column was removed; the later override has four columns.
  assert.match(css, /html\.pm:not\(\.handset\) \.spg-list \.spk-card\.spg-card\{grid-template-columns:40px minmax\(0,\d+px\) minmax\(\d+px,1fr\) \d+px\}/);
  assert.match(css, /\.spg-list \.spk-card\.spg-card > \.spg-vol\{grid-column:3\}/);
  assert.equal(cols[0], '40px');
  assert.match(cols[1], /^minmax\(0,\d+px\)$|^\d+px$/);
  assert.match(cols[2], /^\d+px$/);
  assert.match(cols[3], /^minmax\(\d+px,1fr\)$/);
  assert.match(cols[4], /^\d+px$/);
  assert.match(css, /\.spg-list \.spk-card\.spg-card > \.spk-tagstrip5\{grid-column:1 \/ -1;grid-row:2;[^}]*border-top:1px solid rgba\(255,255,255,\.06\)/);
  assert.match(css, /\.spg-list \.spk-card\.spg-card > \.spg-ctl \.chk-pct\{flex:0 0 38px/);
  assert.match(app, /host\.closest\('\.spg-card'\)/, 'live % readout still updates after moving the % into the control column');
});

test('HWMP-126: phone Speakers cards keep their existing layout', () => {
  const ph = speakersGroupedHtml(sampleS(), I, { isPhone: true, canTalk: true });
  assert.match(ph, /pspk-card spg-card/);
  assert.match(ph, /class="spg-ptop"/);
  assert.match(ph, /class="row pspk-vol( spg-pvol)?"/);
  assert.doesNotMatch(ph, /spg-qslot|spg-ctl|spg-ico/);
  assert.doesNotMatch(css, /html\.handset[^{]*\.spg-(qslot|ctl)\b/);
});
