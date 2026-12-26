// Dec 14 2026 (Trevor, iPhone Home Screen app: "Have no way of getting out of these menus. This tray style should also slide up and down.")
// Phone bottom sheets: the speaker long-press sheet (ctxmenu.js), panels / Library ... menus / settings sheets (panels.js, all .pm-sheet) and the zone sheet (.zsheet).
// - slide up on open, slide down on close
// - drag the grip / header (or the sheet while its content is scrolled to the top) down: follows the finger, released past ~28% of its height
//   or flicked down it slides away, otherwise it springs back; scrolling the content up/down still works
// - tap the dimmed backdrop closes; sheets never reach the top (a tappable backdrop strip stays)
// - stacked sheets: only the top one closes
// - Back (iOS edge swipe / browser back) closes the top sheet instead of leaving the page
// Desktop popovers are untouched: everything here runs only under html.handset.
const phone = () => document.documentElement.classList.contains('handset');
const SHEET = '.pm-sheet, .zsheet, .spk-sheet';   // HWMP-153: the phone Speakers checklist sheet (.spk-sheet) joins the same swipe / Back handling
// HWMP-153: sheets that must be answered (the one-time phone role question) are never dismissed by swipe, backdrop or Back
const mustAnswer = s => !!s.querySelector?.('dialog.phone-role');
const RM = matchMedia('(prefers-reduced-motion: reduce)');
const dur = () => RM.matches ? 0 : 260;

function sheets() { return [...document.querySelectorAll(SHEET)].filter(s => !s.classList.contains('pm-gone')); }
function top() { const l = sheets(); return l[l.length - 1] || null; }
const card = s => s.classList.contains('pm-sheet') ? s.querySelector('.pm-sheet-c') : s;
const bgOf = s => s.classList.contains('pm-sheet') ? s.querySelector('.pm-sheet-bg') : ['scrim', 'spk-scrim'].some(c => s.previousElementSibling?.classList.contains(c)) ? s.previousElementSibling : null;
function scroller(s, t) {
  const c = card(s);
  for (let e = t; e && e !== s.parentElement; e = e.parentElement) {
    if (e.scrollHeight > e.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(e).overflowY)) return e;
    if (e === c) break;
  }
  return c;
}
const onHandle = (s, t) => !!t.closest?.('.pm-sheet-grip, .pm-pn-h, .grab, .shd, .sheet-handle, .chk-head') && !t.closest?.('button, input, select, textarea, a, [data-act]:not(.grab):not([data-act=closezone])') ;

