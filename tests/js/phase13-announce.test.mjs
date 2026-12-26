import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// HWMP-102: under queue-first playback Premium's hold-to-talk sent the zone's old playbackId ("default"), so talking to a zone whose
// speakers play another queue said "No speaker is playing in that zone" (or talked to the Main Queue). It now sends "g:<zone id>", and the
// player-bar mic follows the "Announce to" picker instead of always going to every zone.
const root = path.resolve('src/WavWiz.Server/wwwroot');
const app = fs.readFileSync(path.join(root, 'premium/app.js'), 'utf8');
const ann = fs.readFileSync(path.join(root, 'js/announce.js'), 'utf8');
const svc = fs.readFileSync(path.resolve('src/WavWiz.Server/Announce/AnnounceService.cs'), 'utf8');

const src = app.slice(app.indexOf('function annTarget(target)'), app.indexOf('function annReady()'));

function run(target, { groups, pref = null, zone = null, cur = null }) {
  const store = { 'wavwiz.announceTo': pref, 'pm.zone': zone };
  let apiZone;
  const fn = new Function('S', 'curGroup', 'toast', 'setApiZone', 'localStorage', src + '; return annTarget;')(
    { groups }, () => cur, () => {}, z => { apiZone = z; },
    { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); } });
  const ok = fn(target);
  return { ok, apiZone, store };
}
const groups = [{ id: 1, name: 'Basement', playbackId: 'default' }, { id: 2, name: 'Kitchen', playbackId: 'default' }];

test('a zone mic sends the zone as g:<id>, not its old playbackId', () => {
  assert.equal(run('2', { groups }).apiZone, 'g:2');
  assert.equal(run(1, { groups }).store['wavwiz.announceTo'], 'zone');
  assert.doesNotMatch(src, /g\.playbackId/);
});

test('the player-bar mic goes to every zone unless the Announce to picker chose a zone', () => {
  assert.equal(run('everywhere', { groups }).apiZone, null);   // setApiZone(null): the engine sends "everywhere"
  assert.equal(run('everywhere', { groups, pref: 'everywhere', zone: '2' }).apiZone, null);
  assert.equal(run('everywhere', { groups, pref: 'zone', zone: '2' }).apiZone, 'g:2');
  assert.equal(run('everywhere', { groups, pref: 'zone', zone: '99' }).apiZone, null);   // picked zone gone: all zones
});

test('the announce engine keeps a g:<id> target alive', () => {
  assert.match(ann, /c\.key === target/);
});

test('the server looks zones up by the queues their speakers are checked onto', () => {
  assert.match(svc, /QueueFirstTargets/);
  assert.doesNotMatch(svc, /ResolveZone\(zone, forPlay: true\)/);   // announcing never claims / splits a zone any more
});
