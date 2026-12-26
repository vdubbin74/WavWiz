from playwright.sync_api import sync_playwright
import os
os.makedirs('/workspace/programmer/wavwiz-premium-shots/cap',exist_ok=True)
base='http://localhost:47900'; jar='/workspace/programmer/wavwiz-premium-testdata/cj.txt'
cookies=[{'name':p[5],'value':p[6],'domain':'localhost','path':'/'} for p in (l.rstrip('\n').split('\t') for l in open(jar) if not l.startswith('# ')) if len(p)==7]
def caps():
    import json,urllib.request
    return None
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
    c=b.new_context(viewport={'width':1280,'height':720}); c.add_cookies(cookies); pg=c.new_page(); errs=[]; pg.on('pageerror',lambda e: errs.append(str(e)))
    pg.add_init_script("try{localStorage.setItem('pm.tipSeen','1')}catch(e){}")
    pg.goto(base+'/'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(1500)
    pg.locator('.room[data-act=openzone]').first.click(); pg.wait_for_timeout(1200)
    t=pg.locator('.sh [data-act=gcap]').first
    print('panel cap controls',pg.locator('[data-act=gcap]').count(), 'label', pg.locator('.caplk').first.text_content().strip())
    bb=t.bounding_box(); pg.mouse.click(bb['x']+bb['width']*0.6, bb['y']+bb['height']/2); pg.wait_for_timeout(1500)
    print('after click 60%:', pg.locator('.caplk').first.text_content().strip(), pg.locator('.caplk').first.get_attribute('class'))
    pg.screenshot(path='/workspace/programmer/wavwiz-premium-shots/cap/panel.png')
    pg.locator('.caplk').first.click(); pg.wait_for_timeout(1200)
    print('after lock toggle:', pg.locator('.caplk').first.text_content().strip(), pg.locator('.caplk').first.get_attribute('class'))
    pg.keyboard.press('Escape')
    pg.locator('[data-go=zones]').first.click(); pg.wait_for_timeout(1200)
    print('zones view caps', pg.locator('[data-act=gcap]').count(), [x.strip() for x in pg.locator('.caplk').all_text_contents()])
    pg.screenshot(path='/workspace/programmer/wavwiz-premium-shots/cap/zones.png')
    print('errors',errs)
    b.close()
