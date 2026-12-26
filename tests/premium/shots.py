# WavWiz Premium screenshots: every desktop screen at 1600x1000 and 1280x720, and the iPhone (3x, standalone). Local test server only.
# Usage: python3 tests/premium/shots.py <base-url> <cookie-jar> <out-dir> [names...]   (names filter by screen name, e.g. home phone-only: p:home)
import sys, os
from playwright.sync_api import sync_playwright
base, jar, out = sys.argv[1], sys.argv[2], sys.argv[3]; only = sys.argv[4:]
os.makedirs(out, exist_ok=True)
cookies = []
for line in open(jar):
    p = line.rstrip('\n').split('\t')
    if len(p) == 7 and not line.startswith('# '): cookies.append({'name': p[5], 'value': p[6], 'domain': 'localhost', 'path': '/'})
DESK = [('home', '#home', None), ('zones', '#zones', None), ('room', '#home', 'openzone'), ('library', '#library', None), ('radio', '#library', 'radio'), ('inputs', '#library', 'inputs'),
        ('queue', '#queue', None), ('scenes', '#scenes', None), ('jukebox', '#jukebox', None), ('nowplaying', '#np', None), ('settings', '#settings', None)]
PHONE = [('home', '#home', None), ('zone-panel', '#home', 'openzone'), ('zone-panel-advanced', '#home', 'advanced'), ('now-playing', '#np', None), ('library', '#library', None), ('queue', '#queue', None),
         ('settings', '#settings', 'acct'), ('zones-speakers', '#zones', None), ('zones-speakers-scrolled', '#zones', 'zscroll')]
SEEN = "try{localStorage.setItem('pm.tipSeen','1')}catch(e){}"        # desktop: no first-time tip in the shots
FIRST = "try{if(!sessionStorage.__t){localStorage.removeItem('pm.tipSeen');sessionStorage.__t=1}}catch(e){}"   # phone: the tip shows once, as in the render
errs = []
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    def run(ctx, items, prefix, init):
        ctx.add_cookies([dict(c, domain='localhost') for c in cookies])
        for name, h, step in items:
            if only and name not in only and prefix.rstrip('-') not in only: continue
            pg = ctx.new_page(); pg.add_init_script(init); pg.on('pageerror', lambda e, n=name: errs.append(prefix + n + ': ' + str(e))); pg.on('console', lambda m, n=name: m.type == 'error' and errs.append(prefix + n + ' console: ' + m.text))
            pg.goto(base + '/' + h); pg.wait_for_selector('html.pm', timeout=15000); pg.wait_for_timeout(1300)
            if step == 'openzone': pg.click('[data-act="openzone"]', position={'x': 30, 'y': 30}); pg.wait_for_timeout(600)
            elif step == 'advanced':
                pg.click('[data-act="openzone"]', position={'x': 30, 'y': 30}); pg.wait_for_timeout(600)
                pg.evaluate("()=>{const s=document.querySelector('.zsheet .sbody');const h=[...s.querySelectorAll('h4.sec')].find(x=>/Advanced/.test(x.textContent));s.scrollTo(0,h.offsetTop-90)}"); pg.wait_for_timeout(400)
            elif step == 'zscroll': pg.evaluate("()=>{const s=document.querySelector('.zsp');s.scrollTo(0,520)}"); pg.wait_for_timeout(400)
            elif step == 'acct': pg.click('[data-act="acct"]'); pg.wait_for_timeout(300)
            elif step: pg.click('[data-lib="%s"]' % step); pg.wait_for_timeout(600)
            pg.screenshot(path='%s/%s%s.png' % (out, prefix, name)); pg.close()
    for w, h, pre in ((1600, 1000, 'desktop-1600-'), (1280, 720, 'desktop-1280-')):
        run(b.new_context(viewport={'width': w, 'height': h}, device_scale_factor=1), DESK, pre, SEEN)
    iphone = dict(pw.devices['iPhone 15 Pro']); iphone['viewport'] = {'width': 393, 'height': 852}; iphone['device_scale_factor'] = 3
    ctx = b.new_context(**iphone)
    ctx.add_init_script("Object.defineProperty(navigator,'standalone',{get:()=>true});const _mm=window.matchMedia;window.matchMedia=q=>/display-mode: *standalone/.test(q)?{matches:true,media:q,addListener(){},removeListener(){},addEventListener(){},removeEventListener(){}}:_mm.call(window,q);")
    run(ctx, PHONE, 'phone-', FIRST)
    b.close()
print('\n'.join(errs) or 'no page errors')

