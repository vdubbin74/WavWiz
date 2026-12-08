// WavWiz 0.8.1 item 12 Stereo pair: each speaker plays Both (full mix), Left or Right - set in Devices > speaker settings, saved in the speaker's
// own DSP preset (no protocol change: older players ignore the field), applied by the PC / Pi Player (DspChain) and the web speaker (EqChain).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
globalThis.Element ??= class {};
const js = process.env.JS_DIR || new URL('../../src/WavWiz.Server/wwwroot/js', import.meta.url).pathname;
const imp = n => import(pathToFileURL(`${js}/${n}.js`).href);
const src = n => readFileSync(`${js}/${n}.js`, 'utf8');
const cs = p => readFileSync(new URL('../../src/' + p, import.meta.url), 'utf8');

test('0.8.1 stereo pair: normPreset / mapChannel match DspPreset.NormChannel / DspChain.MapChannel', async () => {
  const { normPreset, normChannel, mapChannel, CHANNELS } = await imp('roomeq');
  assert.deepEqual(CHANNELS.map(c => c[0]), ['both', 'left', 'right']);
  for (const [raw, want] of [['left', 'left'], ['L', 'left'], [' Right ', 'right'], ['both', 'both'], [undefined, 'both'], ['center', 'both'], [3, 'both']]) assert.equal(normChannel(raw), want, String(raw));
  assert.equal(normPreset({}).channel, 'both', 'old presets play the full mix');
  assert.equal(normPreset({ Channel: 'right' }).channel, 'right', 'PascalCase too');
  assert.deepEqual(mapChannel('left', 0.5, -0.25), [0.5, 0.5]); assert.deepEqual(mapChannel('right', 0.5, -0.25), [-0.25, -0.25]); assert.deepEqual(mapChannel('both', 0.5, -0.25), [0.5, -0.25]);
});

test('0.8.1 stereo pair: a flat or Direct preset still routes its side (routing, not processing); Both + flat = no chain', async () => {
  const { eqPlan } = await imp('roomeq');
  assert.equal(eqPlan({ preset: {} }), null);
  assert.equal(eqPlan({ preset: { channel: 'both', direct: true } }), null);
  const flatLeft = eqPlan({ preset: { channel: 'left' } });
  assert.ok(flatLeft); assert.equal(flatLeft.channel, 'left'); assert.equal(flatLeft.filters.length, 0); assert.equal(flatLeft.preGainDb, 0);
  const direct = eqPlan({ preset: { channel: 'right', direct: true, trimDb: -6, balance: 50 } });
  assert.deepEqual(direct, { filters: [], preGainDb: 0, preGain: 1, left: 1, right: 1, guard: false, channel: 'right' }, 'Direct: side only, no trim / balance');
  const trimmed = eqPlan({ preset: { channel: 'left', trimDb: -3 } });
  assert.equal(trimmed.channel, 'left'); assert.equal(trimmed.preGainDb, -3, 'the speaker Trim is the pair gain trim');
  assert.equal(eqPlan({ preset: { channel: 'left' }, bypass: true }).channel, 'left', 'Bypass keeps the side');
});

test('0.8.1 stereo pair: EqChain routes the chosen channel to both outputs FIRST (before the filters)', async () => {
  const { EqChain, eqPlan } = await imp('roomeq');
  const made = []; const node = kind => { const n = { kind, outs: [], connect(t, a, b) { this.outs.push([t, a, b]); return t; }, disconnect() { this.outs = []; }, gain: { value: 1 }, frequency: { value: 0 }, Q: { value: 0 }, type: '' }; made.push(n); return n; };
  const ctx = { createGain: () => node('gain'), createBiquadFilter: () => node('biquad'), createChannelSplitter: () => node('split'), createChannelMerger: () => node('merge') };
  const out = node('out'), ch = new EqChain(ctx, out);
  ch.set(eqPlan({ preset: { channel: 'right', graphicDb: [0, 0, 0, 0, 0, -6, 0, 0, 0, 0] } }));
  const sp = made.find(n => n.kind === 'split'), mg = made.find(n => n.kind === 'merge'), bq = made.find(n => n.kind === 'biquad');
  assert.equal(ch.input.outs[0][0], sp, 'input -> splitter first');
  assert.deepEqual(sp.outs.map(([t, a, b]) => [t.kind, a, b]), [['merge', 1, 0], ['merge', 1, 1]], 'right channel -> both outputs');
  assert.equal(mg.outs[0][0], bq, 'then the EQ');
  ch.set(eqPlan({ preset: { channel: 'left' } }));
  const sp2 = made.filter(n => n.kind === 'split').at(-1); assert.deepEqual(sp2.outs.map(([, a, b]) => [a, b]), [[0, 0], [0, 1]]);
  assert.equal(made.filter(n => n.kind === 'merge').at(-1).outs[0][0], out);
});

