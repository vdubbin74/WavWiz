// 0.8.2 Announce LOUDNESS: the server matches the chime + voice to the music; Settings > Playback only holds a small offset (announce.levelDb, -12..+6, default 0).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
const www = process.env.WW_WWW || join(here, '../../src/WavWiz.Server/wwwroot');
const root = join(www, '..');
const rd = f => readFileSync(join(www, f), 'utf8');

test('the offset choices are centred on "same loudness as the music" and map any saved number to the nearest choice', () => {
  const a = rd('js/announce.js');   // announce.js needs a DOM, so the two pure pieces are lifted out of the source and run here
  const choices = a.match(/export const LEVEL_CHOICES = (\[\[.*?\]\]);/)[1], fn = a.match(/export const levelChoice = (v => \{.*\});/)[1];
  const LEVEL_CHOICES = new Function(`return ${choices}`)(), levelChoice = new Function('LEVEL_CHOICES', `return ${fn}`)(LEVEL_CHOICES);
  assert.match(a, /export const LEVEL_KEY = 'announce\.levelDb'/);
  assert.deepEqual(LEVEL_CHOICES.map(c => c[0]), [-6, -3, 0, 3, 6]);
  assert.match(LEVEL_CHOICES.find(c => c[0] === 0)[1], /Same loudness as the music/);
  assert.equal(levelChoice(undefined), 0); assert.equal(levelChoice('junk'), 0); assert.equal(levelChoice(-12), -6); assert.equal(levelChoice(2), 3); assert.equal(levelChoice(-1), 0);
});

test('Settings > Playback shows the loudness row under the chime row, and writes the number through putSettings', () => {
  const set = rd('js/settings.js');
  assert.match(set, /announceSettingsRow\(settings, admin, putSettings\), announceLevelRow\(settings, admin, putSettings\)/);
  const a = rd('js/announce.js');
  assert.match(a, /await put\(\{ \[LEVEL_KEY\]: Number\(v\) \}\)/);
});

test('server: the voice is matched to the music through AnnounceMixer (MatchLevel + LevelDb), the setting is bounded and the cold lead-in keeps zones aligned', () => {
  const svc = readFileSync(join(root, 'Announce/AnnounceService.cs'), 'utf8'), mix = readFileSync(join(root, 'Announce/AnnounceMixer.cs'), 'utf8'), cond = readFileSync(join(root, 'Playback/Conductor.cs'), 'utf8'), sys = readFileSync(join(root, 'Api/SystemApi.cs'), 'utf8');
  assert.match(svc, /LevelKey = "announce\.levelDb"/); assert.match(svc, /MatchLevel = true/); assert.match(svc, /Math\.Clamp\(v, -12, 6\)/);
  assert.match(sys, /\[Announce\.AnnounceService\.LevelKey\] = \(-12, 6\)/);
  assert.match(mix, /DefaultMusicRmsDb = -16/); assert.match(mix, /MaxVoiceGainDb = 12/); assert.match(mix, /MinVoiceGainDb = -24/);
  assert.match(cond, /m\.SetPreRoll\(Announce\.AnnounceMixer\.ColdPreRollMs\)/); assert.match(cond, /m\.StartAtUs = Math\.Max\(Clock\.NowUs, m\.StartAtUs - Announce\.AnnounceMixer\.ColdPreRollMs \* 1000L\)/);
  assert.match(svc, /announce: begin/);   // one log line per announcement: cold / warm, start offset, level
});
