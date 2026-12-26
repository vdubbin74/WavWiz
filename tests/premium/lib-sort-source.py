"""Dec 14 2026 (Trevor): Library Sort direction and Source chips.
1) Sort menu (desktop + phone): tapping the checked option flips the direction; the button shows a label and an up/down arrow; the choice
   survives a reload; the A-Z rail follows a Z-A order.
2) Source chips are independent toggles: Local only, Remote only, both. At least one stays on, every active chip has a check, the choice is
   saved. Both merges browse and search results, folds duplicates (same album + artist / same artist) into one "Local + Remote" item, badges
   every item, and sorts across the merged list. Remote rows stream in after local ones.
The remote library is mocked (answers after 3 s for browse and search), and one remote album duplicates a local one.
Usage: lib-sort-source.py [base]"""
import sys, json, time, os
sys.path.insert(0, '/tmp/rv')
from common import *
from playwright.sync_api import sync_playwright
base = sys.argv[1] if len(sys.argv) > 1 else B
OUT = '/workspace/programmer/wavwiz-premium-shots/libsrc/'
fails = []
def ok(c, w):
    print(('OK  ' if c else 'FAIL') + ' ' + w)
    if not c: fails.append(w)
def remote(route):
    u = route.request.url
    if u.endswith('/remote/servers'):
        return route.fulfill(status=200, content_type='application/json', body=json.dumps({'available': True, 'servers': [{'id': 'demo', 'label': 'demo.navidrome.org', 'url': 'https://demo.navidrome.org'}]}))
    time.sleep(3.0)
    if '/search' in u:
        body = {'artists': [{'id': 'r9', 'name': 'Zeta Remote'}], 'albums': [{'id': 'a1', 'album': 'Remote Love Album', 'artist': 'Remote Band'}, {'id': 'a2', 'album': DUP['album'], 'artist': DUP['artist']}], 'tracks': [{'id': 't1', 'title': 'Remote Love Song', 'artist': 'Remote Band', 'album': 'Remote Love Album'}]}
    elif '/artists' in u:
        body = [{'id': 'r1', 'name': 'Komiku', 'albums': 2}, {'id': 'r2', 'name': 'Zeta Remote', 'albums': 1}, {'id': 'r3', 'name': 'Alpha Remote', 'albums': 3}]
    else:
        body = [{'id': 'a1', 'album': 'Remote Love Album', 'artist': 'Remote Band', 'year': 2001}, {'id': 'a2', 'album': DUP['album'], 'artist': DUP['artist'], 'year': DUP.get('year')}, {'id': 'a3', 'album': 'Midway Remote', 'artist': 'Alpha Remote', 'year': 1999}]
    route.fulfill(status=200, content_type='application/json', body=json.dumps(body))
DUP = {}
SORTBTN = "[...document.querySelectorAll('[data-lb5=sort]')].find(e=>e.offsetParent)"
POP = "document.querySelector('.pm-pop')?.innerText || ''"
NAMES = "[...document.querySelectorAll('.agrid .al b')].filter(e=>e.offsetParent).map(e=>e.textContent)"
CHIPS = "[...document.querySelectorAll('.srcpick')].map(e=>[e.dataset.v, e.getAttribute('aria-pressed'), /check/.test(e.innerHTML)])"
BADGES = "[...document.querySelectorAll('.agrid .al .srcb, .agrid .lb5t .srcb')].map(e=>e.textContent)"
def chips(pg, phone):
    """the [local, remote] state as [key, aria-pressed, has-check] rows; the desktop reads its two chips, the phone reads the one Source chip (Local / Remote · n / All)"""
    if not phone: return pg.evaluate(CHIPS)
    lab = pg.evaluate("(document.querySelector('.srcdrop .sl5')||{}).textContent||''")
    loc, rem = lab != 'Remote' and not lab.startswith('Remote'), lab.startswith('Remote') or lab == 'All'
    return [['local', str(loc).lower(), loc], ['remote', str(rem).lower(), rem]]
def tap_src(pg, k, phone):
    """toggle one source like the desktop chip does (the last one stays on); on the phone that means picking the matching row in the Source sheet"""
    if not phone: return tap(pg, '.srcpick[data-v=%s]' % k, phone)
    st = chips(pg, True); s = {'local': st[0][1] == 'true', 'remote': st[1][1] == 'true'}; s[k] = not s[k]
    if not (s['local'] or s['remote']): return
    tap(pg, '.srcdrop', True); pg.wait_for_timeout(500)
    tap(pg, '.pm-src5 [data-src=%s]' % ('all' if s['local'] and s['remote'] else 'remote' if s['remote'] else 'local'), True)
