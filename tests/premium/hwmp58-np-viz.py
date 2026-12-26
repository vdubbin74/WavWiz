"""HWMP-58 item 7: Now Playing. Slim pill (Cover | Visualizer [+ style]), live ring canvas around the cover (moves with a mocked /ws/viz feed), the classic visualizer
in Visualizer mode with the style picker, mode survives a poll. Usage: hwmp58-np-viz.py [base] [cookiejar] [shotdir]"""
import sys, os, json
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
# a fake /ws/viz feed (the test server has no real audio): a moving waveform, type byte 1 + 1024 samples + 4 level bytes, ~30 per second
FAKE = """(() => { const Real = window.WebSocket; window.__vizFrames = 0; window.WebSocket = function (url, p) {
  if (String(url).indexOf('/ws/viz') < 0) return new Real(url, p);
  const ws = { readyState: 0, binaryType: 'arraybuffer', send() {}, close() { ws.readyState = 3; clearInterval(t); ws.onclose && ws.onclose({ code: 1000 }); }, addEventListener(t, f) { ws['on' + t] = f; }, removeEventListener() {} };
  let ph = 0; const t = setInterval(() => { if (ws.readyState !== 1) return; const u = new Uint8Array(1029); u[0] = 1; ph += 0.4;
    for (let i = 0; i < 1024; i++) u[1 + i] = 128 + 100 * Math.sin(i * 0.05 + ph) * Math.sin(i * 0.007 + ph * 0.3) + 20 * Math.sin(i * 0.4);
    window.__vizFrames++; ws.onmessage && ws.onmessage({ data: u.buffer }); }, 33);
  setTimeout(() => { ws.readyState = 1; ws.onopen && ws.onopen({}); }, 30); return ws; };
  window.WebSocket.CONNECTING = 0; window.WebSocket.OPEN = 1; window.WebSocket.CLOSING = 2; window.WebSocket.CLOSED = 3; })();"""
INK = "()=>{const c=document.querySelector('canvas.pmring'); if(!c||!c.width) return null; const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data; let n=0,h=0; for(let i=3;i<d.length;i+=4){ if(d[i]>40) n++ } return n}"
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader'])
    for tag, phone in (('desktop', False), ('phone', True)):
        c = (b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, user_agent=UA) if phone else b.new_context(viewport={'width': 1600, 'height': 900})); c.add_cookies(cookies); pg = c.new_page()
        pg.on('pageerror', lambda e: errs.append(str(e))); pg.add_init_script("try{localStorage.setItem('pm.tipSeen','1');localStorage.removeItem('pm.npMode')}catch(e){}"); pg.add_init_script(FAKE)
        pg.goto(base + '/#np'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(3000)
        ok(pg.locator('.npill').count() == 1, '%s: slim pill present' % tag)
        bb = pg.locator('.npill').bounding_box(); ok(bb and bb['height'] <= 40, '%s: pill is slim (%spx tall)' % (tag, bb and round(bb['height'])))
        ok(pg.locator('.npill span.on').inner_text() == 'Cover', '%s: Cover is the default' % tag)
        n1 = pg.evaluate(INK); pg.wait_for_timeout(700); a = pg.evaluate("document.querySelector('canvas.pmring').toDataURL().length"); pg.wait_for_timeout(500); bq = pg.evaluate("document.querySelector('canvas.pmring').toDataURL().length")
        ok(n1 and n1 > 200, '%s: live ring is drawn (%s opaque px)' % (tag, n1))
        ok(a != bq, '%s: ring changes frame to frame with the feed (%s vs %s)' % (tag, a, bq))
        ok(pg.evaluate("window.__vizFrames") > 10, '%s: the page reads /ws/viz (%s frames)' % (tag, pg.evaluate("window.__vizFrames")))
        pg.screenshot(path=shots + '/np-ring-%s.png' % tag)
        el = pg.locator('canvas.pmring'); pg.wait_for_timeout(2500)
        ok(pg.evaluate("document.querySelector('canvas.pmring')") is not None and pg.evaluate("document.querySelector('canvas.pmring').isConnected"), '%s: ring canvas survives polls' % tag)
        # Visualizer mode
        (pg.locator('.npill span[data-v=viz]').tap() if phone else pg.locator('.npill span[data-v=viz]').click()); pg.wait_for_timeout(2500)
        ok(pg.locator('.cov.vizc canvas').count() == 1, '%s: Visualizer mode mounts the classic visualizer canvas' % tag)
        ok(pg.locator('canvas.pmring').count() == 0, '%s: the ring is gone in Visualizer mode' % tag)
        sty = pg.locator('.npill .sty'); ok(sty.count() == 1, '%s: style picker shows in Visualizer mode (%s)' % (tag, sty.inner_text() if sty.count() else ''))
        cv = pg.evaluate("(()=>{const c=document.querySelector('.cov.vizc canvas'); return [c.width,c.height]})()"); ok(cv[0] > 100, '%s: visualizer canvas sized %s' % (tag, cv))
        pg.screenshot(path=shots + '/np-viz-%s.png' % tag)
        (sty.tap() if phone else sty.click()); pg.wait_for_timeout(500)
        items = pg.locator('.pm-pop [data-i]'); ok(items.count() == 8, '%s: picker lists the eight looks (%d)' % (tag, items.count()))
        pr = pg.evaluate("(()=>{const p=document.querySelector('.pm-pop').getBoundingClientRect(), t=document.querySelector('.npill .sty').getBoundingClientRect(); return [p.top,p.left,p.bottom,t.top,t.bottom,t.left]})()")
        ok(abs(pr[1] - pr[5]) < 260 and (abs(pr[0] - pr[4]) < 40 or abs(pr[2] - pr[3]) < 60), '%s: picker opens at the trigger' % tag)
        pg.screenshot(path=shots + '/np-viz-picker-%s.png' % tag)
        (items.nth(2).tap() if phone else items.nth(2).click()); pg.wait_for_timeout(1500)
        ok('Ring' in pg.locator('.npill .sty').inner_text(), '%s: picking a style updates the pill (%s)' % (tag, pg.locator('.npill .sty').inner_text()))
        ok(pg.evaluate("JSON.parse(localStorage.getItem('wavwiz.viz.v1')||'{}').engine") == 'wavwiz', '%s: the pick is saved (wavwiz.viz.v1)' % tag)
        # survives polls + back to cover
        pg.wait_for_timeout(3000); ok(pg.locator('.cov.vizc canvas').count() == 1 and pg.locator('.npill span.on').inner_text() == 'Visualizer', '%s: Visualizer mode survives polls' % tag)
        (pg.locator('.npill span[data-v=cover]').tap() if phone else pg.locator('.npill span[data-v=cover]').click()); pg.wait_for_timeout(1500)
        ok(pg.locator('canvas.pmring').count() == 1 and pg.locator('.cov.vizc').count() == 0, '%s: Cover brings the art and ring back' % tag)
        c.close()
    b.close()
print('page errors:', errs[:3]); print('RESULT', 'PASS' if not fails and not errs else 'FAIL %s' % fails)
sys.exit(1 if fails or errs else 0)
