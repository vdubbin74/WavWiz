// HWMP-115: themed left rail + inline WavWiz emblem (Accent / Second), themed avatar and phone active tab; Zone detail full-bleed
// playing album-art background across <main>, Now playing pill in the Zone detail header, Zone settings top == first speaker card top;
// live radio's right-hand label is just "LIVE" (t3573u).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const www = path.resolve('src/WavWiz.Server/wwwroot');
const rd = f => fs.readFileSync(path.join(www, f), 'utf8');
const I = () => '<svg></svg>';

test('Left rail and titlebar use the inline emblem with the exact emblem.svg wave paths', async () => {
  const { emblemSvg } = await import(path.join(www, 'premium/brand.js'));
  const file = rd('premium/art/emblem.svg');
  const paths = [...file.matchAll(/ d="([^"]*)"/g)].map(m => m[1]);
  assert.equal(paths.length, 2);
  const svg = emblemSvg('emblem');
  const inline = [...svg.matchAll(/ d="([^"]*)"/g)].map(m => m[1]);
  assert.deepEqual(inline, paths, 'same W wave paths as art/emblem.svg');
  assert.match(svg, /^<svg [^>]*class="emblem pf-emblem" viewBox="-10 -17.5 120 120"/);
  assert.match(svg, /class="pf-top" transform="translate\(0,-7\) scale\(1,\.65\)"/);
  assert.match(svg, /class="pf-bot" transform="translate\(0,28\) scale\(1,\.65\)"/);
  const app = rd('premium/app.js'), tb = rd('premium/titlebar.js');
  assert.match(app, /<aside class="rail">' \+ emblemSvg\('emblem'\)/);
  assert.doesNotMatch(app, /<img class="emblem" src="\/premium\/art\/emblem\.svg"/);
  assert.match(tb, /emblemSvg\('pmtb-logo'\)/);
  assert.doesNotMatch(tb, /<img class="pmtb-logo"/);
  const css = rd('premium/premium.css');
  assert.match(css, /svg\.pf-emblem \.pf-top path\{fill:var\(--accent\)\}/);
  assert.match(css, /svg\.pf-emblem \.pf-bot path\{fill:var\(--teal\)\}/);
  assert.match(css, /\.rail svg\.emblem\{[^}]*drop-shadow/, 'subtle theme glow behind the rail emblem');
});

test('Rail, active nav pill, avatar and phone active tab follow the theme', () => {
  const css = rd('premium/premium.css');
  assert.match(css, /html\.pm \.rail\{background:linear-gradient\(180deg,color-mix\(in srgb,var\(--accent\) 8%/);
  assert.match(css, /html\.pm \.rail\{[^}]*color-mix\(in srgb,var\(--teal\) 5%/);
  assert.match(css, /html\.pm \.rail\{[^}]*border-right-color:color-mix\(in srgb,var\(--accent\)/);
  assert.match(css, /html\.pm \.rail \.nav\.on\{[^}]*border:1px solid color-mix\(in srgb,var\(--accent\) 32%,transparent\)/);
  assert.match(css, /html\.pm \.rail \.nav\.on svg\.i\{color:var\(--accent-hi,var\(--accent\)\)/);
  assert.match(css, /html\.pm \.nav:hover\{[^}]*color-mix\(in srgb,var\(--accent\)/);
  assert.match(css, /\.nav\.on::before\{[^}]*background:var\(--accent\)/, 'glowing left bar kept');
  assert.match(css, /\.rail \.acct \.av\{background:linear-gradient\(135deg,var\(--accent\),var\(--teal\)\);box-shadow:0 8px 20px -8px color-mix\(in srgb,var\(--accent\)/);
  assert.match(css, /html\.pm\.handset \.tabs \.t\.on\{[^}]*color-mix\(in srgb,var\(--accent\)/);
  assert.match(css, /html\.pm\.handset \.tabs \.t\.on svg\.i\{color:var\(--accent-hi,var\(--accent\)\)/);
});

const S = {
  qstate: {
    queues: [{ id: 'default', name: 'Main Queue', playing: true, deviceIds: [1, 2], zoneIds: [1] }],
    zones: [{ id: 1, name: 'Living Room', queueId: 'default', queueName: 'Main Queue', volume: 30, deviceIds: [1, 2] }],
    speakers: [],
  },
  devices: [{ id: 1, name: 'PCBOXV3D', connected: true, volume: 30 }, { id: 2, name: 'Sonos Era 100', connected: true, volume: 30 }],
};
const g = { id: 1, name: 'Living Room', deviceIds: [1, 2], volume: 30 };
const speakersOf = z => S.devices.filter(d => z.deviceIds.includes(d.id));
const bg = '<div class="zq-bg" aria-hidden="true" style="--cover:url(/c.jpg)"></div><div class="zq-veil" aria-hidden="true"></div>';
const now = { qid: 'default', qname: 'Main Queue', title: 'Midnight City', artist: 'M83', album: 'Hurry Up', cover: "url('/c.jpg')", playing: true };

test('Zone detail: Now playing pill when the zone has a track, no Speakers heading on desktop', { skip: 'Dec 23 2026 (Trevor, t3871u): the old Zone detail page was removed' }, async () => {
  const q = await import(path.join(www, 'premium/queues5.js'));
  const desk = q.desktopZoneDetailHtml(g, S, I, speakersOf, true, bg, now);
  assert.match(desk, /class="zd-np glass live" data-act="zdnp" data-qid="default"/);
  assert.match(desk, /Midnight City/);
  assert.match(desk, /M83/);
  assert.match(desk, /class="zd-np-art" data-gk="album"/);
  assert.match(desk, /data-act="zdnppp" data-qid="default" data-state="playing"/);
  assert.doesNotMatch(desk, /Speakers · /);
  assert.match(desk, /<section class="zd-right"><div class="card spk-card"/, 'first speaker card is the first thing in the right column');
  assert.match(desk, /class="back-lnk zd-back5" data-act="closezone">‹ Zones · 2 speakers<\/button>/, 'speaker count is muted text in the back link, not a pill');
  assert.doesNotMatch(desk, /zd-cnt/);
  assert.doesNotMatch(desk, /class="zq-bg"/, 'desktop wash is drawn on <main>, not inside the padded box');
  const idle = q.desktopZoneDetailHtml(g, S, I, speakersOf, true, '', null);
  assert.doesNotMatch(idle, /zd-np/);
  const paused = q.desktopZoneDetailHtml(g, S, I, speakersOf, true, bg, { ...now, playing: false });
  assert.match(paused, /zd-np glass paused/);
  assert.match(paused, /data-state="paused"/);
  assert.match(paused, />Paused/);
  const ph = q.phoneZoneDetailHtml(g, S, I, speakersOf, bg, now);
  assert.match(ph, /class="zd-np glass live ph"/);
  assert.match(ph, /class="zq-bg"/, 'phone keeps the wash inside its page, styled full-bleed');
  assert.equal(q.zoneNowStripHtml(null, I, false), '');

  const app = rd('premium/app.js');
  assert.ok(app.includes(`zd-fullbleed`) && app.includes(`zoneMainBg(g)`), 'wash layers are children of <main>');
  assert.match(app, /case 'zdnppp'/);
  assert.match(app, /case 'zdnp'/);
  assert.match(app, /if \(S\.route !== 'zones' && !\(S\.route === 'queue' && S\.qView == null\)\) return;/, 'queue now-playing (album art) also loads while Zone detail is open (and for the HWMP-123 queue cards)');
  const css = rd('premium/premium.css');
  assert.match(css, /main\.main > \.zd-fullbg\{position:absolute;inset:0;/);
  assert.match(css, /html\.handset \.pzd-wrap\.zd-lit > \.zq-bg\{position:fixed;inset:0/);
});

test('Live radio: the right side of the waveform says just LIVE (format stays in the format pill)', () => {
  const app = rd('premium/app.js');
  assert.match(app, /const endLabel = n => liveNow\(n\) \? 'LIVE' : null;/);
  assert.doesNotMatch(app, /endLabel = n => liveNow\(n\) \? \(isRadio/);
  assert.match(app, /const radioFmt = n => \{ const lab = liveLabel\(n\)/, 'format pill still shows the stream format');
  assert.match(app, /class="bar-fmt">' \+ \(sub \? '<span class="bar-fmtsep" aria-hidden="true">·<\/span>' : ''\) \+ '<span class="bar-fmtt">' \+ esc\(f\)/, 'HWMP-128: the bar format is quiet muted text on the subtitle line');
});

// Layout check in a real browser (skipped when Chrome / Playwright or the temporary preview server is not available).
const BASE = process.env.HWMP115_URL || 'http://127.0.0.1:48539';
async function serverUp() { try { const r = await fetch(BASE + '/api/v1/auth/state'); return r.ok; } catch { return false; } }
async function loadPw() {
  for (const p of ['playwright', '/home/box/.npm/_npx/e41f203b7505f1fb/node_modules/playwright/index.mjs']) { try { return await import(p); } catch { /* next */ } }
  return null;
}

test('Zone detail layout: full-bleed wash covers <main>; Zone settings top == first speaker card top (within 2px)', async t => {
  const pw = await loadPw();
  if (!pw || !fs.existsSync('/usr/bin/google-chrome') || !(await serverUp()) || !process.env.HWMP115_COOKIE) { t.skip('needs Chrome, Playwright and the HWMP-115 preview server'); return; }
  const br = await pw.chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  try {
    const dev = (id, name, pid) => ({ id, name, connected: true, playerId: pid, volume: 30, outputs: [{ active: true, deviceId: 'd' + id, kind: 'wired', latencyMs: 0 }] });
    const zones = [dev(1, 'PCBOXV3D', 'pc1'), dev(2, 'Sonos Era 100', 'pc2')];
    const groups = [{ id: 1, name: 'Living Room', deviceIds: [1, 2], referenceId: 1, volume: 30 }];
    const qs = { queues: [{ id: 'default', name: 'Main Queue', isDefault: true, deviceIds: [1, 2], zoneIds: [1], state: 'playing', playing: true, trackCount: 3, nowTitle: 'Midnight City', nowArtist: 'M83' }],
      zones: [{ id: 1, name: 'Living Room', queueId: 'default', queueName: 'Main Queue', volume: 30, deviceIds: [1, 2] }], speakers: [] };
    const ctx = await br.newContext({ viewport: { width: 1440, height: 900 } });
    await ctx.addCookies([{ name: 'wavwizpremium_session', value: process.env.HWMP115_COOKIE, url: BASE }]);
    await ctx.addInitScript(() => { try { localStorage.setItem('wavwiz.whatsnew', '9.9.9'); localStorage.setItem('pm.tipSeen', '1'); } catch { } });
    await ctx.route(/\/api\/v1\/zones(\?.*)?$/, r => r.fulfill({ json: zones }));
    await ctx.route(/\/api\/v1\/groups$/, r => r.fulfill({ json: groups }));
    await ctx.route(/\/api\/v1\/queues$/, r => r.fulfill({ json: qs }));
    await ctx.route(/\/api\/v1\/stream(\?.*)?$/, r => r.fulfill({ json: { now: { state: 'playing', item: { kind: 'track', refId: 11, title: 'Midnight City', artist: 'M83', album: 'Hurry Up' }, positionMs: 1000, durationMs: 200000 }, queue: { items: [], index: 0 } } }));
    const pg = await ctx.newPage();
    await pg.goto(BASE + '/'); await pg.waitForSelector('html.pm'); await pg.waitForTimeout(1500);
    await pg.locator('.rail .nav[data-go="zones"]').click(); await pg.waitForTimeout(1500);
    await pg.locator('[data-act="openzone"][data-id="1"]').first().click();
    await pg.waitForSelector('.zd-left'); await pg.waitForTimeout(1200);
    const m = await pg.evaluate(() => {
      const r = s => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom }; };
      return { main: r('main.main'), bg: r('main.main > .zd-fullbg'), veil: r('main.main > .zd-fullveil'), left: r('.zd-left'), spk: r('.zd-right .spk-card'), np: r('.zd-np'), cls: document.querySelector('main.main').className, heads: document.querySelectorAll('.zd-right > .eyebrow').length };
    });
    assert.match(m.cls, /zd-fullbleed/);
    assert.ok(m.bg && m.veil, 'wash layers present on main');
    assert.ok(m.bg.l <= m.main.l + 1 && m.bg.t <= m.main.t + 1, 'wash starts at the main top-left: ' + JSON.stringify(m.bg));
    assert.ok(m.bg.r >= m.main.r - 1 && m.bg.b >= m.main.b - 1, 'wash reaches the main right and bottom edges');
    assert.ok(m.veil.l <= m.main.l + 1 && m.veil.r >= m.main.r - 1 && m.veil.b >= m.main.b - 1, 'scrim covers main');
    assert.equal(m.heads, 0);
    assert.ok(Math.abs(m.left.t - m.spk.t) <= 2, 'Zone settings top ' + m.left.t + ' vs first speaker card top ' + m.spk.t);
    assert.ok(m.np, 'Now playing pill in the Zone detail header');
  } finally { await br.close(); }
});
