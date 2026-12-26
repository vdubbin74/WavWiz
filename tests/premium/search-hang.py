"""Dec 14 2026 (Trevor, iPhone: "Stuck searching", "app keeps freezing everywhere, especially after a search").
A slow or hung server / remote library must never leave Searching... up, block the other results or freeze the app; stale requests are cancelled; a late dropdown
answer must not pop up over the results page (desktop) or take the keyboard back. Phone (iPhone emulation) and desktop. Usage: search-hang.py [base] [cookiejar] [shotdir]"""
import sys, os, json, time, atexit, urllib.request
from playwright.sync_api import sync_playwright
base = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:47900'
jar = sys.argv[2] if len(sys.argv) > 2 else '/workspace/programmer/wavwiz-premium-testdata/cj.txt'
shots = sys.argv[3] if len(sys.argv) > 3 else '/workspace/programmer/wavwiz-premium-shots/search-hang'
os.makedirs(shots, exist_ok=True)
cookies = [{'name': p[5], 'value': p[6], 'domain': 'localhost', 'path': '/'} for p in (l.rstrip('\n').split('\t') for l in open(jar) if not l.startswith('# ')) if len(p) == 7]
def api(method, path, body=None):
    req = urllib.request.Request(base + '/api/v1' + path, method=method, data=json.dumps(body).encode() if body is not None else None,
        headers={'Cookie': '; '.join(c['name'] + '=' + c['value'] for c in cookies), 'Origin': base, 'Content-Type': 'application/json'})
    raw = urllib.request.urlopen(req).read(); return json.loads(raw) if raw else None
UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
fails = []; errs = []
def ok(c, w):
    print(('OK  ' if c else 'FAIL') + ' ' + w)
    if not c: fails.append(w.split(':')[0])
def wait_for(pg, js, limit=20.0, step=0.05):
    t = time.time()
    while time.time() - t < limit:
        if pg.evaluate(js): return (time.time() - t) * 1000
        time.sleep(step)
    return None

