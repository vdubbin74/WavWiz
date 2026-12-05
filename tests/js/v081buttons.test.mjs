// WavWiz 0.8.1 (t2707u, t2708u, t2710u): one shared button shape. The zone row's OFF / ON switch and link button are pills / circles, Announce
// and its To arrow are ONE pill (still two real buttons), and app.css carries shared shape tokens: text buttons = pills, icon buttons = circles,
// toggles / segmented controls = rounded-end pills, outlined tags keep 3px corners. Shape only: no size, color or behavior change.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const js = process.env.JS_DIR || new URL('../../src/WavWiz.Server/wwwroot/js', import.meta.url).pathname;
const css = readFileSync(join(js, '..', 'app.css'), 'utf8'), ann = readFileSync(join(js, 'announce.js'), 'utf8'), dev = readFileSync(join(js, 'devices.js'), 'utf8');
const shared = css.slice(css.indexOf('/* 0.8.1 ONE SHARED BUTTON STYLE')).replace(/@media \(hover:hover\) and \(pointer:fine\)\{[^{}]*\{[^{}]*\}\}/g, '');   // hover-only rules sit in a media query (0.8.1 t2776u); they are not shape tokens

test('0.8.1 t2707u: zone OFF / ON switch and link button are fully rounded on every theme, tap targets unchanged', () => {
  assert.match(css, /\.onpill,\.zlinkbtn\.zlinkic\{border-radius:999px!important\}/);
  assert.match(css, /\.onpill:focus-visible,\.zlinkbtn\.zlinkic:focus-visible\{border-radius:999px!important\}/);
  assert.match(css, /\.onpill \.op-off\{padding-left:8px\} \.onpill \.op-on\{padding-right:8px\}/, 'the switch only grows');
  assert.match(css, /@media \(pointer:coarse\)\{ \.zlinkbtn\.zlinkic\{width:36px;height:32px;min-width:36px\}/, 'touch size kept');
  assert.match(css, /html\.phonelook \.tree42 \.zc42-1 \.zlinkbtn\.zlinkic\{width:32px!important;min-width:32px!important\}/);
  assert.match(dev, /role: 'switch', 'aria-checked': String\(!!on\)/, 'still a switch');
});

test('0.8.1 t2708u: Announce + To arrow are one pill; hold-to-talk, menu, aria and view-only unchanged', () => {
  assert.equal((ann.match(/class: 'annwrap annpill'/g) || []).length, 2, 'both the full and the view-only control');
  assert.match(ann, /class: 'btn sm anntobtn', 'aria-haspopup': 'menu', 'aria-label': 'Announce to'/);
  assert.match(ann, /if \(!can\) \{ btn\.disabled = true; btn\.classList\.add\('ro'\); btn\.setAttribute\('aria-disabled', 'true'\); return h\('span', \{ class: 'annwrap annpill' \}, btn\); \}/);
  assert.match(ann, /btn\.addEventListener\('pointerdown'/);
  assert.match(css, /\.annwrap\.annpill>\.annbtn\{border-radius:999px 0 0 999px!important\}/);
  assert.match(css, /\.annwrap\.annpill>\.annbtn:not\(:only-child\)\{border-right:1px solid color-mix\(in srgb,currentColor 35%,transparent\)!important\}/, 'thin divider');
  assert.match(css, /\.annwrap\.annpill>\.anntobtn\{border-left:0!important;border-radius:0 999px 999px 0!important\}/);
  assert.match(css, /\.annwrap\.annpill>\.annbtn:only-child\{border-radius:999px!important\}/, 'view-only = one plain pill');
  const block = css.slice(css.indexOf('/* 0.8.1 (t2708u)'), css.indexOf('/* 0.8.1 phone viz (option A)'));
  assert.doesNotMatch(block, /width:|height:|padding/, 'no size change: hold area and arrow tap target kept');
  assert.match(css, /\.tree42-add\.mallrow\{display:grid;grid-template-columns:1fr 1fr 1fr/, 'same width as New zone / Add speaker');
});

test('0.8.1 t2710u: shared shape tokens - pills, circles, rounded-end segmented controls, 3px tags', () => {
  assert.ok(shared.length > 200);
  assert.match(shared, /:root\{--btn-r:999px;--ico-r:999px;--seg-r:22px;--tag-r:3px\}/);
  assert.match(shared, /:where\(\.btn,\.chipbtn,button\.chip,\.tabs button,\.appnav\.subtabs button,\.wwdd[^)]*\):where\(:not\(\.dtag,\.tag,\.chip,\.rtag\)\)\{border-radius:var\(--btn-r\)!important\}/);
  assert.match(shared, /:where\(\.plus,\.zbtn,\.ib,\.iconbtn:not\(\.logomenu\),\.scbtn,\.tbtn,\.mutebtn[^)]*\):where\(:not\(\.dtag,\.tag,\.chip\)\)\{border-radius:var\(--ico-r\)!important\}/);
  assert.match(shared, /:where\(\.seg,\.spk-bp-vol,\.onpill,\.sw\)\{border-radius:var\(--seg-r\)!important;overflow:hidden\}/);
  assert.match(shared, /:where\(\.seg,\.spk-bp-vol\)>:where\(button,\.segbtn\):first-child\{border-radius:var\(--seg-r\) 0 0 var\(--seg-r\)!important\}/);
  assert.match(shared, /html \.switch span,html \.settings-dlg \.switch span\{border-radius:var\(--seg-r\)!important\}/);
  assert.match(shared, /:where\(\.dtag,\.tag,\.rtag\)\{border-radius:var\(--tag-r\)\}/);
  // selectors are zero-specificity so deliberate shapes still win: the user's Now Playing "Square" buttons and the joined Announce pill
  for (const m of shared.matchAll(/^([^{}\n]+)\{[^}]*border-radius:var\(--(btn|ico)-r\)!important/gm)) if (!/^html \.moresel/.test(m[1])) assert.match(m[1], /^:where\(/, m[1]);   // .moresel overrides an older !important box on purpose
  assert.match(css, /\.pn-btn-square \.np-tablexport \.tbtn\{border-radius:3px!important\}/);
  // shape only, no gating needed (works under handset / phonelook / tv / noblur), and nothing here changes size or color
  assert.doesNotMatch(shared.replace(/\/\*[\s\S]*?\*\//g, ''), /html\.(handset|phonelook|tv|noblur)|@media|width:|height:|padding|background|color:/);
});
