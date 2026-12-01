// 0.8.0 t2580u: the top menus (File / Library / Playback / Devices / Help) did nothing in WavWiz Player on a second PC.
// A Player window at <=1100 CSS px that fills its screen keeps the desktop menu bar (0.8.0 da42b21), but the narrow-Player
// title-bar rule still keyed off max-width:1100px and set overflow:hidden on the bar, which clipped every dropdown.
// Title-bar clipping must follow html.phonelook (the hamburger layout), never width alone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const www = process.env.WWW_DIR || new URL('../../src/WavWiz.Server/wwwroot', import.meta.url).pathname;
const css = readFileSync(join(www, 'app.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** Flat list of { sel, body, media } for every style rule (one level of @media / @supports). */
function rules(text) {
  const out = []; let i = 0;
  const block = s => { let d = 0; for (let k = s; k < text.length; k++) { if (text[k] === '{') d++; else if (text[k] === '}' && !--d) return k; } return text.length; };
  const walk = (a, b, media) => {
    let j = a;
    while (j < b) {
      const o = text.indexOf('{', j); if (o < 0 || o >= b) break;
      const sel = text.slice(j, o).replace(/^[\s;}]+/, '').trim(), e = block(o);
      if (/^@(media|supports|container)/.test(sel)) walk(o + 1, e, media.concat(sel));
      else if (!sel.startsWith('@')) out.push({ sel, body: text.slice(o + 1, e), media });
      j = e + 1;
    }
  };
  walk(0, text.length, []);
  return out;
}
const all = rules(css);

test('no title-bar rule clips the menu bar unless the hamburger layout (html.phonelook) is on', () => {
  const bad = all.filter(r => /\.wtitlebar(?![\w-])/.test(r.sel) && /overflow\s*:\s*hidden/.test(r.body.replace(/\{[^}]*\}/g, ''))
    && r.sel.split(',').some(s => /\.topbar\.wtitlebar\s*$/.test(s.trim()) && !/\.phonelook/.test(s)));
  assert.deepEqual(bad.map(r => `${r.media.join(' ')} ${r.sel}`), []);
});

test('narrow Player title-bar trims are gated on html.wtb.phonelook, not on max-width alone', () => {
  const trims = all.filter(r => /\.topbar\.wtitlebar(\s|$)/.test(r.sel) && /overflow\s*:\s*hidden/.test(r.body) && /padding-left\s*:\s*8px/.test(r.body));
  assert.ok(trims.length >= 1, 'narrow Player title-bar rule present');
  for (const r of trims) assert.match(r.sel, /html\.wtb\.phonelook/, r.sel);
});

test('the top bar is lifted over the Sound panel buttons while a desktop menu is open', () => {
  const lift = all.find(r => /html:not\(\.phonelook\)\s+\.topbar:has\(\.menubar \.mgroup\.open\)/.test(r.sel) && !r.media.length);   // every size (t2597u)
  assert.ok(lift, 'lift rule present at every size'); assert.match(lift.body, /position\s*:\s*relative/);
  const z = +(/z-index\s*:\s*(\d+)/.exec(lift.body)?.[1] || 0);
  const vb = all.filter(r => /\.vbtns/.test(r.sel)).map(r => +(/z-index\s*:\s*(\d+)/.exec(r.body)?.[1] || 0));
  assert.ok(z > Math.max(0, ...vb), `top bar z ${z} must beat .vbtns ${Math.max(...vb)}`);
});

// t2586u: the Library / Devices expand buttons did nothing in the same window - panels.effective() dropped `exp` at <=1100 CSS px by width alone.
test('effective() keeps an expanded panel when the caller says the layout is not narrow (full-screen Player at <=1100 CSS px)', async () => {
  const P = await import(join(www, 'js', 'panels.js'));
  const p = { lib: 'normal', dev: 'normal', exp: 'lib', list: 'open' };
  assert.equal(P.effective(p, 1097, { narrow: false }).exp, 'lib');
  assert.equal(P.effective(p, 1097, { narrow: true }).exp, null);
  assert.equal(P.effective(p, 1920, { narrow: true }).exp, null, 'a phonelook window never shows an expanded panel');
  assert.equal(P.effective(p, 1097).exp, null, 'callers without the flag keep the old width rule');
  assert.equal(P.effective(p, 1280).exp, 'lib');
});

test('main.js passes the layout to effective(); the menu bar Browse library / Devices & zones follow isNarrowLayout, not max-width alone', () => {
  const main = readFileSync(join(www, 'js', 'main.js'), 'utf8'), menu = readFileSync(join(www, 'js', 'menu.js'), 'utf8');
  assert.match(main, /effective\(P6, window\.innerWidth, \{ opened: lastOpened, narrow: [^}]+\}\)/);
  const wn = /const wideNow = \(\) => ([^\n]+)/.exec(menu)?.[1] || '';
  assert.match(wn, /ctl\.isWide \?/, 'menu bar asks main.js (isNarrowLayout) first');
  assert.match(main, /createMenuBar\(S, \{ isWide: \(\) => wide\(\),/);
});

// t2590u: the same window showed Settings > Appearance > Theme as the phone sheet (full width, two uneven columns).
test('phone Settings sheet rules at <=1100 px are gated on html.phonelook; desktop Settings sizing is mirrored for html:not(.phonelook)', () => {
  const narrow = all.filter(r => r.media.some(m => /max-width:1100px/.test(m)));
  const sheet = narrow.filter(r => /dialog\.settings-dlg/.test(r.sel) && /width:calc\(100vw/.test(r.body));
  assert.ok(sheet.length >= 1);
  for (const r of sheet) assert.match(r.sel, /^html\.phonelook /, r.sel);
  const two = narrow.filter(r => /(^|,|\s)\.pgrid\s*$/.test(r.sel.split(',').pop()) && /repeat\(2,/.test(r.body));
  for (const r of two) assert.match(r.sel, /html\.phonelook/, r.sel);
  const theme = narrow.find(r => /html:not\(\.phonelook\) \.appsub \.pgrid-theme/.test(r.sel));
  assert.ok(theme && /repeat\(5,/.test(theme.body), 'desktop-layout window keeps 5 Theme cards per row');
  assert.ok(narrow.some(r => /html:not\(\.phonelook\) dialog\.settings-dlg/.test(r.sel) && /--popw/.test(r.body)), 'desktop popup width at <=1100 px');
});
