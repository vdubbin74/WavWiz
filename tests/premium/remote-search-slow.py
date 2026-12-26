"""Dec 14 2026 (Trevor, phone Library search: "Remote · demo.navidrome.org did not answer (did not answer in time)" and it never filled in).
A mocked remote library that answers after 6 s (and one after 12 s) must show "Searching …" meanwhile and then fill in its results;
local results are shown before that. A remote that fails shows the failure text with a Retry button, and Retry fills the results in.
Usage: remote-search-slow.py [base]"""
import sys, time, json
sys.path.insert(0, '/tmp/rv')
from common import *
from playwright.sync_api import sync_playwright
base = sys.argv[1] if len(sys.argv) > 1 else B
fails = []
def ok(c, w):
    print(('OK  ' if c else 'FAIL') + ' ' + w)
    if not c: fails.append(w)
DELAY = {'v': 6.0}; MODE = {'v': 'ok'}
def remote(route):
    u = route.request.url
    if u.endswith('/remote/servers'):
        return route.fulfill(status=200, content_type='application/json', body=json.dumps({'available': True, 'servers': [{'id': 'demo', 'label': 'demo.navidrome.org', 'url': 'https://demo.navidrome.org'}]}))
    time.sleep(DELAY['v'])
    if MODE['v'] == 'fail': return route.fulfill(status=502, content_type='application/json', body=json.dumps({'error': 'remote failed'}))
    route.fulfill(status=200, content_type='application/json', body=json.dumps({'artists': [], 'albums': [{'id': 'a1', 'album': 'Remote Love Album', 'artist': 'Remote Band', 'name': 'Remote Love Album'}], 'tracks': [{'id': 't1', 'title': 'Remote Love Song', 'artist': 'Remote Band', 'album': 'Remote Love Album'}]}))
SEEN = "window.__seenSearch=false; new MutationObserver(()=>{ if (/Searching demo\\.navidrome\\.org/.test(document.body.innerText)) window.__seenSearch=true; }).observe(document, {childList:true, subtree:true, characterData:true});"
SEC = "(()=>{const h=[...document.querySelectorAll('.sh h3')].find(x=>/Remote ·/.test(x.textContent)); if(!h) return null; let t='', e=h.parentElement.nextElementSibling; while(e && !(e.classList.contains('sh'))){t+=e.innerText+'\\n'; e=e.nextElementSibling;} return t})()"
with sync_playwright() as p:
    br = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    for delay in (6.0, 12.0):
        DELAY['v'] = delay; MODE['v'] = 'ok'
        pg = phone(br); pg.route('**/api/v1/remote/**', remote)
        pg.add_init_script(SEEN)
        pg.goto(base + '/'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(1500)
        pg.locator('[data-go=library]').locator('visible=true').first.tap(); pg.wait_for_selector('input[data-search]'); pg.wait_for_timeout(800)
        inp = pg.locator('input[data-search]').first; inp.tap(); pg.keyboard.type('love', delay=60); pg.keyboard.press('Enter')
        t0 = time.time(); pg.wait_for_timeout(2500)
        s = pg.evaluate(SEC); print(delay, 'at 2.5 s:', repr(s))
        seen = pg.evaluate('window.__seenSearch'); print(delay, 'saw Searching at some point:', seen, '(a delay inside a Playwright route blocks the test thread, so sample the page itself)')
        ok(seen, f'{delay}s remote: shows "Searching demo.navidrome.org…" while waiting')
        ok(s is not None and 'did not answer' not in s, f'{delay}s remote: no failure text while waiting')
        got = None
        while time.time() - t0 < delay + 10:
            s = pg.evaluate(SEC)
            if s and 'Remote Love' in s: got = time.time() - t0; break
            pg.wait_for_timeout(200)
        print(delay, 'results after', got, repr(s))
        ok(got is not None, f'{delay}s remote: results stream in when they arrive')
        pg.context.close()
    # failure + retry
    DELAY['v'] = 1.0; MODE['v'] = 'fail'
    pg = phone(br); pg.route('**/api/v1/remote/**', remote)
    pg.goto(base + '/'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(1500)
    pg.locator('[data-go=library]').locator('visible=true').first.tap(); pg.wait_for_selector('input[data-search]'); pg.wait_for_timeout(800)
    pg.locator('input[data-search]').first.tap(); pg.keyboard.type('love', delay=60); pg.keyboard.press('Enter'); pg.wait_for_timeout(3500)
    s = pg.evaluate(SEC); print('fail:', repr(s))
    ok(s and 'did not answer' in s and 'Retry' in s, 'failed remote: failure text with Retry')
    MODE['v'] = 'ok'
    pg.locator('[data-act=rmretry]').first.tap(); pg.wait_for_timeout(3000)
    s = pg.evaluate(SEC); print('after retry:', repr(s))
    ok(s and 'Remote Love' in s, 'Retry fills in the remote results')
    br.close()
print('RESULT', 'PASS' if not fails else 'FAIL ' + '; '.join(fails))
