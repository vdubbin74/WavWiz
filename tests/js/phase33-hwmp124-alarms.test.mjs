// HWMP-124 (Trevor, Dec 21 2026): Alarm vs Schedule actions (t3649u), multi-zone alarms / schedules with
// Set volumes filtered to the picked zones, scene pick shows the scene's speakers + volumes (t3646u), rail Queues hash fix.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

for (const m of ['Element', 'HTMLElement', 'customElements', 'document', 'window']) if (!(m in globalThis)) globalThis[m] = m === 'document' || m === 'window' ? {} : class {};
const { actionsFor, speakersInZones, sceneSpeakers, STOP_HINT } = await import('../../src/WavWiz.Server/wwwroot/premium/sched5.js');

const prem = path.resolve('src/WavWiz.Server/wwwroot/premium');
const rd = f => fs.readFileSync(path.join(prem, f), 'utf8');
const sched = rd('sched5.js'), app = rd('app.js');
const labels = list => list.map(([, l]) => l);

test('Alarm editor offers only Play something and Apply a scene; Schedule editor offers all four', () => {
  assert.deepEqual(labels(actionsFor(true, null)), ['Play something', 'Apply a scene']);
  assert.deepEqual(labels(actionsFor(true, 'play')), ['Play something', 'Apply a scene']);
  assert.deepEqual(labels(actionsFor(false, null)), ['Apply a scene', 'Set volumes', 'Stop playback', 'Play something']);
  // legacy alarm saved with Set volumes / Stop playback keeps its own action
  assert.deepEqual(labels(actionsFor(true, 'stop')), ['Play something', 'Apply a scene', 'Stop playback']);
  assert.match(sched, /seg\('action', actionsFor\(isA, r \? st\.action : null\), a\)/);
  assert.match(sched, /if \(!isA && a === 'stop'\) h \+= '<div class="sm al5hint" data-stop-hint>' \+ STOP_HINT/);
  assert.equal(STOP_HINT, 'Scheduled shutoff — stops playback at this time (e.g. bedtime).');
});

const groups = [
  { id: 1, name: 'Basement', deviceIds: [1, 2] },
  { id: 2, name: 'Kitchen', deviceIds: [3] },
  { id: 3, name: 'Bathroom', deviceIds: [4] }
];
const devices = [{ id: 1, name: 'Basement L' }, { id: 2, name: 'Basement R' }, { id: 3, name: 'Kitchen Era' }, { id: 4, name: 'Bath' }, { id: 5, name: 'Loose speaker' }];

test('Multi-zone selection: chips replace the single-zone dropdown; Everywhere clears zones', () => {
  assert.ok(!sched.includes("sel('zone'"), 'old single-zone <select> is gone');
  assert.match(sched, /data-zk=""[^>]*>Everywhere</);
  assert.match(sched, /data-zk="' \+ esc\(k\)/);
  assert.match(sched, /data-spk="' \+ d\.id/, 'individual speaker chips rendered below zone shortcuts');
  assert.match(sched, /zoneKeys: exactZones\.slice\(\)/, 'saves backward-compatible zoneKeys alongside zoneKey');
  assert.match(sched, /if \(play \|\| a === 'stop' \|\| a === 'volumes'\)/, 'Set volumes also gets the zone chips');
});

test('Set volumes lists only speakers in the selected zone(s); Everywhere lists all', () => {
  assert.deepEqual(speakersInZones([], groups, devices).map(d => d.id), [1, 2, 3, 4, 5]);
  assert.deepEqual(speakersInZones(['g:1'], groups, devices).map(d => d.name), ['Basement L', 'Basement R']);
  assert.deepEqual(speakersInZones(['g:1', 'g:2'], groups, devices).map(d => d.name), ['Basement L', 'Basement R', 'Kitchen Era']);
  assert.match(sched, /const selSpks = selectedSpeakers\(\);/);
  assert.match(sched, /selSpks\.map\(d => '<div class="al5vol"/);
  assert.match(sched, /selectedIds\.map\(deviceId => \(\{ deviceId, volume: st\.vols\.get\(deviceId\)/, 'saving writes only the selected speakers and their target volumes');
});

test('Picking a scene lists its speakers with the scene volumes (zones expanded to speakers)', () => {
  const recipeScene = { id: 7, name: 'Evening', members: [], recipe: { zoneIds: [1], deviceIds: [3], volumes: { 'z:1': 22, 'd:3': 35 } } };
  assert.deepEqual(sceneSpeakers(recipeScene, groups, devices), [
    { id: 3, name: 'Kitchen Era', vol: 35, off: false },
    { id: 1, name: 'Basement L', vol: 22, off: false },
    { id: 2, name: 'Basement R', vol: 22, off: false }
  ]);
  const memberScene = { id: 8, name: 'Night', members: [{ deviceId: 4, volume: 12, enabled: true }, { deviceId: 3, volume: 50, enabled: false }] };
  assert.deepEqual(sceneSpeakers(memberScene, groups, devices), [
    { id: 4, name: 'Bath', vol: 12, off: false },
    { id: 3, name: 'Kitchen Era', vol: null, off: true }
  ]);
  assert.match(sched, /Speakers and volumes from this scene/);
  assert.match(sched, /data-scene-speakers/);
});

test('Rail Queues click keeps the URL hash in step (#queue) after stepping back in history', () => {
  assert.match(app, /if \(navIgnore\) \{ navIgnore--; syncRouteHash\(\); return; \}/);
  const i = app.indexOf('function syncRouteHash(');
  assert.ok(i > 0);
  const body = app.slice(i, app.indexOf('\n}\n', i));
  assert.match(body, /'#queue\/'/);
  assert.match(body, /'#' \+ S\.route/);
});
