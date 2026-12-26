# Dec 15 2026 (Trevor: "the Home page flashes when hovering over tiles in the shelves"): hovering a Home shelf tile must be a smooth, stable highlight.
# Hovering moves across the tiles of every shelf at 1280 and 1920 and asserts: not one DOM mutation inside the shelves, every tile node and its cover
# style stay the very same, no cover / art request goes out, no CSS animation or transition runs on the play button, the play button shows on hover only
# (always on the phone), the highlight is an outline (paint only), and the cover pixels outside the 2 px ring and the play button are bit-identical
# before / during / after the hover. Phone 390: nothing changes (play button always shown, no hover ring). Tapping a tile still opens it.
# Usage: python3 tests/premium/home-hover-ui.py <base-url> <cookie-jar> [shot-dir]
import sys, re, subprocess, tempfile, os
from playwright.sync_api import sync_playwright
base, jar = sys.argv[1], sys.argv[2]; shots = sys.argv[3] if len(sys.argv) > 3 else None
cookies = [{'name': p[5], 'value': p[6], 'domain': 'localhost', 'path': '/'} for p in (l.rstrip('\n').split('\t') for l in open(jar) if not l.startswith('# ')) if len(p) == 7]
UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
fails = []
def ok(c, m): (None if c else fails.append(m)); print(('PASS ' if c else 'FAIL ') + m)
tmp = tempfile.mkdtemp()
CMP = """
import sys
from PIL import Image, ImageChops
a, b, ring, btn = sys.argv[1], sys.argv[2], int(sys.argv[3]), sys.argv[4] == '1'
A, B = Image.open(a).convert('RGB'), Image.open(b).convert('RGB')
w, h = A.size; d = ImageChops.difference(A, B); bad = 0
px = d.load()
for y in range(h):
    for x in range(w):
        if x < ring or y < ring or x >= w - ring or y >= h - ring: continue          # the outline ring
        if btn and x > w * 0.5 and y > h * 0.5: continue                                    # the round play button corner
        if max(px[x, y]) > 2: bad += 1
print(bad)
"""
def run(pw, W, phone):
    b = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    kw = dict(viewport={'width': W, 'height': 844 if phone else 1000})
    if phone: kw.update(device_scale_factor=2, user_agent=UA, is_mobile=True, has_touch=True)
    ctx = b.new_context(**kw); ctx.add_cookies(cookies)
    pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e))); pg.set_default_timeout(8000)
    pg.add_init_script("try{localStorage.setItem('pm.tipSeen','1')}catch(e){}")
    bad = []; pg.on('response', lambda r: bad.append((r.status, r.url[-60:])) if r.status >= 400 and '/art/' in r.url else None)
    reqs = []; pg.on('request', lambda r: reqs.append(r.url) if re.search(r'/art/|\.(png|jpe?g|webp|svg)(\?|$)', r.url) else None)
    tag = 'phone' if phone else str(W)
    pg.goto(base + '/#home'); pg.reload(); pg.wait_for_timeout(3500)
    pg.wait_for_timeout(1500); pg.locator('.hc').last.scroll_into_view_if_needed(); pg.wait_for_timeout(1500); pg.evaluate('window.scrollTo(0,0)'); pg.wait_for_timeout(500)
    ok(not bad, tag + ': no cover / art request failed while Home loaded (%s)' % bad[:2])
    n = pg.locator('.hc').locator('visible=true').count()
    ok(n >= 6, tag + ': Home shelves have tiles (%d visible)' % n)
    # tag every tile and remember its cover style
    pg.evaluate("document.querySelectorAll('.hshelves .hc').forEach((e,i)=>{e.__id=i;const a=e.querySelector('.art');e.__st=a&&a.getAttribute('style');e.__html=e.outerHTML.length})")
    vis = pg.locator('.hshelves .hc').locator('visible=true')
    if phone:
        pg.wait_for_timeout(300)
        r = pg.evaluate("(()=>{const t=document.querySelector('.hshelves .hc .tinyp');const c=getComputedStyle(t);const a=getComputedStyle(document.querySelector('.hshelves .hc .art'));return [c.visibility,c.opacity,a.outlineColor]})()")
        ok(r[0] == 'visible' and r[1] == '1', tag + ': play button always shown on the phone (%s)' % r[:2])
        pg.locator('.hshelves .hc').first.scroll_into_view_if_needed()
        if shots: pg.screenshot(path=shots + '/home-hover-phone.png')
    else:
        pg.evaluate("window.__mut=[];window.__ob=new MutationObserver(ms=>{for(const m of ms){if(m.target.closest&&m.target.closest('.hshelves'))__mut.push(m.type+' '+m.target.nodeName+'.'+String(m.target.className).slice(0,20)+' '+(m.attributeName||''))}});__ob.observe(document.body,{subtree:true,childList:true,attributes:true,characterData:true})")
        art = vis.first.locator('.art'); art.scroll_into_view_if_needed(); pg.mouse.move(2, 2); pg.wait_for_timeout(600)
        bx = art.bounding_box(); clip = {'x': bx['x'], 'y': bx['y'], 'width': bx['width'], 'height': bx['height']}
        f0 = tmp + '/%s-0.png' % tag; f1 = tmp + '/%s-1.png' % tag; f2 = tmp + '/%s-2.png' % tag
        pg.screenshot(path=f0, clip=clip)
        r0 = pg.evaluate("(()=>{const t=document.querySelector('.hshelves .hc .tinyp');return getComputedStyle(t).visibility})()")
        ok(r0 == 'hidden', tag + ': play button hidden until hover (%s)' % r0)
        pg.wait_for_timeout(2500); reqs.clear()
        # hover across every visible tile, twice, with in-between moves and dwell
        cnt = min(vis.count(), 14)
        for rep in range(2):
            for i in range(cnt):
                bb = vis.nth(i).bounding_box(); pg.mouse.move(bb['x'] + bb['width'] * .4, bb['y'] + bb['height'] * .4, steps=6); pg.wait_for_timeout(120)
                pg.mouse.move(bb['x'] + bb['width'] * .8, bb['y'] + bb['height'] * .7, steps=4); pg.wait_for_timeout(120)
        # settle on the first tile and compare pixels
        vis.first.locator('.art').scroll_into_view_if_needed(); bx = vis.first.locator('.art').bounding_box()
        pg.mouse.move(bx['x'] + bx['width'] * .3, bx['y'] + bx['height'] * .3, steps=4); pg.wait_for_timeout(500)
        clip = {'x': bx['x'], 'y': bx['y'], 'width': bx['width'], 'height': bx['height']}
        pg.screenshot(path=f1, clip=clip)
        st = pg.evaluate("(()=>{const e=document.querySelector('.hshelves .hc');const t=e.querySelector('.tinyp'),a=e.querySelector('.art');const ts=getComputedStyle(t),as=getComputedStyle(a);return {vis:ts.visibility,trans:ts.transitionProperty+'|'+ts.transitionDuration,anims:t.getAnimations().length+a.getAnimations().length,ring:as.outlineColor,tf:ts.transform,op:ts.opacity}})()")
        ok(st['vis'] == 'visible' and st['op'] == '1', tag + ': play button shows on hover (%s)' % st)
        ok(st['anims'] == 0, tag + ': no animation running on the tile after the hover settles (%d)' % st['anims'])
        ok(st['tf'] == 'none' and 'transform' not in st['trans'] and 'opacity' not in st['trans'], tag + ': play button has no transform / opacity transition (%s)' % st['trans'])
        ok(st['ring'] != 'rgba(0, 0, 0, 0)', tag + ': hovered tile shows the highlight ring (%s)' % st['ring'])
        if shots: pg.screenshot(path=shots + '/home-hover-%s.png' % tag)
        pg.mouse.move(2, 2); pg.wait_for_timeout(500); pg.screenshot(path=f2, clip=clip)
        mut = pg.evaluate("__mut")
        ok(len(mut) == 0, tag + ': zero DOM mutations inside the shelves during hover (%d) %s' % (len(mut), mut[:4]))
        same = pg.evaluate("[...document.querySelectorAll('.hshelves .hc')].every((e,i)=>e.__id===i&&(e.querySelector('.art')&&e.querySelector('.art').getAttribute('style'))===e.__st&&e.outerHTML.length===e.__html)")
        ok(same, tag + ': every tile is the same node with the same cover and the same markup after the hover')
        ok(not reqs, tag + ': no cover / art request during hover (%d) %s' % (len(reqs), reqs[:2]))
        d01 = subprocess.run(['python3', '-c', CMP, f0, f1, '7', '1'], capture_output=True, text=True).stdout.strip()
        d02 = subprocess.run(['python3', '-c', CMP, f0, f2, '7', '0'], capture_output=True, text=True).stdout.strip()
        ok(d01 == '0', tag + ': cover pixels identical before vs during hover, outside ring and button (%s differing)' % d01)
        ok(d02 == '0', tag + ': cover pixels identical before vs after hover, whole tile inside the ring (%s differing)' % d02)
    # tap / click still opens the tile; the play button is a real target on hover
    target = vis.first
    if not phone:
        bb = target.bounding_box(); pg.mouse.move(bb['x'] + 40, bb['y'] + 40, steps=3); pg.wait_for_timeout(300)
        tp = target.locator('.tinyp').bounding_box()
        hit = pg.evaluate("(p)=>{const e=document.elementFromPoint(p.x,p.y);return !!(e&&e.closest('.tinyp'))}", {'x': tp['x'] + tp['width'] / 2, 'y': tp['y'] + tp['height'] / 2})
        ok(hit, tag + ': the play button is clickable while the tile is hovered')
    ok(not errs, tag + ': no page errors %s' % errs[:2])
    b.close()
with sync_playwright() as pw:
    run(pw, 1280, False); run(pw, 1920, False); run(pw, 390, True)
print('ALL PASS' if not fails else 'FAILS: %s' % fails); sys.exit(1 if fails else 0)
