// HWMP-121: /?jukebox=tv (the Jukebox big screen and the Premium Screen preview) is the classic kiosk. Runs synchronously in <head> so the classic app shell is hidden
// before the first paint (html.jb-prehide, see index.html); js/jukebox-kiosk.js shows it again only when the kiosk is not used.
try { if (new URLSearchParams(location.search).get('jukebox') === 'tv') document.documentElement.classList.add('jb-prehide'); } catch (e) { /* old browser */ }
// Dec 27 2026 (Trevor: "The jukebox page I cannot scroll down without it jumping back to the top again"): the Premium Jukebox page shows the big screen
// in an iframe (?jukebox=tv&preview=1). Inside that iframe the hidden classic Queue redraws every few seconds and calls scrollIntoView() on its current
// song row. scrollIntoView() also scrolls the parent page's scroll box, so the Jukebox page (desktop main, phone page in a desktop browser window)
// was pulled back up toward the preview. Inside a frame, scrollIntoView / scrollIntoViewIfNeeded now scroll only this frame's own scroll boxes.
try {
  if (window !== window.top && new URLSearchParams(location.search).get('preview') === '1') {
    var scrollInsideFrame = function (el, opt) {
      var o = opt && typeof opt === 'object' ? opt : { block: typeof opt === 'string' ? opt : 'start' };
      var block = o.block || 'start', inline = o.inline || 'nearest';
      for (var p = el.parentElement; p; p = p.parentElement) {
        var sc = p === document.body || p === document.documentElement ? document.scrollingElement || document.documentElement : p;
        var cs = getComputedStyle(sc), canY = /(auto|scroll|overlay)/.test(cs.overflowY), canX = /(auto|scroll|overlay)/.test(cs.overflowX);
        if (sc === document.scrollingElement || sc === document.documentElement) { canY = cs.overflowY !== 'hidden' && cs.overflowY !== 'clip' || getComputedStyle(document.body).overflowY !== 'hidden'; canX = false; }
        var r = el.getBoundingClientRect(), b = sc === document.scrollingElement || sc === document.documentElement ? { top: 0, bottom: innerHeight, left: 0, right: innerWidth } : sc.getBoundingClientRect();
        if (canY && sc.scrollHeight > sc.clientHeight + 1) {
          if (block === 'center') sc.scrollTop += (r.top + r.bottom) / 2 - (b.top + b.bottom) / 2;
          else if (block === 'start') sc.scrollTop += r.top - b.top;
          else if (block === 'end') sc.scrollTop += r.bottom - b.bottom;
          else if (block === 'nearest') { if (r.top < b.top && r.bottom < b.bottom) sc.scrollTop += r.top - b.top; else if (r.bottom > b.bottom && r.top > b.top) sc.scrollTop += r.bottom - b.bottom; else if (r.top < b.top) sc.scrollTop += r.top - b.top; }
        }
        if (canX && sc.scrollWidth > sc.clientWidth + 1) {
          if (inline === 'center') sc.scrollLeft += (r.left + r.right) / 2 - (b.left + b.right) / 2;
          else if (inline === 'start') sc.scrollLeft += r.left - b.left;
          else if (inline === 'end') sc.scrollLeft += r.right - b.right;
          else { if (r.left < b.left) sc.scrollLeft += r.left - b.left; else if (r.right > b.right) sc.scrollLeft += r.right - b.right; }
        }
      }
    };
    Element.prototype.scrollIntoView = function (opt) { try { scrollInsideFrame(this, opt); } catch (e) { /* never throw from a scroll helper */ } };
    if (Element.prototype.scrollIntoViewIfNeeded) Element.prototype.scrollIntoViewIfNeeded = function () { try { scrollInsideFrame(this, { block: 'nearest', inline: 'nearest' }); } catch (e) { /* ignore */ } };
  }
} catch (e) { /* old browser */ }
