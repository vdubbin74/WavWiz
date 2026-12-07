// WavWiz 0.3.5 J9: the Library Radio tab - My stations next to the finder (search, Save, favorites, podcasts with episodes folding out).
// F235: stations use the same tiles/list language as Artists / Albums (not bare radrow cards only).
// RADIO-1 (Nov 9 2026): one column - My stations first (Library tiles/list), then quiet "+ Add station" / "+ Add podcast"
// toggles (forms stay collapsed until asked), then the full-width finder (search + genre + country) below.
// RADIO-2: Find stations follows the same tiles/list toggle; right-click / long-press menu (no star/X buttons); drag to queue.
import { h, api, toast } from './util.js';
import { canControl, MIME, dragInfo } from './ui.js';
import { pointerDropTarget } from './pdrag.js';
import { radioFinderView } from './radiofinder.js';
import { radioGridOn, savedStationTile, savedStationRow } from './radiostation.js';
import { moveStation, moveStationTo, moveForDrop, sortStations, isRadioFlipSort, gridDropIndex, dropLineRect } from './radorder.js';
import { loadLibPrefs, saveLibPrefs, SORTS } from './libsort.js';
import { openCtx } from './ctxmenu.js';

/** Pure (0.8.2): the sort choice the standalone Radio page shows, from the saved Library prefs: the key, its label, and whether A-Z / Z-A applies (not for My order). */
export function radioSortState(p) {
  const opts = SORTS.radio, key = opts.some(([v]) => v === p?.sort?.radio) ? p.sort.radio : 'custom';
  return { key, label: opts.find(([v]) => v === key)[1], canFlip: key !== 'custom', flip: key !== 'custom' && !!p?.flip?.radio, opts };
}
/** Pure (0.8.2): the Library prefs after picking sort `key` (My order clears the reverse flag, like the Library toolbar), or after toggling the reverse flag. */
export function withRadioSort(p, key) { const q = { ...p, sort: { ...(p?.sort || {}), radio: key }, flip: { ...(p?.flip || {}) } }; if (key === 'custom') q.flip.radio = false; return q; }
export function withRadioFlip(p) { return { ...p, flip: { ...(p?.flip || {}), radio: !p?.flip?.radio } }; }

