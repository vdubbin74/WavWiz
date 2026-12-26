// 0.8.2 older LG webOS TVs: the legacy build (wwwroot/legacy/, made by tools/legacy/build-legacy.mjs) and the classic boot scripts.
// If "stale" fails: cd tools/legacy && npm ci && node build-legacy.mjs   (takes ~2.5 min), then commit wwwroot/legacy + tools/legacy/legacy-inputs.json.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';

const repo = new URL('../../', import.meta.url);
const web = new URL('src/WavWiz.Server/wwwroot/', repo);
const rd = (u) => readFileSync(u, 'utf8');
const manifest = JSON.parse(rd(new URL('tools/legacy/legacy-inputs.json', repo)));

test('index.html and jukebox.html load legacyboot.js before their module, with the right entry', () => {
  const i = rd(new URL('index.html', web));
  // HWMP-173: Premium 0.1.0 loads premium/boot.js as index.html's module (it imports /js/modok.js first, like main.js did).
  assert.ok(i.indexOf('/js/bootguard.js') < i.indexOf('/js/legacyboot.js') && i.indexOf('/js/legacyboot.js') < i.indexOf('/premium/boot.js'));
  assert.match(i, /<script type="module" src="\/premium\/boot\.js"><\/script>/);
  assert.match(rd(new URL('premium/boot.js', web)), /^import "\/js\/modok\.js";/m, 'boot.js imports modok.js first');
  const j = rd(new URL('jukebox.html', web));
  assert.match(j, /<script src="\/js\/legacyboot\.js" data-entry="jukebox-guest"><\/script>/);
  assert.ok(j.indexOf('/js/legacyboot.js') < j.indexOf('/js/jukebox-guest.js'));
});

test('main.js and jukebox-guest.js import ./modok.js FIRST (legacyboot.js reads the flag it sets)', () => {
  for (const f of ['main.js', 'jukebox-guest.js']) {
    const first = rd(new URL('js/' + f, web)).split('\n').find(l => /^\s*import\b/.test(l));
    assert.match(first, /^import '\.\/modok\.js';/, f);
  }
  assert.match(rd(new URL('js/modok.js', web)), /window\.__wwModOk = true/);
});

test('the classic boot scripts stay ES5 (they must run on a 2014 webOS browser)', () => {
  for (const f of ['bootguard.js', 'legacyboot.js', 'jukebox-fallback.js', 'calredirect.js']) {
    const code = rd(new URL('js/' + f, web)).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"])\/\/.*$/gm, '$1').replace(/'(?:\\.|[^'\\])*'/g, "''");
    assert.doesNotMatch(code, /=>|\blet\s|\bconst\s|`|\?\.|\?\?|\bclass\s|\.\.\.|\basync\s|\bawait\s|\bfetch\(/, f);
  }
});

test('every stylesheet legacyboot.js swaps has a legacy copy, and the lists match', () => {
  const lb = rd(new URL('js/legacyboot.js', web));
  const list = JSON.parse(lb.match(/var CSS_FILES = (\[[^\]]+\])/)[1].replace(/'/g, '"'));
  const build = rd(new URL('tools/legacy/build-legacy.mjs', repo));
  assert.deepEqual(JSON.parse(build.match(/export const CSS_FILES = (\[[^\]]+\])/)[1].replace(/'/g, '"')), list);
  for (const f of list) assert.ok(existsSync(new URL('legacy/' + f, web)), f);
  for (const page of ['index.html', 'jukebox.html']) for (const m of rd(new URL(page, web)).matchAll(/rel="stylesheet" href="\/([\w-]+\.css)"/g)) assert.ok(list.includes(m[1]), page + ' links ' + m[1] + ' but legacyboot.js would not swap it');
  for (const e of ['main', 'jukebox-guest']) assert.ok(existsSync(new URL('legacy/' + e + '.legacy.js', web)), e);
});

test('the legacy build is not stale (re-run tools/legacy/build-legacy.mjs after editing wwwroot JS/CSS)', () => {
  const h = createHash('sha256');
  for (const f of manifest.inputs) { h.update(f + '\0'); h.update(readFileSync(new URL(f, repo))); h.update('\0'); }
  const now = h.digest('hex');
  assert.equal(now, manifest.hash, 'wwwroot JS/CSS changed since the legacy build: cd tools/legacy && npm ci && node build-legacy.mjs');
  for (const f of ['main.legacy.js', 'jukebox-guest.legacy.js', 'app.css', 'jukebox.css']) assert.ok(rd(new URL('legacy/' + f, web)).includes('inputs sha256 ' + manifest.hash), f + ' banner');
});
