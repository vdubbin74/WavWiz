# WavWiz Premium Jukebox (jb5.js), Dec 16 2026: the Jukebox is no longer a zone. No Jukebox zones popover / card;
# ONE Start Jukebox sheet picks a normal zone (+ host PIN) and starts with POST /jukebox/start {zoneId:"g:<id>"}; only one sheet / popover is open at a time.
# Phone: the Jukebox page has a start card (no inline zone / start forms) and Start opens one bottom sheet. (local test server only)
# Usage: python3 tests/premium/jb5-ui.py <base-url> <cookie-jar> [shot-dir]
import sys, json
from playwright.sync_api import sync_playwright
base, jar = sys.argv[1], sys.argv[2]
cookies = [{'name': p[5], 'value': p[6], 'domain': 'localhost', 'path': '/'} for p in (l.rstrip('\n').split('\t') for l in open(jar) if not l.startswith('# ')) if len(p) == 7]
fails = []
def ok(c, m): (None if c else fails.append(m)); print(('PASS ' if c else 'FAIL ') + m)
IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
GONE = "['Jukebox zones','Jukebox zone on','Save as default'].some(t => document.body.innerText.includes(t))"
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    ctx = b.new_context(viewport={'width': 1600, 'height': 1000}); ctx.add_cookies(cookies)
    pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e))); sent = []
    pg.on('request', lambda r: sent.append(json.loads(r.post_data or '{}')) if r.url.endswith('/jukebox/start') and r.method == 'POST' else None)
    pg.add_init_script("try{localStorage.setItem('pm.tipSeen','1')}catch(e){}")
    shot = lambda n: pg.screenshot(path=sys.argv[3] + '/d1600-' + n + '.png') if len(sys.argv) > 3 else None
    jb = lambda: pg.evaluate("fetch('/api/v1/jukebox').then(r=>r.json())")
    if jb().get('running'): pg.evaluate("fetch('/api/v1/jukebox/stop',{method:'POST',headers:{'content-type':'application/json'},body:'{}'})")
    pg.goto(base + '/#jukebox'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(1500)
    ok(pg.locator('[data-act=jb5][data-v=zones]').count() == 0, 'no Jukebox zones button'); ok(not pg.evaluate(GONE), 'no Jukebox zones / zone on / Save as default on the page')
    pg.click('[data-act=jb5][data-v=pin]'); pg.wait_for_selector('.jb5 [data-pin]'); pg.fill('.jb5 [data-pin]', '12'); pg.click('.jb5 [data-x=save]'); pg.wait_for_timeout(500)
    ok('4 to 8' in pg.inner_text('.jb5 .pm-pn-msg'), 'short PIN refused by server'); shot('jukebox-host-pin'); pg.click('.jb5 [data-x=cancel]'); pg.wait_for_timeout(200)
    pg.click('[data-act=jb5][data-v=start]'); pg.wait_for_selector('.pm-pop.jb5 [data-zone]'); shot('jukebox-start')
    ok(pg.locator('.pm-pop, .pm-sheet').count() == 1, 'one Start Jukebox popover')
    ok(pg.locator('.jb5 [data-dev], .jb5 [data-sw=zone], .jb5 [data-sw=def]').count() == 0, 'no speaker checkboxes, zone-on or save-as-default in Start')
    zones = pg.evaluate("fetch('/api/v1/groups').then(r=>r.json())")
    ok(pg.locator('.jb5 [data-zone]').count() == len(zones), 'Start lists the normal zones (%d)' % len(zones))
    pick = 'g:' + str(zones[-1]['id']); pg.check('.jb5 [data-zone="%s"]' % pick)
    box = pg.locator('.pm-pop.jb5').bounding_box(); ok(box and abs((box['x'] + box['width'] / 2) - 800) > 40 or len(zones) > 0 and box['x'] > 800, 'desktop popover is anchored, not centered')
    pg.click('[data-act=jb5][data-v=pin]', force=True); pg.wait_for_timeout(600)
    ok(pg.locator('.pm-pop, .pm-sheet').count() == 1, 'opening Host PIN closes Start (one at a time)')
    pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
    pg.click('[data-act=jb5][data-v=start]'); pg.wait_for_selector('.pm-pop.jb5 [data-zone]'); pg.check('.jb5 [data-zone="%s"]' % pick)
    pg.uncheck('.jb5 [data-big]'); pg.click('.jb5 [data-x=go]'); pg.wait_for_timeout(1500)
    j = jb(); ok(j.get('running') is True, 'Jukebox started'); ok(j.get('zoneKey') == pick, 'server plays in the chosen zone %s (got %s)' % (pick, j.get('zoneKey')))
    ok(sent and sent[-1].get('zoneId') == pick and 'deviceIds' not in sent[-1], 'start sent zoneId only')
    ok(not pg.evaluate("fetch('/api/v1/jukebox/zone').then(r=>r.json()).then(z=>z.own)"), 'no Jukebox zone of its own while running')
    pg.reload(); pg.wait_for_timeout(1500); ok(zones[-1]['name'] in pg.inner_text('.pg-jukebox'), 'page shows the zone it plays in')
    pg.click('[data-act=jb5][data-v=start]'); pg.wait_for_timeout(1200); ok(jb().get('running') is False, 'Jukebox stopped')
    ok(not errs, 'no page errors ' + '; '.join(errs)[:200])
    ctx.close()
    # phone
    ctx = b.new_context(viewport={'width': 402, 'height': 874}, is_mobile=True, has_touch=True, user_agent=IPHONE); ctx.add_cookies(cookies)
    pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.add_init_script("try{localStorage.setItem('pm.tipSeen','1')}catch(e){}")
    pg.goto(base + '/#jukebox'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(1500)
    ok(pg.locator('[data-jb5card=run]').count() == 1, 'phone Jukebox page has the start / stop card')
    ok(pg.locator('[data-jb5host=zones], [data-jb5host=start]').count() == 0 and not pg.evaluate(GONE), 'phone page has no inline Jukebox zones / start forms')
    pg.click('[data-jb5card=run] [data-act=jb5][data-v=start]'); pg.wait_for_selector('.pm-sheet .jb5 [data-zone]'); pg.wait_for_timeout(600)
    ok(pg.locator('.pm-sheet, .pm-pop').count() == 1, 'phone: one Start Jukebox bottom sheet')
    if len(sys.argv) > 3: pg.screenshot(path=sys.argv[3] + '/p402-jukebox-start.png')
    pg.click('.pm-sheet [data-x=cancel]'); pg.wait_for_timeout(600)
    ok(pg.locator('.pm-sheet, .pm-pop').count() == 0, 'phone: Cancel closes the sheet')
    ok(not errs, 'phone: no page errors ' + '; '.join(errs)[:200])
    b.close()
print('FAILED %d' % len(fails) if fails else 'ALL PASS'); sys.exit(1 if fails else 0)
