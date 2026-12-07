// 0.8.2: on a phone (html.handset) there is no divider line under the DEVICES panel header; the row keeps its 34px so Master volume does not move.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
const css = readFileSync(join(process.env.WW_WWW || join(here, '../../src/WavWiz.Server/wwwroot'), 'app.css'), 'utf8');
test('Devices header: no border-bottom on a handset, same 34px row; Library heading: no divider on a handset (0.8.3)', () => {
  const dev = css.split('\n').find(l => l.startsWith('html.handset:not(.tv) #p-zones>.pagetitle{'));
  assert.ok(dev, 'handset Devices header rule');
  assert.match(dev, /min-height:34px/); assert.match(dev, /border-bottom:0/); assert.doesNotMatch(dev, /border-bottom:1px/);
  const lib = css.split('\n').find(l => l.startsWith('html.handset:not(.tv) .view .phone-library .libpage-heading{'));
  assert.match(lib, /border-bottom:0/); assert.doesNotMatch(lib, /border-bottom:1px/);
  assert.doesNotMatch(css, /^#p-zones>\.pagetitle\{[^}]*border-bottom:0/m);   // desktop / TV rule untouched
});
