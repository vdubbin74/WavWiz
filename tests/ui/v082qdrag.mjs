// 0.8.2: desktop Queue drag-reorder in a real browser at 80 / 100 / 200 / 300 % Display size, scrolled down a long queue (mock data, no server needed).
// The page is a tiny harness that mounts listTable() with 161 fake tracks; wwwroot is served through route(); /api/* answers {} and records POSTs.
// Run: node tests/ui/v082qdrag.mjs   (CHROME=/path/to/chrome to use a system browser; SHOTS=dir to save screenshots)
import { chromium } from 'playwright';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { extname, join } from 'node:path';
const W = new URL('../../src/WavWiz.Server/wwwroot/', import.meta.url).pathname, B = 'http://wavwiz.test';
const SHOTS = process.env.SHOTS; if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const MIMES = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.png': 'image/png', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const HARNESS = `<!doctype html><html><head><meta charset=utf-8><link rel=stylesheet href=/app.css></head><body>
<div id=app><div class=desk style="display:flex;flex-direction:column;height:100vh"><section id=host style="flex:1;min-height:0;display:flex;flex-direction:column"></section></div></div><div id=toasts></div>
<script type=module>
import { applyTheme, PRESETS } from '/js/theme.js';
applyTheme({ ...PRESETS.violet, preset: 'violet' }); document.documentElement.style.setProperty('--z', new URLSearchParams(location.search).get('z') || '1');
const { listTable } = await import('/js/listtable.js');
const T = [['Heliosphan', 291], ['Xtal', 291], ['Tha', 540], ['Pulsewidth', 237]];
const queue = Array.from({ length: 161 }, (_, i) => ({ id: i + 1, kind: 'track', title: T[i % 4][0] + ' ' + (i + 1), artist: 'Aphex Twin', album: 'Selected Ambient Works 85-92', durationMs: (T[i % 4][1] + i) * 1000, trackNo: i % 12 + 1, year: 1992, genre: 'Ambient', source: 'local' }));
const S = { auth: { role: 'admin' }, queue, now: { index: 17, state: 'playing', nextIndex: 18 } };
const lt = listTable(S, { act: async () => {}, refreshAll: () => lt.draw(), listStep() {}, toggleList() {} });
document.getElementById('host').append(lt.el); lt.draw(); lt.relayout?.(); document.documentElement.dataset.ready = '1';
</script></body></html>`;
let fail = 0; const ok = (n, c, d = '') => { if (!c) fail++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c ? '' : '  ' + JSON.stringify(d))); };
const br = await chromium.launch({ executablePath: process.env.CHROME || undefined });
const VIS = () => { const w = document.querySelector('.qwrap').getBoundingClientRect(), h = document.querySelector('.qtable th').getBoundingClientRect();
  return [...document.querySelectorAll('.qtable tbody tr')].filter(t => { const b = t.getBoundingClientRect(); return b.top >= h.bottom + 2 && b.bottom <= w.bottom - 2; }).map(t => { const b = t.getBoundingClientRect(); return { i: +t.dataset.i, top: b.top, bot: b.bottom, left: b.left }; }); };
const gapAt = (v, y) => { for (const r of v) if (y < (r.top + r.bot) / 2) return r.top; return v.at(-1).bot; };
const LINE = () => { const l = document.querySelector('.qdrop-line'); if (!l) return null; const b = l.getBoundingClientRect(); return { c: b.top + b.height / 2, hidden: l.hidden, label: l.dataset.label, noop: l.classList.contains('noop') }; };
const CLEAN = () => !!document.querySelector('.qdrag-ghost,.qdrop-line') || document.body.classList.contains('qrow-dragging') || document.querySelectorAll('tr.qdrag-src').length > 0;
for (const z of [0.8, 1, 2, 3]) {
  const ctx = await br.newContext({ viewport: { width: 1600, height: 900 } }), posts = [];
  await ctx.route('**/*', async r => {
    const u = new URL(r.request().url()); if (u.origin !== B) return r.abort();
    if (u.pathname === '/__h.html') return r.fulfill({ body: HARNESS, contentType: 'text/html' });
    if (u.pathname.startsWith('/api/')) { if (r.request().method() === 'POST') posts.push(u.pathname.replace('/api/v1', '') + ' ' + (r.request().postData() || '')); return r.fulfill({ body: '{}', contentType: 'application/json' }); }
    const f = join(W, u.pathname); if (!existsSync(f)) return r.fulfill({ status: 404, body: '' });
    return r.fulfill({ body: readFileSync(f), contentType: MIMES[extname(f)] || 'application/octet-stream' });
  });
  const p = await ctx.newPage(); await p.goto(`${B}/__h.html?z=${z}`); await p.waitForSelector('html[data-ready]'); await p.waitForTimeout(400);
  await p.evaluate(() => { document.querySelector('.qwrap').scrollTop = 1500; }); await p.waitForTimeout(250);
  const t = `z${z}`, TI = z < 2 ? 6 : 3;
  let v = await p.evaluate(VIS), a = v[1], b = v[TI]; const x = a.left + 150, y0 = (a.top + a.bot) / 2 + 3, y1 = (b.top + b.bot) / 2 + 5;
  await p.mouse.move(x, y0); await p.mouse.down(); await p.mouse.move(x, y0 + 3, { steps: 2 });
  ok(`${t} 3 px press is not a drag`, !(await p.evaluate(CLEAN))); await p.mouse.up(); await p.waitForTimeout(250);
  posts.length = 0; v = await p.evaluate(VIS); a = v[1]; b = v[TI];
  await p.mouse.move(x, y0); await p.mouse.down(); await p.mouse.move(x, y0 + 10 * z, { steps: 3 }); await p.mouse.move(x, y1, { steps: 10 }); await p.waitForTimeout(200);
  const li = await p.evaluate(LINE), gh = await p.evaluate(() => { const r = document.querySelector('.qdrag-ghost').getBoundingClientRect(); return [r.left, r.top]; });
  ok(`${t} drop line is at the gap under the pointer`, Math.abs(li.c - gapAt(v, y1)) <= 1.5, [li, gapAt(v, y1)]);
  ok(`${t} label = where the song lands`, li.label === `Move here: #${b.i + 1}`, li.label);
  ok(`${t} floating row keeps the grab offset`, Math.abs(gh[1] - (y1 - (y0 - a.top))) <= 1.5 && Math.abs(gh[0] - (x - 150)) <= 1.5, [gh, y1, y0, a]);
  ok(`${t} no other row highlighted, one source row, no legacy line`, await p.evaluate(() => [...document.querySelectorAll('.qtable tbody tr')].filter(r => !r.classList.contains('qdrag-src') && getComputedStyle(r.cells[1]).backgroundColor !== 'rgba(0, 0, 0, 0)').length === 0 && document.querySelectorAll('tr.qdrag-src').length === 1 && [...document.querySelectorAll('.qins')].every(e => e.hidden)));
  if (SHOTS) await p.screenshot({ path: join(SHOTS, `qdrag-${t}.png`) });
  await p.mouse.up(); await p.waitForTimeout(400);
  const mv = posts.filter(s => s.startsWith('/queue/move'));
  ok(`${t} drop = ONE server move ${a.i} -> ${b.i}`, mv.length === 1 && JSON.parse(mv[0].split(' ').slice(1).join(' ')).from === a.i && JSON.parse(mv[0].split(' ').slice(1).join(' ')).to === b.i, mv);
  ok(`${t} cleaned up`, !(await p.evaluate(CLEAN)));
  posts.length = 0; await p.mouse.move(x, y0); await p.mouse.down(); await p.mouse.move(x, y0 + 10 * z, { steps: 3 }); await p.mouse.move(x, y1, { steps: 6 }); await p.keyboard.press('Escape'); await p.waitForTimeout(100);
  ok(`${t} Esc cancels`, !(await p.evaluate(CLEAN))); await p.mouse.up(); await p.waitForTimeout(250); ok(`${t} Esc: nothing moved`, !posts.some(s => s.startsWith('/queue/move')), posts);
  await p.mouse.move(x, y0); await p.mouse.down(); await p.mouse.move(x, y0 + 10 * z, { steps: 3 }); await p.mouse.move(x, 2, { steps: 6 }); await p.waitForTimeout(100); await p.mouse.up(); await p.waitForTimeout(250);
  ok(`${t} letting go outside the queue cancels`, !posts.some(s => s.startsWith('/queue/move')), posts);
  // auto-scroll: 48 px zone, <= 20 px a frame
  const wr = await p.evaluate(() => { const r = document.querySelector('.qwrap').getBoundingClientRect(); return { bottom: r.bottom }; }), sc = () => p.evaluate(() => document.querySelector('.qwrap').scrollTop);
  v = await p.evaluate(VIS); a = v[3]; const st0 = await sc();
  await p.mouse.move(x, (a.top + a.bot) / 2); await p.mouse.down(); await p.mouse.move(x, (a.top + a.bot) / 2 + 10 * z, { steps: 3 }); await p.mouse.move(x, wr.bottom - 60 * z, { steps: 4 }); await p.waitForTimeout(300);
  const st1 = await sc(); ok(`${t} no auto-scroll 60 px from the edge`, Math.abs(st1 - st0) <= 1, [st0, st1]);
  await p.mouse.move(x, wr.bottom - 6 * z, { steps: 4 }); const t0 = Date.now(); await p.waitForTimeout(500); const st2 = await sc(), rate = (st2 - st1) / ((Date.now() - t0) / 1000 * 60);
  ok(`${t} auto-scroll near the edge, <= 20 px a frame`, st2 > st1 && rate <= 20.5, [st1, st2, rate]);
  await p.mouse.move(x, wr.bottom / 2, { steps: 4 }); await p.waitForTimeout(150); v = await p.evaluate(VIS); const l2 = await p.evaluate(LINE);
  ok(`${t} after auto-scrolling the line is at the real gap`, l2 && Math.abs(l2.c - gapAt(v, wr.bottom / 2)) <= 1.5, [l2, gapAt(v, wr.bottom / 2)]);
  await p.keyboard.press('Escape'); await p.mouse.up(); await ctx.close();
}
await br.close(); console.log(fail ? `${fail} FAILED` : 'all ok'); process.exit(fail ? 1 : 0);
