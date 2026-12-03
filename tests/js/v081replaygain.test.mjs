// WavWiz 0.8.1: Volume leveling (ReplayGain) is Off by default; a mode the user already saved is kept (only the unset default changed).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const js = process.env.JS_DIR || new URL('../../src/WavWiz.Server/wwwroot/js', import.meta.url).pathname;
const root = new URL('../../', import.meta.url).pathname;
test('0.8.1: ReplayGain default Off on the server, in Settings and in Reset this section', () => {
  const cs = readFileSync(root + 'src/WavWiz.Server/Media/Loudness.cs', 'utf8');
  assert.match(cs, /public const string DefaultMode = "off";/);
  assert.match(cs, /Modes\.Contains\(m\) \? m : DefaultMode/);   // a saved auto / track / album is used as it is
  const s = readFileSync(js + '/settings.js', 'utf8');
  assert.match(s, /'playback\.replayGain': 'off'/); assert.doesNotMatch(s, /'playback\.replayGain': 'auto'/);
  assert.match(s, /settings\['playback\.replayGain'\] : 'off';/);
  assert.match(s, /\['off', 'Off \(default\) - play files exactly as they are'\]/);
  assert.match(readFileSync(root + 'docs/FIRST-RUN.md', 'utf8'), /Volume leveling \(ReplayGain\)\*\* is Off by default/);
});
