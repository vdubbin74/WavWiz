# WavWiz Premium r5 per-type context menus (artist, album, scene, queue item, zone, backup entry) + Reset sections (local test server only).
# Usage: python3 tests/premium/ctx5-ui.py <base-url> <cookie-jar> [shot-dir]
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
    def menu(sel, want, name, route=None):
        if route: pg.mouse.click(5, 560); pg.locator('[data-go=%s]' % route).first.click(); pg.wait_for_timeout(1000)
        el = pg.locator(sel).first
        if not el.count(): ok(False, name + ': no target ' + sel); return
        el.click(button='right'); pg.wait_for_timeout(300)
        ok(pg.locator('.pm-pop [data-i]', has_text=want).count() >= 1, name + ' menu has ' + want); shot('context-menu-' + name); pg.keyboard.press('Escape'); pg.mouse.click(5, 560); pg.wait_for_timeout(150)
    pg.goto(base + '/#library'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(1000)
    menu('.agrid .al', 'Add to queue', 'album')
    pg.click('[data-pill=artists]'); pg.wait_for_timeout(800); menu('.lb5t[data-k=artist]', 'Show albums', 'artist')
    menu('.glass.sc', 'Run', 'scene', 'scenes') if True else None
    menu('.qr[data-qi]', 'Play from here', 'queue-item', 'queue')
    menu('[data-open], .zc, .room', 'Rename', 'zone-card', 'home')
    pg.locator('[data-go=settings]').first.click(); pg.wait_for_timeout(800)
    pg.click('[data-setg=pc]'); pg.click('[data-pc5=tab][data-v=backup]'); pg.wait_for_timeout(1200)
    menu('.bk5row', 'Restore', 'backup-entry')
    pg.evaluate("localStorage.setItem('wavwiz.libprefs.v1', JSON.stringify({defView:'list'}))")
    pg.click('[data-bk5=reset]'); pg.wait_for_selector('[data-rs=libview]'); pg.click('[data-rs=libview]'); pg.click('[data-rs=libview]'); pg.wait_for_timeout(300)
    ok(json.loads(pg.evaluate("localStorage.getItem('wavwiz.libprefs.v1')")).get('defView') == 'grid', 'Reset sections: Library view')
    ok(pg.locator('[data-rs]').count() == 0, 'reset popover closed')
    ok(not errs, 'no page errors ' + '; '.join(errs)[:200])
    b.close()
print('FAILED %d' % len(fails) if fails else 'ALL PASS'); sys.exit(1 if fails else 0)
