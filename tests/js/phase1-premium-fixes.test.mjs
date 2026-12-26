import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const prem = path.resolve('src/WavWiz.Server/wwwroot/premium');
const read = f => fs.readFileSync(path.join(prem, f), 'utf8');

test('Part 1: libKeep.parked preserves live DOM nodes when morphing (no drawer re-slide / scroll reset / viz flash)', () => {
  const app = read('app.js');
  const idx = app.indexOf('if (libKeep && libKeep.parked && !libRestoreScroll)');
  assert.ok(idx > 0, 'libKeep.parked branch exists');
  const block = app.slice(idx, idx + 1000);
  assert.ok(block.includes('if (canMorph && liveKids.length)'), 'morphs liveKids directly without deleting them first');
  assert.ok(block.indexOf('morphKids(root, liveKids') < block.indexOf('for (const n of liveKids) n.remove()'), 'only removes liveKids in the else (!canMorph) branch');
  assert.ok(app.includes('if (guardsInstalled) return;'), 'installRenderGuards is idempotent');
  assert.ok(app.includes('if (!window.__pmWs)'), 'liveSocket registration is idempotent');
  assert.ok(app.includes('window.__pmColorPicking'), 'renderBusy pauses background renders while color picker is active');
});

test('Part 1: sheets5.js is idempotent and does not re-slide an already-open zone sheet', () => {
  const sh = read('sheets5.js');
  assert.ok(sh.includes('if (sheetsInstalled) return;'), 'installSheets5 is idempotent');
  assert.ok(sh.includes('if (zid && zid === openZoneId)'), 'same-zone .zsheet does not re-run slide-up animation');
});

test('Part 1: look5.js color picker updates in place on input/change without calling render()', () => {
  const look = read('look5.js');
  assert.ok(look.includes('if (root.__l5Installed) return;'), 'look5.install is idempotent');
  assert.ok(look.includes('window.__pmColorPicking = true'), 'marks color picker active on focusin');
  assert.ok(!look.includes("addEventListener('change', ev => { if (ev.target.closest?.('[data-l5c]')) render(); })"), 'change event does not call render()');
  assert.ok(look.includes('syncColorInPlace(root, L)'), 'updates swatch and contrast warning in place');
});

test('Part 2: Basic/Advanced toggles removed from desktop & phone Settings', () => {
  const app = read('app.js');
  assert.ok(!app.includes('data-act="adv"'), 'no Basic/Advanced toggle buttons left in app.js');
  assert.ok(!app.includes("hidden while you're in Basic"), 'no collapsed Basic/Advanced .more footer left');
  const sh = read('share5.js');
  assert.ok(sh.includes('home() + phone() + pair() + away() + advanced()'), 'share5 always shows all cards');
  const s5 = read('set5.js');
  assert.ok(!s5.includes('if (adv) h +='), 'set5.sound always shows all Sound cards');
});

test('Part 2: Duplicate Accounts row removed on phone, scroll padding fixed, s5back orange ring fixed', () => {
  const app = read('app.js');
  assert.ok(!app.includes("srow('users', 'Accounts'"), 'duplicate Accounts row removed from phoneSettings');
  const css = read('premium.css');
  assert.ok(css.includes('html.pm .s5p{padding:8px 18px calc(env(safe-area-inset-bottom,0px) + 190px)}'), 's5p has safe bottom scroll padding');
  assert.ok(css.includes('html.pm .s5p .s5back:focus:not(:focus-visible){outline:none!important}'), 's5back suppresses touch focus ring');
  assert.ok(css.includes('html.handset .pacc{position:absolute;'), 'pacc is a proper scroll container with bottom padding');
});

test('Part 2: Tap to talk hidden on plain HTTP, Phone & HTTPS has Copy link + iOS note, Announce has HTTPS jump, Remote-only phone shows Remote', () => {
  const app = read('app.js');
  assert.ok(app.includes('const canTalk = () => !!window.isSecureContext;'), 'canTalk checks isSecureContext');
  assert.ok(app.includes('if (st === \'remote\') return \'<span class="chip teal">Remote</span>\';'), 'remote-only phone shows Remote chip');
  const pc5 = read('pc5.js');
  // HWMP-173: the Devices cards redesign computes the status with remote(d); a remote-only phone still reads Remote, not Offline.
  assert.match(pc5, /remote\(d\) \? 'Remote' : (k\.externalState === 'standby' \? 'Standby' : )?'Offline'/, 'pc5 Devices shows Remote instead of Offline');
  assert.ok(pc5.includes("remote(d) ? 'Remote'"), 'pc5 Devices cards / table show Remote');
  const sh = read('share5.js');
  assert.ok(sh.includes("btn('copyhttps', 'Copy link')"), 'Phone & HTTPS has Copy link button');
  assert.ok(sh.includes('Open on this phone'), 'Phone & HTTPS has Open on this phone link');
  assert.ok(sh.includes('Certificate Trust Settings'), 'Phone & HTTPS has concise iOS trust note');
  const s5 = read('set5.js');
  assert.ok(s5.includes('data-s5="gohttps"'), 'Announce card has direct jump to Phone & HTTPS');
});

test('Part 3: Desktop Now Playing bar fixed format slot, slimmer Phone bar + smaller play/skip, non-jittering ping-pong marquee', () => {
  const app = read('app.js');
  const css = read('premium.css');
  assert.ok(app.includes('<span class="bar-fmt">'), 'desktop bar has fixed format slot');
  assert.ok(css.includes('grid-template-columns:minmax(220px,1fr) minmax(260px,480px) minmax(220px,1fr)'), 'desktop bar uses symmetric side columns');
  assert.ok(css.includes('html.handset .mp{position:absolute;left:12px;right:12px;bottom:98px;height:52px;'), 'phone Now Playing bar slimmed to 52px');
  assert.ok(css.includes('html.handset .mp .pbtn{width:32px;height:32px;'), 'phone Play/Pause button compact 32px');
  assert.ok(app.includes('if (on && sp._anim && sp._mDx === dx && sp._mTxt === txt) return;'), 'marquee preserves smooth back-and-forth animation across ticks');
});
