from playwright.sync_api import sync_playwright
import json
base='http://localhost:47900'; jar='/workspace/programmer/wavwiz-premium-testdata/cj.txt'
cookies=[{'name':p[5],'value':p[6],'domain':'localhost','path':'/'} for p in (l.rstrip('\n').split('\t') for l in open(jar) if not l.startswith('# ')) if len(p)==7]
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
    c=b.new_context(viewport={'width':1280,'height':720}); c.add_cookies(cookies); pg=c.new_page(); errs=[]; pg.on('pageerror',lambda e: errs.append(str(e)))
    puts=[]
    def auth(route):
        r=route.fetch(); j=r.json(); j['role']='control'; route.fulfill(response=r, body=json.dumps(j))
    pg.route('**/api/v1/auth/state', auth)
    pg.on('request', lambda q: puts.append(q.url) if q.method=='PUT' and 'volcap' in q.url else None)
    pg.goto(base+'/'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(1500)
    pg.locator('.room[data-act=openzone]').first.click(); pg.wait_for_timeout(1200)
    t=pg.locator('.sh [data-act=gcap]').first; bb=t.bounding_box(); pg.mouse.click(bb['x']+bb['width']*0.4, bb['y']+bb['height']/2); pg.wait_for_timeout(1200)
    print('non-admin: popover', pg.locator('.pm-pop,.pm-ask,.pm-panel').all_text_contents()[:1], 'PUTs', puts)
    pg.screenshot(path='/workspace/programmer/wavwiz-premium-shots/cap/nonadmin.png')
    pg.keyboard.press('Escape')
    # admin: zone5 Output > Speaker max volume shows the same value
    c2=b.new_context(viewport={'width':1280,'height':720}); c2.add_cookies(cookies); p2=c2.new_page(); p2.on('pageerror',lambda e: errs.append(str(e)))
    p2.goto(base+'/'); p2.wait_for_selector('html.pm'); p2.wait_for_timeout(1500)
    p2.locator('.room[data-act=openzone]').first.click(); p2.wait_for_timeout(1200)
    print('admin panel cap', p2.locator('.caplk').first.text_content().strip())
    sp=p2.locator('.spp [data-act=spkset]').first
    if sp.count(): sp.click(); p2.wait_for_timeout(800)
    print('z5 tabs', p2.locator('[data-z5=tab]').count())
    p2.locator('[data-z5=tab][data-v=output]').first.click(); p2.wait_for_timeout(1200)
    cap=p2.locator('[data-z5r=cap]')
    print('zone5 cap sliders', cap.count(), [x.get_attribute('aria-valuenow') for x in cap.all()])
    p2.screenshot(path='/workspace/programmer/wavwiz-premium-shots/cap/zone5.png')
    print('errors',errs); b.close()
