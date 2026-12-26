# WavWiz Premium r5 Settings › Appearance (look5.js): theme / size / art save to localStorage pm.look and apply (local test server only).
# Usage: python3 tests/premium/look5-ui.py <base-url> <cookie-jar>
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
    look = lambda: json.loads(pg.evaluate("localStorage.getItem('pm.look')||'{}'"))
    css = lambda v: pg.evaluate("v=>getComputedStyle(document.documentElement).getPropertyValue(v).trim()", v)
    pg.goto(base + '/#settings'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(800)
    pg.click('[data-setg=look]'); pg.wait_for_selector('.l5th'); a0 = css('--accent')
    pg.locator('.l5t').nth(2).click(); pg.wait_for_timeout(300)
    ok(look().get('theme') not in (None, '') and css('--accent') != a0, 'theme tile saves and changes accent')
    ok(pg.locator('.l5t.on').count() == 1, 'one theme selected')
    pg.click('[data-l5=size][data-v=large]'); pg.wait_for_timeout(300)
    ok(look().get('size') == 'large' and pg.evaluate("document.documentElement.style.zoom") == '1.12', 'display size large applies zoom')
    # Dec 13 2026 (Trevor): no Now Playing style in the theme; an older saved look loses bar/btn/art/intensity on load
    ok(pg.locator('text=Now Playing style').count() == 0 and pg.locator('[data-l5=art],[data-l5=bar],[data-l5=btn],[data-l5r=intensity]').count() == 0, 'no Now Playing style card')
    pg.evaluate("""()=>{const L=JSON.parse(localStorage.getItem('pm.look')||'{}');Object.assign(L,{bar:'led',btn:'ring',art:'disc',intensity:90});localStorage.setItem('pm.look',JSON.stringify(L))}""")
    pg.reload(); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(800)
    lk = look(); H = pg.evaluate("[document.documentElement.dataset.npart, document.documentElement.dataset.npbar, document.documentElement.dataset.npbtn, document.documentElement.style.getPropertyValue('--np-intensity')]")
    ok(not any(k in lk for k in ('bar', 'btn', 'art', 'intensity')) and 'viz' in lk and 'eq' in lk and 'lockEq' in lk, 'stale NP keys purged, viz/eq/lockEq kept')
    ok(H[0] is None and H[1] is None and H[2] is None and H[3] == '', 'applyLook sets no npbar/npbtn/npart/--np-intensity')
    ok(css('--accent') != a0, 'look persists after reload')
    pg.click('[data-setg=look]'); pg.click('[data-act=adv][data-v="1"]'); pg.wait_for_timeout(400)
    ok(pg.locator('[data-l5=viz],[data-l5=eq],[data-l5=lockEq]').count() == 0, 'visualizer + EQ style hidden')
    hs = pg.locator('.l5cols h3').all_inner_texts(); ok(hs == ['Effects', 'Controls'], 'advanced is Effects + Controls: %s' % hs)
    bx = [pg.locator('.l5col').nth(i).bounding_box() for i in range(2)]
    ok(abs(bx[0]['y'] - bx[1]['y']) < 2 and bx[1]['x'] > bx[0]['x'] + bx[0]['width'] - 1, 'two columns side by side')
    pg.goto(base + '/#np'); pg.wait_for_timeout(900)
    ok(pg.locator('.vz,[data-act=viz]').count() == 0, 'no visualizer picker on Now Playing')
    pg.evaluate("localStorage.removeItem('pm.look')")
    ok(pg.locator('.pm-soon').count() == 0, 'no coming-soon popover')
    ok(not errs, 'no page errors ' + '; '.join(errs)[:200])
    b.close()
print('FAILED %d' % len(fails) if fails else 'ALL PASS'); sys.exit(1 if fails else 0)
