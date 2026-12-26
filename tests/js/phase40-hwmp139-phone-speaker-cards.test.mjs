// HWMP-139 (Trevor, Dec 21 2026, iPhone): phone Speaker cards - slider drag no longer opens the long-press sheet,
// locked Volume Lock is clearly crossed out, - / + fine-tune buttons on phone cards, and the Ungrouped section is flush left.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { speakersGroupedHtml, speakerLockBtnHtml, lockSvg } from '../../src/WavWiz.Server/wwwroot/premium/queues5.js';

const www = path.resolve('src/WavWiz.Server/wwwroot/premium');
const read = f => fs.readFileSync(path.join(www, f), 'utf8');
const css = read('premium.css'), ctx = read('ctxmenu.js'), sliders = read('sliders5.js'), q5 = read('queues5.js');
const I = n => '<svg data-i="' + n + '"></svg>';

function fixture() {
  const dev = (id, name, volume) => ({ id, name, playerId: 'web-' + id, volume, muted: false, connected: true, isWeb: true, outputs: [] });
  return {
    devices: [dev(1, 'Sonos Era 100 Kitchen', 38), dev(2, 'Sonos Era 100 Bathroom', 38), dev(3, 'iPhone', 21)],
    groups: [{ id: 10, name: 'Kitchen', deviceIds: [1] }, { id: 11, name: 'Bathroom', deviceIds: [2] }],
    qstate: { queues: [], speakers: [{ id: 1, volumeCeiling: 38 }, { id: 2, volumeCeiling: 38 }, { id: 3, volumeCeiling: null }] },
  };
}

test('HWMP-139 long-press: a press on a slider or control never starts the card long-press, and moving > ~7px cancels it', () => {
  const m = ctx.match(/const LP_CONTROL = '(.+)';/);
  assert.ok(m, 'LP_CONTROL selector exists');
  for (const sel of ['input', 'button', '[role="slider"]', '.pm-rng', '.vcap-wrap', '.spg-step', '.spklk', '.spg-qpill', '.pspk-vol', '[data-stop]'])
    assert.ok(m[1].split(',').map(s => s.trim()).includes(sel), 'LP_CONTROL covers ' + sel);
  assert.match(ctx, /pointerdown', e => \{ if \(!isPhone\(\) \|\| e\.pointerType === 'mouse'\) return; lpOpened = false; cancel\(\); if \(e\.target\.closest\?\.\(LP_CONTROL\)\) return;/);
  // movement is measured from the press point (movementX/Y can be 0 for touch), for pointer and touch moves
  assert.match(ctx, /const dx = e\.clientX - lpX, dy = e\.clientY - lpY; if \(dx \* dx \+ dy \* dy > 49/);
  assert.match(ctx, /touchmove', e => \{ if \(!lp \|\| !e\.touches\.length\) return; const dx = e\.touches\[0\]\.clientX - lpX/);
  // the phone Speaker card volume row and its children carry data-stop
  const ph = speakersGroupedHtml(fixture(), I, { isPhone: true });
  assert.match(ph, /<div class="row pspk-vol spg-pvol" style="gap:8px" data-stop="1">/);
});

test('HWMP-139 Volume Lock: locked padlock is closed and crossed out, unlocked stays plain; locked slider is dimmed', () => {
  const S = fixture();
  for (const phone of [true, false]) {
    const html = speakersGroupedHtml(S, I, { isPhone: phone });
    const locked = html.match(/<button type="button" class="spklk on"[^>]*data-did="1"[\s\S]*?<\/button>/)[0];
    const open = html.match(/<button type="button" class="spklk"[^>]*data-did="3"[\s\S]*?<\/button>/)[0];
    assert.match(locked, /lock-locked/);
    assert.match(locked, /class="lock-slash"/);
    assert.match(locked, /aria-pressed="true"/);
    assert.doesNotMatch(open, /lock-slash|lock-locked/);
    assert.match(open, /aria-pressed="false"/);
  }
  assert.match(speakerLockBtnHtml(5, 40), /lock-slash/);
  assert.doesNotMatch(lockSvg(12), /lock-slash/);
  assert.match(css, /html\.pm \.spklk\.on\{background:rgba\(255,176,64/);
  assert.match(css, /\.pspk-vol:has\(\.spklk\.on\) input\.pm-rng/);
});

test('HWMP-139 phone - / + buttons: present on phone cards only, 1% per tap, through the slider path that honours the Volume Lock cap', () => {
  const S = fixture();
  const ph = speakersGroupedHtml(S, I, { isPhone: true });
  for (const id of [1, 2, 3]) {
    assert.match(ph, new RegExp('class="spg-step" data-spgstep="-1" data-did="' + id + '"'));
    assert.match(ph, new RegExp('class="spg-step" data-spgstep="1" data-did="' + id + '"'));
  }
  // order: - , slider, +
  const row = ph.slice(ph.indexOf('spg-pvol'), ph.indexOf('chk-pct', ph.indexOf('spg-pvol')));
  assert.ok(row.indexOf('data-spgstep="-1"') < row.indexOf('<input') && row.indexOf('<input') < row.indexOf('data-spgstep="1"'), 'minus, slider, plus');
  const desk = speakersGroupedHtml(S, I, { isPhone: false });
  assert.doesNotMatch(desk, /spg-step/);
  assert.match(sliders, /\.spg-step'\)\) e\.stopPropagation/);
  assert.match(sliders, /nudgeRange\(el, \+sb\.dataset\.spgstep \|\| 1, 1\)/);
  // nudgeRange clamps to data-cap (the Volume Lock ceiling) and dispatches input + change like a drag
  assert.match(sliders, /max = el\.dataset\.cap != null \? Math\.min\(rawMax, \+el\.dataset\.cap\) : rawMax/);
  assert.match(css, /html\.handset \.pspk-vol \.spg-step\{[^}]*width:22px;height:22px/);
  assert.doesNotMatch(css.match(/html\.handset \.pspk-vol \.spg-step\{[^}]*}/)[0], /var\(--accent\)|var\(--hl/);
  assert.match(css, /html\.handset \.pspk-vol \.spg-step::after\{content:"";position:absolute;inset:-6px\}/);
});

test('HWMP-139 Ungrouped: not nested, and the phone wrapper no longer carries the page-header class "ph" (align-items:flex-end)', () => {
  const S = fixture();
  for (const phone of [true, false]) {
    const html = speakersGroupedHtml(S, I, { isPhone: phone });
    assert.doesNotMatch(html, /class="spg-wrap ph"/);
    if (phone) assert.match(html, /^<div class="spg-wrap spg-ph">/);
    // every <section> is closed before the next opens, and Ungrouped is a direct child after the zone sections
    const tags = html.match(/<\/?section\b/g);
    let depth = 0, max = 0;
    for (const t of tags) { depth += t === '<section' ? 1 : -1; max = Math.max(max, depth); }
    assert.equal(max, 1, 'sections are not nested');
    assert.equal(depth, 0);
    assert.ok(html.indexOf('data-zgrp="ungrouped"') > html.indexOf('data-zgrp="11"'));
  }
  assert.match(css, /\.ph\{display:flex;align-items:flex-end/);
  assert.doesNotMatch(css, /\.spg-wrap\.ph\{/);
  assert.match(css, /\.spg-wrap > \.spg-sec\{align-self:stretch;width:100%/);
  assert.doesNotMatch(q5, /spg-wrap' \+ \(phone \? ' ph'/);
});
