import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Dec 20 2026 (Trevor): the pencil next to the zone name on Zone detail did nothing. The button carried
// data-act="renamezone" but the click dispatcher in app.js had no 'renamezone' case. It now opens the Rename zone
// prompt and saves with PATCH /groups/{id}, like the zone ••• menu's "Rename zone…". Phone Zone detail gets the pencil too.
const prem = path.resolve('src/WavWiz.Server/wwwroot/premium');
const q5 = fs.readFileSync(path.join(prem, 'queues5.js'), 'utf8');
const app = fs.readFileSync(path.join(prem, 'app.js'), 'utf8');
const mod = await import(path.join(prem, 'queues5.js'));

const g = { id: 7, name: 'Basement', deviceIds: [1] };
const S = { qstate: { zones: [] }, groups: [g], devices: [{ id: 1, name: 'PCBOXV2', volume: 50, connected: true }] };
const I = () => '<svg></svg>';
const speakersOf = () => S.devices;

// Dec 23 2026 (Trevor, t3871u): the old Zone detail page was removed; the rename pencil now sits in Zone settings (popup on PC, slide-up on phone).
test('Zone settings: pencil next to the zone name renames the zone', () => {
  assert.ok(!q5.includes('desktopZoneDetailHtml') && !q5.includes('phoneZoneDetailHtml'), 'old Zone detail page removed');
  const i = app.indexOf('data-zs="rename"');
  assert.ok(i >= 0, 'Zone settings has the rename pencil');
  assert.match(app.slice(i - 200, i + 100), /zs-ren/);
  assert.match(app, /data-zs=rename\]'\)\.onclick = async e => \{ const rr = e\.currentTarget\.getBoundingClientRect\(\); close\(\); await renameZone\(zg\.id/);
});

test('app.js handles the renamezone click before the zonemenu case', () => {
  const i = app.indexOf("case 'renamezone':");
  assert.ok(i >= 0, "case 'renamezone' exists");
  assert.ok(i < app.indexOf("case 'zonemenu':"));
  assert.match(app.slice(i, i + 200), /renameZone\(a\.dataset\.id/);
});

test('renameZone asks for the name, requires admin, and saves with PATCH /groups/{id}', () => {
  const i = app.indexOf('async function renameZone(');
  assert.ok(i >= 0, 'renameZone exists');
  const body = app.slice(i, app.indexOf('\n}', i));
  assert.match(body, /role\(\) !== 'admin'.*needAdmin/);
  assert.match(body, /askName\('Rename zone'/);
  assert.match(body, /api\('\/groups\/' \+ zg\.id, \{ method: 'PATCH', body: \{ name: n \} \}\)/);
  assert.match(body, /await loadAll\(\)/);
  assert.match(body, /401.*403|403.*401/);
});
