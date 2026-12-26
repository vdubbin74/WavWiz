"""Dec 14 2026 (Trevor, iPhone: "It keeps asking tap to play as a speaker on my phone").
Premium must never show the classic full-screen "Tap anywhere to start sound" overlay. With iPhone emulation and autoplay blocked (like iOS),
the phone is set to Plays audio and left idle / not in a playing zone: hide/show, an AudioContext suspend and a socket reconnect must not show any
prompt. A tap anywhere resumes the audio silently. The small chip appears only when this phone is in a zone that is playing and audio stays locked,
and stays dismissed for that playback. The phone speaker it creates is forgotten afterwards. Usage: phone-unlock.py [base] [cookiejar] [shotdir]"""
import re, sys, os, json, atexit, urllib.request
from playwright.sync_api import sync_playwright
base = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:47900'
jar = sys.argv[2] if len(sys.argv) > 2 else '/workspace/programmer/wavwiz-premium-testdata/cj.txt'
shots = sys.argv[3] if len(sys.argv) > 3 else '/workspace/programmer/wavwiz-premium-shots/phone-unlock'
os.makedirs(shots, exist_ok=True)
cookies = [{'name': p[5], 'value': p[6], 'domain': 'localhost', 'path': '/'} for p in (l.rstrip('\n').split('\t') for l in open(jar) if not l.startswith('# ')) if len(p) == 7]
def api(method, path, body=None):
    req = urllib.request.Request(base + '/api/v1' + path, method=method, data=json.dumps(body).encode() if body is not None else None,
        headers={'Cookie': '; '.join(c['name'] + '=' + c['value'] for c in cookies), 'Origin': base, 'Content-Type': 'application/json'})
    raw = urllib.request.urlopen(req).read(); return json.loads(raw) if raw else None
UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
INIT = """(() => { const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return; window.__ctxs = [];
  const W = function (...a) { const c = new AC(...a); window.__ctxs.push(c); return c; }; W.prototype = AC.prototype; window.AudioContext = W; if (window.webkitAudioContext) window.webkitAudioContext = W;
  window.__socks = []; const WS = window.WebSocket; window.WebSocket = function (...a) { const s = new WS(...a); window.__socks.push(s); return s; }; window.WebSocket.prototype = WS.prototype; Object.assign(window.WebSocket, WS);
  window.__vis = h => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => h }); Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => h ? 'hidden' : 'visible' }); document.dispatchEvent(new Event('visibilitychange')); };
})();"""
fails = []; errs = []; rid = None; before = set(); zone_added = None
def ok(c, w):
    print(('OK  ' if c else 'FAIL') + ' ' + w)
    if not c: fails.append(w.split(':')[0])
def cleanup():
    if zone_added:
        try: api('PATCH', '/groups/%d' % zone_added[0], {'deviceIds': zone_added[1]})
        except Exception as e: print('cleanup zone', e)
    if rid and rid not in before:
        try: api('DELETE', '/players/' + rid); print('     cleanup: forgot', rid)
        except Exception as e: print('cleanup', e)
