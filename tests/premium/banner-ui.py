# Dec 15 2026 (Trevor: "Not liking all this wasted space ... make it like the other app with the artist banner"; then "make sure no buttons or content sit under the A-Z rail"):
# the album / artist / genre / year / remote album / remote artist pages open under ONE hero banner (.pmh): cover, big title, meta, round action row.
# Checks at 1280, 1920 and phone 390: the hero is there once, its title / cover / buttons are visible and inside the viewport, the page does not scroll sideways,
# the hero text cannot be selected, the A-Z rail (.abc) is not drawn on those pages, and NO interactive element's rect overlaps the .abc rail (checked on the plain
# long list too, where the rail IS drawn, so the check can see it). Remote library is MOCKED in the browser; /stream/play and /queue/add are stubbed.
# Usage: python3 tests/premium/banner-ui.py <base-url> <cookie-jar> [shot-dir]
import sys, json, re
from playwright.sync_api import sync_playwright
base, jar = sys.argv[1], sys.argv[2]; shots = sys.argv[3] if len(sys.argv) > 3 else None
cookies = [{'name': p[5], 'value': p[6], 'domain': 'localhost', 'path': '/'} for p in (l.rstrip('\n').split('\t') for l in open(jar) if not l.startswith('# ')) if len(p) == 7]
UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
fails = []
def ok(c, m): (None if c else fails.append(m)); print(('PASS ' if c else 'FAIL ') + m)
ALB = [{'id': 'al%d' % i, 'album': 'Remote Album %d' % i, 'artist': 'Remote Band', 'year': 2020 + i % 3, 'tracks': 8 if i == 0 else None, 'artUrl': None} for i in range(6)]
ART = [{'id': 'ar%d' % i, 'name': 'Remote Artist %d' % i, 'albums': 2, 'artUrl': None} for i in range(5)]
SONGS = [{'id': 's%d' % i, 'title': 'Remote Song %d' % i, 'artist': 'Remote Band', 'album': 'Remote Album 0', 'durationMs': 180000 + i * 1000, 'trackNo': i + 1} for i in range(8)]
def remote(route):
    u = route.request.url.split('/api/v1')[1].split('?')[0]
    J = lambda o: route.fulfill(status=200, content_type='application/json', body=json.dumps(o))
    if u == '/remote/servers': return J({'available': True, 'servers': [{'id': 'demo', 'label': 'demo.navidrome.org', 'url': 'https://demo'}]})
    if u == '/remote/demo/albums': return J(ALB)
    if u == '/remote/demo/artists': return J(ART)
    if u.startswith('/remote/demo/album/'): return J({'album': ALB[0], 'songs': SONGS})
    if u.startswith('/remote/demo/artist/'): return J(ALB[:4])
    return J([])
def stub(route): route.fulfill(status=200, content_type='application/json', body='{}')

# every interactive thing on the page, as a visible rect; the rail is not one of them
INTER = "button, a[href], input, select, textarea, [role=button], [tabindex], .btn, .ibtn, .chip, .lb5t, .al, .rmal, .rmart, tr.lb5r, .pill, [data-act], [data-lb5], [data-pill]"
def overlaps(pg):
    return pg.evaluate("""sel => {
      const rail = [...document.querySelectorAll('.abc')].filter(e => e.offsetParent !== null || getComputedStyle(e).position === 'fixed')[0];
      if (!rail) return {rail: false, hits: []};
      const r = rail.getBoundingClientRect(), hits = [];
      for (const e of document.querySelectorAll(sel)) {
        if (rail.contains(e) || e.contains(rail)) continue;
        const b = e.getBoundingClientRect(); if (b.width < 2 || b.height < 2) continue;
        const cs = getComputedStyle(e); if (cs.visibility === 'hidden' || cs.display === 'none') continue;
        if (b.right > r.left + 0.5 && b.left < r.right - 0.5 && b.bottom > r.top + 0.5 && b.top < r.bottom - 0.5 && b.bottom > 0 && b.top < innerHeight) hits.push((e.className || e.tagName) + ' ' + Math.round(b.left) + ',' + Math.round(b.top) + ' ' + Math.round(b.width) + 'x' + Math.round(b.height));
      }
      return {rail: true, left: Math.round(r.left), hits: hits.slice(0, 5)};
    }""", INTER)

