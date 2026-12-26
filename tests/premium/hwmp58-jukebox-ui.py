"""HWMP-58 item 8: Jukebox page. Guest Wi-Fi card (name, masked password with an eye, QR toggle - all saved on the server), live visualizer backdrop, Card transparency slider
(saved server-side, drives the frosted-glass cards), and scroll stability while a Jukebox is RUNNING. Restores the Jukebox config afterwards.
Usage: hwmp58-jukebox-ui.py [base] [cookiejar] [shotdir]"""
import sys, os, json, urllib.request
from playwright.sync_api import sync_playwright
base = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:47950'
jar = sys.argv[2] if len(sys.argv) > 2 else '/workspace/programmer/wavwiz-premium-testdata/cj.txt'
shots = sys.argv[3] if len(sys.argv) > 3 else '/workspace/programmer/wavwiz-premium-shots/hwmp58'
os.makedirs(shots, exist_ok=True)
cookies = [{'name': p[5], 'value': p[6], 'domain': 'localhost', 'path': '/'} for p in (l.rstrip('\n').split('\t') for l in open(jar) if not l.startswith('# ')) if len(p) == 7]
def api(method, path, body=None):
    h = {'Cookie': '; '.join(c['name'] + '=' + c['value'] for c in cookies), 'Origin': base, 'Content-Type': 'application/json'}
    req = urllib.request.Request(base + '/api/v1' + path, method=method, headers=h, data=json.dumps(body).encode() if body is not None else None)
    raw = urllib.request.urlopen(req).read(); return json.loads(raw) if raw else None
UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
fails = []; errs = []
def ok(c, w):
    print(('OK  ' if c else 'FAIL') + ' ' + w)
    if not c: fails.append(w.split(':')[0])
