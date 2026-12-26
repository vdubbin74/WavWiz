# WavWiz Premium r5 phone checks + shots: Library (pills, list, search), the editors as bottom sheets (scene with speaker-profile picker, alarm, smart playlist, tag editor).
# Local test server only. Creates and removes a test speaker profile and a test scene.
# Usage: python3 tests/premium/phone5-ui.py <base-url> <cookie-jar> [shot-dir]
import sys, json
from playwright.sync_api import sync_playwright
base, jar = sys.argv[1], sys.argv[2]; out = sys.argv[3] if len(sys.argv) > 3 else None
cookies = [{'name': p[5], 'value': p[6], 'domain': 'localhost', 'path': '/'} for p in (l.rstrip('\n').split('\t') for l in open(jar) if not l.startswith('# ')) if len(p) == 7]
fails = []
def ok(c, m): (None if c else fails.append(m)); print(('PASS ' if c else 'FAIL ') + m)
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    iph = dict(pw.devices['iPhone 15 Pro']); iph['viewport'] = {'width': 393, 'height': 852}; iph['device_scale_factor'] = 2
    ctx = b.new_context(**iph); ctx.add_cookies(cookies)
    ctx.add_init_script("Object.defineProperty(navigator,'standalone',{get:()=>true});try{localStorage.setItem('pm.tipSeen','1')}catch(e){}")
    pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    shot = lambda n: pg.screenshot(path=out + '/phone-' + n + '.png') if out else None
    J = lambda u, m='GET', body=None: pg.evaluate("([u,m,b])=>fetch('/api/v1'+u,{method:m,headers:{'content-type':'application/json'},body:b?JSON.stringify(b):undefined}).then(r=>r.json().catch(()=>({})))", [u, m, body])
    def sheet_ok(sel, name):
        r = pg.evaluate("(s)=>{const e=document.querySelector(s); if(!e) return null; const r=e.getBoundingClientRect(); return {l:r.left,r:r.right,t:r.top,b:r.bottom,w:innerWidth,h:innerHeight}}", sel)
        ok(r is not None, name + ' opens')
        if r: ok(r['l'] >= -1 and r['r'] <= r['w'] + 1 and r['b'] <= r['h'] + 1 and r['t'] >= 0, name + ' fits the phone screen (%s)' % {k: round(v) for k, v in r.items()}); ok(r['b'] >= r['h'] - 12, name + ' is anchored to the bottom')
    pg.goto(base + '/#library'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(1500)
    shot('library-pills')
    ok(pg.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), 'library: no sideways scroll')
    pg.evaluate("document.querySelector('[data-pill=artists]')?.click()"); pg.wait_for_timeout(800); shot('library-artists')
    pg.evaluate("document.querySelector('[data-pill=recent]')?.click()"); pg.wait_for_timeout(800); shot('library-recent')
    pg.evaluate("document.querySelector('[data-pill=albums]')?.click()"); pg.wait_for_timeout(500)
    pg.evaluate("document.querySelector('[data-act=libtools]')?.click()"); pg.wait_for_timeout(500); shot('library-tools-menu')
    pg.keyboard.press('Escape'); pg.mouse.click(10, 10); pg.wait_for_timeout(200)
    pg.goto(base + '/#settings'); pg.reload(); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(1500)
    pg.evaluate("document.querySelector('[data-act=classic][data-what=scenes]').click()"); pg.wait_for_selector('.ph5sc'); pg.wait_for_timeout(600); shot('scenes-schedules')
    ok(pg.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), 'scenes page: no sideways scroll')
    # scene editor with a speaker profile
    z = J('/zones'); pid = next((q['id'] for q in J('/profiles') if q['name'] == 'ZZ Test profile'), None) or J('/profiles', 'POST', {'name': 'ZZ Test profile', 'zoneId': z[0]['id']}).get('id')
    ok(pid is not None, 'test speaker profile exists')
    n0 = len(J('/scenes'))
    pg.evaluate("document.querySelector('[data-act=sc5new]').click()"); pg.wait_for_selector('.sc5 [data-n]'); pg.wait_for_timeout(500)
    sheet_ok('.pm-sheet-c.sc5', 'scene editor sheet')
    ok(pg.locator('.sc5 .sc5p').count() >= 1, 'scene editor shows the speaker profile picker')
    pg.fill('.sc5 [data-n]', 'ZZ Phone scene'); shot('scene-editor-top'); pg.evaluate("([v])=>{const e=document.querySelector('.sc5 .sc5p'); e.value=v; e.dispatchEvent(new Event('change',{bubbles:true}))}", [str(pid)]); pg.wait_for_timeout(200); shot('scene-editor')
    pg.evaluate("document.querySelector('.sc5 [data-x=save]').click()"); pg.wait_for_timeout(900)
    sc = [x for x in J('/scenes') if x['name'] == 'ZZ Phone scene']; ok(len(sc) == 1, 'scene saved on the phone')
    ok(sc and any(m.get('profileId') == pid for m in sc[0].get('members', [])), 'scene stores the chosen speaker profile')
    if sc:
        pg.evaluate("document.querySelector('[data-act=sc5edit][data-id=\"%d\"]').click()" % sc[0]['id']); pg.wait_for_selector('.sc5 [data-n]'); pg.wait_for_timeout(400)
        ok(pg.evaluate("document.querySelector('.sc5 .sc5p').value") == str(pid), 'edit shows the saved profile'); shot('scene-editor-2')
        pg.evaluate("document.querySelector('.sc5 [data-x=del]').click()"); pg.evaluate("document.querySelector('.sc5 [data-x=del]').click()"); pg.wait_for_timeout(900)
        ok(len(J('/scenes')) == n0, 'test scene deleted')
    if pid: J('/profiles/%d' % pid, 'DELETE')
    # alarm editor
    pg.evaluate("document.querySelector('[data-act=sch5][data-k=play]').click()"); pg.wait_for_timeout(1200)
    sheet_ok('.pm-sheet-c.al5', 'alarm editor sheet'); shot('alarm-schedule-editor')
    pg.evaluate("document.querySelector('.pm-sheet .pm-pn-x')?.click()"); pg.wait_for_timeout(300)
    # identity + Settings > Jukebox page
    pg.goto(base + '/#settings'); pg.reload(); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(1500)
    acct = pg.inner_text('.acct'); ok('Trevor · Admin' in acct and 'Browser 127' not in acct, 'phone Settings shows the person and role: ' + acct.replace(chr(10), ' | ')[:80])
    pg.evaluate("document.querySelector('[data-act=classic][data-what=jukeboxpage]').click()"); pg.wait_for_timeout(1800)
    ok(pg.locator('.jb5pg [data-dev]').count() >= 2 and 'Start Jukebox' in pg.inner_text('.jb5pg'), 'phone Jukebox page: zones + start forms'); shot('jukebox-zones')
    ok(pg.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), 'jukebox page: no sideways scroll')
    # smart playlist editor
    pg.goto(base + '/#library'); pg.reload(); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(1500)
    pg.evaluate("document.querySelector('[data-act=libtools]').click()"); pg.wait_for_timeout(400)
    pg.evaluate("[...document.querySelectorAll('.pm-pop [data-i]')].find(d=>/smart playlist/i.test(d.textContent))?.click()"); pg.wait_for_timeout(1000)
    sheet_ok('dialog.pm-dlg-sheet[open]', 'smart playlist editor sheet'); shot('smart-playlist-editor')
    pg.evaluate("document.querySelector('dialog[open] .ww-close, dialog[open] [data-x=cancel]')?.click()"); pg.wait_for_timeout(300)
    # tag editor from a song row's context menu
    pg.evaluate("document.querySelector('[data-pill=folders]')?.click()"); pg.wait_for_timeout(900)
    for _ in range(4):
        if pg.locator('[data-lb5=track]').count(): break
        pg.locator('[data-lb5=folder]').first.click(); pg.wait_for_timeout(700)
    shot('library-folder-songs')
    pg.evaluate("document.querySelector('[data-lb5=track]')?.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:200,clientY:400}))"); pg.wait_for_timeout(500)
    pg.evaluate("[...document.querySelectorAll('.pm-pop [data-i], .pm-sheet [data-i]')].find(d=>/Edit tags/.test(d.textContent))?.click()"); pg.wait_for_timeout(1200)
    sheet_ok('dialog.pm-dlg-sheet[open]', 'tag editor sheet'); shot('tag-cover-editor')
    pg.evaluate("document.querySelector('dialog[open] .ww-close')?.click()")
    ok(not errs, 'no page errors ' + '; '.join(errs)[:200])
    b.close()
print('FAILED %d' % len(fails) if fails else 'ALL PASS'); sys.exit(1 if fails else 0)
