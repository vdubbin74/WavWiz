"""Dec 14 2026 (Trevor, phone A-Z rail): the rail must fit between the top of the list (or the safe top while scrolled) and the top of the
mini player / bottom nav, with all 27 entries visible and spread evenly; and the Dock-style fisheye scales the letter under the finger most,
with neighbours falling off smoothly. Desktop hover gets the same fisheye. Usage: abc-rail-fit.py [base]"""
import sys
sys.path.insert(0, '/tmp/rv')
from common import *
from playwright.sync_api import sync_playwright
base = sys.argv[1] if len(sys.argv) > 1 else B
fails = []
def ok(c, w):
    print(('OK  ' if c else 'FAIL') + ' ' + w)
    if not c: fails.append(w)
M = """(()=>{const r=document.querySelector('.abc'); if(!r) return null; const sp=[...r.querySelectorAll('span')].map(s=>s.getBoundingClientRect());
let lim=innerHeight; for (const sel of ['.scr > .mp','.scr > .tabs']) { const e=document.querySelector(sel); if (e && e.offsetHeight) lim=Math.min(lim, e.getBoundingClientRect().top); }
const gaps=sp.slice(1).map((b,i)=>b.top-sp[i].top);
return {n:sp.length, first:Math.round(sp[0].top), last:Math.round(sp[sp.length-1].bottom), lim:Math.round(lim), even: Math.max(...gaps)-Math.min(...gaps) < 2, inView: sp.every(b=>b.top>=0 && b.bottom<=innerHeight && b.height>0), pgScroll: document.querySelector('div.pg')?.scrollTop}})()"""
T = "[...document.querySelectorAll('.abc span')].map(e=>{const m=/scale\\(([\\d.]+)\\)/.exec(e.style.transform); return m?+m[1]:1})"
with sync_playwright() as p:
    br = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    for h in (1024, 844, 667):
        ph = phone(br); ph.set_viewport_size({'width': 390, 'height': h}); errs = []; ph.on('pageerror', lambda e: errs.append(str(e)))
        ph.goto(base + '/'); ph.wait_for_selector('html.pm'); ph.wait_for_timeout(1500)
        ph.locator('[data-go=library]').locator('visible=true').first.tap(); ph.wait_for_timeout(2500)
        m = ph.evaluate(M); print(h, 'top', m)
        ok(m and m['n'] == 27 and m['inView'] and m['last'] <= m['lim'] and m['even'], f'phone {h}: at top all 27 letters fit above the mini player, spread evenly')
        ph.evaluate("document.querySelector('div.pg').scrollTop=99999"); ph.wait_for_timeout(700)
        m = ph.evaluate(M); print(h, 'scrolled', m)
        ok(m and m['inView'] and m['last'] <= m['lim'] and m['even'] and m['first'] < 200, f'phone {h}: scrolled, rail starts near the safe top and ends above the mini player')
        ph.evaluate("document.querySelector('div.pg').scrollTop=0"); ph.wait_for_timeout(500)
        b = ph.locator('.abc [data-abc=M]').bounding_box(); x = b['x'] + b['width'] / 2; y = b['y'] + b['height'] / 2
        cdp = ph.context.new_cdp_session(ph)
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x, 'y': y}]}); ph.wait_for_timeout(250)
        sc = ph.evaluate(T); i = max(range(len(sc)), key=lambda k: sc[k]); print(h, 'scales', [round(v, 2) for v in sc])
        ok(sc[i] > 1.6 and sc[i-1] > 1.1 and sc[i-1] < sc[i] and sc[i-2] > 1.0 and sc[i-2] <= sc[i-1] and abs(sc[0] - 1) < 0.01, f'phone {h}: fisheye peaks at the finger and falls off smoothly over neighbours')
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []}); ph.wait_for_timeout(250)
        ok(all(abs(v - 1) < 0.01 for v in ph.evaluate(T)), f'phone {h}: fisheye clears on release')
        ok(not errs, f'phone {h}: no page errors {errs[:2]}')
        ph.context.close()
    d = desktop(br); d.goto(base + '/'); d.wait_for_selector('html.pm'); d.wait_for_timeout(1500)
    d.locator('[data-go=library]').locator('visible=true').first.click(); d.wait_for_timeout(2500)
    b = d.locator('.abc [data-abc=M]').bounding_box(); d.mouse.move(b['x'] + b['width'] / 2, b['y'] + b['height'] / 2); d.wait_for_timeout(250)
    sc = d.evaluate(T); print('desktop hover', [round(v, 2) for v in sc])
    ok(max(sc) > 1.6 and sum(1 for v in sc if v > 1.01) >= 5, 'desktop: hover fisheye')
    d.mouse.move(600, 400); d.wait_for_timeout(250)
    ok(all(abs(v - 1) < 0.01 for v in d.evaluate(T)), 'desktop: fisheye clears when the mouse leaves')
    br.close()
print('RESULT', 'PASS' if not fails else 'FAIL ' + '; '.join(fails))
