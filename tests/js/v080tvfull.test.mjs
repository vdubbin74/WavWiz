// 0.8.0 t2538u: a window that fills most of its monitor stays desktop (4K TV at
// 300 % / 350 %), while a half-snap at ~960 CSS px stays phonelook. html.handset
// is unchanged; phonelook is look-only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { installDom } from './minidom.mjs';
installDom();

const www = process.env.WWW_DIR || new URL('../../src/WavWiz.Server/wwwroot', import.meta.url).pathname;
const js = process.env.JS_DIR || join(www, 'js');
const rd = (p, root = www) => readFileSync(join(root, p), 'utf8');

const {
  NARROW_MAX, PHONE_LOOK_MQ, FILL_RATIO, SCREEN_NARROW_MAX, PHONE_COL_MAX,
  isNarrowLayout, isFillingScreen, phoneLook, installPhoneLook, windowLayout
} = await import(join(js, 'phonelook.js'));
const { isTight } = await import(join(js, 'panels.js'));

test('fill-screen constants: 1100 cutoff kept; phone-sized screen is well below a 4K@350% TV', () => {
  assert.equal(NARROW_MAX, 1100);
  assert.equal(PHONE_LOOK_MQ, '(max-width:1100px)');
  assert.equal(FILL_RATIO, 0.85);
  assert.ok(SCREEN_NARROW_MAX <= 500, 'must be below 4K@350% (~1097) and 4K@500% (~768)');
  assert.equal(PHONE_COL_MAX, 720);
});

test('without a screen width, isNarrowLayout is still ≤1100 (callers and half-snap 960)', () => {
  assert.equal(isNarrowLayout(390), true);
  assert.equal(isNarrowLayout(960), true);
  assert.equal(isNarrowLayout(960, 1, 2), true);
  assert.equal(isNarrowLayout(1097), true);
  assert.equal(isNarrowLayout(1100), true);
  assert.equal(isNarrowLayout(1101), false);
  assert.equal(isNarrowLayout(1280), false);
  assert.equal(isNarrowLayout(1920, 1, 2), false);
});

test('a full-screen 4K TV stays desktop at 300 % (1280) and 350 % (~1097)', () => {
  // 4K @ 300 %: 3840/3 = 1280 CSS px, window fills the screen.
  assert.equal(isNarrowLayout(1280, 1, 3, 1280), false);
  assert.equal(isNarrowLayout(1280, 1, 3, 1280, { outerW: 1280 }), false);
  assert.equal(isFillingScreen(1280, 1280), true);
  // 4K @ 350 %: 3840/3.5 ≈ 1097 CSS px — under the 1100 cutoff, but it fills the monitor.
  assert.equal(isNarrowLayout(1097, 1, 3.5, 1097), false);
  assert.equal(isFillingScreen(1097, 1097), true);
  // 4K @ 250 % already sat above 1100; fill-screen also keeps it desktop.
  assert.equal(isNarrowLayout(1536, 1, 2.5, 1536), false);
  // 4K @ 200 % maximized is 1920 CSS px.
  assert.equal(isNarrowLayout(1920, 1, 2, 1920), false);
  // Full 1280 / 1920 monitors.
  assert.equal(isNarrowLayout(1280, 1, 1, 1280), false);
  assert.equal(isNarrowLayout(1920, 1, 1, 1920), false);
});

test('half-snap at 960 on a 1920 CSS screen (1080p@100% or 4K@200%) stays phonelook', () => {
  assert.equal(isFillingScreen(960, 1920), false);
  assert.equal(isNarrowLayout(960, 1, 1, 1920), true);
  assert.equal(isNarrowLayout(960, 1, 2, 1920), true);
  // On a 1280 CSS screen, 85 % is 1088 (still ≤1100), so the fill rule is what flips it to desktop.
  assert.equal(isNarrowLayout(Math.floor(0.85 * 1280), 1, 1, 1280), false);
  assert.equal(isNarrowLayout(Math.floor(0.85 * 1280) - 1, 1, 1, 1280), true);
  // Floated narrow window on a wide monitor.
  assert.equal(isNarrowLayout(800, 1, 1, 1920), true);
});

test('a CSS viewport below 1100 still stays desktop if the window fills a non-phone screen (page zoom backstop)', () => {
  // 4K@300% with a zoomed CSS viewport (~1024) while the window/screen is still 1280.
  assert.equal(isNarrowLayout(1024, 1, 3, 1280), true, 'inner width alone, under 0.85 of 1280, is still a narrow window');
  assert.equal(isNarrowLayout(1024, 1, 3, 1280, { outerW: 1280 }), false, 'outer width filling the screen wins');
  assert.equal(isNarrowLayout(1024, 1, 3, 1280, { maximized: true }), false, 'maximized / html.wtb-maxed wins');
  assert.equal(isNarrowLayout(1024, 1, 3, 1280, true), false);
});

