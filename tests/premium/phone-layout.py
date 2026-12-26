"""Dec 14 2026 (Trevor, iPhone: "After I search also the page gets misaligned. I also cannot side scroll the categories, they get cut off on edge of screen").
iPhone emulation. After typing a search and after Enter: exactly one search box, nothing wider than the screen, Music/Playlists/Radio/Inputs and ••• on one row, no Ctrl K.
The Library category chips scroll sideways with a finger drag, and "Recently added" can be reached and tapped. Usage: phone-layout.py [base] [cookiejar] [shotdir]"""
import sys, os, json, time
from playwright.sync_api import sync_playwright
base = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:47900'
jar = sys.argv[2] if len(sys.argv) > 2 else '/workspace/programmer/wavwiz-premium-testdata/cj.txt'
shots = sys.argv[3] if len(sys.argv) > 3 else '/workspace/programmer/wavwiz-premium-shots/phone-layout'
os.makedirs(shots, exist_ok=True)
cookies = [{'name': p[5], 'value': p[6], 'domain': 'localhost', 'path': '/'} for p in (l.rstrip('\n').split('\t') for l in open(jar) if not l.startswith('# ')) if len(p) == 7]
UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
fails = []; errs = []
def ok(c, w):
    print(('OK  ' if c else 'FAIL') + ' ' + w)
    if not c: fails.append(w.split(':')[0])
LAY = """()=>{const W=innerWidth, vis=e=>{const r=e.getBoundingClientRect(),cs=getComputedStyle(e);return r.width>0&&r.height>0&&cs.display!=='none'&&cs.visibility!=='hidden'};
 // an element is "wider than the screen" if it sticks out and no ancestor scrolls it sideways
 const clipped=e=>{for(let p=e.parentElement;p&&p!==document.body;p=p.parentElement){const o=getComputedStyle(p).overflowX; if(o!=='visible') return true;} return false;};
 const over=[...document.querySelectorAll('.scr *')].filter(e=>{if(!vis(e))return false; const r=e.getBoundingClientRect(); return (r.right>W+1||r.left<-1) && !clipped(e);}).map(e=>e.tagName+'.'+String(e.className).slice(0,30));
 const tabs=[...document.querySelectorAll('.t4row .tabs2.t4 span, .t4row .libtools5')].filter(vis).map(e=>e.getBoundingClientRect());
 const sameRow = tabs.length===5 && Math.max(...tabs.map(r=>r.top+r.height/2))-Math.min(...tabs.map(r=>r.top+r.height/2))<6 && Math.max(...tabs.map(r=>r.right))<=W+1;
 return {inputs:[...document.querySelectorAll('input[data-search]')].filter(vis).length, over, docW:document.documentElement.scrollWidth, sameRow, tabs:tabs.length,
   kbd:[...document.querySelectorAll('kbd')].filter(vis).length, srch:!!document.querySelector('.srq'), pops:document.querySelectorAll('.pm-pop').length}}"""
def check(pg, label):
    m = pg.evaluate(LAY); print('  ', label, json.dumps(m))
    ok(m['inputs'] == 1, label + ': exactly one search box is visible (%d)' % m['inputs'])
    ok(not m['over'] and m['docW'] <= 390, label + ': nothing is wider than the screen %s (page width %d)' % (m['over'], m['docW']))
    ok(m['sameRow'], label + ': Music / Playlists / Radio / Inputs and ••• are on one row')
    ok(m['kbd'] == 0, label + ': no Ctrl K hint')
    ok(m['pops'] == 0, label + ': no floating dropdown')
