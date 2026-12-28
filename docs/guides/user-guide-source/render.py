import os, re, html, subprocess, json
import markdown

W = os.path.dirname(os.path.abspath(__file__)) + "/"  # this folder
OUT = os.path.dirname(W.rstrip("/")) + "/WavWiz-User-Guide.pdf"  # docs/guides/WavWiz-User-Guide.pdf
text = "".join(open(W + f"part{i}.md").read() + "\n" for i in (1, 2, 3))
parts = re.split(r"^=== (\w+) \| (.+)$", text, flags=re.M)
pages = [(parts[i], parts[i+1].strip(), parts[i+2].strip()) for i in range(1, len(parts), 3)]
total = len(pages) + 2

def img(n, cls=""):
    return f'<img class="{cls}" src="file://{W}/img/{n}.jpg" alt="">'

def figure(m):
    kind, rest = m.group(1), m.group(2)
    spec, cap = rest.split("|", 1)
    names = spec.split(":")
    cap = html.escape(cap)
    if kind == "fig":
        return f'\n<figure class="fig fig-{names[0]}">{img(names[0])}<figcaption>{cap}</figcaption></figure>\n'
    if kind == "side":
        return f'\n<figure class="side">{img(names[0])}<figcaption>{cap}</figcaption></figure>\n'
    if kind == "pair":
        return f'\n<figure class="pair"><div>{img(names[0])}{img(names[1],"ph")}</div><figcaption>{cap}</figcaption></figure>\n'
    if kind == "phones":
        return '\n<figure class="phones"><div>' + "".join(img(n) for n in names) + f'</div><figcaption>{cap}</figcaption></figure>\n'

css = """@font-face { font-family: "WavWiz Guide Inter"; src:url("file://__GUIDE_DIR__fonts/Inter-normal-400.ttf"); font-weight:400; font-style:normal; }
@font-face { font-family: "WavWiz Guide Inter"; src:url("file://__GUIDE_DIR__fonts/Inter-normal-600.ttf"); font-weight:600; font-style:normal; }
@font-face { font-family: "WavWiz Guide Inter"; src:url("file://__GUIDE_DIR__fonts/Inter-normal-700.ttf"); font-weight:700; font-style:normal; }
@font-face { font-family: "WavWiz Guide Inter"; src:url("file://__GUIDE_DIR__fonts/Inter-italic-400.ttf"); font-weight:400; font-style:italic; }

@page { size: Letter; margin: 0; }
* { box-sizing: border-box; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; font-family: "WavWiz Guide Inter", Inter, sans-serif; font-size: 10.4pt; line-height: 1.42; color: #172033; }
.page { position: relative; width: 8.5in; height: 11in; padding: .58in .62in .65in; break-after: page; overflow: hidden; background: white; }
.page:last-child { break-after: auto; }
.top { display:flex; justify-content:space-between; color:#526078; font-size:8pt; letter-spacing:.12em; text-transform:uppercase; font-weight:700; margin-bottom:12px; }
.top span:first-child { color:#6d28a8; }
h2 { font-size: 23pt; line-height:1.12; letter-spacing:-.02em; color:#172554; margin:0 0 14px; padding:0 0 10px; border-bottom:2px solid #b9e8f2; }
h3 { font-size:12.5pt; line-height:1.25; color:#6d28a8; margin:14px 0 6px; }
p { margin:0 0 8px; }
ul,ol { margin:4px 0 9px; padding-left:23px; }
li { margin:0 0 4px; padding-left:2px; }
table { clear:both; width:100%; border-collapse:collapse; margin:8px 0 11px; font-size:9.6pt; line-height:1.35; }
th { background:#182044; color:white; text-align:left; font-weight:600; }
th,td { padding:5px 8px; vertical-align:top; border-bottom:1px solid #d9deea; }
tbody tr:nth-child(even) { background:#f7f8fc; }
blockquote { margin:11px 0 0; padding:8px 12px; background:#f5f3ff; border-left:4px solid #8b5cf6; border-radius:4px; }
blockquote p { margin:0; }
figure { margin:10px 0 11px; }
figure img { display:block; border-radius:7px; border:1px solid #d9deea; }
figcaption { color:#526078; font-size:8.3pt; line-height:1.3; margin-top:4px; text-align:center; }
.fig img { width:auto; max-width:100%; height:3.55in; margin:0 auto; }
.side { float:right; width:2.25in; margin:4px 0 10px 18px; }
.side img { width:100%; }
.pair > div { display:flex; gap:10px; align-items:center; justify-content:center; background:#10152d; padding:10px; border-radius:9px; }
.pair img { width:5.25in; }
.pair img.ph { width:1.55in; }
.phones > div { display:flex; gap:14px; justify-content:center; background:#10152d; padding:12px; border-radius:9px; }
.phones img { height:4.25in; width:auto; border-radius:10px; }
.footer { position:absolute; left:.62in; right:.62in; bottom:.32in; border-top:1px solid #e2e6ef; padding-top:6px; display:flex; justify-content:space-between; font-size:8pt; color:#526078; }
.cover { background:#10152d; color:white; padding:.75in .7in; border-bottom:0; }
.cover .brand { display:flex; align-items:center; gap:12px; color:#67e8f9; font-size:13pt; font-weight:700; letter-spacing:.14em; text-transform:uppercase; }
.cover .brand img { width:42px; height:42px; }
.cover h1 { font-size:58pt; line-height:1; letter-spacing:-.035em; margin:.55in 0 .15in; }
.cover .sub { font-size:17pt; color:#e5e7f5; line-height:1.35; max-width:6.5in; }
.coverart { position:relative; height:5.25in; margin-top:.55in; }
.coverart .d { position:absolute; left:0; top:.25in; width:6.25in; border-radius:10px; border:1px solid #3b4268; box-shadow:0 18px 40px rgba(0,0,0,.35); }
.coverart .p { position:absolute; right:0; top:1.25in; width:2.05in; border-radius:17px; border:4px solid #303653; box-shadow:0 18px 40px rgba(0,0,0,.45); }
.coverbottom { position:absolute; left:.7in; right:.7in; bottom:.55in; border-top:3px solid #00b8d4; padding-top:12px; display:flex; justify-content:space-between; color:#e5e7f5; font-size:10pt; }
.toc { margin-top:8px; }
.toc a { display:flex; justify-content:space-between; gap:12px; color:#172033; text-decoration:none; padding:5px 2px; border-bottom:1px solid #e2e6ef; font-size:10.6pt; }
.toc a b { color:#6d28a8; font-weight:600; min-width:.25in; text-align:right; }
.toc .num { display:inline-block; width:.32in; color:#0891b2; font-weight:700; }
.content { }
.clearfix:after { content:""; display:block; clear:both; }
#libtools td:first-child, #jukebox td:first-child { width:1.7in; }
#settings td:first-child { width:1.7in; }
#tips td:first-child { width:34%; font-weight:600; }
#trouble td:first-child { width:29%; font-weight:600; }
#basics table:first-of-type td:last-child { white-space:nowrap; } #basics table:nth-of-type(2) td:first-child { width:1in; }

#first .fig img { height:3.25in; }
#airplay .side { width:2.05in; margin-top:0; } #zonemenu td:first-child { width:1.65in; }
#scenes .fig img { height:3.8in; }
#queues .fig img { height:3.35in; }
#queueedit .fig img { height:2.65in; } #queueedit th, #queueedit td { padding:3px 8px; }
#playlists .fig img { height:2.40in; }
#jukebox .fig img { height:2.35in; } #jukebox th, #jukebox td { padding:3px 8px; }
#sound .fig img { height:2.85in; }
#library .fig img { height:3.35in; }
.pair img { width:4.1in; }
.pair img.ph { width:1.18in; }
#playback table { font-size:9.3pt; } #playback .pair img { width:3.95in; } #playback .pair img.ph { width:1.14in; }
#playback th, #playback td { padding:3.5px 8px; }
.phones img { height:3.35in; }
"""

