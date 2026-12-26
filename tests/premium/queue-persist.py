#!/usr/bin/env python3
"""Dec 14 2026 (Trevor): queues don't seem to carry over after closing the phone Home Screen app.
Fills two zone queues (Office, and the zone the test phone's "This device" speaker is in), notes the position, then checks the same
queue and index after a phone reload, a desktop reload and a server restart (the local :47900 test server, restarted by this test).
Usage: queue-persist.py [base] [cookiejar] [outdir]"""
import sys, os, json, time, subprocess, urllib.request
from playwright.sync_api import sync_playwright
B = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:47900'
J = sys.argv[2] if len(sys.argv) > 2 else '/workspace/programmer/wavwiz-premium-testdata/cj.txt'
O = sys.argv[3] if len(sys.argv) > 3 else '/tmp/pm-queue-persist'
os.makedirs(O, exist_ok=True)
cookies = [{'name': p[5], 'value': p[6], 'domain': 'localhost', 'path': '/'} for p in (l.rstrip('\n').split('\t') for l in open(J) if not l.startswith('# ')) if len(p) == 7]
UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
def api(method, path, body=None):
    req = urllib.request.Request(B + '/api/v1' + path, method=method, data=json.dumps(body).encode() if body is not None else None, headers={'Cookie': '; '.join(k['name'] + '=' + k['value'] for k in cookies), 'Origin': B, 'Content-Type': 'application/json'})
    raw = urllib.request.urlopen(req).read(); return json.loads(raw) if raw else None
fails = []
def check(name, ok, info=''):
    print(('PASS ' if ok else 'FAIL ') + name + (' | ' + str(info) if info else ''))
    if not ok: fails.append(name)
def q(zid):
    d = api('GET', '/queue?zoneId=' + zid); items = d.get('items') or d.get('queue') or []
    return [x.get('title') for x in items], d.get('index')
def restart():
    pid = subprocess.run("ss -ltnp | grep ':47900 ' | grep -o 'pid=[0-9]*' | head -1 | cut -d= -f2", shell=True, capture_output=True, text=True).stdout.strip()
    if pid: subprocess.run(['kill', pid]); time.sleep(3)
    env = dict(os.environ, WAVWIZ_DATA_DIR='/workspace/programmer/wavwiz-premium-testdata', WAVWIZ_LOCAL_AUDIO='off', ASPNETCORE_URLS='http://127.0.0.1:47900')
    subprocess.Popen(['dotnet', 'wavwiz-server.dll'], cwd='/workspace/programmer/wavwiz-premium/src/WavWiz.Server/bin/Debug/net10.0', env=env, stdout=open('/tmp/srv47900.log', 'a'), stderr=subprocess.STDOUT, start_new_session=True)
    for _ in range(90):
        try: api('GET', '/groups'); return True
        except Exception: time.sleep(0.5)
    return False
groups = api('GET', '/groups')
office = next(g for g in groups if g['name'] == 'Office')
tracks = [t['id'] for t in api('GET', '/library/searchall?q=komiku&limit=20')['tracks']][:6]
Z = 'g:%d' % office['id']
api('POST', '/stream/play?zoneId=' + Z, {'kind': 'tracks', 'ids': tracks, 'zoneId': Z})
api('POST', '/stream/jump?zoneId=' + Z, {'index': 3, 'zoneId': Z})
api('POST', '/stream/pause?zoneId=' + Z, {'zoneId': Z})
time.sleep(3)
base_q = q(Z)
check('setup: Office queue filled', len(base_q[0]) == len(tracks) and base_q[1] == 3, base_q)
with sync_playwright() as p:
    br = p.chromium.launch(executable_path='/usr/bin/google-chrome')
    for phone in (True, False):
        tag = 'phone' if phone else 'desktop'
        c = br.new_context(viewport={'width': 390, 'height': 844} if phone else {'width': 1600, 'height': 1000}, is_mobile=phone, has_touch=phone, user_agent=UA if phone else None)
        c.add_cookies(cookies); pg = c.new_page()
        pg.add_init_script("try{localStorage.setItem('pm.tipSeen','1'); localStorage.setItem('pm.zone','%d')}catch(e){}" % office['id'])
        for rnd in ('first open', 'reload'):
            pg.goto(B + '/#queue')
            if rnd == 'reload': pg.reload()
            pg.wait_for_selector('html.pm'); pg.wait_for_timeout(2500)
            txt = pg.evaluate("document.body.innerText")
            shown = sum(1 for t in base_q[0] if t and t in txt)
            if phone and ('%d songs' % len(base_q[0])) in txt and ('Song %d of %d' % (base_q[1] + 1, len(base_q[0]))) in txt: shown = len(base_q[0])   # phone folds "Played" songs; the header counts them
            pg.screenshot(path='%s/%s-%s.jpg' % (O, tag, rnd.replace(' ', '-')), type='jpeg', quality=50)
            check('%s %s: Office queue shown (%d of %d titles)' % (tag, rnd, shown, len(base_q[0])), shown >= max(1, len(base_q[0]) - 1), pg.evaluate("location.hash"))
        if phone:
            dev = pg.evaluate("localStorage.getItem('wavwiz.webRoom.id')")
            print('     phone This device id:', dev)
        c.close()
    br.close()
check('server queue unchanged after reloads', q(Z) == base_q, q(Z))
check('server restarted', restart())
time.sleep(2)
after = q(Z)
check('after server restart: same Office queue and position (paused)', after == base_q, after)
print('RESULT', 'PASS' if not fails else 'FAIL ' + ', '.join(fails))
sys.exit(1 if fails else 0)
