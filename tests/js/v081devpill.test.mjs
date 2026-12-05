// WavWiz 0.8.1 render 5: Devices refresh - X2 Count pill expand button + tighter header
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const js = process.env.JS_DIR, src = n => readFileSync(join(js, n), 'utf8'), css = () => readFileSync(join(js, '..', 'app.css'), 'utf8');
test('0.8.1 X2 pill: zones and the Jukebox use the count pill (speaker icon + count | chevron); classes kept for the patcher', () => {
  const t = src('tree42.js');
  assert.match(t, /export function countPill\(cls, open, n, attrs = \{\}\)/);
  assert.match(t, /iconSvg\(chevName\(open \? 'u' : 'd'\)\)/);
  assert.match(t, /n \? h\('span', \{ class: 'xp-n', 'aria-hidden': 'true' \}, icon\('devices'\), h\('b', null, String\(n\)\)\) : null/);
  assert.match(t, /const n = \(box\?\.zones \|\| \[\]\)\.reduce\(\(k, g\) => k \+ zoneMembers\(S\.zones, g\)\.length, 0\)/);
  assert.match(t, /countPill\('qb42-exp', !jbCollapsed, jbMs\.length, /);
  assert.match(t, /'aria-expanded': String\(!folded\)/);
});
test('0.8.1 X2 pill CSS: theme colors only; open = accent; bigger touch target on phone / phone look / TV; header tighter', () => {
  const c = css(), b = c.slice(c.indexOf('0.8.1 render 5: Devices panel refresh')).replace(/@media \(hover:hover\) and \(pointer:fine\)\{[^{}]*\{[^{}]*\}\}/g, '');   // hover-only rules sit in a media query (0.8.1 t2776u)
  assert.match(b, /\.xpill \.xp-n\{display:inline-flex;align-items:center;gap:3px;color:var\(--accent2-text,var\(--accent2\)\)\}/);
  assert.match(b, /\.xpill\.open\{border-color:var\(--accent\)/);
  assert.match(b, /html\.handset \.xpill,html\.phonelook \.xpill,html\.tv \.xpill\{height:30px/);
  assert.match(b, /tree42-h\{margin-top:10px!important/);
  assert.doesNotMatch(b, /#[0-9a-f]{3,6}\b(?![^{]*\{)/i, 'no fixed colors');
  assert.doesNotMatch(b, /@media/);
});
