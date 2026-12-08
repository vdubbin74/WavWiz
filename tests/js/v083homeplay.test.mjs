// 0.8.3 (Trevor): Library Home - the play buttons on the Home shelf cards (.pm-play) were SQUARE and dark because the Library button surface rule
// (.libpanel button,.lib button,.wwdd) beat .pm-play. They now match the round accent play button of the Library tiles (.tile .tileplay).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const dir = process.env.JS_DIR || new URL('../../src/WavWiz.Server/wwwroot/js', import.meta.url).pathname;
const css = readFileSync(join(dir, '../app.css'), 'utf8');

test('0.8.3 Home play: .pm-play is a round accent button with the tile play shadow / halo, at a specificity above the Library button surface rule', () => {
  const m = css.match(/\.lib \.pm-card \.pm-play,\.pm-card \.pm-play\{([^}]*)\}/);
  assert.ok(m, 'Home play override');
  assert.match(m[1], /border-radius:50%/); assert.match(m[1], /background:var\(--accent\)/); assert.match(m[1], /color:var\(--accent-ink\)/); assert.match(m[1], /border:0/);
  const tile = css.match(/\.lib \.tile \.tileplay\{([^}]*)\}/);
  const halo = tile[1].match(/box-shadow:[^;}]*/)[0];
  assert.ok(m[1].includes(halo), 'same shadow + halo as .lib .tile .tileplay: ' + halo);
  assert.match(css, /\.libpanel button,\.lib button,\.wwdd\{background:var\(--panel2\);color:var\(--ink\);border:1px solid var\(--line\);border-radius:3px/, 'the rule that squared it');
  assert.ok(css.indexOf('.lib .pm-card .pm-play,') > css.indexOf('.libpanel button,.lib button,.wwdd{'), 'override comes later');
});

test('0.8.3 Home play: hovering with a mouse keeps the round accent look (the Library button hover border does not come back)', () => {
  assert.match(css, /@media \(hover:hover\) and \(pointer:fine\)\{\.lib \.pm-card \.pm-play:hover:not\(\[disabled\]\),\.pm-card \.pm-play:hover:not\(\[disabled\]\)\{border-color:transparent;color:var\(--accent-ink\)\}\}/);
});

test('0.8.3 Home play: sizes and show-on-hover / phone always-on behavior unchanged; block sits outside the checked 0.8.1 blocks', () => {
  const m = css.match(/\.lib \.pm-card \.pm-play,\.pm-card \.pm-play\{([^}]*)\}/);
  assert.doesNotMatch(m[1], /width:|height:|opacity|transform|right:|bottom:/);
  assert.match(css, /html\.handset \.pm-play\{opacity:1;transform:none;width:38px;height:38px/);
  const at = css.indexOf('/* 0.8.3 (Trevor): Library Home - the play buttons');
  assert.ok(at > 0 && at < css.indexOf('/* 0.8.1 t2726u'));
});
