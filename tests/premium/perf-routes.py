"""Dec 13 2026 HWMP-54: per route, 10 s idle (CPU, DOM rebuilds, renders, long tasks), hover/scroll frame times, nav long tasks.
Usage: perf-routes.py [now|old]  (old = the 9f03891 front end from /tmp/oldpm, via request routing)"""
import sys
from playwright.sync_api import sync_playwright
tag=sys.argv[1] if len(sys.argv)>1 else 'now'
base='http://localhost:47900'; jar='/workspace/programmer/wavwiz-premium-testdata/cj.txt'
cookies=[{'name':p[5],'value':p[6],'domain':'localhost','path':'/'} for p in (l.rstrip('\n').split('\t') for l in open(jar) if not l.startswith('# ')) if len(p)==7]
INIT="""(()=>{window.__lt=[];window.__fr=[];window.__rebuilds=0;
addEventListener('DOMContentLoaded',()=>{});
const start=()=>{try{new PerformanceObserver(l=>l.getEntries().forEach(e=>window.__lt.push(Math.round(e.duration)))).observe({type:'longtask'});}catch(e){}
 let last=performance.now(); const f=t=>{window.__fr.push(t-last);last=t;requestAnimationFrame(f)}; requestAnimationFrame(f);
 const root=document.getElementById('app')||document.body.firstElementChild;
 new MutationObserver(ms=>{ if(ms.some(m=>m.type==='childList' && [...m.removedNodes].some(n=>n.nodeType===1))) window.__rebuilds++; }).observe(document.body,{childList:true,subtree:true});
};
if(document.readyState==='loading') addEventListener('DOMContentLoaded',start); else start();})()"""
def stats(pg):
    return pg.evaluate("""()=>{const f=window.__fr.slice(3).sort((a,b)=>a-b);return {lt:window.__lt, p95:Math.round(f[Math.floor(f.length*.95)]||0), max:Math.round(f[f.length-1]||0), over33:f.filter(x=>x>33).length, rebuilds:window.__rebuilds, renders:window.__pmRenders}}""")
def reset(pg): pg.evaluate("window.__lt=[];window.__fr=[];window.__rebuilds=0")
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
    c=b.new_context(viewport={'width':1280,'height':720}); c.add_cookies(cookies); pg=c.new_page()
    cdp=c.new_cdp_session(pg); cdp.send('Performance.enable')
    pg.add_init_script("try{localStorage.setItem('pm.tipSeen','1')}catch(e){}"); pg.add_init_script(INIT)
    if tag=='old':
        import os, mimetypes
        OLD='/tmp/oldpm/src/WavWiz.Server/wwwroot/premium/'
        def serve(r):
            f=OLD+r.request.url.split('/premium/',1)[1].split('?')[0]
            if os.path.isfile(f): r.fulfill(path=f, content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
            else: r.continue_()
        pg.route('**/premium/**', serve)
    routes=['home','library','queue','scenes','jukebox','settings','zones']
    for h in routes:
        pg.goto(base+'/#'+h); pg.reload(); pg.wait_for_selector('html.pm'); pg.wait_for_timeout(2000)
        reset(pg); m0={x['name']:x['value'] for x in cdp.send('Performance.getMetrics')['metrics']}
        pg.wait_for_timeout(10000)
        m1={x['name']:x['value'] for x in cdp.send('Performance.getMetrics')['metrics']}
        idle=stats(pg)
        cpu=(m1['TaskDuration']-m0['TaskDuration'])*100
        # hover sweep
        reset(pg)
        for i in range(25): pg.mouse.move(150+i*40, 250+(i%4)*60); pg.wait_for_timeout(40)
        hov=stats(pg)
        # scroll
        reset(pg)
        pg.mouse.move(700,400)
        for i in range(20): pg.mouse.wheel(0,150); pg.wait_for_timeout(50)
        pg.wait_for_timeout(400); scr=stats(pg)
        blur=pg.evaluate("""()=>[...document.querySelectorAll('body *')].filter(e=>{const s=getComputedStyle(e);return (s.backdropFilter||s.webkitBackdropFilter||'none')!=='none'}).length""")
        # route change timing
        reset(pg); t=[]
        for k in ['library','queue','home','scenes']:
            n=pg.locator('[data-go='+k+']').first
            if n.count():
                t0=pg.evaluate("performance.now()"); n.click(); pg.wait_for_timeout(350); t.append(round(pg.evaluate("performance.now()")-t0))
        rc=stats(pg)
        print(tag,h,'| idle10s cpu%%=%.1f'%cpu,'rebuilds',idle['rebuilds'],'renders',idle['renders'],'lt',idle['lt'],'| hover p95',hov['p95'],'max',hov['max'],'lt',hov['lt'],'| scroll p95',scr['p95'],'max',scr['max'],'lt',scr['lt'],'| nav lt',rc['lt'],'blurEls',blur)
    c.close()
