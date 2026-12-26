"""HWMP-54 (Trevor, Dec 13 2026) regression suite for Premium 0.1.2. Usage: python3 hwmp54-ui.py [base] [cookiejar] [shotdir]
Covers: focus kept in an empty field over 10 s idle, single clicks, queue numbers, search dropdown below the box + Enter = all results,
Library ••• beside the tabs, tile hover icons centred, wheel over empty space + no long tasks while scrolling, phone scroll on every route
(stopped and playing), mocked remote library, mocked radio search + save, new zones start unlinked, moving a speaker never links zones."""
import sys, os, json, urllib.request
from playwright.sync_api import sync_playwright
base = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:47900'
jar = sys.argv[2] if len(sys.argv) > 2 else '/workspace/programmer/wavwiz-premium-testdata/cj.txt'
shots = sys.argv[3] if len(sys.argv) > 3 else '/workspace/programmer/wavwiz-premium-shots/hwmp54'
os.makedirs(shots, exist_ok=True)
cookies = [{'name': p[5], 'value': p[6], 'domain': 'localhost', 'path': '/'} for p in (l.rstrip('\n').split('\t') for l in open(jar) if not l.startswith('# ')) if len(p) == 7]
fails = []
def ok(cond, what):
    print(('OK  ' if cond else 'FAIL') + ' ' + what)
    if not cond: fails.append(what.split(':')[0])
def api(method, path, body=None):
    req = urllib.request.Request(base + '/api/v1' + path, method=method, data=json.dumps(body).encode() if body is not None else None,
        headers={'Cookie': '; '.join(c['name'] + '=' + c['value'] for c in cookies), 'Origin': base, 'Content-Type': 'application/json'})
    raw = urllib.request.urlopen(req).read(); return json.loads(raw) if raw else None
TIP = "try{localStorage.setItem('pm.tipSeen','1')}catch(e){}"
LT = "(()=>{window.__lt=[];const s=()=>{try{new PerformanceObserver(l=>l.getEntries().forEach(e=>window.__lt.push(Math.round(e.duration)))).observe({type:'longtask'})}catch(e){}};if(document.readyState==='loading')addEventListener('DOMContentLoaded',s);else s()})()"
SCROLLERS = "()=>[...document.querySelectorAll('*')].filter(e=>e.scrollHeight>e.clientHeight+40 && /(auto|scroll)/.test(getComputedStyle(e).overflowY))"

# ---------- API: zones never link by themselves ----------
groups0 = api('GET', '/groups'); created = []
try:
    for n in ('HW54 A', 'HW54 B'):
        g = api('POST', '/groups', {'name': n, 'deviceIds': []}); created.append(g['id'])
    gs = {g['id']: g for g in api('GET', '/groups')}
    ok(all(not gs[i]['linkedIds'] for i in created), 'new zones start unlinked: ' + str([(gs[i]['name'], gs[i]['linkedIds'], gs[i]['playbackId']) for i in created]))
    ok(len({gs[i]['playbackId'] for i in created}) == 2 and all(gs[i]['playbackId'] != gs[x]['playbackId'] for i in created for x in gs if x not in created), 'new zones have their own playback group')
    spk = groups0[-1]['deviceIds'][0]; src = groups0[-1]['id']
    api('PATCH', '/groups/%s' % created[0], {'deviceIds': [spk]})            # move A <- speaker
    api('PATCH', '/groups/%s' % created[1], {'deviceIds': [spk]})            # move A -> B
    gs = {g['id']: g for g in api('GET', '/groups')}
    ok(gs[created[1]]['deviceIds'] == [spk] and spk not in gs[created[0]]['deviceIds'] and not gs[created[0]]['linkedIds'] and not gs[created[1]]['linkedIds'],
       'move speaker A->B: only in B, neither linked: A=%s B=%s' % ((gs[created[0]]['deviceIds'], gs[created[0]]['linkedIds']), (gs[created[1]]['deviceIds'], gs[created[1]]['linkedIds'])))
finally:
    for i in created:
        try: api('DELETE', '/groups/%s' % i)
        except Exception as e: print('cleanup', i, e)
    for g in groups0:
        try: api('PATCH', '/groups/%s' % g['id'], {'deviceIds': g['deviceIds']})
        except Exception as e: print('restore', g['id'], e)
    for g in groups0:
        if g.get('referenceId'): api('PUT', '/groups/%s/reference' % g['id'], {'zoneId': g['referenceId']})

