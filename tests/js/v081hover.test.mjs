// 0.8.1 (t2776u-t2777u): ONE tap on the iPhone Home Screen app. iOS Safari treats the first tap on an element as a "hover" when a :hover rule (or a mouseover /
// mouseenter / pointerenter handler) shows or changes something - a row's menu or play button, an opened submenu, a recolored preview - and then it does NOT send the
// click, so the person has to tap twice. That hit "a lot of selections": Library tiles and rows, zone and speaker rows, menus, Settings theme cards.
// The rule now: hover effects are for a real mouse only. Every :hover rule sits inside @media (hover:hover) and (pointer:fine); script-driven hover asks canHover().
// These tests fail when someone adds a new ungated :hover rule or hover handler. To add a deliberate exception, put it in the allowlists below WITH the reason.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { canHover, isMouseEvent, isTapClick, HOVER_QUERY } from '../../src/WavWiz.Server/wwwroot/js/hovermode.js';

const js = process.env.JS_DIR || new URL('../../src/WavWiz.Server/wwwroot/js', import.meta.url).pathname;
const root = join(js, '..');

// ------------------------------------------------------------------ CSS
/** Allowed ungated hover selectors (substring match) -> why. Keep this EMPTY unless a rule truly must apply to touch too. */
const CSS_ALLOW = [
  // 'selector text', e.g. 'html.wtb .wtb-btn:not(:hover)': that is the desktop window title bar (never on a phone) and the rule is the NOT-hovered state
];
const stripC = s => s.replace(/\/\*[\s\S]*?\*\//g, '');
function splitTop(s) { const out = []; let d = 0, cur = '', q = null; for (const c of s) { if (q) { cur += c; if (c === q) q = null; continue; } if (c === '"' || c === "'") { q = c; cur += c; continue; } if (c === '(' || c === '[') d++; else if (c === ')' || c === ']') d--; if (c === ',' && d === 0) { out.push(cur); cur = ''; } else cur += c; } out.push(cur); return out; }
/** Style rules with the at-rule preludes they sit in. */
function rules(css, ctx = []) {
  const out = []; const n = css.length; let i = 0;
  while (i < n) {
    let k = i, d = 0, q = null;
    for (; k < n; k++) { const c = css[k]; if (q) { if (c === q) q = null; continue; } if (c === '"' || c === "'") q = c; else if (c === '(') d++; else if (c === ')') d--; else if ((c === '{' || c === '}' || c === ';') && d === 0) break; }
    if (k >= n) break;
    if (css[k] !== '{') { i = k + 1; continue; }
    let dd = 1, m = k + 1; while (m < n && dd) { if (css[m] === '{') dd++; else if (css[m] === '}') dd--; m++; }
    const head = css.slice(i, k).trim(), body = css.slice(k + 1, m - 1); i = m;
    if (head.startsWith('@')) { if (/^@(media|supports|layer|container)/.test(head)) out.push(...rules(body, [...ctx, head])); }
    else out.push({ ctx, head, body });
  }
  return out;
}
const cssFiles = readdirSync(root).filter(f => f.endsWith('.css'));
const hoverRules = [];
for (const f of cssFiles) for (const r of rules(stripC(readFileSync(join(root, f), 'utf8')))) for (const sel of splitTop(r.head)) {
  const s = sel.replace(/\s+/g, ' ').trim();
  if (!s.includes(':hover') || s.replace(/\s/g, '').includes('not(:hover')) continue;     // ":not(:hover)" is the resting state, not a hover effect
  hoverRules.push({ f, sel: s, ctx: r.ctx, body: r.body });
}

test('the audit sees the app\'s hover rules (the check below is not vacuous)', () => { assert.ok(hoverRules.length > 150, String(hoverRules.length)); });

test('every :hover rule is inside @media (hover:hover) [and (pointer:fine)] - touch never gets a hover that could eat the first tap', () => {
  const bad = hoverRules.filter(r => !r.ctx.some(c => c.replace(/\s/g, '').includes('(hover:hover)')) && !CSS_ALLOW.some(a => r.sel.includes(a)));
  assert.deepEqual(bad.map(r => `${r.f}: ${r.sel}  { ${r.body.trim().slice(0, 70)} }`), [],
    'Wrap new :hover rules in @media (hover:hover) and (pointer:fine){...}. On iOS an ungated hover rule that changes display / visibility / opacity (or reveals a child) makes the FIRST tap a hover and the second the click.');
});

test('the gate is the real-mouse query, not a width query', () => {
  const gated = hoverRules.filter(r => r.ctx.some(c => c.replace(/\s/g, '').includes('(hover:hover)')));
  assert.ok(gated.length >= hoverRules.length - CSS_ALLOW.length);
  assert.ok(gated.filter(r => r.ctx.some(c => /\(hover:\s*hover\)\s*and\s*\(pointer:\s*fine\)/.test(c))).length >= gated.length - 3, 'new hover rules use (hover:hover) and (pointer:fine)');
});

test('what used to appear only on hover is there for touch: the zone-row pencil, and the visualizer mini player opens with a tap', () => {
  const css = stripC(readFileSync(join(root, 'app.css'), 'utf8'));
  assert.match(css, /@media \(hover:none\),\(pointer:coarse\)\{\.zsrow \.zsedit\{opacity:1\}\}/);
  assert.match(css, /\.vfmini\.open \.vfpop\{opacity:1;visibility:visible/);
  assert.match(readFileSync(join(js, 'now.js'), 'utf8'), /vfbtn'\)\.addEventListener\('click', \(\) => \{ if \(!canHover\(\)\) fm\.classList\.toggle\('open'\)/);
  // library tiles / compact rows already show their heart and play button on a coarse pointer
  assert.match(css, /@media \(pointer:coarse\)\{ \.tile \.heart,\.tile \.tileplay,\.lib\.compact \.item \.heart:not\(\.on\)\{opacity:1\} \}/);
  assert.match(css, /@media \(hover:none\)\{\.sp42-menu\{position:static;transform:none;opacity:1\}\}/);
});

// ------------------------------------------------------------------ script
/** Hover handlers that may stay as they are -> why. */
const JS_ALLOW = [
  ['devices.js', "['pointermove', 'pointerover', 'pointerdown']", 'only remembers the last pointer type; changes nothing on screen'],
  ['shortcuts.js', "el.addEventListener('pointerenter', cancelLeave)", 'cancels a close timer; changes nothing visible'],
  ['mini.js', "hoverEl.addEventListener('mouseenter'", 'the desktop mini WINDOW fades with the mouse; the embedded phone player ignores it (applyOpacity returns early)'],
];
test('every script hover handler (mouseenter / mouseover / pointerenter / pointerover) asks canHover() or isMouseEvent() first, or is allowlisted', () => {
  const bad = [];
  for (const f of readdirSync(js).filter(x => x.endsWith('.js'))) {
    const lines = readFileSync(join(js, f), 'utf8').split('\n');
    lines.forEach((ln, i) => {
      if (!/onmouseenter|onmouseover|onpointerenter|onpointerover|['"](mouseenter|mouseover|pointerenter|pointerover)['"]/.test(ln)) return;
      if (/canHover\(\)|isMouseEvent\(/.test(ln)) return;
      if (JS_ALLOW.some(([af, frag]) => af === f && ln.includes(frag))) return;
      bad.push(`${f}:${i + 1}: ${ln.trim().slice(0, 110)}`);
    });
  }
  assert.deepEqual(bad, [], 'A handler that opens, closes or recolors something on mouseenter / pointerenter makes the first iPhone tap a hover (the click is dropped). Gate it with canHover() / isMouseEvent() from hovermode.js.');
});

test('canHover: a mouse yes, a phone no, unknown environments keep the old behavior; the query is the same one the CSS uses', () => {
  assert.equal(HOVER_QUERY, '(hover:hover) and (pointer:fine)');
  assert.equal(canHover(q => ({ matches: q === HOVER_QUERY })), true);
  assert.equal(canHover(() => ({ matches: false })), false);
  assert.equal(canHover(undefined), true);
  assert.equal(canHover(() => { throw new Error('x'); }), true);
  assert.equal(isMouseEvent({ pointerType: 'mouse' }), true); assert.equal(isMouseEvent({ pointerType: 'touch' }), false); assert.equal(isMouseEvent({ pointerType: 'pen' }), false); assert.equal(isMouseEvent({}), true);
});

test('menus, context-menu submenus and theme cards no longer act on a touch "hover"', () => {
  const menu = readFileSync(join(js, 'menu.js'), 'utf8'), ctx = readFileSync(join(js, 'ctxmenu.js'), 'utf8'), th = readFileSync(join(js, 'themes.js'), 'utf8');
  assert.equal((menu.match(/onmouseenter: \(\) => \{ if \(canHover\(\)/g) || []).length, 4, 'all four menu hover openers');
  assert.match(ctx, /pointerenter', ev => \{ if \(isMouseEvent\(ev\) && !b\.disabled\) openSub/);
  assert.match(ctx, /pointerenter', ev => \{ if \(isMouseEvent\(ev\) && subEl/);
  assert.match(th, /onmouseenter: \(\) => \{ if \(canHover\(\)\) onHover\(p\); \}/);
});

// ------------------------------------------------------------------ Announce: one tap starts it
test('Announce tap: a finger tap (or an assistive-tech click with no pointer) toggles; the click after a mouse hold does not', () => {
  assert.equal(isTapClick('touch', '', false), true);
  assert.equal(isTapClick('', 'touch', false), true);
  assert.equal(isTapClick('', '', true), true, 'VoiceOver activation: no pointer events on a touch look');
  assert.equal(isTapClick('', '', false), false);
  assert.equal(isTapClick('mouse', '', true), false, 'a mouse on an iPad / handset look still holds');
  assert.equal(isTapClick('pen', '', true), false);
});
test('Announce tap is ONE page-level capture click listener, so a Devices redraw between finger-down and click cannot lose the first tap', () => {
  const a = readFileSync(join(js, 'announce.js'), 'utf8');
  assert.match(a, /document\.addEventListener\('click', ev => \{\s*const b = ev\.target\?\.closest\?\.\('\.annbtn'\)/);
  assert.match(a, /\}, true\);\s*\}/, 'capture phase');
  assert.doesNotMatch(a, /btn\.addEventListener\('click'/, 'no per-button click listener (it only worked when the button that saw the touch pointerdown was still the one clicked)');
  assert.match(a, /installTapDelegate\(\);/);
});
