// 0.8.3 playlist save upgrade (Trevor, approved): the queue remembers its source playlist per zone (server), real edits mark it edited,
// the Save queue button gets a dot + "Edited · <name>" note and a Save changes / Save as new menu, Clear asks only with unsaved edits,
// smart and mixed queues only Save as new, and a Settings toggle (default on) turns the Clear question off.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const js = process.env.JS_DIR || new URL('../../src/WavWiz.Server/wwwroot/js', import.meta.url).pathname;
const rd = f => readFileSync(join(js, f), 'utf8');
const css = readFileSync(join(js, '..', 'app.css'), 'utf8');
const P = () => import(pathToFileURL(join(js, 'plsave.js')).href);

const plain = { id: 4, name: 'Road trip', kind: 'playlist', edited: true, canSave: true };
const smart = { id: 2, name: 'Jazz', kind: 'smart', edited: true, canSave: false };
const mixed = { id: 4, name: 'Road trip', kind: 'mixed', edited: true, canSave: false };

test('the note and the save menu: Save changes only for an edited plain playlist', async () => {
  const m = await P();
  assert.equal(m.plNote(plain), 'Edited · Road trip');
  assert.equal(m.plNote({ ...plain, edited: false }), '');
  assert.equal(m.plNote(null), '');
  assert.deepEqual(m.saveChoices(plain), ['save', 'new']);
  assert.deepEqual(m.saveChoices({ ...plain, edited: false }), ['new']);
  assert.deepEqual(m.saveChoices(smart), ['new']);
  assert.deepEqual(m.saveChoices(mixed), ['new']);
  assert.deepEqual(m.saveChoices(null), ['new']);
});

test('Clear asks only with unsaved edits and the toggle on; smart / mixed have no Save', async () => {
  const m = await P();
  assert.equal(m.clearAsks(plain, true), true);
  assert.equal(m.clearAsks(plain, false), false);
  assert.equal(m.clearAsks({ ...plain, edited: false }, true), false);
  assert.equal(m.clearAsks(null, true), false);
  assert.deepEqual(m.clearChoices(plain), ['save', 'new', 'clear']);
  assert.deepEqual(m.clearChoices(smart), ['new', 'clear']);
  assert.deepEqual(m.clearChoices(mixed), ['new', 'clear']);
});

test('the Settings toggle defaults on and is saved per device', async () => {
  const m = await P(); const mem = new Map(); const st = { getItem: k => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)) };
  assert.equal(m.loadPlAsk(st), true);
  m.savePlAsk(false, st); assert.equal(m.loadPlAsk(st), false);
  m.savePlAsk(true, st); assert.equal(m.loadPlAsk(st), true);
  assert.equal(m.loadPlAsk({ getItem: () => { throw new Error('private'); } }), true);
});

test('wiring: desktop queue, phone queue, Clear flow and Settings use the playlist state from the queue DTO', () => {
  const lt = rd('listtable.js'), mn = rd('main.js'), qc = rd('queueclear.js'), st = rd('settings.js');
  assert.match(lt, /pl: r\.queue\?\.playlist \|\| null/);
  assert.match(lt, /noteEl\(V\.pl\), paintSaveBtn\(/);
  assert.match(lt, /onSaveClick\(ev\.currentTarget, V\.pl/);
  assert.match(lt, /clearAsks\(V\.pl, loadPlAsk\(\)\)/);
  assert.match(mn, /S\.qpl = r\.queue\.playlist \|\| null/);
  assert.match(mn, /onSaveClick\(ev\.currentTarget, S\.qpl/);
  assert.match(mn, /noteEl\(S\.qpl\)/);
  assert.match(qc, /clearAsks\(S\.qpl, loadPlAsk\(\)\)/);
  assert.match(qc, /clearPrompt\(/);
  assert.match(st, /Ask to save playlist changes when clearing the queue/);
  assert.match(st, /savePlAsk\(ev\.target\.checked\)/);
  assert.match(rd('plsave.js'), /'\/queue\/playlist\/save'/);
  assert.match(css, /\.plus\.qpl-dot::after\{/);
  assert.match(css, /\.qpl-note\{/);
});
