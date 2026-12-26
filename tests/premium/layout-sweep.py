"""Layout sweep: every main route at 1280 CSS px (Trevor's 65" TV at 300%) and on an iPhone (390x844). Flags sideways overflow and visible
controls pushed past the right edge; saves small JPGs. Usage: layout-sweep.py [base] [cookiejar] [outdir]"""
import sys, os
from playwright.sync_api import sync_playwright
base = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:47900'
jar = sys.argv[2] if len(sys.argv) > 2 else '/workspace/programmer/wavwiz-premium-testdata/cj.txt'
out = sys.argv[3] if len(sys.argv) > 3 else '/workspace/programmer/wavwiz-premium-shots/sweep'
os.makedirs(out, exist_ok=True)
cookies = [{'name': p[5], 'value': p[6], 'domain': 'localhost', 'path': '/'} for p in (l.rstrip('\n').split('\t') for l in open(jar) if not l.startswith('# ')) if len(p) == 7]
UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
CHECK = """() => { const W = innerWidth; const bad = [...document.querySelectorAll('button,.btn,[data-act],[data-go],input,.chip')].filter(e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e);
  if (!r.width || s.visibility === 'hidden' || e.closest('[hidden],.hscroll,.chips,.rowscroll,.shelf,.tabs5,.seg')) return false; let p = e.parentElement; while (p) { const o = getComputedStyle(p).overflowX; if (o === 'auto' || o === 'scroll') return false; p = p.parentElement; } return r.right > W + 1; })
  .map(e => (e.className || e.tagName).toString().slice(0, 40)); return { sx: document.documentElement.scrollWidth - W, bad: bad.slice(0, 4) }; }"""
fails = []; errs = []
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    for dev, kw, routes in [('desk1280', dict(viewport={'width': 1280, 'height': 720}), ['home', 'library', 'queue', 'scenes', 'jukebox', 'settings', 'zones', 'help']),
                            ('phone', dict(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, user_agent=UA, device_scale_factor=2), ['home', 'library', 'queue', 'settings', 'zones'])]:
        c = b.new_context(**kw); c.add_cookies(cookies); pg = c.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.add_init_script("try{localStorage.setItem('pm.tipSeen','1')}catch(e){}")
        pg.goto(base + '/'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(1500)
        for r in routes:
            loc = pg.locator('[data-go=%s]' % r).first
            if loc.count() == 0 and dev == 'phone': pg.locator('[data-go=settings]').first.click(); pg.wait_for_timeout(500); loc = pg.locator('[data-go=%s]' % r).first
            if loc.count() == 0: print('skip', dev, r); continue
            loc.click(); pg.wait_for_timeout(900); res = pg.evaluate(CHECK)
            good = res['sx'] <= 1 and not res['bad']; print(('OK  ' if good else 'FAIL'), dev, r, res)
            if not good: fails.append(dev + ' ' + r)
            pg.screenshot(path='%s/%s-%s.jpg' % (out, dev, r), type='jpeg', quality=55)
        c.close()
    b.close()
print('page errors', errs[:3]); print('RESULT', 'PASS' if not fails and not errs else 'FAIL ' + ', '.join(fails)); sys.exit(1 if fails or errs else 0)
