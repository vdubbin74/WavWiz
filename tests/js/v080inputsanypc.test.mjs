// 0.8.0 t2300u: audio inputs from any PC running WavWiz Player - wording no longer says "the server PC", and an input on another PC names that PC.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { installDom } from './minidom.mjs';

const www = process.env.WWW_DIR || new URL('../../src/WavWiz.Server/wwwroot', import.meta.url).pathname;
const js = process.env.JS_DIR || join(www, 'js');
installDom();
const I = await import(pathToFileURL(join(js, 'inputs.js')).href);
const src = readFileSync(join(js, 'inputs.js'), 'utf8');

test('syncWhere: this PC here (or no PC name), the PC name elsewhere', () => {
  assert.deepEqual(I.syncWhere({ pc: 'PCBOXV2', source: 'This PC \u00b7 Speakers (what you hear)' }), { on: 'this PC', who: 'this PC' });
  assert.deepEqual(I.syncWhere({ source: 'X \u00b7 Speakers' }), { on: 'this PC', who: 'this PC' });
  assert.deepEqual(I.syncWhere({ pc: 'PCBOXV3D', source: 'PCBOXV3D \u00b7 Speakers (what you hear)' }), { on: 'PCBOXV3D', who: 'PCBOXV3D' });
});

test('texts: any PC, USB interfaces; never "the server PC"', () => {
  assert.match(I.NO_INPUTS, /Windows, Linux or Raspberry Pi/);
  assert.ok(src.includes('Sound plugged into any PC running WavWiz Player') && src.includes('USB audio interfaces'));
  assert.ok(!/'[^']*the server PC[^']*'/.test(src), 'no user-facing "the server PC" left in inputs.js');
  assert.ok(src.includes("'On ' + (i.pc || 'that PC') + ': '"));
});
