// WavWiz 0.8.1 render 4: Record (spinning turntable) replaces the Jacket album art
import test from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const js = process.env.JS_DIR, imp = n => import(pathToFileURL(`${js}/${n}.js`).href), src = n => readFileSync(join(js, n), 'utf8');
const css = () => readFileSync(join(js, '..', 'app.css'), 'utf8');
test('0.8.1 record: Jacket is gone from the picker; a saved Jacket choice becomes Record and is written back that way', async () => {
  const m = await imp('npstyle');
  assert.ok(!m.NP_ARTS.some(a => a[0] === 'sleeve')); assert.deepEqual(m.NP_ARTS[2].slice(0, 2), ['record', 'Record']);
  assert.equal(m.NP_ART_RETIRED.sleeve, 'record');
  const mem = new Map([[m.NP_KEY, JSON.stringify({ seek: 'wave', buttons: 'ring', art: 'sleeve', color: 'max' })]]), st = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)) };
  const p = m.loadNpPrefs(st); assert.equal(p.art, 'record'); assert.equal(p.seek, 'wave'); assert.equal(p.buttons, 'ring'); assert.equal(p.color, 'max');
  m.saveNpPrefs(p, st); assert.equal(JSON.parse(mem.get(m.NP_KEY)).art, 'record');
  assert.equal(m.normNpPrefs({ art: 'disc' }).art, 'disc');
});
test('0.8.1 record: the panel and every compact art box carry the turntable; a stale sleeve id still draws the record', () => {
  assert.match(src('now.js'), /h\('div', \{ class: 'pn-art' \}, [^)]*recordEl\(\)\)/);
  const a = src('npart.js');
  assert.match(a, /const art = h\('div', \{ class: 'pn-art' \}, disc, cass, coverBox, ring, recordEl\(\)\)/);
  assert.match(a, /art === 'sleeve' \? 'record'/);
  assert.match(a, /class: 'pr-arm'/); assert.doesNotMatch(a.slice(a.indexOf('export const recordEl')), /draggable|pointerdown/);
  assert.match(src('npmini.js'), /id === 'record'/);
});
test('0.8.1 record: 33 1/3 rpm label spin while playing; the arm maps track time to the groove; lifts when paused; reduced motion stops it', () => {
  const c = css(), t = c.slice(c.indexOf('0.8.1 render 4: Record'));
  assert.match(t, /\.pn-art-record \.pr-lbl\{animation:pnspin 1\.8s linear infinite paused\} \.pn-art-record\.playing \.pr-lbl\{animation-play-state:running\}/);   // t2730u: pause freezes in place
  assert.match(t, /\.pn-art-record\.playing \.pr-arm\{rotate:calc\(8\.6deg \+ 21\.4deg \* var\(--np-frac,0\)\)/);
  assert.match(t, /\.pr-arm\{[^}]*rotate:calc\(1\.6deg \+ 21\.4deg \* var\(--np-frac,0\)\)/);
  assert.match(t, /prefers-reduced-motion:reduce\)\{ \.pn-art-record\.playing \.pr-lbl\{animation:none\}/);
  assert.match(t, /\.pn-art-record \.pn-cover\{visibility:hidden\}/);   // the cover keeps the box size: no reflow
  assert.doesNotMatch(t.slice(0, t.indexOf('Settings > Appearance thumbnail')), /\b\d+(\.\d+)?v[hw]\b/);
});
test('0.8.1 record: the full phone view keeps the Record (only that look); label, playing and track time follow the song there too', () => {
  const n = src('now.js');
  assert.match(n, /const phoneRec = recordEl\(\); phoneArt\.append\(phoneRec\)/);
  assert.match(n, /phoneArt\.classList\.toggle\('pn-art-record', loadNpPrefs\(\)\.art === 'record'\)/);
  assert.match(n, /phoneArt\.replaceChildren\(npCover\(ait, 768, ''\), phoneRec(, phoneVizHost)?\)/);   // 0.8.1 phone viz keeps its layer
  assert.match(n, /phoneArt\.classList\.toggle\('playing', n\.state === 'playing'\)/);
  assert.match(n, /phoneArt\.style\.setProperty\('--np-frac', frac\.toFixed\(4\)\)/);
});
