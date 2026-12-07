// WavWiz 0.3.5 J9: the Library Radio tab - My stations, directory search, favorites, podcasts.
// F235: stations use the same tiles/list language as Artists / Albums (not bare radrow cards only).
// RADIO-2: directory results follow the same tiles/list toggle; right-click / long-press menu (no star/X buttons); drag to queue.
// 0.8.3: Genre / Country / + Add live in the Library header chip row (same slot as Home/Artists). The old Find stations
// form is gone; the Library search + those filters drive saved matches, then More stations. + Add opens a popover (PC)
// or sheet (phone) for a stream URL or podcast RSS. Pasting a URL in the search bar offers Play / Add as a top result.
import { h, api, toast } from './util.js';
import { canControl, MIME, dragInfo } from './ui.js';
import { pointerDropTarget } from './pdrag.js';
import { popAt } from './popover.js';
import { wsel } from './wwselect.js';
import { radioFinderView, pinCountries } from './radiofinder.js';
import { radioGridOn, savedStationTile, savedStationRow, wireStationChrome, stationArt, stationSub, stationTip, radioPlayGuard, radioPlayTip } from './radiostation.js';
import { moveStation, moveStationTo, moveForDrop, sortStations, isRadioFlipSort, gridDropIndex, dropLineRect } from './radorder.js';
import { loadLibPrefs, saveLibPrefs } from './libsort.js';

/** Normalize a stream URL so a saved station can be matched to a directory hit (trim, drop a trailing slash). */
export function normStationUrl(u) {
  return String(u || '').trim().replace(/\/+$/, '').toLowerCase();
}
/** True when this Radio Browser hit is already in My stations (same stream URL or station uuid). */
export function isSavedStation(hit, saved) {
  const urls = new Set(), uuids = new Set();
  for (const s of saved || []) {
    for (const u of [s.url, s.url_resolved]) { const n = normStationUrl(u); if (n) urls.add(n); }
    if (s.stationuuid) uuids.add(String(s.stationuuid));
  }
  if (hit?.stationuuid && uuids.has(String(hit.stationuuid))) return true;
  for (const u of [hit?.url, hit?.url_resolved]) { const n = normStationUrl(u); if (n && urls.has(n)) return true; }
  return false;
}
export const MORE_DEBOUNCE_MS = 350;

/** True when the whole string is a single http(s) URL (a pasted stream or feed, not a name). */
export function looksLikeHttpUrl(s) {
  const t = String(s || '').trim();
  if (!/^https?:\/\/\S+$/i.test(t)) return false;
  try { const u = new URL(t); return u.protocol === 'http:' || u.protocol === 'https:'; } catch { return false; }
}
/** Heuristic: path or query looks like a podcast RSS / Atom feed. */
export function looksLikePodcastRss(s) {
  try {
    const u = new URL(String(s || '').trim());
    const path = (u.pathname || '').toLowerCase();
    if (/\.(rss|xml|atom)$/i.test(path)) return true;
    if (/\/(feed|rss|atom|podcasts?)(\/|\.|$)/i.test(path)) return true;
    const fmt = u.searchParams.get('format') || '';
    if (/rss|xml|atom/i.test(fmt)) return true;
  } catch { /* not a URL */ }
  return false;
}
/** A fallback station name when the user only pastes a stream URL (host, minus a leading www). */
export function stationNameFromUrl(s) {
  try { return (new URL(String(s).trim()).hostname || 'Station').replace(/^www\./i, '') || 'Station'; }
  catch { return 'Station'; }
}

