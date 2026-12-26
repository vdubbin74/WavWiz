# Dec 15 2026 (Trevor: "I can't open albums to see their songs, local or remote; remote artists don't open either"): Library album / artist pages.
# A local album tile and a list row open the album page (every song, buttons, ••• / right-click menus) and a song plays on its own; a remote album and a
# remote artist open in Local, Remote and Local + Remote; Back returns to the page before; the tile's own play button still plays the whole album; album tiles
# say how many songs they hold. Desktop 1280 and phone 390. Remote library is MOCKED in the browser; /stream/play and /queue/add are stubbed (nothing plays).
# Usage: python3 tests/premium/albums-open-ui.py <base-url> <cookie-jar> [shot-dir]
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
PLAYS = []
def remote(route):
    u = route.request.url.split('/api/v1')[1].split('?')[0]
    J = lambda o: route.fulfill(status=200, content_type='application/json', body=json.dumps(o))
    if u == '/remote/servers': return J({'available': True, 'servers': [{'id': 'demo', 'label': 'demo.navidrome.org', 'url': 'https://demo'}]})
    if u == '/remote/demo/albums': return J(ALB)
    if u == '/remote/demo/artists': return J(ART)
    if u.startswith('/remote/demo/album/'): return J({'album': ALB[0], 'songs': SONGS})
    if u.startswith('/remote/demo/artist/'): return J(ALB[:2])
    return J([])
def stub(route):
    PLAYS.append({'url': route.request.url, 'body': json.loads(route.request.post_data or '{}')})
    route.fulfill(status=200, content_type='application/json', body='{}')

# Right-click (desktop) and long-press (phone) menus that existed BEFORE the album page was added. Recorded from the 0.1.5 build (commit 995c2f3) on the same data:
# opening an album on click must not change, swallow or replace any of them.
GOLD_ALBUM = ['Play', 'Play next', 'Add to queue', 'Add to queue in…', 'Add to playlist…', 'Go to artist', 'Favorite']
GOLD_GROUP = ['Play', 'Play next', 'Add to queue', 'Add to queue in…', 'Add to playlist…', 'Show albums']
GOLD_FOLDER = ['Play', 'Play next', 'Add to queue', 'Add to queue in…', 'Open folder']
GOLD_SONG = ['Play now', 'Play next', 'Add to queue', 'Add to queue in…', 'Add to playlist…', 'Add to Favorites', 'Edit tags…']

