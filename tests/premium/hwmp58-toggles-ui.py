"""HWMP-58 item 5 (iPhone): shuffle / repeat buttons on the phone Queue header and Now Playing take real touch taps, call the server, glow when on, keep their state across
the next live refreshes, repeat cycles all -> one -> off -> all (default all), shuffle visibly changes Up next. Also: queue cover nodes are the same elements across polls.
Usage: hwmp58-toggles-ui.py [base] [cookiejar] [shotdir]"""
import sys, os, json, urllib.request
from playwright.sync_api import sync_playwright
base = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:47950'
jar = sys.argv[2] if len(sys.argv) > 2 else '/workspace/programmer/wavwiz-premium-testdata/cj.txt'
shots = sys.argv[3] if len(sys.argv) > 3 else '/workspace/programmer/wavwiz-premium-shots/hwmp58'
os.makedirs(shots, exist_ok=True)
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
ids = [t['id'] for t in api('GET', '/library/tracks?limit=40')][:14]
Z = '?zoneId=' + api('GET', '/groups')[0]['playbackId'].replace(':', '%3A')   # the zone the phone shows first (Living area)
api('POST', '/stream/play' + Z, {'ids': ids, 'index': 0}); api('POST', '/stream/shuffle' + Z, {'on': False}); api('POST', '/stream/repeat' + Z, {'mode': 'all'})
def st(): return api('GET', '/stream' + Z)['now']
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    c = b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, user_agent=UA); c.add_cookies(cookies); pg = c.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.add_init_script("try{localStorage.setItem('pm.tipSeen','1')}catch(e){}")
    def tap(sel):
        el = pg.locator(sel).first; el.scroll_into_view_if_needed(); bb = el.bounding_box(); x, y = bb['x'] + bb['width'] / 2, bb['y'] + bb['height'] / 2
        hit = pg.evaluate("([x,y,s])=>{const e=document.elementFromPoint(x,y);return !!e&&!!e.closest(s)}", [x, y, sel])
        pg.touchscreen.tap(x, y); return hit
    for page, scope in (('queue', '.qt'), ('np', '.btns')):
        pg.goto(base + '/#' + page); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(2500)
        sh, rp = scope + ' [data-act=shuffle]', scope + ' [data-act=repeat]'
        ok(pg.locator(sh).count() == 1 and pg.locator(rp).count() == 1, page + ': shuffle and repeat buttons present')
        if page == 'queue':
            pg.evaluate("()=>{window.__tag=[...document.querySelectorAll('.qr .art')].map((e,i)=>{e.__tid=i;return [e,e.getAttribute('style')]})}")
            n_art = pg.evaluate("window.__tag.length"); ok(n_art >= 5, 'queue: %d row covers tagged' % n_art)
        ok(pg.locator(rp).get_attribute('aria-label') == 'Repeat: all' and 'glow' in pg.locator(rp).get_attribute('class'), page + ': repeat defaults to ALL and glows')
        ok('glow' not in pg.locator(sh).get_attribute('class'), page + ': shuffle starts off (no glow)')
        # ---- shuffle on
        hit = tap(sh); pg.wait_for_timeout(2600)
        ok(hit, page + ': nothing covers the shuffle button (hit test)')
        ok(pg.locator(sh).get_attribute('aria-pressed') == 'true' and 'glow' in pg.locator(sh).get_attribute('class'), page + ': tap turns shuffle on and it glows')
        ok(st()['shuffle'] is True, page + ': server shuffle=true')
        if page == 'queue':
            first = pg.locator('.qr[data-qi]:not(.now)').evaluate_all("els=>els.filter(e=>!e.classList.contains('now')).map(e=>+e.dataset.qi)")
            nx = st().get('nextIndex'); up_first = pg.evaluate("[...document.querySelectorAll('.qr[data-qi]')].filter(e=>!e.classList.contains('now')).map(e=>+e.dataset.qi).find(i=>i>%d)" % st()['index'])
            ok('shuffle on' in pg.locator('.qsum').inner_text(), 'queue: summary says shuffle on')
            ok(up_first == nx, 'queue: Up next lists the song the server will really play first (row %s, nextIndex %s)' % (up_first, nx))
            pg.screenshot(path=shots + '/queue-shuffle-phone.png')
        pg.wait_for_timeout(3200)
        ok(pg.locator(sh).get_attribute('aria-pressed') == 'true' and 'glow' in pg.locator(sh).get_attribute('class'), page + ': shuffle state survives 3 more live refreshes')
        # ---- repeat cycle
        for want, glow in (('one', True), ('off', False), ('all', True)):
            hit = tap(rp); pg.wait_for_timeout(2200)
            lab = pg.locator(rp).get_attribute('aria-label'); cls = pg.locator(rp).get_attribute('class')
            ok(lab == 'Repeat: ' + want and (('glow' in cls) == glow), page + ': repeat tap -> %s (%s, glow=%s)' % (want, lab, 'glow' in cls))
            ok(st()['repeat'] == want, page + ': server repeat=' + want)
            if want == 'one': ok(pg.locator(rp + ' .rb1').count() == 1, page + ': "1" badge on repeat one'); pg.screenshot(path=shots + '/repeat-one-%s-phone.png' % page)
        pg.wait_for_timeout(3200)
        ok(pg.locator(rp).get_attribute('aria-label') == 'Repeat: all', page + ': repeat state survives live refreshes')
        # ---- shuffle off
        tap(sh); pg.wait_for_timeout(2400)
        ok(pg.locator(sh).get_attribute('aria-pressed') == 'false' and st()['shuffle'] is False, page + ': shuffle back off (button + server)')
        if page == 'queue':
            info = pg.evaluate("[...window.__tag].map(([e,s],i)=>[e.isConnected,e.__tid===i,e.getAttribute('style')===s?'':e.getAttribute('style').slice(0,200)+' <= '+s.slice(0,200)])"); print('     ', info[:5])
            r = all(x[0] and x[1] and x[2] == '' for x in info)
            ok(r, 'queue: row cover elements are the SAME nodes after all those button presses and live refreshes (no art redraw)')
    c.close(); b.close()
api('POST', '/stream/shuffle' + Z, {'on': False}); api('POST', '/stream/repeat' + Z, {'mode': 'all'})
print('page errors:', errs[:3]); print('RESULT', 'PASS' if not fails and not errs else 'FAIL %s' % fails)
sys.exit(1 if fails or errs else 0)
