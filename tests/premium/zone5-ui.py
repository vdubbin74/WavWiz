# WavWiz Premium r5 UI test: zone panel Sound / Timing / Output (zone5.js) against the local test server (writes to the TEST data folder only).
# Usage: python3 tests/premium/zone5-ui.py <base-url> <cookie-jar>
import sys, json
from playwright.sync_api import sync_playwright
base, jar = sys.argv[1], sys.argv[2]
cookies = [dict(name=p[5], value=p[6], domain='localhost', path='/') for p in (l.rstrip('\n').split('\t') for l in open(jar)) if len(p) == 7]
fails = []
def check(c, msg):
    if not c: fails.append(msg)
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    ctx = b.new_context(viewport={'width': 1600, 'height': 1000}); ctx.add_cookies(cookies)
    pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    calls = []; pg.on('request', lambda r: '/api/v1/' in r.url and r.method != 'GET' and calls.append((r.method, r.url.split('/api/v1')[1], r.post_data)))
    pg.add_init_script("localStorage.setItem('pm.tipSeen','1')")
    pg.goto(base + '/#home'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(1200)
    pg.evaluate("document.querySelector('[data-act=\"openzone\"]').click()"); pg.wait_for_selector('.sh .spp > div', timeout=8000); pg.evaluate("document.querySelectorAll('.sh .spp > div')[1].click()"); pg.wait_for_selector('.rc.r5 [data-z5r=band0]', timeout=8000)   # 0.1.4: EQ / timing are per speaker: pick one first
    # drag band 0 (31 Hz) to the top: +12 dB, previewed live
    box = pg.locator('[data-z5r=band0]').bounding_box(); pg.mouse.move(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2); pg.mouse.down(); pg.mouse.move(box['x'] + box['width'] / 2, box['y'] + 1, steps=5); pg.mouse.up(); pg.wait_for_timeout(1000)
    pv = [c for c in calls if c[1] == '/dsp/preview']
    check(pv and json.loads(pv[-1][2])['preset']['graphicDb'][0] >= 11.5, 'band drag previews +12 dB')
    # earlier runs save an EQ that persists in the test folder, so reset to flat first (otherwise Bass sits at the +12 dB cap)
    pg.evaluate("document.querySelector('[data-z5=flat]').click()"); pg.wait_for_timeout(400)
    # keyboard on Bass: two arrow-right = +1 dB
    v0 = float(pg.get_attribute('[data-z5r=bass]', 'aria-valuenow'))
    pg.focus('[data-z5r=bass]'); pg.keyboard.press('ArrowRight'); pg.keyboard.press('ArrowRight'); pg.wait_for_timeout(400)
    v1 = float(pg.get_attribute('[data-z5r=bass]', 'aria-valuenow'))
    check(abs(v1 - min(12, v0 + 1)) < 1e-6, 'Bass arrow keys move by 0.5 dB (%s -> %s)' % (v0, v1))
    # Save -> own preset + assignment
    pg.evaluate("document.querySelector('[data-z5=save]').click()"); pg.wait_for_timeout(1200)
    check(any(c[1] == '/dsp/presets' or c[1].startswith('/dsp/presets/') for c in calls), 'Save writes the speaker preset')
    check(any(c[1].startswith('/dsp/assignments/') for c in calls), 'Save assigns it to the output')
    check('EQ' in pg.inner_text('[data-z5=preset]'), 'preset label shows the saved "<speaker> EQ"')
    # Flat + Revert
    pg.evaluate("document.querySelector('[data-z5=flat]').click()"); pg.wait_for_timeout(300); pg.evaluate("document.querySelector('[data-z5=revert]').click()"); pg.wait_for_timeout(600)
    check(any(c[1] == '/dsp/revert' for c in calls), 'Revert drops the preview')
    # Timing: + nudges the delay and saves it live
    pg.evaluate("document.querySelector('[data-z5=tab][data-v=timing]').click()"); pg.wait_for_timeout(300)
    pg.evaluate("document.querySelector('[data-z5=dplus]').click()"); pg.wait_for_timeout(700)
    check(any('/latency' in c[1] for c in calls), 'delay + saves via /outputs/{id}/latency')
    # Output: channel Right then Both
    pg.evaluate("document.querySelector('[data-z5=tab][data-v=output]').click()"); pg.wait_for_timeout(300)
    pg.evaluate("document.querySelector('[data-z5=chan][data-v=right]').click()"); pg.wait_for_timeout(500); pg.evaluate("document.querySelector('[data-z5=chan][data-v=both]').click()"); pg.wait_for_timeout(500)
    check(sum(1 for c in calls if c[1].endswith('/channel')) == 2, 'channel writes /zones/{id}/channel')
    check(not errs, 'no page errors: ' + '; '.join(errs))
    # put the test speaker back to Flat so the shots stay stable
    b.close()
print('\n'.join('FAIL ' + f for f in fails) or 'zone5 UI: all checks passed')
sys.exit(1 if fails else 0)
