// HWMP-118 (Dec 20 2026, Trevor t3585u): Library > Inputs cards redesigned (type badge row, full-width name, "to server" subtitle, full-width meter)
// and turned-off inputs are never listed as playable (the phone list used to show every input, turned off or not, with a Play button).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const www = path.resolve('src/WavWiz.Server/wwwroot');
const rd = f => fs.readFileSync(path.join(www, f), 'utf8');
const app = rd('premium/app.js'), inp5src = rd('premium/inp5.js'), css = rd('premium/inputs118.css');
const fn = (src, name) => { const i = src.indexOf('function ' + name + '('); assert.ok(i >= 0, name + ' exists'); return src.slice(i, src.indexOf('\n}\n', i) + 3); };
const m = await import(path.join(www, 'premium/inp5.js'));
const I = (n, s) => '<svg data-i="' + n + '"></svg>';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const loop2 = { id: 'i1', name: 'PCBOXV2 · Speakers (what you hear)', kind: 'loopback', pc: 'PCBOXV2', source: 'PCBOXV2 · Speakers (what you hear)', enabled: true };
const loop3 = { id: 'i2', name: 'PCBOXV3D · Speakers', kind: 'loopback', pc: 'PCBOXV3D', source: 'PCBOXV3D · Speakers (what you hear)', enabled: true };
const mic = { id: 'i3', name: 'Headset Microphone (HyperX 7.1 Audio)', kind: 'mic', source: 'PCBOXV2 · Microphone', enabled: true, muted: false, liveSource: true };

test('loopback and mic inputs are labelled as audio going to the server', () => {
  assert.equal(m.inputTypeBadge(loop2), 'Audio loopback → server');
  assert.equal(m.inputTypeBadge(mic), 'Mic input → server');
  assert.equal(m.inputTypeBadge({ kind: 'aux' }), 'Line-in → server');
  assert.equal(m.inputTitle(loop2), 'PCBOXV2 · Speakers');
  assert.equal(m.inputSubtitle(loop2), 'Audio loopback to server · Captures what plays on PCBOXV2');
  assert.equal(m.inputSubtitle(mic), 'Microphone input to server · PCBOXV2');
  assert.match(m.INPUTS_INTRO, /loopback/);
  assert.match(m.INPUTS_INTRO, /to the WavWiz server and your zones/);
});

test('card layout: badge row on top, name in its own full-width body, meter and actions below', () => {
  const h = m.inputCardHtml(mic, { I, esc, adm: true, zoneName: 'Basement' });
  const top = h.indexOf('in5top'), body = h.indexOf('in5body'), meter = h.indexOf('class="meter"'), acts = h.indexOf('class="acts"');
  assert.ok(top >= 0 && top < body && body < meter && meter < acts, 'order top < body < meter < acts');
  assert.match(h, /Mic input → server/);
  assert.match(h, /<b title="Headset Microphone \(HyperX 7\.1 Audio\)">Headset Microphone \(HyperX 7\.1 Audio\)<\/b>/);
  assert.match(h, /data-act="inset"/);
  assert.match(h, />Play<\/span>/);
  assert.doesNotMatch(h, /Play here|Everywhere/);
  assert.match(h, /−60/);
  const l = m.inputCardHtml(loop3, { I, esc, adm: false });
  assert.match(l, /Audio loopback → server/);
  assert.ok(!l.includes('data-act="inset"'), 'no gear for non-admins');
  assert.ok(!m.inputCardHtml({ ...mic, name: '<x>' }, { I, esc, adm: true }).includes('<x>'), 'names are escaped');
});

test('turned-off inputs are not listed; a muted microphone is shown but not playable', () => {
  const off = { ...mic, id: 'i4', enabled: false };
  assert.deepEqual(m.inputsShown([loop2, off, mic]).map(x => x.id), ['i1', 'i3']);
  assert.equal(m.inputPlayable(off), false);
  const muted = { ...mic, muted: true, liveSource: false };
  assert.equal(m.inputPlayable(muted), false);
  const h = m.inputCardHtml(muted, { I, esc, adm: true });
  assert.match(h, /Muted/);
  assert.ok(!h.includes('data-act="inplay"'), 'muted mic has no Play buttons');
  assert.equal(m.inputPlayable(mic), true);
});

test('desktop and phone Inputs pages use the redesigned card and only list inputs that are turned on', () => {
  const d = fn(app, 'pageInputs'), p = fn(app, 'phoneInputs');
  assert.match(d, /inputCardHtml\(/);
  assert.match(d, /inputsShown\(S\.inputs\)/);
  assert.match(d, /INPUTS_INTRO/);
  assert.ok(!d.includes('<div class="hd"><div class="ic">'), 'old one-row header (icon + name + pill + gear) is gone');
  assert.match(p, /inputsShown\(S\.inputs\)/);
  assert.match(p, /inputCardHtml\(/);
  assert.ok(!p.includes('data-act="inplay" data-id="' + "' + x.id"), 'phone no longer puts a bare Play on every input');
  assert.match(inp5src, /\/premium\/inputs118\.css/);
});

test('cards get a sensible minimum width on desktop and one column on the phone; the name is clamped to 2 lines', () => {
  assert.match(css, /\.g\.in5grid\{grid-template-columns:repeat\(auto-fill,minmax\(min\(300px,100%\),1fr\)\)/);
  assert.match(css, /\.in5phone\{display:grid;grid-template-columns:minmax\(0,1fr\)/);
  assert.match(css, /\.in5body b\{[^}]*-webkit-line-clamp:2/);
  assert.match(css, /\.in5 \.in5body small\{[^}]*-webkit-line-clamp:2/);
});

test('server drops audio from an input that is turned off or a microphone that is not a live source', () => {
  const cs = fs.readFileSync('src/WavWiz.Server/Inputs/InputService.cs', 'utf8');
  assert.match(cs, /if \(!gc\.Enabled \|\| gc\.Kind == "mic" && !gc\.LiveSource\) return;/);
});

test('the duplicate BETA pill above the account button in the left rail is removed; the About footer BETA stays', () => {
  assert.ok(!app.includes('<span class="beta" style="margin-top:10px">BETA</span>'), 'rail BETA pill removed');
  assert.match(app, /class="foot2">' \+ esc\(PRODUCT\.display\(S\.auth\?\.appVersion\)\) \+ ' · <span class="beta">BETA<\/span>/);
});
