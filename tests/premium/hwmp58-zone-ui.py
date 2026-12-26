"""HWMP-58 item 3: zone sheet. Whole zone / speakers are an exclusive selection; Whole zone shows only zone controls and the note;
caps follow the selection; zone slider stops at the cap and the track above is chalked out; PHONE speaker rows are tappable (real touch).
Needs the HWMP-58 build (PUT /groups/{id}/volcap): run against a server built from this tree, e.g. :47950.
Usage: hwmp58-zone-ui.py [base] [cookiejar] [shotdir]"""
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
NOTE = 'Sound, timing and output are set per speaker'   # phone sheet (unchanged)
NOTE_D = 'Pick a speaker to set its sound, timing and output'   # desktop Whole-zone overview caption (Dec 15 2026)
def gcap(): return api('GET', '/groups')[0]
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    # ---------------- desktop
    c = b.new_context(viewport={'width': 1280, 'height': 760}); c.add_cookies(cookies); pg = c.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.add_init_script("try{localStorage.setItem('pm.tipSeen','1')}catch(e){}")
    pg.goto(base + '/'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(1500)
    pg.locator('.room[data-act=openzone]').first.click(); pg.wait_for_timeout(1200)
    rows = pg.locator('.sh .spp > div')
    ok(rows.count() == 3, 'desktop: Whole zone + 2 speakers listed (%d)' % rows.count())
    ok('on' in (rows.nth(0).get_attribute('class') or ''), 'desktop: opens on Whole zone (multi-speaker zone)')
    txt = pg.locator('.sh .rc').inner_text()
    ok(NOTE_D in txt, 'desktop: Whole zone shows the "pick one" note')
    ok(pg.locator('.sh .rc [data-z5=tab]').count() == 0 and pg.locator('.sh .rc [data-z5r]').count() == 0, 'desktop: Whole zone has no EQ/tone/trim/timing controls')
    ok('zone' in pg.locator('.sh .capctl .l').first.inner_text(), 'desktop: Max volume label follows the selection (zone)')
    ok(pg.locator('.sh [data-act=profiles]').count() == 0, 'desktop: no profile picker on Whole zone')
    pg.screenshot(path=shots + '/zone-whole-desktop.png')
    rows.nth(1).click(); pg.wait_for_timeout(1500)
    ok('on' in (rows.nth(1).get_attribute('class') or '') and 'on' not in (rows.nth(0).get_attribute('class') or '').split(), 'desktop: speaker selected, Whole zone not (exclusive)')
    ok(pg.locator('.sh .rc [data-z5=tab]').count() > 0 or pg.locator('.sh .rc [data-z5r]').count() > 0, 'desktop: speaker shows its sound controls')
    ok('Floor speaker L' in pg.locator('.sh .capctl .l').first.inner_text(), 'desktop: Max volume now labelled with the speaker')
    ok(pg.locator('.sh [data-act=profiles]').count() == 1, 'desktop: profile picker for the speaker')
    pg.screenshot(path=shots + '/zone-speaker-desktop.png')
    pg.locator('.sh .spp > div').nth(0).click(); pg.wait_for_timeout(700)
    ok('on' in (rows.nth(0).get_attribute('class') or '').split() and NOTE_D in pg.locator('.sh .rc').inner_text(), 'desktop: Whole zone can be selected again')
    # zone cap -> chalk + volume stops
    g0 = gcap(); tr = pg.locator('.sh [data-act=gcap]').first; bb = tr.bounding_box()
    pg.mouse.click(bb['x'] + bb['width'] * 0.4, bb['y'] + bb['height'] / 2); pg.wait_for_timeout(1500)
    g1 = gcap(); ok(g1['volCap'] and 35 <= g1['volCap'] <= 45 and g1['volLocked'], 'desktop: zone cap set and locked server-side (%s %s)' % (g1['volCap'], g1['volLocked']))
    ch = pg.locator('.sh [data-act=gvol] .track > u.chalk')
    ok(ch.count() == 1, 'desktop: chalked-out track above the cap')
    pg.screenshot(path=shots + '/zone-cap-chalk-desktop.png')
    v = pg.locator('.sh [data-act=gvol]').first; vb = v.bounding_box()
    pg.mouse.click(vb['x'] + vb['width'] * 0.9, vb['y'] + vb['height'] / 2); pg.wait_for_timeout(1500)
    gv = gcap()['volume']; ok(gv <= g1['volCap'] + 0.6, 'desktop: zone volume stops at the cap (%.1f <= %s)' % (gv, g1['volCap']))
    # server-side: a direct API write over the cap is clamped
    try: api('PATCH', '/zones/1', {'volume': 95})
    except Exception as e: print('patch', e)
    zs = {z['id']: z for z in api('GET', '/zones')}
    ok(zs[1]['volume'] <= g1['volCap'] + 0.6, 'server: PATCH volume 95 clamped by the zone cap (%.1f)' % zs[1]['volume'])
    # speaker cap on the speaker view
    pg.locator('.sh .spp > div').nth(1).click(); pg.wait_for_timeout(1200)
    tr = pg.locator('.sh [data-act=dcap]').first; bb = tr.bounding_box(); pg.mouse.click(bb['x'] + bb['width'] * 0.3, bb['y'] + bb['height'] / 2); pg.wait_for_timeout(1500)
    z1 = {z['id']: z for z in api('GET', '/zones')}[1]; ok(z1['volLocked'] and 25 <= z1['volCap'] <= 35, 'desktop: speaker cap set per speaker (%s %s)' % (z1['volCap'], z1['volLocked']))
    # restore
    api('PUT', '/groups/1/volcap', {'cap': 100, 'locked': False}); api('PUT', '/zones/1/volcap', {'cap': 85, 'locked': False})
    c.close()
    # ---------------- phone, real touch
    c = b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, user_agent=UA); c.add_cookies(cookies); pg = c.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.add_init_script("try{localStorage.setItem('pm.tipSeen','1')}catch(e){}")
    pg.goto(base + '/'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(1500)
    pg.locator('[data-act=openzone]').first.tap(); pg.wait_for_timeout(1300)
    ok(pg.locator('.spp').count() == 1, 'phone: zone sheet open')
    rows = pg.locator('.spp > div'); n = rows.count()
    ok(n == 3 and 'on' in (rows.nth(0).get_attribute('class') or '').split(), 'phone: opens on Whole zone (%d rows)' % n)
    ok(NOTE in pg.locator('.zsheet').inner_text() or NOTE in pg.locator('body').inner_text(), 'phone: Whole zone note shown')
    ok(pg.locator('.zsheet [data-z5], .zsheet .eqg').count() == 0, 'phone: Whole zone shows no per-speaker sound controls')
    pg.screenshot(path=shots + '/zone-whole-phone.png')
    # tap the row (not the pill) with a real touch
    bb = rows.nth(1).bounding_box(); pg.touchscreen.tap(bb['x'] + 60, bb['y'] + bb['height'] / 2); pg.wait_for_timeout(1500)
    cls = [(r.get_attribute('class') or '').split() for r in pg.locator('.spp > div').all()]
    ok('on' in cls[1] and 'on' not in cls[0], 'phone: touch tap on the speaker ROW selects it, Whole zone deselects')
    ok(NOTE not in pg.locator('.zsheet').inner_text(), 'phone: sheet below changed to that speaker (note gone)')
    ok('advanced audio' in pg.locator('.zsheet').inner_text().lower() and pg.locator('.zsheet [data-act=profiles]').count() == 1, "phone: sheet shows that speaker's sound settings")
    bg = pg.locator('.spp > div.on').evaluate("e=>getComputedStyle(e).backgroundColor+'|'+getComputedStyle(e).borderColor")
    ok('255, 60, 0' in bg, 'phone: selected row has a clear highlight (%s)' % bg)
    pg.screenshot(path=shots + '/zone-speaker-phone.png')
    # the Test sound pill is its own button and does not change the selection
    pill = pg.locator('.spp > div').nth(2).locator('.spt'); pb = pill.bounding_box()
    pg.touchscreen.tap(pb['x'] + pb['width'] / 2, pb['y'] + pb['height'] / 2); pg.wait_for_timeout(1000)
    cls = [(r.get_attribute('class') or '').split() for r in pg.locator('.spp > div').all()]
    ok('on' in cls[1] and 'on' not in cls[2], 'phone: Test sound pill does not select the row')
    # tap the 3rd row then Whole zone again
    bb = pg.locator('.spp > div').nth(2).bounding_box(); pg.touchscreen.tap(bb['x'] + 60, bb['y'] + bb['height'] / 2); pg.wait_for_timeout(1200)
    cls = [(r.get_attribute('class') or '').split() for r in pg.locator('.spp > div').all()]
    ok('on' in cls[2] and 'on' not in cls[1], 'phone: switching speaker by touch')
    bb = pg.locator('.spp > div').nth(0).bounding_box(); pg.touchscreen.tap(bb['x'] + 60, bb['y'] + bb['height'] / 2); pg.wait_for_timeout(1200)
    cls = [(r.get_attribute('class') or '').split() for r in pg.locator('.spp > div').all()]
    ok('on' in cls[0] and 'on' not in cls[2] and NOTE in pg.locator('body').inner_text(), 'phone: Whole zone selectable again by touch')
    pg.screenshot(path=shots + '/zone-whole-phone2.png')
    b.close()
print('page errors:', errs[:3])
print('RESULT', 'PASS' if not fails and not errs else 'FAIL %s' % fails)
sys.exit(1 if fails or errs else 0)
