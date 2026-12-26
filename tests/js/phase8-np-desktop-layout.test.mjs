import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Dec 20 2026 (Trevor): desktop full-screen Now Playing: remove the top-left "Playing from" box, center the volume under the player
// controls, move Main Queue + speaker selector to the bottom-right corner like the Now Playing bar, add Announce there, and make the
// Visualizer a wide landscape stage ("Except the cover one": Cover keeps its square art + ring).
const prem = path.resolve('src/WavWiz.Server/wwwroot/premium');
const app = fs.readFileSync(path.join(prem, 'app.js'), 'utf8');
const css = fs.readFileSync(path.join(prem, 'premium.css'), 'utf8');
const fn = (name) => { let i = app.indexOf('function ' + name + '('); if (i < 0) i = app.indexOf('const ' + name + ' ='); assert.ok(i >= 0, name + ' exists'); return app.slice(i, app.indexOf('\n}\n', i) + 3); };

test('desktop Now Playing: no Playing from box, volume centered under the transport', () => {
  const desk = fn('pageNp');
  assert.ok(!desk.includes('pnl l') && !desk.includes('Playing from'));
  const btns = desk.indexOf("repBtn(n, 0)"), vol = desk.indexOf('class="npvol"');
  assert.ok(btns > 0 && vol > btns, 'volume row comes after the transport buttons inside .ctrl');
  assert.match(desk, /class="npvol">' \+ I\('vol', 18\) \+ '<div class="npvol-t" data-act="qvol" data-id="' \+ esc\(aq\.id\)/, 'unified Queue master volume slider');
  assert.match(css, /\.pg-np \.ctrl \.npvol\{display:flex;align-items:center;justify-content:center/);
});

test('desktop Now Playing: Main Queue, speakers and Announce in the bottom-right tools with Sleep / Queue / Close', () => {
  const desk = fn('pageNp');
  assert.match(desk, /<div class="tools"><div class="tools-row"><span class="qspk-pill">' \+ queuePillHtml\(S, I, false\) \+ speakerBtnHtml\(S, I\) \+ '<\/span>.*data-go="queue".*data-act="sleep".*' \+ npAnnHtml\(\) \+ '<\/div><\/div>'/, 'HWMP-128: one bottom-right row: split Queue | Speakers pill, Queue, Sleep, Announce');
  assert.match(desk, /<span class="ibtn npx npclose" data-act="closenp"/, 'HWMP-128: Close moved to the top-right corner');
  assert.ok(!desk.includes('tools-top') && !desk.includes('tools-bot'), 'HWMP-128: no stacked rows');
  const i = app.indexOf('const npAnnHtml'), ann = app.slice(i, app.indexOf('\n', i));
  assert.match(ann, /data-act="talk" data-target="everywhere"/);
  assert.match(ann, /data-act="annpick"/);
  assert.match(css, /html\.pm:not\(\.handset\) \.pg-np \.tools\{flex-direction:row;align-items:center/, 'HWMP-128: single horizontal row');
});

test('desktop Now Playing: Visualizer is a wide landscape stage outside the scaled design; Cover stays square with its ring', () => {
  const desk = fn('pageNp');
  assert.match(desk, /viz === 'viz' \? '<div class="cov vizc vizland" data-vz5="viz"/);
  const stage = fn('npStage');
  assert.match(stage, /return npMode\(\) === 'viz' \? '' : '<div class="ringw">' \+ ring \+ '<\/div>' \+ cov;/, 'desktop Cover keeps ring + square art');
  assert.match(stage, /if \(phone\) return '<div class="ringw'/, 'phone stage unchanged');
  const phone = fn('phoneNp');
  assert.match(phone, /data-act="talk"/, 'phone Now Playing keeps its Announce button');
  assert.ok(!phone.includes('vizland'));
  assert.match(css, /\.pg-np \.vizland\{[^}]*width:min\(1120px/);
  assert.match(css, /\.pg-np \.cov\{[^}]*width:420px;height:420px/, 'cover art stays square');
});
