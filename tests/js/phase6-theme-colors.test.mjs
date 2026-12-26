// Dec 20 2026 (Trevor): Premium Appearance restores the classic theme palettes (js/theme.js PRESETS), the third color (--hl) is the
// indicator / tag color, preset text colors are copied, and the Pepecoin brand note is back on Appearance.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve('src/WavWiz.Server/wwwroot');
const prem = path.join(root, 'premium');
const look = fs.readFileSync(path.join(prem, 'look5.js'), 'utf8');
const css = fs.readFileSync(path.join(prem, 'premium.css'), 'utf8');
const classic = fs.readFileSync(path.join(root, 'js/theme.js'), 'utf8');
const themesJs = fs.readFileSync(path.join(root, 'js/themes.js'), 'utf8');

// classic PRESETS parsed straight from theme.js
const pre = {};
for (const m of classic.matchAll(/^\s*(\w+):\s*\{ name: '([^']+)',\s*accent: '(#[0-9A-Fa-f]{6})', accent2: '(#[0-9A-Fa-f]{6})', hl: '(#[0-9A-Fa-f]{6})', bg: '(#[0-9A-Fa-f]{6})', ink: '(#[0-9A-Fa-f]{6})'/gm)) pre[m[2]] = { accent: m[3], accent2: m[4], hl: m[5], ink: m[7] };
const block = look.slice(look.indexOf('export const THEMES = ['), look.indexOf('];', look.indexOf('export const THEMES = [')));
const th = [...block.matchAll(/\['(\w+)', '([^']+)', '(#[0-9A-Fa-f]{6})', '(#[0-9A-Fa-f]{6})', '(#[0-9A-Fa-f]{6})', '(#[0-9A-Fa-f]{6})'\]/g)].map(m => ({ key: m[1], name: m[2], accent: m[3], accent2: m[4], hl: m[5], ink: m[6] }));

test('Premium THEMES carry all 10 classic presets with the exact classic accent / accent2 / hl', () => {
  assert.equal(Object.keys(pre).length, 10, 'parsed 10 classic presets');
  assert.equal(th.length, 10, 'Premium has 10 presets with 3 colors + text');
  for (const t of th) { const c = pre[t.name]; assert.ok(c, 'classic preset ' + t.name);
    // HWMP-122 (Trevor, Dec 20 2026): Premium Daylight uses a warm tan primary #D8C3A5 instead of the classic orange #D63A12
    const want = t.name === 'Daylight' ? ['#D8C3A5', c.accent2.toUpperCase(), c.hl.toUpperCase()] : [c.accent.toUpperCase(), c.accent2.toUpperCase(), c.hl.toUpperCase()];
    assert.deepEqual([t.accent.toUpperCase(), t.accent2.toUpperCase(), t.hl.toUpperCase()], want, t.name + ' colors'); }
});

test('preset text colors are the classic ink (Daylight uses its cream #EDE9E3 on the dark Premium background)', () => {
  for (const t of th) { const want = t.name === 'Daylight' ? '#EDE9E3' : pre[t.name].ink; assert.equal(t.ink.toUpperCase(), want.toUpperCase(), t.name + ' text'); }
  assert.match(look, /const text = HEXRE\.test\(L\.text \|\| ''\) \? L\.text : L\.theme !== 'custom' && t\?\.\[5\] \|\| '';/, 'a picked Text color overrides the preset text; Default falls back to the preset text');
});

test('applyLook sets --hl / --hl-fg / --on-hl and Appearance has the Indicators picker + 3-color swatches', () => {
  assert.match(look, /setProperty\('--hl', c\)/); assert.match(look, /setProperty\('--hl-fg', readable\(c\)\)/); assert.match(look, /setProperty\('--on-hl', onColor\(c\)\)/);
  assert.match(look, /Indicators <input type="color" data-l5c="c3"/);
  assert.match(look, /bars\(a, b, c\)/);
});

test('indicator / tag elements use --hl while error red and amber stay', () => {
  const tail = css.slice(css.lastIndexOf('/*', css.indexOf('Dec 20 2026 (Trevor): classic theme palettes restored')));
  for (const sel of ['.beta', '.chip.teal', '.dot', '.bar-fmt .chip', '.mode-tag.tag-direct', '.jb-badge', '.sc-chip.teal', '.sh5chip.ok', '.q-dot.live', '.spk-st.on', '.c5badge']) assert.ok(tail.includes(sel), sel + ' wired');
  const rules = tail.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok(!/\.chip\.aperr|\.chip\.amber/.test(rules), 'error / amber chips untouched');
});

test('Pepecoin brand note: classic text verbatim, shown on Appearance while Pepecoin is picked', () => {
  const txt = themesJs.match(/h\('p', \{ class: 'small pepe-text' \}, '([^']+)'\)/)[1];
  assert.ok(look.includes("export const PEPE_TEXT = '" + txt + "';"), 'same note text as classic themes.js');
  assert.match(look, /L\.theme === 'pepe' \? pepeNote\(\) : ''/);
  assert.ok(look.includes("'/assets/pepecoin/Pepecoin_onDark_RGB.svg'"));
  assert.ok(fs.existsSync(path.join(root, 'assets/pepecoin/Pepecoin_onDark_RGB.svg')));
  assert.match(css, /html\.pm \.pepe-note\{/);
});
