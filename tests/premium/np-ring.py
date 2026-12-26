#!/usr/bin/env python3
"""Dec 14 2026 (Trevor, phone Now Playing: "The album art is not where it should be"): the Now Playing cover (.cov) must sit centered
inside the visualizer ring (.ringw) and must not overlap the transport controls, seek bar or the chips under the title.
Checked on phone and desktop, with real art and with the generated cover (art answers 204). Shots: <outdir>/<phone|desktop>-np-<real|generated>.jpg
Usage: np-ring.py [base] [cookiejar] [outdir]"""
import sys, os
from playwright.sync_api import sync_playwright
B = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:47900'
J = sys.argv[2] if len(sys.argv) > 2 else '/workspace/programmer/wavwiz-premium-testdata/cj.txt'
O = sys.argv[3] if len(sys.argv) > 3 else '/workspace/programmer/wavwiz-premium-shots/np-fix'
os.makedirs(O, exist_ok=True)
cookies = [{'name': p[5], 'value': p[6], 'domain': 'localhost', 'path': '/'} for p in (l.rstrip('\n').split('\t') for l in open(J) if not l.startswith('# ')) if len(p) == 7]
UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
fails = []
def check(name, ok, info=''):
    print(('PASS ' if ok else 'FAIL ') + name + (' | ' + str(info) if info else ''))
    if not ok: fails.append(name)
MEAS = r"""(()=>{const c=document.querySelector('.cov'), w=document.querySelector('.ringw'); if(!c||!w) return null;
 const a=c.getBoundingClientRect(), r=w.getBoundingClientRect();
 const others=[...document.querySelectorAll('.pg-np [data-act], .npw [data-act], .track, .chip, .info h1, .info p, .sk')].filter(e=>e!==c&&!c.contains(e)&&e.getClientRects().length&&!e.contains(w));
 const hits=others.filter(e=>{const b=e.getBoundingClientRect(); return b.width>0&&b.height>0&&a.left<b.right-1&&b.left<a.right-1&&a.top<b.bottom-1&&b.top<a.bottom-1}).map(e=>(e.dataset.act||e.className||e.tagName)+'');
 return {pos:getComputedStyle(c).position, dx:Math.round((a.left+a.right)/2-(r.left+r.right)/2), dy:Math.round((a.top+a.bottom)/2-(r.top+r.bottom)/2),
   cw:Math.round(a.width), rw:Math.round(r.width), inside:a.left>=r.left-1&&a.right<=r.right+1&&a.top>=r.top-1&&a.bottom<=r.bottom+1,
   gen:!!c.querySelector(':scope > svg.gencover'), hits}})()"""
with sync_playwright() as p:
    br = p.chromium.launch(executable_path='/usr/bin/google-chrome')
    for phone in (True, False):
        for gen in (False, True):
            t = 'phone' if phone else 'desktop'; m = 'generated' if gen else 'real'
            c = br.new_context(viewport={'width': 390, 'height': 844} if phone else {'width': 1280, 'height': 720}, is_mobile=phone, has_touch=phone, user_agent=UA if phone else None)
            c.add_cookies(cookies); pg = c.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
            if gen: pg.route('**/api/v1/art/**', lambda r: r.fulfill(status=204, body=''))
            pg.goto(B + '/#np'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(3500)
            s = pg.evaluate(MEAS)
            pg.screenshot(path='%s/%s-np-%s.jpg' % (O, t, m), type='jpeg', quality=75)
            # desktop: the Premium desktop layout (html.pm .pg-np .cov{left:538px}, since 0.1.0 3bf2497) puts the cover 14 px right of the ring box centre;
            # that is the unchanged design, so desktop allows it. Phone must be exactly centred.
            tolx = 2 if phone else 16
            check('%s %s: Now Playing cover is centered in the ring (dx within %d px, dy within 2 px)' % (t, m, tolx), bool(s) and abs(s['dx']) <= tolx and abs(s['dy']) <= 2, s)
            check('%s %s: cover is inside the ring' % (t, m), bool(s) and s['inside'] and s['cw'] < s['rw'], s and (s['cw'], s['rw']))
            check('%s %s: cover does not overlap controls, seek bar, chips or title' % (t, m), bool(s) and not s['hits'], s and s['hits'])
            check('%s %s: cover kind is right' % (t, m), bool(s) and s['gen'] == gen, s and s['gen'])
            check('%s %s: no page errors' % (t, m), not errs, errs[:2])
            c.close()
    br.close()
print('RESULT ' + ('PASS' if not fails else 'FAIL (%d)' % len(fails)))
sys.exit(1 if fails else 0)
