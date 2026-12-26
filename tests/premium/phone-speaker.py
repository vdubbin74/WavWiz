"""Dec 13 2026 (Trevor, iPhone Home Screen app): switching "This device" to Plays audio joins the phone as a browser speaker
(classic js/room.js player) - it appears in /zones (devices), in Add speaker > Browser and in Unassigned; Remote only takes it off again.
The test forgets the device it created. Usage: phone-speaker.py [base] [cookiejar] [shotdir]"""
import sys, os, json, urllib.request
from playwright.sync_api import sync_playwright
base = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:47900'
jar = sys.argv[2] if len(sys.argv) > 2 else '/workspace/programmer/wavwiz-premium-testdata/cj.txt'
shots = sys.argv[3] if len(sys.argv) > 3 else '/workspace/programmer/wavwiz-premium-shots/phone-speaker'
os.makedirs(shots, exist_ok=True)
cookies = [{'name': p[5], 'value': p[6], 'domain': 'localhost', 'path': '/'} for p in (l.rstrip('\n').split('\t') for l in open(jar) if not l.startswith('# ')) if len(p) == 7]
def api(method, path):
    req = urllib.request.Request(base + '/api/v1' + path, method=method, headers={'Cookie': '; '.join(c['name'] + '=' + c['value'] for c in cookies), 'Origin': base})
    raw = urllib.request.urlopen(req).read(); return json.loads(raw) if raw else None
UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
fails = []; errs = []
def ok(c, w):
    print(('OK  ' if c else 'FAIL') + ' ' + w)
    if not c: fails.append(w.split(':')[0])
rid = None
import atexit
def _cleanup():
    if rid and rid not in before:
        try: api('DELETE', '/players/' + rid); print('     cleanup: forgot', rid)
        except Exception as e: print('cleanup', e)
before = set()
atexit.register(_cleanup)
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--autoplay-policy=user-gesture-required'])
    c = b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, user_agent=UA); c.add_cookies(cookies); pg = c.new_page()
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.add_init_script("try{localStorage.setItem('pm.tipSeen','1');localStorage.setItem('wavwiz.phoneRole','remote')}catch(e){}")
    pg.goto(base + '/'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(1500)
    before = {d['playerId'] for d in api('GET', '/zones') if d.get('isWeb')}
    # Dec 14 2026: the phone Home pencil now reorders zones; Zones & speakers is reached from Settings
    pg.locator('[data-go=settings]').first.tap(); pg.wait_for_timeout(800); pg.locator('[data-go=zones]').first.tap(); pg.wait_for_timeout(1000)
    pg.locator('[data-act=remote][data-v="0"]').first.tap(); pg.wait_for_timeout(4000)
    rid = pg.evaluate("localStorage.getItem('wavwiz.webRoom.id')")
    zs = api('GET', '/zones'); me = [d for d in zs if d.get('playerId') == rid]
    ok(bool(me) and me[0].get('connected'), 'Plays audio registers this phone as a speaker in /zones: %s %s' % (rid, [(d['name'], d.get('connected'), d.get('isWeb')) for d in me]))
    ok(pg.evaluate("localStorage.getItem('wavwiz.remoteOnly')") == '0' and pg.evaluate("localStorage.getItem('wavwiz.webRoom.autojoin')") == '1', 'choice remembered (remoteOnly=0, autojoin=1)')
    pg.wait_for_timeout(800)
    name = me[0]['name'] if me else '?'
    ok(pg.locator('.unas .sp2').filter(has_text=name).count() > 0, 'phone shows up under Unassigned speakers: ' + name)
    pg.screenshot(path=shots + '/zones-after-plays-audio.png')
    unlock = pg.locator('.phone-unlock').count()
    print('     iOS unlock overlay showing:', unlock, '(shown until a tap unlocks Web Audio)')
    # Add speaker > Browser lists it
    add = pg.locator('[data-what=addspk]').first
    add.tap(); pg.wait_for_timeout(1200)
    tab = pg.locator('[data-k=browser]').first
    if tab.count(): tab.tap(); pg.wait_for_timeout(1000)
    txt = pg.evaluate("[...document.querySelectorAll('.pm-sheet,.pm-pop,.pm-panel')].map(p=>p.textContent).join(' ')")
    ok(name in txt, 'Add speaker > Browser lists this phone: ' + txt.replace('\n', ' ')[:160])
    pg.screenshot(path=shots + '/add-speaker-browser.png')
    pg.keyboard.press('Escape'); pg.mouse.click(5, 5); pg.wait_for_timeout(500)
    # reload: it rejoins by itself
    pg.reload(); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(4000)
    me = [d for d in api('GET', '/zones') if d.get('playerId') == rid]
    ok(bool(me) and me[0].get('connected'), 'after a reload the phone rejoins as a speaker')
    # Remote only: leaves (the reload may land back on Zones already)
    if pg.locator('[data-act=remote][data-v="1"]').count() == 0:
        pg.goto(base + '/#zones'); pg.wait_for_timeout(1500)
    if pg.locator('[data-act=remote][data-v="1"]').count() == 0:
        pg.locator('[data-go=settings]').first.tap(); pg.wait_for_timeout(800); pg.locator('[data-go=zones]').first.tap(); pg.wait_for_timeout(1000)
    pg.screenshot(path=shots + '/after-reload.png')
    pg.locator('[data-act=remote][data-v="1"]').first.tap(); pg.wait_for_timeout(3000)
    me = [d for d in api('GET', '/zones') if d.get('playerId') == rid]
    ok(not me or not me[0].get('connected'), 'Remote only disconnects the phone speaker')
    b.close()
print('page errors', errs[:3])
print('RESULT', 'PASS' if not fails and not errs else 'FAIL ' + ', '.join(fails))
sys.exit(1 if fails or errs else 0)
