// WavWiz 0.8.1 render 1A: Lacquer premium look + Soft effects (no-blur fallback on a TV / Pi)
import test from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const js = process.env.JS_DIR, imp = n => import(pathToFileURL(`${js}/${n}.js`).href), src = n => readFileSync(join(js, n), 'utf8'), css = () => readFileSync(join(js, '..', 'app.css'), 'utf8');
test('0.8.1 Soft effects: Auto (default) is on except a TV browser or a Raspberry Pi; On / Off force it', async () => {
  const m = await imp('lacquer');
  assert.deepEqual(m.SOFTFX.map(s => s[0]), ['auto', 'on', 'off']); assert.equal(m.normSoftFx('x'), 'auto');
  assert.equal(m.softFxOn('auto'), true); assert.equal(m.softFxOn('auto', { tv: true }), false); assert.equal(m.softFxOn('auto', { pi: true }), false);
  assert.equal(m.softFxOn('on', { tv: true, pi: true }), true); assert.equal(m.softFxOn('off'), false);
  assert.equal(m.isPiUa('Mozilla/5.0 (X11; Linux aarch64) AppleWebKit/537.36 Chrome/120 Safari/537.36'), true);
  assert.equal(m.isPiUa('Mozilla/5.0 (X11; Linux armv7l) Chrome/92 Raspbian'), true);
  assert.equal(m.isPiUa('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36'), false);
  assert.equal(m.isPiUa('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120'), false);
  const mem = new Map(), st = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)) };
  assert.equal(m.loadSoftFx(st), 'auto'); assert.equal(m.applySoftFx('off', st), 'off'); assert.equal(m.loadSoftFx(st), 'off');
});
test('0.8.1 Soft effects: loaded at boot, a Theme row in Appearance, reset with the Theme section and re-applied after a reset', () => {
  assert.match(src('main.js'), /import '\.\/lacquer\.js';/);
  assert.match(src('appearance.js'), /id: 'sec-softfx'/);
  assert.match(src('settingsui.js'), /theme: \[[^\]]*'wavwiz\.softfx'\]/);
  assert.match(src('settings.js'), /lq\.applySoftFx\?\.\(lq\.loadSoftFx\(\)\)/);
});
test('0.8.1 Lacquer CSS: theme colors, tags untouched, no-blur fallback drops blur / blurred shadows / glows', () => {
  const c = css(), b = c.slice(c.indexOf('0.8.1 render 1A: Lacquer premium look'));
  assert.match(b, /html\.lacq :is\(\.libpanel,\.devpanel,\.listpanel,\.np-vizpanel,\.np-ctlpanel\)\{border-radius:var\(--lq-r\)!important/);
  assert.match(b, /html\.lacq :is\(\.dtag,\.chip,\.zcount42,\.xpill \.xp-n\)\{box-shadow:none;background-image:none\}/);
  assert.doesNotMatch(b, /[\s,}]\.dtag[^{(]*\{[^}]*border-radius/, 'the tag corners stay as they are');
  assert.match(b, /html\.noblur \*,html\.noblur \*::before,html\.noblur \*::after\{backdrop-filter:none!important/);
  assert.match(b, /html\.noblur\.lacq :is\([^)]*\)\{background-image:none!important;box-shadow:inset 0 1px 0 var\(--lq-hi\)!important\}/);
  assert.doesNotMatch(b, /\b\d+(\.\d+)?v[hw]\b/);
});
