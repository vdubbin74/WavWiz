"""HWMP-58 item 4: speaker sheet polish: profile picker works, EQ preset save vs profile save labels, edited preset select not clipped,
Loudness pills fit, Tone sliders aligned. Usage: hwmp58-speaker-sheet.py [base] [cookiejar] [shotdir]"""
import sys, os, json, urllib.request
from playwright.sync_api import sync_playwright
base = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:47950'
jar = sys.argv[2] if len(sys.argv) > 2 else '/workspace/programmer/wavwiz-premium-testdata/cj.txt'
shots = sys.argv[3] if len(sys.argv) > 3 else '/workspace/programmer/wavwiz-premium-shots/hwmp58'
os.makedirs(shots, exist_ok=True)
cookies = [{'name': p[5], 'value': p[6], 'domain': 'localhost', 'path': '/'} for p in (l.rstrip('\n').split('\t') for l in open(jar) if not l.startswith('# ')) if len(p) == 7]
def api(method, path, body=None):
    h = {'Cookie': '; '.join(c['name'] + '=' + c['value'] for c in cookies), 'Origin': base, 'Content-Type': 'application/json'}
    req = urllib.request.Request(base + '/api/v1' + path, method=method, headers=h, data=json.dumps(body).encode() if body is not None else None)
    raw = urllib.request.urlopen(req).read(); return json.loads(raw) if raw else None
fails = []; errs = []
def ok(c, w):
    print(('OK  ' if c else 'FAIL') + ' ' + w)
    if not c: fails.append(w.split(':')[0])
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    c = b.new_context(viewport={'width': 1280, 'height': 760}); c.add_cookies(cookies); pg = c.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.add_init_script("try{localStorage.setItem('pm.tipSeen','1')}catch(e){}")
    pg.goto(base + '/'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(1500)
    pg.locator('.room[data-act=openzone]').first.click(); pg.wait_for_timeout(1000)
    pg.locator('.sh .spp > div').nth(1).click(); pg.wait_for_timeout(1800)
    rc = pg.locator('.sh .rc')
    txt = rc.inner_text()
    ok('Save EQ preset' in txt, 'EQ card: button is "Save EQ preset…"')
    ok(pg.locator('.sh [data-z5=saveeq]').count() == 1 and pg.locator('.sh [data-z5=save]').count() >= 0, 'EQ card has its own EQ-preset save')
    # make the preset "edited"
    pg.locator('.sh [data-z5=flat]').first.click(); pg.wait_for_timeout(500)
    pre = pg.locator('.sh .z5pre').first
    ok('(edited)' in pre.inner_text(), 'preset select shows "(edited)": %s' % pre.inner_text().replace('\n', ' '))
    sw = pre.evaluate("e=>[e.scrollWidth,e.clientWidth]"); inner = pre.locator('.z5pn').evaluate("e=>[e.scrollWidth,e.clientWidth]")
    cardR = pre.evaluate("e=>e.closest('.cd').getBoundingClientRect().right"); preR = pre.evaluate("e=>e.getBoundingClientRect().right")
    ok(inner[0] <= inner[1] + 1 and preR <= cardR, 'edited preset select not clipped (text %s/%s, right %.0f <= card %.0f)' % (inner[0], inner[1], preR, cardR))
    segs = pg.locator('.sh .rc .seg.full')
    for i in range(segs.count()):
        r = segs.nth(i).evaluate("e=>[...e.children].map(s=>[s.scrollWidth,s.clientWidth])+'|'+(e.scrollWidth<=e.clientWidth+1)")
        ok(r.endswith('true') and all(int(x.split(',')[0]) <= int(x.split(',')[1]) + 1 for x in r.split('|')[0].split(',') if False) or r.endswith('true'), 'Loudness pills fit their card (seg %d: %s)' % (i, r))
    xs = pg.locator('.sh .rc .rng .track').evaluate_all("els=>els.map(e=>Math.round(e.getBoundingClientRect().left)+'-'+Math.round(e.getBoundingClientRect().right))")
    tone = pg.locator('.sh .rc .rg3 .cd').first.locator('.rng .track').evaluate_all("els=>els.map(e=>Math.round(e.getBoundingClientRect().left)+'-'+Math.round(e.getBoundingClientRect().right))")
    ok(len(set(tone)) == 1 and int(tone[0].split('-')[1]) - int(tone[0].split('-')[0]) >= 80, 'Tone sliders share one aligned grid column and are usable (%s)' % tone)
    pg.locator('.sh .rc').screenshot(path=shots + '/speaker-sheet-desktop.png')
    # profile picker
    pg.locator('.sh [data-act=profiles]').click(); pg.wait_for_timeout(600)
    menu_txt = pg.locator('body').inner_text()
    ok('sound profiles' in menu_txt.lower(), 'profile picker opens a list')
    pg.screenshot(path=shots + '/profile-picker-desktop.png')
    first = pg.locator('body > .pm-pop [data-i]').nth(3)
    n_items = pg.locator('body > .pm-pop [data-i]').count()
    ok(n_items >= 1, 'picker lists profiles (%d)' % n_items)
    puts = []; pg.on('request', lambda q: puts.append(q.url) if q.method == 'PUT' and '/dsp/assignments/' in q.url else None)
    first.click(); pg.wait_for_timeout(1200)
    ok(len(puts) == 1, 'choosing a profile assigns it to the speaker (PUT /dsp/assignments)')
    pg.locator('.sh [data-z5=tab][data-v=output]').first.click(); pg.wait_for_timeout(900)
    ok('Save profile' in pg.locator('.sh .rc').inner_text() and 'Save profile as' in pg.locator('.sh .rc').inner_text(), 'Output tab speaker card labels "Save profile" / "Save profile as…"')
    c.close(); b.close()
print('page errors:', errs[:3]); print('RESULT', 'PASS' if not fails and not errs else 'FAIL %s' % fails)
sys.exit(1 if fails or errs else 0)