test('0.8.1 stereo pair: Devices speaker settings has a Channel row (Both / Left / Right) saved per SPEAKER, not in an EQ preset', () => {
  const s = src('spkset');
  assert.match(s, /import \{ CHANNELS, normChannel \} from '\.\/roomeq\.js';/);
  assert.match(s, /h\('div', \{ class: 'seg spk-chanseg', role: 'radiogroup', 'aria-label': 'Channel' \}/);
  assert.match(s, /let side = normChannel\(z\.channel\);/);
  assert.match(s, /await api\(`\/zones\/\$\{z\.id\}\/channel`, \{ method: 'PUT', body: \{ channel: id \} \}\)/);
  assert.doesNotMatch(s, /c\.channel = /, 'never written into the preset (presets are shared / swapped, profiles load anywhere)');
  assert.match(s, /const left = h\('div', \{ class: 'spk-left' \}, vol, capRow, delay, balance, channel, bass, treble, trim\);/);
  assert.doesNotMatch(s, /\[balance, channel/, 'Direct does not gray the side');
  assert.match(s, /if \(nz && nz\.channel !== undefined && !holds\.isHeld\('channel'\)\) \{ side = normChannel\(z\.channel\); paintChannel\(\); \}/, 'follows a change made elsewhere, unless this page is editing it');
  assert.match(s, /Not applied while Bit-perfect is on\./);
});

test('0.8.1 stereo pair: a paired speaker card shows LEFT / RIGHT; Both shows nothing', async () => {
  const d = src('devices');
  const at = d.indexOf('export function cardTags3'), blk = d.slice(at, d.indexOf('/** J4:', at));
  const cardTags3 = new Function('chosenOutput', 'capOf', 'outputTag', 'externalStateOf', 'isPhoneZone', 'STANDBY_TIP', 'capBypass', blk.replace('export ', '') + '\nreturn cardTags3;')(() => null, () => null, () => null, () => 'connected', () => false, '', () => null);
  const base = { enabled: true, connected: true, reference: false, muted: false };
  assert.deepEqual(cardTags3({ ...base, channel: 'left' }).map(t => t.text), ['LEFT']);
  assert.deepEqual(cardTags3({ ...base, channel: 'right' }).map(t => t.text), ['RIGHT']);
  assert.deepEqual(cardTags3({ ...base, channel: 'both' }).map(t => t.text), []);
  assert.deepEqual(cardTags3({ ...base }).map(t => t.text), []);
});

test('0.8.1 stereo pair: C# side - side per speaker injected into the DspConfig preset JSON, DspChain maps it first', () => {
  const p = cs('WavWiz.Dsp/DspPreset.cs'), c = cs('WavWiz.Dsp/DspChain.cs'), zm = cs('WavWiz.Server/Zones/ZoneManager.cs'), api = cs('WavWiz.Server/Api/ZoneApi.cs');
  assert.match(p, /public string Channel \{ get; init; \} = "both";/);
  assert.match(p, /Channel = NormChannel\(Channel\),/);
  assert.match(c, /_chan = ChannelCode\(_preset\.Channel\);/);
  const blk = c.slice(c.indexOf('private void ProcessBlock'), c.indexOf('count clipping on the raw input'));
  assert.match(blk, /MapChannel\(buf, n, _chan\);/, 'before EQ / room correction / trim / volume / limiter');
  assert.match(c, /if \(chan == 1\) for \(int i = 0; i < frames; i\+\+\) buf\[i \* 2 \+ 1\] = buf\[i \* 2\];/);
  assert.match(c, /else if \(chan == 2\) for \(int i = 0; i < frames; i\+\+\) buf\[i \* 2\] = buf\[i \* 2 \+ 1\];/);
  assert.match(zm, /new DspConfig\(key, rev, bypass, WithChannel\(_dsp\.ForPlayer\(preset\), SideOf\(s\)\)\)/, 'saved config carries the side');
  assert.match(zm, /new DspConfig\(deviceKey, -1, bypass, WithChannel\(full, SideOf\(s\)\), Preview: true\)/, 'a preview keeps the side');
  assert.match(zm, /public const string ChannelKey = "spk\.channel\.";/);
  assert.match(zm, /if \(raw is not \("both" or "left" or "right"\)\) return "channel must be both, left or right";/);
  assert.match(zm, /ExternalWakeKind\?\.Invoke\(z\.PlayerId\), ChannelOf\(z\.Id\)\)\);/, 'zones list reports each speaker side');
  assert.match(api, /g\.MapPut\("\/zones\/\{id:long\}\/channel"/);
  assert.match(api, /if \(!IsAdmin\(c\) && !MineByPlayer\(s, c, z\.PlayerId\)\) return Ext\.Bad\(AdminOnly\("change the channel of another device"\), 403\);/);
  // no protocol change: DspConfig still carries the preset as JSON
  assert.match(cs('WavWiz.Core/Protocol/Wire.cs'), /public sealed record DspConfig\(string OutputDeviceId, long Revision, bool Bypass, System\.Text\.Json\.JsonElement\? Preset, bool Preview = false\);/);
});
