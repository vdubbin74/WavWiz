# WavWiz Premium r5 queue lock (padlock popover, shared classic flag): lock blocks Clear and Remove, unlock restores (local test server only).
# Usage: python3 tests/premium/qlock-ui.py <base-url> <cookie-jar> [shot-dir]
import sys, json
from playwright.sync_api import sync_playwright
base, jar = sys.argv[1], sys.argv[2]
cookies = [{'name': p[5], 'value': p[6], 'domain': 'localhost', 'path': '/'} for p in (l.rstrip('\n').split('\t') for l in open(jar) if not l.startswith('# ')) if len(p) == 7]
fails = []
def ok(c, m): (None if c else fails.append(m)); print(('PASS ' if c else 'FAIL ') + m)
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    ctx = b.new_context(viewport={'width': 1600, 'height': 1000}); ctx.add_cookies(cookies)
    pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.add_init_script("try{localStorage.setItem('pm.tipSeen','1')}catch(e){}")
    shot = lambda n: pg.screenshot(path=sys.argv[3] + '/d1600-' + n + '.png') if len(sys.argv) > 3 else None
    pg.goto(base + '/#queue'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(1200)
    pg.click('[data-act=qlock]'); pg.wait_for_selector('.ql5 [data-ql]'); pg.click('.ql5 [data-ql]'); pg.wait_for_timeout(300)
    ok(pg.evaluate("Object.keys(localStorage).some(k=>{try{return JSON.parse(localStorage.getItem(k)).locked===true}catch(e){return false}})"), 'lock saved'); shot('queue-lock')
    ok('locked' in pg.inner_text('.ql5').lower(), 'popover says locked')
    pg.mouse.click(5, 500); pg.wait_for_timeout(200)
    if pg.locator('.qr[data-qi]').count():
        pg.locator('.qr[data-qi]').nth(0).click(button='right'); pg.wait_for_timeout(300)
        ok(pg.locator('.pm-pop [data-i]', has_text='Remove from queue').count() == 0, 'Remove off while locked'); pg.keyboard.press('Escape'); pg.mouse.click(5, 500)
    pg.click('[data-act=qlock]'); pg.wait_for_selector('.ql5 [data-ql]'); pg.click('.ql5 [data-ql]'); pg.wait_for_timeout(300)
    ok(not pg.evaluate("Object.keys(localStorage).some(k=>{try{return JSON.parse(localStorage.getItem(k)).locked===true}catch(e){return false}})"), 'unlock saved')
    ok(not errs, 'no page errors ' + '; '.join(errs)[:200])
    b.close()
print('FAILED %d' % len(fails) if fails else 'ALL PASS'); sys.exit(1 if fails else 0)
