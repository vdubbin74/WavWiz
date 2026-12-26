// HWMP-133 (Trevor, Dec 21 2026, 300% TV: the New alarm Radio picker and the Apply a scene picker opened the raw Windows / WebView2
// black-and-white dropdown that ran off the right edge on long station names).
// ONE themed in-app dropdown for every native <select> in Premium. The <select> stays in the page (visually hidden, still the value holder),
// so every existing .value read, change handler and test keeps working. A field-styled button shows the current choice and opens a dark
// frosted listbox that is clamped to the trigger / dialog width, cuts long names with an ellipsis, scrolls when long, and supports
// Arrow keys, Home / End, Enter / Space, Escape, Tab and outside-click.

const SEL = 'select:not([multiple]):not([size]):not([data-dd5-skip])';
let open = null;   // { sel, btn, menu, hi }

const labelOf = sel => { const o = sel.options[sel.selectedIndex]; return o ? o.textContent : ''; };
const enabled = sel => [...sel.options].map((o, i) => o.disabled || o.parentElement?.disabled ? -1 : i).filter(i => i >= 0);

function sync(sel) {
  const w = sel.__dd5; if (!w) return;
  const t = w.btn.querySelector('.dd5-t'); const lab = labelOf(sel);
  if (t.textContent !== lab) t.textContent = lab;
  t.title = lab;
  w.btn.disabled = sel.disabled;
  w.btn.classList.toggle('dd5-empty', !lab);
  if (open && open.sel === sel) paintHi();
}

function enhance(sel) {
  if (sel.__dd5 || sel.matches('[multiple],[size]')) return;
  const btn = document.createElement('button');
  btn.type = 'button'; btn.className = 'dd5-btn' + (sel.className ? ' ' + sel.className : '');
  btn.setAttribute('aria-haspopup', 'listbox'); btn.setAttribute('aria-expanded', 'false');
  const lab = sel.getAttribute('aria-label'); if (lab) btn.setAttribute('aria-label', lab);
  if (sel.title) btn.title = sel.title;
  btn.innerHTML = '<span class="dd5-t"></span><i class="dd5-c" aria-hidden="true">▾</i>';
  // keep the layout role of the select (width / flex) on the wrapper
  const wrap = document.createElement('span'); wrap.className = 'dd5';
  if (sel.classList.contains('sc5p')) wrap.classList.add('dd5-sc5p');
  if (sel.classList.contains('z5in')) wrap.classList.add('dd5-z5');
  sel.parentNode.insertBefore(wrap, sel);
  wrap.append(sel, btn);
  sel.classList.add('dd5-native'); sel.tabIndex = -1; sel.setAttribute('aria-hidden', 'true');
  sel.__dd5 = { wrap, btn };
  btn.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); if (open && open.sel === sel) close(); else show(sel); });
  btn.addEventListener('keydown', e => onBtnKey(e, sel));
  sel.addEventListener('change', () => sync(sel));
  sync(sel);
}

export function upgradeSelects(root = document) {
  if (root.matches?.(SEL)) enhance(root);
  root.querySelectorAll?.(SEL).forEach(enhance);
  // labels / option lists can change without a change event
  document.querySelectorAll('select.dd5-native').forEach(s => { if (!s.isConnected) return; sync(s); });
}

function hostOf(sel) {
  return sel.closest('.pm-pop, .pm-sheet-c, .glass, dialog, .spk-pop, .spk-sheet') || document.body;
}

function show(sel) {
  close();
  sync(sel);
  const btn = sel.__dd5.btn;
  const menu = document.createElement('div');
  menu.className = 'dd5-menu'; menu.setAttribute('role', 'listbox');
  const lab = sel.getAttribute('aria-label'); if (lab) menu.setAttribute('aria-label', lab);
  [...sel.options].forEach((o, i) => {
    const d = document.createElement('div');
    d.className = 'dd5-o' + (i === sel.selectedIndex ? ' on' : '') + (o.disabled ? ' off' : '');
    d.setAttribute('role', 'option'); d.dataset.i = String(i); d.setAttribute('aria-selected', String(i === sel.selectedIndex));
    const s = document.createElement('span'); s.textContent = o.textContent; s.title = o.textContent;
    d.append(s);
    if (i === sel.selectedIndex) { const k = document.createElement('i'); k.setAttribute('aria-hidden', 'true'); k.textContent = '✓'; d.append(k); }
    menu.append(d);
  });
  document.body.append(menu);
  open = { sel, btn, menu, hi: sel.selectedIndex >= 0 ? sel.selectedIndex : (enabled(sel)[0] ?? -1) };
  btn.setAttribute('aria-expanded', 'true'); btn.classList.add('open');
  place();
  paintHi(true);
  menu.addEventListener('pointerdown', e => e.preventDefault());   // keep focus on the button
  menu.addEventListener('click', e => { const o = e.target.closest('.dd5-o'); if (o && !o.classList.contains('off')) pick(+o.dataset.i); });
  menu.addEventListener('pointermove', e => { const o = e.target.closest('.dd5-o'); if (o && open) { open.hi = +o.dataset.i; paintHi(); } });
}

