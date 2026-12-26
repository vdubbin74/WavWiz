"""Dec 13 2026 (Trevor, iPhone Home Screen app): after rotating the phone nothing worked until the app was reopened.
Rotates portrait > landscape > portrait (390x844 <> 844x390) on several routes. Landscape shows only the "Turn your phone upright" cover
(nothing tappable underneath); back in portrait the document is at 0,0 even if it was scrolled (iOS), nothing covers the page, and tabs, buttons
and scrolling work, with no page errors. Usage: phone-rotate.py [base] [cookiejar] [shotdir]"""
import sys, os
from playwright.sync_api import sync_playwright
base = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:47900'
jar = sys.argv[2] if len(sys.argv) > 2 else '/workspace/programmer/wavwiz-premium-testdata/cj.txt'
shots = sys.argv[3] if len(sys.argv) > 3 else '/workspace/programmer/wavwiz-premium-shots/rotate'
os.makedirs(shots, exist_ok=True)
cookies = [{'name': p[5], 'value': p[6], 'domain': 'localhost', 'path': '/'} for p in (l.rstrip('\n').split('\t') for l in open(jar) if not l.startswith('# ')) if len(p) == 7]
UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
P, L = {'width': 390, 'height': 844}, {'width': 844, 'height': 390}
fails = []; errs = []
def ok(c, w):
    print(('OK  ' if c else 'FAIL') + ' ' + w)
    if not c: fails.append(w.split(':')[0])
