# Premium 0.1.0 (item 15): typed text in the Premium search boxes must survive re-renders while music / the library updates.
# Usage: python tests/premium/search-typing.py [base-url] [cookie-jar]   (needs playwright; WAVWIZ_CHROME overrides the browser path)
import os, sys
from playwright.sync_api import sync_playwright

base = (sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:47900').rstrip('/') + '/'
jar = sys.argv[2] if len(sys.argv) > 2 else '/workspace/programmer/wavwiz-premium-testdata/cj.txt'
ck = []
for line in open(jar):
    p = line.rstrip('\n').split('\t')
    if len(p) == 7 and not line.startswith('# '):
        ck.append({'name': p[5], 'value': p[6], 'domain': 'localhost', 'path': '/'})

fails = 0
def check(name, got, want):
    global fails
    ok = got == want
    fails += 0 if ok else 1
    print(('ok   ' if ok else 'FAIL ') + name + ('' if ok else '  got %r want %r' % (got, want)))

with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path=os.environ.get('WAVWIZ_CHROME', '/usr/bin/google-chrome'), args=['--no-sandbox'])
    c = b.new_context(viewport={'width': 1280, 'height': 800}); c.add_cookies(ck)
    pg = c.new_page()
    pg.goto(base); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(1000)
    cases = [('library', None, '[data-search]', 'komiku adventure'), ('settings', None, '[data-setsearch]', 'backup'),
             ('library', 'radio', '[data-rfind]', 'jazz fm'), ('library', 'playlists', '[data-search]', 'road trip')]
    for nav, tab, sel, text in cases:
        pg.evaluate("(n) => document.querySelector('[data-go=' + n + ']').click()", nav); pg.wait_for_timeout(500)
        if tab:
            pg.evaluate("(n) => document.querySelector('[data-lib=' + n + ']').click()", tab); pg.wait_for_timeout(500)
        pg.locator(sel).first.focus()
        pg.keyboard.press('Control+A'); pg.keyboard.press('Delete')
        for ch in text:                                   # fast typing, with a re-render (library update) after every key
            pg.keyboard.type(ch)
            pg.request.post(base + 'api/v1/library/rescan', headers={'Origin': base.rstrip('/')})
            pg.wait_for_timeout(30)
        pg.wait_for_timeout(900)
        st = pg.evaluate("s => { const i = document.querySelector(s); return i ? [i.value, document.activeElement === i, i.selectionStart] : null }", sel)
        label = nav + ('/' + tab if tab else '') + ' ' + sel
        check(label + ' keeps the typed text', st and st[0], text)
        check(label + ' keeps focus', st and st[1], True)
        check(label + ' keeps the caret at the end', st and st[2], len(text))
    b.close()
print('FAILED' if fails else 'ALL OK')
sys.exit(1 if fails else 0)
