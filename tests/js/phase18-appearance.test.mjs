import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Dec 20 2026 (HWMP-113, Trevor): Settings › Appearance cleanup + Glass transparency + Display size edge to edge.
// - the dead Panel effects / Soft effects / Mini player transparency controls are removed (and their pm-soft / --mini-alpha leftovers)
// - Reduce motion stays, with a caption; Slider style stays
// - Glass effects card gets a Glass transparency slider (default 50% = the old look) that drives --glass-f on the Now Playing bar,
//   the pinned Library header, popovers / sheets (.glass .pm-pop), .glass and .card; Glass effects off = solid, no blur, slider dimmed
// - Display size zooms <html>; the shell heights are divided by --pm-zoom so the app stays edge to edge at Extra small / Large
const prem = path.resolve('src/WavWiz.Server/wwwroot/premium');
const look = fs.readFileSync(path.join(prem, 'look5.js'), 'utf8');
const css = fs.readFileSync(path.join(prem, 'premium.css'), 'utf8');

test('Appearance: dead Panel effects / Soft effects / Mini player transparency controls are gone', () => {
  for (const s of ['Panel effects', 'Soft effects', 'Mini player transparency']) assert.ok(!look.includes(s), s + ' removed');
  assert.doesNotMatch(look, /pm-soft|--mini-alpha|L\.panel|L\.mini|L\.soft/);
  assert.doesNotMatch(look, /rng\('panel'|rng\('mini'|data-l5="soft"|'soft', 'soft'/);
  assert.doesNotMatch(css, /pm-soft|--mini-alpha/);
  // old saved keys are purged from pm.look
  assert.match(look, /const NP_GONE = \[[^\]]*'panel', 'soft', 'mini'\]/);
});

test('Appearance: Reduce motion stays with its caption, Slider style stays', () => {
  assert.match(look, /sw\(L\.reduce, 'reduce', 'Reduce motion', 'Stops animations, scrolling titles, and the moving wave logo\.'\)/);
  assert.match(look, /<b>Slider style<\/b><\/div>' \+ seg\('slider', L\.slider, \[\['gradient', 'Gradient'\], \['flat', 'Flat'\]\]\)/);
  assert.match(look, /H\.classList\.toggle\('pm-reduce', !!L\.reduce\)/);
  assert.match(look, /H\.classList\.toggle\('pm-flat', L\.slider === 'flat'\)/);
});

// HWMP-154 (Dec 23 2026): the single Glass transparency slider became four group sliders in a menu hidden under the Glass effects toggle.
test('Glass group sliders live in the hidden menu under the Glass effects toggle, default 50, saved in pm.look', () => {
  const card = look.slice(look.indexOf("card('Glass effects'"), look.indexOf("'<div class=\"row\" style=\"gap:8px;margin-top:12px\"><span class=\"btn sm\" role=\"button\" tabindex=\"0\" data-l5=\"theme\" data-v=\"custom\"'"));
  assert.match(look, /sw\(glassOn, 'glass', 'Glass effects', ''\)/);
  assert.match(look, /rng\(k, glassGroupT\(L, k\), 'Transparency', false\)/);
  assert.match(look, /slider: 'gradient', glass: 50 \}/);
  assert.match(look, /export const glassT = L =>/);
  // live preview while dragging
  assert.match(look, /if \(GLASS_KEYS\.includes\(tr\.dataset\.l5r\)\) applyGlassVars\(x, tr\.dataset\.l5r\);/);
  void card;
});

test('Glass transparency drives the glass surfaces; default 50% keeps factor 1', async () => {
  // evaluate the factor formula from look5.js
  const m = look.match(/const gt = glassT\(L\), gf = ([^;]+);/);
  assert.ok(m, 'factor formula present');
  const f = gt => new Function('gt', 'return ' + m[1])(gt);
  assert.equal(f(50), 1);
  assert.ok(f(100) < 0.5 && f(100) > 0, 'most transparent at 100%');
  assert.ok(f(0) > 1, 'more solid at 0%');
  assert.match(look, /H\.style\.setProperty\('--glass-f', gf\.toFixed\(3\)\)/);
  const tail = css.slice(css.indexOf('HWMP-113 (Trevor, Dec 20 2026): Glass transparency'));
  assert.match(tail, /html\.pm \.glass\{background:linear-gradient\(180deg,rgba\(255,255,255,min\(1, calc\(\.065 \* var\(--glass-f, 1\)\)\)\)/);
  assert.match(tail, /html\.pm \.card\{background:linear-gradient\(180deg,rgba\(255,255,255,min\(1, calc\(\.055 \* var\(--glass-f, 1\)\)\)\)/);
  assert.match(tail, /html\.pm:not\(\.handset\) \.bar\{--bar-alpha:min\(1, calc\(\.94 \* var\(--glass-f, 1\)\)\);background:rgba\(16,19,23,var\(--bar-alpha\)\)!important\}/);
  assert.match(tail, /html\.pm \.lib-stick\{--stick-alpha:min\(1, calc\(\.84 \* var\(--glass-f, 1\)\)\);--stick-alpha2:min\(1, calc\(\.74 \* var\(--glass-f, 1\)\)\)/);
});

test('Glass effects off: solid, no blur on bar, Library header, popovers / sheets, .glass and .card; slider dimmed', () => {
  const tail = css.slice(css.indexOf('HWMP-113 (Trevor, Dec 20 2026): Glass transparency'));
  assert.match(tail, /html\.pm\.noglass \.glass,html\.pm\.noglass \.pm-pop,html\.pm\.noglass \.pm-sheet \.pm-sheet-c\{background:#1b1f23;backdrop-filter:none;-webkit-backdrop-filter:none\}/);
  assert.match(tail, /html\.pm\.noglass \.card\{background:#1b1f23;backdrop-filter:none;-webkit-backdrop-filter:none\}/);
  assert.match(tail, /html\.pm\.noglass:not\(\.handset\) \.bar\{background:#101317!important;backdrop-filter:none!important;-webkit-backdrop-filter:none!important\}/);
  assert.match(tail, /html\.pm\.noglass \.lib-stick\{background:#121518;backdrop-filter:none;-webkit-backdrop-filter:none\}/);
  assert.match(tail, /html\.pm \.l5glass\.off\{opacity:\.45;pointer-events:none\}/);
  assert.match(look, /class="l5gchev' \+ \(glassOn \? '' : ' off'\)/);
  assert.match(look, /if \(!tr \|\| tr\.closest\('\.l5glass\.off'\)\) return;/);
});

test('Display size: zoom factor published as --pm-zoom and the shell heights divided by it', () => {
  assert.match(look, /const zoom = L\.size === 'xs' \? 0\.88 : L\.size === 'large' \? 1\.12 : 1;/);
  assert.match(look, /H\.style\.setProperty\('--pm-zoom', String\(zoom\)\)/);
  assert.doesNotMatch(look, /H\.style\.zoom = L\.size/);
  assert.match(css, /html\.pm body,html\.pm \.app,html\.pm \.main\{height:calc\(100vh \/ var\(--pm-zoom, 1\)\)\}/);
  assert.match(css, /html\.pmtb \.app,html\.pmtb \.main\{height:calc\(\(100vh - var\(--pmtb-h\)\) \/ var\(--pm-zoom, 1\)\)!important\}/);
  assert.match(css, /html\.pm\.handset body\{height:calc\(var\(--app-h, 100%\) \/ var\(--pm-zoom, 1\)\)\}/);
});

test('look5.js still loads as a module and glassT clamps', async () => {
  const mod = await import(path.join(prem, 'look5.js'));
  assert.equal(mod.glassT({}), 50);
  assert.equal(mod.glassT({ glass: 140 }), 100);
  assert.equal(mod.glassT({ glass: -3 }), 0);
  assert.equal(mod.glassT({ glass: 'x' }), 50);
});
