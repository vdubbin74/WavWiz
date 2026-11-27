// 0.8.0 t2286u: dragging a speaker on a phone scrolls the Devices box when the finger nears its top / bottom edge (one finger, no two-finger scroll).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { installDom, ev } from './minidom.mjs';

const www = process.env.WWW_DIR || new URL('../../src/WavWiz.Server/wwwroot', import.meta.url).pathname;
const js = process.env.JS_DIR || join(www, 'js');
const doc = installDom();
const P = await import(pathToFileURL(join(js, 'pdrag.js')).href);

test('edgeScrollSpeed ramps with proximity and is 0 in the middle', () => {
  const f = y => P.edgeScrollSpeed(y, 100, 700);
  assert.equal(f(400), 0);
  assert.equal(f(164), 0, 'inner side of the top band');
  assert.ok(f(150) < 0 && f(120) < f(150), 'faster nearer the top');
  assert.equal(f(100), -22); assert.equal(f(60), -22, 'past the edge = full speed');
  assert.ok(f(650) > 0 && f(690) > f(650)); assert.equal(f(700), 22);
  assert.ok(Math.abs(f(110)) > Math.abs(f(140)) * 2, 'quadratic ramp, not linear');
  assert.equal(P.edgeScrollSpeed(150, 100, 190).toFixed(1), (0).toFixed(1), 'small box: band shrinks to a third');
  assert.equal(P.edgeScrollSpeed(5, 10, 10), 0, 'empty box');
});

function rig() {
  const frames = [];
  globalThis.requestAnimationFrame = f => { frames.push(f); return frames.length; };
  globalThis.cancelAnimationFrame = () => {};
  globalThis.innerHeight = 800;
  const box = doc.createElement('div'); let st = 0; Object.defineProperty(box, 'scrollTop', { get: () => st, set: v => { st = Math.max(0, Math.min(1000, Math.round(v))); } });
  Object.defineProperty(box, 'getBoundingClientRect', { value: () => ({ top: 100, bottom: 700, left: 0, right: 390, width: 390, height: 600 }) });
  const grip = doc.createElement('div'), a = doc.createElement('div'), b = doc.createElement('div');
  box.append(grip, a, b); doc.body.append(box);
  doc.elementFromPoint = (x, y) => (box.scrollTop > 200 ? b : a);   // zone B scrolls under the finger
  let t = 0; const run = n => { for (let i = 0; i < n; i++) { const fs = frames.splice(0); t += 16.7; fs.forEach(f => f(t)); } };
  return { box, grip, a, b, run, frames };
}
const pe = (type, x, y, extra = {}) => ev(type, { pointerId: 7, pointerType: 'touch', clientX: x, clientY: y, button: 0, target: null, ...extra });

test('touch drag near the bottom edge scrolls the box, re-picks the target under a still finger, and stops on drop', async () => {
  const { box, grip, a, b, run, frames } = rig();
  const drops = [], overs = [];
  const offA = P.pointerDropTarget(a, { accept: () => true, over: () => overs.push('a'), drop: () => drops.push('a') });
  const offB = P.pointerDropTarget(b, { accept: () => true, over: () => overs.push('b'), drop: () => drops.push('b') });
  const realNow = performance.now.bind(performance); let fake = realNow(); performance.now = () => fake;
  P.startPointerDrag(Object.assign(pe('pointerdown', 50, 400), { target: grip }), grip, () => ({ kind: 'device42' }), { mode: 'pointer', noSkip: true, autoScroll: box });
  fake += 300; doc.dispatchEvent(pe('pointermove', 50, 410));          // held, then moved: the drag starts
  assert.ok(P.PD.active, 'drag started'); run(5); assert.equal(box.scrollTop, 0, 'middle of the box: no scroll');
  doc.dispatchEvent(pe('pointermove', 50, 695));                         // finger near the bottom edge
  run(30);
  assert.ok(box.scrollTop > 200, `scrolled (${box.scrollTop})`);
  assert.equal(overs.at(-1), 'b', 'target re-picked as content moved under the finger');
  doc.dispatchEvent(pe('pointermove', 50, 400)); const at = box.scrollTop; run(5); assert.equal(box.scrollTop, at, 'back in the middle: stops');
  doc.dispatchEvent(pe('pointerup', 50, 400)); await new Promise(r => setTimeout(r, 0));
  assert.deepEqual(drops, ['b']); assert.equal(P.PD.active, null);
  run(3); assert.equal(frames.length, 0, 'rAF loop ended on drop');
  offA(); offB(); performance.now = realNow;
});

test('pointercancel ends the auto-scroll; no autoScroll option = old behaviour', async () => {
  const { box, grip, run, frames } = rig();
  const realNow = performance.now.bind(performance); let fake = realNow(); performance.now = () => fake;
  P.startPointerDrag(Object.assign(pe('pointerdown', 50, 400), { target: grip }), grip, () => ({}), { mode: 'pointer', noSkip: true, autoScroll: box });
  fake += 300; doc.dispatchEvent(pe('pointermove', 50, 110)); run(10);
  assert.equal(box.scrollTop, 0, 'at the top already: nothing to scroll up');
  doc.dispatchEvent(pe('pointercancel', 50, 110)); await new Promise(r => setTimeout(r, 0));
  run(2); assert.equal(frames.length, 0);
  P.startPointerDrag(Object.assign(pe('pointerdown', 50, 400), { target: grip }), grip, () => ({}), { mode: 'pointer', noSkip: true });
  fake += 300; doc.dispatchEvent(pe('pointermove', 50, 695)); run(10);
  assert.equal(box.scrollTop, 0, 'not asked: no auto-scroll'); assert.equal(frames.length, 0);
  doc.dispatchEvent(pe('pointerup', 50, 695)); await new Promise(r => setTimeout(r, 0));
  performance.now = realNow;
});

test('the Devices tree speaker and zone drags ask for it; mouse uses the same path', () => {
  const t = readFileSync(join(js, 'tree42.js'), 'utf8');
  assert.match(t, /pin: src \|\| grip, onStart, onEnd, noSkip: true, autoScroll: \(\) => devScroller\(root\) \}/);
  assert.match(t, /pin: grab\.closest\('\.zcard42'\) \|\| box, onStart, onEnd, noSkip: true, autoScroll: \(\) => devScroller\(root\) \}/);
  assert.match(t, /mode: 'pointer'/, 'tree drags run on the pointer path for touch and mouse alike');
});
