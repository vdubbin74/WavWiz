# WavWiz Premium r5 scene editor + alarm/schedule editor popovers (sched5.js): create, edit, delete a test scene (local test server only).
# Usage: python3 tests/premium/sched5-ui.py <base-url> <cookie-jar> [shot-dir]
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
    scenes = lambda: pg.evaluate("fetch('/api/v1/scenes').then(r=>r.json())")
    pg.goto(base + '/#scenes'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(1200)
    n0 = len(scenes())
    pg.click('[data-act=sc5new]'); pg.wait_for_selector('.sc5 [data-n]'); pg.fill('.sc5 [data-n]', 'ZZ Test scene')
    pg.locator('.sc5 [data-ic]').nth(2).click(); pg.wait_for_timeout(150); ok(pg.input_value('.sc5 [data-n]') == 'ZZ Test scene', 'name kept across redraw')
    pg.locator('.sc5 [data-on]').first.click(); pg.wait_for_timeout(150)
    pg.click('.sc5 [data-x=save]'); pg.wait_for_timeout(900)
    sc = [x for x in scenes() if x['name'] == 'ZZ Test scene']; ok(len(sc) == 1, 'new scene saved'); ok(sc and sc[0].get('icon') == '🎉', 'icon saved')
    if sc:
        pg.click('[data-act=sc5edit][data-id="%d"]' % sc[0]['id']); pg.wait_for_selector('.sc5 [data-n]'); pg.wait_for_timeout(300)
        ok(pg.input_value('.sc5 [data-n]') == 'ZZ Test scene', 'edit opens with the scene'); shot('scene-editor')
        pg.click('.sc5 [data-x=del]'); pg.click('.sc5 [data-x=del]'); pg.wait_for_timeout(900); ok(len(scenes()) == n0, 'scene deleted')
    ok(pg.locator('.tabs2').count() == 0, 'Scenes page: no stub tabs')
    pg.click('[data-act=sch5][data-k=play]'); pg.wait_for_timeout(1200)
    ok(pg.locator('.pm-panel.al5').count() == 1, 'alarm editor opens as anchored popover'); shot('alarm-schedule-editor')
    bb = pg.evaluate("(()=>{const r=document.querySelector('.pm-panel.al5').getBoundingClientRect();return [r.left,r.top,r.right,r.bottom,innerWidth,innerHeight]})()")
    ok(bb[0] >= 0 and bb[1] >= 0 and bb[2] <= bb[4] and bb[3] <= bb[5], 'alarm editor fully on screen %s' % [round(x) for x in bb])
    labs = pg.evaluate("[...document.querySelectorAll('.al5 .lb2, .al5 .al5row b')].map(e=>e.textContent.trim())")
    want = ['What should happen?', 'What to play', 'Which zone', 'Time (server clock)', 'Days', 'Stop by itself', 'Snooze', 'Enabled']
    ok([l for l in labs if l in want] == want, 'alarm editor order ' + ' / '.join(labs))
    ok(pg.locator('.al5 [data-f=fade]').count() == 1, 'alarm editor has Fade-in')
    ok([t.strip() for t in pg.locator('.al5 .al5f .btn').all_inner_texts()] == ['Test now', 'Cancel', 'Save'], 'new alarm buttons: Test now / Cancel / Save')
    pg.click('.pm-panel.al5 .pm-pn-x'); pg.wait_for_timeout(300)
    # a stop schedule: create, switch off from the list, delete from the editor
    pg.click('[data-act=sch5][data-k=scene]'); pg.wait_for_selector('.pm-panel.al5'); pg.fill('.al5 [data-f=name]', 'ZZ Test stop')
    pg.click('.al5 [data-seg=action] [data-v=stop]'); pg.wait_for_timeout(150); pg.click('.al5 [data-x=save]'); pg.wait_for_timeout(1200)
    rows = lambda: [x for x in pg.evaluate("fetch('/api/v1/schedules').then(r=>r.json())") if x['name'] == 'ZZ Test stop']
    z = rows(); ok(len(z) == 1 and z[0]['action'] == 'stop' and z[0]['enabled'], 'stop schedule saved (enabled)')
    if z:
        pg.click('[data-act=sch5on][data-id="%d"]' % z[0]['id']); pg.wait_for_timeout(900); ok(rows()[0]['enabled'] is False, 'list switch turns it off')
        pg.click('.al5s[data-id="%d"] .grow' % z[0]['id']); pg.wait_for_selector('.pm-panel.al5'); pg.wait_for_timeout(300)
        ok([t.strip() for t in pg.locator('.al5 .al5f .btn').all_inner_texts()][:2] == ['Test now', 'Delete…'], 'edit shows Test now / Delete')
        pg.click('.al5 [data-x=del]'); pg.click('.al5 [data-x=del]'); pg.wait_for_timeout(1000); ok(not rows(), 'schedule deleted')
    ok(not errs, 'no page errors ' + '; '.join(errs)[:200])
    b.close()
print('FAILED %d' % len(fails) if fails else 'ALL PASS'); sys.exit(1 if fails else 0)
