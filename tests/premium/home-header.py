#!/usr/bin/env python3
"""Dec 14 2026 (Trevor, phone Home): the magnifier in the "Your zones" header opened the Music folders sheet.
Checks: Home header order is Search, clock (Scenes & alarms), pencil; Search opens Library with the search box focused and no sheet
(phone and desktop-size windows); the clock opens Scenes & alarms; the Music folders sheet header is plain (no tinted box).
Usage: home-header.py [base] [cookiejar] [outdir]"""
import sys, os
from playwright.sync_api import sync_playwright
B = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:47900'
J = sys.argv[2] if len(sys.argv) > 2 else '/workspace/programmer/wavwiz-premium-testdata/cj.txt'
O = sys.argv[3] if len(sys.argv) > 3 else '/tmp/pm-home-header'
os.makedirs(O, exist_ok=True)
ck = [{'name': p[5], 'value': p[6], 'domain': 'localhost', 'path': '/'} for p in (l.rstrip('\n').split('\t') for l in open(J) if not l.startswith('# ')) if len(p) == 7]
UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
fails = []
def check(name, ok, info=''):
    print(('PASS ' if ok else 'FAIL ') + name + (' | ' + str(info) if info else ''))
    if not ok: fails.append(name)
with sync_playwright() as p:
    br = p.chromium.launch(executable_path='/usr/bin/google-chrome')
    for phone in (True, False):
        tag = 'phone' if phone else 'desktop'
        c = br.new_context(viewport={'width': 390, 'height': 844} if phone else {'width': 1280, 'height': 800}, is_mobile=phone, has_touch=phone, user_agent=UA if phone else None)
        c.add_cookies(ck); pg = c.new_page()
        errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.add_init_script("try{localStorage.setItem('pm.tipSeen','1')}catch(e){}")
        pg.goto(B + '/#home'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(1500)
        tap = (lambda l: l.tap()) if phone else (lambda l: l.click())
        if phone:
            labels = pg.evaluate("[...document.querySelectorAll('.pg > .hdr .ibtn')].map(e => e.getAttribute('aria-label'))")
            check(tag + ': header order search, clock, pencil', labels == ['Search', 'Scenes, alarms & schedules', 'Reorder zones'], labels)
            tap(pg.locator('.pg > .hdr [data-act=phsearch]')); pg.wait_for_timeout(1200)
        else:
            # desktop: the Library search box is the desktop search (Ctrl K); open Library and focus it
            pg.locator('[data-go=library]').first.click(); pg.wait_for_timeout(1000); pg.keyboard.press('Control+k'); pg.wait_for_timeout(800)
        st = pg.evaluate("""() => ({hash: location.hash, sheets: [...document.querySelectorAll('.pm-sheet, .pm-pop')].filter(e => e.getBoundingClientRect().height > 0).map(e => e.textContent.trim().slice(0, 30)),
            focused: document.activeElement.matches('input[data-search]'), h1: [...document.querySelectorAll('h1')].filter(e => e.getBoundingClientRect().height).map(e => e.textContent)[0]})""")
        pg.screenshot(path=f'{O}/{tag}-search.jpg', type='jpeg', quality=55)
        check(tag + ': search opens Library, no Music folders sheet, box focused', st['hash'] == '#library' and not st['sheets'] and st['focused'], st)
        if phone:
            inp = pg.locator('input[data-search]:visible').first; inp.type('black', delay=30); pg.wait_for_timeout(2000)
            inline = pg.evaluate("!!document.querySelector('.srq') && /Black/.test(document.querySelector('div.pg').innerText)")
            check('phone: results show inline under the search box', inline)
            pg.screenshot(path=f'{O}/phone-search-results.jpg', type='jpeg', quality=55)
            pg.goto(B + '/'); pg.evaluate("location.hash = '#home'"); pg.reload(); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(1200)
            print('dbg', pg.evaluate("location.hash"), pg.locator('[data-what=scenes]').count(), pg.locator('.pg > .hdr [data-what=scenes]').count()); tap(pg.locator('.pg > .hdr [data-what="scenes"]')); pg.wait_for_timeout(1000)
            check('phone: clock opens Scenes & alarms', pg.evaluate("location.hash") == '#scenes', pg.evaluate("location.hash"))
            # Music folders sheet header: plain, like other sheet headers
            pg.evaluate("""() => { const b = document.createElement('span'); b.dataset.act = 'classic'; b.dataset.what = 'library'; b.id = 'tmpmf'; b.style.cssText = 'position:fixed;top:400px;left:20px;z-index:999;width:20px;height:20px'; document.getElementById('app').append(b); b.click(); b.remove(); }""")   # one step: a live re-render can detach the probe between append and tap
            pg.wait_for_timeout(1200)
            mf = pg.evaluate("""() => { const h = document.querySelector('.pm-sheet .pm-pn-h'); if (!h) return null; const cs = getComputedStyle(h);
              const rows = [...document.querySelectorAll('.pm-sheet .mfr')], r0 = rows[0], rm = r0 && r0.querySelector('.btn');
              const mid = e => { const b = e.getBoundingClientRect(); return b.top + b.height / 2; };
              return { bg: cs.backgroundColor, border: cs.borderTopWidth + ' ' + cs.borderBottomWidth, firstBorder: r0 && getComputedStyle(r0).borderTopWidth,
                rmOffset: rm ? Math.round(mid(rm) - mid(r0)) : null, rmClipped: rm ? rm.getBoundingClientRect().bottom > r0.getBoundingClientRect().bottom || rm.scrollHeight > rm.clientHeight + 1 : null }; }""")
            pg.screenshot(path=f'{O}/phone-music-folders.jpg', type='jpeg', quality=55)
            check('phone: Music folders header plain', mf and mf['bg'] in ('rgba(0, 0, 0, 0)', 'transparent') and mf['border'] == '0px 0px', mf)
            check('phone: first folder row has no stray top divider', mf and mf['firstBorder'] == '0px', mf)
            check('phone: Remove button vertically centred and not clipped', mf and mf['rmOffset'] is not None and abs(mf['rmOffset']) <= 2 and not mf['rmClipped'], mf)
        check(tag + ': no page errors', not errs, errs)
        c.close()
    br.close()
print('RESULT', 'PASS' if not fails else 'FAIL ' + ', '.join(fails))
sys.exit(1 if fails else 0)
