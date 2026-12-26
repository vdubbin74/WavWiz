#!/usr/bin/env python3
"""Dec 14 2026 (Trevor): drag auto-scroll everywhere. Phone queue: the Up next grips now drag-reorder the queue, and holding a dragged
row near the bottom edge scrolls the list (shared drag auto-scroll helper, also used by zone reorder and desktop speaker / album drags).
Fills the Office queue with a long list, drags row 2 by its grip to the bottom edge, checks the list scrolled while held, drops it and checks
the server queue has the song moved later and that the phone list matches the server. Restores the Office queue afterwards.
Usage: queue-reorder.py [base] [cookiejar] [outdir]"""
import sys, os, json, time, urllib.request
from playwright.sync_api import sync_playwright
B = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:47900'
J = sys.argv[2] if len(sys.argv) > 2 else '/workspace/programmer/wavwiz-premium-testdata/cj.txt'
O = sys.argv[3] if len(sys.argv) > 3 else '/tmp/pm-queue-reorder'
os.makedirs(O, exist_ok=True)
cookies = [{'name': p[5], 'value': p[6], 'domain': 'localhost', 'path': '/'} for p in (l.rstrip('\n').split('\t') for l in open(J) if not l.startswith('# ')) if len(p) == 7]
UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
def api(method, path, body=None):
    req = urllib.request.Request(B + '/api/v1' + path, method=method, data=json.dumps(body).encode() if body is not None else None, headers={'Cookie': '; '.join(k['name'] + '=' + k['value'] for k in cookies), 'Origin': B, 'Content-Type': 'application/json'})
    raw = urllib.request.urlopen(req).read(); return json.loads(raw) if raw else None
fails = []
def check(name, ok, info=''):
    print(('PASS ' if ok else 'FAIL ') + name + (' | ' + str(info) if info else ''))
    if not ok: fails.append(name)
def qids(Z):
    d = api('GET', '/queue?zoneId=' + Z); items = d.get('items') or d.get('queue') or []
    return [x.get('title') for x in items], d.get('index')
office = next(g for g in api('GET', '/groups') if g['name'] == 'Office'); Z = 'g:%d' % office['id']
orig_titles, orig_idx = qids(Z)
seen, tracks = set(), []
for term in ('a', 'e', 'o', 'i'):
    for t in api('GET', '/library/searchall?q=%s&limit=60' % term).get('tracks', []):
        if t['id'] not in seen: seen.add(t['id']); tracks.append(t['id'])
