# Dec 15 2026: Premium Radio cards (Trevor) - 2-line names, 1-line genre/tags, uniform card height, station logo with initials fallback.
# Stations and logos are mocked in the browser (/radio, /art/radio/{id}, /radio/finder/search, /art/remote/{hash}); BASE defaults to the :47900 test server.
import sys, re, json; sys.path.insert(0,'/tmp/rv')
from common import *
fails=[]
def check(n, ok, info=''):
    print(('PASS ' if ok else 'FAIL ') + n + (' | ' + str(info) if info else ''))
    if not ok: fails.append(n)
import base64
def logo(kind): return base64.b64decode('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAoHBwgHBgoICAgLCgoLDhgQDg0NDh0VFhEYIx8lJCIfIiEmKzcvJik0KSEiMEExNDk7Pj4+JS5ESUM8SDc9Pjv/2wBDAQoLCw4NDhwQEBw7KCIoOzs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozv/wAARCAAwADADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD2amTTRW8TSzSLHGoyzucAD3NE00cELzSsEjjUszHoAOprxfxV4qufEd4QGaOxjb91Dnr/ALTep/lUTmoo7cHg54qdloluz0C9+I/h+0kKRyzXRHeGPI/M4os/iR4fupAkkk9qT3mj4/MZryCiuf20j3/7Hw/La7PoaCeK5iWaCVJY2GVdGBB/GpK8R8L+KLrw5ehlLSWbn99Bngj1Hoa9pt7iK7t47iBw8Uqh0YdweldEJqSPBxuCnhZWeqezOa+I969p4UkjQ4NzKsR+nJP8q8n0+0+36lbWe/Z9olWPdjO3JxnFer/Eize68KPIgybaVZT9OQf515Tp12LDU7W8KbxbyrIVBxuwc4rCr8ep7eVf7rLk3u/yO7/4VP8A9Rn/AMl//sqP+FT/APUZ/wDJf/7Kpf8AhbEH/QHk/wC/4/wo/wCFsQf9AeT/AL/j/Cq/dHNfNf65TgNUsv7N1W6sfM8z7PK0e/GN2D1xXqPw0vXufDBgc5NrM0a/7pww/ma8v1W9GpatdXwjMYuJWkCE525PTNen/DOze38MtO4x9pnZ1/3QAv8AQ1NL49DqzT/c1z76ff1OsngjuYJIJlDxyKVdT3B4NeK+KPC914cvirBpLOQ/uZscEeh9DXt1RXFvDdwtBcRJLE4wyOuQfwrecFJHh4LGyws7rVPdHz1RXrd78NNCuZC8BuLQn+GN8r+TA0ln8M9Ct5A87XF1j+GRwF/8dArn9jI9/wDtjDct9fuPPvDXhq78R3wijBS2Q/vpyOFHoPU+1e12ttFZ2sVtAgSKJAiKOwFFtawWcCwW0KQxLwqIuAKmreEFFHg43GyxUuyWyP/Z')   # any small JPEG, same picture for every logo kind
LG={k:logo(k) for k in ['red','blue','wide','ring']}
LONG='Smooth Jazz Florida 24/7 — The Very Best Mellow Instrumental Café Lounge Chillout Radio Station of the Southeastern United States'
SAVED=[
 (1,'KEXP 90.3 FM Seattle','Indie / Alternative','red'),
 (2,LONG,'jazz,smooth jazz,lounge,chillout,instrumental,cafe,relax,study,work,sleep,piano,saxophone,easy listening,1080s','blue'),
 (3,'Lofi Girl','lofi',None),
 (4,'SomaFM Groove Salad: a nicely chilled plate of ambient/downtempo beats and grooves','ambient,downtempo,chillout,electronic,groove,beats,lounge,space','wide'),
 (5,'BBC Radio 6 Music','Alternative',None),
 (6,'Radio Paradise (Main Mix) Lossless FLAC 1411 kbps CD Quality Eclectic Rock Worldwide','eclectic,rock,world,electronica,folk,classical,jazz,blues','ring'),
 (7,'WFMU','Freeform',None),
 (8,'Dublab','Eclectic / Experimental / Underground Electronic Music from Los Angeles','red'),
 (9,'Broken Logo FM','pop','broken'),
 (10,'Nightride FM Synthwave Darksynth Cyberpunk Retrowave Outrun',None,None),
 (11,'NTS 1','Eclectic','blue'),(12,'Jazz24','Jazz','wide')]
def stations():
    return [dict(id=i,name=n,url='http://x/%d'%i,genre=g,favorite=False,logoUrl=('http://img/%d.png'%i if l else None)) for i,n,g,l in SAVED]