FAKE = open('/workspace/programmer/wavwiz-premium/tests/premium/hwmp58-np-viz.py').read().split('FAKE = """')[1].split('"""')[0]
orig = api('GET', '/jukebox/config')
api('PUT', '/jukebox/config', {'wifiName': '', 'wifiPassword': '', 'wifiQr': True, 'cardTransparency': 30, 'vizBg': True})
devs = [d['id'] for d in api('GET', '/zones')][:1]
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    for tag, phone in (('desktop', False), ('phone', True)):
        c = (b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, user_agent=UA) if phone else b.new_context(viewport={'width': 1600, 'height': 900})); c.add_cookies(cookies); pg = c.new_page()
        pg.on('pageerror', lambda e: errs.append(str(e))); pg.add_init_script("try{localStorage.setItem('pm.tipSeen','1')}catch(e){}"); pg.add_init_script(FAKE)
        pg.goto(base + '/#jukebox'); pg.wait_for_selector('html.pm'); pg.wait_for_selector('[data-jb5host=guest] [data-k=wifiName]', timeout=8000); pg.wait_for_timeout(1500)
        tap = (lambda loc: loc.tap()) if phone else (lambda loc: loc.click())
        g = pg.locator('[data-jb5host=guest]'); g.scroll_into_view_if_needed()
        # name
        n = g.locator('[data-k=wifiName]'); n.fill('Basement WiFi'); n.blur(); pg.wait_for_timeout(1200)
        ok(api('GET', '/jukebox/config')['wifiName'] == 'Basement WiFi', '%s: Wi-Fi name is saved on the server' % tag)
        # password: masked + eye
        p = g.locator('[data-k=wifiPassword]'); p.fill('hunter2-pass'); p.blur(); pg.wait_for_timeout(1200)
        ok(p.get_attribute('type') == 'password', '%s: password field is masked' % tag)
        ok(api('GET', '/jukebox/config')['wifiPassword'] == 'hunter2-pass', '%s: password saved on the server' % tag)
        eye = g.locator('[data-eye]'); tap(eye); ok(p.get_attribute('type') == 'text' and eye.get_attribute('aria-pressed') == 'true', '%s: eye reveals the password' % tag)
        tap(eye); ok(p.get_attribute('type') == 'password' and eye.get_attribute('aria-pressed') == 'false', '%s: eye hides it again' % tag)
        # QR toggle
        qr = g.locator('[data-qr]'); ok(qr.is_visible(), '%s: join QR preview shows with name + password + toggle on' % tag)
        pg.screenshot(path=shots + '/jukebox-wifi-%s.png' % tag)
        sw = g.locator('[data-sw=wifiQr]'); tap(sw); pg.wait_for_timeout(1000)
        ok(api('GET', '/jukebox/config')['wifiQr'] is False and not qr.is_visible(), '%s: QR toggle off is saved and hides the code' % tag)
        tap(sw); pg.wait_for_timeout(1000); ok(api('GET', '/jukebox/config')['wifiQr'] is True and qr.is_visible(), '%s: QR toggle on is saved and shows the code' % tag)
        # survives polls (typing is not lost)
        n.fill('Typing…'); pg.wait_for_timeout(3000); ok(n.input_value() == 'Typing…' or api('GET', '/jukebox/config')['wifiName'] == 'Typing…', '%s: the field survives polls while typing' % tag)
        n.fill('Basement WiFi'); n.blur(); pg.wait_for_timeout(1000)
        # live visualizer backdrop + transparency slider
        pg.wait_for_timeout(1500)
        ok(pg.locator('.jbvz canvas').count() == 1, '%s: live visualizer backdrop mounted' % tag)
        a = pg.evaluate("document.querySelector('.jbvz canvas').toDataURL().length"); pg.wait_for_timeout(600); b2 = pg.evaluate("document.querySelector('.jbvz canvas').toDataURL().length")
        ok(a != b2, '%s: backdrop animates with the feed' % tag)
        r = pg.locator('[data-cardt]'); r.scroll_into_view_if_needed()
        r.evaluate("e => { e.value = 70; e.dispatchEvent(new Event('input', {bubbles:true})); e.dispatchEvent(new Event('change', {bubbles:true})) }"); pg.wait_for_timeout(1200)
        ok(api('GET', '/jukebox/config')['cardTransparency'] == 70, '%s: Card transparency 70%% saved server-side' % tag)
        ok(abs(float(pg.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--jbo')")) - 0.3) < 0.01, '%s: cards use the saved amount (--jbo = 0.30)' % tag)
        pg.wait_for_timeout(3000); ok(r.input_value() == '70', '%s: slider keeps its value across polls' % tag)
        pg.screenshot(path=shots + '/jukebox-glass-%s.png' % tag)
        pg.reload(); pg.wait_for_selector('[data-cardt]', timeout=8000); pg.wait_for_timeout(1500)
        ok(pg.locator('[data-cardt]').input_value() == '70', '%s: transparency is restored after a reload (server-side)' % tag)
        api('PUT', '/jukebox/config', {'cardTransparency': 30, 'wifiName': '', 'wifiPassword': ''})
        # scroll stability while a Jukebox is RUNNING
        try: api('POST', '/jukebox/start', {'deviceIds': devs})
        except Exception as e: print('start failed', e)
        pg.goto(base + '/#jukebox'); pg.reload(); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(3000)
        run = api('GET', '/jukebox').get('running'); print('jukebox running:', run)
        sc = pg.evaluate_handle("() => [document.querySelector('.scr > .pg'), document.querySelector('main.main'), document.documentElement].filter(Boolean)[0]")
        pg.evaluate("e => { e.scrollTop = 300 }", sc); pg.wait_for_timeout(400); t0 = pg.evaluate("e => e.scrollTop", sc)
        for i in range(4):
            api('PATCH', '/zones/1', {'volume': 20 + i * 4}); pg.wait_for_timeout(1500)
        t1 = pg.evaluate("e => e.scrollTop", sc)
        ok(t0 > 0 and abs(t1 - t0) <= 2, '%s: Jukebox page (running=%s) keeps its scroll across 4 refreshes (%s -> %s)' % (tag, run, t0, t1))
        try: api('POST', '/jukebox/stop', {})
        except Exception: pass
        c.close()
    b.close()
api('PUT', '/jukebox/config', {k: orig[k] for k in ('wifiName', 'wifiPassword', 'wifiQr', 'cardTransparency', 'vizBg') if k in orig})
print('page errors:', errs[:3]); print('RESULT', 'PASS' if not fails and not errs else 'FAIL %s' % fails)
sys.exit(1 if fails or errs else 0)
