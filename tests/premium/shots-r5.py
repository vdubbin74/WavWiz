# WavWiz Premium r5 redraw screenshots (desktop 1600x1000 + iPhone 3x standalone). Local test server only.
# Usage: python3 tests/premium/shots-r5.py <base-url> <cookie-jar> <out-dir> [names...]
# 'aperr' shots fake one AirPlay speaker in the test data (Office speaker) with a failed session, by rewriting /zones and /airplay/health in the browser only.
import sys, os, json
from playwright.sync_api import sync_playwright
base, jar, out = sys.argv[1], sys.argv[2], sys.argv[3]; only = sys.argv[4:]
os.makedirs(out, exist_ok=True)
cookies = []
for line in open(jar):
    p = line.rstrip('\n').split('\t')
    if len(p) == 7 and not line.startswith('# '): cookies.append({'name': p[5], 'value': p[6], 'domain': 'localhost', 'path': '/'})
SEEN = "try{localStorage.setItem('pm.tipSeen','1')}catch(e){}"
ERR = 'Office speaker never answered the AirPlay timing clock (PTP), so it plays nothing. Windows Firewall is most likely blocking inbound UDP 319-320 to WavWiz Premium. Run the WavWiz Premium installer again (Repair), then press Test sound.'
def fake_airplay(pg):
    def zones(route):
        r = route.fetch(); d = r.json()
        for z in d:
            if z['name'] == 'Office speaker': z['playerId'] = 'airplay:office'; z['connected'] = True
        route.fulfill(response=r, body=json.dumps(d), headers={**r.headers, 'content-type': 'application/json'})
    def groups(route):
        r = route.fetch(); d = r.json()
        for g in d:
            if 4 not in g.get('deviceIds', []) and g['name'] == 'Living area': g['deviceIds'] = g['deviceIds'] + [4]
            if g['name'] == 'Living area': g['now'] = dict(g.get('now') or {}, state='playing', title='Glasswater', artist='Marlow Vane')
        route.fulfill(response=r, body=json.dumps(d), headers={**r.headers, 'content-type': 'application/json'})
    pg.route('**/api/v1/zones', zones); pg.route('**/api/v1/groups', groups)
    pg.route('**/api/v1/airplay/health', lambda route: route.fulfill(status=200, content_type='application/json', body=json.dumps([{'playerId': 'airplay:office', 'key': 'office', 'name': 'Office speaker', 'kind': 'AirPlay 2 (buffered AAC)', 'state': 'error', 'detail': ERR}])))
def fake_conn(pg):
    # every speaker online with an active output, and one PC with a mic (the test box has no real players)
    def zones(route):
        r = route.fetch(); d = r.json()
        for z in d:
            z['connected'] = True
            if not z.get('outputs'): z['outputs'] = [{'deviceId': 'dev%d' % z['id'], 'name': z['name'], 'active': True, 'latencyMs': 0}]
            elif not any(o.get('active') for o in z['outputs']): z['outputs'][0]['active'] = True
        route.fulfill(response=r, body=json.dumps(d), headers={**r.headers, 'content-type': 'application/json'})
    pg.route('**/api/v1/zones', zones)
    pg.route('**/api/v1/calibration/pc-mics', lambda route: route.fulfill(status=200, content_type='application/json', body=json.dumps({'pcs': [{'playerId': 'pc1', 'name': 'PCBOXV3D', 'mine': True, 'supportsMic': True, 'mics': [{'id': 'm1', 'name': 'USB measurement mic', 'label': 'USB measurement mic (UMIK-1)', 'kind': 'usb', 'bluetooth': False, 'isDefault': True}], 'selected': 'm1'}], 'bluetoothWarning': None})))
