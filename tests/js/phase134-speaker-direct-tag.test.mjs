import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// HWMP-134 (Trevor, Dec 21 2026): a speaker with "Direct (no processing)" on showed no tag on its Speaker card.
const prem = path.resolve('src/WavWiz.Server/wwwroot/premium');
const q5 = fs.readFileSync(path.join(prem, 'queues5.js'), 'utf8');
const mod = await import(path.join(prem, 'queues5.js'));

test('Speaker cards show a Direct tag while Direct (no processing) is on', () => {
  const spk = (dev, direct) => ({ id: 1, connected: true, playerId: 'pc-a', activeDeviceId: dev, outputs: [{ deviceId: dev, active: true, kind: 'analog', name: 'Speakers', latencyMs: 0, ...(direct === undefined ? {} : { direct }) }] });
  // server flag on the output (page load, no DSP cache)
  let t = mod.speakerDspTags(spk('a', true), {});
  assert.deepEqual(t.map(x => x.label), ['Direct']);
  assert.equal(t[0].cls, 'direct-tag');
  assert.match(t[0].title, /Direct \(no processing\)/);
  // off
  assert.deepEqual(mod.speakerDspTags(spk('b', false), {}), []);
  // server flag wins over an older cached preset
  assert.deepEqual(mod.speakerDspTags(spk('c', false), { dsp: { c: { preset: { direct: true }, bypass: false, presetId: 1 } } }), []);
  // older server without the flag: fall back to the loaded DSP cache
  t = mod.speakerDspTags(spk('d'), { dsp: { d: { preset: { direct: true }, name: 'X', bypass: false, presetId: 1 } } });
  assert.deepEqual(t.map(x => x.label), ['Direct']);
  // Direct on keeps the other in-use tags (Delay) beside it
  const dd = spk('e', true); dd.outputs[0].latencyMs = 25;
  assert.deepEqual(mod.speakerDspTags(dd, {}).map(x => x.label), ['Direct', 'Delay 25 ms']);
  // the connection-type tag is not turned into a second "Direct"
  assert.deepEqual(mod.speakerTags(spk('f', true)).map(x => x.label), ['Analog']);
});

test('Speakers page (desktop + phone) and Zone detail cards render the Direct tag with its tooltip', () => {
  const uses = q5.match(/speakerDspTags\(d, S\)\.map\(t => '<(?:button|span)[^\n]*t\.title/g) || [];
  // Dec 23 2026 (Trevor, t3871u): the old Zone detail cards were removed; the shared DSP tag builder on the Speakers screen cards remains.
  assert.equal(uses.length, 1);
  assert.equal((q5.match(/data-direct="1"/g) || []).length, 1);
  assert.equal((q5.match(/class="mode-tags spk-tagstrip5"[^]*?' \+ tags \+ (refTag \+ )?dspTags/g) || []).length >= 2, true);
});