function place() {
  if (!open) return;
  const { sel, btn, menu } = open;
  const r = btn.getBoundingClientRect(), vw = innerWidth, vh = innerHeight, m = 8;
  const host = hostOf(sel).getBoundingClientRect();
  // width: at least the trigger, never wider than the dialog (or the window)
  const maxW = Math.max(120, Math.min(vw - 2 * m, host.width > 0 && host.width < vw ? host.right - m - Math.max(m, Math.min(r.left, host.left)) : vw - 2 * m));
  menu.style.maxWidth = maxW + 'px';
  menu.style.minWidth = Math.min(r.width, maxW) + 'px';
  menu.style.width = 'max-content';
  const w = menu.getBoundingClientRect().width;
  let left = r.left;
  const rightLimit = Math.min(vw - m, host.width > 0 && host.width < vw ? host.right - 6 : vw - m);
  if (left + w > rightLimit) left = rightLimit - w;
  if (left < m) left = m;
  menu.style.left = Math.round(left) + 'px';
  const below = vh - r.bottom - m - 4, above = r.top - m - 4;
  menu.style.maxHeight = Math.min(320, Math.max(below, above)) + 'px';
  const h = menu.getBoundingClientRect().height;
  if (below >= h || below >= above) { menu.style.top = Math.round(r.bottom + 4) + 'px'; menu.style.bottom = 'auto'; }
  else menu.style.top = Math.round(Math.max(m, r.top - 4 - h)) + 'px';
}

function paintHi(scroll) {
  if (!open) return;
  open.menu.querySelectorAll('.dd5-o').forEach(o => o.classList.toggle('hi', +o.dataset.i === open.hi));
  if (scroll) { const o = open.menu.querySelector('.dd5-o.hi') || open.menu.querySelector('.dd5-o.on'); o?.scrollIntoView({ block: 'nearest' }); }
}

function pick(i) {
  if (!open) return;
  const { sel, btn } = open;
  const changed = sel.selectedIndex !== i;
  sel.selectedIndex = i;
  sync(sel);
  close();
  btn.focus({ preventScroll: true });
  if (changed) { sel.dispatchEvent(new Event('input', { bubbles: true })); sel.dispatchEvent(new Event('change', { bubbles: true })); }
}

function close(focus) {
  if (!open) return;
  const { btn, menu } = open; open = null;
  menu.remove();
  btn.setAttribute('aria-expanded', 'false'); btn.classList.remove('open');
  if (focus && btn.isConnected) btn.focus({ preventScroll: true });
}

function move(dir) {
  const list = enabled(open.sel); if (!list.length) return;
  let k = list.indexOf(open.hi);
  k = k < 0 ? (dir > 0 ? 0 : list.length - 1) : Math.max(0, Math.min(list.length - 1, k + dir));
  open.hi = list[k]; paintHi(true);
}

function onBtnKey(e, sel) {
  const isOpen = open && open.sel === sel;
  if (!isOpen) {
    if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); show(sel); }
    return;
  }
  if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
  else if (e.key === 'Home') { e.preventDefault(); open.hi = enabled(sel)[0] ?? -1; paintHi(true); }
  else if (e.key === 'End') { e.preventDefault(); const l = enabled(sel); open.hi = l[l.length - 1] ?? -1; paintHi(true); }
  else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (open.hi >= 0) pick(open.hi); else close(true); }
  else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); }
  else if (e.key === 'Tab') close();
}

export function installSelect5() {
  upgradeSelects(document);
  let queued = false;
  new MutationObserver(() => {
    if (open && !open.sel.isConnected) close();
    if (queued) return; queued = true;
    requestAnimationFrame(() => { queued = false; upgradeSelects(document); });
  }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['selected', 'disabled', 'label'] });
  document.addEventListener('pointerdown', e => { if (open && !open.menu.contains(e.target) && !open.btn.contains(e.target)) close(); }, true);
  document.addEventListener('keydown', e => { if (open && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); } }, true);
  addEventListener('resize', () => close());
  document.addEventListener('scroll', e => { if (open && !open.menu.contains(e.target)) place(); }, true);
}
