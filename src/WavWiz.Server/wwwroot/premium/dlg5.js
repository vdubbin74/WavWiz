// HWMP-112 (Trevor, Dec 20 2026, iPhone: New smart playlist opened as an ugly centered browser <dialog>, and the modal top layer left a
// stuck white status bar in the Home Screen app). Premium never uses a modal <dialog>: while Premium runs, a classic <dialog> that asks to open modally (the tag editor, Tag & cover fix details, the phone role question) is shown in place instead - as a Premium anchored
// .pm-pop panel on the desktop and a .pm-sheet slide-up bottom sheet on the phone (sheets5.js: slide, drag, backdrop, Back).
const phone = () => document.documentElement.classList.contains('handset');
const LAST = { x: null, y: null };
let installed = false;

function host(d) {
  if (d._pmHost) return d._pmHost;
  const ph = phone(), wrap = document.createElement('div');
  wrap.setAttribute('role', 'presentation');
  if (ph) { wrap.className = 'pm-sheet pm-dlg5'; wrap.innerHTML = '<div class="pm-sheet-bg"></div><div class="glass pm-pop pm-sheet-c"><div class="pm-sheet-grip"></div></div>'; }
  else wrap.className = 'glass pm-pop pm-panel pm-dlg5';
  const card = ph ? wrap.querySelector('.pm-sheet-c') : wrap;
  const parent = d.parentNode, next = d.nextSibling;
  d.classList.add('pm-dlg', 'pm-dlg5-d');
  d.removeAttribute('open');
  card.append(d);
  d.setAttribute('open', '');   // shown in place (not modal): no top layer
  if (parent) parent.insertBefore(wrap, next); else document.body.append(wrap);
  if (ph) { const bg = wrap.querySelector('.pm-sheet-bg'); if (!d.classList.contains('phone-role')) bg.onclick = () => d.close(); }
  else {
    const place = () => { const w = wrap.offsetWidth, h = wrap.offsetHeight, x = LAST.x ?? (innerWidth - w) / 2, y = LAST.y != null ? LAST.y + 8 : 80;
      wrap.style.left = Math.max(8, Math.min(innerWidth - w - 8, x)) + 'px'; wrap.style.top = Math.max(8, Math.min(innerHeight - h - 8, y)) + 'px'; };
    place(); try { new ResizeObserver(place).observe(wrap); } catch { }
    setTimeout(() => document.addEventListener('pointerdown', function off(e) { if (!wrap.isConnected) { document.removeEventListener('pointerdown', off, true); return; } if (!wrap.contains(e.target)) { d.close(); document.removeEventListener('pointerdown', off, true); } }, true));
  }
  wrap.addEventListener('keydown', e => { if (e.key === 'Escape' && !d.classList.contains('phone-role')) { e.stopPropagation(); d.close(); } });
  const h5 = d._pmHost = { wrap, parent, next };
  return h5;
}
function unhost(d) {
  const h5 = d._pmHost; if (!h5) return; d._pmHost = null;
  d.removeAttribute('open'); d.classList.remove('pm-dlg5-d');
  // a closed classic dialog is dropped (its own buttons also call d.remove(), which is harmless afterwards)
  h5.wrap.remove();
  d.remove();
}
export function installDlg5() {
  if (installed || typeof HTMLDialogElement === 'undefined') return; installed = true;
  addEventListener('pointerdown', e => { if (e.clientX || e.clientY) { LAST.x = e.clientX; LAST.y = e.clientY; } }, true);
  const P = HTMLDialogElement.prototype, close = P.close, remove = P.remove, show = P.show;
  const inPlace = function () { if (!document.documentElement.classList.contains('pm')) return false; host(this); return true; };
  const M = 'show' + 'Modal'; const modal = P[M];
  P[M] = function () { if (inPlace.call(this)) return; return modal.call(this); };
  P.show = function () { if (inPlace.call(this)) return; return show.call(this); };
  P.close = function (v) { if (this._pmHost) { unhost(this); this.dispatchEvent(new Event('close')); return; } return close.call(this, v); };
  document.addEventListener('keydown', e => { if (e.key !== 'Escape') return; const d = [...document.querySelectorAll('dialog.pm-dlg5-d')].pop(); if (d && d._pmHost && !d.classList.contains('phone-role')) { e.stopPropagation(); d.close(); } }, true);
  P.remove = function () { if (this._pmHost) unhost(this); return remove.call(this); };
}
