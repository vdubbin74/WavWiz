// Dec 25 2026 (Trevor, iPhone: the right side of "Plays audio / Control only" and the Library view toggles looked faded).
// On the phone, segmented toggles and tab rows (.seg, .pc5tabs, .t5seg) can scroll sideways, and the stylesheet used to fade their right edge even when
// everything fit. This marks a row with "hscroll5" only while its content is wider than the row, so premium.css fades only rows that really scroll.
// Chip rows (.pills) keep their fade from the stylesheet and are not touched here.
const SEL = '.seg,.pc5tabs,.t5seg';
const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => soon()) : null;
const seen = new WeakSet();
let queued = false;

function check(el) {
  if (ro && !seen.has(el)) { seen.add(el); ro.observe(el); }
  const over = el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1;
  if (el.classList.contains('hscroll5') !== over) el.classList.toggle('hscroll5', over);
}
export function markScrollingRows() {
  queued = false;
  if (!document.documentElement.classList.contains('handset')) return;
  document.querySelectorAll(SEL).forEach(check);
}
function soon() { if (!queued) { queued = true; requestAnimationFrame(markScrollingRows); } }

export function installSegFade5() {
  // Re-check whenever the page redraws, the window changes size, or the phone turns.
  new MutationObserver(soon).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'hidden'] });
  addEventListener('resize', soon);
  addEventListener('orientationchange', soon);
  document.fonts?.ready?.then(soon);
  soon();
}
