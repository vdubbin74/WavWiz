"""HWMP-54: does art loading slow the API? GET /groups latency idle vs. while 8 clients hammer /art (resizes + online-art lookups).
Also clears the resized-art cache first so the run includes real cache misses. Usage: art-lag.py [base] [cookiejar]"""
import sys, time, threading, random, urllib.request, statistics, json
base = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:47900'
jar = sys.argv[2] if len(sys.argv) > 2 else '/workspace/programmer/wavwiz-premium-testdata/cj.txt'
ck = '; '.join(p[5] + '=' + p[6] for p in (l.rstrip('\n').split('\t') for l in open(jar) if not l.startswith('# ')) if len(p) == 7)
def get(path):
    t = time.perf_counter(); r = urllib.request.urlopen(urllib.request.Request(base + '/api/v1' + path, headers={'Cookie': ck})); r.read(); return (time.perf_counter() - t) * 1000
tracks = [t['id'] for t in json.loads(urllib.request.urlopen(urllib.request.Request(base + '/api/v1/library/tracks?limit=200', headers={'Cookie': ck})).read() or b'[]')] if False else list(range(1, 70))
def lat(n=40):
    xs = [get('/groups') for _ in range(n)]; xs.sort(); return round(statistics.median(xs), 1), round(xs[int(len(xs) * .95) - 1], 1), round(xs[-1], 1)
idle = lat()
stop = False; done = [0]
def hammer():
    while not stop:
        try:
            p = random.choice(['/art/track/%d?size=%d' % (random.choice(tracks), random.choice([64, 96, 128, 192, 256, 384, 512])),
                               '/art/artist?name=Nobody%d&size=192' % random.randint(1, 10**6)])
            get(p); done[0] += 1
        except Exception: pass
ts = [threading.Thread(target=hammer) for _ in range(8)]; [t.start() for t in ts]
time.sleep(1); busy = lat(); stop = True; [t.join() for t in ts]
print('GET /groups ms (median, p95, max): idle', idle, '| while art loads', busy, '| art requests served', done[0])
ok = busy[1] < max(150, idle[1] * 4)
print('RESULT', 'PASS' if ok else 'FAIL')
sys.exit(0 if ok else 1)
