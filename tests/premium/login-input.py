#!/usr/bin/env python3
"""Dec 14 2026 (Trevor): white flash before the login in a phone browser, and the password field can't be typed in (DuckDuckGo iOS).
Signed out, iPhone emulation (Chromium; WebKit can't launch on this box): first frames are dark, the password field accepts typed text,
is selectable and no touch handler cancels touches on it. Usage: login-input.py [base] [cookiejar] [outdir]"""
import sys, os
from playwright.sync_api import sync_playwright
B = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:47900'
O = sys.argv[3] if len(sys.argv) > 3 else '/tmp/pm-login-input'
os.makedirs(O, exist_ok=True)
UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
fails = []
def check(name, ok, info=''):
    print(('PASS ' if ok else 'FAIL ') + name + (' | ' + str(info) if info else ''))
    if not ok: fails.append(name)
def dark(c):
    try:
        v = [int(x) for x in c[c.index('(') + 1:c.index(')')].split(',')[:3]]; return max(v) < 60
    except Exception: return False
with sync_playwright() as p:
    br = p.chromium.launch(executable_path='/usr/bin/google-chrome')
    c = br.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, user_agent=UA); pg = c.new_page()
    pg.goto(B + '/', wait_until='commit')
    cols = []
    for i in range(8):
        try: cols.append(pg.evaluate("[getComputedStyle(document.documentElement).backgroundColor, getComputedStyle(document.body).backgroundColor]"))
        except Exception: pass
        pg.wait_for_timeout(100)
    pg.screenshot(path=O + '/signed-out.jpg', type='jpeg', quality=50)
    check('signed-out first frames are dark (no white flash)', cols and all(dark(a) or dark(b) for a, b in cols), cols[:3])
    pg.wait_for_timeout(1200)
    if pg.get_by_text('Trevor', exact=True).count(): pg.get_by_text('Trevor', exact=True).first.tap(); pg.wait_for_timeout(900)
    pw = pg.locator('input[type=password]').first
    check('password field shown', pw.count() > 0, pg.evaluate("document.body.innerText.slice(0,80).replace(/\\n/g,' ')"))
    if pw.count():
        st = pw.evaluate("i => ({us: getComputedStyle(i).webkitUserSelect || getComputedStyle(i).userSelect, ro: i.readOnly, dis: i.disabled})")
        check('password field is selectable and editable', st['us'] == 'text' and not st['ro'] and not st['dis'], st)
        cdp = c.new_cdp_session(pg); bb = pw.bounding_box(); x = bb['x'] + bb['width'] / 2; y = bb['y'] + bb['height'] / 2
        pg.evaluate("window.__tc = []; document.addEventListener('touchend', e => setTimeout(() => window.__tc.push(e.defaultPrevented), 0), true)")
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x, 'y': y}]}); cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []}); pg.wait_for_timeout(300)
        check('touch on the password field is not cancelled', pg.evaluate("window.__tc.every(v => !v)"), pg.evaluate("window.__tc"))
        pw.tap(); pg.keyboard.type('Secret-123', delay=50); pg.wait_for_timeout(300)
        check('typed password reaches the field', pw.input_value() == 'Secret-123', len(pw.input_value()))
        pg.screenshot(path=O + '/password-typed.jpg', type='jpeg', quality=50)
    br.close()
print('RESULT', 'PASS' if not fails else 'FAIL ' + ', '.join(fails))
sys.exit(1 if fails else 0)