/** opts.standalone: the Radio page opened from the menu / tab bar on a narrow window or phone (not hosted in the Library, so no Library toolbar): it carries its own Sort control. */
export function radioTab(S, act, { standalone = false } = {}) {
  const mine = h('div', { class: 'radmine' }), finder = radioFinderView(S, act, { onSaved: () => drawMine() });
  const adds = h('div', { class: 'radadd' });
  const root = h('div', { class: 'radiotab2' + (standalone ? ' radstandalone' : '') },
    h('section', { class: 'radcol radsaved', 'aria-label': 'My stations' }, h('div', { class: 'sec radsaved-h' }, h('span', { class: 'radsaved-t' }, 'My stations ', h('span', { class: 'cnt' })), h('span', { class: 'radsaved-acts' })), mine, adds),
    h('section', { class: 'radcol radfind' }, finder.el));

  let openKey = null; let filter = '';   // 0.6.9 #4: the Library search box filters My stations by name / genre
  function drawAdds() {
    if (!canControl(S)) { adds.replaceChildren(); return; }
    const forms = {
      station: () => {
        const name = h('input', { type: 'text', placeholder: 'Station name', maxlength: 80, 'aria-label': 'Station name' });
        const url = h('input', { type: 'url', placeholder: 'https://… stream address', class: 'grow', 'aria-label': 'Stream address' });
        const go = async () => { try { await api('/radio', { method: 'POST', body: { name: name.value, url: url.value } }); openKey = null; drawMine(); } catch (e) { toast(e.message, true); } };
        url.addEventListener('keydown', ev => { if (ev.key === 'Enter') go(); });
        return h('div', { class: 'card radform', id: 'radform-station' }, h('div', { class: 'sec' }, 'Add a station'),
          h('div', { class: 'field' }, name), h('div', { class: 'row wrap' }, url, h('button', { class: 'btn primary', onclick: go }, 'Add')));
      },
      podcast: () => {
        const url = h('input', { type: 'url', placeholder: 'Podcast RSS URL', class: 'grow', 'aria-label': 'Podcast RSS URL' });
        const go = async () => { try { await api('/podcasts', { method: 'POST', body: { url: url.value } }); openKey = null; drawAdds(); finder.reloadPods(); } catch (e) { toast(e.message, true); } };
        url.addEventListener('keydown', ev => { if (ev.key === 'Enter') go(); });
        return h('div', { class: 'card radform', id: 'radform-podcast' }, h('div', { class: 'sec' }, 'Add a podcast'),
          h('div', { class: 'row wrap' }, url, h('button', { class: 'btn primary', onclick: go }, 'Add feed')));
      },
    };
    const toggle = (k, label) => h('button', { type: 'button', class: 'btn sm quiet', 'data-radadd': k, 'aria-expanded': String(openKey === k), 'aria-controls': 'radform-' + k,
      onclick: () => { openKey = openKey === k ? null : k; drawAdds(); adds.querySelector('.radform input')?.focus({ preventScroll: true }); } }, (openKey === k ? '− ' : '+ ') + label);
    adds.replaceChildren(h('div', { class: 'radadd-btns' }, toggle('station', 'Add station'), toggle('podcast', 'Add podcast')), openKey ? forms[openKey]() : '');
  }

  const canEdit = () => canControl(S);
  let dragging = false, ignoreEv = 0, dropOff = null;
  const radioView = () => { const p = loadLibPrefs(); const key = p.sort?.radio || 'custom'; return { key, flip: isRadioFlipSort(key) && !!p.flip?.radio }; };
  const viewRows = () => { const { key, flip } = radioView(); return sortStations(S.radio || [], key, flip); };
  const allIds = () => viewRows().map(r => r.id);
  function adoptMyOrder() {
    const p = loadLibPrefs();
    if (p.sort?.radio === 'custom' && !p.flip?.radio) return false;
    p.sort = { ...p.sort, radio: 'custom' }; p.flip = { ...p.flip, radio: false };
    saveLibPrefs(p);
    return true;
  }
  const handlesOk = () => { const c = document.documentElement.classList; return !c.contains('handset') && !c.contains('tv'); };   // 0.8.1 t2732u: no drag handles on a real phone or TV — the row menu moves stations there
  async function putOrder(ids) {
    ignoreEv = Date.now() + 1000; S.radio = ids.map(id => (S.radio || []).find(r => r.id === id)).filter(Boolean);
    const switched = adoptMyOrder();
    drawMine(false);
    try { await api('/radio/order', { method: 'PUT', body: { order: ids } }); }
    catch (e) { toast(e.message, true); try { S.radio = await api('/radio'); } catch { /* keep */ } drawMine(false); }
    if (switched) try { window.dispatchEvent(new CustomEvent('wavwiz:libprefs')); } catch { /* node */ }
  }
  function moveHow(i, how) { const next = moveStation(allIds(), i, how); if (next !== S.radio && next.join() !== allIds().join()) putOrder(next); }
  // Hosted in the Library: the Library toolbar dropdown (.libtools .libsort) is the only sort control. The standalone page (no Library toolbar around it)
  // carries the same Sort dropdown + A-Z / Z-A chip in its header, reading and writing the same saved Library prefs, so both always agree.
  function saveSort(next) { saveLibPrefs(next); try { window.dispatchEvent(new CustomEvent('wavwiz:libprefs')); } catch { /* node */ } }
  function sortControls() {
    const st = radioSortState(loadLibPrefs());
    const dd = h('button', { type: 'button', class: 'wwdd libsort', 'aria-label': 'Sort', 'aria-haspopup': 'menu', title: 'Sort' }, h('span', { class: 'wwdd-t' }, st.label), h('span', { class: 'wwdd-c', 'aria-hidden': 'true' }, '▾'));
    dd.onclick = () => { const r = dd.getBoundingClientRect(); openCtx(r.left, r.bottom + 2, st.opts.map(([v, t]) => ({ id: 'dd:' + v, label: (v === st.key ? '✓ ' : '') + t, onclick: () => saveSort(withRadioSort(loadLibPrefs(), v)) })), { label: 'Sort', from: dd }); };
    const flip = st.canFlip ? h('button', { type: 'button', class: 'chipbtn libflip' + (st.flip ? ' on' : ''), 'aria-pressed': String(st.flip), title: st.flip ? 'Reversed - tap for the normal order' : 'Tap to reverse the order', onclick: () => saveSort(withRadioFlip(loadLibPrefs())) }, st.flip ? 'Z–A ↑' : 'A–Z ↓') : null;
    return [dd, flip].filter(Boolean);
  }
  function paintHeader(shown, all, q) {
    const cnt = root.querySelector('.radsaved-h .cnt'); if (cnt) cnt.textContent = q ? `${shown} of ${all}` : String(all);
    const acts = root.querySelector('.radsaved-acts'); if (acts) acts.replaceChildren(...(standalone && all >= 2 ? sortControls() : []));
  }
  async function drawMine(load = true) {
    let rows = S.radio || []; if (load) try { rows = S.radio = await api('/radio'); } catch { /* keep */ }
    const all = rows.length, q = filter.toLowerCase();
    const ordered = viewRows();
    const shown = q ? ordered.filter(r => `${r.name || ''} ${r.genre || ''} ${r.tags || ''}`.toLowerCase().includes(q)) : ordered;
    const playing = S.now?.item?.kind === 'radio' ? S.now.item.refId : null;
    paintHeader(shown.length, all, q);
    const grid = radioGridOn();
    const gripOn = canEdit() && !q && all >= 2 && handlesOk();
    const canReorder = canEdit() && !q && all >= 2;
    const opts = { S, act, onChange: () => drawMine(true) };
    const list = shown.length
      ? h('ul', { class: (grid ? 'tilegrid tg-radio' : 'list') + (gripOn ? ' rad-ord' : '') }, shown.map((r, i) => {
          const rec = Object.assign({}, r, { _i: q ? -1 : i, _n: q ? 0 : all, _filtered: !!q, _grip: gripOn, _onMove: how => moveHow(i, how) });
          return grid ? savedStationTile(rec, playing, opts) : savedStationRow(rec, playing, opts);
        }))
      : h('p', { class: 'dim radnone' }, q && all ? `No saved station matches “${filter}”.` : 'No saved stations yet. Find one below, or add a stream address.');
    mine.replaceChildren(list);
    dropOff?.(); dropOff = null;
    if (canReorder) attachStationReorder(list);
    drawAdds();
    finder.setSavedUrls?.(new Set(rows.map(r => r.url).filter(Boolean)));
  }
  // Reorder is a drop on this list (same payload the Queue and zones already accept), so a tile drag can go either way.
  // List rows: the ⋮⋮ handle still rearranges with a pointer drag; the rest of the row drags to the Queue or back onto the list.
  // Phone / TV: no grip; a long-press then move uses the pointer path (a still long-press stays the Move menu).
  function attachStationReorder(list) {
    const grid = list.classList.contains('tilegrid') || list.classList.contains('tg-radio');
    const zoom = () => Number(getComputedStyle(document.documentElement).zoom) || 1;
    const itemsOf = () => [...list.querySelectorAll(':scope > [data-station]')];
    const fromId = () => { const id = dragInfo.ref?.id; return id == null ? -1 : allIds().indexOf(id); };
    const acceptRef = ref => canEdit() && !filter && ref?.kind === 'radio' && ref.id != null && allIds().includes(ref.id);
    let line = null;
    const hideLine = () => { line?.remove(); line = null; };
    const showLine = (x, y, from) => {
      const items = itemsOf(), boxes = items.map(el => el.getBoundingClientRect());
      const t = gridDropIndex(boxes, x, y), mv = from >= 0 ? moveForDrop(from, t, boxes.length) : null;
      if (!line) { line = h('div', { class: 'rad-ins', 'aria-hidden': 'true' }); document.body.append(line); }
      const rec = dropLineRect(boxes, t, { grid, x, y, list: list.getBoundingClientRect() });
      if (!rec) { line.hidden = true; return { t, mv }; }
      const z = zoom();
      line.classList.toggle('vert', !!rec.vertical);
      line.style.left = rec.left / z + 'px'; line.style.top = rec.top / z + 'px';
      line.style.width = rec.width / z + 'px'; line.style.height = rec.height / z + 'px';
      line.classList.toggle('noop', !mv); line.hidden = false;
      return { t, mv };
    };
    const applyDrop = (x, y) => {
      const from = fromId(); if (from < 0) { hideLine(); return; }
      const { mv } = showLine(x, y, from); hideLine();
      if (mv) putOrder(moveStationTo(allIds(), mv.from, mv.to));
    };

    dropOff = pointerDropTarget(list, {
      accept: p => acceptRef(p?.ref),
      over: (p, x, y) => showLine(x, y, fromId()),
      leave: () => hideLine(),
      drop: (p, x, y) => applyDrop(x, y),
    });

    list.addEventListener('dragover', ev => {
      const ref = dragInfo.ref; if (!acceptRef(ref)) return;
      ev.preventDefault(); ev.dataTransfer.dropEffect = 'move';
      showLine(ev.clientX, ev.clientY, fromId());
    });
    list.addEventListener('dragleave', ev => { if (!list.contains(ev.relatedTarget)) hideLine(); });
    list.addEventListener('drop', ev => {
      const raw = ev.dataTransfer?.getData(MIME);
      let ref = dragInfo.ref;
      if (raw) try { ref = JSON.parse(raw); } catch { /* keep dragInfo */ }
      if (!acceptRef(ref)) return;
      ev.preventDefault(); ev.stopPropagation();
      applyDrop(ev.clientX, ev.clientY);
    });
    list.addEventListener('dragend', hideLine);

    // Desktop list rows: drag the ⋮⋮ handle to reorder (the rest of the row is the library drag).
    list.addEventListener('pointerdown', ev => {
      if (ev.button > 0 || dragging || !canEdit() || filter) return;
      const grip = ev.target.closest('.radgrip'); if (!grip) return;
      const row = grip.closest('[data-station]'); if (!row || !list.contains(row)) return;
      ev.preventDefault(); ev.stopPropagation();
      const startX = ev.clientX, startY = ev.clientY, pid = ev.pointerId;
      const from = itemsOf().indexOf(row); if (from < 0) return;
      let moved = false, dest = null, ghost = null;
      const move = ev2 => {
        if (ev2.pointerId !== pid) return;
        const x = ev2.clientX, y = ev2.clientY;
        if (!moved && Math.hypot(x - startX, y - startY) < 5) return;
        if (!moved) {
          moved = dragging = true; row.classList.add('rad-dragging');
          try { grip.setPointerCapture(pid); } catch { /* */ }
          const title = row.querySelector('.rad-t1')?.textContent || 'Station';
          ghost = h('div', { class: 'dragghost rad-ghost' }, h('div', { class: 'dg-t' }, h('b', { class: 'ell' }, title)));
          document.body.append(ghost);
        }
        ev2.preventDefault();
        const z = zoom(); ghost.style.left = (x / z + 12) + 'px'; ghost.style.top = (y / z + 12) + 'px';
        dest = showLine(x, y, from).mv;
      };
      const end = ev2 => {
        if (ev2 && ev2.pointerId !== pid) return;
        removeEventListener('pointermove', move, true); removeEventListener('pointerup', end, true); removeEventListener('pointercancel', end, true);
        try { grip.releasePointerCapture(pid); } catch { /* */ }
        ghost?.remove(); hideLine(); row.classList.remove('rad-dragging'); dragging = false;
        if (moved && dest) putOrder(moveStationTo(allIds(), dest.from, dest.to));
      };
      addEventListener('pointermove', move, true); addEventListener('pointerup', end, true); addEventListener('pointercancel', end, true);
    });
  }
  if (standalone) window.addEventListener('wavwiz:libprefs', () => { if (!dragging) drawMine(false); });   // the Sort changed here or in the Library
  window.addEventListener('wavwiz:radio', () => { if (!dragging && Date.now() > ignoreEv) drawMine(true); });
  return { el: root, reload: () => { drawMine(); finder.reload(); }, setFilter: q => { filter = String(q || '').trim(); } };
}
