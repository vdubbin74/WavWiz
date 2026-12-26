import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Dec 23 2026 (HWMP-154, Trevor): glass groups (Popup window / Now Playing / Slide-up / Other), wider transparency range,
// theme tint on popup windows and slide-up sheets only (never the Now Playing bar), hidden glass settings menu under the Glass effects toggle.
const prem = path.resolve('src/WavWiz.Server/wwwroot/premium');
const look = fs.readFileSync(path.join(prem, 'look5.js'), 'utf8');
const css = fs.readFileSync(path.join(prem, 'premium.css'), 'utf8');
const tail = css.slice(css.indexOf('HWMP-154 (Trevor, Dec 23 2026)'));

test('HWMP-154: group values follow the old glass slider until set, tint off by default at 30%', async () => {
  const m = await import(path.join(prem, 'look5.js'));
  assert.equal(m.glassGroupT({}, 'glassPop'), 50);
  assert.equal(m.glassGroupT({ glass: 80 }, 'glassSheet'), 80);
  assert.equal(m.glassGroupT({ glass: 80, glassSheet: 10 }, 'glassSheet'), 10);
  assert.equal(m.glassGroupT({ glassPop: 250 }, 'glassPop'), 100);
  assert.equal(m.glassTintOn({}), false);
  assert.equal(m.glassTintOn({ glassTint: true }), true);
  assert.equal(m.glassTintAmt({}), 30);
  assert.deepEqual(m.GLASS_GROUPS.map(g => g[1]), ['Popup window glass', 'Now Playing glass', 'Slide-up glass', 'Other glass']);
});

test('HWMP-154: hidden menu under the Glass effects toggle, chevron disabled while glass is off', () => {
  assert.match(look, /let glassMenuOpen = false;/);
  assert.match(look, /const open = glassOn && glassMenuOpen/);
  assert.match(look, /data-l5="gmenu"/);
  assert.match(look, /if \(k === 'gmenu'\) \{ if \(document\.documentElement\.classList\.contains\('noglass'\)\) return;/);
  assert.match(look, /if \(k === 'glass'\) \{ glassMenuOpen = false;/);
  assert.match(look, /'Tint glass with theme'/);
  assert.match(look, /rng\('glassTintAmt'/);
  assert.match(css, /html\.pm \.l5gchev\.off\{[^}]*pointer-events:none/);
});

test('HWMP-154: popup / sheet range solid at 0, 80% at 50, 60% at 100; sheets share one glass', () => {
  assert.match(tail, /--g-pop-a:clamp\(\.6, calc\(1 - \.004 \* var\(--g-pop-t, 50\)\), 1\)/);
  assert.match(tail, /--g-sheet-a:clamp\(\.6, calc\(1 - \.004 \* var\(--g-sheet-t, 50\)\), 1\)/);
  assert.match(tail, /html\.pm \.dd5-menu,html\.pm \.pm-pop \.a5pkm,html\.pm \.sm5 \.sm5pkm/);
  assert.match(tail, /html\.handset \.pm-sheet \.pm-sheet-c,html\.handset \.pm-sheet \.pm-sheet-c\.sm5,html\.handset \.pm-sheet\.pm-dlg5 \.pm-sheet-c,html\.handset \.spk-sheet/);
});

test('HWMP-154: theme tint only on popups, dropdowns and slide-up sheets', () => {
  const rules = tail.split('\n').filter(l => l.includes('var(--g-tintlay)') || /^\s+background:var\(--g-sheen\),var\(--g-tintlay\)/.test(l));
  assert.ok(rules.length >= 3, 'tint used by popup / dropdown / sheet rules');
  for (const sel of ['\.bar\{', '\.glass\.mp', '\.glass\.tabs', '\.lib-stick', '\.card']) {
    for (const line of tail.split('\n')) if (new RegExp(sel).test(line)) assert.ok(!line.includes('g-tint'), sel + ' must not be tinted: ' + line);
  }
  const bar = tail.split('\n');
  const i = bar.findIndex(l => l.startsWith('html.pm:not(.handset) .bar{background:rgba(16,19,23,var(--g-np-a))'));
  assert.ok(i >= 0);
  assert.ok(!bar[i].includes('tint'));
  assert.match(bar[i], /blur\(6px\)/);
});

test('HWMP-154: Glass effects off keeps popups, dropdowns, sheets, mini player and tab bar solid', () => {
  assert.match(tail, /html\.pm\.noglass \.dd5-menu/);
  assert.match(tail, /html\.pm\.noglass\.handset \.glass\.mp,html\.pm\.noglass\.handset \.glass\.tabs\{background:#1b1f23\}/);
  assert.match(tail, /html\.pm\.noglass:not\(\.handset\) \.bar\{background:#101317!important/);
});
