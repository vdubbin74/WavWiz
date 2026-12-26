"""Dec 14 2026 (Trevor, iPhone Home Screen app): "Have no way of getting out of these menus. This tray style should also slide up and down."
Root cause: the long-press touchend handler kept cancelling every later tap (lpOpened never cleared), so nothing on the stacked speaker sheet reacted.
iPhone emulation: open a zone sheet, long-press a speaker (speaker sheet stacked on the zone sheet). Checks: taps work again, the sheet slid up, a strip of
backdrop stays visible, backdrop tap closes only the speaker sheet, swipe down on the grip closes it, a short drag springs back, Back closes the top sheet,
the zone sheet closes by swipe / X, and on desktop the speaker menu is still a popover. Usage: sheet-dismiss.py [base] [cookiejar] [shotdir]"""
import sys, os
from playwright.sync_api import sync_playwright
base = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:47900'
jar = sys.argv[2] if len(sys.argv) > 2 else '/workspace/programmer/wavwiz-premium-testdata/cj.txt'
shots = sys.argv[3] if len(sys.argv) > 3 else '/workspace/programmer/wavwiz-premium-shots/sheet-dismiss'
os.makedirs(shots, exist_ok=True)
cookies = [{'name': p[5], 'value': p[6], 'domain': 'localhost', 'path': '/'} for p in (l.rstrip('\n').split('\t') for l in open(jar) if not l.startswith('# ')) if len(p) == 7]
UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
fails = []; errs = []
def ok(c, w):
    print(('OK  ' if c else 'FAIL') + ' ' + w)
    if not c: fails.append(w.split(':')[0])
