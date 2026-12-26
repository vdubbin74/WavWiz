#!/usr/bin/env python3
"""Dec 14 2026 blockers in ca7f718.
 1 real-art albums render their cover, not the placeholder (Library grid + list, search results, zone cards, queue, now playing, mini player),
   and an album whose cover fails / answers 204 gets the original generated theme cover; Home header logo removed; empty zones get a generated cover.
 2 desktop Library shows ONE search box, also after Enter (show all results), and Enter still opens all results.
Shots (real art): <outdir>/desktop-library.jpg and phone-library.jpg
Usage: review3.py [base] [cookiejar] [outdir]"""
import sys, os, json, base64
from playwright.sync_api import sync_playwright
B = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:47900'
J = sys.argv[2] if len(sys.argv) > 2 else '/workspace/programmer/wavwiz-premium-testdata/cj.txt'
O = sys.argv[3] if len(sys.argv) > 3 else '/workspace/programmer/wavwiz-premium-shots/review3'
os.makedirs(O, exist_ok=True)
cookies = [{'name': p[5], 'value': p[6], 'domain': 'localhost', 'path': '/'} for p in (l.rstrip('\n').split('\t') for l in open(J) if not l.startswith('# ')) if len(p) == 7]
UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
fails = []
def check(name, ok, info=''):
    print(('PASS ' if ok else 'FAIL ') + name + (' | ' + str(info) if info else ''))
    if not ok: fails.append(name)
def mk(br, phone):
    c = br.new_context(viewport={'width': 390, 'height': 844} if phone else {'width': 1280, 'height': 720}, is_mobile=phone, has_touch=phone, user_agent=UA if phone else None)
    c.add_cookies(cookies); pg = c.new_page(); pg.errs = []; pg.on('pageerror', lambda e: pg.errs.append(str(e))); return pg
def go(pg, h):
    pg.goto(B + '/' + h); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(2200)

# For every visible art element: load its first cover URL, and compare the rendered centre of the element with that cover (centre-cropped).
COLLECT = r"""async(sel)=>{
 const out=[];
 for(const el of [...document.querySelectorAll(sel)]){
  const r=el.getBoundingClientRect(); if(r.width<12||r.height<12||r.bottom<0||r.top>innerHeight) continue;
  const cs=getComputedStyle(el); const all=cs.backgroundImage+' '+(el.getAttribute('style')||'');
  const urls=[...all.matchAll(/url\((?:"([^"]*)"|'([^']*)')\)/g)].map(m=>m[1]??m[2]);
  const first=urls.find(u=>u.includes('/api/v1/art/'));
  let ok=false;
  if(first){ const im=await new Promise(res=>{const i=new Image();i.onload=()=>res(i);i.onerror=()=>res(null);i.src=first});
    if(im&&im.naturalWidth){ ok=true; const c=document.createElement('canvas'); c.width=c.height=16; const x=c.getContext('2d');
      const s=Math.min(im.naturalWidth,im.naturalHeight); x.drawImage(im,(im.naturalWidth-s)/2,(im.naturalHeight-s)/2,s,s,0,0,16,16); el.__exp=x.getImageData(0,0,16,16).data; } }
  out.push({el, name:(el.closest('[data-album]')||{dataset:{}}).dataset.album||el.className, first:first?first.slice(first.indexOf('/api')):null, ok, rect:[r.x,r.y,r.width,r.height], ph:/placeholder\.svg/.test(cs.backgroundImage)});
 }
 window.__o=out; return out.map(o=>({name:o.name,first:o.first,ok:o.ok}));
}"""
COMPARE = r"""async(b64)=>{const im=await new Promise(r=>{const i=new Image();i.onload=()=>r(i);i.src='data:image/png;base64,'+b64});
 const c=document.createElement('canvas');c.width=im.width;c.height=im.height;const x=c.getContext('2d');x.drawImage(im,0,0); const dpr=im.width/innerWidth; const out=[];
 for(const o of window.__o){ if(!o.el.__exp){out.push({name:o.name,skip:true,ph:o.ph});continue}
   const [X,Y,W,H]=o.rect; const s=Math.min(W,H)*0.5, cx=X+W/2, cy=Y+H/2;
   const t=document.createElement('canvas'); t.width=t.height=16; const q=t.getContext('2d');
   q.drawImage(c,Math.round((cx-s/2)*dpr),Math.round((cy-s/2)*dpr),Math.max(1,Math.round(s*dpr)),Math.max(1,Math.round(s*dpr)),0,0,16,16);
   const d=q.getImageData(0,0,16,16).data, e=o.el.__exp; let sum=0; for(let i=0;i<d.length;i+=4){sum+=Math.abs(d[i]-e[i])+Math.abs(d[i+1]-e[i+1])+Math.abs(d[i+2]-e[i+2]);}
   out.push({name:o.name,diff:Math.round(sum/(d.length/4)/3),ph:o.ph}); }
 return out}"""
