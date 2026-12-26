"""Dec 14 2026 (Trevor, iPhone: "search results in library take forever", "stuck searching", "app keeps freezing, especially after a search",
"I have to press library again to get search results", desktop dropdown covering the search box on the phone).
Phone Library search against a BIG library (114k songs; a second server on :47920 seeded by seed-big-library.py), iPhone emulation, CPU x4, WiFi-like network.
Results are INLINE in the Library view under the search box (no popup); Enter / Search shows all results; the page stays light and the next tap is quick.
BEFORE=1 only prints the numbers. Usage: search-big.py [base] [cookiejar] [shotdir]"""
import sys, os, time, json
from playwright.sync_api import sync_playwright
base = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:47920'
jar = sys.argv[2] if len(sys.argv) > 2 else '/workspace/programmer/wavwiz-premium-testdata/cj.txt'
shots = sys.argv[3] if len(sys.argv) > 3 else '/workspace/programmer/wavwiz-premium-shots/search-big'
BEFORE = os.environ.get('BEFORE') == '1'
os.makedirs(shots, exist_ok=True)
cookies = [{'name': p[5], 'value': p[6], 'domain': 'localhost', 'path': '/'} for p in (l.rstrip('\n').split('\t') for l in open(jar) if not l.startswith('# ')) if len(p) == 7]
UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
fails = []; errs = []; T = {}
def ok(c, w):
    print(('OK  ' if c else 'FAIL') + ' ' + w)
    if not c and not BEFORE: fails.append(w.split(':')[0])
def wait_for(pg, js, limit=60.0, step=0.02):
    t = time.time()
    while time.time() - t < limit:
        if pg.evaluate(js): return (time.time() - t) * 1000
        time.sleep(step)
    return None