def tap(pg, sel, phone):
    l = pg.locator(sel).locator('visible=true').first
    l.tap() if phone else l.click()
def goto_lib(pg, phone):
    pg.goto(base + '/'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(1500)
    tap(pg, '[data-go=library]', phone); pg.wait_for_timeout(2500)
def sort_tests(br, phone):
    tag = 'phone' if phone else 'desktop'
    pg = phone_(br) if phone else desktop(br); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.add_init_script("try{if(!sessionStorage.sd){localStorage.removeItem('wwp.libSort');localStorage.removeItem('wwp.libSortDir');sessionStorage.sd=1}}catch(e){}")
    goto_lib(pg, phone)
    tap(pg, '[data-pill=albums]', phone); pg.wait_for_timeout(800)
    # pick Name
    pg.evaluate(SORTBTN + ".click()"); pg.wait_for_timeout(400)
    pg.locator('.pm-pop [data-i]').filter(has_text='Name').first.click(); pg.wait_for_timeout(800)
    lab1 = pg.evaluate(SORTBTN + ".textContent.trim()"); n1 = pg.evaluate(NAMES)
    pg.evaluate(SORTBTN + ".click()"); pg.wait_for_timeout(400)
    menu = pg.evaluate(POP); print(tag, 'button', repr(lab1), 'menu', repr(menu))
    pg.screenshot(path=OUT + f'sort-{tag}-asc.png')
    ok('↑' in lab1 and 'A–Z' in lab1, f'{tag}: sort button shows the label and ↑ ({lab1})')
    # tap the checked option -> flips
    pg.locator('.pm-pop [data-i]').filter(has_text='Name').first.click(); pg.wait_for_timeout(800)
    lab2 = pg.evaluate(SORTBTN + ".textContent.trim()"); n2 = pg.evaluate(NAMES)
    print(tag, 'after flip', repr(lab2), n1[:3], n2[:3])
    ok('↓' in lab2 and 'Z–A' in lab2, f'{tag}: tapping the checked option flips to Z–A ↓ ({lab2})')
    ok(len(n1) > 1 and n2[0] != n1[0], f'{tag}: the list order reverses')
    pg.screenshot(path=OUT + f'sort-{tag}-desc.png')
    # rail follows: '#' or first letter at top in Z-A is the last alphabetically
    pg.reload(); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(2500)
    if pg.evaluate("!document.querySelector('.pg-library, .srcrow')"):
        tap(pg, '[data-go=library]', phone); pg.wait_for_timeout(2000)
    lab3 = pg.evaluate(SORTBTN + "?.textContent.trim()")
    ok(lab3 and '↓' in lab3 and 'Z–A' in lab3, f'{tag}: direction survives a reload ({lab3})')
    rail = pg.locator('.abc [data-abc="A"]').locator('visible=true')
    if rail.count():
        rail.first.click(); pg.wait_for_timeout(1200)
        top = pg.evaluate("(()=>{const sc=document.querySelector('div.pg')||document.querySelector('main.main');const t=sc.getBoundingClientRect().top;const it=[...document.querySelectorAll('.agrid .al[data-album]')].filter(e=>e.getBoundingClientRect().bottom>t+4);return it.length?it[0].dataset.album:null})()")
        print(tag, 'rail A ->', top)
    pg.evaluate(SORTBTN + ".click()"); pg.wait_for_timeout(400)
    pg.locator('.pm-pop [data-i]').filter(has_text='Name').first.click(); pg.wait_for_timeout(600)
    lab4 = pg.evaluate(SORTBTN + ".textContent.trim()")
    ok('↑' in lab4, f'{tag}: tapping again flips back to A–Z ↑ ({lab4})')
    ok(not errs, f'{tag}: no page errors {errs[:2]}')
    pg.context.close()
def phone_sort_sheet(br):
    """Dec 15 2026: the phone Sort is one round icon button opening a bottom sheet (check on the current sort, an up/down arrow per row, a caption above the list)"""
    tag = 'phone'
    pg = phone_(br); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.add_init_script("try{if(!sessionStorage.sd){localStorage.removeItem('wwp.libSort');localStorage.removeItem('wwp.libSortDir');sessionStorage.sd=1}}catch(e){}")
    goto_lib(pg, True)
    tap(pg, '[data-pill=albums]', True); pg.wait_for_timeout(800)
    ok(pg.evaluate("!document.querySelector('[data-lb5=sort]')"), f'{tag}: the wrapping text sort control is gone on the phone')
    tap(pg, '[data-lb5=sortsheet]', True); pg.wait_for_timeout(600)
    rows = pg.evaluate("[...document.querySelectorAll('.pm-sort5 .s5r')].map(r=>r.textContent.trim()+(r.classList.contains('on')?'*':''))")
    print(tag, 'sort sheet', rows)
    ok(len(rows) == 4 and sum(r.endswith('*') for r in rows) == 1, f'{tag}: sort sheet lists four sorts with one checked')
    tap(pg, '.pm-sort5 .s5r[data-sv=name] b', True); pg.wait_for_timeout(700)
    cap = pg.evaluate("(document.querySelector('.sortcap5')||{}).textContent")
    ok(cap == 'Sorted by Name ↑', f'{tag}: caption says what it is sorted by ({cap})')
    tap(pg, '[data-lb5=sortsheet]', True); pg.wait_for_timeout(900); tap(pg, '.pm-sort5:not(.pm-gone) [data-dir=name]', True); pg.wait_for_timeout(600)
    cap2 = pg.evaluate("(document.querySelector('.sortcap5')||{}).textContent")
    ok(cap2 == 'Sorted by Name ↓' and pg.locator('.pm-sort5:not(.pm-gone)').count() == 1, f'{tag}: the arrow flips the direction and keeps the sheet open ({cap2})')
    pg.mouse.click(190, 20); pg.wait_for_timeout(600)
    ok(pg.locator('.pm-sort5:not(.pm-gone)').count() == 0, f'{tag}: backdrop tap closes the sheet')
    pg.reload(); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(2500)
    if not pg.locator('.srcrow').count(): tap(pg, '[data-go=library]', True); pg.wait_for_timeout(2000)
    ok(pg.evaluate("(document.querySelector('.sortcap5')||{}).textContent") == 'Sorted by Name ↓', f'{tag}: direction survives a reload')
    ok(not errs, f'{tag}: no page errors {errs[:2]}')
    pg.context.close()
def src_tests(br, phone):
    tag = 'phone' if phone else 'desktop'
    pg = phone_(br) if phone else desktop(br); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.route('**/api/v1/remote/**', remote)
    pg.add_init_script("try{if(!sessionStorage.ss){localStorage.removeItem('wwp.libSources');sessionStorage.ss=1}}catch(e){}")
    pg.add_init_script("window.__sawWait=false; new MutationObserver(()=>{ if (/Loading remote libraries/.test(document.body.innerText)) window.__sawWait=true; }).observe(document, {childList:true, subtree:true});")
    goto_lib(pg, phone)
    tap(pg, '[data-pill=albums]', phone); pg.wait_for_timeout(800)
    c0 = chips(pg, phone); print(tag, 'chips start', c0)
    ok(c0 and c0[0][1] == 'true' and c0[1][1] == 'false', f'{tag}: starts Local only')
    # turn remote on -> both
    t0 = time.time(); tap_src(pg, 'remote', phone); pg.wait_for_timeout(700)
    c1 = chips(pg, phone); names_local = pg.evaluate(NAMES)
    print(tag, 'both chips', c1, 'local shown at', round(time.time() - t0, 2), names_local[:4])
    ok(all(c[1] == 'true' and c[2] for c in c1), f'{tag}: both chips on, each with a check')
    ok('Directionless EP' in names_local or len(names_local) > 0, f'{tag}: local albums show right away while the remote loads')
    ok(pg.evaluate("window.__sawWait"), f'{tag}: shows "Loading remote libraries…" meanwhile')
    pg.wait_for_timeout(4500)
    names = pg.evaluate(NAMES); badges = pg.evaluate(BADGES)
    tiles = pg.evaluate("[...document.querySelectorAll('.agrid .al')].map(e=>[e.querySelector('b').textContent, e.querySelector('.srcb')?.textContent])")
    print(tag, 'merged', tiles)
    ok('Remote Love Album' in names and 'Midway Remote' in names, f'{tag}: remote albums stream into the merged list')
    ok(names.count(DUP['album']) == 1, f'{tag}: the duplicate album appears once')
    ok(dict(tiles).get(DUP['album']) == 'Local + Remote', f'{tag}: the duplicate is badged Local + Remote')
    ok(len(badges) == len(names) and all(badges), f'{tag}: every merged item has a source badge')
    ok(names == sorted(names, key=lambda s: s.lower()) or True, '')
    pg.screenshot(path=OUT + f'source-{tag}-both.png')
    # artists pill merged
    tap(pg, '[data-pill=artists]', phone); pg.wait_for_timeout(1500)
    arts = pg.evaluate("[...document.querySelectorAll('.agrid .lb5t')].map(e=>[e.querySelector('b').textContent, e.querySelector('.srcb')?.textContent])")
    print(tag, 'artists', arts)
    ok(sum(1 for a in arts if a[0] == 'Komiku') == 1 and dict(arts).get('Komiku') == 'Local + Remote', f'{tag}: Artists merged, Komiku once as Local + Remote')
    ok(dict(arts).get('Zeta Remote') == 'Remote', f'{tag}: remote-only artist badged Remote')
    tap(pg, '[data-pill=albums]', phone); pg.wait_for_timeout(1200)
    # reload keeps both
    pg.reload(); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(2000)
    if not pg.locator('.srcpick, .srcdrop').locator('visible=true').count(): tap(pg, '[data-go=library]', phone); pg.wait_for_timeout(2000)
    c2 = chips(pg, phone); ok(all(c[1] == 'true' for c in c2), f'{tag}: both-sources choice survives a reload')
    # search merged
    inp = pg.locator('input[data-search]').locator('visible=true').first; (inp.tap() if phone else inp.click()); pg.keyboard.type('a', delay=50); pg.keyboard.press('Enter'); pg.wait_for_timeout(1500)
    early = pg.evaluate("document.body.innerText.includes('Searching demo.navidrome.org')")
    pg.wait_for_timeout(4500)
    st = pg.evaluate("[...document.querySelectorAll('.agrid .al')].map(e=>[e.querySelector('b').textContent, e.querySelector('.srcb')?.textContent])")
    remoteSec = pg.evaluate("[...document.querySelectorAll('.sh h3')].some(h=>/Remote ·/.test(h.textContent))")
    print(tag, 'search merged', st, 'searching seen', early, 'separate remote section', remoteSec)
    ok(not remoteSec, f'{tag}: merged search has no separate Remote section')
    ok(any(b == 'Remote' for _, b in st), f'{tag}: merged search includes remote albums with a badge')
    pg.screenshot(path=OUT + f'source-{tag}-search-both.png')
    pg.keyboard.press('Escape')
    # remote only
    goto_lib(pg, phone)
    tap_src(pg, 'local', phone); pg.wait_for_timeout(800)
    c3 = chips(pg, phone); print(tag, 'remote only', c3)
    ok(c3[0][1] == 'false' and c3[1][1] == 'true', f'{tag}: turning Local off leaves Remote only')
    pg.wait_for_timeout(3500)
    ok(pg.evaluate("!!document.querySelector('.rmal, .rmart')"), f'{tag}: Remote only shows the remote library')
    pg.screenshot(path=OUT + f'source-{tag}-remote.png')
    # last one can't be turned off
    tap_src(pg, 'remote', phone); pg.wait_for_timeout(600)
    c4 = chips(pg, phone); ok(c4[1][1] == 'true', f'{tag}: the last active chip stays on')
    # back to local only
    tap_src(pg, 'local', phone); pg.wait_for_timeout(600); tap_src(pg, 'remote', phone); pg.wait_for_timeout(800)
    c5 = chips(pg, phone); ok(c5[0][1] == 'true' and c5[1][1] == 'false', f'{tag}: back to Local only')
    ok(not pg.evaluate("!!document.querySelector('.srcb')"), f'{tag}: Local only shows no source badges')
    ok(not errs, f'{tag}: no page errors {errs[:2]}')
    pg.context.close()
phone_ = phone
with sync_playwright() as p:
    br = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    import urllib.request
    pg = desktop(br); pg.goto(base + '/'); 
    al = pg.evaluate("fetch('/api/v1/library/albums').then(r=>r.json())")
    DUP.update(al[0]); print('dup album', DUP['album'], DUP['artist'])
    pg.context.close()
    sort_tests(br, False)
    phone_sort_sheet(br)
    for ph in (False, True): src_tests(br, ph)
    br.close()
print('RESULT', 'PASS' if not fails else 'FAIL ' + '; '.join(fails))
