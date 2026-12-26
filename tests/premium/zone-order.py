#!/usr/bin/env python3
"""Dec 14 2026 (Trevor): zone reorder. Home pencil = edit mode with drag handles, Done exits; touch drag on a handle reorders;
Move up / Move down in the phone zone sheet and the desktop zone right-click menu; order saved on the server (POST /groups/order)
so a reload and other clients see the same order. Restores the original order at the end.
Usage: zone-order.py [base] [cookiejar] [outdir]"""
import sys, os, json, urllib.request
from playwright.sync_api import sync_playwright
B = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:47900'
J = sys.argv[2] if len(sys.argv) > 2 else '/workspace/programmer/wavwiz-premium-testdata/cj.txt'
O = sys.argv[3] if len(sys.argv) > 3 else '/tmp/pm-zone-order'
os.makedirs(O, exist_ok=True)
cookies = [{'name': p[5], 'value': p[6], 'domain': 'localhost', 'path': '/'} for p in (l.rstrip('\n').split('\t') for l in open(J) if not l.startswith('# ')) if len(p) == 7]
UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
def api(method, path, body=None):
    req = urllib.request.Request(B + '/api/v1' + path, method=method, data=json.dumps(body).encode() if body is not None else None, headers={'Cookie': '; '.join(k['name'] + '=' + k['value'] for k in cookies), 'Origin': B, 'Content-Type': 'application/json'})
    return json.loads(urllib.request.urlopen(req).read())
server_order = lambda: [g['name'] for g in api('GET', '/groups')]
fails = []
def check(name, ok, info=''):
    print(('PASS ' if ok else 'FAIL ') + name + (' | ' + str(info) if info else ''))
    if not ok: fails.append(name)
orig = [g['id'] for g in api('GET', '/groups')]
try:
  with sync_playwright() as p:
    br = p.chromium.launch(executable_path='/usr/bin/google-chrome')
    # phone
    c = br.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, user_agent=UA); c.add_cookies(cookies); pg = c.new_page()
    errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    cdp = c.new_cdp_session(pg)
    pg.add_init_script("try{localStorage.setItem('pm.tipSeen','1')}catch(e){}")
    pg.goto(B + '/'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(1500)
    ui = lambda: pg.evaluate("[...document.querySelectorAll('.zc[data-zid] h3')].map(e=>e.textContent)")
    start = ui()
    pg.locator('.pg > .hdr [data-act=zoneedit]').tap(); pg.wait_for_timeout(700)
    check('phone: pencil enters edit mode with a handle on every zone', pg.locator('.zc .zhd').count() == len(start) and pg.locator('.zeditbar').count() == 1, pg.locator('.zc .zhd').count())
    pg.screenshot(path=O + '/phone-edit.jpg', type='jpeg', quality=55)
    h = pg.locator('.zc .zhd').nth(0).bounding_box(); c2 = pg.locator('.zc[data-zid]').nth(1).bounding_box()
    x = h['x'] + h['width'] / 2; y = h['y'] + h['height'] / 2
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x, 'y': y}]}); pg.wait_for_timeout(350)
    for i in range(1, 11):
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': x, 'y': y + (c2['y'] + c2['height'] * 0.8 - y) * i / 10}]}); pg.wait_for_timeout(40)
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []}); pg.wait_for_timeout(1500)
    want = [start[1], start[0]] + start[2:]
    check('phone: touch drag on the handle moves the first zone below the second', ui() == want, ui())
    check('phone: dragged order saved on the server', server_order() == want, server_order())
    pg.locator('.zeditbar [data-act=zoneedit]').tap(); pg.wait_for_timeout(500)
    check('phone: Done leaves edit mode', pg.locator('.zeditbar').count() == 0 and pg.locator('.zc .zhd').count() == 0)
    pg.reload(); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(1500)
    check('phone: order kept after reload', ui() == want, ui())
    pg.locator('.zc[data-zid]').nth(2).tap(); pg.wait_for_timeout(900)
    third = want[2]
    pg.locator('.zsheet .zmove [data-d="-1"]').tap(); pg.wait_for_timeout(1200)
    w2 = want[:]; w2[1], w2[2] = w2[2], w2[1]
    pg.screenshot(path=O + '/phone-sheet.jpg', type='jpeg', quality=55)
    pg.locator('.zsheet .x[data-act=closezone]').tap(); pg.wait_for_timeout(900)
    check('phone: zone sheet Move up moves "%s" up one' % third, ui() == w2 and server_order() == w2, (ui(), server_order()))
    check('phone: no page errors', not errs, errs)
    c.close()
    # desktop
    c = br.new_context(viewport={'width': 1600, 'height': 1000}); c.add_cookies(cookies); pg = c.new_page()
    errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(B + '/#home'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(1800)
    du = lambda: pg.evaluate("[...document.querySelectorAll('.room[data-zid] h3')].map(e=>e.textContent)")
    check('desktop: Home shows the order saved from the phone', du() == w2, du())
    pg.locator('[data-act=zoneedit]').first.click(); pg.wait_for_timeout(600)
    check('desktop: Edit zones enters edit mode with handles', pg.locator('.room .zhd').count() == len(w2))
    hh = pg.locator('.room .zhd').nth(0).bounding_box(); t = pg.locator('.room[data-zid]').nth(1).bounding_box()
    pg.mouse.move(hh['x'] + hh['width'] / 2, hh['y'] + hh['height'] / 2); pg.mouse.down()
    for i in range(1, 11): pg.mouse.move(hh['x'] + hh['width'] / 2 + (t['x'] + t['width'] * 0.8 - hh['x']) * i / 10, hh['y'] + hh['height'] / 2); pg.wait_for_timeout(40)
    pg.mouse.up(); pg.wait_for_timeout(1500)
    w3 = w2[:]; w3[0], w3[1] = w3[1], w3[0]
    check('desktop: mouse drag on a handle swaps the first two zones and saves', du() == w3 and server_order() == w3, (du(), server_order()))
    pg.locator('[data-act=zoneedit]').first.click(); pg.wait_for_timeout(500)
    pg.locator('.room[data-zid]').nth(3).click(button='right'); pg.wait_for_timeout(600)
    it = pg.locator('.pm-pop > div', has_text='Move up')
    check('desktop: zone right-click menu has Move up', it.count() > 0)
    if it.count(): it.first.click(); pg.wait_for_timeout(1200)
    w4 = w3[:]; w4[2], w4[3] = w4[3], w4[2]
    check('desktop: menu Move up moves the last zone up and saves', du() == w4 and server_order() == w4, (du(), server_order()))
    pg.screenshot(path=O + '/desktop-after.jpg', type='jpeg', quality=55)
    check('desktop: no page errors', not errs, errs)
    br.close()
finally:
    api('POST', '/groups/order', {'ids': orig})
print('RESULT', 'PASS' if not fails else 'FAIL ' + ', '.join(fails))
sys.exit(1 if fails else 0)