ROWS = "document.querySelectorAll('.srqlist .srqrow, .srqt tr, .srq ~ .agrid .al, .srq ~ .lb5list .lb5row').length"
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    c = b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, user_agent=UA); c.add_cookies(cookies); pg = c.new_page()
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.add_init_script("try{localStorage.setItem('pm.tipSeen','1')}catch(e){}")
    pg.goto(base + '/'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(1500)
    pg.locator('[data-go=library]').first.tap(); pg.wait_for_selector('input[data-search]'); pg.wait_for_timeout(500)
    # tab row fits at 390 px
    fit = pg.evaluate("""()=>{const r=document.querySelector('.t4row'); if(!r) return null; const kids=[...r.querySelectorAll('.tabs2.t4 span, .libtools5')].map(e=>e.getBoundingClientRect()); const t=document.querySelector('.tabs2.t4');
      return {maxRight:Math.max(...kids.map(k=>k.right)), minLeft:Math.min(...kids.map(k=>k.left)), tabsScroll:t.scrollWidth, tabsClient:t.clientWidth, kbd:[...document.querySelectorAll('kbd')].filter(k=>k.offsetParent).length}}""")
    print('tab row:', fit)
    ok(fit and fit['maxRight'] <= 390 and fit['minLeft'] >= 0 and fit['tabsScroll'] <= fit['tabsClient'] + 1, 'Music / Playlists / Radio / Inputs / ••• fit in 390 px %s' % fit)
    ok(fit and fit['kbd'] == 0, 'no Ctrl K hint on the phone')
    pg.screenshot(path=shots + '/00-library-tabs.jpg', type='jpeg', quality=55)
    cdp = c.new_cdp_session(pg)
    cdp.send('Emulation.setCPUThrottlingRate', {'rate': 4})
    cdp.send('Network.enable'); cdp.send('Network.emulateNetworkConditions', {'offline': False, 'latency': 20, 'downloadThroughput': 2.5e6, 'uploadThroughput': 1e6})
    pg.evaluate("""()=>{ window.__gaps=[]; let last=performance.now(); const f=()=>{const n=performance.now(); window.__gaps.push(n-last); last=n; requestAnimationFrame(f)}; requestAnimationFrame(f); }""")
    pg.evaluate("fetch('/api/v1/library/searchall?q=zzzz&limit=1').then(r=>r.text())"); pg.wait_for_timeout(3000)   # the server builds its search index on the first query
    inp = pg.locator('input[data-search]').first
    inp.tap(); pg.wait_for_timeout(300)
    pg.keyboard.type('love', delay=70)
    T['inline_first_ms'] = wait_for(pg, ROWS + '>0', 40)
    print('typing "love" -> first results inline in the Library view: %s ms' % (None if T['inline_first_ms'] is None else round(T['inline_first_ms'])))
    ok(T['inline_first_ms'] is not None and T['inline_first_ms'] < 2000, 'first results inline within 2 s of the last keystroke (%s ms)' % T['inline_first_ms'])
    pg.wait_for_timeout(600)
    st = pg.evaluate("""()=>{const i=document.querySelector('input[data-search]'), r=i.getBoundingClientRect(); const top=document.elementFromPoint(r.left+r.width/2, r.top+r.height/2);
      return {pops:document.querySelectorAll('.pm-pop').length, inputOnTop: top===i, focused: document.activeElement===i, value:i.value, inputRect:[Math.round(r.left),Math.round(r.top),Math.round(r.width)], rows:0}}""")
    st['rows'] = pg.evaluate(ROWS); print('after typing:', st)
    ok(st['pops'] == 0, 'phone shows no floating dropdown (%d popups)' % st['pops'])
    ok(st['inputOnTop'], 'nothing covers the search box')
    ok(st['focused'] and st['value'] == 'love', 'the search box keeps focus and its text while results appear (%s)' % st)
    pg.screenshot(path=shots + '/01-inline-results.jpg', type='jpeg', quality=55)
    pg.keyboard.press('Enter'); t1 = time.time()
    T['enter_done_ms'] = wait_for(pg, "!/loading more/.test(document.querySelector('.srq')?.innerText||'') && !!document.querySelector('.srq')", 90)
    print('Enter -> everything loaded: %s ms' % (None if T['enter_done_ms'] is None else round(T['enter_done_ms'])))
    foc = pg.evaluate("document.activeElement && document.activeElement.matches('input')")
    ok(not foc, 'Enter hides the keyboard')
    st = pg.evaluate("""()=>({nodes:(()=>{const r=document.querySelector('#app'); if(!r) return document.querySelectorAll('*').length; let n=0; for(const c of r.children){ if(c.style.display!=='none') n+=c.querySelectorAll('*').length+1 } return n})(), rows:document.querySelectorAll('.srqlist .srqrow').length, head:(document.querySelector('.srq')||{}).innerText, pops:document.querySelectorAll('.pm-pop').length})""")
    print('after Enter:', st); T['nodes'] = st['nodes']
    ok(st['pops'] == 0, 'no popup after Enter')
    ok(st['nodes'] < 5000, 'the page stays light (%d LIVE DOM nodes; the Library page is parked hidden by the 0.1.4 freeze fix; was ~120,000)' % st['nodes'])
    ok(T['enter_done_ms'] is not None and T['enter_done_ms'] < 6000, 'all results loaded within 6 s of Enter (%s ms)' % T['enter_done_ms'])
    n0 = pg.evaluate("document.querySelectorAll('.srqlist .srqrow').length")
    more = pg.locator('[data-act=srmore][data-k=tracks]').first; more.scroll_into_view_if_needed(); more.tap(); pg.wait_for_timeout(800)
    n1 = pg.evaluate("document.querySelectorAll('.srqlist .srqrow').length"); ok(n1 > n0, 'Show more adds songs (%d -> %d)' % (n0, n1))
    pg.screenshot(path=shots + '/02-after-enter.jpg', type='jpeg', quality=55)
    pg.evaluate("window.__gaps=[]; window.__r0=window.__pmRenders||0"); pg.wait_for_timeout(4000)
    g = pg.evaluate("({max:Math.max(...window.__gaps), over300:window.__gaps.filter(x=>x>300).length, renders:(window.__pmRenders||0)-window.__r0})")
    print('idle 4 s with results open (x4 CPU): longest frame gap %d ms, gaps >300 ms: %d, re-renders: %d' % (g['max'], g['over300'], g['renders'])); T['stall_ms'] = g['max']
    ok(g['max'] < 400, 'no main-thread stall over 400 ms while idle on the results (%d ms)' % g['max'])
    pg.locator('[data-go=queue]').first.tap()
    T['tap_ms'] = wait_for(pg, "!!document.querySelector('.qt')", 60)
    print('tap Queue tab -> Queue on screen: %s ms' % (None if T['tap_ms'] is None else round(T['tap_ms'])))
    ok(T['tap_ms'] is not None and T['tap_ms'] < 1000, 'the next tap is answered within 1 s (%s ms)' % T['tap_ms'])
    ok(not errs, 'no page errors %s' % errs[:2])
    json.dump(T, open(shots + '/timings.json', 'w'))
    b.close()
print('RESULT', 'FAIL ' + ','.join(fails) if fails else 'PASS', json.dumps({k: (round(v) if isinstance(v, float) else v) for k, v in T.items()}))
sys.exit(1 if fails else 0)