SHOTS = {}
def grab(pg):
    return pg.evaluate(DECODE, base64.b64encode(pg.screenshot(type='png')).decode())
DECODE = r"""async(b64)=>{const im=await new Promise(r=>{const i=new Image();i.onload=()=>r(i);i.src='data:image/png;base64,'+b64});
 const c=document.createElement('canvas');c.width=im.width;c.height=im.height;const x=c.getContext('2d');x.drawImage(im,0,0); window.__cv=x; window.__dpr=im.width/innerWidth; return true}"""
SAMPLE = r"""(list)=>{const x=window.__cv,dpr=window.__dpr;return list.map(o=>{const [X,Y,W,H]=o; const s=Math.min(W,H)*0.7;
  const t=document.createElement('canvas'); t.width=t.height=20; const q=t.getContext('2d');
  q.drawImage(x.canvas,Math.round((X+W/2-s/2)*dpr),Math.round((Y+H/2-s/2)*dpr),Math.max(1,Math.round(s*dpr)),Math.max(1,Math.round(s*dpr)),0,0,20,20);
  return Array.from(q.getImageData(0,0,20,20).data)})}"""
FIND = r"""(sel)=>[...document.querySelectorAll(sel)].map(el=>{const r=el.getBoundingClientRect();return {el, r:[r.x,r.y,r.width,r.height], name:(el.closest('[data-album]')||{dataset:{}}).dataset.album||el.className,
   cover:(el.getAttribute('style')||'').includes('/api/v1/art/'), vis:r.width>12&&r.height>12&&r.bottom>0&&r.top<innerHeight}}).filter(o=>o.vis)"""
def artcheck(pg, sel, label, need=1):
    """Renders each art element twice: normally, and with every cover hidden (only the placeholder left). An element whose cover loads must
    look different from its placeholder-only rendering; if the placeholder covered the art, the two would look the same."""
    items = pg.evaluate("sel=>(" + FIND + ")(sel).map(o=>({r:o.r,name:o.name,cover:o.cover}))", sel)
    grab(pg); normal = pg.evaluate(SAMPLE, [i['r'] for i in items])
    # which covers really load?
    loads = pg.evaluate("""async(sel)=>{const els=[...document.querySelectorAll(sel)].filter(el=>{const r=el.getBoundingClientRect();return r.width>12&&r.height>12&&r.bottom>0&&r.top<innerHeight});const out=[];for(const el of els){const m=(el.getAttribute('style')||'').match(/url\(['"]([^'"]*\/api\/v1\/art\/[^'"]*)/);
        if(!m){out.push(false);continue} out.push(await new Promise(r=>{const i=new Image();i.onload=()=>r(i.naturalWidth>0);i.onerror=()=>r(false);i.src=m[1].replace(/&amp;/g,'&')}))} return out}""", sel)
    pg.evaluate("""()=>{const s=document.createElement('style');s.id='pmNoCover';s.textContent='html.pm *{--cover:linear-gradient(transparent,transparent)!important}';document.head.append(s)}"""); pg.wait_for_timeout(400)
    grab(pg); bare = pg.evaluate(SAMPLE, [i['r'] for i in items])
    pg.evaluate("document.getElementById('pmNoCover').remove()"); pg.wait_for_timeout(300)
    real, bad = [], []
    for k, it in enumerate(items):
        if k >= len(loads) or not loads[k]: continue
        d = sum(abs(a - b) for a, b in zip(normal[k], bare[k])) / (len(normal[k]) / 4) / 3
        real.append((it['name'], round(d)))
        if d < 12: bad.append((it['name'], round(d)))
    check('%s: %d element(s) with a real cover look like the cover, not like the placeholder alone' % (label, len(real)), len(real) >= need and not bad, real[:8])
    return real

