"""Dec 14 2026 (Trevor, iPhone: "Ton of bugs playing an album between queue and library. Shows 10 songs but none showing here").
Play an album from the Library on the phone, then open Queue. The chip says N songs and the list must show all N (Now playing, Up next, Played), also when the
current song is the last one (album played through / queue finished), in a zone made with own:true, and a tap on a row plays from it.
Usage: phone-queue.py [base] [cookiejar] [shotdir]"""
import sys, os, re, json, time, atexit, urllib.request
from playwright.sync_api import sync_playwright
base = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:47900'
jar = sys.argv[2] if len(sys.argv) > 2 else '/workspace/programmer/wavwiz-premium-testdata/cj.txt'
shots = sys.argv[3] if len(sys.argv) > 3 else '/workspace/programmer/wavwiz-premium-shots/phone-queue'
os.makedirs(shots, exist_ok=True)
cookies = [{'name': p[5], 'value': p[6], 'domain': 'localhost', 'path': '/'} for p in (l.rstrip('\n').split('\t') for l in open(jar) if not l.startswith('# ')) if len(p) == 7]
def api(method, path, body=None):
    req = urllib.request.Request(base + '/api/v1' + path, method=method, data=json.dumps(body).encode() if body is not None else None,
        headers={'Cookie': '; '.join(c['name'] + '=' + c['value'] for c in cookies), 'Origin': base, 'Content-Type': 'application/json'})
    raw = urllib.request.urlopen(req).read(); return json.loads(raw) if raw else None
UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
fails = []; errs = []; made = []
def ok(c, w):
    print(('OK  ' if c else 'FAIL') + ' ' + w)
    if not c: fails.append(w.split(':')[0])
def wait_for(pg, js, limit=10.0, step=0.05):
    t = time.time()
    while time.time() - t < limit:
        if pg.evaluate(js): return (time.time() - t) * 1000
        time.sleep(step)
    return None
def cleanup():
    for g in made:
        try: api('POST', '/queue/clear?zoneId=' + g[1], {}); api('POST', '/stream/pause?zoneId=' + g[1], {})
        except Exception as e: print('cleanup queue', e)
        if g[2]:
            try: api('DELETE', '/groups/%d' % g[0])
            except Exception as e: print('cleanup group', e)
atexit.register(cleanup)

