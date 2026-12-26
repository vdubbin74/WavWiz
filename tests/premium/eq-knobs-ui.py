# Dec 15 2026 (Trevor): per-speaker EQ = the analog knob EQ of the original WavWiz, with live level ticks, in the Premium speaker sheet.
# Desktop 1280 / 1920 and phone 390 (real touch). Checks: ten knobs replace the bar sliders; the Premium curve sits above the knobs and follows a drag live; a drag / double-click /
# arrow key / Flat / Revert change the gains the way the old sliders did (POST /dsp/preview is captured and answered locally, nothing reaches a speaker); the knob node survives the
# re-render that follows a change; "(edited)" + Revert / Save profile show up; the ticks react to a faked /ws/viz feed (loud band lit, silent band dark; all dark when nothing plays);
# knobs follow the theme accent; phone = two rows of five; no text selection; the rest of the sheet (Tone, Loudness, Parametric, Room) still lays out.
# Usage: python3 tests/premium/eq-knobs-ui.py <base-url> <cookie-jar> [shot-dir]
import sys, json
from playwright.sync_api import sync_playwright
base, jar = sys.argv[1], sys.argv[2]; shots = sys.argv[3] if len(sys.argv) > 3 else None
cookies = [{'name': p[5], 'value': p[6], 'domain': 'localhost', 'path': '/'} for p in (l.rstrip('\n').split('\t') for l in open(jar) if not l.startswith('# ')) if len(p) == 7]
UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
fails = []
def ok(c, m): (None if c else fails.append(m)); print(('PASS ' if c else 'FAIL ') + m)
# a fake /ws/viz: binary frames [1][1024 wave][4 extra][10 band bytes]; window.__vz.bands = array (audible) or null (silence: one [0] byte, as the server does)
FAKE = """
(()=>{ window.__vz = { bands: [255,200,60,0,0,0,0,0,0,0] }; const Real = window.WebSocket;
  class Fake extends EventTarget { constructor(url){ super(); this.url=url; this.readyState=0; this.binaryType='arraybuffer'; this.onopen=this.onmessage=this.onclose=this.onerror=null;
    setTimeout(()=>{ this.readyState=1; this.onopen&&this.onopen({}); this._t=setInterval(()=>{ if(this.readyState!==1) return; const b=window.__vz.bands; let d;
      if(b){ d=new Uint8Array(1040); d[0]=1; for(let i=0;i<1024;i++) d[1+i]=128+Math.round(60*Math.sin(i/9)); for(let i=0;i<10;i++) d[1029+i]=b[i]; } else { d=new Uint8Array(1); d[0]=0; }
      this.onmessage&&this.onmessage({data:d.buffer}); }, 33); }, 20); }
    send(){} close(){ this.readyState=3; clearInterval(this._t); this.onclose&&this.onclose({code:1000}); } }
  window.WebSocket = function(url, p){ return /\\/ws\\/viz/.test(String(url)) ? new Fake(url) : new Real(url, p); }; window.WebSocket.prototype = Real.prototype; Object.assign(window.WebSocket, { CONNECTING:0, OPEN:1, CLOSING:2, CLOSED:3 });
})();
"""
def run(pw, W, phone):
    tag = 'phone' if phone else str(W)
    b = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    kw = dict(viewport={'width': W, 'height': 844 if phone else 1000})
    if phone: kw.update(device_scale_factor=2, user_agent=UA, is_mobile=True, has_touch=True)
    ctx = b.new_context(**kw); ctx.add_cookies(cookies)
    pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e))); pg.set_default_timeout(8000)
    pg.add_init_script("try{localStorage.setItem('pm.tipSeen','1')}catch(e){}"); pg.add_init_script(FAKE)
    prev = []
    def stub(route):
        try: prev.append(json.loads(route.request.post_data or '{}'))
        except Exception: prev.append({})
        route.fulfill(status=200, content_type='application/json', body='{}')
    pg.route('**/api/v1/dsp/preview', stub); pg.route('**/api/v1/dsp/revert', lambda r: r.fulfill(status=200, content_type='application/json', body='{}'))
    cdp = ctx.new_cdp_session(pg) if phone else None
    pg.goto(base + '/'); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(1500)
    if phone:
        pg.locator('[data-act=openzone]').first.tap(); pg.wait_for_timeout(1300)
        bb = pg.locator('.spp > div').nth(1).bounding_box(); pg.touchscreen.tap(bb['x'] + 60, bb['y'] + bb['height'] / 2); pg.wait_for_timeout(2000)
    else:
        pg.locator('.room[data-act=openzone]').first.click(); pg.wait_for_timeout(1000)
        pg.locator('.sh .spp > div').nth(1).click(); pg.wait_for_timeout(2000)
    host = pg.locator('[data-z5k]').first; host.scroll_into_view_if_needed(); pg.wait_for_timeout(500)
    n = pg.locator('[data-z5k] .eqd').count()
    ok(n == 10, tag + ': ten analog knobs (%d)' % n)
    ok(pg.locator('.eqg [data-z5r^=band], .tr[data-z5r^=band]').count() == 0, tag + ': the old bar sliders are gone')
    ok(pg.locator('[data-z5k] .eqa-h').first.is_hidden() and pg.locator('[data-z5k] .eqa-resp').first.is_hidden(), tag + ': old header and small response graph of the widget are hidden')
    # curve above the knobs
    cb = pg.locator('.curve').first.bounding_box(); kb = host.bounding_box()
    ok(cb is not None and cb['y'] + cb['height'] <= kb['y'] + 2, tag + ': the Premium curve line sits above the knobs (curve bottom %.0f, knobs top %.0f)' % ((cb or {}).get('y', 0) + (cb or {}).get('height', 0), kb['y']))
    # layout: desktop one row of ten at 1280/1920, phone two rows of five
    ys = pg.locator('[data-z5k] .eqd').evaluate_all("els=>[...new Set(els.map(e=>Math.round(e.getBoundingClientRect().top)))]")
    ok(len(ys) == (2 if phone else 1), tag + ': %s (%d row(s))' % ('two rows of five (wrapped layout)' if phone else 'one row of ten', len(ys)))
    ok(pg.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), tag + ': no sideways overflow')
    # theme accent
    acc = pg.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--accent').trim().toLowerCase()")
    ptr = pg.locator('[data-z5k] .eqd-ptr').first.evaluate("e=>getComputedStyle(e).backgroundColor")
    def rgb(h): h = h.lstrip('#'); return 'rgb(%d, %d, %d)' % (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16))
    ok(ptr == rgb(acc), tag + ': pointers use the theme accent (%s vs %s)' % (ptr, acc))
    # LEDs: loud band lit, silent band dark; with no audio all rest dark
    def ring(i): return pg.evaluate("""(i)=>{const c=document.querySelectorAll('[data-z5k] .eqd-leds')[i]; if(!c||!c.width) return -1; const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data; let s=0; for(let k=3;k<d.length;k+=4){ if(d[k]>200) s++; } return s}""", i)
    pg.wait_for_timeout(900)
    on = pg.evaluate("document.querySelector('[data-z5k] .eqarea').classList.contains('eqr-on')")
    loud, quiet = ring(0), ring(9)
    ok(on and loud > quiet * 1.5 and loud > 0, tag + ': level ticks react to the music (band 31 Hz lit %d px, band 16k dark %d px)' % (loud, quiet))
    if shots: pg.locator('.sh .rc, .z5p, .zsheet').first.screenshot(path=shots + '/eq-knobs-%s.png' % tag) if False else None
    if shots: pg.screenshot(path=shots + '/eq-knobs-%s.png' % tag)
    pg.evaluate("window.__vz.bands = null"); pg.wait_for_timeout(1500)
    l2, q2 = ring(0), ring(9)
    ok(l2 >= 0 and l2 < loud * 0.5 and abs(l2 - q2) <= 20, tag + ': with nothing playing the ticks rest dark (%d / %d px)' % (l2, q2))
    pg.evaluate("window.__vz.bands = [255,200,60,0,0,0,0,0,0,0]")
    # gains: drag knob 3 up 40 px = +6 dB (0.15 dB / px), live curve + preview, node kept across the render that follows
    pg.evaluate("document.querySelector('[data-z5k] .eqarea').__keep = 1")
    d0 = pg.locator('.curve .z5cl').first.get_attribute('d'); prev.clear()
    k3 = pg.locator('[data-z5k] .eqd').nth(3); bx = k3.bounding_box(); cx, cy = bx['x'] + bx['width'] / 2, bx['y'] + 26
    if phone:
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': cx, 'y': cy}]})
        for s in range(1, 9): cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': cx, 'y': cy - 5 * s}]}); pg.wait_for_timeout(30)
        mid = pg.locator('.curve .z5cl').first.get_attribute('d'); y0 = pg.evaluate("window.scrollY + (document.querySelector('.z5p')||{scrollTop:0}).scrollTop")
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
    else:
        pg.mouse.move(cx, cy); pg.mouse.down()
        for s in range(1, 9): pg.mouse.move(cx, cy - 5 * s); pg.wait_for_timeout(30)
        mid = pg.locator('.curve .z5cl').first.get_attribute('d'); pg.mouse.up()
    pg.wait_for_timeout(500)
    v = pg.locator('[data-z5k] .eqd').nth(3).get_attribute('aria-valuenow')
    ok(float(v) == 6.0, tag + ': dragging a knob 40 px up gives +6 dB (%s)' % v)
    ok(mid != d0, tag + ': the curve line changed while the knob was still held')
    ok(prev and prev[-1].get('preset', {}).get('graphicDb', [0] * 10)[3] == 6.0, tag + ': /dsp/preview carries +6 dB on band 4 (%d previews)' % len(prev))
    ok(pg.evaluate("document.querySelector('[data-z5k] .eqarea').__keep === 1"), tag + ': the knob widget is the same node after the re-render (not rebuilt)')
    txt = pg.locator('.sh, .zsheet, .z5p').first.inner_text() if pg.locator('.sh, .zsheet, .z5p').count() else pg.inner_text('body')
    ok('(edited)' in txt and 'Revert' in txt, tag + ': "(edited)" and Revert appear after a change')
    ok(pg.evaluate("[...document.querySelectorAll('[data-z5k] .eqd')].filter(e=>e.getAttribute('aria-valuenow')!=='0'&&e.getAttribute('aria-valuenow')!==null).length") == 1, tag + ': only the dragged band moved')
    pg.wait_for_timeout(1300)   # the Now Playing clock ticks every second and once overwrote these readouts with the song time
    t3 = pg.locator('[data-z5k] .eqd-val').nth(3).inner_text()
    ok(t3 == '+6.0', tag + ': the dragged knob reads +6.0 dB, not the song clock (%r)' % t3)
    if phone:
        ok(abs((pg.evaluate("window.scrollY + (document.querySelector('.z5p')||{scrollTop:0}).scrollTop")) - y0) < 4, tag + ': the sheet did not scroll while the knob was dragged')
    # keyboard + double-click + Flat
    k5 = pg.locator('[data-z5k] .eqd').nth(5); k5.focus(); pg.keyboard.press('ArrowUp'); pg.keyboard.press('ArrowUp'); pg.wait_for_timeout(300)
    ok(float(pg.locator('[data-z5k] .eqd').nth(5).get_attribute('aria-valuenow')) == 1.0, tag + ': two ArrowUp = +1 dB')
    if not phone:
        pg.locator('[data-z5k] .eqd .eqd-knob').nth(3).dblclick(); pg.wait_for_timeout(300)
        ok(float(pg.locator('[data-z5k] .eqd').nth(3).get_attribute('aria-valuenow')) == 0.0, tag + ': double-click resets a knob to 0 dB')
    pg.locator('[data-z5=flat]').first.click(); pg.wait_for_timeout(700)
    vals = pg.locator('[data-z5k] .eqd').evaluate_all("els=>els.map(e=>e.getAttribute('aria-valuenow'))")
    ok(all(float(x) == 0.0 for x in vals), tag + ': Flat puts every knob back to 0 dB (%s)' % vals)
    ok(pg.locator('.curve .z5cl').first.get_attribute('d') == d0, tag + ': and the curve line is flat again')
    # a preset change via the model: set a band, Revert returns the saved values
    k2 = pg.locator('[data-z5k] .eqd').nth(2); k2.focus(); pg.keyboard.press('PageUp'); pg.wait_for_timeout(500)
    pg.locator('[data-z5=revert]').first.click(); pg.wait_for_timeout(900)
    ok(float(pg.locator('[data-z5k] .eqd').nth(2).get_attribute('aria-valuenow')) == 0.0, tag + ': Revert brings the knobs back')
    # no selection, rest of the sheet intact
    pg.mouse.move(5, 5) if not phone else None
    sel = pg.evaluate("String(getSelection())")
    ok(sel == '', tag + ': no text selected after all that (%r)' % sel[:20])
    ok(pg.locator('.r5 .rng .track, .r5 .rg3').count() > 0 and pg.evaluate("[...document.querySelectorAll('.r5 .cd, .r5 .card')].every(e=>e.scrollWidth <= e.clientWidth + 2)"), tag + ': Tone / Level / Loudness / Parametric cards still lay out inside their cards')
    ok(not errs, tag + ': no page errors %s' % errs[:2])
    b.close()
with sync_playwright() as pw:
    run(pw, 1280, False); run(pw, 1920, False); run(pw, 390, True)
print('ALL PASS' if not fails else 'FAILS: %s' % fails); sys.exit(1 if fails else 0)
