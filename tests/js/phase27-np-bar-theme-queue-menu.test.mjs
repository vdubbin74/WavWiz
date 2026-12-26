// HWMP-116 (Dec 20 2026, Trevor t3575u / t3576u): bottom-right Now Playing controls follow the theme (no hardcoded orange / red when idle);
// the queue pill always opens the queue submenu (+ New queue), even with only one queue; full-screen Now Playing Play/Pause and
// Cover | Visualizer pill follow the theme too.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const www = path.resolve('src/WavWiz.Server/wwwroot');
const rd = f => fs.readFileSync(path.join(www, f), 'utf8');
const app = rd('premium/app.js'), css = rd('premium/premium.css'), q5 = rd('premium/queues5.js');
const I = () => '<svg></svg>';
const hw = css.slice(css.indexOf('/* HWMP-116 (Dec 20 2026'));
const rule = sel => { const i = hw.indexOf(sel + '{'); assert.ok(i >= 0, 'rule ' + sel); return hw.slice(i, hw.indexOf('}', i)); };

test('Queue pill click always opens the queue submenu with + New queue, never the speaker selector', () => {
  const i = app.indexOf("case 'qswitch'");
  const body = app.slice(i, app.indexOf("case 'newqueue'", i));
  assert.ok(!body.includes('spkOpen'), 'no speaker-selector fallback');
  assert.ok(!/queues\.length\s*<=?\s*1/.test(body), 'no one-queue special case');
  assert.match(body, /showMenu\(/);
  assert.match(body, /h: 'Active queues'/);
  assert.match(body, /label: '\+ New queue'/);
  assert.match(body, /pm\.style\.top = Math\.max\(8, Math\.min\(innerHeight - pm\.offsetHeight - 8, r\.top - pm\.offsetHeight - 8\)\)/, 'desktop submenu sits fully above the pill so the bar controls stay visible');
});

test('Queue pill and Library queue chip render for a single queue and always show the submenu chevron', async () => {
  const { queuePillHtml } = await import(path.join(www, 'premium/queues5.js'));
  const S = { activeQueue: 'default', qstate: { queues: [{ id: 'default', name: 'Basement', isDefault: true, playing: true, deviceIds: [1, 2, 3, 4] }] } };
  const h = queuePillHtml(S, I, false);
  assert.match(h, /data-act="qswitch"/);
  assert.match(h, /Basement/);
  assert.equal((h.match(/<svg><\/svg>/g) || []).length, 1, 'chevron shown with one queue');
  assert.ok(!q5.includes("(qs.length > 1 ? I('down', 12) : '')"));
});

test('Now Playing bar right-side controls use theme Accent variables, no hardcoded orange / red when idle', () => {
  assert.ok(hw.length > 100, 'HWMP-116 CSS block present');
  for (const sel of ['html.pm .q-pill', 'html.pm .spk-btn', 'html.pm .ann,html.pm.handset .ann', 'html.pm .bar .rt-bot .ibtn.plain,html.pm .pg-np .tools .ibtn[data-act="sleep"]', 'html.pm .bar-fmt .chip,html.pm .npsub .chip']) {
    const r = rule(sel);
    assert.match(r, /var\(--accent/, sel + ' uses --accent');
    assert.doesNotMatch(r, /255,\s*60,\s*0|#ff[0-9a-f]{4}|#FF[0-9A-F]{4}/, sel + ' has no hardcoded orange / red');
  }
  assert.match(rule('html.pm .q-dot.live'), /background:var\(--accent\)/, 'live queue dot follows Accent, not the copper Highlight');
  assert.match(rule('html.pm .ann .micb,html.pm .ann .arr,html.pm.handset .ann .micb,html.pm.handset .ann .arr'), /var\(--accent/);
  assert.match(rule('html.pm .ann .arr,html.pm.handset .ann .arr'), /border-left-color:color-mix\(in srgb,var\(--accent\)/, 'mic / chevron divider themed');
  assert.match(rule('html.pm .ann.rec,html.pm.handset .ann.rec'), /#ff5a1e/, 'red stays only while talking / recording');
  assert.match(app, /class="ibtn plain' \+ \(sleepOn\(\) \? ' slp-on' : ''\)/, 'bar sleep button shows the themed active state');
  assert.match(rule('html.pm .ibtn.slp-on'), /background:var\(--accent\)!important/);
});

test('Full-screen Now Playing big Play/Pause and Cover | Visualizer pill follow the theme (desktop and phone)', () => {
  const big = rule('html.pm .pg-np .big,html.pm.handset .npw .big');
  assert.match(big, /var\(--accent\)/);
  assert.match(big, /color:var\(--on-accent/);
  assert.doesNotMatch(big, /#ff5a22|#ff3c00|255,60,0/);
  const pill = rule('html.pm .npill>span.on');
  assert.match(pill, /var\(--accent\)/);
  assert.doesNotMatch(pill, /#ff5a22|#ff3c00|255,60,0/);
  assert.match(app, /<div class="npw">/, 'phone Now Playing root is .npw');
});
