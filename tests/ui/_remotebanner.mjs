import { chromium } from 'playwright'; import fs from 'fs'; import path from 'path';
const S=fs.readFileSync('/workspace/ww-mkt/sess','utf8').trim(), B='http://172.30.0.2:47900', W='/workspace/wavwiz/src/WavWiz.Server/wwwroot';
const types={'.js':'text/javascript','.css':'text/css'}; const b=await chromium.launch();
for (const [vw,vh] of [[390,844],[1280,800]]) {
const ctx=await b.newContext({viewport:{width:vw,height:vh},deviceScaleFactor:2,isMobile:vw<900,hasTouch:vw<900,userAgent:vw<900?'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1':undefined});
await ctx.addCookies([{name:'wavwiz_session',value:S,url:B}]);
await ctx.route('**/*', r => { const u=new URL(r.request().url()); const f=path.join(W,u.pathname); const ext=path.extname(f);
  if (u.origin===B && types[ext] && fs.existsSync(f) && fs.statSync(f).isFile()) return r.fulfill({status:200,contentType:types[ext],body:fs.readFileSync(f)}); return r.continue(); });
await ctx.addInitScript(()=>{const s=(k,v)=>localStorage.setItem(k,v);s('wavwiz.whatsnew','9.9.9');s('wavwiz.gettingStarted.shown','1');s('wavwiz.checklist.dismissed','1');s('wavwiz.webRoom.autojoin','0');s('wavwiz.phoneRole','remote');});
const p=await ctx.newPage(); await p.goto(B+'/#now'); await p.waitForTimeout(3500);
const r=await p.evaluate(()=>{ if(!document.querySelector('.remote-banner')){const d=document.createElement('div');d.className='remote-banner';d.innerHTML='<span class="grow">Remote — this phone is silent</span><button class="btn">Play music here</button>';document.body.append(d);}
 const g=e=>{const x=document.querySelector(e);if(!x)return null;const q=x.getBoundingClientRect();return{top:Math.round(q.top),bottom:Math.round(q.bottom),disp:getComputedStyle(x).display}};
 return {banner:g('.remote-banner'),tabbar:g('.tabbar'),real:!!document.querySelector('.remote-banner[role=status]')};});
console.log(vw,JSON.stringify(r));
await p.screenshot({path:`/workspace/wavwiz-${vw}-remote-banner-after.png`}); await ctx.close(); }
await b.close();
