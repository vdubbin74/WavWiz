# WavWiz Premium r5 Settings › Music › Library view card (mus5.js): saves classic wavwiz.libprefs.v1 + playlist-ask keys (local test server only).
# Usage: python3 tests/premium/libview-ui.py <base-url> <cookie-jar> [shot-dir]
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
    lp = lambda: json.loads(pg.evaluate("localStorage.getItem('wavwiz.libprefs.v1')||'{}'"))
    pg.goto(base + '/#settings'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(800)
    pg.click('[data-setg=music]'); pg.wait_for_selector('.m5lvc'); pg.wait_for_timeout(500)
    pg.click('[data-m5=lv][data-k=defView][data-v=list]'); pg.wait_for_timeout(200); ok(lp().get('defView') == 'list', 'default view List saves')
    pg.click('[data-m5=lv][data-k=tileSize][data-v=medium]'); pg.wait_for_timeout(200); ok(lp().get('tileSize') == 'medium', 'tile size saves')
    pg.click('[data-m5=lv][data-k=defSort][data-v=year]'); pg.wait_for_timeout(200); ok(lp().get('defSort') == 'year' and lp().get('sort', {}).get('albums') == 'year', 'default sort saves')
    pg.click('[data-m5=lv][data-k=remember]'); pg.wait_for_timeout(200); ok(lp().get('remember') is False, 'remember switch saves')
    pg.click('[data-m5=lv][data-k=plask]'); pg.wait_for_timeout(200); ok(pg.evaluate("Object.keys(localStorage).some(k=>/ask/i.test(k)&&localStorage.getItem(k)==='0')"), 'playlist ask switch saves')
    if len(sys.argv) > 3: pg.locator('.m5lvc').screenshot(path=sys.argv[3] + '/d1600-settings-music-libview.png')
    pg.click('[data-m5=lv][data-k=plask]'); pg.click('[data-m5=lv][data-k=reset]'); pg.wait_for_timeout(200)
    ok(lp().get('defView') == 'grid' and lp().get('tileSize') == 'large' and lp().get('remember') is True, 'reset to defaults')
    ok(not errs, 'no page errors ' + '; '.join(errs)[:200])
    b.close()
print('FAILED %d' % len(fails) if fails else 'ALL PASS'); sys.exit(1 if fails else 0)
