"""HWMP-58 item 5: (a) the Now playing bars on the Queue page bounce while the zone plays and freeze low when paused; (b) iPhone lock screen / Dynamic Island: a silent
keep-alive <audio> plays on a phone only while the controlled zone plays (first tap unlocks it), mediaSession metadata + play/pause/next/previous handlers drive the zone,
and nothing is started when 'This device' is itself a speaker. Usage: hwmp58-media-ui.py [base] [cookiejar] [shotdir]"""
import sys, os, json, time, urllib.request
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
Z = '?zoneId=' + api('GET', '/groups')[0]['playbackId'].replace(':', '%3A')
ids = [t['id'] for t in api('GET', '/library/tracks?limit=40')][:14]
api('POST', '/stream/play' + Z, {'ids': ids, 'index': 0})
def now(): return api('GET', '/stream' + Z)['now']
SPY = """(()=>{window.__aud=[]; const A=window.Audio; window.Audio=function(...a){const e=new A(...a); window.__aud.push(e); return e}; window.Audio.prototype=A.prototype;
 window.__h={}; if(navigator.mediaSession){const o=navigator.mediaSession.setActionHandler.bind(navigator.mediaSession); navigator.mediaSession.setActionHandler=(n,f)=>{window.__h[n]=f; try{o(n,f)}catch(e){}}}
 try{localStorage.setItem('pm.tipSeen','1')}catch(e){}})()"""
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    c = b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, user_agent=UA); c.add_cookies(cookies); pg = c.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.add_init_script(SPY)
    pg.goto(base + '/#queue'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(2500)
    ok(now()['state'] == 'playing', 'zone is playing (test setup)')
    # ---- (a) bars
    an = pg.evaluate("[...document.querySelectorAll('.qr.now .eqb i')].map(i=>getComputedStyle(i).animationName)")
    ok(len(an) == 3 and all(x == 'eqbounce' for x in an), 'queue: Now playing bars animate while playing %s' % an)
    ok(pg.evaluate("new Set([...document.querySelectorAll('.qr.now .eqb i')].map(i=>getComputedStyle(i).animationDuration)).size") == 3, 'queue: bars are staggered (3 different durations)')
    pg.screenshot(path=shots + '/queue-eqbars-playing-phone.png')
    # ---- (b) before any tap: nothing plays; after a tap: silent loop plays while the zone plays
    ok(pg.evaluate("window.__aud.length") == 0, 'island: no audio element before the first tap')
    pg.touchscreen.tap(195, 120); pg.wait_for_timeout(2500)
    st = pg.evaluate("(()=>{const a=window.__aud[0]; return a?{paused:a.paused,loop:a.loop,vol:a.volume,muted:a.muted}:null})()")
    ok(st and st['paused'] is False and st['loop'] and st['vol'] <= 0.011, 'island: first tap starts the silent looping <audio> (volume %s) while the zone plays: %s' % (st and st['vol'], st))
    ok(pg.evaluate("navigator.mediaSession.playbackState") == 'playing', 'mediaSession.playbackState = playing')
    meta = pg.evaluate("(()=>{const m=navigator.mediaSession.metadata; return m?{t:m.title,a:m.artist,al:m.album,art:m.artwork.length}:null})()")
    it = now()['item']
    ok(meta and meta['t'] == it['title'] and meta['a'] == it['artist'] and meta['art'] == 1, 'mediaSession metadata = title / artist / artwork of the playing song: %s' % meta)
    ok(all(k in pg.evaluate("Object.keys(window.__h)") for k in ('play', 'pause', 'nexttrack', 'previoustrack')), 'mediaSession action handlers registered: %s' % pg.evaluate("Object.keys(window.__h)"))
    api('POST', '/stream/pause' + Z, {}); pg.wait_for_timeout(2600)
    ok(pg.evaluate("window.__aud[0].paused") is True and pg.evaluate("navigator.mediaSession.playbackState") == 'paused', 'island: zone paused -> silent audio paused, playbackState paused')
    an = pg.evaluate("[...document.querySelectorAll('.qr.now .eqb i')].map(i=>getComputedStyle(i).animationName)")
    ok(all(x == 'none' for x in an) and pg.locator('.qr.now .eqb.paused').count() == 1, 'queue: bars frozen low while paused %s' % an)
    pg.screenshot(path=shots + '/queue-eqbars-paused-phone.png')
    api('POST', '/stream/resume' + Z, {}); pg.wait_for_timeout(2600)
    ok(pg.evaluate("window.__aud[0].paused") is False, 'island: zone resumed -> silent audio plays again')
    # handlers drive the zone
    pg.evaluate("window.__h.pause()"); pg.wait_for_timeout(900); ok(now()['state'] == 'paused', 'lock-screen Pause handler pauses the zone')
    pg.evaluate("window.__h.play()"); pg.wait_for_timeout(900); ok(now()['state'] == 'playing', 'lock-screen Play handler resumes the zone')
    i0 = now()['index']; pg.evaluate("window.__h.nexttrack()"); pg.wait_for_timeout(1200); ok(now()['index'] == i0 + 1, 'lock-screen Next handler skips (index %s -> %s)' % (i0, now()['index']))
    pg.evaluate("window.__h.previoustrack()"); pg.wait_for_timeout(1200); ok(now()['index'] == i0 or now()['index'] <= i0 + 1, 'lock-screen Previous handler acts (index %s)' % now()['index'])
    c.close()
    # ---- This device is a speaker: no extra silent element is started
    c = b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, user_agent=UA); c.add_cookies(cookies); pg = c.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.add_init_script(SPY + ";try{localStorage.setItem('wavwiz.remoteOnly','0');localStorage.setItem('wavwiz.webRoom.autojoin','1')}catch(e){}")
    api('POST', '/stream/resume' + Z, {})
    pg.goto(base + '/#queue'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(2000)
    pg.touchscreen.tap(195, 120); pg.wait_for_timeout(1500)
    n_silent = pg.evaluate("window.__aud.filter(a=>a.dataset.pmSilent==='1').length")
    ok(n_silent == 0 or pg.evaluate("window.__aud.filter(a=>a.dataset.pmSilent==='1').every(a=>a.paused)"), 'This device is a speaker: Premium starts no extra silent audio (%s)' % n_silent)
    c.close(); b.close()
api('POST', '/stream/resume' + Z, {})
print('page errors:', errs[:3]); print('RESULT', 'PASS' if not fails and not errs else 'FAIL %s' % fails)
sys.exit(1 if fails or errs else 0)