HITS=[('Radio Swiss Jazz','jazz,swiss',128,'CH','red'),
 ('Deutschlandfunk Kultur — das Kulturradio mit Nachrichten, Hörspielen, Konzerten und Politik aus Berlin und der Welt','kultur,news,classical,jazz,politics,hörspiel,konzert,berlin,deutschland,public radio',192,'DE','blue'),
 ('Lofi Hip Hop Beats 24/7 to Study / Chill / Relax With','lofi,hip hop,chillhop,study,beats,jazzhop,relaxing,ambient,sleep',128,'US',None),
 ('Lofi Radio','lofi',96,'FR','wide'),('Chillhop Radio','chillhop,lofi',128,'NL',None),('Lofi Cafe Brazil','lofi,bossa nova,brazil,cafe,music,relax,evening',64,'BR','ring')]
def routes(pg):
    def radio(route): route.fulfill(status=200, body=json.dumps(stations()), content_type='application/json')
    def art_r(route):
        m = re.search(r'/art/radio/(\d+)', route.request.url); i=int(m.group(1)); k=[x for x in SAVED if x[0]==i][0][3]
        if k in LG: route.fulfill(status=200, body=LG[k], content_type='image/jpeg')
        else: route.fulfill(status=204, body='')
    def art_x(route):
        h = re.search(r'/art/remote/([^?]+)', route.request.url).group(1); i=int(h[1:]); k=HITS[i][4]
        if k in LG: route.fulfill(status=200, body=LG[k], content_type='image/jpeg')
        else: route.fulfill(status=404, body='')
    def find(route):
        route.fulfill(status=200, body=json.dumps([dict(stationuuid='u%d'%i,name=n,url='http://y/%d'%i,favicon='http://f/%d'%i,faviconArt=('h%d'%i if k else None),tags=t,bitrate=b,countrycode=c) for i,(n,t,b,c,k) in enumerate(HITS)]), content_type='application/json')
    pg.route(re.compile(r'/api/v1/radio$'), radio)
    pg.route(re.compile(r'/api/v1/art/radio/\d+'), art_r)
    pg.route(re.compile(r'/api/v1/art/remote/'), art_x)
    pg.route(re.compile(r'/api/v1/radio/finder/search'), find)

def metrics(pg):
    return pg.evaluate("""()=>{const q=s=>[...document.querySelectorAll(s)];
      const cards=q('.pg-radio .s, .stn.al');
      const hs=[...new Set(cards.map(e=>Math.round(e.getBoundingClientRect().height)))];
      const nameLines=q('.pg-radio .s b, .stn.al b, .rr b').map(e=>Math.round(e.getBoundingClientRect().height/parseFloat(getComputedStyle(e).lineHeight)));
      const over=q('.pg-radio .s small, .rr small, .stn.al>span').filter(e=>{const p=e.closest('.s,.rr,.al').getBoundingClientRect(),r=e.getBoundingClientRect();return r.right>p.right+0.5||r.left<p.left-0.5||e.getBoundingClientRect().height>parseFloat(getComputedStyle(e).lineHeight)*1.6}).length;
      const rows=q('.rr').filter(e=>e.getBoundingClientRect().right>innerWidth+1).length;
      return {hs, maxLines:Math.max(0,...nameLines), over, rowsOut:rows, imgs:q('img.rlg').length, titled:cards.filter(e=>e.title).length, cards:cards.length, xo:document.documentElement.scrollWidth-innerWidth}}""")
with sync_playwright() as p:
    br=p.chromium.launch(executable_path='/usr/bin/google-chrome')
    for ph in (False, True):
        t='phone' if ph else 'desktop'
        g=phone(br) if ph else desktop(br)
        routes(g); open(g,'#library'); g.reload(); g.wait_for_selector('html.pm'); g.wait_for_timeout(1500)
        g.locator('[data-lib="radio"]').first.click(); g.wait_for_timeout(1500)
        m=metrics(g)
        check('%s: saved cards are one height (no stretching)' % t, len(m['hs'])==1, m)
        check('%s: names clamp to 2 lines, genre/tags to 1, nothing overflows' % t, m['maxLines']<=2 and m['over']==0 and m['xo']<=0, m)
        check('%s: every card has the full name as its tooltip' % t, m['titled']==m['cards'] and m['cards']>=12, m)
        # 8 saved stations have a logoUrl, one of them (Broken Logo FM) answers 204 -> its <img> is removed, the initials tile stays
        check('%s: logos load for stations that have one; the failed one falls back to initials' % t, m['imgs']==7, m)
        check('%s: broken logo tile still shows its initials' % t, g.locator('.stn.al, .pg-radio .s', has_text='Broken Logo FM').first.inner_text().find('BL')>=0)
        g.locator('input[data-search]' if ph else 'input[data-rfind]').first.fill('lofi'); g.wait_for_timeout(2500)
        m=metrics(g)
        check('%s: directory rows fit the screen and clamp' % t, m['rowsOut']==0 and m['maxLines']<=2 and m['over']==0 and m['xo']<=0, m)
        check('%s: directory logos (favicon via /art/remote) show' % t, g.locator('.rr img.rlg').count()==4, g.locator('.rr img.rlg').count())
        g.context.close()
    br.close()
print('FAILS:', fails); sys.exit(1 if fails else 0)