def run(pw, W, phone):
    b = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    kw = dict(viewport={'width': W, 'height': 844 if phone else 900})
    if phone: kw.update(device_scale_factor=2, user_agent=UA, is_mobile=True, has_touch=True)
    ctx = b.new_context(**kw); ctx.add_cookies(cookies)
    pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e))); pg.set_default_timeout(8000)
    pg.add_init_script("try{localStorage.setItem('pm.tipSeen','1');localStorage.removeItem('wavwiz.libprefs.v1')}catch(e){}")
    pg.route('**/api/v1/remote/**', remote); pg.route(re.compile(r'.*/api/v1/.*(stream/play|queue/add)(\?.*)?$'), stub)
    tag = ('phone' if phone else str(W))
    def shot(n): pg.screenshot(path=shots + '/' + n) if shots else None
    def tap(loc): (loc.tap() if phone else loc.click())
    vis = lambda sel, n=0: pg.locator(sel).locator('visible=true').nth(n)
    cdp = ctx.new_cdp_session(pg) if phone else None
    def menu(sel, n=0):
        """Right-click (desktop) or a real 900 ms touch long-press (phone) on an element; returns the menu's item labels ([] when no menu)."""
        pg.evaluate("document.querySelectorAll('.pm-pop,.pm-sheet').forEach(x=>x.remove())")
        loc = vis(sel, n); loc.scroll_into_view_if_needed(timeout=3000); bx = loc.bounding_box(); x, y = bx['x'] + min(bx['width'] / 2, 60), bx['y'] + bx['height'] / 2
        if phone:
            cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x, 'y': y}]}); pg.wait_for_timeout(900)
            cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []}); pg.wait_for_timeout(500)
        else:
            pg.mouse.click(x, y, button='right'); pg.wait_for_timeout(400)
        labels = pg.evaluate("[...document.querySelectorAll('.pm-pop [data-i], .pm-sheet [data-i]')].map(e=>e.textContent.trim())")
        pg.evaluate("document.querySelectorAll('.pm-pop,.pm-sheet').forEach(x=>x.remove())"); pg.wait_for_timeout(200)
        return labels
    def source(local, remote):
        pg.goto(base + '/#library'); pg.evaluate("s => localStorage.setItem('wwp.libSources', s)", json.dumps({'local': local, 'remote': remote})); pg.reload(); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(1800)
        tap(vis(('[data-act=rmpill][data-v=albums]' if remote and not local else '[data-pill=albums]'))); pg.wait_for_timeout(700)
    def page_is_album(): return pg.locator('.pmh.album').count() == 1 and pg.locator('.pmh.album h1').count() == 1
    def crumb(): return (pg.locator('.pmh h1').first.text_content() or '').strip() if pg.locator('.pmh h1').count() else None
    def rows(): return pg.locator('.albtbl tr.lb5r, .albsongs .srqrow').count()
    def back(): tap(vis('.pmh .chip')); pg.wait_for_timeout(500)

    # ---- Local: tile -> album page -> a single song plays -> Back
    source(True, False)
    first = vis('.agrid .al'); name = first.locator('b').first.text_content().strip()
    sub = first.locator('span.sub').first.text_content()
    ok(re.search(r'\d+ songs?$', sub.strip()) is not None, tag + ': local album tile says how many songs (' + sub.strip() + ')')
    shot('album-tiles-counts-' + ('phone' if phone else '1280') + '.png') if True else None
    n_before = len(PLAYS)
    if not phone: tap(first.locator('.tinyp').first)   # phones have no hover buttons on tiles (long-press menu instead)
    pg.wait_for_timeout(500); ok((phone or (len(PLAYS) == n_before + 1 and PLAYS[-1]['body'].get('node', '').startswith('album:'))) and pg.locator('.pmh.album').count() == 0, tag + ": the tile's play button still plays the whole album and does not open it")
    tap(first.locator('b').first); pg.wait_for_timeout(1000)
    ok(page_is_album() and crumb() == name, tag + ': clicking the album tile opens its page (' + str(crumb()) + ')')
    nrows = rows(); ok(nrows >= 2, tag + ': the page lists every song (%d)' % nrows)
    if not phone or True: shot('open-album-' + ('phone' if phone else '1280') + '.png')
    k = 1; tap(vis('.albtbl tr.lb5r, .albsongs .srqrow', k)); pg.wait_for_timeout(500)
    b0 = PLAYS[-1]['body']
    ok(b0.get('kind') == 'tracks' and len(b0.get('ids', [])) == nrows - k and len(PLAYS[-1]['url']) > 0, tag + ': clicking song %d plays it (and the rest of the album)' % (k + 1))
    # menus: the ••• button and right-click / long-press
    tap(vis('[data-act=songmenu]', 0)); pg.wait_for_timeout(500)
    ok(pg.locator('.pm-pop:has-text("Play now"), .pm-sheet:has-text("Play now")').locator('visible=true').count() >= 1, tag + ': the ••• button opens the song menu')
    pg.keyboard.press('Escape'); pg.mouse.click(5, 5) if not phone else None; pg.evaluate("document.querySelectorAll('.pm-pop,.pm-sheet').forEach(x=>x.remove())")
    if not phone:
        vis('.albtbl tr.lb5r', 0).click(button='right'); pg.wait_for_timeout(400)
        ok(pg.locator('.pm-pop:has-text("Add to queue")').locator('visible=true').count() >= 1, tag + ': right-click on a song opens its menu')
        pg.evaluate("document.querySelectorAll('.pm-pop,.pm-sheet').forEach(x=>x.remove())")
    ok(pg.evaluate("window.getSelection().toString()") == '', tag + ': no text got selected')
    back(); ok(pg.locator('.pmh.album').count() == 0 and pg.locator('.agrid .al').count() > 0, tag + ': Back returns to the album grid')
    # list view row
    tap(vis('[data-lb5=view][data-v=list]')); pg.wait_for_timeout(500)
    tap(vis('tr.lb5r[data-album] td', 1) if not phone else vis('tr.lb5r[data-album] td', 1)); pg.wait_for_timeout(900)
    ok(page_is_album(), tag + ': clicking an album row in List view opens its page')
    back(); tap(vis('[data-lb5=view][data-v=grid]')); pg.wait_for_timeout(300)
    # a local artist still opens
    tap(vis('[data-pill=artists]')); pg.wait_for_timeout(600); tap(vis('.lb5t b')); pg.wait_for_timeout(600)
    ok(pg.locator('.pmh').count() == 1 and pg.locator('.agrid .al').count() > 0, tag + ': a local artist opens its albums')
    tap(vis('.agrid .al b')); pg.wait_for_timeout(800); ok(page_is_album(), tag + ': an album opened from an artist page opens')
    back(); ok(pg.locator('.pmh').count() == 1 and pg.locator('.pmh.album').count() == 0, tag + ': Back from that album returns to the artist')

    # ---- Genres, Years and Recently added open too (Trevor Dec 15 2026: "Genres, years and recently added do not open any songs either")
    source(True, False)
    for pill, lab in (('genres', 'genre'), ('years', 'year')):
        tap(vis('[data-pill=%s]' % pill)); pg.wait_for_timeout(700)
        tiles0 = pg.locator('.lb5t[data-lb5=open]').count(); nm = vis('.lb5t[data-lb5=open] b').text_content().strip()
        tap(vis('.lb5t[data-lb5=open] b')); pg.wait_for_timeout(1500)
        ok(crumb() == nm and pg.locator('.pmh .s').first.text_content().count('song') == 1, tag + ': a ' + lab + ' tile opens its view (' + str(crumb()) + ' / ' + pg.locator('.pmh .s').first.text_content() + ')')
        nal = pg.locator('.agrid .al').count(); nso = pg.locator('.albtbl tr.lb5r, .albsongs .srqrow').count()
        ok(nal >= 1 and nso >= 1, tag + ': ...with its albums (%d) and its songs (%d)' % (nal, nso))
        shot('open-%s-%s.png' % (lab, tag)) if lab == 'genre' else None
        n0 = len(PLAYS); tap(vis('.albtbl tr.lb5r, .albsongs .srqrow', 0)); pg.wait_for_timeout(500)
        ok(len(PLAYS) == n0 + 1 and PLAYS[-1]['body'].get('kind') == 'tracks' and len(PLAYS[-1]['body']['ids']) == nso, tag + ': a song in the ' + lab + ' view plays')
        tap(vis('.agrid .al b')); pg.wait_for_timeout(900); ok(page_is_album(), tag + ': an album inside the ' + lab + ' view opens its page')
        back(); ok(crumb() is not None and pg.locator('.pmh.album').count() == 0, tag + ': Back returns to the ' + lab + ' view')
        back(); ok(pg.locator('.lb5t[data-lb5=open]').count() == tiles0 and pg.locator('.pmh').count() == 0, tag + ': Back again returns to the ' + pill)
        if not phone:
            tap(vis('[data-lb5=view][data-v=list]')); pg.wait_for_timeout(500)
            tap(vis('tr.lb5r[data-lb5=open] td', 1)); pg.wait_for_timeout(1500)
            ok(crumb() is not None and pg.locator('.albtbl tr.lb5r').count() >= 1, tag + ': a ' + lab + ' list row opens its view too')
            back(); tap(vis('[data-lb5=view][data-v=grid]')); pg.wait_for_timeout(300)
    tap(vis('[data-pill=recent]')); pg.wait_for_timeout(800)
    rn = vis('.agrid .al b').text_content().strip(); tap(vis('.agrid .al b')); pg.wait_for_timeout(900)
    ok(page_is_album() and crumb() == rn, tag + ': a Recently added album tile opens the album page')
    back(); ok(pg.locator('.agrid .al').count() > 0 and pg.locator('.pmh.album').count() == 0, tag + ': Back returns to Recently added')

    # ---- Right-click menus / phone long-press are untouched (Trevor: "I don't want to lose any right click menus")
    how = 'long-press' if phone else 'right-click'
    source(True, False)
    tap(vis('[data-pill=albums]')); pg.wait_for_timeout(600)
    ok(menu('.agrid .al') == GOLD_ALBUM and pg.locator('.pmh.album').count() == 0, tag + ': ' + how + ' on an album tile still opens the album menu and does not open the page')
    ok(pg.locator('.agrid .al').count() > 0 and crumb() is None, tag + ': ...and the Library is still showing the grid after the menu (the lifted finger / button did not click through)')
    tap(vis('[data-pill=artists]')); pg.wait_for_timeout(600)
    ok(menu('.lb5t[data-lb5=open]') == GOLD_GROUP and pg.locator('.pmh').count() == 0, tag + ': ' + how + ' on an artist tile still opens the artist menu')
    tap(vis('[data-pill=genres]')); pg.wait_for_timeout(600)
    ok(menu('.lb5t[data-lb5=open]') == GOLD_GROUP, tag + ': ' + how + ' on a genre tile unchanged')
    tap(vis('[data-pill=folders]')); pg.wait_for_timeout(600)
    ok(menu('[data-lb5=folder]') == GOLD_FOLDER, tag + ': ' + how + ' on a folder unchanged')
    tap(vis('[data-lb5=folder]')); pg.wait_for_timeout(800)
    for _ in range(4):
        if pg.locator('[data-lb5=track]').locator('visible=true').count(): break
        tap(vis('[data-lb5=folder]')); pg.wait_for_timeout(600)
    if pg.locator('[data-lb5=track]').locator('visible=true').count():   # (the desktop test data's folder tree never reaches a song list, same as before this change)
        ok(menu('[data-lb5=track]') == GOLD_SONG, tag + ': ' + how + ' on a song row (Folders) unchanged')
    if not phone:
        tap(vis('[data-pill=artists]')); pg.wait_for_timeout(500); tap(vis('[data-lb5=view][data-v=list]')); pg.wait_for_timeout(500)
        ok(menu('tr.lb5r[data-lb5=open] td', 1) == GOLD_GROUP, tag + ': right-click on an artist list row unchanged')
        tap(vis('[data-lb5=view][data-v=grid]')); pg.wait_for_timeout(300)
    # the album page's own songs get the existing song menu (••• / right-click / long-press)
    tap(vis('[data-pill=albums]')); pg.wait_for_timeout(500); tap(vis('.agrid .al b')); pg.wait_for_timeout(900)
    ok(menu('.albtbl tr.lb5r, .albsongs .srqrow') == GOLD_SONG and page_is_album(), tag + ': ' + how + ' on a song of the album page opens the same song menu (page stays open)')
    back()

    # ---- Remote and Local + Remote
    for mode, (lo, re_) in (('Remote only', (False, True)), ('Local + Remote', (True, True))):
        source(lo, re_); rpill = lambda k, _m=mode: ('[data-act=rmpill][data-v=%s]' if _m == 'Remote only' else '[data-pill=%s]') % k
        tap(vis(rpill('albums'))); pg.wait_for_timeout(1000)
        # (desktop only: a phone long-press on a remote tile has no menu - as before - so lifting the finger is a tap and opens it)
        if not phone:
            rl = menu('.rmal', 0)
            ok(rl == (GOLD_ALBUM if mode == 'Local + Remote' else []) and pg.locator('.pmh.album').count() == 0, tag + ' ' + mode + ': right-click on a remote album tile is unchanged (' + ('album menu' if mode == 'Local + Remote' else 'no menu') + ') and does not open it')
        rt = vis('.rmal', 0); rname = rt.locator('b').first.text_content().strip()
        t = rt.locator('span.sub').first.text_content()
        ok('8 songs' in t, tag + ' ' + mode + ': remote album tile shows the song count when the server has one (' + t.strip() + ')')
        if mode == 'Remote only' and len(ALB) > 1:
            t2 = vis('.rmal', 1).locator('span.sub').first.text_content(); ok('song' not in t2, tag + ' ' + mode + ': no count when the server gave none (' + t2.strip() + ')')
        if mode == 'Remote only': shot('album-tiles-counts-remote-' + tag + '.png')
        n0 = len(PLAYS)
        if not phone: tap(rt.locator('.tinyp').first)
        pg.wait_for_timeout(400)
        ok((phone or (len(PLAYS) == n0 + 1 and PLAYS[-1]['body'].get('album') == 'al0')) and pg.locator('.pmh.album').count() == 0, tag + ' ' + mode + ": the remote tile's play button plays the whole album")
        tap(rt.locator('b').first); pg.wait_for_timeout(1200)
        ok(page_is_album() and rows() == 8, tag + ' ' + mode + ': a remote album opens with its %d songs' % rows())
        shot('open-remote-album-' + tag + '.png') if mode == 'Local + Remote' else None
        tap(vis('.albtbl tr.lb5r, .albsongs .srqrow', 2)); pg.wait_for_timeout(500)
        ok(PLAYS[-1]['body'].get('kind') == 'remote' and len(PLAYS[-1]['body'].get('songs', [])) == 6 and PLAYS[-1]['body']['songs'][0]['id'] == 's2', tag + ' ' + mode + ': a remote song plays from the one clicked')
        tap(vis('[data-act=songmenu]', 0)); pg.wait_for_timeout(500)
        ok(pg.locator('.pm-pop:has-text("Add to queue"), .pm-sheet:has-text("Add to queue")').locator('visible=true').count() >= 1, tag + ' ' + mode + ': a remote song has a ••• menu')
        pg.evaluate("document.querySelectorAll('.pm-pop,.pm-sheet').forEach(x=>x.remove())")
        back(); ok(pg.locator('.pmh.album').count() == 0 and pg.locator('.rmal').count() > 0, tag + ' ' + mode + ': Back returns to the remote albums')
        # remote artist
        tap(vis(rpill('artists'))); pg.wait_for_timeout(1000)
        tap(vis('.rmart', 0).locator('b').first); pg.wait_for_timeout(1200)
        ok(pg.locator('.pmh').count() == 1 and pg.locator('.rmal').count() == 2, tag + ' ' + mode + ': a remote artist opens its albums (' + str(pg.locator('.rmal').count()) + ')')
        shot('open-remote-artist-' + tag + '.png') if mode == 'Local + Remote' else None
        tap(vis('.rmal b')); pg.wait_for_timeout(1000); ok(page_is_album(), tag + ' ' + mode + ': an album from that artist opens')
        back(); ok(pg.locator('.pmh').count() == 1 and pg.locator('.rmal').count() == 2 and pg.locator('.pmh.album').count() == 0, tag + ' ' + mode + ': Back returns to the artist')
        back(); ok(pg.locator('.pmh').count() == 0 and pg.locator('.rmart').count() > 0, tag + ' ' + mode + ': Back again returns to the artist list')
    ok(not errs, tag + ': no page errors ' + '; '.join(errs)[:200])
    b.close()
with sync_playwright() as pw:
    run(pw, 1280, False); run(pw, 390, True)
print('FAILED %d' % len(fails) if fails else 'ALL PASS'); sys.exit(1 if fails else 0)
