// WavWiz 0.8.1 item 10: the WavWiz zone menu only on EMPTY zones; a zone with speakers keeps the browser menu
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const t = readFileSync(join(process.env.JS_DIR, 'tree42.js'), 'utf8');
test('0.8.1: zoneCtx is wired only on empty / linked-empty zone rows', () => {
  const calls = t.match(/zoneCtx\(g, [^)]*\)/g) || [];
  assert.deepEqual(calls, ['zoneCtx(g, wrap.firstChild)', 'zoneCtx(g, row.firstChild)']);
  assert.doesNotMatch(t, /zoneCtx\(g, wrap\);/);
});
