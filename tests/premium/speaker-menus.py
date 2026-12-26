"""Dec 13 2026 (Trevor, HWMP-54): right-click (desktop) and long-press (phone) on a speaker inside a zone opens that speaker's menu,
in the open zone panel (.spp rows) and on the Zones screen (.rm .spk / phone .sp2). Long-press must not select text. Dragging a
speaker onto the Unassigned tray unassigns it. Usage: python3 speaker-menus.py [base] [cookiejar] [shotdir]"""
import sys, os, json, urllib.request
from playwright.sync_api import sync_playwright
base = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:47900'
jar = sys.argv[2] if len(sys.argv) > 2 else '/workspace/programmer/wavwiz-premium-testdata/cj.txt'
shots = sys.argv[3] if len(sys.argv) > 3 else '/workspace/programmer/wavwiz-premium-shots/spk'
os.makedirs(shots, exist_ok=True)
cookies = [{'name': p[5], 'value': p[6], 'domain': 'localhost', 'path': '/'} for p in (l.rstrip('\n').split('\t') for l in open(jar) if not l.startswith('# ')) if len(p) == 7]
MENU = """()=>{const p=[...document.querySelectorAll('.pm-pop, .pm-sheet')].pop();return p? p.textContent.replace(/\s+/g,' '):''}"""
NEED = ['Move to', 'Remove from', 'Test sound', 'EQ & sound', 'Timing & sync', 'Calibrate', 'Rename']
fails = []
def check(where, txt):
    miss = [n for n in NEED if n not in txt]
    if 'Set as reference' not in txt and 'Reference speaker' not in txt: miss.append('Set as reference')
    print(('OK  ' if not miss else 'FAIL') + ' ' + where + (' missing ' + ', '.join(miss) if miss else ''), '|', txt[:160])
    if miss: fails.append(where)
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    c = b.new_context(viewport={'width': 1280, 'height': 720}); c.add_cookies(cookies); pg = c.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.add_init_script("try{localStorage.setItem('pm.tipSeen','1')}catch(e){}")
    pg.goto(base + '/'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(1500)
    pg.locator('[data-go=zones]').first.click(); pg.wait_for_timeout(1200)
    rows = pg.locator('.rm .spk[data-dev]')
    rows.first.click(button='right'); pg.wait_for_timeout(500); check('desktop Zones screen speaker right-click', pg.evaluate(MENU))
    pg.screenshot(path=shots + '/zones-card-rc.png'); pg.keyboard.press('Escape'); pg.mouse.click(5, 700); pg.wait_for_timeout(300)
    # drag a speaker (the last one, not a reference) onto the Unassigned tray -> unassigned; restore through the API afterwards
    def api(method, path, body=None):
        req = urllib.request.Request(base + '/api/v1' + path, method=method, data=json.dumps(body).encode() if body is not None else None,
            headers={'Cookie': '; '.join(c['name'] + '=' + c['value'] for c in cookies), 'Origin': base, 'Content-Type': 'application/json'})
        return json.loads(urllib.request.urlopen(req).read() or b'null')
    groups0 = api('GET', '/groups')
    last = rows.nth(rows.count() - 1); dev = last.get_attribute('data-dev')
    last.drag_to(pg.locator('.tray, .unas').first); pg.wait_for_timeout(1500)
    inTray = pg.locator('.tray .spk[data-dev="%s"], .unas .sp2[data-dev="%s"]' % (dev, dev)).count()
    print(('OK  ' if inTray else 'FAIL') + ' drag speaker %s onto Unassigned tray -> in tray: %s' % (dev, inTray))
    if not inTray: fails.append('tray drop')
    # the tray row has the same menu, with Forget speaker (anchored confirm, Cancel sends nothing, Forget sends DELETE /players/{playerId})
    dels = []
    pg.route('**/api/v1/players/**', lambda r: (dels.append(r.request.method + ' ' + r.request.url), r.fulfill(status=200, body='{"ok":true}')) if r.request.method == 'DELETE' else r.continue_())
    tr = pg.locator('.tray .spk[data-dev="%s"]' % dev).first; tb = tr.bounding_box()
    tr.click(button='right'); pg.wait_for_timeout(400); txt = pg.evaluate(MENU)
    print(('OK  ' if 'Forget speaker' in txt else 'FAIL') + ' Unassigned row menu has Forget speaker |', txt[:120])
    if 'Forget speaker' not in txt: fails.append('forget item')
    pg.locator('.pm-pop >> text=Forget speaker').first.click(); pg.wait_for_timeout(400)
    cf = pg.locator('.pm-confirm'); cb = cf.bounding_box() if cf.count() else None
    near = cb and abs(cb['y'] - tb['y']) < 400 and abs(cb['x'] - tb['x']) < 600
    print(('OK  ' if near else 'FAIL') + ' anchored confirm', cf.text_content() if cf.count() else 'NONE', cb)
    pg.screenshot(path=shots + '/forget-confirm.png')
    if not near: fails.append('confirm')
    pg.locator('.pm-confirm [data-c]').click(); pg.wait_for_timeout(300)
    if dels: fails.append('cancel sent'); print('FAIL cancel sent', dels)
    tr.click(button='right'); pg.wait_for_timeout(300); pg.locator('.pm-pop >> text=Forget speaker').first.click(); pg.wait_for_timeout(300)
    pg.locator('.pm-confirm [data-o]').click(); pg.wait_for_timeout(800)
    okdel = len(dels) == 1 and '/api/v1/players/' in dels[0]
    print(('OK  ' if okdel else 'FAIL') + ' Forget sends', dels)
    if not okdel: fails.append('forget call')
    pg.unroute('**/api/v1/players/**')
    for g in groups0: api('PATCH', '/groups/%s' % g['id'], {'deviceIds': g['deviceIds']})
    for g in groups0:
        if g.get('referenceId'): api('PUT', '/groups/%s/reference' % g['id'], {'zoneId': g['referenceId']})
    pg.locator('[data-go=home]').first.click(); pg.wait_for_timeout(800)
    pg.locator('.room[data-act=openzone]').first.click(); pg.wait_for_timeout(1200)
    sp = pg.locator('.spp [data-act=spkset][data-dev]'); bb = sp.first.bounding_box()
    pg.mouse.click(bb['x'] + 20, bb['y'] + bb['height'] / 2, button='right'); pg.wait_for_timeout(500)
    check('desktop zone panel speaker right-click', pg.evaluate(MENU)); pg.screenshot(path=shots + '/zone-panel-rc.png')
    # EQ & sound opens the Sound tab for that speaker
    pg.locator('.pm-pop >> text=EQ & sound').first.click(); pg.wait_for_timeout(800)
    tab = pg.evaluate("(document.querySelector('[data-z5=tab].on')||{}).dataset?.v||''")
    print(('OK  ' if tab == 'sound' else 'FAIL') + ' EQ & sound -> zone5 tab', tab)
    if tab != 'sound': fails.append('eq tab')
    # phone long-press
    c2 = b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True); c2.add_cookies(cookies); p2 = c2.new_page(); p2.on('pageerror', lambda e: errs.append(str(e)))
    p2.add_init_script("try{localStorage.setItem('pm.tipSeen','1')}catch(e){}")
    cdp = c2.new_cdp_session(p2)
    def lp(loc):
        loc.scroll_into_view_if_needed(); bb = loc.bounding_box(); x = bb['x'] + bb['width'] / 2; y = bb['y'] + bb['height'] / 2
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x, 'y': y}]}); p2.wait_for_timeout(800)
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []}); p2.wait_for_timeout(600)
    p2.goto(base + '/'); p2.wait_for_selector('html.pm'); p2.wait_for_timeout(1500)
    # Dec 14 2026: the phone Home pencil now reorders zones; Zones & speakers is reached from Settings
    p2.locator('[data-go=settings]').first.tap(); p2.wait_for_timeout(800); p2.locator('[data-go=zones]').first.tap(); p2.wait_for_timeout(1200)
    r2 = p2.locator('.sp2[data-dev]')
    if r2.count():
        lp(r2.first); check('phone Zones speaker long-press', p2.evaluate(MENU)); sel = p2.evaluate("String(getSelection())")
        print(('OK  ' if not sel else 'FAIL') + ' no text selected after long-press', repr(sel)); p2.screenshot(path=shots + '/phone-zones-lp.png')
        if sel: fails.append('phone selection')
    else: print('FAIL phone Zones has no .sp2 speaker rows'); fails.append('phone rows')
    p2.goto(base + '/'); p2.wait_for_selector('html.pm'); p2.wait_for_timeout(1200)
    p2.locator('[data-go=home]').first.tap(); p2.wait_for_timeout(800)
    p2.locator('.zc[data-act=openzone]').first.tap(); p2.wait_for_timeout(1200)
    sp = p2.locator('.spp [data-dev]')
    if sp.count():
        lp(sp.first); check('phone zone sheet speaker long-press', p2.evaluate(MENU)); sel = p2.evaluate("String(getSelection())")
        print(('OK  ' if not sel else 'FAIL') + ' no text selected after long-press', repr(sel)); p2.screenshot(path=shots + '/phone-panel-lp.png')
    else: print('FAIL phone zone sheet has no speaker rows'); fails.append('phone sheet rows')
    print('page errors', errs)
    b.close()
print('RESULT', 'PASS' if not fails and not errs else 'FAIL ' + ', '.join(fails))
sys.exit(1 if fails or errs else 0)
