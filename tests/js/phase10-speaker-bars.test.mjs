import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Dec 20 2026 (Trevor): on Zone detail speaker cards the EQ / Trim / Delay tags sat beside the volume slider, so each
// speaker's volume bar had a different width. They now sit on the device-type tag line as compact pills in the theme's
// Indicators color, and every speaker's volume bar is the same width and lined up.
const prem = path.resolve('src/WavWiz.Server/wwwroot/premium');
const q5 = fs.readFileSync(path.join(prem, 'queues5.js'), 'utf8');
const css = fs.readFileSync(path.join(prem, 'premium.css'), 'utf8');
const fnBody = (name) => { const i = q5.indexOf('export function ' + name + '('); assert.ok(i >= 0, name + ' exists'); const j = q5.indexOf('\nexport function ', i + 10); return q5.slice(i, j < 0 ? undefined : j); };

const mod = await import(path.join(prem, 'queues5.js'));

test('speakerDspTags: EQ / Trim / Delay tags only when that setting is in use', () => {
  const spk = (dev, latencyMs = 0) => ({ id: 1, activeDeviceId: dev, outputs: [{ deviceId: dev, active: true, latencyMs }] });
  const preset = (trimDb, extra = {}) => ({ name: 'Basement EQ', trimDb, ...extra });
  // EQ + Trim + Delay
  let t = mod.speakerDspTags(spk('a', 25), { dsp: { a: { preset: preset(-2.5), name: 'Basement EQ', bypass: false, presetId: 10 } } });
  assert.deepEqual(t.map(x => x.label), ['EQ Basement EQ', 'Trim −2.5 dB', 'Delay 25 ms']);
  assert.equal(t[2].tab, 'timing');
  // Delay only (no preset assigned: the server still reports a default "Flat" name)
  t = mod.speakerDspTags(spk('b', 40), { dsp: { b: { preset: null, name: 'Flat', bypass: false, presetId: null } } });
  assert.deepEqual(t.map(x => x.label), ['Delay 40 ms']);
  // none
  t = mod.speakerDspTags(spk('c', 0), { dsp: { c: { preset: null, name: 'Flat', bypass: false, presetId: null } } });
  assert.deepEqual(t, []);
  // EQ assigned with 0 dB trim and no delay: EQ only; bypassed EQ hides the EQ tag
  t = mod.speakerDspTags(spk('d'), { dsp: { d: { preset: preset(0, { name: 'Patio EQ' }), bypass: false, presetId: 11 } } });
  assert.deepEqual(t.map(x => x.label), ['EQ Patio EQ']);
  t = mod.speakerDspTags(spk('e', 12), { dsp: { e: { preset: preset(-1), bypass: true, presetId: 10 } } });
  assert.deepEqual(t.map(x => x.label), ['Trim −1 dB', 'Delay 12 ms']);
  // DSP not fetched yet: only a delay can show
  assert.deepEqual(mod.speakerDspTags(spk('f', 5), {}).map(x => x.label), ['Delay 5 ms']);
});

test('Zone detail speaker cards (desktop + phone): DSP tags on the device-type tag line, none beside the slider', () => {
  // Dec 23 2026 (Trevor, t3871u): the old Zone detail page was removed; the same tag-line rule is checked on the Speakers screen cards.
  const spg = fnBody('speakersGroupedHtml');
  assert.match(spg, /<div class="mode-tags spk-tagstrip5">' \+ tags \+ refTag \+ dspTags[^<]*<\/div>/, 'desktop: DSP tags follow the device-type tag');
  assert.match(spg, /class="mode-tag dsp-tag"/);
  assert.ok(!spg.includes('dsp-chip'), 'desktop: no DSP chips on the volume row');
  assert.match(spg, /<div class="mode-tags spk-tagstrip5" style="margin:8px 0 0">' \+ tags \+ refTag \+ dspTags[^<]*<\/div>/, 'phone: DSP tags follow the device-type tag');
  assert.ok(!spg.includes('pspk-chips') && !spg.includes('dsp-chip'), 'phone: no DSP chip row under the slider');
  assert.match(spg, /class="row pspk-vol spg-pvol"/);
});

test('Speaker volume bars: fixed-width aligned column on desktop, full width on phone; DSP tags compact and theme Indicators colored', () => {
  assert.match(css, /html\.pm:not\(\.handset\) \.zd-right \.spk-card\{display:grid;grid-template-columns:minmax\(0,1fr\) 300px 34px/);
  assert.match(css, /html\.pm:not\(\.handset\) \.zd-right \.spk-card \.spk-cvol\{width:300px/);
  assert.match(css, /\.mode-tag\.dsp-tag\{font:600 11px\/1 var\(--sans\);padding:3px 8px/, 'same compact size as .mode-tag');
  assert.match(css, /\.mode-tag\{font:600 11px\/1 var\(--sans\);padding:3px 8px/);
  assert.match(css, /\.mode-tag\.dsp-tag\{[^}]*color:var\(--hl-fg,var\(--hl\)\)[^}]*background:color-mix\(in srgb,var\(--hl\) 10%,transparent\)/);
  assert.match(css, /html\.handset \.pspk-card \.pspk-vol \.pm-rng\{flex:1 1 auto;min-width:0\}/);
});

test('Desktop Zone detail speaker icon box stays a fixed 40x40 square (not stretched by the flex:1 text rule)', () => {
  assert.match(css, /html\.pm:not\(\.handset\) \.zd-right \.spk-card \.spk-cleft>\.chk-ico\{flex:0 0 40px;width:40px;height:40px/);
});

test('Zones edit mode: hover Test sound becomes a play button over the speaker icon, never over the device-type text', () => {
  const app = fs.readFileSync(path.join(prem, 'app.js'), 'utf8');
  assert.match(app, /class="i spt-ic"/, 'Test sound pill carries a play icon for the compact hover button');
  assert.match(app, /<span class="spt-t">Test sound<\/span>/, 'label kept for screen readers / other views');
  assert.match(css, /html\.pm:not\(\.handset\) \.spk>\.spt\{position:absolute;left:40px;right:auto;/, 'desktop hover button sits over the left speaker icon');
  assert.match(css, /html\.pm \.spt \.spt-ic\{display:none\}/, 'play icon hidden where the text pill is used');
});