def run(pw, W, phone):
    b = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    kw = dict(viewport={'width': W, 'height': 844 if phone else 1000})
    if phone: kw.update(device_scale_factor=2, user_agent=UA, is_mobile=True, has_touch=True)
    ctx = b.new_context(**kw); ctx.add_cookies(cookies)
    pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e))); pg.set_default_timeout(8000)
    pg.add_init_script("try{localStorage.setItem('pm.tipSeen','1');localStorage.removeItem('wavwiz.libprefs.v1')}catch(e){}")
    pg.route('**/api/v1/remote/**', remote); pg.route(re.compile(r'.*/api/v1/.*(stream/play|queue/add)(\?.*)?$'), stub)
    tag = 'phone' if phone else str(W)
    def shot(n): pg.screenshot(path=shots + '/' + n) if shots else None
    tap = lambda loc: (loc.tap() if phone else loc.click())
    vis = lambda sel, n=0: pg.locator(sel).locator('visible=true').nth(n)
    def source(local, remote, pill=None):
        pg.goto(base + '/#library'); pg.evaluate("s => localStorage.setItem('wwp.libSources', s)", json.dumps({'local': local, 'remote': remote})); pg.reload(); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(1800)
        tap(vis(('[data-act=rmpill][data-v=albums]' if remote and not local else '[data-pill=' + (pill or 'albums') + ']'))); pg.wait_for_timeout(700)
    def check(name, kind, buttons):
        pg.wait_for_timeout(900)
        h = pg.evaluate("""() => { const h = document.querySelector('.pmh'); if (!h) return null; const r = e => { const b = e && e.getBoundingClientRect(); return b ? [b.left, b.top, b.right, b.bottom] : null };
          const acts = [...h.querySelectorAll('.acts .btn, .acts .ibtn')].filter(e => e.offsetParent).map(r), cov = r(h.querySelector('.pmh-cov')), t = r(h.querySelector('h1'));
          const hb = r(h); return {n: document.querySelectorAll('.pmh').length, kind: h.className, hb, cov, t, acts, title: h.querySelector('h1').textContent.trim(), sel: getComputedStyle(h.querySelector('h1')).userSelect + '/' + getComputedStyle(h.querySelector('h1')).webkitUserSelect,
            sw: document.documentElement.scrollWidth, iw: innerWidth, k: (h.querySelector('.k') || {}).textContent, abc: [...document.querySelectorAll('.abc')].filter(e => e.offsetParent).length} }""")
        ok(h is not None and h['n'] == 1 and kind in h['kind'], tag + ' ' + name + ': one hero banner (' + (h['kind'] if h else 'none') + ')')
        if not h: return
        ok(h['title'] != '' and h['t'][2] - h['t'][0] > 40 and h['cov'][2] - h['cov'][0] > 60, tag + ' ' + name + ': title and cover are visible (' + h['title'][:30] + ')')
        ok(len(h['acts']) >= buttons and all(a[0] >= h['hb'][0] - 1 and a[2] <= h['hb'][2] + 1 and a[1] >= h['hb'][1] - 1 and a[3] <= h['hb'][3] + 1 for a in h['acts']), tag + ' ' + name + ': %d action buttons all inside the banner' % len(h['acts']))
        if phone and len(h['acts']) > 1: ok(len({round(a[1]) for a in h['acts']}) == 1, tag + ' ' + name + ': the buttons stay on one row')
        ok(h['sw'] <= h['iw'] + 1, tag + ' ' + name + ': no sideways scroll')
        ok(h['sel'].startswith('none'), tag + ' ' + name + ': hero text is not selectable')
        ok(h['abc'] == 0, tag + ' ' + name + ': the A-Z rail is not drawn on this page')
        o = overlaps(pg); ok(not o['hits'], tag + ' ' + name + ': nothing interactive under the A-Z rail ' + str(o['hits']))
        shot('banner-ui-%s-%s.png' % (name.split()[0], tag))
    # the plain long list DOES draw the rail; the overlap test must be able to see it (and finds nothing under it)
    source(True, False); pg.wait_for_timeout(600)
    o = overlaps(pg); ok(o['rail'], tag + ': plain Albums list draws the rail (the overlap check can see it; tiles under it, as before this change: ' + str(o['hits']) + ')')
    tap(vis('.agrid .al b')); check('album', 'album', 4)
    source(True, False, 'artists'); tap(vis('.lb5t b')); check('artist (local)', 'artist', 1)
    for pill in ('genres', 'years'):
        source(True, False, pill); tap(vis('.lb5t[data-lb5=open] b')); check(pill[:-1] + ' (local)', pill[:-1], 1)
    source(False, True); tap(vis('.rmal b')); check('remote-album', 'album', 3)
    source(False, True); tap(vis('[data-act=rmpill][data-v=artists]')); pg.wait_for_timeout(700); tap(vis('.rmart b')); check('remote-artist', 'artist', 0)
    ok(pg.locator('.pmh .pmh-cov.mos4').count() == 1, tag + ': a remote artist with 4 albums gets the 2x2 cover collage')
    # Local + Remote
    source(True, True); tap(vis('.rmal, .agrid .al b')); check('both-album', 'album', 4)
    # Back still works from each hero
    tap(vis('.pmh .chip')); pg.wait_for_timeout(600); ok(pg.locator('.pmh').count() == 0, tag + ': Back leaves the banner page')
    ok(not errs, tag + ': no page errors ' + '; '.join(errs)[:200])
    b.close()
with sync_playwright() as pw:
    run(pw, 1280, False); run(pw, 1920, False); run(pw, 390, True)
print('FAILED %d' % len(fails) if fails else 'ALL PASS'); sys.exit(1 if fails else 0)