def fake_add(pg):
    devs = [{'id': 'sonos1', 'name': 'Sonos Era 100', 'kind': 'AirPlay 2', 'address': '192.168.1.44', 'added': False}, {'id': 'lg1', 'name': 'LG 43QNED70', 'kind': 'AirPlay', 'address': '192.168.1.61', 'added': False}]
    pg.route('**/api/v1/airplay/setup/devices', lambda route: route.fulfill(status=200, content_type='application/json', body=json.dumps({'running': True, 'devices': devs})))
INPUTS = {'available': True, 'limiter': True, 'inputs': [
  {'id': 'aux1', 'name': 'Record player', 'defaultName': 'Aux in', 'kind': 'aux', 'source': 'Living area PC · Aux in', 'pc': 'Living area PC', 'enabled': True, 'gainDb': 0, 'maxGainDb': 12, 'turntable': True, 'autoStart': True, 'playing': True, 'peakDb': -14},
  {'id': 'spdif1', 'name': 'S/PDIF in', 'defaultName': 'S/PDIF in', 'kind': 'spdif', 'source': 'Server PC · S/PDIF', 'pc': 'Server PC', 'enabled': True, 'gainDb': 0, 'maxGainDb': 12, 'playing': False},
  {'id': 'lb1', 'name': 'This PC · Speakers', 'defaultName': 'This PC · Speakers', 'kind': 'loopback', 'source': 'PCBOXV3D · the PC’s own sound', 'pc': 'PCBOXV3D', 'enabled': True, 'gainDb': 0, 'maxGainDb': 6, 'playing': False, 'localMode': 'sync', 'syncSpeakers': 'o1', 'spareOutput': 'o2', 'outputs': [{'id': 'o1', 'name': 'Desk speakers'}, {'id': 'o2', 'name': 'HDMI (LG TV)'}]},
  {'id': 'mic1', 'name': 'Microphone', 'defaultName': 'Microphone', 'kind': 'mic', 'source': 'Office PC · as a live source', 'pc': 'Office PC', 'enabled': True, 'gainDb': 0, 'maxGainDb': 24, 'liveSource': True, 'playing': False},
  {'id': 'mic2', 'name': 'HyperX SoloCast', 'defaultName': 'HyperX SoloCast', 'kind': 'mic', 'source': 'PCBOXV2 · USB mic', 'pc': 'PCBOXV2', 'enabled': False, 'gainDb': 0, 'maxGainDb': 24, 'playing': False}]}
def fake_inputs(pg):
    pg.route('**/api/v1/inputs', lambda route: route.fulfill(status=200, content_type='application/json', body=json.dumps(INPUTS)) if route.request.method == 'GET' else route.continue_())
