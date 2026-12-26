import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// HWMP-105: the pinned Library header sits flush with the top edge (no scrolled covers peeking above it) in a frosted glass tinted like the
// page background, and the Artist / Album detail pages no longer flash on every live-socket tick while a song plays.
const prem = path.resolve('src/WavWiz.Server/wwwroot/premium');
const app = fs.readFileSync(path.join(prem, 'app.js'), 'utf8');
const css = fs.readFileSync(path.join(prem, 'premium.css'), 'utf8');

test('sticky Library header reaches the top edge of its scroll container (covers its top padding) on desktop and phone', () => {
  const rule = css.match(/html\.pm \.lib-stick\{([^}]*)\}/);
  assert.ok(rule, 'HWMP-105 .lib-stick rule');
  assert.match(rule[1], /top:calc\(-1 \* var\(--libstick-gap\)\)/, 'sticks above the scroll container top padding');
  assert.match(rule[1], /margin-top:calc\(-1 \* var\(--libstick-gap\)\)/, 'reaches the top edge before scrolling too');
  assert.match(rule[1], /padding-top:var\(--libstick-gap\)/, 'its own padding keeps the header content where it was');
  // the gap equals the scroll container's top padding: .main 36px, .main 24px at <=1400px (TV at 300%), phone .pg 10px
  assert.match(css, /\.main\{padding:36px 56px 0/);
  assert.match(rule[1], /--libstick-gap:36px/);
  assert.match(css, /@media \(max-width:1400px\)\{[\s\S]*?html\.pm:not\(\.handset\) \.main\{padding:24px 28px 130px\}/);
  assert.match(css, /@media \(max-width:1400px\)\{html\.pm:not\(\.handset\) \.lib-stick\{--libstick-gap:24px\}\}/);
  assert.match(css, /html\.handset \.pg\{[^}]*padding:10px 16px 0/);
  const ph = css.match(/html\.handset \.pg > \.lib-stick\{--libstick-gap:10px;([^}]*)\}/);
  assert.ok(ph, 'phone gap 10px');
  assert.match(ph[1], /margin-top:calc\(-1 \* var\(--libstick-gap\)\)/, 'phone: the earlier margin shorthand must not cancel the pull-up');
});

test('sticky Library header keeps frosted glass and is tinted with the page background, not the old fixed darker strip', () => {
  const rule = css.match(/html\.pm \.lib-stick\{([^}]*)\}/)[1];
  assert.match(rule, /backdrop-filter:blur\(/);
  assert.match(rule, /-webkit-backdrop-filter:blur\(/);
  assert.match(rule, /color-mix\(in srgb,var\(--bg,#14171a\) \d+%,#121518\)/, 'tint from var(--bg) / the body background at a see-through alpha');
  assert.ok(!/rgba\(16,19,26/.test(rule), 'no fixed blue-dark tint in the new rule');
});

test('Artist / Album detail pages are patched in place (morph) instead of rebuilt on each tick', () => {
  assert.match(app, /const libDetail = !!\(S\.l5\?\.filter \|\| S\.la \|\| S\.libList \|\| RM\.open\);/);
  assert.match(app, /const canMorph = .*&& !\(S\.route === 'library' && S\.libTab === 'music' && !S\.libSearch && !S\.libTool && !libDetail\);/);
  // opening an artist from the search results lands on the artist detail (filter), which is now a morphed page
  assert.match(app, /data-srart[\s\S]{0,400}S\.l5\.filter = \{ k: 'artist', v: n, from: 'artists' \}/);
});

test('phone Library markup already holds the pinned header wrapper, so a morph sees the same structure as the live page', () => {
  const i = app.indexOf('function phoneLibrary(');
  const lib = app.slice(i, app.indexOf('\n}\n', i));
  assert.match(lib, /return '<div class="pg"><div class="lib-stick"><div class="hdr libhdr91">/);
  assert.match(lib, /data-pill="' \+ k \+ '">' \+ l \+ '<\/span>'\)\.join\(''\) \+ '<\/div>' : ''\) \+ '<\/div>' \+/, 'wrapper closes after the category pills');
  // pinLibrary still gathers the header rows for pages whose markup has no wrapper (and never nests a second wrapper)
  assert.match(app, /if \(pg && S\.route === 'library' && !pg\.querySelector\(':scope > \.lib-stick'\)\)/);
});