def zone_state(pb):
    d = api('GET', '/stream?zoneId=' + pb); return d['now']['state'], d['queue']['index'], len(d['queue']['items'])
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    groups = api('GET', '/groups'); office = [g for g in groups if g['name'] == 'Office'][0]
    own = api('POST', '/groups', {'name': 'QTest own', 'own': True}); own = [g for g in api('GET', '/groups') if g['id'] == own['id']][0]
    made += [(office['id'], office['playbackId'], False), (own['id'], own['playbackId'], True)]
    print('zones: Office', office['playbackId'], '| own zone', own['playbackId'])
    for label, z in (('Office zone', office), ('own:true zone', own)):
        api('POST', '/queue/clear?zoneId=' + z['playbackId'], {})
        c = b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, user_agent=UA); c.add_cookies(cookies); pg = c.new_page()
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.add_init_script("try{localStorage.setItem('pm.tipSeen','1');localStorage.setItem('pm.zone','%s')}catch(e){}" % z['id'])
        pg.goto(base + '/'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(1500)
        pg.locator('[data-go=library]').first.tap(); pg.wait_for_selector('.agrid .al'); pg.wait_for_timeout(500)
        # play an album from the Library (the tile's play button)
        tile = pg.locator('.agrid .al[data-artist="Komiku"][data-album="It\'s time for adventure !"]').first; tile.scroll_into_view_if_needed()
        bx = tile.bounding_box()   # on the phone an album is played from its long-press menu
        pg.evaluate("([x,y])=>{const t=document.elementFromPoint(x,y); t.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerType:'touch',clientX:x,clientY:y}))}", [bx['x'] + bx['width'] / 2, bx['y'] + 40])
        pg.wait_for_timeout(900); pg.evaluate("document.dispatchEvent(new Event('touchend',{bubbles:true,cancelable:true}))"); pg.wait_for_timeout(900); print('   menu:', pg.evaluate("[...document.querySelectorAll('.pm-sheet [data-i], .pm-pop [data-i]')].map(e=>e.textContent.trim()).join(' | ')")); pg.locator('.pm-sheet [data-i], .pm-pop [data-i]').filter(has_text=re.compile(r'^\s*Play\s*$')).first.tap(); pg.wait_for_timeout(1500)
        pb = z['playbackId']; st, idx, n = zone_state(pb); print(label, 'after play: state', st, 'index', idx, 'of', n)
        ok(n >= 10, label + ': the album is in the queue (%d songs)' % n)
        pg.locator('[data-go=queue]').first.tap(); pg.wait_for_selector('.qt'); pg.wait_for_timeout(800)
        def snap():
            return pg.evaluate("""()=>({chip:document.querySelector('.qt .chip')?.innerText, rows:document.querySelectorAll('.pg .qr[data-qi]').length, now:document.querySelectorAll('.pg .qr.now').length,
              sum:document.querySelector('.qsum')?.innerText||'', end:!!document.querySelector('.qend'), nums:[...document.querySelectorAll('.pg .qr[data-qi]')].map(e=>e.dataset.qi).join(',')})""")
        s = snap(); print(' ', s)
        ok(s['chip'].startswith('%d songs' % n), label + ': the chip says %d songs (%s)' % (n, s['chip']))
        ok(s['rows'] == n and s['now'] == 1, label + ': every one of the %d songs is listed, with one Now playing row (%d rows)' % (n, s['rows']))
        ok('up next' in s['sum'] and ('%d up next' % (n - 1)) in s['sum'], label + ': the summary says how many are up next (%s)' % s['sum'])
        if z is office: pg.screenshot(path=shots + '/01-album-playing-queue.jpg', type='jpeg', quality=55)
        # jump to the LAST song (album played through): the list must not go empty
        api('POST', '/stream/jump?zoneId=' + pb, {'index': n - 1}); pg.wait_for_timeout(2500)
        s = snap(); print(' ', s)
        ok(s['rows'] == n and s['now'] == 1, label + ': on the last song all %d songs are still listed (%d rows)' % (n, s['rows']))
        ok(s['end'], label + ': it says that was the last song instead of showing an empty list')
        ok(s['sum'].startswith('Song %d of %d' % (n, n)), label + ': summary %s' % s['sum'])
        ok(pg.evaluate("[...document.querySelectorAll('.pg .qr[data-qi]')].every(e=>e.classList.contains('now') || e.querySelector('.n').textContent===String(+e.dataset.qi+1))"), label + ': rows are numbered by their place in the queue (Played rows keep their numbers)')
        if z is office: pg.screenshot(path=shots + '/02-last-song-queue.jpg', type='jpeg', quality=55)
        # finished queue: Next at the end
        api('POST', '/stream/next?zoneId=' + pb, {}); pg.wait_for_timeout(2500)
        s = snap(); st, idx, n2 = zone_state(pb)
        ok(s['rows'] == n2 and s['now'] == 1, label + ': after the queue ends (state %s, index %d) the list still shows all %d songs' % (st, idx, n2))
        # tap a row: plays from it
        pg.locator('.pg .qr[data-qi="3"]').first.tap(); pg.wait_for_timeout(2500)
        st, idx, n3 = zone_state(pb); ok(idx == 3, label + ': tapping a row plays from it (index %d)' % idx)
        s = snap(); ok(s['rows'] == 1 + (n3 - 4) and '%d up next' % (n3 - 4) in s['sum'] and s['now'] == 1, label + ': in the middle: Now playing + the %d up next are listed (%s)' % (n3 - 4, s['sum']))
        ok(pg.evaluate("/played . 3/i.test(document.querySelector('.qplh')?.innerText||'')"), label + ': the 3 songs already played are one tap away (Played - 3)')
        pg.locator('[data-act=qplayed]').first.tap(); pg.wait_for_timeout(500); s = snap()
        ok(s['rows'] == n3, label + ': opening Played lists all %d songs again (%d rows)' % (n3, s['rows']))
        if z is own: pg.screenshot(path=shots + '/03-played-open.jpg', type='jpeg', quality=55)
        c.close()
    ok(not errs, 'no page errors %s' % errs[:2])
    b.close()
print('RESULT', 'FAIL ' + ','.join(fails) if fails else 'PASS')
sys.exit(1 if fails else 0)
