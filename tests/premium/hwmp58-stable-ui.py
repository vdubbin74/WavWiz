"""HWMP-58: polled pages must not rebuild. Over 3+ live refresh cycles (each with a real markup change: the zone volume moves) the <img> / cover nodes stay the SAME
elements with the same src / cover, and the scroll position of the page does not move. Pages: Home, Queue, Jukebox, Settings, Now Playing on phone and desktop.
Usage: hwmp58-stable-ui.py [base] [cookiejar] [shotdir]"""
import sys, os, json, urllib.request
from playwright.sync_api import sync_playwright
base = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:47950'
jar = sys.argv[2] if len(sys.argv) > 2 else '/workspace/programmer/wavwiz-premium-testdata/cj.txt'
cookies = [{'name': p[5], 'value': p[6], 'domain': 'localhost', 'path': '/'} for p in (l.rstrip('\n').split('\t') for l in open(jar) if not l.startswith('# ')) if len(p) == 7]
def api(method, path, body=None):
    h = {'Cookie': '; '.join(c['name'] + '=' + c['value'] for c in cookies), 'Origin': base, 'Content-Type': 'application/json'}
    req = urllib.request.Request(base + '/api/v1' + path, method=method, headers=h, data=json.dumps(body).encode() if body is not None else None)
    raw = urllib.request.urlopen(req).read(); return json.loads(raw) if raw else None
UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
fails = []; errs = []
def ok(c, w):
    print(('OK  ' if c else 'FAIL') + ' ' + w)
    if not c: fails.append(w.split(':')[0])
TAG = """()=>{const els=[...document.querySelectorAll('img, [style*="--cover"], [style*="/api/v1/art"]')]; window.__tag=els.map((e,i)=>{e.__tid=i; return [e, e.getAttribute('src'), e.getAttribute('style')]}); return els.length}"""
CHK = """()=>{let moved=0, gone=0, changed=0; window.__tag.forEach(([e,src,st],i)=>{ if(!e.isConnected||e.__tid!==i){gone++;return} if(e.getAttribute('src')!==src||e.getAttribute('style')!==st) changed++ }); return {n:window.__tag.length, gone, changed, renders: window.__pmRenders||0}}"""
SCROLLER = """()=>{const c=[document.querySelector('.scr > .pg'), document.querySelector('main.main'), document.documentElement].filter(Boolean)[0]; return c}"""
Z = '?zoneId=' + api('GET', '/groups')[0]['playbackId'].replace(':', '%3A')
ids = [t['id'] for t in api('GET', '/library/tracks?limit=40')][:14]
api('POST', '/stream/play' + Z, {'ids': ids, 'index': 0})
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    for tag, phone in (('phone', True), ('desktop', False)):
        for route in ('home', 'queue', 'jukebox', 'settings', 'np'):
            c = (b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, user_agent=UA) if phone else b.new_context(viewport={'width': 1280, 'height': 760}))
            c.add_cookies(cookies); pg = c.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
            pg.add_init_script("try{localStorage.setItem('pm.tipSeen','1')}catch(e){}")
            pg.goto(base + '/#' + route); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(2500)
            n = pg.evaluate(TAG)
            sc = pg.evaluate_handle(SCROLLER)
            pg.evaluate("e=>{e.scrollTop=260}", sc); pg.wait_for_timeout(300)
            top0 = pg.evaluate("e=>e.scrollTop", sc)
            r0 = pg.evaluate(CHK)['renders']
            for i in range(4):   # a real markup change every cycle: play / pause flips the mini player, bar and Up next
                
                # Home: a paused zone card legitimately drops its blurred cover (and greys the thumbnail), so Home keeps playing and only the volume moves
                if route != 'home': api('POST', '/stream/' + ('pause' if i % 2 == 0 else 'resume') + Z, {})
                api('PATCH', '/zones/1', {'volume': 20 + i * 3}); pg.wait_for_timeout(1500)
            r = pg.evaluate(CHK); top1 = pg.evaluate("e=>e.scrollTop", sc)
            ok(r['gone'] == 0 and r['changed'] == 0, '%s %s: %d image/cover nodes identical across 4 refreshes (renders +%d, gone %d, changed %d)' % (tag, route, n, r['renders'] - r0, r['gone'], r['changed']))
            ok(abs(top1 - top0) <= 2, '%s %s: scroll position unchanged (%s -> %s)' % (tag, route, top0, top1))
            c.close()
    api('PATCH', '/zones/1', {'volume': 25}); api('POST', '/stream/resume' + Z, {})
    b.close()
print('page errors:', errs[:3]); print('RESULT', 'PASS' if not fails and not errs else 'FAIL %s' % fails)
sys.exit(1 if fails or errs else 0)
