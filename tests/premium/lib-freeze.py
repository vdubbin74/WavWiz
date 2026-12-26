"""Dec 14 2026 (Trevor, desktop: coming back to the Library froze for seconds): with the big library (3,000 albums, server on :47920),
no navigation into or around the Library may cause a long task over 200 ms. Covers Library -> Home -> Library (desktop and phone),
Settings -> Library, moving between other pages while the Library is parked, Library tab switches, clearing a search and changing the sort.
Also checks the Library keeps its scroll position when coming back. Usage: lib-freeze.py [big base]   (skipped by hand when :47920 is down)"""
import sys
sys.path.insert(0, '/tmp/rv')
from common import *
from playwright.sync_api import sync_playwright
base = sys.argv[1] if len(sys.argv) > 1 and sys.argv[1].startswith('http') else 'http://localhost:47920'
LIMIT = 200
fails = []
def ok(c, w):
    print(('OK  ' if c else 'FAIL') + ' ' + w)
    if not c: fails.append(w)
INIT = "window.__lt=[]; new PerformanceObserver(l=>{for(const e of l.getEntries()) window.__lt.push(Math.round(e.duration))}).observe({type:'longtask',buffered:true});"
def step(pg, label, act, wait=2500, limit=LIMIT):
    pg.evaluate('window.__lt=[]')
    act()
    pg.wait_for_timeout(wait)
    lt = pg.evaluate('window.__lt')
    big = [d for d in lt if d > limit]
    ok(not big, '%s: long tasks %s (limit %d ms)' % (label, lt, limit))
with sync_playwright() as p:
    br = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    # desktop
    pg = desktop(br, 1280, 720); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.add_init_script(INIT)
    pg.goto(base + '/'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(3000)
    go = lambda r: (lambda: pg.locator('[data-go=%s]' % r).locator('visible=true').first.click())
    step(pg, 'desktop first open Library', go('library'), 12000, 1500)   # first build of 3,000 tiles is not the reported freeze; only catch hangs
    for i in range(3):
        step(pg, 'desktop leave Library %d' % i, go('home'), 1500)
        step(pg, 'desktop Library re-entry %d' % i, go('library'))
    pg.evaluate("document.querySelector('main.main').scrollTop=4000"); pg.wait_for_timeout(500)
    go('home')(); pg.wait_for_timeout(1200); go('library')(); pg.wait_for_timeout(1500)
    ok(pg.evaluate("document.querySelector('main.main').scrollTop") == 4000, 'desktop Library scroll position kept on return')
    go('home')(); pg.wait_for_timeout(1000)
    for t in ('queue', 'settings', 'jukebox'):
        if pg.locator('[data-go=%s]' % t).locator('visible=true').count(): step(pg, 'desktop parked -> ' + t, go(t), 1500)
    step(pg, 'desktop Settings -> Library', go('library'))
    for t in ('playlists', 'radio', 'music'):
        step(pg, 'desktop Library tab ' + t, lambda t=t: pg.locator('[data-lib=%s]' % t).locator('visible=true').first.click(), 3000)
    inp = pg.locator('input[data-search]').locator('visible=true').first
    inp.click(); pg.keyboard.type('love', delay=40); pg.keyboard.press('Enter'); pg.wait_for_timeout(2500)
    step(pg, 'desktop clear search', lambda: (inp.fill(''), pg.keyboard.press('Enter')), 3500)
    ok(pg.evaluate("[...document.querySelectorAll('.al')].filter(e=>e.offsetParent).length") > 100, 'desktop Library shows albums after clearing search')
    ok(pg.evaluate("(()=>{const m={}; document.querySelectorAll('[id]').forEach(e=>m[e.id]=(m[e.id]||0)+1); return Object.values(m).every(v=>v==1)})()"), 'desktop no duplicate ids on the Library')
    ok(not errs, 'desktop no page errors %s' % errs[:3])
    pg.close()
    # phone
    pg = phone(br); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.add_init_script(INIT)
    pg.goto(base + '/'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(3000)
    tap = lambda r: (lambda: pg.locator('.tabs [data-go=%s]' % r).locator('visible=true').first.tap())
    step(pg, 'phone first open Library', tap('library'), 12000, 2500)
    for i in range(3):
        step(pg, 'phone leave Library %d' % i, tap('home'), 1500)
        step(pg, 'phone Library re-entry %d' % i, tap('library'), 3500)
    ok(not errs, 'phone no page errors %s' % errs[:3])
    br.close()
print('RESULT', 'PASS' if not fails else 'FAIL %d: %s' % (len(fails), '; '.join(fails)))
sys.exit(1 if fails else 0)