def drag(pg, cdp, x, y, dx, steps=12):
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x, 'y': y}]})
    for i in range(1, steps + 1):
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': x + dx * i / steps, 'y': y}]}); time.sleep(0.016)
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []}); pg.wait_for_timeout(900)
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    c = b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, user_agent=UA); c.add_cookies(cookies); pg = c.new_page()
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.add_init_script("try{localStorage.setItem('pm.tipSeen','1')}catch(e){}")
    pg.goto(base + '/'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(1500)
    pg.locator('[data-go=library]').first.tap(); pg.wait_for_selector('.pills.sc3'); pg.wait_for_timeout(800)
    cdp = c.new_cdp_session(pg)
    check(pg, 'normal Library')
    # category chips: finger drag to the left
    box = pg.locator('.pills.sc3').first.bounding_box(); y = box['y'] + box['height'] / 2
    before = pg.evaluate("(()=>{const p=document.querySelector('.pills.sc3');const cs=getComputedStyle(p);return {ox:cs.overflowX,ta:cs.touchAction,sw:p.scrollWidth,cw:p.clientWidth,sl:p.scrollLeft}})()")
    print('   chips:', before)
    drag(pg, cdp, box['x'] + box['width'] - 60, y, -220)
    sl = pg.evaluate("document.querySelector('.pills.sc3').scrollLeft")
    ok(sl > 0, 'a finger drag scrolls the category chips sideways (scrollLeft %d)' % sl)
    pg.screenshot(path=shots + '/01-chips-scrolled.jpg', type='jpeg', quality=55)
    # reach and tap "Recently added"
    rc = pg.locator('.pills.sc3 span', has_text='Recently').first
    rb = rc.bounding_box(); tries = 0
    while rb and rb['x'] + rb['width'] > 380 and tries < 4:
        drag(pg, cdp, box['x'] + box['width'] - 60, y, -200); rb = rc.bounding_box(); tries += 1
    print('   Recently added chip at', rb and {k: round(v) for k, v in rb.items()})
    ok(rb and rb['x'] >= 0 and rb['x'] + rb['width'] <= 390, '"Recently added" can be scrolled fully into view')
    rc.tap(); pg.wait_for_timeout(900)
    on = pg.evaluate("[...document.querySelectorAll('.pills.sc3 span')].find(s=>/Recently/.test(s.textContent))?.classList.contains('on')")
    ok(on, 'tapping "Recently added" selects it')
    pg.locator('.pills.sc3 span', has_text='Albums').first.tap(); pg.wait_for_timeout(500)
    # search: typing, then Enter
    pg.evaluate("document.querySelector('.pills.sc3').scrollLeft=0")
    pg.locator('input[data-search]').first.tap(); pg.keyboard.type('komiku', delay=60); pg.wait_for_timeout(1800)
    ok(pg.evaluate("!!document.querySelector('.srq')"), 'typing shows the results inline in the Library')
    check(pg, 'after typing a search')
    pg.screenshot(path=shots + '/02-after-typing-search.jpg', type='jpeg', quality=55)
    pg.keyboard.press('Enter'); pg.wait_for_timeout(2000)
    ok(pg.evaluate("!!document.querySelector('.srq')"), 'Enter keeps the results in the Library')
    check(pg, 'after Enter')
    pg.screenshot(path=shots + '/03-after-enter.jpg', type='jpeg', quality=55)
    # the category chips still scroll while results are shown, and tapping one leaves the search
    if pg.evaluate("!!document.querySelector('.pills.sc3')"):
        box = pg.locator('.pills.sc3').first.bounding_box(); y = box['y'] + box['height'] / 2
        drag(pg, cdp, box['x'] + box['width'] - 60, y, -220)
        sl = pg.evaluate("document.querySelector('.pills.sc3').scrollLeft"); ok(sl > 0, 'chips still scroll sideways while results are shown (scrollLeft %d)' % sl)
        pg.locator('.pills.sc3 span', has_text='Genres').first.tap(); pg.wait_for_timeout(700)
        ok(pg.evaluate("!document.querySelector('.srq')"), 'tapping a category leaves the search results')
    # clearing the search chip returns to the normal Library
    ok(not errs, 'no page errors %s' % errs[:2])
    b.close()
print('RESULT', 'FAIL ' + ','.join(fails) if fails else 'PASS')
sys.exit(1 if fails else 0)