test('a phone-sized screen that fills itself stays phonelook; html.handset still forces the look', () => {
  assert.equal(isNarrowLayout(390, 1, 3, 390), true);
  assert.equal(isNarrowLayout(430, 1, 3, 430, { maximized: true }), true);
  assert.equal(phoneLook(true, false), true, 'a real phone keeps phonelook even in landscape / desktop CSS width');
  assert.equal(phoneLook(false, false), false);
  assert.equal(phoneLook(false, true), true);
});

test('Roomy applies on a full-screen 4K@350% TV and stays off in half-snap phonelook', () => {
  assert.equal(isTight(1097, 1, 3.5, 'roomy', 1097), true);
  assert.equal(isTight(1280, 1, 3, 'roomy', 1280), true);
  assert.equal(isTight(960, 1, 1, 'roomy', 1920), false);
  assert.equal(isTight(960, 1, 2, 'roomy'), false);
  assert.equal(isTight(1920, 1, 2, 'roomy', 1920), true);
});

test('installPhoneLook uses screen width when size is provided; fake docs still follow the media query', () => {
  const cls = new Set();
  const doc = { documentElement: { classList: { toggle: (c, on) => (on ? cls.add(c) : cls.delete(c)), contains: c => cls.has(c) } } };
  const mq = { matches: true, addEventListener() {} };
  // No size: media-query only (tests / node).
  assert.equal(installPhoneLook(false, doc, () => mq), true);
  cls.clear();
  // Full-screen 4K@350% size wins over a matching 1100px media query.
  assert.equal(installPhoneLook(false, doc, () => mq, { w: 1097, z: 1, dpr: 3.5, screenW: 1097 }), false);
  assert.ok(!cls.has('phonelook'));
  // Half-snap stays on.
  assert.equal(installPhoneLook(false, doc, () => mq, { w: 960, z: 1, dpr: 1, screenW: 1920 }), true);
  assert.ok(cls.has('phonelook'));
  // A real phone is still phonelook on a wide window.
  cls.clear();
  assert.equal(installPhoneLook(true, doc, () => ({ matches: false, addEventListener() {} }), { w: 1920, screenW: 1920 }), true);
  assert.ok(cls.has('phonelook'));
});