# what is on top at the centre and at the tab bar; a full-screen layer that is not page content means everything is blocked
TOP = """() => { const pick = (x, y) => { const e = document.elementFromPoint(x, y); return e ? (e.tagName.toLowerCase() + '.' + [...e.classList].join('.')).slice(0, 60) : null; };
  const W = innerWidth, Hh = innerHeight; return { handset: document.documentElement.classList.contains('handset'), centre: pick(W / 2, Hh / 2),
  tab: pick(W / 2, Hh - 20), lock: getComputedStyle(document.body).overflow + '/' + getComputedStyle(document.body).position,
  covers: [...document.querySelectorAll('body *')].filter(e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return (s.position === 'fixed' || s.position === 'absolute') && r.width >= W * .95 && r.height >= Hh * .95 && s.pointerEvents !== 'none' && s.visibility !== 'hidden' && +s.opacity < .05; }).map(e => e.tagName + '.' + e.className).slice(0, 3) }; }"""
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    c = b.new_context(viewport=P, is_mobile=True, has_touch=True, user_agent=UA); c.add_cookies(cookies); pg = c.new_page()
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.add_init_script("try{localStorage.setItem('pm.tipSeen','1')}catch(e){}")
    pg.goto(base + '/'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(1500)
    def rotate(vp, label):
        land = vp['width'] > vp['height']
        if land:   # what iOS standalone does on a rotation: the document ends up scrolled
            pg.evaluate("() => { document.documentElement.style.height = '2000px'; scrollTo(0, 300); }")
        pg.set_viewport_size(vp)
        pg.evaluate("() => { try { dispatchEvent(new Event('orientationchange')); } catch (e) {} }")
        pg.wait_for_timeout(1100)
        if land:
            pg.evaluate("() => { document.documentElement.style.height = ''; }")
            cov = pg.evaluate("() => { const s = getComputedStyle(document.body, '::after'); return { content: s.content, pos: s.position, vis: [...document.body.children].filter(e => getComputedStyle(e).visibility === 'visible').length, hit: (document.elementFromPoint(innerWidth / 2, innerHeight - 20) || {}).tagName } }")
            print('    ', label, cov)
            ok('upright' in cov['content'] and cov['pos'] == 'fixed', label + ': shows the Turn your phone upright cover')
            ok(cov['vis'] == 0 and cov['hit'] in ('BODY', 'HTML'), label + ': nothing tappable under the cover')
            return cov
        t = pg.evaluate(TOP); sy = pg.evaluate("scrollY + (document.scrollingElement || {}).scrollTop")
        print('    ', label, t, 'scrollY', sy)
        ok(t['handset'], label + ': phone layout'); ok(not t['covers'], label + ': no invisible layer over the page')
        ok(sy == 0, label + ': document back at the top (taps land where they are drawn)')
        ok((t['tab'] or '').startswith('nav') or 'tabs' in (t['tab'] or '') or label.startswith(('now playing', 'zone sheet')), label + ': tab bar is what is under the bottom of the screen')
        return t
    for route in ['home', 'library', 'queue', 'settings']:
        pg.locator('[data-go=%s]' % route).first.tap(); pg.wait_for_timeout(700)
        rotate(L, route + ' landscape'); pg.screenshot(path=shots + '/%s-landscape.png' % route)
        rotate(P, route + ' back to portrait')
        nxt = 'library' if route != 'library' else 'queue'
        pg.locator('[data-go=%s]' % nxt).first.tap(); pg.wait_for_timeout(600)
        ok(pg.locator('[data-go=%s].on' % nxt).count() > 0, route + ' after rotating: tab tap works (' + nxt + ')')
        pg.locator('[data-go=%s]' % route).first.tap(); pg.wait_for_timeout(500)
    # a real button after rotating: the mini player opens Now Playing and closes again
    pg.locator('[data-go=home]').first.tap(); pg.wait_for_timeout(500); rotate(L, 'home L'); rotate(P, 'home P')
    if pg.locator('.mp[data-act=np]').count():
        pg.locator('.mp[data-act=np]').first.tap(); pg.wait_for_timeout(800)
        ok(pg.locator('[data-act=closenp]').count() > 0, 'after rotating: mini player opens Now Playing')
        pg.locator('[data-act=closenp]').first.tap(); pg.wait_for_timeout(700)
        ok(pg.locator('[data-act=closenp]').count() == 0, 'after rotating: Now Playing closes')
    # open Now Playing and a zone sheet, rotate with them open, close, then use the app
    pg.locator('[data-go=home]').first.tap(); pg.wait_for_timeout(600)
    if pg.locator('[data-act=np]').count():
        pg.locator('[data-act=np]').first.tap(); pg.wait_for_timeout(700); rotate(L, 'now playing open landscape'); rotate(P, 'now playing open portrait')
        if pg.locator('[data-act=closenp]').count(): pg.locator('[data-act=closenp]').first.tap(); pg.wait_for_timeout(600)
    if pg.locator('[data-act=openzone]').count():
        pg.locator('[data-act=openzone]').first.tap(); pg.wait_for_timeout(700); rotate(L, 'zone sheet open landscape'); rotate(P, 'zone sheet open portrait')
        if pg.locator('[data-act=closezone]').count(): pg.locator('[data-act=closezone]').first.click(position={'x': 10, 'y': 10}, force=True); pg.wait_for_timeout(600)
    for i in range(3): rotate(L, 'spin %d L' % i); rotate(P, 'spin %d P' % i)
    pg.locator('[data-go=library]').first.tap(); pg.wait_for_timeout(800)
    y0 = pg.evaluate("(document.scrollingElement||document.body).scrollTop + Math.max(0,...[...document.querySelectorAll('*')].filter(e=>e.scrollHeight>e.clientHeight+20 && /auto|scroll/.test(getComputedStyle(e).overflowY)).map(e=>e.scrollTop))")
    pg.mouse.move(195, 500); pg.mouse.wheel(0, 600); pg.wait_for_timeout(600)
    y1 = pg.evaluate("(document.scrollingElement||document.body).scrollTop + Math.max(0,...[...document.querySelectorAll('*')].filter(e=>e.scrollHeight>e.clientHeight+20 && /auto|scroll/.test(getComputedStyle(e).overflowY)).map(e=>e.scrollTop))")
    ok(y1 > y0, 'after rotating: Library scrolls (%s -> %s)' % (y0, y1))
    pg.screenshot(path=shots + '/after-spins.png')
    b.close()
print('page errors', errs[:3])
print('RESULT', 'PASS' if not fails and not errs else 'FAIL ' + ', '.join(sorted(set(fails))))
sys.exit(1 if fails or errs else 0)
