// WavWiz 0.8.1 item 10 -> t2725u: the WavWiz zone menu on EVERY zone card (right-click / long-press); empty and linked-empty rows as before
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const t = readFileSync(join(process.env.JS_DIR, 'tree42.js'), 'utf8');
test('0.8.1 t2725u: zoneCtx is wired on the zone card (zones with speakers) and on empty / linked-empty rows', () => {
  const calls = t.match(/zoneCtx\(g, [^)]*\)/g) || [];
  assert.deepEqual(calls, ['zoneCtx(g, card)', 'zoneCtx(g, wrap.firstChild)', 'zoneCtx(g, row.firstChild)']);
  assert.doesNotMatch(t, /zoneCtx\(g, wrap\);/);
});