// ---------------- open / close animation ----------------
const seen = new WeakSet();
let openZoneId = null, spkWasOpen = false;
function opened(s) {
  if (seen.has(s) || !phone()) return; seen.add(s);
  if (s.classList.contains('spk-sheet')) {   // HWMP-153: a re-render while the Speakers sheet is open (volume, checkbox) never re-slides it
    if (spkWasOpen) { s.classList.add('pm-sheetanim'); return; }
    spkWasOpen = true;
  }
  if (s.classList.contains('zsheet')) {
    const zid = s.dataset.zsheetId || '';
    if (zid && zid === openZoneId) { s.classList.add('pm-sheetanim'); return; }   // already open (background refresh): never re-slide
    openZoneId = zid || '__open__';
  }
  const c = card(s), bg = bgOf(s);
  s.classList.add('pm-sheetanim');
  if (!dur()) return;
  c.style.transition = 'none'; c.style.transform = 'translateY(100%)';
  if (bg) { bg.style.transition = 'none'; bg.style.opacity = '0'; }
  requestAnimationFrame(() => requestAnimationFrame(() => {
    c.style.transition = 'transform ' + dur() + 'ms cubic-bezier(.2,.8,.2,1)'; c.style.transform = '';
    if (bg) { bg.style.transition = 'opacity ' + dur() + 'ms ease'; bg.style.opacity = ''; }
  }));
}
let closingZone = false, zoneClosing = null, programmatic = false;
function slideOut(s, done) {
  const c = card(s), bg = bgOf(s);
  s.classList.add('pm-gone');
  if (!dur() || !c) { done(); return; }
  c.style.transition = 'transform ' + Math.round(dur() * .8) + 'ms cubic-bezier(.4,0,1,1)'; c.style.transform = 'translateY(105%)';
  if (bg) { bg.style.transition = 'opacity ' + Math.round(dur() * .8) + 'ms ease'; bg.style.opacity = '0'; }
  setTimeout(done, Math.round(dur() * .8));
}
const origRemove = Element.prototype.remove;
Element.prototype.remove = function () {
  if (phone() && this.classList?.contains('pm-sheet') && this.isConnected && !this.dataset.pmGone && !RM.matches) {
    this.dataset.pmGone = '1';
    slideOut(this, () => origRemove.call(this));
    syncSoon();
    return;
  }
  return origRemove.call(this);
};
function zoneCloseButton() { return document.querySelector('.zsheet [data-act=closezone]:not(.grab)') || document.querySelector('.zsheet [data-act=closezone]'); }
function closeZone(s) {
  if (closingZone) return; closingZone = true; zoneClosing = s;
  const bg = bgOf(s);
  slideOut(s, () => { if (bg) bg.style.opacity = '0'; const btn = zoneCloseButton(); if (btn) { programmatic = true; try { btn.click(); } finally { programmatic = false; } } closingZone = false; zoneClosing = null; syncSoon(); });
}
// HWMP-153: the Speakers sheet is closed by its scrim (data-act closespksheet), which runs the app's own close
function closeSpk(s) {
  const bg = bgOf(s);
  slideOut(s, () => { if (bg) { bg.style.opacity = '0'; bg.click(); } else { s.classList.add('pm-gone'); } syncSoon(); });
}
// HWMP-153: a classic dialog shown as a sheet (dlg5.js) closes through its own close(), the same as its backdrop tap
function closePm(s) {
  const d = s.classList.contains('pm-dlg5') ? s.querySelector('dialog.pm-dlg5-d') : null;
  if (d && typeof d.close === 'function') d.close(); else s.remove();
}
/** Close one sheet (the top one unless given). */
export function closeSheet(s = top()) {
  if (!s || mustAnswer(s)) return false;
  if (s.classList.contains('spk-sheet')) closeSpk(s); else if (s.classList.contains('pm-sheet')) closePm(s); else closeZone(s);
  return true;
}


// ---------------- history: Back closes the top sheet ----------------
let pushed = 0, ignorePop = 0, syncT = 0;
function syncHistory() {
  const n = phone() ? sheets().length : 0;
  while (pushed < n) { pushed++; try { history.pushState({ ...(history.state || {}), pmSheet: pushed }, ''); } catch { pushed--; break; } }
  if (pushed > n) { const k = pushed - n; pushed = n; ignorePop += k; window.pmSheetNavSkip = (window.pmSheetNavSkip || 0) + k; for (let i = 0; i < k; i++) history.back(); }
}
function syncSoon() { clearTimeout(syncT); syncT = setTimeout(syncHistory, 0); }
addEventListener('popstate', () => {
  if (ignorePop) { ignorePop--; return; }
  if (!pushed) return;
  window.pmSheetNavSkip = (window.pmSheetNavSkip || 0) + 1;   // the user pressed Back while a sheet was open: only the sheet closes, never the page
  pushed--;                       // this entry is gone; the close below must not go back again
  const s = top(); if (s) closeSheet(s);
  syncSoon();
});

// tapping the zone sheet's X / grab / scrim slides it down first
document.addEventListener('click', e => {
  if (!phone() || closingZone || programmatic) return;
  const t = e.target.closest?.('[data-act=closezone]'); if (!t) return;
  const s = document.querySelector('.zsheet'); if (!s || s !== top()) return;
  e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
  closeZone(s);
}, true);

// The zone sheet's scrim lies UNDER the sheet's stacking context, and Chromium/WebKit touch adjustment can hand a tap in the strip above the
// sheet to the sheet itself. So a tap that starts and ends in that strip (above the sheet, not moved) closes the zone sheet.
let stripTap = null;
document.addEventListener('pointerdown', e => {
  stripTap = null;
  if (!phone()) return;
  const s = top(); if (!s || !s.classList.contains('zsheet')) return;
  if (e.clientY < s.getBoundingClientRect().top - 1) stripTap = { x: e.clientX, y: e.clientY, id: e.pointerId, s };
}, true);
document.addEventListener('pointerup', e => {
  const t = stripTap; stripTap = null;
  if (!t || e.pointerId !== t.id || Math.hypot(e.clientX - t.x, e.clientY - t.y) > 10) return;
  if (!t.s.isConnected || t.s !== top() || e.clientY >= t.s.getBoundingClientRect().top - 1) return;
  closeZone(t.s);
}, true);

