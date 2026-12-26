// Dec 20 2026 (Trevor): "The visuals are not responding with the music on now playing or the jukebox screen" and
// "The eq is not responding to the music in the speaker settings page either". Queue-first plays each queue in its own playback group, but the
// Premium visualizer feed key was still the old zone key "g:<zone id>" (and "none" on the Jukebox page unless the classic Jukebox session ran).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { installViz5 } from '../../src/WavWiz.Server/wwwroot/premium/viz5.js';

const base = () => ({
  route: 'np', open: null, activeQueue: 'default', jukebox: { running: false, zoneKey: null },
  qstate: {
    queues: [
      { id: 'default', name: 'Main Queue', isJukebox: false },
      { id: 'q:rock', name: 'Rock', isJukebox: false },
    ],
    zones: [
      { id: 1, name: 'Basement', queueId: 'default' },
      { id: 2, name: 'Kitchen', queueId: 'q:rock' },
      { id: 3, name: 'Patio', queueId: null },
    ],
    speakers: [
      { id: 10, queueId: 'default' }, { id: 12, queueId: 'q:rock' }, { id: 13, queueId: null },
    ],
  },
});

function keyFor(S, { sel = null } = {}) {
  globalThis.__pm = S;
  const v = installViz5({ curGroup: () => ({ id: 1 }), selSpeaker: () => sel });
  v.sync({ querySelectorAll: () => [] });
  return globalThis.__wavwizZoneKey;
}

test('Now Playing follows the active queue, not the old zone key', () => {
  assert.equal(keyFor(base()), 'default');
  assert.equal(keyFor({ ...base(), activeQueue: 'q:rock' }), 'q:rock');
  assert.equal(keyFor({ ...base(), route: 'home', activeQueue: 'q:gone' }), 'default', 'a closed active queue falls back to the first queue');
});

test('Speaker settings EQ follows the queue the open zone (or picked speaker) is checked onto', () => {
  assert.equal(keyFor({ ...base(), route: 'zones', open: 2 }), 'q:rock');
  assert.equal(keyFor({ ...base(), route: 'zones', open: '1' }), 'default');
  assert.equal(keyFor({ ...base(), route: 'zones', open: 3 }), 'none', 'a zone on no queue stays idle');
  assert.equal(keyFor({ ...base(), route: 'zones', open: 1 }, { sel: 12 }), 'q:rock', 'the picked speaker\'s own queue wins');
  assert.equal(keyFor({ ...base(), route: 'zones', open: 1 }, { sel: 13 }), 'none');
});

test('Jukebox page: classic session zone, dedicated Jukebox queue, idle when off', () => {
  assert.equal(keyFor({ ...base(), route: 'jukebox' }), 'none');
  assert.equal(keyFor({ ...base(), route: 'jukebox', jukebox: { running: true, zoneKey: 'g:2' } }), 'g:2');
  const S = base(); S.route = 'jukebox';
  S.qstate.queues.push({ id: 'jukebox', name: 'Jukebox', isJukebox: true });
  assert.equal(keyFor(S), 'jukebox', 'dedicated Jukebox queue without a classic session');
  S.jukebox = { running: true, zoneKey: 'g:2' };
  assert.equal(keyFor(S), 'g:2', 'classic session whose zone is not on the Jukebox queue');
  S.qstate.zones[1].queueId = 'jukebox';
  assert.equal(keyFor(S), 'jukebox', 'classic session whose zone speakers were moved to the Jukebox queue');
});

test('before the queue list loads the old zone key is kept', () => {
  assert.equal(keyFor({ ...base(), qstate: null }), 'g:1');
});

test('app.js hands viz5 the picked speaker of the open zone', () => {
  const app = fs.readFileSync('src/WavWiz.Server/wwwroot/premium/app.js', 'utf8');
  assert.match(app, /installViz5\(\{ curGroup, selSpeaker:/);
});
