# WavWiz Premium r5 Library search, ⋯ tools pages and smart playlist editor popover (tools5.js) (local test server only).
# Usage: python3 tests/premium/tools5-ui.py <base-url> <cookie-jar> [shot-dir]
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
    pg.goto(base + '/#library'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(1200)
    pg.click('[data-search]'); pg.keyboard.type('Kom', delay=60); pg.wait_for_timeout(1200)
    ok(pg.locator('.pm-pop.pm-srch .pl2').count() > 0, 'search shows two-line results'); shot('library-search')
    art = pg.locator('.pm-srch [data-i]', has_text='Komiku')
    if art.count(): art.last.click(); pg.wait_for_timeout(500); ok(pg.locator('.pmh').count() == 1, 'artist result opens its albums')
    pg.mouse.click(5, 300)
    for k, lbl, n in [('rip', 'CD ripper', 'library-cd-ripper'), ('tags', 'Tag & cover fix', 'library-tag-cover-fix'), ('tidy', 'Tidy up library', 'library-tidy-up'), ('health', 'Library health', 'library-library-health')]:
        pg.click('[data-act=libtools]'); pg.wait_for_timeout(250); pg.locator('.pm-pop [data-i]', has_text=lbl).first.click(); pg.wait_for_timeout(1500)
        good = pg.evaluate("(()=>{const h=document.querySelector('#pmtool');return !!h && h.children.length>0 && h.innerText.length>10})()")
        if not good: print('  debug', pg.evaluate("(document.querySelector('#pmtool')||{}).outerHTML||'none'")[:300], errs[-1:] )
        ok(good, lbl + ' page mounts'); shot(n); pg.click('[data-t5=back]'); pg.wait_for_timeout(300)
    ok(pg.locator('#pmtool').count() == 0 and pg.locator('.agrid').count() > 0, 'back to Library')
    pg.click('[data-lib=playlists]'); pg.wait_for_timeout(400); pg.click('[data-what=smart]'); pg.wait_for_timeout(800)
    ok(pg.locator('dialog.pm-dlg-pop[open]').count() == 1, 'smart editor opens as anchored popover'); shot('smart-playlist-editor')
    bx = pg.evaluate("(()=>{const r=document.querySelector('dialog.pm-dlg-pop').getBoundingClientRect();return [r.left,r.top,r.right,r.bottom,innerWidth,innerHeight]})()")
    ok(bx[0] >= 0 and bx[2] <= bx[4] and bx[3] <= bx[5] + 1, 'popover on screen')
    pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
    print('  dialogs open:', pg.locator('dialog[open]').count())
    if pg.locator('dialog[open] .ww-close').count(): pg.locator('dialog[open] .ww-close').first.click(); pg.wait_for_timeout(300)
    pg.click('[data-lib=music]'); pg.wait_for_timeout(300); pg.click('[data-pill=folders]'); pg.wait_for_timeout(700); pg.locator('[data-lb5=folder] b').first.click(); pg.wait_for_timeout(900)
    for _ in range(4):
        if pg.locator('tr[data-lb5=track]').count(): break
        pg.locator('[data-lb5=folder] b').first.click(); pg.wait_for_timeout(900)
    row = pg.locator('tr[data-lb5=track]').nth(1); row.click(button='right'); pg.wait_for_timeout(300)
    ok(pg.locator('.pm-pop [data-i]', has_text='Edit tags').count() == 1, 'song menu has Edit tags'); shot('context-menu-song')
    pg.locator('.pm-pop [data-i]', has_text='Edit tags').click(); pg.wait_for_timeout(1500)
    ok(pg.locator('dialog.pm-dlg-pop[open]').count() == 1, 'tag editor opens as anchored popover'); shot('tag-cover-editor')
    pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
    ok(not errs, 'no page errors ' + '; '.join(errs)[:200])
    b.close()
print('FAILED %d' % len(fails) if fails else 'ALL PASS'); sys.exit(1 if fails else 0)