// ---------------- drag to dismiss ----------------
let drag = null;
document.addEventListener('pointerdown', e => {
  if (!phone() || e.button > 0 || (e.pointerType === 'mouse' && e.buttons !== 1)) return;
  const s = e.target.closest?.(SHEET); if (!s || s !== top() || s.classList.contains('pm-gone') || mustAnswer(s)) return;
  const c = card(s); if (!c || (!c.contains(e.target))) return;
  if (e.target.closest('input[type=range], .track, .rng, .s5rng, .capctl, [data-act=gvol], [data-act=gcap], [data-act=master], [data-z5r], [data-s5r], .sl, [draggable=true]')) return;   // sliders own their drag
  drag = { s, c, id: e.pointerId, y0: e.clientY, x0: e.clientX, t0: performance.now(), handle: onHandle(s, e.target), sc: scroller(s, e.target), active: false, dy: 0, lastY: e.clientY, lastT: performance.now(), v: 0 };
}, true);
document.addEventListener('pointermove', e => {
  const d = drag; if (!d || e.pointerId !== d.id) return;
  const dy = e.clientY - d.y0, dx = e.clientX - d.x0;
  if (!d.active) {
    if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy)) { drag = null; return; }
    if (dy < -6) { if (!d.handle) { drag = null; return; } }
    if (dy < 8) return;
    if (dy < Math.abs(dx) * 1.3) return;   // Dec 14 2026: a sheet drag only starts on a mostly vertical gesture (a sideways slider drag never pulls the sheet)
    if (!d.handle && d.sc && d.sc.scrollTop > 0) { drag = null; return; }   // content not at top: normal scroll
    d.active = true; d.c.style.transition = 'none'; const bg = bgOf(d.s); if (bg) bg.style.transition = 'none';
    try { d.c.setPointerCapture?.(d.id); } catch { }
  }
  d.dy = Math.max(0, dy);
  const now = performance.now(); if (now - d.lastT > 0) d.v = (e.clientY - d.lastY) / (now - d.lastT); d.lastY = e.clientY; d.lastT = now;
  d.c.style.transform = 'translateY(' + d.dy + 'px)';
  const bg = bgOf(d.s); if (bg) bg.style.opacity = String(Math.max(0, 1 - d.dy / Math.max(1, d.c.offsetHeight)));
  if (e.cancelable) e.preventDefault();
}, { capture: true, passive: false });
document.addEventListener('touchmove', e => { if (drag?.active && e.cancelable) e.preventDefault(); }, { capture: true, passive: false });
function endDrag(e, cancelled) {
  const d = drag; if (!d || (e && e.pointerId !== d.id)) return; drag = null;
  if (!d.active) return;
  // the click that ends a drag must not press a menu row
  const swallow = ev => { if (!ev.isTrusted) return; ev.stopPropagation(); ev.preventDefault(); };
  document.addEventListener('click', swallow, true); setTimeout(() => document.removeEventListener('click', swallow, true), 350);
  const h = d.c.offsetHeight || 1, flick = d.v > 0.55 && d.dy > 24;
  if (!cancelled && (d.dy > Math.min(140, h * 0.28) || flick)) { closeSheet(d.s); return; }
  d.c.style.transition = 'transform 220ms cubic-bezier(.2,.8,.2,1)'; d.c.style.transform = '';
  const bg = bgOf(d.s); if (bg) { bg.style.transition = 'opacity 220ms ease'; bg.style.opacity = ''; }
}
document.addEventListener('pointerup', e => endDrag(e, false), true);
document.addEventListener('pointercancel', e => endDrag(e, true), true);

// ---------------- watch for sheets ----------------
let sheetsInstalled = false;
export function installSheets5() {
  if (sheetsInstalled) return;
  sheetsInstalled = true;
  const scan = () => {
    const liveZ = document.querySelector('.zsheet:not(.pm-gone)');
    if (!liveZ) openZoneId = null;
    if (!document.querySelector('.spk-sheet')) spkWasOpen = false;
    if (phone()) document.querySelectorAll(SHEET).forEach(opened);
    syncSoon();
  };
  new MutationObserver(scan).observe(document.body, { childList: true, subtree: true });
  scan();
}
