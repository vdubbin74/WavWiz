// WavWiz 0.3.5 J9: the Library Radio tab - My stations next to the finder (search, Save, favorites, podcasts with episodes folding out).
// F235: stations use the same tiles/list language as Artists / Albums (not bare radrow cards only).
// RADIO-1 (Nov 9 2026): one column - My stations first (Library tiles/list), then quiet "+ Add station" / "+ Add podcast"
// toggles (forms stay collapsed until asked), then the full-width finder (search + genre + country) below.
// RADIO-2: Find stations follows the same tiles/list toggle; right-click / long-press menu (no star/X buttons); drag to queue.
import { h, api, toast } from './util.js';
import { canControl } from './ui.js';
import { openCtx } from './ctxmenu.js';
import { radioFinderView } from './radiofinder.js';
import { radioGridOn, savedStationTile, savedStationRow } from './radiostation.js';
import { moveStation, moveStationTo, moveForDrop, sortStations, isRadioFlipSort, RADIO_SORTS, gridDropIndex } from './radorder.js';
import { loadLibPrefs, saveLibPrefs } from './libsort.js';

export function radioTab(S, act) {
  const mine = h('div', { class: 'radmine' }), finder = radioFinderView(S, act, { onSaved: () => drawMine() });
  const adds = h('div', { class: 'radadd' });
  const root = h('div', { class: 'radiotab2' },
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
  let dragging = false, ignoreEv = 0;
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
  function setRadioSort(v) {
    const p = loadLibPrefs();
    p.sort = { ...p.sort, radio: v };
    if (v === 'custom') p.flip = { ...p.flip, radio: false };
    saveLibPrefs(p);
    try { window.dispatchEvent(new CustomEvent('wavwiz:libprefs')); } catch { /* node */ }
    drawMine(false);
  }
  function toggleRadioFlip() {
    const p = loadLibPrefs();
    p.flip = { ...p.flip, radio: !p.flip?.radio };
    saveLibPrefs(p);
    try { window.dispatchEvent(new CustomEvent('wavwiz:libprefs')); } catch { /* node */ }
    drawMine(false);
  }
  function paintHeader(shown, all, q) {
    const cnt = root.querySelector('.radsaved-h .cnt'); if (cnt) cnt.textContent = q ? `${shown} of ${all}` : String(all);
    const acts = root.querySelector('.radsaved-acts'); if (!acts) return;
    // Phone / TV Radio is its own page (no Library sort bar). Desktop already has the Name ▾ control in .libtools.
    const { key, flip } = radioView();
    const lab = (RADIO_SORTS.find(([v]) => v === key) || RADIO_SORTS[0])[1];
    const sel = h('button', { type: 'button', class: 'wwdd libsort rad-libsort', 'aria-label': 'Sort', 'aria-haspopup': 'menu', title: 'Sort' },
      h('span', { class: 'wwdd-t' }, lab), h('span', { class: 'wwdd-c', 'aria-hidden': 'true' }, '▾'));
    sel.onclick = ev => { ev.stopPropagation(); const r = sel.getBoundingClientRect();
      openCtx(r.left, r.bottom + 2, RADIO_SORTS.map(([v, t]) => ({ id: 'dd:' + v, label: (v === key ? '✓ ' : '') + t, onclick: () => setRadioSort(v) })), { label: 'Sort', from: sel }); };
    const flipBtn = isRadioFlipSort(key) ? h('button', { type: 'button', class: 'chipbtn libflip rad-libflip' + (flip ? ' on' : ''), 'aria-pressed': String(flip), title: flip ? 'Reversed - tap for the normal order' : 'Tap to reverse the order', onclick: ev => { ev.stopPropagation(); toggleRadioFlip(); } }, flip ? 'Z–A ↑' : 'A–Z ↓') : null;
    acts.replaceChildren(sel, flipBtn || '');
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
    const opts = { S, act, onChange: () => drawMine(true) };
    const list = shown.length
      ? h('ul', { class: (grid ? 'tilegrid tg-radio' : 'list') + (gripOn ? ' rad-ord' : '') }, shown.map((r, i) => {
          const rec = Object.assign({}, r, { _i: q ? -1 : i, _n: q ? 0 : all, _filtered: !!q, _grip: gripOn, _onMove: how => moveHow(i, how) });
          return grid ? savedStationTile(rec, playing, opts) : savedStationRow(rec, playing, opts);
        }))
      : h('p', { class: 'dim radnone' }, q && all ? `No saved station matches “${filter}”.` : 'No saved stations yet. Find one below, or add a stream address.');
    mine.replaceChildren(list);
    if (gripOn) attachStationReorder(list);
    drawAdds();
    finder.setSavedUrls?.(new Set(rows.map(r => r.url).filter(Boolean)));
  }
  // Desktop / browser: on tiles, drag the whole tile to reorder (a click still plays via ▶). On list rows, drag the ⋮⋮ handle (the rest of the row still drags to the queue). Phone and TV use the Move menu.
  function attachStationReorder(list) {
    list.addEventListener('pointerdown', ev => {
      if (ev.button > 0 || dragging || !canEdit() || filter) return;
      const grid = list.classList.contains('tilegrid') || list.classList.contains('tg-radio');
      let row, handle;
      if (grid) {
        if (ev.target.closest('button, a, .tileplay')) return;
        row = ev.target.closest('.radtile[data-station]'); handle = row;
      } else {
        const grip = ev.target.closest('.radgrip'); if (!grip) return;
        row = grip.closest('[data-station]'); handle = grip;
        ev.preventDefault(); ev.stopPropagation();
      }
      if (!row || !handle || !list.contains(row)) return;
      const startX = ev.clientX, startY = ev.clientY, pid = ev.pointerId;
      const items = () => [...list.querySelectorAll(':scope > [data-station]')];
      const from = items().indexOf(row); if (from < 0) return;
      let moved = false, dest = null, ghost = null, line = null;
      const zoom = () => Number(getComputedStyle(document.documentElement).zoom) || 1;
      const allBoxes = () => items().map(el => el.getBoundingClientRect());
      const place = (x, y) => {
        const boxes = allBoxes(), t = gridDropIndex(boxes, x, y), mv = moveForDrop(from, t, boxes.length);
        dest = mv; if (!line) { line = h('div', { class: 'rad-ins', 'aria-hidden': 'true' }); document.body.append(line); }
        const z = zoom(), gap = boxes[t]?.top ?? boxes.at(-1)?.bottom ?? y, lr = list.getBoundingClientRect();
        line.style.left = Math.max(lr.left, 0) / z + 'px'; line.style.width = Math.max(0, lr.width) / z + 'px';
        line.style.top = gap / z + 'px'; line.classList.toggle('noop', !mv); line.hidden = false;
      };
      const move = ev2 => {
        if (ev2.pointerId !== pid) return;
        const x = ev2.clientX, y = ev2.clientY;
        if (!moved && Math.hypot(x - startX, y - startY) < 5) return;
        if (!moved) {
          moved = dragging = true; row.classList.add('rad-dragging');
          try { handle.setPointerCapture(pid); } catch { /* */ }
          const title = row.querySelector('.rad-t1')?.textContent || 'Station';
          ghost = h('div', { class: 'dragghost rad-ghost' }, h('div', { class: 'dg-t' }, h('b', { class: 'ell' }, title)));
          document.body.append(ghost);
        }
        ev2.preventDefault();
        const z = zoom(); ghost.style.left = (x / z + 12) + 'px'; ghost.style.top = (y / z + 12) + 'px';
        place(x, y);
      };
      const end = ev2 => {
        if (ev2 && ev2.pointerId !== pid) return;
        removeEventListener('pointermove', move, true); removeEventListener('pointerup', end, true); removeEventListener('pointercancel', end, true);
        try { handle.releasePointerCapture(pid); } catch { /* */ }
        ghost?.remove(); line?.remove(); row.classList.remove('rad-dragging'); dragging = false;
        if (moved && dest) putOrder(moveStationTo(allIds(), dest.from, dest.to));
      };
      addEventListener('pointermove', move, true); addEventListener('pointerup', end, true); addEventListener('pointercancel', end, true);
    });
  }
  window.addEventListener('wavwiz:radio', () => { if (!dragging && Date.now() > ignoreEv) drawMine(true); });
  return { el: root, reload: () => { drawMine(); finder.reload(); }, setFilter: q => { filter = String(q || '').trim(); } };
}
