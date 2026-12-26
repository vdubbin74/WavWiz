# WavWiz Premium r5 first-sound UI check + shots (fresh, empty data folder on port 47990; claim the setup first with curl -c cj.txt -d '{"password":...}' /api/v1/auth/setup). Needs /tmp/roots.json = the music-folder list. Local test server only.

import json
from playwright.sync_api import sync_playwright
OUT='/workspace/programmer/wavwiz-premium-shots/r5'
B='http://localhost:47990'
def cookies():
    out=[]
    for l in open('/workspace/programmer/wavwiz-premium-fresh/cj.txt'):
        p=l.rstrip('\n').split('\t')
        if len(p)==7: out.append({'name':p[5],'value':p[6],'domain':'localhost','path':'/'})
    return out
IPH='Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'
def shot(pg,n): pg.wait_for_timeout(700); pg.screenshot(path=f'{OUT}/{n}.png'); print('shot',n)
roots=json.load(open('/tmp/roots.json'))
with sync_playwright() as pw:
    br=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
    ctx=br.new_context(viewport={'width':1600,'height':1000}); ctx.add_cookies(cookies()); pg=ctx.new_page(); errs=[]; pg.on('pageerror',lambda e: errs.append(str(e)))
    pg.goto(B+'/#home'); pg.wait_for_timeout(2000); shot(pg,'d1600-first-sound-add-music')
    b=pg.locator('.firsts [data-what=library]').bounding_box(); pg.mouse.click(b['x']+20,b['y']+10); pg.wait_for_timeout(1000); shot(pg,'d1600-music-folders')
    pg.fill('.pm-pop [name=path]', roots[0]['path']); pg.evaluate("document.querySelector('.pm-pop [data-x=add]').click()"); pg.wait_for_timeout(6000); shot(pg,'d1600-music-folders-added')
    pg.evaluate("document.querySelectorAll('.pm-pop,.pm-sheet').forEach(p=>p.remove())"); pg.reload(); pg.wait_for_timeout(2500); shot(pg,'d1600-first-sound-make-zone')
    print('errors',errs[:3]); ctx.close()
    ctx=br.new_context(viewport={'width':393,'height':852},device_scale_factor=2,user_agent=IPH,is_mobile=True,has_touch=True); ctx.add_cookies(cookies()); pg=ctx.new_page()
    pg.goto(B+'/#library'); pg.wait_for_timeout(2000); shot(pg,'phone-first-sound')
    pg.evaluate("document.querySelector('[data-act=libtools]')?.click()"); pg.wait_for_timeout(300)
    pg.evaluate("[...document.querySelectorAll('.pm-pop div')].find(d=>/Music folders/.test(d.textContent))?.click()"); pg.wait_for_timeout(800)
    pg.evaluate("document.querySelector('[data-what=library]')?.click()"); shot(pg,'phone-music-folders')
    ctx.close(); br.close()
