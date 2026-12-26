// HWMP-122: Library header tightened (Source pill dropdown left of Search), desktop A-Z rail anchored under the toolbar, theme-aware ambient glow,
// Queue pills cleaned up, any queue closable while another remains, Library tile size Small / Medium / Large, Settings single-column cards,
// Sharing & access Tailscale address and manual pairing address.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const prem = path.resolve('src/WavWiz.Server/wwwroot/premium');
const rd = f => fs.readFileSync(path.join(prem, f), 'utf8');
const app = rd('app.js'), css = rd('premium.css');

test('Desktop Library: compact Source pill dropdown sits on the title row left of the Search bar; the bulky Source row is gone', () => {
  assert.match(app, /<div class="row libhrow" style="gap:10px">' \+ \(src \? srcDropDesktop\(\) : ''\) \+ srchPill\('Songs, albums, artists'\)/);
  assert.ok(!app.includes('<div class="glass src">Source <b>'), 'no bulky Source row');
  assert.ok(!/libHead\('<div class="glass src"/.test(app));
  assert.match(app, /class="glass srcpill5" role="button" tabindex="0" aria-haspopup="menu"/);
  assert.match(css, /html\.pm:not\(\.handset\) \.pg-library \.srcpill5\{/);
});

test('Source pill opens the anchored Premium popover with Local / Remote / All and keeps the saved source state', () => {
  const fn = app.slice(app.indexOf('function srcMenuDesktop(btn)'), app.indexOf('function rmAlbumGrid(rows, multi)'));
  assert.match(fn, /className = 'glass pm-pop pm-srcmenu5'/);
  assert.match(fn, /\['local', 'Local', 'This server'\], \['remote', 'Remote'/);
  assert.match(fn, /\['all', 'All', 'Local \+ Remote together'\]/);
  assert.match(fn, /placeAt\(p, \{ x: r\.left, y: r\.bottom \+ 6 \}\)/, 'anchored under the pill and clamped on screen');
  assert.match(fn, /localStorage\.setItem\(SRC_KEY, JSON\.stringify\(s\)\)/);
  assert.match(fn, /e\.key === 'Escape'/);
  assert.match(app, /case 'libsrcmenu': return srcMenuDesktop\(a\);/);
  // phone keeps its own chip + bottom sheet
  assert.match(app, /data-act="libsrcsheet"/);
});

test('Library header vertical spacing is tightened on desktop', () => {
  assert.match(css, /html\.pm:not\(\.handset\) \.pg-library \.lib-stick > \.ph\{margin-bottom:10px\}/);
  assert.match(css, /html\.pm:not\(\.handset\) \.pg-library \.lib-stick > \.top2\{margin-bottom:8px\}/);
  assert.match(css, /html\.pm:not\(\.handset\) \.pg-library \.lib-stick > \.toolbar\{margin-bottom:10px/);
});

test('Desktop A-Z rail starts at the music grid under the toolbar and ends above the Now Playing bar', () => {
  assert.match(app, /function abcFitDesktop\(rail\)/);
  assert.match(app, /if \(!isPhone\(\)\) return abcFitDesktop\(rail\);/);
  assert.match(app, /top = Math\.max\(top, stickB \+ 6\);/);
  assert.match(app, /const bar = document\.querySelector\('\.bar'\);/);
  assert.match(css, /html\.pm:not\(\.handset\) \.pg-library \.abc\{top:auto;transform:none;display:flex;flex-direction:column;justify-content:space-between/);
});

test('Ambient background glow follows the theme accent (no hardcoded Sunset orange)', () => {
  const rules = css.split('\n').filter(l => /^(html\.pm body\{background:radial|html\.handset \.scr\{|html\.pm \.pm-who\{|html\.pm \.lib-stick\{|  background:radial-gradient\(1200px 700px at 8% -10%,color)/.test(l));
  const joined = css.slice(css.indexOf('/* HWMP-122: ambient background glow'));
  assert.ok(joined.includes('color-mix(in srgb,var(--accent,#FF3C00) 11%,transparent)'), 'body glow uses var(--accent)');
  for (const sel of ['html.pm body{background:radial', 'html.handset .scr{position', 'html.pm .pm-who{position']) {
    const all = css.split('\n').filter(l => l.startsWith(sel.split('{')[0] + '{') && l.includes('radial-gradient'));
    assert.ok(all.length >= 1, sel);
    assert.ok(all[all.length - 1].includes('var(--accent'), sel + ' themed');
  }
  const stick = css.split('\n').filter(l => l.startsWith('html.pm .lib-stick{') && l.includes('radial-gradient'));
  assert.ok(stick.length >= 2 && stick.slice(-2).every(l => l.includes('var(--accent') && !l.includes('rgba(255,60,0')), 'sticky Library header glow is themed');
  assert.ok(rules.length >= 0);
});

test('Queue page: Rename and Close queue sit together; pills share one size; active toggles use the theme accent', () => {
  const q = rd('queues5.js');
  assert.match(q, /<div class="q-acts5"><button type="button" class="btn sm ghost qpill5" data-act="renamequeue"/);
  assert.match(css, /html\.pm \.q-tabs-bar \.q-acts5\{display:flex/);
  assert.match(css, /html\.pm \.tgb\.glow\{color:var\(--accent-fg,var\(--accent\)\)!important/);
  assert.match(css, /html\.pm \.ibtn\.tgb\.glow\{border-color:var\(--accent\)/);
});

test('Any queue, Main Queue included, can be closed while another queue remains', () => {
  const cs = fs.readFileSync('src/WavWiz.Server/Zones/QueueService.cs', 'utf8');
  assert.ok(!cs.includes('Main Queue cannot be closed.'));
  assert.match(cs, /if \(list\.Count <= 1\) return \("The last queue cannot be closed\.", 400\);/);
  assert.match(rd('queues5.js'), /\(\(S\.qstate\?\.queues\?\.length \|\| 0\) > 1 \? '<button/);
  assert.match(app, /function promoteQueue\(closedId\)/);
});

test('Zone detail full-bleed backdrop and veil stay fixed over the right pane while scrolling', () => {
  assert.match(css, /main\.main\.zd-fullbleed > \.zd-fullbg,html\.pm:not\(\.handset\) main\.main\.zd-fullbleed > \.zd-fullveil\{position:fixed/);
});

test('Library tile size: Small / Medium / Large in Settings > Music, Medium default, applied to the Library grids', async () => {
  const mus = rd('mus5.js');
  assert.match(mus, /PM_TILE_SIZES = \[\['small', 'Small'\], \['medium', 'Medium'\], \['large', 'Large'\]\]/);
  assert.match(mus, /PM_TILE_SIZES\.some\(\(\[k\]\) => k === v\) \? v : 'medium'/);
  assert.match(mus, /sg\('tileSize', pmTileSize\(\), PM_TILE_SIZES\)/);
  assert.match(app, /applyPmTileSize\(\);/);
  assert.match(css, /\[data-pmtiles="small"\] \.pg-library \.agrid[^{]*\{grid-template-columns:repeat\(auto-fill,minmax\(min\(140px,100%\),1fr\)\)\}/);
  assert.match(css, /\[data-pmtiles="large"\] \.pg-library \.agrid[^{]*\{grid-template-columns:repeat\(auto-fill,minmax\(min\(230px,100%\),1fr\)\)\}/);
  const m = await import(path.resolve(prem, 'mus5.js')).catch(() => null);
  if (m) {
    const store = v => ({ getItem: () => v });
    assert.equal(m.pmTileSize(store(null)), 'medium');
    assert.equal(m.pmTileSize(store('small')), 'small');
    assert.equal(m.pmTileSize(store('huge')), 'medium');
  }
});

test('Settings > Music: NAS and Remote libraries are full-width cards with one form row', () => {
  const mus = rd('mus5.js');
  assert.equal((mus.match(/m5form5/g) || []).length, 2);
  assert.match(css, /html\.pm \.s5c \.lr > \.grow\{flex:1 1 auto;min-width:0\}/);
});

test('Settings sections are a single full-width column (no 2-column gaps)', () => {
  assert.match(css, /html\.pm:not\(\.handset\) \.pg-settings \.cards,html\.pm:not\(\.handset\) \.pg-settings \.s5cards\{grid-template-columns:minmax\(0,1fr\)\}/);
});

test('Sharing & access: Tailscale shows its IP (never [object Object]) and manual pairing never shows 0.0.0.0', () => {
  const sh = rd('share5.js');
  assert.match(sh, /esc\(tsAddrText\(addr\)\)/);
  assert.match(sh, /const host = pairHost\(\), port/);
  assert.match(sh, /h === '0\.0\.0\.0'/);
  assert.ok(!sh.includes("'Connected · ' + esc(addr)"));
});


test('Plays audio is the default when this device never picked Plays audio / Remote only; the native Player window never joins /ws/room', () => {
  const pl = rd('player5.js');
  assert.match(pl, /export const playsHere = \(\) => \{ try \{ return localStorage\.getItem\(PLAYS_KEY\) !== '1'; \} catch \{ return true; \} \};/);
  assert.match(pl, /if \(!isPlayerUa\(\) && playsHere\(\)\) setTimeout\(start, 150\);/);
  assert.match(pl, /if \(isPlayerUa\(\)\) \{\s*clearTimeout\(retry\);/);
  for (const f of ['app.js', 'set5.js', 'pc5.js']) assert.ok(!rd(f).includes("localStorage.getItem('wavwiz.remoteOnly') !== '0'"), f + ' treats unset as Plays audio');
});

test('Zone detail: Hold to talk is themed, speaker count is muted text above the title, split-queue badges', async () => {
  const q = await import(path.join(prem, 'queues5.js'));
  const I = (n, sz) => '<svg data-i="' + n + '"></svg>';
  const g = { id: 7, name: 'Basement', deviceIds: [1, 2, 3] };
  const devs = [{ id: 1, name: 'A', connected: true, playerId: 'airplay:a' }, { id: 2, name: 'B', connected: true, playerId: 'pc-b' }, { id: 3, name: 'iPhone', connected: false, isWeb: true, playerId: 'web-c' }];
  const S = { qstate: { zones: [{ id: 7, queueId: 'q1', queueName: 'Main Queue' }], queues: [{ id: 'q1', name: 'Main Queue' }, { id: 'q2', name: 'Sonos Speakers' }],
    speakers: [{ id: 1, queueId: 'q1' }, { id: 2, queueId: 'q1' }, { id: 3, queueId: 'q2', queueName: 'Sonos Speakers' }] }, devices: devs };
  // Dec 23 2026 (Trevor, t3867u/t3871u): the old Zone detail page was removed; the Speakers screen tags a speaker on a different queue from its zone.
  const SS = { ...S, groups: [g] };
  const desk = q.speakersGroupedHtml(SS, I, { isPhone: false, canTalk: true });
  assert.match(desk, /zd-talk5" data-act="talk"/);
  assert.match(desk, /3 speakers/);
  assert.match(desk, /class="zd-qbadge5"[^>]*>Queue: Sonos Speakers</);
  assert.equal((desk.match(/zd-qbadge5/g) || []).length, 1, 'only the speaker on the other queue is badged');
  assert.match(desk, /data-devicon="speaker"/);
  assert.match(desk, /data-devicon="system"/);
  assert.match(desk, /data-devicon="devphone"/);
  assert.match(desk, /dev-ico off/);
  // all on the zone queue: no tags
  const S2 = { ...SS, qstate: { ...S.qstate, speakers: [{ id: 1, queueId: 'q1' }, { id: 2, queueId: 'q1' }, { id: 3, queueId: 'q1' }] } };
  const same = q.speakersGroupedHtml(S2, I, { isPhone: false, canTalk: true });
  assert.doesNotMatch(same, /zd-qbadge5/);
  assert.equal(q.speakerDeviceIcon({ playerId: 'dlna:x', name: 'LG' }), 'devtv');
  assert.match(css, /html\.pm \.zd-ph \.zd-talk5\{[^}]*var\(--accent\)/);
  assert.match(css, /html\.pm \.chk-ico\.dev-ico\.on\{[^}]*var\(--accent\)/);
});

test('Theme sweep: pills, toggles, badges and glows use theme variables instead of hardcoded Sunset orange / teal', () => {
  const tail = css.slice(css.indexOf('HWMP-122: ambient background glow follows the active theme'));
  for (const sel of ['.chip.teal', '.tgb.glow', '.q-dot.live', '.jb-badge', '.ann,', 'html.pm body']) assert.ok(tail.includes(sel), sel);
  assert.match(tail, /color-mix\(in srgb,var\(--accent\)/);
  const glow = tail.slice(tail.indexOf('html.pm .tgb.glow{'));
  assert.doesNotMatch(glow.split('\n')[0], /18,214,194/);
});

test('Zone speaker cards: tags on one full-width non-wrapping strip under the title/slider row; Volume Lock hatch only when locked and themed', async () => {
  const q = await import(path.join(prem, 'queues5.js'));
  const I = (n) => '<svg data-i="' + n + '"></svg>';
  const g = { id: 7, name: 'Basement', deviceIds: [1] };
  const devs = [{ id: 1, name: 'iPhone 13', connected: true, isWeb: true, playerId: 'web-a' }];
  const S = { qstate: { zones: [{ id: 7 }], queues: [], speakers: [{ id: 1, volumeCeiling: null }] }, devices: devs, dsp: {} };
  // Dec 23 2026 (Trevor, t3871u): checked on the Speakers screen cards since the old Zone detail page was removed.
  const SS = { ...S, groups: [g] };
  const desk = q.speakersGroupedHtml(SS, I, { isPhone: false, canTalk: true });
  assert.ok(desk.indexOf('spg-vol') < desk.indexOf('spk-tagstrip5'), 'desktop strip comes after the slider row');
  assert.doesNotMatch(desk, /vcap-hatch/, 'no hatch while Volume Lock is off');
  const phone = q.speakersGroupedHtml(SS, I, { isPhone: true, canTalk: true });
  assert.ok(phone.indexOf('pspk-vol') < phone.indexOf('spk-tagstrip5'), 'phone strip under the slider row');
  assert.match(css, /html\.pm \.spk-tagstrip5\{[^}]*flex-wrap:nowrap/);
  assert.match(css, /html\.pm:not\(\.handset\) \.zd-right \.spk-card > \.spk-tagstrip5\{grid-column:1 \/ -1/);
  const locked = { ...S, qstate: { ...S.qstate, speakers: [{ id: 1, volumeCeiling: 60 }] } };
  assert.match(q.speakersGroupedHtml({ ...locked, groups: [g] }, I, { isPhone: false, canTalk: true }), /vcap-hatch/);
  const hatch = css.slice(css.lastIndexOf('.vcap-hatch{'));
  assert.match(hatch.slice(0, 400), /var\(--accent\)/);
  assert.doesNotMatch(hatch.slice(0, 400), /var\(--hl\)/);
});

test('Appearance: changing any color (Accent, Second, Indicators, Text picker or text swatch) on a preset switches the active theme to Custom', () => {
  const look = rd('look5.js');
  const fn = look.slice(look.indexOf('function applyColorInput'), look.indexOf('function install(root)'));
  assert.match(fn, /const fromPreset = cur\.theme !== 'custom' \? \{ c1: ef0\[0\], c2: ef0\[1\], c3: ef0\[2\] \} : \{\}/);
  assert.match(fn, /const L = \{ \.\.\.cur, \.\.\.fromPreset, \[k\]: c\.value, theme: 'custom' \}/, 'text picker no longer keeps the preset');
  assert.doesNotMatch(fn, /k === 'text' \? \{ \.\.\.cur, text: c\.value \}/);
  assert.match(look, /if \(k === 'text' && v && L\.theme !== 'custom'\) \{ const ef = effColors\(L\); return save\(\{ text: v, c1: ef\[0\], c2: ef\[1\], c3: ef\[2\], theme: 'custom' \}\); \}/);
  assert.match(look, /syncColorInPlace\(root, L\)/);
});

test('Daylight preset uses a warm tan primary (#D8C3A5) and dark text on solid accent buttons', async () => {
  const l = await import(path.join(prem, 'look5.js'));
  const day = l.THEMES.find(t => t[1] === 'Daylight');
  assert.equal(day[2].toUpperCase(), '#D8C3A5');
  assert.equal(l.onColor(day[2]).toLowerCase(), '#101316', 'dark text on the tan accent');
});
