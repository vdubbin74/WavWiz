import sys, json; sys.path.insert(0,'/tmp/rv')
from common import *
fails=[]
def check(n, ok, info=''):
    print(('PASS ' if ok else 'FAIL ') + n + (' | ' + str(info) if info else ''))
    if not ok: fails.append(n)
with sync_playwright() as p:
    br=p.chromium.launch(executable_path='/usr/bin/google-chrome')
    for ph in (True, False):
        t='phone' if ph else 'desktop'
        for tab in ('radio','playlists','inputs'):
            g=phone(br) if ph else desktop(br)
            calls=[]
            g.on('request', lambda r: calls.append(r.url) if 'finder/search' in r.url else None)
            open(g,'#library'); g.locator('[data-lib="%s"]' % tab).first.click(); g.wait_for_timeout(1500)
            g.locator('input[data-search]').first.click(); g.keyboard.type('lofi', delay=50); g.wait_for_timeout(2500)
            g.keyboard.press('Enter'); g.wait_for_timeout(3500)
            st=g.evaluate("({tab:(document.querySelector('[data-lib].on')||{}).textContent, sr:document.querySelectorAll('.srq').length, val:(document.querySelector('input[data-search]')||{}).value, dir:document.querySelectorAll('#pmres .rr, .phrres .rr').length, names:[...document.querySelectorAll('#pmres .rr b, .phrres .rr b')].map(e=>e.textContent)})")
            check('%s %s: Enter stays on the %s tab (no Music results page)' % (t, tab, tab), st['tab'].lower().startswith(tab[:5]) and st['sr']==0, st)
            if tab=='radio':
                api=g.evaluate("async()=>{const r=await fetch('/api/v1/radio/finder/search?name=lofi&tag=&country=');return (await r.json()).map(x=>({name:x.name,stationuuid:x.stationuuid,url:x.url,url_resolved:x.url_resolved}))}")
                saved=g.evaluate("async()=>await (await fetch('/api/v1/radio')).json()")
                norm=lambda u: str(u or '').strip().rstrip('/').lower()
                urls={norm(u) for s in saved for u in (s.get('url'), s.get('url_resolved')) if norm(u)}
                uu={str(s['stationuuid']) for s in saved if s.get('stationuuid')}
                exp=[x['name'] for x in api if not ((x.get('stationuuid') and str(x['stationuuid']) in uu) or any(norm(x.get(k)) in urls for k in ('url','url_resolved') if norm(x.get(k))))]
                check('%s radio: directory results equal classic call minus saved stations (%d)' % (t, len(exp)), st['names']==exp, (st['names'][:6], exp[:6], len(st['names']), len(exp)))
                check('%s radio: same backend call as classic' % t, any('name=lofi&tag=&country=' in u for u in calls), calls[-2:])
            g.context.close()
    br.close()
print('RESULT', 'PASS' if not fails else 'FAIL')