with sync_playwright() as p:
    br = p.chromium.launch(executable_path='/usr/bin/google-chrome')
    for phone in (False, True):
        t = 'phone' if phone else 'desktop'
        pg = mk(br, phone); go(pg, '#library'); pg.wait_for_timeout(1500)
        pg.screenshot(path=O + '/' + t + '-library.jpg', type='jpeg', quality=70)
        artcheck(pg, '.al .art, .al.art:not(.srar)', t + ' Library albums grid', 4)
        if not phone:
            pg.evaluate("[...document.querySelectorAll('[title*=ist],[aria-label*=ist],[data-view=list]')].map(e=>e.click())"); pg.wait_for_timeout(1500)
            artcheck(pg, '.lb5th', 'desktop Library albums list', 4)
            go(pg, '#library')
        # search results (inline on the phone, Enter = all results on desktop)
        pg.locator('input[data-search]').first.click(); pg.keyboard.type('komiku', delay=40); pg.wait_for_timeout(1500)
        if not phone: pg.keyboard.press('Enter')
        pg.wait_for_timeout(2500)
        artcheck(pg, '.al .art, .al.art:not(.srar), .lb5th', t + ' search results albums', 2)
        if not phone:
            n = pg.evaluate("[...document.querySelectorAll('input[data-search]')].filter(e=>e.getClientRects().length).length")
            check('desktop Library after Enter: exactly one search box', n == 1, n)
            check('desktop Enter shows all results (results header present)', pg.locator('.srq').count() == 1 and 'komiku' in pg.evaluate("(document.querySelector('.srq')||{}).textContent||''").lower())
            vals = pg.evaluate("[...document.querySelectorAll('input[data-search]')].map(e=>e.value)")
            check('desktop the one search box keeps the query', vals == ['komiku'], vals)
        go(pg, '#home'); pg.wait_for_timeout(800)
        artcheck(pg, '.zc .art, .room .art, .mp .art, .bar .art', t + ' zone cards / mini player / player bar', 1)
        go(pg, '#queue'); artcheck(pg, '.qr .art', t + ' queue rows', 1)
        go(pg, '#np'); artcheck(pg, '.cov', t + ' now playing cover', 1)
        check(t + ' no page errors', not pg.errs, pg.errs[:2]); pg.context.close()
    # covers that fail (404 / 204) -> the original generated theme cover (js/gencover.js) appears; none while loading
    for phone in (True, False):
        t = 'phone' if phone else 'desktop'
        pg = mk(br, phone); pg.route('**/api/v1/art/**', lambda r: r.fulfill(status=204, body=''))
        go(pg, '#library'); pg.wait_for_timeout(2500)
        st = pg.evaluate("(()=>{const a=[...document.querySelectorAll('.al .art[data-gk=album]')]; return {n:a.length, gen:a.filter(e=>e.querySelector(':scope > svg.gencover')).length, logo:a.filter(e=>/placeholder\.svg/.test(getComputedStyle(e).backgroundImage)).length}})()")
        check(t + ' albums whose cover answers 204 show the generated cover, no logo', st['n'] > 0 and st['gen'] == st['n'] and st['logo'] == 0, st)
        pg.locator('input[data-search]').first.click(); pg.keyboard.type('komiku', delay=40); pg.wait_for_timeout(1500)
        if not phone: pg.keyboard.press('Enter')
        pg.wait_for_timeout(3000)
        st = pg.evaluate("(()=>{const a=[...document.querySelectorAll('.al .art[data-gk=album], .lb5th[data-gk=album]')].filter(e=>e.getClientRects().length); return {n:a.length, gen:a.filter(e=>e.querySelector(':scope > svg.gencover')).length}})()")
        check(t + ' search results: albums without a cover show the generated cover', st['n'] > 0 and st['gen'] == st['n'], st)
        pg.context.close()
    # desktop search results: the artist tile is the same round picture as the phone Artists list (real art, else generated portrait) + heading spacing
    for mode in ('real', 'none'):
        pg = mk(br, False)
        if mode == 'none': pg.route('**/api/v1/art/**', lambda r: r.fulfill(status=204, body=''))
        go(pg, '#library'); pg.locator('input[data-search]').first.click(); pg.keyboard.type('komiku', delay=40); pg.keyboard.press('Enter'); pg.wait_for_timeout(3500)
        st = pg.evaluate("(()=>{const a=document.querySelector('.agrid.lb5g.rd .lb5t[data-srart] .art'); if(!a) return null; const r=a.getBoundingClientRect(); return {round:getComputedStyle(a).borderRadius, w:Math.round(r.width), gen:!!a.querySelector(':scope > svg.gencover'), cover:/art\/track/.test(a.getAttribute('style')||''), txt:a.textContent.trim()}})()")
        ok = bool(st) and st['round'] in ('50%', '50px') or (st and float(st['round'].replace('px','') or 0) >= st['w'] / 2 - 1)
        check('desktop search results (%s art): artist tile is a round picture, not a dark square with initials' % mode, bool(st) and ok and (st['gen'] if mode == 'none' else (not st['gen'] and st['txt'] == '')), st)
        if mode == 'real':
            ld = pg.evaluate("(async()=>{const a=document.querySelector('.agrid.lb5g.rd .lb5t[data-srart] .art'); const m=(a.getAttribute('style')||'').match(/url\(['\"]?([^'\")]+)/); const r=await fetch(m[1]); return r.status+' '+r.headers.get('content-type')})()")
            check('desktop search results: the artist cover URL answers 200 image', ld.startswith('200 image'), ld)
        gap = pg.evaluate("(()=>{const sh=[...document.querySelectorAll('.srq ~ .sh')]; if(sh.length<2) return null; const prev=sh[1].previousElementSibling.getBoundingClientRect(), h=sh[1].getBoundingClientRect(); return Math.round(h.top-prev.bottom)})()")
        check('desktop search results (%s art): at least 20px between a section and the next heading' % mode, gap is not None and gap >= 20, gap)
        pg.context.close()
    # same name -> same generated cover; theme change recolors it (--accent2 follows the theme)
    pg = mk(br, True); pg.route('**/api/v1/art/**', lambda r: r.fulfill(status=204, body=''))
    go(pg, '#library'); pg.wait_for_timeout(2500)
    svg1 = pg.evaluate("[...document.querySelectorAll('.al .art > svg.gencover')].map(e=>e.outerHTML)")
    pg.reload(); pg.wait_for_timeout(3500)
    svg2 = pg.evaluate("[...document.querySelectorAll('.al .art > svg.gencover')].map(e=>e.outerHTML)")
    check('generated covers are deterministic per name', len(svg1) > 0 and svg1 == svg2, (len(svg1), len(svg2)))
    cols = lambda: pg.evaluate("(()=>{const s=document.querySelector('.al .art > svg.gencover'); return s?getComputedStyle(s.querySelector('stop')||s).stopColor+'|'+getComputedStyle(document.documentElement).getPropertyValue('--accent2').trim():''})()")
    c1 = cols()
    pg.evaluate("()=>{const L=JSON.parse(localStorage.getItem('pm.look')||'{}');L.theme='violet';localStorage.setItem('pm.look',JSON.stringify(L))}")
    pg.reload(); pg.wait_for_timeout(3500); c2 = cols()
    check('generated covers follow the theme (--accent2 set, colors change)', c1 and c2 and c1 != c2 and c2.split('|')[1] != '', (c1, c2))
    pg.evaluate("()=>{const L=JSON.parse(localStorage.getItem('pm.look')||'{}');L.theme='neon';localStorage.setItem('pm.look',JSON.stringify(L))}")
    pg.context.close()
    # artists without a photo: round generated portrait
    pg = mk(br, True); pg.route('**/api/v1/art/**', lambda r: r.fulfill(status=204, body=''))
    go(pg, '#library'); pg.get_by_text('Artists', exact=True).first.click(); pg.wait_for_timeout(3500)
    st = pg.evaluate("(()=>{const a=[...document.querySelectorAll('.lb5t .art[data-gk=artist]')]; return {n:a.length, gen:a.filter(e=>e.querySelector(':scope > svg.gencover')).length}})()")
    check('phone Artists without a photo show the generated portrait', st['n'] > 0 and st['gen'] == st['n'], st); pg.context.close()
    # radio stations keep their initials tiles
    pg = mk(br, True); go(pg, '#library'); pg.get_by_text('Radio', exact=True).first.click(); pg.wait_for_timeout(2500)
    st = pg.evaluate("(()=>{const a=[...document.querySelectorAll('.al .art')]; return {n:a.length, gk:a.filter(e=>e.dataset.gk).length, gen:a.filter(e=>e.querySelector('svg.gencover')).length}})()")
    check('radio stations keep their initials tiles (no generated cover)', st['gk'] == 0 and st['gen'] == 0, st); pg.context.close()
    # Home: no logo in the phone header; a zone with nothing played gets a generated cover from its zone name
    def strip(route):
        r = route.fetch()
        try: d = r.json()
        except Exception: return route.fulfill(response=r)
        for g in (d if isinstance(d, list) else d.get('groups', []) if isinstance(d, dict) else []):
            if g.get('name') in ('Office', 'Guest suite'): g['now'] = {'state': 'stopped'}
        route.fulfill(response=r, body=json.dumps(d))
    for phone in (True, False):
        t = 'phone' if phone else 'desktop'
        pg = mk(br, phone); pg.route('**/api/v1/groups**', strip); go(pg, '#home'); pg.wait_for_timeout(3500)
        if phone:
            check('phone Home header has no logo', pg.locator('.pg .hdr img.emb').count() == 0)
            x = pg.evaluate("(()=>{const h=document.querySelector('.pg .hdr h1'), z=document.querySelector('.zc'), e=document.querySelector('.pg .hdr .eyebrow'); return h&&z&&e ? [Math.round(h.getBoundingClientRect().left), Math.round(e.getBoundingClientRect().left), Math.round(z.getBoundingClientRect().left)] : null})()")
            check('phone Home title sits flush with the zone cards', x and abs(x[0]-x[2]) <= 1 and abs(x[1]-x[2]) <= 1, x)
        st = pg.evaluate("[...document.querySelectorAll('.zc .art, .room .np .art')].map(e=>[e.dataset.gn, (e.closest('.zc,.room')||e).textContent.includes('Nothing played yet'), !!e.querySelector(':scope > svg.gencover')])")
        emp = [s for s in st if s[1]]
        check(t + ' Home: zones with nothing played show a generated cover from the zone name', len(emp) > 0 and all(s[2] for s in emp) and all(not s[2] for s in st if not s[1]), st)
        pg.context.close()
    check('placeholder.svg is no longer used', not os.path.exists(os.path.join(os.path.dirname(__file__), '..', '..', 'src', 'WavWiz.Server', 'wwwroot', 'premium', 'art', 'placeholder.svg')))
    br.close()
print('RESULT ' + ('PASS' if not fails else 'FAIL (%d)' % len(fails)))
sys.exit(1 if fails else 0)
