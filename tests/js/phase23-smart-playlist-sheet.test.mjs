import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve('src/WavWiz.Server/wwwroot/premium');
const rd = f => fs.readFileSync(path.join(root, f), 'utf8');
const code = s => s.split('\n').filter(l => !l.trim().startsWith('//')).join('\n');
const html = fs.readFileSync(path.resolve('src/WavWiz.Server/wwwroot/index.html'), 'utf8');

test('no modal <dialog> (.showModal) anywhere in wwwroot/premium', () => {
  for (const f of fs.readdirSync(root).filter(f => /\.(js|css|html|svg)$/.test(f))) {
    assert.ok(!rd(f).includes('.showModal('), f + ' calls .showModal()');
  }
});

test('New / Edit smart playlist uses the Premium smart5 editor, not the classic <dialog> editor', () => {
  const t = rd('tools5.js');
  assert.ok(!t.includes("from '../js/smartpl.js'"), 'tools5 no longer imports the classic smart dialog editor');
  assert.match(t, /import \{ installSmart5 \} from '\.\/smart5\.js'/);
  assert.match(t, /function smartEditor\(sp, at\) \{ smart5\.open\(sp \|\| null, at\); \}/);
  const s = rd('smart5.js');
  assert.ok(!/<dialog[ >]/.test(s.split('\n').filter(l => !l.trim().startsWith('//')).join('\n')) && !/createElement\(['"]dialog/.test(s), 'smart5 builds no dialog element');
  // phone: standard .pm-sheet (sheets5.js slide / drag / backdrop / Back); desktop: anchored .pm-pop .pm-panel
  assert.ok(s.includes("'<div class=\"pm-sheet-bg\"></div><div class=\"glass pm-pop pm-sheet-c sm5\">"));
  assert.ok(s.includes("host.className = 'pm-sheet sm5host'"));
  assert.ok(s.includes("host.className = 'glass pm-pop pm-panel sm5 sm5host'"));
  assert.ok(s.includes('placeAt(host, a)'), 'desktop panel is placed at the trigger');
  // closing: X, Cancel, backdrop (phone), outside click (desktop), Escape
  assert.ok(s.includes("host.querySelector('.pm-pn-x').onclick = close"));
  assert.ok(s.includes("c.hasAttribute('data-cancel')) return close()"));
  assert.ok(s.includes("host.querySelector('.pm-sheet-bg').onclick = close"));
  assert.ok(s.includes('!phone && !host.contains(e.target)) close()'));
  assert.ok(s.includes("e.key !== 'Escape'") && s.includes("document.addEventListener('keydown', onEsc, true)"), 'Escape closes');
  // saving: same endpoints as before, then reload
  assert.ok(s.includes("api(sp ? '/smart/' + sp.id : '/smart', { method: sp ? 'PUT' : 'POST'"));
  assert.ok(s.includes("c.hasAttribute('data-save')) return save()"));
  // form: no native <select>, Match all / any pills, rule rows, add / remove rule, live preview, Cancel / Save
  assert.ok(!/<select[ >]/.test(code(s)), 'no native selects');
  for (const k of ['data-match=', 'sm5rule', 'data-add', 'data-rm=', "'/smart/preview'", 'songs match', 'data-cancel', 'data-save']) assert.ok(s.includes(k), k);
});

test('Edit smart playlist is reachable from a Home smart playlist tile menu', () => {
  assert.ok(rd('ctxmenu.js').includes("'Edit smart playlist…'"));
  assert.ok(rd('app.js').includes('smartEditor: (sp, at) => tools5.smartEditor(sp, at)'));
});

test('other classic dialogs Premium opens (tag editor, Tag & cover fix) are shown in place as a panel / sheet', () => {
  const d = rd('dlg5.js'), b = rd('boot.js');
  assert.match(b, /installDlg5\(\)/);
  assert.ok(d.includes("wrap.className = 'pm-sheet pm-dlg5'"));
  assert.ok(d.includes("wrap.className = 'glass pm-pop pm-panel pm-dlg5'"));
  assert.ok(d.includes("d.setAttribute('open', '')"), 'non-modal open, no top layer');
});

test('iPhone status bar: black (HWMP-150, back from black-translucent: newly pinned Home Screen icons had a bottom gap), dark theme-color that follows the theme, dark html/body background', () => {
  assert.match(html, /<meta name="apple-mobile-web-app-status-bar-style" content="black">/);
  assert.doesNotMatch(html, /status-bar-style" content="black-translucent"/);
  assert.match(html, /<meta name="viewport"[^>]*viewport-fit=cover/);
  const tc = html.match(/<meta name="theme-color" content="([^"]+)">/);
  assert.ok(tc && tc[1].toLowerCase() === '#14171a', 'theme-color is the dark app background');
  const look = rd('look5.js');
  assert.match(look, /export function syncThemeColor\(\)/);
  assert.match(look, /meta\[name="theme-color"\]/);
  assert.match(look, /syncThemeColor\(\);\s*\n\}/);
  assert.match(rd('boot.js'), /syncThemeColor\(\)/);
  const css = rd('premium.css');
  assert.match(css, /html\.pm\{background-color:var\(--bg,#14171a\)\}/);
  assert.match(css, /html\.pm body\{background-color:var\(--bg,#14171a\)\}/);
  assert.match(css, /html\.handset \.pm-sheet \.sm5 \.sm5-foot\{padding-bottom:calc\(14px \+ env\(safe-area-inset-bottom,0px\)\)\}/);
});
