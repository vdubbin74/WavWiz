// 0.8.3 fix: the Standard Devices MASTER row must end inside the panel (the 40px % slot pushed Mute, the mixer button and
// All off / All on / Link all past the right edge, and opening the Volume Mixer scrolled the column sideways).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const www = process.env.WWW_DIR || new URL('../../src/WavWiz.Server/wwwroot', import.meta.url).pathname;
const css = readFileSync(join(www, 'app.css'), 'utf8');
const SEL = ':is(.devpanel:not(.expanded),.devpanel.expanded .tcol42) .dmaster.f70p';
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

test('the last MASTER-row grid rule lets the track shrink (minmax) and keeps the % slot at 28px with 4px gaps', () => {
  const re = new RegExp(esc(SEL) + '\\{grid-template-columns:([^;!]+)!important;column-gap:([^;}]+)', 'g');
  const hits = [...css.matchAll(re)];
  assert.ok(hits.length >= 2, 'expected the F70b rule and the 0.8.3 fix');
  const last = hits[hits.length - 1];
  assert.equal(last[1].trim(), 'minmax(0,var(--f70w)) 28px 28px 28px');
  assert.equal(last[2].trim(), '4px');
  // it comes after the 40px slot rule, so it wins the cascade
  const forty = css.lastIndexOf('grid-template-columns:var(--f70w) 40px 28px 28px');
  assert.ok(forty >= 0 && last.index > forty, 'fix must follow the 40px rule');
});

test('the % readout keeps a 28px slot (Consolas 12px "100%" is 26px) and MASTER stays on its own line above the slider', () => {
  const re = new RegExp(esc(SEL) + '>\\.dvol-master>:nth-child\\(3\\)\\{([^}]*)\\}', 'g');
  const hits = [...css.matchAll(re)];
  assert.match(hits[hits.length - 1][1], /min-width:28px;width:28px/);
  assert.match(css, new RegExp(esc(SEL) + '>\\.dlbl\\{grid-column:1\\/-1;grid-row:1\\}'));
  assert.match(css, new RegExp(esc(SEL) + '>\\.dvol-master>\\*:not\\(\\.zs-master\\)\\{grid-row:2\\}'));
});