with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    errs = []
    def page(w, h, phone=False):
        c = b.new_context(viewport={'width': w, 'height': h}, is_mobile=phone, has_touch=phone); c.add_cookies(cookies); pg = c.new_page()
        pg.on('pageerror', lambda e: errs.append(str(e))); pg.add_init_script(TIP); pg.add_init_script(LT); return c, pg
    # ---------- focus + caret in an empty field over 10 s idle, single click ----------
    c, pg = page(1280, 720)
    pg.goto(base + '/#library'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(1500)
    f = pg.locator('[data-search]').first; f.click(); pg.wait_for_timeout(10000)
    ok(pg.evaluate("document.activeElement && document.activeElement.matches('[data-search]')"), 'empty search box keeps focus after 10 s idle')
    pg.keyboard.type('ad'); pg.wait_for_timeout(900)
    d = pg.evaluate("(()=>{const i=document.querySelector('[data-search]').getBoundingClientRect();const p=[...document.querySelectorAll('.pm-pop,.srp,.sres,[data-sres]')].pop();if(!p)return null;const r=p.getBoundingClientRect();return [i.bottom,r.top,r.height]})()")
    ok(d is not None and d[1] >= d[0] - 1, 'search dropdown sits below the box: ' + str(d))
    pg.screenshot(path=shots + '/search-dropdown.png')
    pg.keyboard.press('Enter'); pg.wait_for_timeout(1200)
    tot = api('GET', '/library/searchall?q=ad&limit=10000')
    want = len(tot.get('tracks', []))
    got = pg.evaluate("document.querySelectorAll('.srpage [data-qrow], .srpage .song, .srpage tr[data-id], .srpage [data-track]').length")
    txt = pg.evaluate("(document.querySelector('.srpage')||document.querySelector('.main')).textContent.replace(/\\s+/g,' ').slice(0,420)")
    ok(('Songs' in txt) and ('Search:' in txt), 'Enter shows the results page with sections + clear chip: ' + txt[:120])
    ok(('Songs %d' % want) in txt.replace('\u00b7', ' ').replace('  ', ' ') or str(want) in txt, 'results page lists ALL %d songs' % want)
    pg.screenshot(path=shots + '/search-results.png')
    pg.locator('[data-act=srclear]').first.click(); pg.wait_for_timeout(500)
    # single click: one click opens a zone panel and one click switches a library tab
    pg.locator('[data-go=home]').first.click(); pg.wait_for_timeout(800)
    pg.locator('.room[data-act=openzone]').first.click(); pg.wait_for_timeout(700)
    ok(pg.locator('.sh [data-act=gcap], .zpanel, .zp').count() > 0, 'one click opens the zone panel')
    pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
    pg.locator('[data-go=library]').first.click(); pg.wait_for_timeout(600)
    pg.locator('[data-lib=radio]').first.click(); pg.wait_for_timeout(600)
    ok(pg.evaluate("!!document.querySelector('[data-rfind]')"), 'one click switches to the Radio tab')
    # radio search (mocked directory) renders results and saves a station
    saved = []
    pg.route('**/api/v1/radio/finder/search**', lambda r: r.fulfill(json=[{'name': 'HW54 Jazz FM', 'url': 'http://example.invalid/j', 'tags': 'jazz', 'bitrate': 128, 'country': 'US'}, {'name': 'HW54 Rock', 'url': 'http://example.invalid/r', 'tags': 'rock', 'bitrate': 192}]))
    pg.route('**/api/v1/radio/finder/save', lambda r: (saved.append(r.request.post_data), r.fulfill(json={'id': 999999})))
    pg.locator('[data-rfind]').click(); pg.keyboard.type('jazz'); pg.wait_for_timeout(1500)
    ok(pg.locator('#pmres .rr').count() == 2, 'radio search shows results: %d' % pg.locator('#pmres .rr').count())
    pg.wait_for_timeout(2500)
    ok(pg.locator('#pmres .rr').count() == 2, 'radio results survive a re-render')
    pg.locator('#pmres [data-act=rfsave]').first.click(); pg.wait_for_timeout(800)
    ok(len(saved) == 1 and 'HW54 Jazz FM' in saved[0], 'Save posts the station: ' + str(saved)[:80])
    pg.screenshot(path=shots + '/radio-find.png'); pg.unroute('**/api/v1/radio/finder/**')
    # Library ••• right after the tab pill; tile hover icons centred
    pg.locator('[data-lib=music]').first.click(); pg.wait_for_timeout(800)
    g = pg.evaluate("(()=>{const b=document.querySelector('[data-act=libtools]'),t=[...document.querySelectorAll('.tabs2')].find(x=>x.querySelector('[data-lib]'));if(!b||!t)return null;const r=b.getBoundingClientRect(),q=t.getBoundingClientRect();return [Math.round(r.left-q.right),Math.round(Math.abs((r.top+r.height/2)-(q.top+q.height/2)))]})()")
    ok(g is not None and 0 <= g[0] <= 24 and g[1] <= 6, 'Library ••• sits right after the tabs (gap, dy): ' + str(g))
    al = pg.locator('.pg-library .agrid .al').first; al.hover(); pg.wait_for_timeout(400)
    off = pg.evaluate("[...document.querySelector('.pg-library .agrid .al').querySelectorAll('.ov .tinyp, .ov .mb span')].map(b=>{const r=b.getBoundingClientRect(),q=b.querySelector('svg').getBoundingClientRect();return Math.max(Math.abs((q.left+q.width/2)-(r.left+r.width/2)),Math.abs((q.top+q.height/2)-(r.top+r.height/2)))})")
    ok(off and max(off) <= 1, 'tile hover icons centred (max offset px): ' + str([round(x, 2) for x in off]))
    # queue numbers: never negative, 1-based for played rows
    pg.locator('[data-go=queue]').first.click(); pg.wait_for_timeout(1000)
    nums = pg.evaluate("[...document.querySelectorAll('.main .qr[data-qi]')].map(r=>{const n=r.querySelector('.gr.dim2');return n?n.textContent.trim():'NOW'})")
    nn = [int(n) for n in nums if n.isdigit()]
    ok(all(not n.startswith('-') and not n.startswith('\u2212') for n in nums) and nn == sorted(set(nn)) and (not nn or nn[0] >= 1), 'queue numbers 1-based, increasing, never negative: ' + str(nums[:8]))
    # wheel over empty space scrolls the main pane; no long tasks > 50 ms during scroll
    for h in ['library', 'queue', 'settings']:
        pg.locator('[data-go=%s]' % h).first.click() if pg.locator('[data-go=%s]' % h).count() else pg.goto(base + '/#' + h); pg.wait_for_timeout(1200)
        pt = pg.evaluate("(()=>{const m=document.querySelector('.main');const r=m.getBoundingClientRect();for(let y=r.bottom-30;y>r.top+80;y-=20)for(let x=r.right-12;x>r.left+10;x-=25){const e=document.elementFromPoint(x,y);if(e&&!e.closest('.al,.tile,tr,button,[role=button],.glass,.qr'))return [x,y]}return null})()")
        if not pt: print('     (no empty point on %s)' % h); continue
        sh = pg.evaluate("document.querySelector('.main').scrollHeight-document.querySelector('.main').clientHeight")
        pg.evaluate("document.querySelector('.main').scrollTop=0; window.__lt=[]")
        pg.mouse.move(pt[0], pt[1])
        for i in range(10): pg.mouse.wheel(0, 120); pg.wait_for_timeout(40)
        pg.wait_for_timeout(400)
        st = pg.evaluate("document.querySelector('.main').scrollTop"); lt = pg.evaluate("window.__lt")
        ok(sh < 20 or st > 0, 'wheel over empty space scrolls %s: scrollTop %s of %s' % (h, st, sh))
        ok(not [x for x in lt if x > 50], 'no long tasks > 50 ms while scrolling %s: %s' % (h, lt))
    c.close()
    # ---------- mocked remote library ----------
    albums = [{'id': 'al%d' % i, 'album': 'Remote Album %d' % i, 'artist': 'Remote Artist', 'year': 2000 + i, 'tracks': 3, 'artUrl': None} for i in range(1, 6)]
    songs = [{'id': 's%d' % i, 'title': 'Remote Song %d' % i, 'artist': 'Remote Artist', 'album': 'Remote Album 1', 'trackNo': i, 'durationMs': 180000} for i in range(1, 4)]
    played = []
    def rroute(r):
        p = r.request.url.split('/api/v1')[1]
        if p.startswith('/remote/servers'): return r.fulfill(json={'available': True, 'servers': [{'id': 'nv1', 'url': 'http://nas:4533', 'label': 'Navidrome', 'online': True}]})
        if '/albums' in p: return r.fulfill(json=albums)
        if p.endswith('/artists'): return r.fulfill(json=[{'id': 'ar1', 'name': 'Remote Artist', 'albums': 5}])
        if '/album/' in p: return r.fulfill(json={'album': albums[0], 'songs': songs})
        if '/stream/play' in p and r.request.method == 'POST': played.append(r.request.post_data); return r.fulfill(json={'ok': True})
        return r.continue_()
    for name, (w, h, ph) in {'1280': (1280, 720, False), 'phone': (390, 844, True)}.items():
        c, pg = page(w, h, ph); pg.route('**/api/v1/**', rroute)
        pg.goto(base + '/#library'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(1500)
        if ph:   # the phone Source row is one chip that opens a sheet (Dec 15 2026)
            pg.locator('.srcdrop').first.tap(); pg.wait_for_timeout(600); pg.locator('.pm-src5 [data-src=remote]').first.tap(); pg.wait_for_timeout(1200)
        else: pg.locator('.srcpick[data-v=remote]').first.click(); pg.wait_for_timeout(1200)
        n = pg.locator('.rmal').count(); pg.screenshot(path=shots + '/remote-%s.png' % name)
        pg.locator('.rmal').first.click(); pg.wait_for_timeout(900)
        sn = pg.locator('.rmtbl tr').count(); pg.locator('.rmtbl tr').nth(1).click(); pg.wait_for_timeout(500)
        ok(n == 5 and sn >= 3, 'remote library (%s): %d albums, album opens with %d rows' % (name, n, sn))
        c.close()
    ok(played and '"kind":"remote"' in played[0].replace(' ', ''), 'remote song plays through /stream/play kind=remote')
    # ---------- phone: every scrollable route keeps its scroll position (stopped, then playing) ----------
    def phone_scroll(label):
        c, pg = page(390, 844, True)
        pg.goto(base + '/'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(1500)
        for h in ['home', 'library', 'queue', 'settings', 'zones']:
            pg.locator('[data-go=%s]' % h).first.tap(); pg.wait_for_timeout(1500)
            n = pg.evaluate("(" + SCROLLERS + ")().map(e=>{e.scrollTop=220;return e.scrollTop}).length")
            a = pg.evaluate("(" + SCROLLERS + ")().map(e=>e.scrollTop)"); pg.wait_for_timeout(3200)
            bb = pg.evaluate("(" + SCROLLERS + ")().map(e=>e.scrollTop)")
            ok(a == bb, 'phone %s %s: scrollTop holds 3 s %s -> %s' % (label, h, a, bb))
        pg.screenshot(path=shots + '/phone-scroll-%s.png' % label); c.close()
    phone_scroll('stopped')
    # while playing: resume a paused zone (ticks every second), same checks, then pause it again
    gs = api('GET', '/groups'); pz = next((g for g in gs if (g.get('now') or {}).get('state') in ('paused', 'playing')), None)
    if pz:
        was = pz['now']['state']
        if was == 'paused': api('POST', '/stream/resume?zoneId=' + pz['playbackId'], {})
        TIP2 = TIP + "try{localStorage.setItem('pm.zone','%s')}catch(e){}" % pz['id']
        old_tip = TIP; TIP = TIP2
        try: phone_scroll('playing')
        finally:
            TIP = old_tip
            if was == 'paused': api('POST', '/stream/pause?zoneId=' + pz['playbackId'], {})
    else: print('     (no paused/playing zone in the test data: playing scroll check skipped)')
    b.close()
print('page errors', errs[:3])
print('RESULT', 'PASS' if not fails and not errs else 'FAIL ' + ', '.join(fails))
sys.exit(1 if fails or errs else 0)
