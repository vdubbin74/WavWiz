import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Dec 20 2026: Scenes, Alarms & schedules and Sleep timer page redesigned as Premium frosted-glass tiles on desktop and phone.
const prem = path.resolve('src/WavWiz.Server/wwwroot/premium');
const app = fs.readFileSync(path.join(prem, 'app.js'), 'utf8');
const css = fs.readFileSync(path.join(prem, 'premium.css'), 'utf8');
const fn = (name) => { const i = app.indexOf('function ' + name + '('); assert.ok(i >= 0, name + ' exists'); return app.slice(i, app.indexOf('\n}\n', i) + 3); };
const redesign = css.slice(css.indexOf('HWMP-110 (Dec 20 2026)'));

test('Scene cards: zone / speaker chips are separate pills with no middot separators', () => {
  const det = fn('sceneDetailHtml');
  assert.ok(!det.includes('sc5dot'), 'no middot separator element');
  assert.ok(!det.includes('\u00b7'), 'no middot character between scene chips');
  assert.match(det, /targets\.map\(t => '<span>' \+ t \+ '<\/span>'\)\.join\(''\)/);
  // HWMP-173: HWMP-161 (Trevor, Dec 23 2026): scenes don't control the source, so scene cards no longer show a Source line.
  assert.doesNotMatch(det, /sc5src|>Source</, 'no Source line on scene cards (HWMP-161)');
  assert.match(det, /sc5opts/, 'options (locks, fade-in, sleep, queue) stay visible');
  assert.match(det, /Own queue.*Main Queue|Main Queue/);
});

test('Sleep timer: frosted pill <button>s, selected state, target selector and live countdown', () => {
  // HWMP-173: HWMP-167 (Trevor, Dec 24 2026) replaced the frosted slp5-pill presets with the simpler scene-based sleep card:
  // big countdown (or Off), preset <button>s 15 / 30 / 45 / 60 (s167sl-b), "After this song", "Cancel sleep timer" only while running,
  // and "Applies to ... Change", which opens the Everywhere / zone picks (sleepTargetsHtml). The moon popover keeps the slp5 pills.
  const sleep = fn('sleepCardHtml') + fn('sleepTargetsHtml'), page = fn('pageScenes');   // HWMP-130: target pills moved into sleepTargetsHtml (shared with the moon popover)
  assert.match(sleep, /<button type="button" class="s167sl-b/);
  assert.ok(!/<span data-act="setsleep"/.test(page + sleep), 'no bare span pills');
  assert.match(sleep, /\[15, 30, 45, 60\]\.map\(v => '<button type="button" class="s167sl-b'/, 'presets 15 / 30 / 45 / 60');
  assert.match(sleep, /data-act="setsleep" data-v="song">' \+ I\('music', 16\) \+ 'After this song</);
  assert.match(sleep, /\(on \? '<button type="button" class="s167sl-wide s167sl-cancel" data-act="setsleep" data-v="off">Cancel sleep timer<\/button>' : ''\)/, 'Off became Cancel, shown only while running');
  assert.match(sleep, /data-act="sleepchange"/, 'Change opens the target selector');
  assert.match(sleep, /sleepTargetsHtml\(keys, 'data-act="sleepzone" data-k'\)/, 'target selector');
  assert.match(sleep, /\['', 'Everywhere'\]/);
  assert.match(sleep, /zoneTargetKeys\(S\.groups/);
  assert.match(sleep, /class="s167sl-big"/, 'live countdown');
  assert.match(sleep, /aria-pressed=/);
  assert.match(app, /case 'sleepchange'/);
  assert.match(app, /async function sleepStart\(v\)[\s\S]{0,300}sleepBody\(v, keys\)/, 'starting a timer keeps the chosen targets');
  assert.match(app, /function sleepBody[\s\S]{0,400}b\.zoneKey = ks\[0\]/);
  assert.match(app, /case 'sleepzone'/);
  assert.match(page, /sleepCardHtml\(\)/);
});

test('Alarms & schedules: full settings on each card plus an Edit / Delete menu', () => {
  const page = fn('pageScenes');
  for (const k of ['al5kind', 'al5nm', 'class="tm"', 'class="dl"', "'Zone'", "'Fade in'", "'Snooze'", "'Volume'", 'data-act="sch5on"']) assert.ok(page.includes(k), k);
  assert.match(page, /menuBtn\('alarm'/);
  assert.match(page, /menuBtn\('schedule'/);
  assert.match(page, /menuBtn\('scene'/);
  assert.match(page, /Runs scene <b>/, 'schedule rows name the scene they run');
  assert.match(app, /case 'sc5menu'/);
  assert.match(app, /method: 'DELETE'/);
  assert.match(app, /right-click a scene, alarm or schedule card/);
});

test('CSS: one redesign for desktop .pg-scenes and the phone pages, scoped to .sc5page and theme-aware', () => {
  assert.ok(redesign.length > 1000, 'redesign block exists');
  assert.match(app, /ph-sc-wrap ph-sc-trim">' \+ pageScenes\(\)/, 'phone Zones > Scenes renders pageScenes');
  assert.match(fn('phoneScenes'), /pageScenes\(\)/, 'phone Settings > Scenes & schedules renders pageScenes');
  // ring + pills are styled on .sc5page (the phone has no .pg-scenes class)
  assert.match(redesign, /html\.pm \.sc5page \.ring\{border-radius:50%/);
  assert.match(redesign, /html\.pm \.sc5page \.slp5-pill\{/);
  assert.match(redesign, /\.slp5-pill\.on\{/);
  assert.match(redesign, /var\(--accent\)/);
  assert.match(redesign, /var\(--second,var\(--teal/);
  assert.match(redesign, /var\(--hl\)/);
  assert.match(redesign, /var\(--glass-f,1\)/);
  assert.match(redesign, /\.sc5card\{border-radius:var\(--sc5-r\)/);
  assert.match(redesign, /\.al5c\{border-radius:var\(--sc5-r\)/);
  assert.match(redesign, /\.sc5card:hover/);
  // phone: the Library rule html.handset .al b (display:block) must not stack schedule text
  assert.match(redesign, /html\.handset \.sc5page \.al b\{display:inline/);
  assert.match(redesign, /html\.pm\.noglass \.sc5page \.slp5-pill/);
});

test('Scenes page markup has no native unstyled buttons and no stray middots in scene chips', () => {
  const page = fn('pageScenes'), sleep = fn('sleepCardHtml');
  const buttons = [...(page + sleep).matchAll(/<button[^>]*>/g)].map(m => m[0]);
  assert.ok(buttons.length >= 2);
  // HWMP-173: HWMP-167 sleep card buttons are s167sl-b / s167sl-wide / s167sl-chg; the target picks stay slp5-pill.
  for (const b of buttons) assert.match(b, /class="[^"]*(slp5-pill|sc5menu|s167sl-b|s167sl-wide|s167sl-chg)/, b);
  assert.ok(!fn('sceneDetailHtml').includes('&middot;'));
});
