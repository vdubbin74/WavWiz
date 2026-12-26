#!/usr/bin/env python3
r"""Dec 14 2026 final design review, items 1-7 and 9 (item 8 is unlock-chip.py). Takes small shots into review2/.
 1 phone remote search: the 'Put a speaker in a zone' card never overlaps the Library title / search box
 2 the results count includes remote results (and is exact)
 3 Music folders: no stray control, the path wraps at / and \ not mid-word
 4 phone zone sheet: Max volume is a thin slider in every state (0 speakers, 100 %, locked)
 5 desktop zone edit: the bottom player bar stays opaque
 6 phone Home edit mode: one Done
 7 art fallbacks: tiles without a cover show the logo placeholder
 9 A-Z rail: fisheye inside the rail column, bubble just left of the rail
Usage: review2.py [base] [cookiejar] [outdir]"""
import sys, os, json
from playwright.sync_api import sync_playwright
B = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:47900'
J = sys.argv[2] if len(sys.argv) > 2 else '/workspace/programmer/wavwiz-premium-testdata/cj.txt'
O = sys.argv[3] if len(sys.argv) > 3 else '/workspace/programmer/wavwiz-premium-shots/review2'
os.makedirs(O, exist_ok=True)
cookies = [{'name': p[5], 'value': p[6], 'domain': 'localhost', 'path': '/'} for p in (l.rstrip('\n').split('\t') for l in open(J) if not l.startswith('# ')) if len(p) == 7]
UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
fails = []
def check(name, ok, info=''):
    print(('PASS ' if ok else 'FAIL ') + name + (' | ' + str(info) if info else ''))
    if not ok: fails.append(name)
def mk(br, phone):
    c = br.new_context(viewport={'width': 390, 'height': 844} if phone else {'width': 1280, 'height': 720}, is_mobile=phone, has_touch=phone, user_agent=UA if phone else None)
    c.add_cookies(cookies); pg = c.new_page(); pg.errs = []; pg.on('pageerror', lambda e: pg.errs.append(str(e)))
    pg.add_init_script("try{localStorage.setItem('pm.tipSeen','1')}catch(e){}"); return pg
def go(pg, h):
    pg.goto(B + '/' + h); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(1500)
def jpg(pg, name, clip=None):
    pg.screenshot(path=O + '/' + name + '.jpg', type='jpeg', quality=60, **({'clip': clip} if clip else {}))
def no_speakers(route):   # every zone without speakers: the first-sound card shows, Max volume has no speakers
    r = route.fetch(); d = r.json()
    for g in d: g['deviceIds'] = []
    route.fulfill(response=r, json=d)
REMOTE = {'albums': [{'id': 'al1', 'album': 'Remote Test Album', 'artist': 'Remote Test Artist', 'artUrl': None}],
          'tracks': [{'id': 's1', 'title': 'Remote Song One', 'artist': 'Remote Test Artist', 'album': 'Remote Test Album', 'durationMs': 120000},
                     {'id': 's2', 'title': 'Remote Song Two', 'artist': 'Remote Test Artist', 'album': 'Remote Test Album', 'durationMs': 130000}]}
def mock_remote(pg):
    pg.route('**/api/v1/remote/servers', lambda r: r.fulfill(json={'available': True, 'servers': [{'id': 'nv1', 'url': 'http://nas:4533', 'label': 'Navidrome', 'online': True}]}))
    pg.route('**/api/v1/remote/nv1/search**', lambda r: r.fulfill(json=REMOTE))
