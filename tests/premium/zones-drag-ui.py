#!/usr/bin/env python3
"""Zones & speakers (desktop edit page): the grip beside a ZONE name reorders zones (POST /groups/order, never PATCH/link),
speaker grips still move speakers between zones, and the Not-in-a-zone tray still unassigns.
Usage: zones-drag-ui.py [base] [cookiejar] [shotdir]   (writes mutating calls to mocks; the server's data is not changed)"""
import sys, json
from playwright.sync_api import sync_playwright
base = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:47900'
jar = sys.argv[2] if len(sys.argv) > 2 else '/workspace/programmer/wavwiz-premium-testdata/cj.txt'
shots = sys.argv[3] if len(sys.argv) > 3 else None
cookies = [{'name': p[5], 'value': p[6], 'domain': 'localhost', 'path': '/'} for p in (l.rstrip('\n').split('\t') for l in open(jar) if not l.startswith('# ')) if len(p) == 7]
fails = []
def ok(c, m):
    print(('OK   ' if c else 'FAIL ') + m)
    if not c: fails.append(m)
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    c = b.new_context(viewport={'width': 1280, 'height': 720}); c.add_cookies(cookies); pg = c.new_page()
    errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.add_init_script("try{localStorage.setItem('pm.tipSeen','1')}catch(e){}")
    muts = []
    def mut(r):
        q = r.request
        if q.method in ('POST', 'PATCH', 'PUT', 'DELETE'):
            muts.append((q.method, q.url.split('/api/v1')[1], q.post_data)); r.fulfill(status=200, content_type='application/json', body='{}')
        else: r.fallback()
    pg.route('**/api/v1/groups/**', mut); pg.route('**/api/v1/groups', mut)
    pg.goto(base + '/#zones'); pg.wait_for_selector('.pg-zones .rm .gr.zgrip'); pg.wait_for_timeout(1200)
    names = lambda: pg.eval_on_selector_all('.pg-zones .rm', 'e=>e.map(x=>x.querySelector("h3").textContent)')
    ids = lambda: pg.eval_on_selector_all('.pg-zones .rm', 'e=>e.map(x=>+x.dataset.zid)')
    before = ids(); n = len(before); ok(n >= 3, 'zones on the page: %s' % names())
    ok(pg.locator('.pg-zones .rm .gr.zgrip').count() == n, 'every zone has a grip')
    # 1) drag zone #1 by its grip onto zone #3
    g = pg.locator('.pg-zones .rm').nth(0).locator('.h .gr').bounding_box(); tgt = pg.locator('.pg-zones .rm').nth(2).bounding_box()
    pg.mouse.move(g['x'] + 8, g['y'] + 8); pg.mouse.down()
    for i in range(1, 13): pg.mouse.move(g['x'] + 8 + (tgt['x'] + tgt['width'] * .7 - g['x']) * i / 12, g['y'] + 8 + (tgt['y'] + tgt['height'] / 2 - g['y']) * i / 12); pg.wait_for_timeout(30)
    ok(pg.locator('.pg-zones .rm.zdrag').count() == 1, 'dragged zone card is marked (live placeholder outline)')
    mid = ids(); ok(mid != before and mid[-1] != before[-1] or mid.index(before[0]) > 0, 'cards reorder live while dragging: %s' % mid)
    ok(pg.locator('.pg-zones .rm.drop').count() == 0, 'no speaker drop highlight during a zone drag')
    if shots: pg.screenshot(path=shots + '/zones-drag-mid.png')
    pg.mouse.up(); pg.wait_for_timeout(600)
    orders = [m for m in muts if m[1] == '/groups/order']
    ok(len(orders) == 1, 'one POST /groups/order saved')
    sent = json.loads(orders[0][2])['ids'] if orders else []
    ok(sorted(sent) == sorted(before) and sent != before, 'order is a permutation of the same zones: %s' % sent)
    ok(not [m for m in muts if m[1] != '/groups/order'], 'no PATCH / link / merge calls: %s' % [m[:2] for m in muts if m[1] != '/groups/order'])
    # the server mock keeps the old order, so the page re-reads it; the optimistic order was shown until then
    # 2) speaker grip still moves a speaker to another zone
    pg.set_viewport_size({'width': 1280, 'height': 1000})   # tall enough that the tray is not under the player bar
    muts.clear(); pg.goto(base + '/#zones'); pg.reload(); pg.wait_for_selector('.pg-zones .rm .spk'); pg.wait_for_timeout(1000)
    src = pg.locator('.pg-zones .rm .spk').first; dev = src.get_attribute('data-dev')
    zid_from = src.evaluate('e=>+e.closest(".rm").dataset.zone')
    dest = pg.locator('.pg-zones .rm[data-zone]:not([data-zone="%d"])' % zid_from).first; did = int(dest.get_attribute('data-zone'))
    src.drag_to(dest.locator('.h')); pg.wait_for_timeout(700)
    pa = [m for m in muts if m[0] == 'PATCH']
    ok(len(pa) >= 1 and pa[0][1] == '/groups/%d' % did and int(dev) in json.loads(pa[0][2])['deviceIds'], 'speaker drop on a zone PATCHes that zone with the speaker: %s' % [m[:2] for m in muts])
    ok(not [m for m in muts if m[1] == '/groups/order'], 'speaker drag never reorders zones')
    # 3) tray still unassigns
    muts.clear(); pg.reload(); pg.wait_for_selector('.pg-zones .rm .spk'); pg.wait_for_timeout(1000)
    src = pg.locator('.pg-zones .rm .spk').first; dev = src.get_attribute('data-dev'); zid_from = src.evaluate('e=>+e.closest(".rm").dataset.zone')
    src.drag_to(pg.locator('.pg-zones .tray')); pg.wait_for_timeout(700)
    pa = [m for m in muts if m[0] == 'PATCH']
    ok(len(pa) == 1 and pa[0][1] == '/groups/%d' % zid_from and int(dev) not in json.loads(pa[0][2])['deviceIds'], 'tray drop removes the speaker from its zone: %s' % [m[:2] for m in muts])
    # 4) auto-scroll near the bottom edge while dragging a zone (short window)
    muts.clear(); pg.set_viewport_size({'width': 1280, 'height': 420}); pg.reload(); pg.wait_for_selector('.pg-zones .rm .gr.zgrip'); pg.wait_for_timeout(1000)
    sc = lambda: pg.evaluate('document.querySelector("main.main").scrollTop')
    g = pg.locator('.pg-zones .rm').nth(0).locator('.h .gr').bounding_box(); s0 = sc()
    pg.mouse.move(g['x'] + 8, g['y'] + 8); pg.mouse.down(); pg.mouse.move(g['x'] + 30, 410, steps=6); pg.wait_for_timeout(900)
    s1 = sc(); pg.mouse.up(); pg.wait_for_timeout(300)
    ok(s1 > s0 + 20, 'page auto-scrolls near the bottom edge during a zone drag (%d -> %d)' % (s0, s1))
    ok(not errs, 'no page errors %s' % errs)
    c.close(); b.close()
print('RESULT', 'FAIL' if fails else 'PASS'); sys.exit(1 if fails else 0)