OPEN = "document.querySelector('[data-act=\"openzone\"]').click()"
def z5(sel): return "document.querySelector('" + sel + "').click()"
DESK = [
  ('zone-sound', [OPEN], None), ('zone-room-filters', [OPEN, 'SCROLL'], None), ('zone-timing', [OPEN, z5('[data-z5=tab][data-v=timing]')], None),
  ('zone-output', [OPEN, z5('[data-z5=tab][data-v=output]')], None), ('zone-output-rename', [OPEN, z5('[data-z5=tab][data-v=output]'), z5('[data-z5=rename]')], None),
  ('zone-preset-menu', [OPEN, z5('[data-z5=preset]')], None),
  ('zones-no-audio', ['GO:#zones'], 'aperr'), ('zone-no-audio', [OPEN], 'aperr'),
  ('calibrate', [OPEN, z5('[data-z5=tab][data-v=timing]'), z5('[data-z5=cal]')], 'conn'), ('cal-phone', [OPEN, z5('[data-z5=tab][data-v=timing]'), z5('[data-z5=calphone]')], 'conn'),
  ('add-speaker', ['GO:#settings', "document.querySelector('[data-setg=zones]').click()", "document.querySelector('.btn[data-what=addspk]').click()", 'WAIT'], 'add'),
  ('settings-sound', ['GO:#settings', "document.querySelector('[data-setg=sound]').click()", "document.querySelector('[data-act=adv][data-v=\"1\"]').click()", 'WAIT'], None),
  ('settings-zones-advanced', ['GO:#settings', "document.querySelector('[data-setg=zones]').click()", "document.querySelector('[data-act=adv][data-v=\"1\"]').click()", 'WAIT'], 'aperr'),
  ('input-settings', ['GO:#library', "document.querySelector('[data-lib=inputs]').click()", "document.querySelectorAll('[data-act=inset]')[2].click()"], 'inputs'),
  ('input-turn-on', ['GO:#library', "document.querySelector('[data-lib=inputs]').click()", "document.querySelector('[data-act=inturnon]').click()"], 'inputs'),
  ('settings-backup', ['GO:#settings', "document.querySelector('[data-setg=pc]').click()", "document.querySelector('[data-pc5=tab][data-v=backup]').click()", 'WAIT', "document.querySelector('[data-bk5=now]').click()", 'WAIT', 'WAIT'], None),
  ('settings-restore-backup', ['GO:#settings', "document.querySelector('[data-setg=pc]').click()", "document.querySelector('[data-pc5=tab][data-v=backup]').click()", 'WAIT', "document.querySelector('[data-bk5=now]').click()", 'WAIT', 'WAIT', "document.querySelector('[data-bk5=restore]').click()", 'WAIT'], None),
  ('settings-about', ['GO:#settings', "document.querySelector('[data-setg=pc]').click()", "document.querySelector('[data-pc5=tab][data-v=about]').click()", 'WAIT'], None),
  ('settings-diagnostics', ['GO:#settings', "document.querySelector('[data-setg=pc]').click()", "document.querySelector('[data-pc5=tab][data-v=diag]').click()", 'WAIT'], None),
  ('settings-music', ['GO:#settings', "document.querySelector('[data-setg=music]').click()", 'WAIT'], None),
  ('settings-music-advanced', ['GO:#settings', "document.querySelector('[data-setg=music]').click()", "document.querySelector('[data-m5=tab][data-v=art]').click()", 'WAIT'], None),
  ('settings-appearance', ['GO:#settings', "document.querySelector('[data-setg=look]').click()", 'WAIT'], None),
  ('settings-appearance-advanced', ['GO:#settings', "document.querySelector('[data-setg=look]').click()", "document.querySelector('[data-act=adv][data-v=\"1\"]').click()", 'WAIT'], None),
  ('settings-sharing', ['GO:#settings', "document.querySelector('[data-setg=share]').click()", "document.querySelector('[data-act=adv][data-v=\"1\"]').click()", 'WAIT', 'WAIT'], None),
  ('cal-ear', [OPEN, z5('[data-z5=tab][data-v=timing]'), z5('[data-z5=calear]')], 'conn'), ('cal-defaults', [OPEN, z5('[data-z5=tab][data-v=timing]'), z5('[data-z5=defaults]')], 'conn'),
]
PHONE = [
  ('zone-sheet', [OPEN], None), ('eq', [OPEN, z5('[data-z5=sub][data-v=eq]')], None), ('room-filters', [OPEN, z5('[data-z5=sub][data-v=filters]')], None),
  ('timing', [OPEN, z5('[data-z5=sub][data-v=timing]')], None), ('output', [OPEN, z5('[data-z5=sub][data-v=output]')], None),
  ('zones-no-audio', ['GO:#zones'], 'aperr'),
  ('settings-sound', ['GO:#settings', "document.querySelector('[data-act=psub][data-v=sound]').click()", 'WAIT'], None),
  ('settings-zones-advanced', ['GO:#zones', "document.querySelector('[data-act=psub][data-v=zonesadv]').click()", 'WAIT'], 'aperr'),
  ('settings-about', ['GO:#settings', "document.querySelector('[data-act=psub][data-v=pc]').click()", 'WAIT'], None),
  ('settings-backup', ['GO:#settings', "document.querySelector('[data-act=psub][data-v=pc]').click()", "document.querySelector('[data-pc5=tab][data-v=backup]').click()", 'WAIT', 'WAIT'], None),
  ('restore-backup', ['GO:#settings', "document.querySelector('[data-act=psub][data-v=pc]').click()", "document.querySelector('[data-pc5=tab][data-v=backup]').click()", 'WAIT', 'WAIT', "document.querySelector('[data-bk5=restore]').click()", 'WAIT'], None),
  ('settings-diagnostics', ['GO:#settings', "document.querySelector('[data-act=psub][data-v=pc]').click()", "document.querySelector('[data-pc5=tab][data-v=diag]').click()", 'WAIT'], None),
  ('settings-music', ['GO:#settings', "document.querySelector('[data-act=psub][data-v=music]').click()", 'WAIT'], None),
  ('settings-appearance', ['GO:#settings', "document.querySelector('[data-act=psub][data-v=look]').click()", 'WAIT'], None),
  ('settings-sharing', ['GO:#settings', "document.querySelector('[data-act=psub][data-v=share]').click()", 'WAIT', 'WAIT'], None),
  ('add-speaker', ['GO:#zones', "document.querySelector('[data-what=addspk]').click()", 'WAIT'], 'add'),
  ('calibrate', [OPEN, z5('[data-z5=sub][data-v=timing]'), z5('[data-z5=cal]')], 'conn'),
]
errs = []
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    def run(ctx, items, prefix):
        ctx.add_cookies([dict(c, domain='localhost') for c in cookies])
        for name, steps, mode in items:
            if only and name not in only: continue
            pg = ctx.new_page(); pg.add_init_script(SEEN)
            pg.on('pageerror', lambda e, n=name: errs.append(prefix + n + ': ' + str(e)))
            pg.on('console', lambda m, n=name: m.type == 'error' and 'Failed to load resource' not in m.text and errs.append(prefix + n + ' console: ' + m.text))
            if mode == 'aperr': fake_airplay(pg)
            if mode == 'conn': fake_conn(pg)
            if mode == 'add': fake_add(pg)
            if mode == 'inputs': fake_inputs(pg)
            h = next((s[3:] for s in steps if s.startswith('GO:')), '#home')
            pg.goto(base + '/' + h); pg.wait_for_selector('html.pm', timeout=15000); pg.wait_for_timeout(1500)
            for s in steps:
                if s.startswith('GO:'): continue
                if s == 'WAIT': pg.wait_for_timeout(3500); continue
                if s == 'SCROLL': pg.evaluate("()=>{const r=document.querySelector('.rc.r5');const h=[...r.querySelectorAll('h4')].find(x=>/Parametric/.test(x.textContent));r.scrollTo(0,h.closest('.rg2').offsetTop-70)}")
                else:
                    try: pg.evaluate(s)
                    except Exception as e: errs.append(prefix + name + ' step: ' + str(e)[:160])
                pg.wait_for_timeout(900)
            pg.screenshot(path='%s/%s%s.png' % (out, prefix, name)); pg.close()
    run(b.new_context(viewport={'width': 1600, 'height': 1000}, device_scale_factor=1), DESK, 'd1600-')
    iphone = dict(pw.devices['iPhone 15 Pro']); iphone['viewport'] = {'width': 393, 'height': 852}; iphone['device_scale_factor'] = 3
    ctx = b.new_context(**iphone)
    ctx.add_init_script("Object.defineProperty(navigator,'standalone',{get:()=>true});const _mm=window.matchMedia;window.matchMedia=q=>/display-mode: *standalone/.test(q)?{matches:true,media:q,addListener(){},removeListener(){},addEventListener(){},removeEventListener(){}}:_mm.call(window,q)")
    run(ctx, PHONE, 'phone-')
    b.close()
print('\n'.join(errs) or 'no page errors')
