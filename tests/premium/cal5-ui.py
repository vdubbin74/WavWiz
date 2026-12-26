# WavWiz Premium r5: Calibrate / Check with phone / By ear / Delay defaults open as Premium panels (never "Coming in the next build").
# Usage: python3 tests/premium/cal5-ui.py <base-url> <cookie-jar>   (local test server only)
import sys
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
    pg.goto(base + '/#home'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(1200)
    pg.click('[data-act="openzone"]'); pg.wait_for_timeout(500); pg.locator('.sh .spp > div').nth(1).click(); pg.wait_for_timeout(600); pg.click('[data-z5=tab][data-v=timing]'); pg.wait_for_timeout(400)
    for k, title in [('cal', 'Calibrate speakers'), ('calphone', 'Check with phone'), ('calear', 'Line up by ear'), ('defaults', 'Delay defaults')]:
        pg.click('[data-z5=%s]' % k); pg.wait_for_timeout(900)
        ok(pg.locator('.pm-pop.cal5 .pm-pn-h b').first.text_content().startswith(title) if pg.locator('.pm-pop.cal5').count() else False, k + ' opens ' + title)
        ok(pg.locator('.pm-soon').count() == 0, k + ' does not open the coming-soon popover')
        if k == 'defaults':
            pg.fill('.cal5 input[data-k="bt.defaultLatencyMs"]', '210'); pg.click('.cal5 [data-c5=save]'); pg.wait_for_timeout(800)
            v = pg.evaluate("fetch('/api/v1/settings').then(r=>r.json()).then(s=>s['bt.defaultLatencyMs'])")
            ok(v == 210, 'delay defaults saved (bt = %s)' % v)
            pg.evaluate("fetch('/api/v1/settings',{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify({'bt.defaultLatencyMs':200})})")
        pg.evaluate("document.querySelectorAll('.pm-pop.cal5').forEach(p=>p.remove())"); pg.wait_for_timeout(300)
    ok(not errs, 'no page errors ' + '; '.join(errs)[:200])
    b.close()
print('FAILED %d' % len(fails) if fails else 'ALL PASS'); sys.exit(1 if fails else 0)
