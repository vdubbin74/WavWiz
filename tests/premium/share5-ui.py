# WavWiz Premium r5 Settings › Sharing & access (share5.js): pairing code + QR, address picker, HTTPS redirect saves (restored) (local test server only).
# Usage: python3 tests/premium/share5-ui.py <base-url> <cookie-jar>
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
    get = lambda: pg.evaluate("fetch('/api/v1/settings').then(r=>r.json())")
    pg.goto(base + '/#settings'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(800)
    pg.click('[data-setg=share]'); pg.wait_for_selector('.sh5grid'); pg.wait_for_timeout(600)
    ok(pg.locator('.sh5c').count() == 4, 'basic shows 4 cards')
    pg.click('[data-sh5=code]'); pg.wait_for_timeout(700)
    d = pg.evaluate("[...document.querySelectorAll('.sh5dig span')].map(s=>s.textContent).join('')")
    ok(len(d) == 6 and d.isdigit(), 'pairing code shows 6 digits')
    ok(pg.locator('.sh5pair img').count() == 1, 'pairing QR shown')
    pg.click('[data-sh5=switch]'); pg.wait_for_timeout(300); ok(pg.locator('[data-sh5=bind]').count() >= 1, 'switch address lists adapters')
    pg.click('[data-act=adv][data-v="1"]'); pg.wait_for_selector('[data-sh5=redirect]')
    before = get().get('tls.redirect') is True
    pg.click('[data-sh5=redirect]'); pg.wait_for_timeout(700); ok((get().get('tls.redirect') is True) != before, 'HTTPS redirect switch saves')
    pg.evaluate("b=>fetch('/api/v1/settings',{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify({'tls.redirect':b})})", before)
    pg.wait_for_timeout(300); ok((get().get('tls.redirect') is True) == before, 'redirect restored')
    ok(pg.locator('.pm-soon').count() == 0, 'no coming-soon popover')
    ok(not errs, 'no page errors ' + '; '.join(errs)[:200])
    b.close()
print('FAILED %d' % len(fails) if fails else 'ALL PASS'); sys.exit(1 if fails else 0)
