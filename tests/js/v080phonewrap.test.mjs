// 0.8.0 phone wrap: Inputs, zone casting, remotes, slider style, speaker EQ switches, What's new.
// Phone-only rules must use html.handset, never a width query alone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
const www = process.env.WW_WWW || join(here, '../../src/WavWiz.Server/wwwroot');
const css = readFileSync(join(www, 'app.css'), 'utf8');
const src = n => readFileSync(join(www, 'js', n), 'utf8');
const start = css.indexOf('/* 0.8.0 phone wrap:');
assert.ok(start >= 0, 'phone wrap block');
const block = css.slice(start);

test('phone wrap block uses html.handset and has no width media query', () => {
  assert.match(block, /html\.handset /);
  assert.doesNotMatch(block, /@media[^{]*max-width/);
  assert.doesNotMatch(block, /@media[^{]*\(width/);
});

test('Inputs: Off badge sits with the title; hint class; equal-height Play / Everywhere on a handset', () => {
  const i = src('inputs.js');
  assert.match(i, /class: 'inp-name'/);
  assert.match(i, /inputBadges\(i\)\.map/);
  assert.doesNotMatch(i, /class: 'inp-badges'/);
  assert.match(i, /class: 'small dim inp-hint'/);
  assert.match(block, /\.inp-name\{display:flex/);
  assert.match(block, /html\.handset \.inp-acts \.btn\{[^}]*min-height:44px/);
  assert.match(block, /html\.handset \.inp-tile \.inp-src\{[^}]*text-overflow:ellipsis/);
});

test('Zone Phone casting: status is under the label, not a grow span on the same line', () => {
  const d = src('devices.js');
  assert.match(d, /class: 'zrecv-txt'/);
  assert.match(d, /zrecv-st/);
  assert.doesNotMatch(d, /class: 'small dim grow'/);
  assert.match(block, /\.zrecv-txt\{display:flex;flex-direction:column/);
  assert.match(block, /html\.handset \.zp42-acts \.btn\{[^}]*min-height:44px/);
  assert.match(block, /html\.handset \.zp42-acts>\.grow\{display:none\}/);
});

test('Remote libraries and NAS: name, URL, user, then a button row on a handset; URL does not use break-all', () => {
  const s = src('settings.js');
  assert.match(s, /class: 'grow nl-meta'/);
  assert.match(s, /class: 'mono small dim nl-url'/);
  assert.match(s, /class: 'nl-acts'/);
  assert.match(s, /class: 'mono nl-url'/); // NAS share
  const nas = css.match(/\.settings-sec \.card\.naslist \.nl-url\{([^}]*)\}/);
  assert.ok(nas);
  assert.match(nas[1], /word-break:normal/);
  assert.doesNotMatch(nas[1], /word-break:break-all/);
  assert.match(block, /html\.handset \.settings-sec \.card\.naslist \.row\.wrap\.nl-saved\{flex-direction:column/);
  assert.match(block, /html\.handset \.settings-sec \.card\.naslist \.nl-acts>\.btn\{[^}]*min-height:44px/);
});

test('Slider style and other Settings segmented rows stack under the description on a handset', () => {
  assert.match(block, /html\.handset \.setrow\.sliderstyle/);
  assert.match(block, /html\.handset \.settings-sec \.card>\.setrow:has\(>\.seg\)\{flex-direction:column/);
  assert.match(block, /html\.handset \.setrow\.sliderstyle>\.seg>button[^}]*min-height:44px/);
});

test('Speaker Equalizer uses the Sound dialog switch rows (checkbox, label, description)', () => {
  const p = src('spkset.js');
  assert.match(p, /class: 'eqsw spk-loud /);
  assert.match(p, /class: 'switch'/);
  assert.match(p, /'data-act': act/);
  assert.match(p, /'loudness'/);
  assert.match(p, /'autopreamp'/);
  assert.match(p, /'limiter'/);
  assert.match(block, /\.spk-sw\{display:flex;flex-direction:column/);
});

test("What's new: Got it stays one line at the same height as the close button", () => {
  const a = src('about.js');
  assert.match(a, /class: 'wncard'/);
  assert.match(a, /class: 'btn primary'/);
  assert.match(a, /text: 'Got it'/);
  assert.match(a, /cls: 'whatsnew-dlg'/);
  assert.match(block, /html\.handset \.wncard \.wn-h>button\{[^}]*white-space:nowrap[^}]*min-height:44px;height:44px/);
  assert.match(block, /html\.handset \.wncard \.wn-h>\.ww-close\{[^}]*width:44px/);
  assert.match(block, /html\.handset \.wncard \.wn-h>b\{[^}]*white-space:normal/);
  assert.match(block, /html\.handset dialog\.whatsnew-dlg>footer \.btn\{[^}]*white-space:nowrap/);
  assert.match(block, /html\.handset dialog\.whatsnew-dlg>header \.ww-close,html\.handset dialog\.whatsnew-dlg>footer \.btn\{[^}]*min-height:44px;height:44px/);
  assert.match(block, /html\.handset dialog\.whatsnew-dlg>header>\.grow\{[^}]*white-space:normal/);
});