css = css.replace("__GUIDE_DIR__", W)

cover = f"""<section class="page cover">
<div class="brand"><img src="file://{W}/emblem.svg" alt="">WavWiz</div>
<h1>User Guide</h1>
<div class="sub">How to play, organize, and enjoy your music in every room, with tips and tricks for everyday use.</div>
<div class="coverart">{img('home','d')}{img('phone-np','p')}</div>
<div class="coverbottom"><span>WavWiz</span><span>Computer, phone, and tablet</span></div>
</section>"""

toc = "".join(f'<a href="#{k}"><span><span class="num">{i+1:02d}</span>{html.escape(t)}</span><b>{i+3}</b></a>' for i,(k,t,_) in enumerate(pages))
contents = f"""<section class="page"><div class="top"><span>WavWiz</span><span>User Guide</span></div><h2>Contents</h2>
<div class="toc">{toc}</div>
<p style="margin-top:14px;font-size:9pt;color:#526078">Screenshots show WavWiz with a sample music library and sample devices. Your screen may use different colors depending on the theme you choose. This guide is about using WavWiz; for installation, see the WavWiz installation guide for your system.</p>
<div class="footer"><span>WavWiz | User Guide</span><span>Page 2 of {total}</span></div></section>"""

body = cover + contents
for i,(k,t,c) in enumerate(pages):
    c = re.sub(r"^\[\[(fig|side|pair|phones):(.*?)\]\]$", figure, c, flags=re.M)
    h = markdown.markdown(c, extensions=["tables","sane_lists"])
    body += f'<section class="page" id="{k}"><div class="top"><span>WavWiz</span><span>User Guide</span></div><h2>{html.escape(t)}</h2><div class="content clearfix">{h}</div><div class="footer"><span>WavWiz | User Guide</span><span>Page {i+3} of {total}</span></div></section>'

doc = f'<!doctype html><html lang="en"><head><meta charset="utf-8"><title>WavWiz User Guide</title><meta name="author" content="vdubbin74"><style>{css}</style></head><body>{body}</body></html>'
hp = W + "/WavWiz-User-Guide.html"
open(hp,"w").write(doc)
subprocess.run(['/workspace/pwvenv/bin/python',W+'printpdf.py'],check=True,timeout=180)
print(OUT, total)
