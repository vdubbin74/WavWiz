# WavWiz Premium r5 This computer › Backup (bk5.js): Back up now adds a saved backup, Restore… preview popover, Cancel (no restore run) (local test server only).
# Usage: python3 tests/premium/bk5-ui.py <base-url> <cookie-jar>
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
    lst = lambda: pg.evaluate("fetch('/api/v1/backup/list').then(r=>r.json())")
    pg.goto(base + '/#settings'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(800)
    pg.click('[data-setg=pc]'); pg.click('[data-pc5=tab][data-v=backup]'); pg.wait_for_selector('.bk5grid'); pg.wait_for_timeout(800)
    n0 = len(lst())
    pg.click('[data-bk5=now]'); pg.wait_for_timeout(1200)
    ok(len(lst()) == min(n0 + 1, 10) or len(lst()) > n0, 'Back up now saves a backup')
    ok(pg.locator('[data-bk5=restore]').count() >= 1, 'saved backup listed')
    pg.locator('[data-bk5=restore]').first.click(); pg.wait_for_selector('.bk5tbl'); pg.wait_for_timeout(300)
    ok(pg.locator('.bk5tbl tr').count() > 2, 'restore preview table shows sections')
    pg.click('.bk5pop [data-x]'); pg.wait_for_timeout(300); ok(pg.locator('.bk5tbl').count() == 0, 'Cancel closes without restoring')
    ok(pg.locator('[data-bk5=import]').count() == 1, 'Import shown on PC')
    pg.click('[data-bk5=reset]'); pg.wait_for_timeout(300); ok(pg.locator('[data-rs=look]').count() == 1, 'Reset sections popover')
    ok(pg.locator('.pm-soon').count() == 0, 'no coming-soon popover')
    ok(not errs, 'no page errors ' + '; '.join(errs)[:200])
    b.close()
print('FAILED %d' % len(fails) if fails else 'ALL PASS'); sys.exit(1 if fails else 0)