tracks = tracks[:28]
api('POST', '/stream/play?zoneId=' + Z, {'kind': 'tracks', 'ids': tracks, 'zoneId': Z})
api('POST', '/stream/jump?zoneId=' + Z, {'index': 0, 'zoneId': Z}); api('POST', '/stream/pause?zoneId=' + Z, {'zoneId': Z}); time.sleep(2)
before, idx = qids(Z)
check('setup: long Office queue (%d songs, index %s)' % (len(before), idx), len(before) >= 15 and idx == 0)
with sync_playwright() as p:
    br = p.chromium.launch(executable_path='/usr/bin/google-chrome')
    c = br.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, user_agent=UA); c.add_cookies(cookies); pg = c.new_page()
    errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.add_init_script("try{localStorage.setItem('pm.tipSeen','1'); localStorage.setItem('pm.zone','%d')}catch(e){}" % office['id'])
    pg.goto(B + '/#queue'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(2500)
    g = pg.locator('.qr[data-qi="1"] .gr'); bb = g.bounding_box()
    check('Up next row 2 has a grip', bb is not None)
    sc0 = pg.evaluate("(()=>{const r=document.querySelector('.qr[data-qi=\"1\"]'); for(let e=r;e;e=e.parentElement){const o=getComputedStyle(e).overflowY; if((o=='auto'||o=='scroll')&&e.scrollHeight>e.clientHeight+2) return e.scrollTop} return document.scrollingElement.scrollTop})()")
    pg.mouse.move(bb['x'] + bb['width'] / 2, bb['y'] + bb['height'] / 2); pg.mouse.down()
    for y in range(int(bb['y']), 820, 40): pg.mouse.move(bb['x'] + 5, y); pg.wait_for_timeout(30)
    pg.mouse.move(bb['x'] + 5, 822); pg.wait_for_timeout(1500)
    pg.screenshot(path=O + '/phone-queue-drag-held.jpg', type='jpeg', quality=55)
    sc1 = pg.evaluate("(()=>{const r=document.querySelector('.qr.zdrag'); if(!r) return -1; for(let e=r;e;e=e.parentElement){const o=getComputedStyle(e).overflowY; if((o=='auto'||o=='scroll')&&e.scrollHeight>e.clientHeight+2) return e.scrollTop} return document.scrollingElement.scrollTop})()")
    check('holding the dragged row at the bottom edge auto-scrolls the queue', sc1 > sc0 + 150, (sc0, sc1))
    pg.mouse.move(bb['x'] + 5, 600); pg.wait_for_timeout(200); pg.mouse.up(); pg.wait_for_timeout(2000)
    after, idx2 = qids(Z); moved = before[1]
    check('the drop is saved on the server (row 2 moved later)', after.index(moved) > 3 and sorted(after) == sorted(before) and idx2 == 0, (after.index(moved) if moved in after else None, idx2))
    ui = pg.evaluate("[...document.querySelectorAll('.qr[data-qi]')].sort((a,b)=>a.dataset.qi-b.dataset.qi).map(r=>r.querySelector('b').textContent)")
    check('the phone list matches the server order', ui[:len(after)] == after, (ui[:5], after[:5]))
    pg.goto(B + '/#queue'); pg.reload(); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(1500)
    pg.screenshot(path=O + '/phone-queue-after.jpg', type='jpeg', quality=55)
    check('no page errors', not errs, errs[:3])
    # desktop: HTML5 drags (speaker to a zone / the tray, album to a playlist) use the same helper. Playwright never starts a native
    # HTML5 drag here (it does not on the e1bb0ea baseline either), so the dragover stream is synthesized at the bottom edge.
    d = br.new_context(viewport={'width': 1280, 'height': 560}); d.add_cookies(cookies); dp = d.new_page(); dp.on('pageerror', lambda e: errs.append(str(e)))
    dp.add_init_script("try{localStorage.setItem('pm.tipSeen','1')}catch(e){}")
    dp.goto(B + '/#zones'); dp.wait_for_selector('html.pm'); dp.wait_for_timeout(2000)
    res = dp.evaluate("""async()=>{const t=document.querySelector('[data-dev]')||document.querySelector('.pg'); let s=t; const sc=(()=>{for(let e=t;e;e=e.parentElement){const o=getComputedStyle(e).overflowY; if((o=='auto'||o=='scroll')&&e.scrollHeight>e.clientHeight+2) return e} return document.scrollingElement})();
      const a=sc.scrollTop, room=sc.scrollHeight-sc.clientHeight; for(let i=0;i<20;i++){const dt=new DataTransfer(); dt.setData('text/plain','x'); t.dispatchEvent(new DragEvent('dragover',{bubbles:true,cancelable:true,clientX:400,clientY:innerHeight-8,dataTransfer:dt})); await new Promise(r=>setTimeout(r,50));}
      const b=sc.scrollTop; document.dispatchEvent(new DragEvent('dragend',{bubbles:true})); await new Promise(r=>setTimeout(r,200)); const c=sc.scrollTop; return {a,b,c,room}}""")
    check('desktop Zones & speakers: a drag held at the bottom edge scrolls the page, and stops on drop', res['room'] < 20 or (res['b'] > res['a'] + 40 and abs(res['c'] - res['b']) < 30), res)
    dp.screenshot(path=O + '/desktop-zones-drag-scrolled.jpg', type='jpeg', quality=55)
    check('no page errors (desktop)', not errs, errs[:3])
    br.close()
# restore the Office queue the other tests expect
if orig_titles:
    ids = [t['id'] for t in api('GET', '/library/searchall?q=komiku&limit=20')['tracks']][:6]
    api('POST', '/stream/play?zoneId=' + Z, {'kind': 'tracks', 'ids': ids, 'zoneId': Z})
    api('POST', '/stream/jump?zoneId=' + Z, {'index': orig_idx or 0, 'zoneId': Z}); api('POST', '/stream/pause?zoneId=' + Z, {'zoneId': Z})
print('RESULT ' + ('PASS' if not fails else 'FAIL (%d)' % len(fails)))
sys.exit(1 if fails else 0)
