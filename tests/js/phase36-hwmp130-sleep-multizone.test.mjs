import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// HWMP-130 (Dec 21 2026): the Sleep timer can target several zones at once (Scenes > Sleep timer card and the moon-button popover).
const prem = path.resolve('src/WavWiz.Server/wwwroot/premium');
const app = fs.readFileSync(path.join(prem, 'app.js'), 'utf8');
const css = fs.readFileSync(path.join(prem, 'premium.css'), 'utf8');
const fn = (name) => { const i = app.indexOf('function ' + name + '('); assert.ok(i >= 0, name + ' exists'); return app.slice(i, app.indexOf('\n}\n', i) + 3); };

// Load the pure helpers with stubbed zone names.
const names = { 'g:1': 'Basement', 'g:2': 'Kitchen', 'g:3': 'Bathroom', 'g:4': 'Garage' };
const src = ['parseSleepPick', 'sleepToggleKeys', 'sleepTargetsName', 'sleepTargetName', 'sleepBody'].map(fn).join('\n');
const H = new Function('zoneTargetName', 'S', src + '\nreturn { parseSleepPick, sleepToggleKeys, sleepTargetsName, sleepBody };')(k => names[k] || null, { groups: [], jukebox: null });

test('Sleep timer: zone pills toggle on and off, several zones at once', () => {
  let k = H.sleepToggleKeys([], 'g:1'); assert.deepEqual(k, ['g:1']);
  k = H.sleepToggleKeys(k, 'g:2'); assert.deepEqual(k, ['g:1', 'g:2'], 'Basement + Kitchen');
  k = H.sleepToggleKeys(k, 'g:3'); assert.deepEqual(k, ['g:1', 'g:2', 'g:3']);
  k = H.sleepToggleKeys(k, 'g:2'); assert.deepEqual(k, ['g:1', 'g:3'], 'clicking a picked zone unchecks it');
});

test('Sleep timer: Everywhere clears zones, a zone leaves Everywhere, last zone off falls back to Everywhere', () => {
  assert.deepEqual(H.sleepToggleKeys(['g:1', 'g:2'], ''), [], 'Everywhere clears individual picks');
  assert.deepEqual(H.sleepToggleKeys([], 'g:2'), ['g:2'], 'a zone while Everywhere is picked selects that zone');
  assert.deepEqual(H.sleepToggleKeys(['g:2'], 'g:2'), [], 'unchecking the last zone = Everywhere');
  assert.deepEqual(H.sleepToggleKeys(['', 'g:1'], 'g:1'), [], 'stray empty keys ignored');
});

test('Sleep timer: stored pick reads new arrays and the old single-key string', () => {
  assert.deepEqual(H.parseSleepPick('["g:1","g:2"]'), ['g:1', 'g:2']);
  assert.deepEqual(H.parseSleepPick('[]'), []);
  assert.deepEqual(H.parseSleepPick('g:3'), ['g:3'], 'legacy single key');
  assert.deepEqual(H.parseSleepPick(''), [], 'legacy Everywhere');
});

test('Sleep timer: status line names the running zones', () => {
  assert.equal(H.sleepTargetsName([]), 'Everywhere');
  assert.equal(H.sleepTargetsName(['g:1']), 'Basement');
  assert.equal(H.sleepTargetsName(['g:1', 'g:2']), 'Basement, Kitchen');
  assert.equal(H.sleepTargetsName(['g:1', 'g:2', 'g:3']), '3 zones');
});

test('Sleep timer: request body stays backward compatible and sends zoneKeys for 2+ zones', () => {
  assert.deepEqual(H.sleepBody(30, []), { mode: 'minutes', minutes: 30 }, 'Everywhere: no target, as before');
  assert.deepEqual(H.sleepBody('30', ['g:1']), { mode: 'minutes', minutes: 30, zoneKey: 'g:1' }, 'one zone: legacy zoneKey');
  assert.deepEqual(H.sleepBody(15, ['g:1', 'g:2']), { mode: 'minutes', minutes: 15, zoneKeys: ['g:1', 'g:2'], zoneKey: 'g:1' });
  assert.deepEqual(H.sleepBody('song', ['g:1', 'g:2']), { mode: 'song', zoneKeys: ['g:1', 'g:2'], zoneKey: 'g:1' });
  assert.deepEqual(H.sleepBody('off', ['g:1', 'g:2']), { mode: 'off' }, 'Off cancels regardless of targets');
  assert.deepEqual(H.sleepBody(45, 'g:2'), { mode: 'minutes', minutes: 45, zoneKey: 'g:2' }, 'legacy single-key callers still work');
});

test('Sleep timer: card and moon popover share the multi-zone pills', () => {
  assert.match(fn('sleepTargetsHtml'), /aria-pressed=/);
  assert.match(fn('sleepTargetsHtml'), /keys\.includes\(k\) : !keys\.length/, 'Everywhere lit only when no zone is picked');
  assert.match(fn('sleepCardHtml'), /sleepTargetsHtml\(keys, 'data-act="sleepzone" data-k'\)/);
  assert.match(fn('sleepPopHtml'), /Applies to/);
  assert.match(fn('sleepPopHtml'), /sleepTargetsHtml\(sleepSelKeys\(\), 'data-slpp'\)/);
  for (const v of ["[15, '15 min']", "[30, '30 min']", "[45, '45 min']", "[60, '60 min']", "['song', 'After this song']", "['off', 'Off']"]) assert.ok(fn('sleepPopHtml').includes(v), v);
  assert.match(app, /case 'sleep': return openSleepPop\(a\);/);
  assert.match(fn('sleepSelKeys'), /if \(sleepOn\(\)\) return sleepRunKeys\(\);/, 'running timer zones light up');
  assert.match(css, /\.pm-pop\.slp5-pop/);
});

test('Sleep timer backend: zoneKeys accepted, several zones stopped together', () => {
  const svc = fs.readFileSync(path.resolve('src/WavWiz.Server/Features/SleepService.cs'), 'utf8');
  const api = fs.readFileSync(path.resolve('src/WavWiz.Server/Api/FeaturesApi.cs'), 'utf8');
  assert.match(api, /SleepKeys\(b\)/);
  assert.match(svc, /List<string>\? zoneKeys = null/);
  assert.match(svc, /if \(multi\) StopKeys\(ZoneKeys\);/);
  assert.match(svc, /else if \(ZoneKey != null\) Cond\(ZoneKey\)\.Stop\(\);/, 'single-zone behavior unchanged');
});
