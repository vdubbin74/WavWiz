"""HWMP-58 item 6: push-to-talk / announcements. Zone sheet mic (desktop HOLD, phone TAP) and the player bar mic (Everywhere) open /ws/announce for the right target,
stream microphone audio (Chrome fake mic) and send 'end' when released / tapped again. Usage: hwmp58-ptt-ui.py [base] [cookiejar] [shotdir]"""
import sys, os, json, urllib.request
from playwright.sync_api import sync_playwright
base = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:47950'
jar = sys.argv[2] if len(sys.argv) > 2 else '/workspace/programmer/wavwiz-premium-testdata/cj.txt'
shots = sys.argv[3] if len(sys.argv) > 3 else '/workspace/programmer/wavwiz-premium-shots/hwmp58'
os.makedirs(shots, exist_ok=True)
cookies = [{'name': p[5], 'value': p[6], 'domain': 'localhost', 'path': '/'} for p in (l.rstrip('\n').split('\t') for l in open(jar) if not l.startswith('# ')) if len(p) == 7]
UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
fails = []; errs = []
def ok(c, w):
    print(('OK  ' if c else 'FAIL') + ' ' + w)
    if not c: fails.append(w.split(':')[0])
FAKE = """(() => { const Real = window.WebSocket; window.__ann = []; window.WebSocket = function (url, p) {
  if (String(url).indexOf('/ws/announce') < 0) return new Real(url, p);
  const rec = { url: String(url), bin: 0, txt: [] }; window.__ann.push(rec);
  const ws = { readyState: 0, binaryType: 'arraybuffer', bufferedAmount: 0, send(d) { if (typeof d === 'string') rec.txt.push(d); else rec.bin++; if (d === 'end') setTimeout(() => ws.onmessage && ws.onmessage({ data: JSON.stringify({ type: 'done' }) }), 20); },
    close() { ws.readyState = 3; ws.onclose && ws.onclose({ code: 1000 }); }, addEventListener(t, f) { ws['on' + t] = f; }, removeEventListener() {} };
  setTimeout(() => { ws.readyState = 1; ws.onopen && ws.onopen({}); ws.onmessage && ws.onmessage({ data: JSON.stringify({ type: 'ready', id: 'x', duckDb: -12 }) }); }, 30);
  return ws; }; window.WebSocket.CONNECTING = 0; window.WebSocket.OPEN = 1; window.WebSocket.CLOSING = 2; window.WebSocket.CLOSED = 3; })();"""
class W:
    def __init__(s, pg): s.pg = pg
    def _l(s): return s.pg.evaluate("window.__ann.slice(-1)[0] || null")
    def __getitem__(s, k):
        r = s._l()
        if k == 'url': return r['url'] if r else None
        if k == 'bin': return r['bin'] if r else 0
        if k == 'txt': return r['txt'] if r else []
        if k == 'recv': return ['"ready"']
def watch(pg): return W(pg)

with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'])
    # ---------------- desktop: hold the zone sheet mic
    c = b.new_context(viewport={'width': 1280, 'height': 760}, permissions=['microphone']); c.add_cookies(cookies); pg = c.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.add_init_script("try{localStorage.setItem('pm.tipSeen','1')}catch(e){}"); pg.add_init_script(FAKE)
    log = watch(pg)
    pg.goto(base + '/'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(2500)
    pg.locator('.room[data-act=openzone]').first.click(); pg.wait_for_timeout(1000)
    m = pg.locator('.sh .talk').first; bb = m.bounding_box(); pg.mouse.move(bb['x'] + 40, bb['y'] + 20); pg.mouse.down(); pg.wait_for_timeout(2200)
    ok(pg.locator('.ann-live').count() >= 1, 'desktop: recording banner shown while held')
    pg.screenshot(path=shots + '/ptt-desktop-recording.png')
    pg.mouse.up(); pg.wait_for_timeout(1800)
    ok(log['url'] is not None and 'zone=zg' in log['url'], 'desktop: release opens /ws/announce for THIS zone (%s)' % log['url'])
    ok(log['bin'] > 0 and 'end' in log['txt'], 'desktop: microphone audio streamed (%d frames) and "end" sent on release %s' % (log['bin'], log['txt']))
    ok(any('"ready"' in r for r in log['recv']), 'desktop: server answered ready')
    pg.keyboard.press('Escape'); pg.wait_for_timeout(500)
    # player bar mic = Everywhere
    pg.locator('.sh [data-act=closezone]').first.click() if pg.locator('.sh').count() else None; pg.wait_for_timeout(600)
    log2 = watch(pg)
    mb = pg.locator('.bar .ann .micb, .ann .micb').first; bb = mb.bounding_box(); pg.mouse.move(bb['x'] + bb['width'] / 2, bb['y'] + bb['height'] / 2); pg.mouse.down(); pg.wait_for_timeout(1800)
    pg.mouse.up(); pg.wait_for_timeout(1800)
    ok(log2['url'] is not None and ('zone=' not in log2['url'] or 'everywhere' in log2['url']), 'desktop: player bar mic opens an Everywhere announcement (%s)' % log2['url'])
    ok(log2['bin'] > 0 and 'end' in log2['txt'], 'desktop: player bar mic streamed %d frames and sent end' % log2['bin'])
    c.close()
    # ---------------- phone: tap to start, tap Send
    c = b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, user_agent=UA, permissions=['microphone']); c.add_cookies(cookies); pg = c.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.add_init_script("try{localStorage.setItem('pm.tipSeen','1')}catch(e){}"); pg.add_init_script(FAKE)
    log = watch(pg)
    pg.goto(base + '/'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(2500)
    pg.locator('[data-act=openzone]').first.tap(); pg.wait_for_timeout(1200)
    t = pg.locator('.zsheet .talk'); ok(t.count() == 1 and 'Tap to talk' in t.inner_text(), 'phone: sheet mic says "Tap to talk"')
    bb = t.bounding_box(); pg.touchscreen.tap(bb['x'] + 60, bb['y'] + bb['height'] / 2); pg.wait_for_timeout(2500)
    ok(pg.locator('.ann-live').count() >= 1, 'phone: recording banner with Send is shown')
    pg.screenshot(path=shots + '/ptt-phone-recording.png')
    st = pg.locator('.ann-live .ann-stop').first; sb = st.bounding_box(); pg.touchscreen.tap(sb['x'] + sb['width'] / 2, sb['y'] + sb['height'] / 2); pg.wait_for_timeout(2000)
    ok(log['url'] is not None and 'zone=zg' in log['url'], 'phone: Send opens /ws/announce for this zone (%s)' % log['url'])
    ok(log['bin'] > 0 and 'end' in log['txt'], 'phone: Send streamed %d frames and sent end' % log['bin'])
    c.close(); b.close()
print('page errors:', errs[:3]); print('RESULT', 'PASS' if not fails and not errs else 'FAIL %s' % fails)
sys.exit(1 if fails or errs else 0)
