// 0.8.4 (Trevor): on a phone (html.handset) the Shuffle and Repeat buttons are hidden while live radio plays - in the full phone player, the
// player column and the mini player. They keep their space (visibility) and come back for normal tracks. PC / TV unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const www = process.env.WWW_DIR || new URL('../../src/WavWiz.Server/wwwroot', import.meta.url).pathname;
const J = process.env.JS_DIR || join(www, 'js');
const css = readFileSync(join(www, 'app.css'), 'utf8');
const now = readFileSync(join(J, 'now.js'), 'utf8');
const mini = readFileSync(join(J, 'mini.js'), 'utf8');

test('every Shuffle / Repeat button carries ww-shuf / ww-rep (player column, slim strip, phone full player, mini player)', () => {
  assert.equal((now.match(/class: 'tbtn tog ww-shuf'/g) || []).length, 2);
  assert.equal((now.match(/class: 'tbtn tog ww-rep'/g) || []).length, 2);
  assert.match(now, /name === 'shuffle' \? ' ww-shuf' : name === 'repeat' \? ' ww-rep' : ''/);   // phone full player proxies
  assert.match(mini, /x\.classList\.add\(ic === 'shuffle' \? 'ww-shuf' : 'ww-rep'\)/);
});

test('html.ww-liveradio follows the playing item (radio) in now.js and mini.js', () => {
  assert.match(now, /document\.documentElement\.classList\.toggle\('ww-liveradio', radio\)/);
  assert.match(mini, /document\.documentElement\.classList\.toggle\('ww-liveradio', isRadio\(now\?\.item\)\)/);
});

test('CSS hides them only on a phone during live radio, keeping their space', () => {
  const i = css.indexOf('html.handset.ww-liveradio .ww-shuf,');
  assert.ok(i > 0);
  const rule = css.slice(i, css.indexOf('}', i) + 1);
  assert.match(rule, /html\.handset\.ww-liveradio \.ww-rep\{visibility:hidden;pointer-events:none\}/);
  assert.ok(i < css.indexOf('/* 0.8.1 ONE SHARED BUTTON STYLE (t2710u)'), 'before the shared button block');
  // no ungated rule hides them
  assert.doesNotMatch(css, /(^|\n)\.ww-(shuf|rep)[^{]*\{[^}]*visibility:hidden/);
});
