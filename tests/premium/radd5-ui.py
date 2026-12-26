# WavWiz Premium r5 Radio › Add station / Add podcast popover (radd5.js): hint, add a station (then deleted) (local test server only).
# Usage: python3 tests/premium/radd5-ui.py <base-url> <cookie-jar> [shot-dir]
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
    radio = lambda: pg.evaluate("fetch('/api/v1/radio').then(r=>r.json())")
    pg.goto(base + '/#library'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(1000)
    pg.click('[data-lib=radio]'); pg.wait_for_timeout(500)
    pg.click('[data-what=podcastadd]'); pg.wait_for_selector('.rad5 [data-u]'); pg.fill('.rad5 [data-u]', 'https://feeds.example.com/show/feed.xml'); pg.wait_for_timeout(200)
    ok('podcast feed' in pg.inner_text('.rad5h'), 'podcast hint'); shot('radio-add-podcast'); pg.click('.pm-pn-x'); pg.wait_for_timeout(300)
    n0 = len(radio())
    pg.click('[data-what=radioadd]'); pg.wait_for_selector('.rad5 [data-u]'); pg.fill('.rad5 [data-u]', 'https://stream.lanternfm.example/live'); pg.wait_for_timeout(200)
    ok('looks like a stream' in pg.inner_text('.rad5h'), 'stream hint'); shot('radio-add-station')
    pg.fill('.rad5 [data-n]', 'Lantern Test FM'); pg.click('.rad5 [data-add]'); pg.wait_for_timeout(1000)
    rs = radio(); added = [x for x in rs if x.get('name') == 'Lantern Test FM']
    ok(len(rs) == n0 + 1 and added, 'station added'); ok(pg.locator('.rad5').count() == 0, 'popover closes')
    for x in added: pg.evaluate("id=>fetch('/api/v1/radio/'+id,{method:'DELETE'})", x['id'])
    pg.wait_for_timeout(400); ok(len(radio()) == n0, 'test station removed')
    ok(not errs, 'no page errors ' + '; '.join(errs)[:200])
    b.close()
print('FAILED %d' % len(fails) if fails else 'ALL PASS'); sys.exit(1 if fails else 0)