atexit.register(cleanup)
PROMPT = "()=>({overlay:[...document.querySelectorAll('.phone-unlock')].filter(e=>getComputedStyle(e).display!=='none').length, chip:document.querySelectorAll('.pm-unlockchip').length})"
STATE = "()=>(window.__ctxs||[]).map(c=>c.state).join(',')"
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--autoplay-policy=user-gesture-required'])
    c = b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, user_agent=UA); c.add_cookies(cookies); pg = c.new_page()
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.add_init_script("try{localStorage.setItem('pm.tipSeen','1')}catch(e){}"); pg.add_init_script(INIT)
    before = {d['playerId'] for d in api('GET', '/zones') if d.get('isWeb')}
    pg.goto(base + '/'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(1500)
    # Dec 14 2026: the phone Home pencil now reorders zones; Zones & speakers is reached from Settings
    pg.locator('[data-go=settings]').first.tap(); pg.wait_for_timeout(800); pg.locator('[data-go=zones]').first.tap(); pg.wait_for_timeout(1000)
    pg.locator('[data-act=remote][data-v="0"]').first.tap(); pg.wait_for_timeout(3500)
    rid = pg.evaluate("localStorage.getItem('wavwiz.webRoom.id')")
    me = [d for d in api('GET', '/zones') if d.get('playerId') == rid]
    ok(bool(me), 'phone joined as a speaker (%s)' % rid)
    inz = [g['name'] for g in api('GET', '/groups') if me and me[0]['id'] in (g.get('deviceIds') or [])]
    print('     phone is in zones:', inz, '| audio', pg.evaluate(STATE))
    p = pg.evaluate(PROMPT); ok(p['overlay'] == 0, 'after joining: no full-screen prompt %s' % p)
    # idle: hide / show
    pg.evaluate("window.__vis(true)"); pg.wait_for_timeout(800); pg.evaluate("window.__vis(false)"); pg.wait_for_timeout(1500)
    p = pg.evaluate(PROMPT); ok(p['overlay'] == 0 and p['chip'] == 0, 'hide/show while idle: no prompt %s' % p)
    # idle: suspend the AudioContext (iOS interruption)
    pg.evaluate("Promise.all((window.__ctxs||[]).map(c=>c.suspend()))"); pg.wait_for_timeout(1500)
    p = pg.evaluate(PROMPT); ok(p['overlay'] == 0 and p['chip'] == 0, 'AudioContext suspended while idle: no prompt %s (audio %s)' % (p, pg.evaluate(STATE)))
    pg.evaluate("window.__vis(true)"); pg.wait_for_timeout(500); pg.evaluate("window.__vis(false)"); pg.wait_for_timeout(1500)
    p = pg.evaluate(PROMPT); ok(p['overlay'] == 0 and p['chip'] == 0, 'suspend + hide/show while idle: no prompt %s' % p)
    # idle: reconnect (drop the room sockets)
    n = pg.evaluate("()=>{const s=(window.__socks||[]).filter(s=>/\\/ws\\/(room|clock)/.test(s.url)&&s.readyState===1);s.forEach(x=>x.close());return s.length}")
    pg.wait_for_timeout(5000)
    p = pg.evaluate(PROMPT); ok(n > 0 and p['overlay'] == 0 and p['chip'] == 0, 'socket reconnect (%d closed) while idle: no prompt %s' % (n, p))
    pg.screenshot(path=shots + '/01-idle-no-prompt.jpg', type='jpeg', quality=60)
    # a tap anywhere resumes silently
    pg.evaluate("Promise.all((window.__ctxs||[]).map(c=>c.suspend()))"); pg.wait_for_timeout(500)
    pg.touchscreen.tap(195, 120); pg.wait_for_timeout(1200)
    st = pg.evaluate(STATE); p = pg.evaluate(PROMPT)
    ok('running' in st and 'suspended' not in st, 'a tap anywhere resumes the audio (state %s)' % st)
    ok(p['overlay'] == 0 and p['chip'] == 0, 'the tap shows nothing %s' % p)
    # now put the phone in a zone and play there (mocked playing state for that zone), audio locked
    if me and not inz:
        groups = api('GET', '/groups'); g = groups[-1]
        zone_added = (g['id'], list(g.get('deviceIds') or []))
        api('PATCH', '/groups/%d' % g['id'], {'deviceIds': zone_added[1] + [me[0]['id']]})
    gid = [g['id'] for g in api('GET', '/groups') if me and me[0]['id'] in (g.get('deviceIds') or [])]
    def groups_playing(route):
        r = route.fetch(); d = r.json()
        for gg in d:
            if gg['id'] in gid: gg['now'] = dict(gg.get('now') or {}, state='playing', title='Mock song', artist='Mock artist')   # Dec 14 2026: a playing zone has a song
        route.fulfill(response=r, body=json.dumps(d), headers=dict(r.headers, **{'content-type': 'application/json'}))
    mini = {'idle': False}   # Dec 14 2026 review #8: the mini player of the shown zone can say 'Nothing playing' while the group row says playing
    def stream_playing(route):
        r = route.fetch(); d = r.json()
        d['now'] = dict(d.get('now') or {}, state='stopped', title=None) if mini['idle'] else dict(d.get('now') or {}, state='playing', title='Mock song', artist='Mock artist')
        route.fulfill(response=r, body=json.dumps(d), headers=dict(r.headers, **{'content-type': 'application/json'}))
    c.route('**/api/v1/groups', groups_playing); c.route(re.compile(r'.*/api/v1/stream(\?.*)?$'), stream_playing)
    pg.reload(); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(2500)
    pg.evaluate("Promise.all((window.__ctxs||[]).map(c=>c.suspend()))"); pg.wait_for_timeout(300)
    p = pg.evaluate(PROMPT); ok(p['overlay'] == 0 and p['chip'] == 0, 'playing zone, just locked: no prompt yet (chance to tap) %s' % p)
    pg.wait_for_timeout(3500)
    p = pg.evaluate(PROMPT); ok(p['overlay'] == 0 and p['chip'] == 1, 'playing zone and still locked after the grace time: small chip shown %s (audio %s)' % (p, pg.evaluate(STATE)))
    pg.screenshot(path=shots + '/02-chip-when-playing-and-locked.jpg', type='jpeg', quality=60)
    # review #8: the mini player says Nothing playing in this zone -> the chip goes away (and does not come back while that stays true)
    mini['idle'] = True; pg.wait_for_timeout(4500)
    p = pg.evaluate(PROMPT); ok(p['chip'] == 0, 'mini player says Nothing playing while the group row says playing: no chip %s' % p)
    mini['idle'] = False; pg.wait_for_timeout(4500)
    if pg.locator('.pm-unlockchip .x').count():
        pg.locator('.pm-unlockchip .x').tap(); pg.wait_for_timeout(2500)
        p = pg.evaluate(PROMPT); ok(p['chip'] == 0, 'dismissed chip stays away while this playback continues %s' % p)
    if pg.locator('.pm-unlockchip').count() == 0:
        pg.evaluate("Promise.all((window.__ctxs||[]).map(c=>c.suspend()))")
    # tapping the chip (or anywhere) unlocks
    pg.touchscreen.tap(195, 120); pg.wait_for_timeout(1500)
    st = pg.evaluate(STATE); p = pg.evaluate(PROMPT)
    ok('running' in st and p['chip'] == 0 and p['overlay'] == 0, 'tap resumes audio and clears the chip (state %s) %s' % (st, p))
    # Trevor: "No even while the app is open." Leave the app open in the foreground for 60 s after one tap (server updates keep arriving,
    # plus a suspend/resume of the audio in the middle) and make sure no prompt comes back.
    pg.unroute('**/api/v1/groups')
    pg.touchscreen.tap(195, 120); pg.wait_for_timeout(1000)
    pg.evaluate("""() => { window.__seen = 0; window.__obs = new MutationObserver(() => {});
      window.__pi = setInterval(() => { window.__seen += [...document.querySelectorAll('.phone-unlock')].filter(e => getComputedStyle(e).display !== 'none').length + document.querySelectorAll('.pm-unlockchip').length; }, 200); }""")
    for k in range(6):
        pg.wait_for_timeout(10000)
        if k == 2:
            pg.evaluate("Promise.all((window.__ctxs||[]).map(c=>c.suspend()))"); pg.wait_for_timeout(1200)
            print('     foreground suspend at ~30 s: audio', pg.evaluate(STATE), 'prompt', pg.evaluate(PROMPT))
            pg.touchscreen.tap(195, 120); pg.wait_for_timeout(800)
    seen = pg.evaluate("window.__seen"); p = pg.evaluate(PROMPT)
    ok(seen == 0 and p['overlay'] == 0 and p['chip'] == 0, 'app open and idle for 60 s after one tap: prompt never came back (seen %s) %s' % (seen, p))
    pg.screenshot(path=shots + '/03-after-60s-idle.jpg', type='jpeg', quality=60)
    b.close()
print('page errors', errs[:3])
print('RESULT', 'PASS' if not fails and not errs else 'FAIL ' + ', '.join(fails))
sys.exit(1 if fails or errs else 0)