export function radioTab(S, act) {
  const mine = h('div', { class: 'radmine' }), finder = radioFinderView(S, act, { onSaved: () => drawMine() });
  const more = h('div', { class: 'radmore', hidden: true, 'aria-live': 'polite' });
  const paste = h('div', { class: 'radpaste', hidden: true });
  const findSec = h('section', { class: 'radcol radfind', hidden: true }, finder.el);
  const root = h('div', { class: 'radiotab2' },
    h('section', { class: 'radcol radsaved', 'aria-label': 'My stations' }, mine, paste, more),
    findSec);

  let filter = '';   // 0.6.9 #4 / 0.8.3: the Library search box filters My stations, then looks up the station directory
  let moreGen = 0, moreT = 0, moreQ = null, moreCount = null;
  let moreRows = [], moreReady = false;   // moreReady: the last directory lookup finished, so a tiles/list switch can repaint it
  let listsLoaded = false;

  async function addUrl(u) {
    if (looksLikePodcastRss(u)) {
      await api('/podcasts', { method: 'POST', body: { url: u } });
      toast('Podcast added');
      finder.reloadPods?.();
      syncFind();
      return 'podcast';
    }
    await api('/radio', { method: 'POST', body: { name: stationNameFromUrl(u), url: u } });
    toast('Station added');
    await drawMine();
    return 'station';
  }
  function openAdd(anchor) {
    const url = h('input', { type: 'url', class: 'grow', placeholder: 'Stream URL or podcast RSS', 'aria-label': 'Stream URL or podcast RSS' });
    const hint = h('p', { class: 'dim small radadd-hint' }, 'A stream address or a podcast RSS feed.');
    const paintHint = () => {
      const v = url.value.trim();
      hint.textContent = !looksLikeHttpUrl(v) ? 'A stream address or a podcast RSS feed.' : looksLikePodcastRss(v) ? 'This looks like a podcast feed.' : 'This looks like a stream.';
    };
    const go = async () => {
      const v = url.value.trim();
      if (!looksLikeHttpUrl(v)) { toast('Enter an http(s) address.', true); url.focus(); return; }
      try { await addUrl(v); pop.close('done'); } catch (e) { toast(e.message, true); }
    };
    url.addEventListener('input', paintHint);
    url.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); go(); } });
    const body = h('div', { class: 'radadd-pop' }, h('div', { class: 'field' }, url), hint, h('button', { type: 'button', class: 'btn primary', onclick: go }, 'Add'));
    const pop = popAt(anchor, body, { title: 'Add a station or podcast', cls: 'radadd-popwrap', initialFocus: url });
  }
  function paintChipState() {
    tag.classList.toggle('on', !!tag.value);
    country.classList.toggle('on', !!country.value);
  }
  function onChipFilter() { paintChipState(); drawMine(false); scheduleMore({ immediate: true }); }
  // 0.8.3 render fix: the closed chip says just "Genre" / "Country" until one is picked (so all three chips fit a 390px phone); the open list still starts with "Any genre" / "Any country".
  const tag = wsel({ 'aria-label': 'Genre', class: 'librad-chip librad-genre', onchange: onChipFilter }, h('option', { value: '', 'data-chip': 'Genre' }, 'Any genre'));
  const country = wsel({ 'aria-label': 'Country', class: 'librad-chip librad-country', onchange: onChipFilter }, h('option', { value: '', 'data-chip': 'Country' }, 'Any country'));
  const addBtn = h('button', { type: 'button', class: 'librad-chip librad-add', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', onclick: ev => { ev.stopPropagation(); openAdd(addBtn); } }, '+ Add');
  const chips = h('div', { class: 'tabs librad-chips', role: 'toolbar', 'aria-label': 'Radio filters' }, tag, country, canControl(S) ? addBtn : null);
  async function loadLists() {
    if (listsLoaded) return; listsLoaded = true;
    try {
      const tags = await api('/radio/finder/tags?limit=80');
      const keep = tag.value;
      tag.replaceChildren(h('option', { value: '', 'data-chip': 'Genre' }, 'Any genre'), ...(tags || []).map(t => h('option', { value: t.name }, t.name)));
      if (keep) tag.value = keep;
    } catch { listsLoaded = false; }
    try {
      const cs = await api('/radio/finder/countries');
      const keep = country.value;
      country.replaceChildren(h('option', { value: '', 'data-chip': 'Country' }, 'Any country'), ...pinCountries(cs).map(c => h('option', { value: c.code }, c.name || c.code)));
      if (keep) country.value = keep;
    } catch { listsLoaded = false; }
    paintChipState();
  }
  loadLists();
  function syncFind() {
    const has = !!(finder.el && finder.el.textContent && finder.el.textContent.trim());
    findSec.hidden = !has;
  }
  function savedMatches(r) {
    const q = filter.toLowerCase();
    if (q && !looksLikeHttpUrl(filter) && !`${r.name || ''} ${r.genre || ''} ${r.tags || ''}`.toLowerCase().includes(q)) return false;
    const tg = (tag.value || '').toLowerCase();
    if (tg) {
      const g = `${r.genre || ''} ${r.tags || ''}`.toLowerCase();
      if (!g.includes(tg)) return false;
    }
    const cc = (country.value || '').toLowerCase();
    if (cc) {
      const got = `${r.countrycode || ''} ${r.country || ''}`.toLowerCase();
      if (!got.trim() || !(got.split(/[\s,]+/).includes(cc) || got.includes(cc))) return false;
    }
    return true;
  }
  function isFiltering() { return !!(filter || tag.value || country.value); }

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
  // The Library toolbar dropdown (.libtools .libsort) is the only sort control. The old My Stations header dropdown was a leftover.
  // 0.8.3: "My stations · 37" lives on the Library count line (same spot as "1249 artists"), not a large in-content heading.
  let lastCounts = { shown: 0, all: 0, q: '', tag: '', country: '', more: null, filtering: false };
  function paintHeader(shown, all) {
    lastCounts = { shown, all, q: filter, tag: tag.value || '', country: country.value || '', more: moreCount, filtering: isFiltering() };
    try { root.dispatchEvent(new CustomEvent('wavwiz:radiocount', { bubbles: true, detail: lastCounts })); } catch { /* node */ }
  }
  async function drawMine(load = true) {
    let rows = S.radio || []; if (load) try { rows = S.radio = await api('/radio'); } catch { /* keep */ }
    const all = rows.length, q = filter, filtering = isFiltering();
    const ordered = viewRows();
    const shown = filtering ? ordered.filter(savedMatches) : ordered;
    const playing = S.now?.item?.kind === 'radio' ? S.now.item.refId : null;
    paintHeader(shown.length, all);
    const grid = radioGridOn();
    const gripOn = canEdit() && !filtering && all >= 2 && handlesOk();
    const canReorder = canEdit() && !filtering && all >= 2;
    const opts = { S, act, onChange: () => drawMine(true) };
    const list = shown.length
      ? h('ul', { class: (grid ? 'tilegrid tg-radio' : 'list') + (gripOn ? ' rad-ord' : '') }, shown.map((r, i) => {
          const rec = Object.assign({}, r, { _i: filtering ? -1 : i, _n: filtering ? 0 : all, _filtered: filtering, _grip: gripOn, _onMove: how => moveHow(i, how) });
          return grid ? savedStationTile(rec, playing, opts) : savedStationRow(rec, playing, opts);
        }))
      : h('p', { class: 'dim radnone' }, filtering && all ? `No saved station matches “${filter || (tag.value || country.value)}”.` : 'No saved stations yet. Search above, or use + Add for a stream address.');
    mine.replaceChildren(list);
    dropOff?.(); dropOff = null;
    if (canReorder) attachStationReorder(list);
    finder.setSavedUrls?.(new Set(rows.map(r => r.url).filter(Boolean)));
    paintPaste();
    syncFind();
    refreshMore();   // a tiles / list switch re-lays the More stations too
  }
  // Reorder is a drop on this list (same payload the Queue and zones already accept), so a tile drag can go either way.
  // List rows: the ⋮⋮ handle still rearranges with a pointer drag; the rest of the row drags to the Queue or back onto the list.
  // Phone / TV: no grip; a long-press then move uses the pointer path (a still long-press stays the Move menu).
  function attachStationReorder(list) {
    const grid = list.classList.contains('tilegrid') || list.classList.contains('tg-radio');
    const zoom = () => Number(getComputedStyle(document.documentElement).zoom) || 1;
    const itemsOf = () => [...list.querySelectorAll(':scope > [data-station]')];
    const fromId = () => { const id = dragInfo.ref?.id; return id == null ? -1 : allIds().indexOf(id); };
    const acceptRef = ref => canEdit() && !isFiltering() && ref?.kind === 'radio' && ref.id != null && allIds().includes(ref.id);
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
      if (ev.button > 0 || dragging || !canEdit() || isFiltering()) return;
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
  window.addEventListener('wavwiz:radio', () => { if (!dragging && Date.now() > ignoreEv) drawMine(true); });

  // 0.8.3 render fix: "More stations" (directory hits) use the same tile / row chrome as My stations. Tiles: art with the play overlay and a small
  // save heart, name and tags under it. List: the saved-station row (art, name, sub line) with a heart and ▶. Right-click / long-press / drag as before.
  const afterMoreChange = async () => { await drawMine(true); refreshMore(); };
  const saveHit = async (r, ev) => {
    ev?.stopPropagation?.();
    try { await api('/radio/finder/save', { method: 'POST', body: r }); toast('Saved to your stations'); await afterMoreChange(); }
    catch (e) { toast(e.message, true); }
  };
  const saveHeart = r => h('button', { type: 'button', class: 'heart radmore-save', 'aria-label': 'Save ' + (r.name || 'station'), title: 'Save to My stations', onclick: ev => saveHit(r, ev) }, '♡');
  const safeArt = (r, size, cls) => { try { return stationArt(r, size, cls); } catch { return h('div', { class: 'cover ' + cls, 'aria-hidden': 'true' }, '📻'); } };
  const playHit = r => {   // Play never saves first
    const url = r.url || r.url_resolved || '';
    return radioPlayGuard(async () => {
      try { await act('/stream/play', { kind: 'url', url, name: r.name || 'Station' }); toast('Playing ' + (r.name || '')); }
      catch (e) { toast(e.message, true); }
    });
  };
  function moreTile(r) {
    const can = canControl(S);
    const el = h('li', { class: 'tile radtile radmore-tile', 'data-station-uuid': r.stationuuid || '', title: stationTip(r) },
      h('div', { class: 'tileart' }, safeArt(r, 384, 'lg'),
        can ? h('button', { type: 'button', class: 'tileplay', 'aria-label': 'Play ' + (r.name || 'station'), title: radioPlayTip(r.name), onclick: playHit(r) }, '▶') : null,
        can ? saveHeart(r) : null),
      h('div', { class: 't1 ell rad-t1' }, r.name || 'Station'),
      h('div', { class: 't2 ell rad-t2' }, stationSub(r)));
    wireStationChrome(el, r, { S, act, onChange: afterMoreChange, saved: false });
    return el;
  }
  function moreRow(r) {
    const can = canControl(S);
    const el = h('li', { class: 'item radrow radmore-row', 'data-station-uuid': r.stationuuid || '', title: stationTip(r) },
      safeArt(r, 160, 'sm'),
      h('div', { class: 't', style: 'min-width:0' },
        h('div', { class: 't1 ell rad-t1' }, r.name || 'Station'),
        h('div', { class: 't2 ell rad-t2' }, stationSub(r))),
      can ? saveHeart(r) : null,
      can ? h('button', { class: 'btn primary', type: 'button', 'aria-label': 'Play ' + (r.name || 'station'), title: radioPlayTip(r.name), onclick: playHit(r) }, '▶') : null);
    wireStationChrome(el, r, { S, act, onChange: afterMoreChange, saved: false });
    return el;
  }
  function paintMore(rows, err) {
    const kids = [h('div', { class: 'sec' }, 'More stations')];
    if (err) kids.push(h('p', { class: 'dim radmore-msg', role: 'status' }, "Couldn't reach the station directory."));
    else if (!rows.length) kids.push(h('p', { class: 'dim radmore-msg', role: 'status' }, 'No more stations found.'));
    else if (radioGridOn()) kids.push(h('ul', { class: 'tilegrid tg-radio radfind-grid' }, rows.map(moreTile)));
    else kids.push(h('ul', { class: 'list radmore-list' }, rows.map(moreRow)));
    moreCount = err ? null : rows.length;
    more.replaceChildren(...kids); more.hidden = false;
    paintHeader(lastCounts.shown, lastCounts.all);
  }
  const visibleMore = () => moreRows.filter(r => !isSavedStation(r, S.radio || []));
  function refreshMore() { if (moreReady && !more.hidden && wantsMore()) paintMore(visibleMore()); }
  async function findMore(q, tagV, countryV, gen) {
    let rows;
    try { rows = await api(`/radio/finder/search?name=${encodeURIComponent(q)}&tag=${encodeURIComponent(tagV)}&country=${encodeURIComponent(countryV)}`); }
    catch { if (gen !== moreGen) return; paintMore([], true); return; }
    if (gen !== moreGen) return;
    moreRows = rows || [];
    paintMore(visibleMore()); moreReady = true;
  }
  function moreKey() { return [filter, tag.value || '', country.value || ''].join('\u001f'); }
  function wantsMore() { return filter.length >= 2 || !!tag.value || !!country.value; }
  function hideMore() { moreGen++; moreReady = false; more.hidden = true; more.replaceChildren(); moreCount = null; paintHeader(lastCounts.shown, lastCounts.all); }
  function scheduleMore({ immediate } = {}) {
    const key = moreKey();
    if (!immediate && key === moreQ) return;
    clearTimeout(moreT);
    moreQ = key;
    if (!wantsMore()) { hideMore(); return; }
    more.hidden = false; moreReady = false;
    more.replaceChildren(h('div', { class: 'sec' }, 'More stations'), h('p', { class: 'dim radmore-msg', role: 'status' }, 'Searching stations…'));
    const gen = ++moreGen, q = filter, tg = tag.value || '', co = country.value || '';
    const run = () => findMore(q, tg, co, gen);
    if (immediate) run(); else moreT = setTimeout(run, MORE_DEBOUNCE_MS);
  }
  function paintPaste() {
    if (!looksLikeHttpUrl(filter)) { paste.hidden = true; paste.replaceChildren(); return; }
    const u = filter, rss = looksLikePodcastRss(u), can = canControl(S);
    const play = radioPlayGuard(async () => {
      try { await act('/stream/play', { kind: 'url', url: u, name: stationNameFromUrl(u) }); toast('Playing'); }
      catch (e) { toast(e.message, true); }
    });
    const add = async ev => { ev?.stopPropagation?.(); try { await addUrl(u); } catch (e) { toast(e.message, true); } };
    paste.replaceChildren(h('div', { class: 'card row radpaste-row' },
      h('div', { class: 'grow', style: 'min-width:0' },
        h('b', { class: 'ell' }, rss ? 'Add this podcast feed' : 'Add this stream'),
        h('div', { class: 'dim small ell' }, u)),
      can ? h('div', { class: 'radmore-acts' },
        rss ? null : h('button', { type: 'button', class: 'btn primary', 'aria-label': 'Play this stream', onclick: play }, 'Play'),
        h('button', { type: 'button', class: 'btn', 'aria-label': rss ? 'Add this podcast' : 'Add this station', onclick: add }, rss ? 'Add podcast' : 'Add station')) : null));
    paste.hidden = false;
  }
  function setFilter(q) { filter = String(q || '').trim(); paintPaste(); scheduleMore(); }

  return { el: root, reload: async () => { const p = drawMine(); finder.reload(); await p; syncFind(); return p; }, setFilter, counts: () => lastCounts, chips: () => chips };
}
