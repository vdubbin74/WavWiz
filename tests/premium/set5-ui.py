# WavWiz Premium r5 Settings › Sound / Zones & speakers Advanced save to /settings (local test server only).
# Usage: python3 tests/premium/set5-ui.py <base-url> <cookie-jar>
import sys
from playwright.sync_api import sync_playwright
base, jar = sys.argv[1], sys.argv[2]
cookies = [{'name': p[5], 'value': p[6], 'domain': 'localhost', 'path': '/'} for p in (l.rstrip('\n').split('\t') for l in open(jar) if not l.startswith('# ')) if len(p) == 7]
fails = []
def ok(c, m): (None if c else fails.append(m)); print(('PASS ' if c else 'FAIL ') + m)
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    ctx = b.new_context(viewport={'width': 1600, 'height': 1000}); ctx.add_cookies(cookies)
    pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.add_init_script("try{localStorage.setItem('pm.tipSeen','1')}catch(e){}")
    get = lambda: pg.evaluate("fetch('/api/v1/settings').then(r=>r.json())")
    pg.goto(base + '/#settings'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(1000)
    before = get()
    pg.click('[data-setg=sound]'); pg.wait_for_selector('[data-s5r="playback.crossfadeSec"]'); pg.wait_for_timeout(400)
    pg.focus('[data-s5r="playback.crossfadeSec"]'); pg.keyboard.press('ArrowRight'); pg.wait_for_timeout(700)
    ok(get().get('playback.crossfadeSec') == (before.get('playback.crossfadeSec') or 0) + 1, 'crossfade arrow key saves +1 s')
    pg.click('[data-s5=rate][data-v="96000"]'); pg.wait_for_timeout(700); ok(str(get().get('playback.streamRate')) == '96000', 'streaming quality saves 96 kHz')
    pg.click('[data-s5=chime]'); pg.wait_for_timeout(700); ok(get().get('announce.chime') == (before.get('announce.chime') is False), 'chime switch saves')
    pg.click('[data-act=adv][data-v="1"]'); pg.wait_for_timeout(400); pg.click('[data-s5=up][data-k="airplay.levelDb"]'); pg.wait_for_timeout(700)
    ok(get().get('airplay.levelDb') == min(6, (before.get('airplay.levelDb') or 0) + 1), 'AirPlay boost up saves')
    pg.click('[data-setg=zones]'); pg.wait_for_selector('[data-s5n="bt.defaultLatencyMs"]'); pg.fill('[data-s5n="bt.defaultLatencyMs"]', '230'); pg.press('[data-s5n="bt.defaultLatencyMs"]', 'Tab'); pg.wait_for_timeout(700)
    ok(get().get('bt.defaultLatencyMs') == 230, 'delay default saves')
    pg.click('[data-s5=mic][data-v=ear]'); pg.wait_for_timeout(700); ok(get().get('calibration.micDefault') == 'ear', 'calibration mic default saves')
    ok(pg.locator('.pm-soon').count() == 0, 'no coming-soon popover')
    # restore
    keys = ['playback.crossfadeSec', 'playback.streamRate', 'announce.chime', 'airplay.levelDb', 'bt.defaultLatencyMs', 'calibration.micDefault']
    dflt = {'playback.crossfadeSec': 0, 'playback.streamRate': '48000', 'announce.chime': True, 'airplay.levelDb': 0, 'bt.defaultLatencyMs': 200, 'calibration.micDefault': 'pc'}
    body = {k: (before[k] if k in before and before[k] is not None else dflt[k]) for k in keys}
    pg.evaluate("b=>fetch('/api/v1/settings',{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify(b)})", body)
    ok(not errs, 'no page errors ' + '; '.join(errs)[:200])
    b.close()
print('FAILED %d' % len(fails) if fails else 'ALL PASS'); sys.exit(1 if fails else 0)