def shot(pg, name): pg.screenshot(path='%s/%s.jpg' % (shots, name), type='jpeg', quality=60)
def swipe(cdp, x, y, dy, steps=12):
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x, 'y': y}]})
    for i in range(1, steps + 1):
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': x, 'y': y + dy * i / steps}]})
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
def lp(cdp, pg, loc):
    loc.scroll_into_view_if_needed()
    bb = loc.bounding_box(); x = bb['x'] + bb['width'] / 2; y = bb['y'] + bb['height'] / 2
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x, 'y': y}]}); pg.wait_for_timeout(800)
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []}); pg.wait_for_timeout(1000)
sheets = lambda pg: pg.locator('.pm-sheet:not(.pm-gone)').count()
zones = lambda pg: pg.locator('.zsheet:not(.pm-gone)').count()
def grip(pg, sel):
    b = pg.locator(sel).first.bounding_box(); return b['x'] + b['width'] / 2, b['y'] + min(8, b['height'] / 2)
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    c = b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, user_agent=UA, device_scale_factor=2); c.add_cookies(cookies); pg = c.new_page()
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.add_init_script("try{localStorage.setItem('pm.tipSeen','1')}catch(e){}")
    cdp = c.new_cdp_session(pg)
    pg.goto(base + '/'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(1500)
    pg.locator('.zc[data-act=openzone]').first.tap(); pg.wait_for_timeout(1000)
    ok(zones(pg) == 1, 'zone sheet opens')
    # slide-up: right after the long-press the sheet card starts below its final place
    sp = pg.locator('.spp [data-dev]').first; sp.scroll_into_view_if_needed(); bb = sp.bounding_box()
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': bb['x'] + bb['width'] / 2, 'y': bb['y'] + bb['height'] / 2}]}); pg.wait_for_timeout(560)
    t0 = pg.evaluate("()=>{const c=document.querySelector('.pm-sheet-c');return c?getComputedStyle(c).transform:'none'}")
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []}); pg.wait_for_timeout(150)
    t1 = pg.evaluate("()=>{const c=document.querySelector('.pm-sheet-c');return c?getComputedStyle(c).transform:'none'}")
    pg.wait_for_timeout(800)
    t2 = pg.evaluate("()=>{const c=document.querySelector('.pm-sheet-c');return c?getComputedStyle(c).transform:'none'}")
    ok(sheets(pg) == 1 and zones(pg) == 1, 'long-press opens the speaker sheet stacked on the zone sheet')
    ok(t0 != t2 or t1 != t2, 'speaker sheet slides up on open (%s -> %s -> %s)' % (t0, t1, t2))
    top = pg.evaluate("document.querySelector('.pm-sheet-c').getBoundingClientRect().top")
    ok(top >= 56, 'a tappable backdrop strip stays above the sheet (top %d px)' % top)
    shot(pg, '01-speaker-sheet-stacked')
    # taps work after the long-press: a menu row
    pg.locator('.pm-sheet [data-i]').filter(has_text='Timing').first.tap(); pg.wait_for_timeout(900)
    ok(sheets(pg) == 0 and pg.locator('text=Timing & sync').count() > 0, 'after the long-press, tapping a menu row works (Timing & sync opens)')
    pg.go_back(); pg.wait_for_timeout(300)
    pg.goto(base + '/'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(1500)
    pg.locator('.zc[data-act=openzone]').first.tap(); pg.wait_for_timeout(1000)
    # backdrop tap closes only the top sheet
    lp(cdp, pg, pg.locator('.spp [data-dev]').first)
    pg.touchscreen.tap(195, 20); pg.wait_for_timeout(700)
    ok(sheets(pg) == 0 and zones(pg) == 1, 'backdrop tap closes the speaker sheet and leaves the zone sheet open')
    # short drag springs back
    lp(cdp, pg, pg.locator('.spp [data-dev]').first)
    x, y = grip(pg, '.pm-sheet .pm-sheet-grip')
    swipe(cdp, x, y, 60); pg.wait_for_timeout(700)
    ok(sheets(pg) == 1 and pg.evaluate("document.querySelector('.pm-sheet-c').style.transform") in ('', 'none'), 'short drag down springs back (sheet stays)')
    # swipe down closes only the top sheet, sliding down
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x, 'y': y}]})
    for i in range(1, 13): cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': x, 'y': y + 9 * i}]})
    shot(pg, '02-speaker-sheet-drag-follows-finger')
    for i in range(13, 36): cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': x, 'y': y + 9 * i}]})
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []}); pg.wait_for_timeout(90)
    closing = pg.evaluate("()=>{const s=document.querySelector('.pm-sheet');return s?s.className+' '+s.querySelector('.pm-sheet-c').style.transform:'removed'}")
    pg.wait_for_timeout(700)
    ok('105%' in closing, 'swipe down slides the sheet down before it closes (%s)' % closing)
    ok(sheets(pg) == 0 and zones(pg) == 1, 'swipe down on the grip closes the speaker sheet, zone sheet stays')
    shot(pg, '03-after-swipe-zone-sheet-stays')
    # swipe down starting on the sheet content (content at top) also dismisses
    lp(cdp, pg, pg.locator('.spp [data-dev]').first)
    swipe(cdp, 195, 520, 330); pg.wait_for_timeout(800)
    ok(sheets(pg) == 0 and zones(pg) == 1, 'swipe down on the sheet content (scrolled to top) closes it')
    # Back closes the top sheet only
    lp(cdp, pg, pg.locator('.spp [data-dev]').first)
    pg.go_back(); pg.wait_for_timeout(800)
    ok(sheets(pg) == 0 and zones(pg) == 1 and pg.url.startswith(base), 'Back closes only the speaker sheet')
    pg.go_back(); pg.wait_for_timeout(800)
    ok(zones(pg) == 0 and pg.url.startswith(base), 'Back again closes the zone sheet and stays in the app')
    # zone sheet: swipe down on the grab, X, strip tap
    pg.locator('.zc[data-act=openzone]').first.tap(); pg.wait_for_timeout(900)
    x, y = grip(pg, '.zsheet .grab'); swipe(cdp, x, y, 320); pg.wait_for_timeout(800)
    ok(zones(pg) == 0, 'zone sheet: swipe down on the grab closes it')
    pg.locator('.zc[data-act=openzone]').first.tap(); pg.wait_for_timeout(900)
    pg.touchscreen.tap(195, 5); pg.wait_for_timeout(800)
    ok(zones(pg) == 0, 'zone sheet: tapping the strip above it closes it')
    pg.locator('.zc[data-act=openzone]').first.tap(); pg.wait_for_timeout(900)
    pg.locator('.zsheet .x[data-act=closezone]').first.tap(); pg.wait_for_timeout(800)
    ok(zones(pg) == 0, 'zone sheet: X closes it')
    # Library ... menu (popover) and a settings sheet on the phone still open and close
    pg.locator('[data-go=library]').first.tap(); pg.wait_for_timeout(900)
    if pg.locator('.libtools5').count():
        pg.locator('.libtools5').first.tap(); pg.wait_for_timeout(600)
        n = pg.locator('.pm-pop, .pm-sheet').count()
        pg.touchscreen.tap(10, 400) if n else None; pg.keyboard.press('Escape'); pg.wait_for_timeout(500)
        print('     library ... menu opened:', n)
    pg.screenshot(path=shots + '/04-library.jpg', type='jpeg', quality=60)
    c.close()
    # desktop: right-click speaker menu is still a popover, no sheet
    c = b.new_context(viewport={'width': 1280, 'height': 720}); c.add_cookies(cookies); pg = c.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.add_init_script("try{localStorage.setItem('pm.tipSeen','1')}catch(e){}")
    pg.goto(base + '/'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(1500)
    pg.locator('[data-go=zones]').first.click(); pg.wait_for_timeout(1000)
    pg.locator('.rm .spk[data-dev]').first.click(button='right'); pg.wait_for_timeout(500)
    ok(pg.locator('.pm-pop:not(.pm-sheet-c)').count() >= 1 and pg.locator('.pm-sheet').count() == 0, 'desktop: speaker menu is still a popover')
    pg.keyboard.press('Escape'); pg.mouse.click(5, 700); pg.wait_for_timeout(300)
    c.close(); b.close()

# ---- Dec 14 2026 (Trevor, iPhone: "Another menu that won't close"): every phone long-press / ••• sheet closes by backdrop tap, swipe down and Back,
# and taps work after the long-press. Songs, albums, artists, playlists, radio stations, queue rows, search-result rows, Library ••• , speakers.
def swipe_down(cdp, pg):
    g = pg.locator('.pm-sheet:not(.pm-gone) .pm-sheet-grip').first.bounding_box(); x = g['x'] + g['width'] / 2; y = g['y'] + g['height'] / 2
    swipe(cdp, x, y, 330); pg.wait_for_timeout(900)
def sheet_cycle(pg, cdp, label, open_it):
    res = {}
    for how in ('backdrop', 'swipe', 'back'):
        open_it(); pg.wait_for_timeout(300)
        n = sheets(pg)
        if n == 0: ok(False, label + ': long-press opens a sheet'); return
        if how == 'backdrop': pg.touchscreen.tap(195, 18)
        elif how == 'swipe': swipe_down(cdp, pg)
        else: pg.go_back()
        pg.wait_for_timeout(900)
        ok(sheets(pg) == 0 and pg.url.startswith(base), label + ': closes by ' + how + ' (%d left)' % sheets(pg))
        if sheets(pg): pg.evaluate("document.querySelectorAll('.pm-sheet').forEach(s=>s.remove())"); pg.wait_for_timeout(400)
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    c = b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, user_agent=UA); c.add_cookies(cookies); pg = c.new_page()
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.add_init_script("try{localStorage.setItem('pm.tipSeen','1')}catch(e){}")
    cdp = c.new_cdp_session(pg)
    made_pl = None
    import json as _j, urllib.request as _u
    def api(method, path, body=None):
        req = _u.Request(base + '/api/v1' + path, method=method, data=_j.dumps(body).encode() if body is not None else None, headers={'Cookie': '; '.join(k['name'] + '=' + k['value'] for k in cookies), 'Origin': base, 'Content-Type': 'application/json'})
        raw = _u.urlopen(req).read(); return _j.loads(raw) if raw else None
    if not api('GET', '/playlists'):
        made_pl = api('POST', '/playlists', {'name': 'SheetTest PL', 'trackIds': [1, 2]})
    def lib(tab=None, pill=None):
        pg.goto(base + '/'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(1300)
        pg.locator('[data-go=library]').first.tap(); pg.wait_for_timeout(900)
        if tab: pg.locator('[data-lib=%s]' % tab).first.tap(); pg.wait_for_timeout(900)
        if pill: pg.locator('.pills [data-pill=%s]' % pill).first.tap(); pg.wait_for_timeout(900)
    def lp_first(sel):
        return lambda: lp(cdp, pg, pg.locator(sel).first)
    lib()
    sheet_cycle(pg, cdp, 'album tile', lp_first('.agrid .al[data-album]'))
    lib(pill='artists')
    sheet_cycle(pg, cdp, 'artist tile', lp_first('.pg [data-lb5=open]'))
    lib(pill='folders')
    if pg.locator('.pg [data-lb5=folder]').count(): sheet_cycle(pg, cdp, 'folder row', lp_first('.pg [data-lb5=folder]'))
    else: print('     no folders to long-press')
    lib()
    pg.locator('input[data-search]').first.tap(); pg.keyboard.type('komiku', delay=40); pg.wait_for_timeout(3000)
    ok(pg.locator('.srqrow').count() > 0 and pg.locator('.srqt').count() == 0, 'search Songs list on the phone uses two-line rows, not the desktop table (%d rows, %d tables)' % (pg.locator('.srqrow').count(), pg.locator('.srqt').count()))
    sheet_cycle(pg, cdp, 'search-result song row', lp_first('.srqrow'))
    shot(pg, '05-search-song-rows')
    lib(tab='playlists')
    if pg.locator('.pg [data-pl]').count(): sheet_cycle(pg, cdp, 'playlist tile', lp_first('.pg [data-pl]'))
    else: ok(False, 'playlist tile: none to long-press')
    lib(tab='radio')
    if pg.locator('.pg [data-act=playradio]').count(): sheet_cycle(pg, cdp, 'radio station', lp_first('.pg [data-act=playradio]'))
    else: print('     no radio stations saved on the test server: radio sheet not exercised')
    lib(tab='inputs')
    if pg.locator('.pg .where[data-act], .pg [data-act=inplay]').count(): sheet_cycle(pg, cdp, 'input row', lp_first('.pg .where'))
    else: print('     no inputs on the test server: input sheet not exercised')
    lib()
    pg.locator('.libtools5').first.tap(); pg.wait_for_timeout(800)
    n = pg.locator('.pm-sheet:not(.pm-gone), .pm-pop').count(); print('     Library ••• opened', n, 'sheet' if pg.locator('.pm-sheet').count() else 'popover')
    if pg.locator('.pm-sheet').count():
        pg.touchscreen.tap(195, 18); pg.wait_for_timeout(800); ok(sheets(pg) == 0, 'Library ••• sheet closes by backdrop tap')
        pg.locator('.libtools5').first.tap(); pg.wait_for_timeout(800); pg.go_back(); pg.wait_for_timeout(800); ok(sheets(pg) == 0, 'Library ••• sheet closes by Back')
    pg.goto(base + '/'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(1300)
    pg.locator('[data-go=queue]').first.tap(); pg.wait_for_timeout(1000)
    if pg.locator('.qr[data-qi]').count(): sheet_cycle(pg, cdp, 'queue row', lp_first('.qr[data-qi]'))
    else: print('     queue empty: queue row sheet not exercised')
    pg.goto(base + '/'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(1300)
    # Dec 14 2026 (Trevor): the long-press sheet on a Home zone card would not close
    sheet_cycle(pg, cdp, 'Home zone card', lp_first('.zc[data-act=openzone]'))
    ok(pg.evaluate("location.hash") in ('#home', ''), 'Home zone card sheet: still on Home after closing (%s)' % pg.evaluate("location.hash"))
    pg.locator('.zc[data-act=openzone]').first.tap(); pg.wait_for_timeout(1000)
    if pg.locator('.spp [data-dev]').count(): sheet_cycle(pg, cdp, 'speaker in the zone sheet', lp_first('.spp [data-dev]'))
    if made_pl:
        try: api('DELETE', '/playlists/%s' % made_pl['id'])
        except Exception as e: print('cleanup playlist', e)
    c.close(); b.close()

print('page errors', errs[:3])
print('RESULT', 'PASS' if not fails and not errs else 'FAIL ' + ', '.join(fails))
sys.exit(1 if fails or errs else 0)
