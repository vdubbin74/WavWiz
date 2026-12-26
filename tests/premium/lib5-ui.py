# WavWiz Premium r5 Library › Music pills (lib5.js): every pill renders from its API, Tiles/List switch, sort menu, artist drill-down (local test server only).
# Usage: python3 tests/premium/lib5-ui.py <base-url> <cookie-jar> [shot-dir]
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
    pg.add_init_script("try{localStorage.removeItem('wavwiz.libprefs.v1')}catch(e){}")
    pg.goto(base + '/#library'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(1200)
    ok(pg.locator('.agrid .al').count() > 0, 'albums grid')
    pg.click('[data-lb5=view][data-v=list]'); pg.wait_for_timeout(300); ok(pg.locator('.lb5tbl .lb5r').count() > 0, 'albums list view'); shot('library-list-view')
    pg.click('[data-lb5=sort]'); pg.wait_for_timeout(300); ok(pg.locator('text=Recently added').count() >= 1, 'sort menu opens'); pg.keyboard.press('Escape'); pg.mouse.click(5, 5)
    pg.click('[data-lb5=view][data-v=grid]'); pg.wait_for_timeout(200)
    for p, n, sel in [('artists', 'library-artists', '.lb5g.rd .lb5t'), ('genres', 'library-genres', '.lb5t'), ('years', 'library-years', '.lb5t'), ('recent', 'library-recently-added', '.al'), ('folders', 'library-folders', '[data-lb5=folder]'), ('fav', 'library-favorites', '.empty, .al, .lb5r')]:
        pg.click('[data-pill=%s]' % p); pg.wait_for_timeout(900); ok(pg.locator(sel).count() > 0, p + ' pill renders'); shot(n)
    pg.click('[data-pill=artists]'); pg.wait_for_timeout(600); pg.locator('.lb5t b').first.click(); pg.wait_for_timeout(400)
    ok(pg.locator('.pmh').count() == 1 and pg.locator('.al').count() > 0, 'artist opens its albums')
    pg.click('[data-lb5=back]'); pg.wait_for_timeout(300); ok(pg.locator('.lb5g.rd').count() == 1, 'back to artists')
    pg.click('[data-pill=folders]'); pg.wait_for_timeout(600); pg.locator('[data-lb5=folder] b').first.click(); pg.wait_for_timeout(900)
    ok(pg.locator('[data-lb5=up]').count() == 1, 'folder opens with Up')
    ok(pg.locator('.pm-soon').count() == 0 and pg.locator('text=opens in the full library browser').count() == 0, 'no coming-soon / classic fallback')
    ok(not errs, 'no page errors ' + '; '.join(errs)[:200])
    b.close()
print('FAILED %d' % len(fails) if fails else 'ALL PASS'); sys.exit(1 if fails else 0)