HUNG = 40000
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    # ---------------- phone: the server never answers the search
    c = b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, user_agent=UA); c.add_cookies(cookies); pg = c.new_page()
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.add_init_script("try{localStorage.setItem('pm.tipSeen','1')}catch(e){}")
    aborted = []; pg.on('requestfailed', lambda r: aborted.append(r.url) if 'searchall' in r.url else None)
    pg.route('**/api/v1/remote/servers', lambda r: r.fulfill(status=200, content_type='application/json', body=json.dumps({'available': True, 'servers': [{'id': 'slow1', 'label': 'Slow Navidrome', 'url': 'http://10.255.255.1'}]})))
    pg.route('**/api/v1/remote/slow1/search**', lambda r: None)   # a remote library that never answers
    pg.goto(base + '/'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(1500)
    pg.locator('[data-go=library]').first.tap(); pg.wait_for_selector('input[data-search]'); pg.wait_for_timeout(500)
    hung = {'on': True}
    def h_search(route):
        if hung['on']: time.sleep(0)  # leave it pending (never fulfilled until the page cancels it)
        else: route.continue_()
    pg.route('**/library/searchall**', lambda route: (None if hung['on'] else route.continue_()))
    pg.locator('input[data-search]').first.tap(); pg.keyboard.type('komiku', delay=60)
    t = wait_for(pg, "document.querySelectorAll('.srq ~ .agrid .al, .srq ~ .lb5list .lb5row').length>0", 5)
    ok(t is not None, 'what the phone already holds shows at once while the server is silent (%s ms)' % (None if t is None else round(t)))
    pg.screenshot(path=shots + '/01-server-silent-local-first.jpg', type='jpeg', quality=55)
    # the rest of the app keeps working while a search request hangs
    pg.locator('input[data-search]').first.evaluate('e=>e.blur()')
    t0 = time.time(); pg.locator('[data-go=queue]').first.tap(); tq = wait_for(pg, "!!document.querySelector('.qt')", 5)
    ok(tq is not None and tq < 1000, 'tapping Queue while the search hangs is answered at once (%s ms)' % tq)
    pg.locator('[data-go=library]').first.tap(); pg.wait_for_timeout(500)
    ok(pg.evaluate("!document.querySelector('.srq')"), 'leaving and coming back to Library drops the search view')
    pg.locator('input[data-search]').first.tap(); pg.keyboard.type('komiku', delay=60)
    t = wait_for(pg, "/server did not answer in time|taking too long/.test(document.body.innerText)", 20)
    print('spinner cleared with a message after %s ms' % (None if t is None else round(t)))
    ok(t is not None and t < 14000, 'the spinner clears and says so within 14 s of a silent server (%s ms)' % (None if t is None else round(t)))
    ok(pg.evaluate("!/Searching songs/.test(document.body.innerText)"), 'no Searching... left on screen')
    ok(pg.evaluate("!!document.querySelector('[data-act=srretry]')"), 'a Retry button is offered')
    pg.screenshot(path=shots + '/02-timeout-retry.jpg', type='jpeg', quality=55)
    ok(len(aborted) >= 1, 'a request that was overtaken / abandoned is cancelled (%d cancelled)' % len(aborted))
    hung['on'] = False
    pg.locator('[data-act=srretry]').first.tap()
    t = wait_for(pg, "document.querySelectorAll('.srqlist .srqrow').length>0", 10)
    ok(t is not None, 'Retry works once the server answers (%s ms)' % (None if t is None else round(t)))
    # ---------------- phone: a remote library that never answers
    pg.unroute('**/library/searchall**')
    pg.evaluate("window.__pm.libSearch=null"); pg.locator('[data-go=queue]').first.tap(); pg.wait_for_timeout(300); pg.locator('[data-go=library]').first.tap(); pg.wait_for_timeout(600)
    inp = pg.locator('input[data-search]').first; inp.fill(''); inp.tap(); pg.keyboard.type('komiku', delay=60)
    t = wait_for(pg, "document.querySelectorAll('.srqlist .srqrow, .srq ~ .agrid .al').length>0", 6)
    ok(t is not None, 'local results are not held up by the silent remote library (%s ms)' % (None if t is None else round(t)))
    ok(pg.evaluate("/Searching Slow Navidrome/.test(document.body.innerText)"), 'the remote library shows its own Searching... line')
    t = wait_for(pg, "/Slow Navidrome did not answer/.test(document.body.innerText)", 26)
    ok(t is not None and t < 24000, 'the remote library gives up on its own and says so (%s ms)' % (None if t is None else round(t)))
    pg.screenshot(path=shots + '/03-remote-timeout.jpg', type='jpeg', quality=55)
    ok(pg.evaluate("document.querySelectorAll('.srqlist .srqrow, .srq ~ .agrid .al').length>0"), 'local results are still there')
    c.close()
    # ---------------- desktop: a late dropdown answer must not pop up over the results page
    c = b.new_context(viewport={'width': 1280, 'height': 800}); c.add_cookies(cookies); pg = c.new_page()
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.add_init_script("try{localStorage.setItem('pm.tipSeen','1')}catch(e){}")
    pg.goto(base + '/#library'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(1500)
    def slow_first(route):
        time.sleep(0)
        route.continue_()
    seen = {'n': 0}
    def delay(route):
        seen['n'] += 1
        if 'limit=8' in route.request.url: time.sleep(2.5)
        route.continue_()
    pg.route('**/library/searchall**', delay)
    inp = pg.locator('input[data-search]').first; inp.click(); pg.keyboard.type('komiku', delay=40)
    pg.wait_for_timeout(450); pg.keyboard.press('Enter')
    pg.wait_for_timeout(5500)
    ok(pg.evaluate("document.querySelectorAll('.srq').length===1"), 'desktop: Enter shows the results in the Library view')
    ok(pg.evaluate("document.querySelectorAll('.pm-pop').length===0"), 'desktop: the slow dropdown answer does not pop up over the results page')
    ok(pg.evaluate("document.activeElement.tagName!=='INPUT'"), 'desktop: the late answer does not take the focus back')
    pg.locator('[data-act=srclear]').first.click(); pg.wait_for_timeout(300)
    inp = pg.locator('input[data-search]').first; inp.click(); pg.keyboard.type('komiku', delay=40); pg.wait_for_selector('.pm-srch [data-i]', timeout=8000)
    ok(pg.evaluate("[...document.querySelectorAll('.pm-srch div')].some(d=>/See all results/.test(d.textContent))"), 'desktop: the dropdown has a "See all results" row')
    pg.evaluate("[...document.querySelectorAll('.pm-srch [data-i]')].find(d=>/See all results/.test(d.textContent)).click()"); pg.wait_for_timeout(1500)
    ok(pg.evaluate("document.querySelectorAll('.srq').length===1 && document.querySelectorAll('.pm-pop').length===0"), 'desktop: See all results opens the Library view')
    pg.screenshot(path=shots + '/04-desktop-see-all.jpg', type='jpeg', quality=55)
    ok(not errs, 'no page errors %s' % errs[:2])
    b.close()
print('RESULT', 'FAIL ' + ','.join(fails) if fails else 'PASS')
sys.exit(1 if fails else 0)
