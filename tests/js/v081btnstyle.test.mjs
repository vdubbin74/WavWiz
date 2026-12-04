// 0.8.1 HWMP-29: Appearance > Now Playing > Buttons applies to the Now Playing *transport row* on
// every device (phone full view included). It must not change Devices, Queue, Library, Settings,
// Announce, zone On/Off, volume icons or the mini player.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { applyBtnClass } from '../../src/WavWiz.Server/wwwroot/js/npstyle.js';

const dir = process.env.JS_DIR || new URL('../../src/WavWiz.Server/wwwroot/js', import.meta.url).pathname;
const css = readFileSync(join(dir, '../app.css'), 'utf8');
const now = readFileSync(join(dir, 'now.js'), 'utf8');
const main = readFileSync(join(dir, 'main.js'), 'utf8');

test('0.8.1 HWMP-29: desktop / TV / remote transport already follows the Buttons pick via np-tablexport', () => {
  assert.match(css, /\.pn-btn-square \.np-tablexport \.tbtn\{border-radius:3px!important\}/);
  assert.match(css, /\.pn-btn-round \.np-tablexport \.tbtn\{border-radius:50%!important\}/);
  assert.match(css, /\.pn-btn-soft \.np-tablexport \.tbtn\{border-radius:50%!important\}/);
  assert.match(css, /\.pn-btn-ring \.np-tablexport \.tbtn\{border-radius:50%!important/);
});

test('0.8.1 HWMP-29: the phone full-view transport row follows the same pick; Play stays the larger primary', () => {
  assert.match(css, /\.np-phone-full\.pn-btn-square \.np-phone-transport>button\{border-radius:3px!important\}/);
  assert.match(css, /\.np-phone-full\.pn-btn-round \.np-phone-transport>button,/);
  assert.match(css, /\.np-phone-full\.pn-btn-ring \.np-phone-transport>button\{border-radius:50%!important\}/);
  assert.match(css, /\.np-phone-transport>\.np-phone-play\{width:64px/);
  assert.match(now, /applyBtnClass\(phoneFull,/);
  assert.match(now, /if \(phoneFull\) applyBtnClass\(phoneFull, p\)/);
});

test('0.8.1 HWMP-29: applyBtnClass sets only the button class, never seek or art', () => {
  const bag = new Set(['np-phone-full']);
  const el = {
    classList: {
      add: (...c) => c.forEach(x => bag.add(x)),
      remove: (...c) => c.forEach(x => bag.delete(x)),
      [Symbol.iterator]: () => bag[Symbol.iterator](),
    },
    dataset: {}
  };
  applyBtnClass(el, { buttons: 'square' });
  assert.equal(el.dataset.buttons, 'square');
  assert.deepEqual([...bag].sort(), ['np-phone-full', 'pn-btn-square']);
  applyBtnClass(el, { buttons: 'round' });
  assert.equal(el.dataset.buttons, 'round');
  assert.ok(![...bag].some(c => c.startsWith('pn-seek-') || c.startsWith('pn-art-') || c === 'pn-btn-square'));
  assert.ok(bag.has('pn-btn-round') && bag.has('np-phone-full'));
});

test('0.8.1 HWMP-29: the Buttons setting is not applied app-wide (Devices, Announce, fields stay as they were)', () => {
  assert.doesNotMatch(css, /html\[data-buttons="square"\]\{--btn-r:3px/);
  assert.doesNotMatch(main, /applyBtnStyle\(/);
  assert.doesNotMatch(main, /applyBtnClass\(/);
  assert.match(css, /:root\{--btn-r:999px;--ico-r:999px;--seg-r:22px;--tag-r:3px\}/);
  assert.match(css, /\.onpill,\.zlinkbtn\.zlinkic\{border-radius:999px!important\}/);
  assert.match(css, /\.annwrap\.annpill>\.annbtn\{border-radius:999px 0 0 999px!important\}/);
  assert.match(css, /\.np-phone-actions>button\{[^}]*border-radius:999px/);
  assert.ok(css.includes(":where(input,select,textarea){background-color:var(--fld-bg);color:var(--fld-ink);border:1px solid var(--fld-line);border-radius:var(--fld-radius)}"));
});