with sync_playwright() as p:
    br = p.chromium.launch(executable_path='/usr/bin/google-chrome')
    # ---- 1 + 2: phone remote search with no speakers in any zone
    pg = mk(br, True); mock_remote(pg); pg.route('**/api/v1/groups', no_speakers)
    go(pg, '#home')
    ov = pg.evaluate("(()=>{const f=document.querySelector('.firsts'),h=document.querySelector('.hdr'); if(!f||!h) return null; const a=f.getBoundingClientRect(),b=h.getBoundingClientRect(); return {fTop:a.top,fBot:a.bottom,hTop:b.top,hBot:b.bottom}})()")
    check('1 Home: the Put a speaker card does not overlap the header', ov is not None and (ov['fBot'] <= ov['hTop'] + 1 or ov['fTop'] >= ov['hBot'] - 1), ov)
    jpg(pg, 'phone-home-firstcard', {'x': 0, 'y': 0, 'width': 390, 'height': 330})
    go(pg, '#library')
    ov = pg.evaluate("(()=>{const f=document.querySelector('.firsts'),h=document.querySelector('.hdr'),s=document.querySelector('.srch'); if(!f) return 'nocard'; const q=e=>e.getBoundingClientRect(),a=q(f); return [h,s].filter(Boolean).every(e=>{const b=q(e); return a.bottom<=b.top+1||a.top>=b.bottom-1})})()")
    check('1 Library: the card does not overlap the title / search box', ov in (True, 'nocard'), ov)
    jpg(pg, 'phone-library-firstcard', {'x': 0, 'y': 0, 'width': 390, 'height': 330})
    pg.locator('input[data-search]').first.tap(); pg.keyboard.type('zzqq', delay=40); pg.wait_for_selector('.srq .dim', timeout=10000); pg.wait_for_function("/^3 results/.test((document.querySelector('.srq .dim')||{}).textContent||'')", timeout=10000); pg.wait_for_timeout(500)
    txt = pg.evaluate("document.body.innerText")
    n = pg.evaluate("(()=>{const e=document.querySelector('.srq .dim'); return e?e.textContent:null})()")
    check('1 remote search: the card is gone while results show', pg.locator('.firsts:visible').count() == 0, pg.locator('.firsts:visible').count())
    check('2 count says 3 results for 1 remote album + 2 remote songs (not 0+)', n is not None and n.strip().startswith('3 results'), n)
    jpg(pg, 'phone-remote-search', {'x': 0, 'y': 0, 'width': 390, 'height': 560})
    check('2 the remote section shows its own count', 'Remote · Navidrome' in txt and pg.evaluate("[...document.querySelectorAll('.sh h3')].some(h=>/Remote/.test(h.textContent)&&/3/.test(h.textContent))"))
    # local + remote: the count is the exact sum of what is listed
    pg.locator('input[data-search]').first.fill('komiku'); pg.wait_for_timeout(3500)
    tot = pg.evaluate("""(()=>{const e=document.querySelector('.srq .dim'); const m=/^(\d+)(\+?)/.exec(e?e.textContent.trim():''); if(!m) return null;
      const secs=[...document.querySelectorAll('.sh h3')].map(h=>{const d=h.querySelector('.dim'); return d?+d.textContent:0}).reduce((a,b)=>a+b,0); return {shown:+m[1],plus:m[2],sections:secs,text:e.textContent.trim()}})()""")
    check('2 local + remote: the shown count equals the sum of the section counts', tot is not None and tot['shown'] == tot['sections'], tot)
    check('2 no page errors (search)', not pg.errs, pg.errs[:2])
    pg.context.close()
    # desktop dropdown + count
    pg = mk(br, False); mock_remote(pg); go(pg, '#library')
    pg.locator('input[data-search]').first.click(); pg.keyboard.type('zzqq', delay=40); pg.wait_for_timeout(2500); jpg(pg, 'desktop-remote-search', {'x': 0, 'y': 0, 'width': 1280, 'height': 420})
    pg.keyboard.press('Enter'); pg.wait_for_timeout(2500)
    n = pg.evaluate("(()=>{const e=document.querySelector('.srq .dim'); return e?e.textContent:null})()")
    check('2 desktop full results: 3 results', n is not None and n.strip().startswith('3 results'), n); jpg(pg, 'desktop-remote-results', {'x': 0, 'y': 0, 'width': 1280, 'height': 420}); pg.context.close()

    # ---- 3: Music folders sheet with a long Windows path
    pg = mk(br, True)
    long = 'C:\\Users\\trevo\\Music\\Lossless Collection\\cc-music-archive-2026'
    pg.route('**/api/v1/library/roots', lambda r: r.fulfill(json=[{'id': 1, 'path': long, 'tracks': 69}, {'id': 2, 'path': '/workspace/site-shots-070/cc-music', 'tracks': 12}]) if r.request.method == 'GET' else r.continue_())
    go(pg, '#home'); pg.evaluate("(()=>{const b=document.createElement('span');b.dataset.act='classic';b.dataset.what='library';document.getElementById('app').append(b);b.click();b.remove()})()"); pg.wait_for_timeout(1500)
    broken = pg.evaluate("""(()=>{const out=[]; for(const b of document.querySelectorAll('.pm-pop .mfr b')){ const w=document.createTreeWalker(b,NodeFilter.SHOW_TEXT); let n; while(n=w.nextNode()){ const t=n.textContent; const re=/[^\\\\\/ -]+/g; let m; while(m=re.exec(t)){ const r=document.createRange(); r.setStart(n,m.index); r.setEnd(n,m.index+m[0].length); const rows=new Set([...r.getClientRects()].map(x=>Math.round(x.top))); if(rows.size>1) out.push(m[0]) } } } return out})()""")
    check('3 Music folders: no path segment is broken mid-word', not broken, broken)
    stray = pg.evaluate("[...document.querySelectorAll('body button, body .ww-close, body [class*=close], body .x')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&!e.closest('.pm-sheet')&&getComputedStyle(e).visibility!='hidden'}).map(e=>e.className)")
    check('3 Music folders: nothing but the sheet is drawn above the page', not stray, stray)
    jpg(pg, 'phone-music-folders', {'x': 0, 'y': 330, 'width': 390, 'height': 514}); pg.context.close()

    # ---- 4: zone sheet Max volume in every state
    pg = mk(br, True); go(pg, '#home'); thick = []
    for i in range(pg.locator('.zc').count()):
        pg.locator('.zc').nth(i).tap(); pg.wait_for_timeout(700)
        h = pg.evaluate("(()=>{const i=document.querySelector('.zsheet .capctl .track i'); return i?Math.round(i.getBoundingClientRect().height):null})()")
        if i == 1: jpg(pg, 'phone-zone-sheet-maxvol', {'x': 0, 'y': 230, 'width': 390, 'height': 200})
        if h is None or h > 6 or h < 3: thick.append((i, h))
        pg.evaluate("document.querySelector('.scrim[data-act=closezone]')?.click()"); pg.wait_for_timeout(450)
    check('4 phone zone sheets: the Max volume fill is the thin 4px slider in every zone', not thick, thick); pg.context.close()
    pg = mk(br, True); pg.route('**/api/v1/groups', no_speakers); go(pg, '#home'); pg.locator('.zc').nth(0).tap(); pg.wait_for_timeout(700)
    h = pg.evaluate("(()=>{const i=document.querySelector('.zsheet .capctl .track i'),t=document.querySelector('.zsheet .capctl .track'); return [Math.round(i.getBoundingClientRect().height), t.getAttribute('aria-valuenow')]})()")
    check('4 zone with no speakers (100 %): thin slider too', 3 <= h[0] <= 6, h); pg.context.close()

    # ---- 5: desktop zone edit keeps the player bar opaque
    pg = mk(br, False); go(pg, '#home'); pg.locator('[data-act=zoneedit]').first.click(); pg.wait_for_timeout(700)
    bar = pg.evaluate("(()=>{const b=document.querySelector('.bar'),c=getComputedStyle(b); const m=/rgba?\\(([^)]*)\\)/.exec(c.backgroundColor); return {bg:c.backgroundColor,bf:c.backdropFilter,cls:document.documentElement.classList.contains('pm-zedit')}})()")
    check('5 edit mode: the bar has a solid background and no see-through blur', bar['cls'] and bar['bg'].startswith('rgb(') and bar['bf'] in ('none', ''), bar)
    jpg(pg, 'desktop-zone-edit-bar', {'x': 0, 'y': 430, 'width': 1280, 'height': 290})
    pg.locator('[data-act=zoneedit]').first.click(); pg.wait_for_timeout(500)
    check('5 leaving edit mode puts the normal bar back', not pg.evaluate("document.documentElement.classList.contains('pm-zedit')")); pg.context.close()

    # ---- 6: phone Home edit mode has one Done
    pg = mk(br, True); go(pg, '#home'); pg.locator('[data-act=zoneedit]').first.tap(); pg.wait_for_timeout(600)
    d = pg.evaluate("({edit:document.querySelectorAll('[data-act=zoneedit]').length, hdrOn:document.querySelectorAll('.hdr .ibtn.on').length, done:[...document.querySelectorAll('.hdr *, .zeditbar *')].filter(e=>e.children.length==0&&/^Done$/.test(e.textContent.trim())).length})")
    check('6 edit mode: exactly one Done control and no orange check in the header', d['edit'] == 1 and d['hdrOn'] == 0 and d['done'] == 1, d)
    jpg(pg, 'phone-home-edit', {'x': 0, 'y': 0, 'width': 390, 'height': 300})
    pg.locator('.zeditbar [data-act=zoneedit]').tap(); pg.wait_for_timeout(500)
    check('6 Done leaves edit mode and the pencil is back', pg.locator('.zeditbar').count() == 0 and pg.locator('.hdr [data-act=zoneedit]').count() == 1); pg.context.close()

    # ---- 7: no cover -> the logo placeholder (covers answer 404, like albums without embedded art)
    for phone, name in ((True, 'phone'), (False, 'desktop')):
        pg = mk(br, phone); pg.route('**/api/v1/art/**', lambda r: r.fulfill(status=404, body=''))
        go(pg, '#library'); pg.wait_for_timeout(800)
        st = pg.evaluate("(()=>{const a=[...document.querySelectorAll('.al .art')].slice(0,8); return {n:a.length, ph:a.filter(e=>e.querySelector(':scope > svg.gencover')).length}})()")
        check('7 %s Library albums: every tile without a cover has the generated cover' % name, st['n'] > 0 and st['ph'] == st['n'], st)
        # Dec 14 2026: the logo placeholder was replaced by the original generated covers (Trevor 1:48 PM); placeholder.svg was dropped
        jpg(pg, name + '-library-art-fallback', {'x': 0, 'y': 120, 'width': 390 if phone else 1280, 'height': 420 if phone else 300})
        pg.locator('input[data-search]').first.click(); pg.keyboard.type('komiku', delay=40); pg.wait_for_timeout(1500)
        if phone: pg.wait_for_timeout(1500)
        st = pg.evaluate("(()=>{const a=[...document.querySelectorAll('.al .art, .lb5th')].slice(0,6); return {n:a.length, ph:a.filter(e=>e.querySelector(':scope > svg.gencover')).length}})()")
        check('7 %s search results: albums use the generated cover too' % name, st['n'] == 0 or st['ph'] == st['n'], st)
        jpg(pg, name + '-search-art-fallback', {'x': 0, 'y': 0, 'width': 390 if phone else 1280, 'height': 560 if phone else 420}); pg.context.close()

    # ---- 9: A-Z rail
    pg = mk(br, True); go(pg, '#library'); pg.evaluate("document.querySelector('[data-pill=artists]')?.click()"); pg.wait_for_timeout(1200)
    rail = pg.locator('.abc').first; rb = rail.bounding_box()
    check('9 the A-Z rail is on the artists page', rb is not None)
    if rb:
        zb = pg.locator('.abc span[data-abc="Z"]').first.bounding_box(); yb = pg.locator('.abc span[data-abc="X"]').first.bounding_box()
        for L, key in (('Z', 'z'), ('X', 'x'), ('M', 'm'), ('A', 'a')):
            sp = pg.locator('.abc span[data-abc="%s"]' % L).first.bounding_box()
            pg.mouse.move(sp['x'] + sp['width'] / 2, sp['y'] + sp['height'] / 2); pg.mouse.down(); pg.wait_for_timeout(250)
            out = pg.evaluate("""(()=>{const rail=document.querySelector('.abc').getBoundingClientRect(); const bad=[]; for(const s of document.querySelectorAll('.abc span.fx0,.abc span.fx1,.abc span.fx2')){ const r=document.createRange(); r.selectNodeContents(s); const g=r.getBoundingClientRect(); if(g.left<rail.left-0.5||g.right>rail.right+0.5||g.top<rail.top-0.5||g.bottom>rail.bottom+0.5) bad.push([s.dataset.abc,Math.round(g.left),Math.round(g.right),Math.round(g.top),Math.round(g.bottom)]) }
              const b=document.querySelector('.abc-bubble'); const bb=b&&b.getBoundingClientRect(); return {bad,rail:[rail.left,rail.right,rail.top,rail.bottom].map(Math.round),bubble:bb?[bb.left,bb.right].map(Math.round):null}})()""")
            check('9 slide to %s: the fisheye letters stay inside the rail' % L, not out['bad'], out)
            check('9 slide to %s: the bubble sits left of the rail, touching no rail letter' % L, out['bubble'] is not None and out['bubble'][1] <= out['rail'][0] + 1, out)
            if L in ('Z', 'M'): jpg(pg, 'phone-abc-' + key, {'x': 150, 'y': 150, 'width': 240, 'height': 600})
            pg.mouse.up(); pg.wait_for_timeout(200)
    check('no page errors (phone rail)', not pg.errs, pg.errs[:2]); pg.context.close()
    br.close()
print('RESULT ' + ('PASS' if not fails else 'FAIL (%d)' % len(fails)))
sys.exit(1 if fails else 0)
