from playwright.sync_api import sync_playwright
import os
W = os.path.dirname(os.path.abspath(__file__)) + "/"  # this folder
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path="/usr/bin/google-chrome",args=["--no-sandbox"])
 p=b.new_page()
 p.goto("file://"+W+"WavWiz-User-Guide.html",wait_until="load")
 p.emulate_media(media="print")
 res=p.evaluate("""() => [...document.querySelectorAll('.page')].map((pg,i)=>{
   const f=pg.querySelector('.footer'); const c=pg.querySelector('.content');
   if(!f) return {page:i+1,cover:true};
   const limit=f.getBoundingClientRect().top;
   let bottom=0;
   for(const e of pg.querySelectorAll('.content *, h2, .toc, .toc a, p')){
      const r=e.getBoundingClientRect(); if(r.height) bottom=Math.max(bottom,r.bottom);
   }
   const pr=pg.getBoundingClientRect();
   let right=0;
   for(const e of pg.querySelectorAll('img,table,p,li')){right=Math.max(right,e.getBoundingClientRect().right-pr.left)}
   return {page:i+1,id:pg.id,gap:Math.round(limit-bottom),right:Math.round(pr.width-right)};
 })""")
 for r in res: print(r)
 p.pdf(path=os.path.dirname(W.rstrip("/")) + "/WavWiz-User-Guide.pdf",prefer_css_page_size=True,print_background=True,outline=True,tagged=True)
 b.close()
