// 0.8.0 t2580u: every top menu opens and its rows are clickable (not clipped, not covered) in WavWiz Player and the browser at
// desktop sizes <=1100 CSS px (a second PC's maximized Player) and above; the hamburger layout still opens its drawer.
// B=http://127.0.0.1:47880 SESS=/tmp/ww-layout-reg/sess [OUT=dir for screenshots] [APP_CSS=file to serve as /app.css, e.g. the pre-fix one] node tests/ui/v080filemenu.mjs
import { createRequire } from 'node:module'; import { readFileSync, mkdirSync } from 'node:fs';
let chromium; try { ({ chromium } = await import('playwright')); } catch { ({ chromium } = createRequire(process.env.PW || '/usr/local/lib/pnpm/5/.pnpm/playwright@1.63.0-alpha-2026-08-31/node_modules/playwright/package.json')('playwright')); }
const B = process.env.B || 'http://127.0.0.1:47880', sess = readFileSync(process.env.SESS || '/tmp/ww-layout-reg/sess', 'utf8').trim(), OUT = process.env.OUT || '';
const PLAYER = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0 WavWizPlayer/0.8.0 WavWizChrome/1';
let pass = 0, fail = 0; const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c ? '' : '  ' + x)); };
if (OUT) mkdirSync(OUT, { recursive: true });
const br = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const cases = [
  // t2594u: 4K at 300 % with the Player's UI size at 125 % (WebView2 zoom) = 1024 CSS px, maximized; and 4K at 350 %
  { name: 'player-1024-4k300-ui125', w: 1024, h: 576, dpr: 3.75, ua: PLAYER }, { name: 'player-1097-4k350', w: 1097, h: 617, dpr: 3.5, ua: PLAYER }, { name: 'player-1280-4k300', w: 1280, h: 720, dpr: 3, ua: PLAYER }, { name: 'player-1100', w: 1100, h: 620, dpr: 1, ua: PLAYER },
  { name: 'player-1280', w: 1280, h: 720, dpr: 1.5, ua: PLAYER }, { name: 'player-1920', w: 1920, h: 1080, dpr: 1, ua: PLAYER },
  { name: 'browser-1097', w: 1097, h: 617, dpr: 1 }, { name: 'browser-1280-dpr3', w: 1280, h: 720, dpr: 3 }, { name: 'browser-1920', w: 1920, h: 1080, dpr: 1 },
  { name: 'player-2560', w: 2560, h: 1440, dpr: 1.5, ua: PLAYER }, { name: 'browser-3840', w: 3840, h: 2160, dpr: 1 },
];
for (const c of cases) {
  const ctx = await br.newContext({ viewport: { width: c.w, height: c.h }, deviceScaleFactor: c.dpr, screen: { width: c.w, height: c.h }, userAgent: c.ua });
  await ctx.addCookies([{ name: 'wavwiz_session', value: sess, url: B }]);
  await ctx.addInitScript(() => { localStorage.setItem('wavwiz.whatsnew', '9.9.9'); localStorage.setItem('wavwiz.gettingStarted.shown', '1'); localStorage.setItem('wavwiz.webRoom.autojoin', '0'); localStorage.setItem('wavwiz.panels', JSON.stringify({ lib: 'normal', dev: 'normal', exp: null, list: 'open', ctl: 'open' })); });
  if (process.env.APP_CSS) await ctx.route(/\/app\.css(\?|$)/, r => r.fulfill({ contentType: 'text/css', body: readFileSync(process.env.APP_CSS, 'utf8') }));
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(B + '/?fm=' + Date.now()); await p.waitForTimeout(2500); await p.evaluate(() => document.querySelectorAll('dialog[open]').forEach(d => d.close()));
  ok(`${c.name}: desktop menu bar shown`, await p.locator('.menubar').isVisible());
  for (const label of ['File', 'Library', 'Playback', 'Devices', 'Help']) {
    await p.locator('.menubar .mtop', { hasText: label }).click(); await p.waitForTimeout(250);
    const r = await p.evaluate(() => { const pn = document.querySelector('.menubar .mgroup.open > .mpanel'); if (!pn) return { open: false };
      const rows = [...pn.querySelectorAll(':scope > button, :scope > .msub > button')].filter(b => b.getClientRects().length); const bad = [];
      for (const b of rows) { const q = b.getBoundingClientRect(); for (const fx of [0.15, 0.5, 0.85]) { const e = document.elementFromPoint(q.x + q.width * fx, q.y + q.height / 2); if (!e || !pn.contains(e)) bad.push(b.textContent.trim().slice(0, 16) + '@' + fx + '=' + (e ? e.className || e.tagName : 'none')); } }
      return { open: true, rows: rows.length, bad }; });
    ok(`${c.name}: ${label} menu opens with every row clickable`, r.open && r.rows > 0 && !r.bad.length, JSON.stringify(r));
    if (OUT && (label === 'File' || label === 'Devices')) await p.screenshot({ path: `${OUT}/${c.name}-${label.toLowerCase()}-open.png` });
    await p.keyboard.press('Escape'); await p.mouse.click(5, c.h - 5); await p.waitForTimeout(150);
  }
  // t2586u: the Library / Devices expand buttons work in the desktop layout at every size
  if (!c.ua || c.ua === PLAYER) for (const [sel, cls] of [['.libpanel .pexp', 'libexpanded'], ['.devpanel .devexp', 'devexpanded']]) {
    const btn = p.locator(sel).first();
    if (!(await btn.isVisible().catch(() => false))) { ok(`${c.name}: ${sel} visible`, false); continue; }
    await btn.click(); await p.waitForTimeout(500);
    ok(`${c.name}: ${sel} expands (.desk.${cls})`, await p.evaluate(k => document.querySelector('.desk')?.classList.contains(k), cls));
    if (OUT && cls === 'libexpanded') await p.screenshot({ path: `${OUT}/${c.name}-library-expanded.png` });
    await p.keyboard.press('Escape'); await p.waitForTimeout(400);
    if (await p.evaluate(k => document.querySelector('.desk')?.classList.contains(k), cls)) { await p.locator(sel).first().click().catch(() => {}); await p.waitForTimeout(400); }
  }
  // t2590u: Settings > Appearance > Theme keeps the desktop 5-card rows (not the phone sheet's two uneven columns)
  await p.locator('.menubar .mtop', { hasText: 'File' }).click(); await p.waitForTimeout(200);
  await p.locator('.menubar .mgroup.open > .mpanel button', { hasText: 'Settings' }).first().click(); await p.waitForTimeout(900);
  await p.locator('dialog[open] button, dialog[open] [role=tab]', { hasText: /^Appearance$/ }).first().click().catch(() => {}); await p.waitForTimeout(600);
  const tg = await p.evaluate(() => { const d = document.querySelector('dialog[open]'), t = d?.querySelector('.pgrid-theme'); return t ? { cols: getComputedStyle(t).gridTemplateColumns.split(' ').length, dlg: Math.round(d.getBoundingClientRect().width), vw: innerWidth } : null; });
  ok(`${c.name}: Theme cards 5 per row in a desktop-size Settings`, tg && tg.cols === 5 && tg.dlg < tg.vw, JSON.stringify(tg));
  if (OUT) await p.screenshot({ path: `${OUT}/${c.name}-settings-theme.png` });
  await p.evaluate(() => document.querySelectorAll('dialog[open]').forEach(d => d.close())); await p.waitForTimeout(200);
  ok(`${c.name}: no page errors`, !errs.length, errs.join(' | '));
  await ctx.close();
}
await br.close(); console.log(`v080filemenu: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
