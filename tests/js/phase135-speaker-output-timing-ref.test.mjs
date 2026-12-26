import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Dec 21 2026 (Trevor): Speaker Output tab laid out as two stacked columns (no dead space under Output device), the stale
// Delay defaults / "Open in Settings" card removed from per-speaker Timing & sync (now part of Output & sync), and a REF tag on the reference speaker's card.
const prem = path.resolve('src/WavWiz.Server/wwwroot/premium');
const z5 = fs.readFileSync(path.join(prem, 'zone5.js'), 'utf8');
const css = fs.readFileSync(path.join(prem, 'premium.css'), 'utf8');
const mod = await import(path.join(prem, 'queues5.js'));

test('Speaker Output tab: two stacked columns, each card sized to its content; phone stays one column', () => {
  const i = z5.indexOf('<div class="z5outcols z5os">');
  assert.ok(i > 0, 'Output tab uses the stacked-column layout');
  const seg = z5.slice(i, z5.indexOf("</div></div>';", i));
  const cols = seg.split('<div class="z5outcol">');
  assert.equal(cols.length, 3, 'two columns');
  const order = s => [...s.matchAll(/<h4>([^<']+)/g)].map(m => m[1]);
  // Dec 21 2026: Output & sync merges the old Output and Timing & sync tabs (Direct moved to Sound)
  assert.deepEqual(order(cols[1]), ['Output device', 'Channel', 'Delay / sync offset', 'Calibrate']);
  assert.deepEqual(order(cols[2]), ['Bit-perfect', 'Reference speaker', 'Speaker']);
  assert.doesNotMatch(seg, /rg2|rg3/, 'no grid rows that stretch Output device to the Bit-perfect height');
  assert.doesNotMatch(z5, /Max volume/);
  assert.match(css, /\.z5outcols\{display:grid;grid-template-columns:1fr 1fr;gap:16px;align-items:start\}/);
  assert.match(css, /\.z5outcol\{display:flex;flex-direction:column/);
  assert.match(css, /html\.handset \.r5 \.z5outcols\{grid-template-columns:1fr\}/);
});

test('per-speaker Timing & sync: stale Delay defaults / Open in Settings card removed, Reference speaker full width; Delay defaults stays in Settings', () => {
  assert.doesNotMatch(z5, /Open in Settings/);
  assert.doesNotMatch(z5, /<h4>Delay defaults<\/h4>/);
  assert.doesNotMatch(z5, /btn\('Delay defaults', 'defaults'/);
  // Dec 21 2026: Reference speaker now sits in the right column of Output & sync
  assert.match(z5, /<div class="z5refrow"><div class="grow"><h4>Reference speaker<\/h4>/);
  // global Settings still offers Delay defaults (cal5 defaults panel)
  const app = fs.readFileSync(path.join(prem, 'app.js'), 'utf8');
  assert.match(app, /'Delay defaults'/);
  assert.match(app, /what === 'caldefaults'/);
});

test('Speaker cards show a REF tag on the reference speaker', () => {
  const S = { groups: [{ id: 1, name: 'Basement', deviceIds: [1, 2], referenceId: 2 }, { id: 3, name: 'Kitchen', deviceIds: [5, 6], referenceId: null }] };
  assert.equal(mod.speakerIsRef({ id: 2 }, S, 1), true);
  assert.equal(mod.speakerIsRef({ id: 1 }, S, 1), false);
  assert.equal(mod.speakerIsRef({ id: '2' }, S, '1'), true, 'string ids');
  // a zone with no reference: no REF, even if the speaker is the house reference
  assert.equal(mod.speakerIsRef({ id: 5, reference: true }, S, 3), false);
  // zone found from membership when no gid is given
  assert.equal(mod.speakerIsRef({ id: 2 }, S), true);
  // ungrouped: the house reference flag from /zones
  assert.equal(mod.speakerIsRef({ id: 9, reference: true }, S, ''), true);
  assert.equal(mod.speakerIsRef({ id: 9 }, S, ''), false);
  const html = mod.speakerRefTagHtml({ id: 2 }, S, 1);
  assert.match(html, />REF<\/span>/);
  assert.match(html, /title="Reference speaker \(0 ms\) — other speakers are synced to this one"/);
  assert.equal(mod.speakerRefTagHtml({ id: 1 }, S, 1), '');
  const q5 = fs.readFileSync(path.join(prem, 'queues5.js'), 'utf8');
  // Dec 23 2026 (Trevor, t3871u): the old Zone detail page was removed, so only the Speakers screen cards (phone + desktop) carry the REF tag.
  assert.equal((q5.match(/' \+ tags \+ refTag \+ dspTags/g) || []).length, 2, 'Speakers screen phone + desktop cards');
  assert.match(css, /\.mode-tag\.dsp-tag\[data-ref\]/);
});
