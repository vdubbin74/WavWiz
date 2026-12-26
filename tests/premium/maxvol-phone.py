from playwright.sync_api import sync_playwright
import sys,json,urllib.request
base='http://localhost:47900'; jar='/workspace/programmer/wavwiz-premium-testdata/cj.txt'
cookies=[{'name':p[5],'value':p[6],'domain':'localhost','path':'/'} for p in (l.rstrip('\n').split('\t') for l in open(jar) if not l.startswith('# ')) if len(p)==7]
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
    c=b.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True,device_scale_factor=3); c.add_cookies(cookies); pg=c.new_page(); errs=[]; pg.on('pageerror',lambda e: errs.append(str(e)))
    pg.add_init_script("try{localStorage.setItem('pm.tipSeen','1')}catch(e){}")
    pg.goto(base+'/'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(1500)
    pg.locator('[data-go=home]').first.tap(); pg.wait_for_timeout(800); print('route', pg.evaluate('location.hash'), [x.strip() for x in pg.locator('.zc').all_text_contents()][:5]); pg.wait_for_timeout(1200)
    print('phone cap controls visible before open', pg.locator('[data-act=gcap]:visible').count())
    oz=pg.locator('.zc[data-act=openzone]')
    print('zones', oz.count())
    if oz.count(): oz.first.tap(); pg.wait_for_timeout(1200)
    print('phone sheet caps', pg.locator('.zsheet [data-act=gcap]').count(), [x.strip() for x in pg.locator('.caplk').all_text_contents()])
    t=pg.locator('.zsheet [data-act=gcap]').first
    if t.count():
        bb=t.bounding_box(); pg.touchscreen.tap(bb['x']+bb['width']*0.85, bb['y']+bb['height']/2); pg.wait_for_timeout(1500)
        print('after tap 85%:', pg.locator('.caplk').first.text_content().strip(), pg.locator('.caplk').first.get_attribute('class'))
        pg.screenshot(path='/workspace/programmer/wavwiz-premium-shots/cap/phone-sheet.png')
    print('errors',errs)
    b.close()
