"""Dec 13 2026 (Trevor, iPhone: no album art on Now Playing). The art came from item.id (the queue row id) instead of the track (refId), and
remote-library covers were never used. Checks Now Playing art on phone and desktop for a local track and a remote-library track (mocked
stream), and that a track without art shows the placeholder. Usage: np-art.py [base] [cookiejar] [shotdir]"""
import sys, os, json, base64
from playwright.sync_api import sync_playwright
base = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:47900'
jar = sys.argv[2] if len(sys.argv) > 2 else '/workspace/programmer/wavwiz-premium-testdata/cj.txt'
shots = sys.argv[3] if len(sys.argv) > 3 else '/workspace/programmer/wavwiz-premium-shots/np-art'
os.makedirs(shots, exist_ok=True)
cookies = [{'name': p[5], 'value': p[6], 'domain': 'localhost', 'path': '/'} for p in (l.rstrip('\n').split('\t') for l in open(jar) if not l.startswith('# ')) if len(p) == 7]
UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
PNG = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==')
REMOTE_ART = "/api/v1/remote/nav1/art/al-7 (Deluxe)'s"
CASES = {
  'local': {'id': 987654, 'kind': 'track', 'refId': 49, 'title': 'Local song', 'artist': 'A', 'album': 'Directionless EP', 'artUrl': None},
  'remote': {'id': 987655, 'kind': 'remote', 'refId': None, 'title': 'Remote song', 'artist': 'B', 'album': 'Deluxe', 'artUrl': REMOTE_ART},
  'noart': {'id': 987656, 'kind': 'track', 'refId': 999999, 'title': 'No art song', 'artist': 'C', 'album': 'None', 'artUrl': None},
}
fails = []; errs = []
def ok(c, w):
    print(('OK  ' if c else 'FAIL') + ' ' + w)
    if not c: fails.append(w.split(':')[0])
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    for dev in ['phone', 'desktop']:
        for name, item in CASES.items():
            kw = dict(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, user_agent=UA) if dev == 'phone' else dict(viewport={'width': 1280, 'height': 720})
            c = b.new_context(**kw); c.add_cookies(cookies); pg = c.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
            pg.add_init_script("try{localStorage.setItem('pm.tipSeen','1')}catch(e){}")
            got = []
            def mk(item):
                return lambda route: stream(route, item)
            def stream(route, item):
                r = route.fetch(); d = r.json(); d['now'] = dict(d.get('now') or {}, state='playing', item=item, positionMs=1000, durationMs=200000)
                route.fulfill(response=r, body=json.dumps(d), headers=dict(r.headers, **{'content-type': 'application/json'}))
            c.route('**/api/v1/stream*', mk(item))
            c.route('**/api/v1/remote/nav1/art/**', lambda route: (got.append(route.request.url), route.fulfill(status=200, body=PNG, content_type='image/png')))
            c.on('response', lambda r: got.append((r.url, r.status, r.headers.get('content-type'))) if '/api/v1/art/track/' in r.url else None)
            pg.goto(base + '/'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(1500)
            if dev == 'phone': pg.locator('.mp[data-act=np]').first.tap()
            else: pg.locator('.bar [data-act=np]').first.click()
            pg.wait_for_timeout(1500)
            sel = '.cov'
            bg = pg.evaluate("s => { const e = document.querySelector(s); return e ? getComputedStyle(e).backgroundImage + ' ' + getComputedStyle(e, '::after').backgroundImage + ' ' + (e.getAttribute('style') || '') : null }", sel)
            pg.screenshot(path='%s/%s-%s.jpg' % (shots, dev, name), quality=60, type='jpeg')
            lab = '%s %s' % (dev, name)
            ok(bg is not None and 'linear-gradient' in bg, lab + ': cover sits on the placeholder: ' + str(bg)[:150])
            if name == 'local':
                ok('/api/v1/art/track/49' in (bg or '') and '987654' not in (bg or ''), lab + ': uses the track (refId 49), not the queue row id')
                ok(any(isinstance(g, tuple) and '/art/track/49' in g[0] and g[1] == 200 and 'image' in (g[2] or '') for g in got), lab + ': art loads (200 image)')
            if name == 'remote':
                ok('/api/v1/remote/nav1/art/' in (bg or ''), lab + ': uses the remote-library cover')
                ok(any(isinstance(g, str) for g in got), lab + ': remote cover requested (quoted URL survives spaces, brackets and quotes)')
            if name == 'noart':
                ok(any(isinstance(g, tuple) and '/art/track/999999' in g[0] and g[1] == 204 for g in got), lab + ': no cover -> 204, placeholder shows')
            c.close()
    b.close()
print('page errors', errs[:3])
print('RESULT', 'PASS' if not fails and not errs else 'FAIL ' + ', '.join(sorted(set(fails))))
sys.exit(1 if fails or errs else 0)