test('phone-shell CSS is gated on html.phonelook, not width alone; content column caps at 720px', () => {
  const css = rd('app.css');
  assert.match(css, /html\.phonelook #app>\.desk\{[^}]*max-width:\s*720px/s);
  assert.match(css, /html\.phonelook\{\s*\.navwide\{display:none\}/);
  assert.match(css, /html\.phonelook\{\s*\.navwide\{display:none\}[\s\S]*?\.libpanel,\.devpanel,\.listpanel/);
  assert.match(css, /html\.phonelook \.hamburger\{display:inline-flex/);
  assert.match(css, /html\.phonelook \.menubar\{display:none!important\}/);
  // The old width-only shell must not still hide desktop panels on a ≤1100 full-screen TV.
  assert.doesNotMatch(css, /@media \(max-width:1100px\)\{\s*\.navwide\{display:none\}/);
  assert.doesNotMatch(css, /@media \(max-width:1100px\)\{\s*\.hamburger\{display:inline-flex/);
  assert.doesNotMatch(css, /@media\(max-width:1100px\)\{\s*#app>\.desk\[data-view=now\]~:is\(\.mini,\.tabbar\)\{display:none\}/);
  assert.match(css, /html:not\(\.phonelook\) \.menubar\{display:flex\}/);
  // F13 / L6: the Playlist stays in the center column on every desktop size, not only ≥1101 CSS px.
  assert.match(css, /html:not\(\.phonelook\)\{\s*\.libpanel\{grid-area:1\/1\/3\/2\} \.devpanel\{grid-area:1\/3\/3\/4\} \.listpanel\{grid-area:2\/2\/3\/3\}/);
  assert.match(css, /html:not\(\.phonelook\)\{\s*\.desk:not\(\.libexpanded\):not\(\.devexpanded\):not\(\.listexpanded\)\{grid-template-rows:minmax\(0,1fr\) var\(--listh/);
  assert.doesNotMatch(css, /@media \(min-width:1101px\)\{\s*\.libpanel\{grid-area:1\/1\/3\/2\}/);
  assert.doesNotMatch(css, /@media \(min-width:1101px\)\{\s*\.desk:not\(\.libexpanded\):not\(\.devexpanded\):not\(\.listexpanded\)\{grid-template-rows/);

  assert.match(css, /html:not\(\.phonelook\) \.navwide\{display:none\}/);
  // 0.8.0 t2557u: leftover nowcol children (Up next / meta row) stay hidden on every
  // desktop size; they used to leak into the desk grid at 1097 CSS px (4K@350%).
  assert.match(css, /html:not\(\.phonelook\)\{[\s\S]*?\.nowcol\.np12 > \.np-row,\s*\.nowcol\.np12 > \.np-upnext\{display:none!important\}/);
  assert.match(css, /\.desk \.nowcol\.np12 > :not\(\.np-vizpanel\):not\(\.np-ctlpanel\)\{display:none!important\}/);
  assert.doesNotMatch(css, /@media \(min-width:1101px\)\{\s*(?:\/\*[^*]*\*\/\s*)?\.nowcol\.np12\{padding:0/);
  assert.doesNotMatch(css, /@media \(min-width:1101px\)\{\s*\.nowcol\.np12 > \.np-row,\s*\.nowcol\.np12 > \.np-upnext\{display:none/);
  // Phone Now Playing stack follows html.phonelook, not max-width:1100px.
  assert.match(css, /html\.phonelook\{[\s\S]*?\.nowcol\.np12 > \.np-row\{display:none!important\}/);
  assert.doesNotMatch(css, /@media \(max-width:1100px\)\{\s*\.nowcol\.np12 > \.np-row\{display:none!important\}/);
  // Collapsed transport typography is scoped to a ~430–520 px center column so 1280/1920 stay shipped.
  assert.match(css, /@container npctl \(max-width:520px\)\{[\s\S]*?\.ns-titles\{flex-wrap:nowrap;max-width:100%\}/);
  assert.match(css, /@container npctl \(max-width:520px\)\{[\s\S]*?\.np-ctlpanel\.collapsed \.ns-t2,\s*\.np-ctlpanel\.collapsed \.ns-dot\{display:none\}/);
  assert.match(css, /@container npctl \(max-width:520px\)\{[\s\S]*?\.ns-titles \.zlink \.zl-empty\{display:none\}/);
  assert.match(css, /@container npctl \(max-width:520px\)\{[\s\S]*?\.ns-t1\.mq\.mq-on[\s\S]*?text-overflow:ellipsis!important/);
  // Tight zlink cap must not apply at 1280+ (shipped max-width is 50%).
  assert.doesNotMatch(css, /\.np-ctlpanel\.collapsed \.ns-titles \.zlink\{flex:0 1 auto;min-width:0;max-width:min\(42%,9\.5em\)/);
  // Desktop panel rails / 22px header buttons follow html:not(.phonelook), not min-width:1101 only.
  assert.match(css, /html:not\(\.phonelook\)\{\s*\.prail\{display:none\}/);
  assert.match(css, /html:not\(\.phonelook\)\{[\s\S]*?\.prail-n\{display:none/);
  assert.match(css, /html\.phonelook \.topbar:has\(> \.hamburger\.logomenu\) \.logo \.brand-emblem\{display:none\}/);
  assert.doesNotMatch(css, /@media \(max-width:1100px\)\{\s*\.topbar:has\(> \.hamburger\.logomenu\) \.logo \.brand-emblem\{display:none\}/);
  assert.doesNotMatch(css, /@media \(max-width:1100px\)\{\s*\.listpanel \.qzwrap \.qediting\{display:none\}/);
});

test('main.js wide() passes screen size; html.handset is still device-only', () => {
  const main = rd('js/main.js');
  assert.match(main, /isNarrowLayout\(window\.innerWidth/);
  assert.match(main, /window\.screen\?\.availWidth/);
  assert.match(main, /classList\.contains\('wtb-maxed'\)/);
  assert.match(main, /classList\.toggle\('handset', isRealPhone\(\)\)/);
  assert.doesNotMatch(main, /classList\.toggle\('handset'[^)]*innerWidth/);
  const now = rd('js/now.js');
  assert.match(now, /classList\.contains\('phonelook'\)/);
  assert.doesNotMatch(now, /matchMedia\(PHONE_LOOK_MQ\)/);
  const ph = rd('js/phonelook.js');
  assert.doesNotMatch(ph, /classList\.toggle\('handset'/);
  // windowLayout is exported for callers / tests
  const lay = windowLayout({ innerWidth: 1280, outerWidth: 1280, devicePixelRatio: 3, screen: { availWidth: 1280 } }, { classList: { contains: () => false } });
  assert.equal(lay.w, 1280);
  assert.equal(lay.screenW, 1280);
  assert.equal(lay.maximized, false);
});
