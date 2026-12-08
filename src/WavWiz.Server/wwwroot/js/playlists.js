import { h, api, toast, dialog, fmtTime, fmtDur, ask } from './util.js';
import { cover, coverGlyph, trackArt, isLive } from './art.js';
import { openSmartEditor, ruleSummary } from './smartpl.js';
import { popAt } from './popover.js';
import { canControl, dropTarget, playNext, addToQueue, MIME, longPress } from './ui.js';
import { attachCtx, openCtx } from './ctxmenu.js';
import { isFav, toggleFav } from './fav.js';
import { attachPlaylistReorder, movePlaylistItems, playlistMenuItems, playlistItemRef } from './plorder.js';
import { chooseFile, attachDropImport, openPlaylistMenu, ico, pill } from './plimport.js';
import { openSongSheet } from './songsheet.js';
import { genNode } from './gencover.js';
import { bindSelectable, isSelected, selActive, toggleSel } from './selection.js';

/** Remembered Playlists header chip (Playlists / Smart), same idea as the Library source tab. */
export const LIB_PLKIND_KEY = 'wavwiz.libPlKind';
export const loadPlKind = (store = globalThis.localStorage) => { try { const k = store?.getItem(LIB_PLKIND_KEY); return k === 'smart' ? 'smart' : 'playlists'; } catch { return 'playlists'; } };
export const savePlKind = (k, store = globalThis.localStorage) => { try { store?.setItem(LIB_PLKIND_KEY, k === 'smart' ? 'smart' : 'playlists'); } catch { /* private mode */ } };

/** Saved playlists: create, play, rename, delete, add by drag/menu, and reorder / remove songs (drag the grip on any device, with auto-scroll; ▲▼ stay). */
export function playlistsView(S, opts = {}) {
  const root = h('div', { class: 'plroot' }); let openId = null, filter = '', view = 'list', lastCounts = null, kind = loadPlKind();   // 0.8.3: kind = Playlists / Smart header chip
  // 0.8.2: drop a playlist file anywhere while the Playlists list is on screen (PC); the import lands in the list and its report opens
  const afterImport = () => { openId ? drawOne(openId) : drawList(); };
  if (canControl(S)) attachDropImport(S, () => root.isConnected && root.getClientRects().length > 0 && openId == null && kind === 'playlists', afterImport);
  const act = async (fn, okMsg) => { try { const r = await fn(); if (okMsg) toast(okMsg); return r; } catch (e) { toast(e.message, true); return null; } };
  const onPhone = () => typeof document !== 'undefined' && !!document.documentElement.classList.contains('handset');
  const fireKind = () => { try { window.dispatchEvent(new CustomEvent('wavwiz:plkind', { detail: { kind } })); } catch { /* node */ } };
  const setKind = k => { const n = k === 'smart' ? 'smart' : 'playlists'; if (n !== kind) { openId = null; lastCounts = null; } kind = n; savePlKind(kind); };
  const listHint = () => {
    if (kind === 'smart') return 'Smart playlists fill themselves from rules.';
    return canControl(S)
      ? (onPhone() ? "Add songs from any song's ⋯ menu or long-press." : "Add songs from any song's ⋯ menu, or drag them onto the Playlists tab.")
      : 'Your access is view-only.';
  };
  async function createPlaylist(name, fromQueue) {
    const n = String(name || '').trim();
    if (!n) { toast('Type a name first.', true); return false; }
    return !!(await act(() => api('/playlists', { method: 'POST', body: { name: n, fromQueue } }), 'Playlist created'));
  }
  function openNamePrompt(anchor, { title, ok, fromQueue }) {
    const nm = h('input', { type: 'text', class: 'grow plname', placeholder: 'New playlist name', maxlength: 80, 'aria-label': 'New playlist name' });
    const go = async () => { if (await createPlaylist(nm.value, fromQueue)) { pop.close('done'); setKind('playlists'); fireKind(); drawList(); } };
    nm.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); go(); } });
    const body = h('div', { class: 'pladd-pop' }, h('div', { class: 'field' }, nm), h('button', { type: 'button', class: 'btn primary', onclick: go }, ok));
    const pop = popAt(anchor, body, { title, cls: 'pladd-popwrap', initialFocus: nm });
  }
  // 0.8.3: "+ New ▾" opens the app's standard menu (the same openCtx rows as the song / playlist ⋯ menus: plain rows, hover highlight,
  // arrow keys, Esc). On a phone it is the standard phone action sheet (songsheet), like the playlist ⋯ menu.
  function openNewMenu(anchor) {
    const items = [
      { id: 'new', label: 'New playlist', run: () => openNamePrompt(anchor, { title: 'New playlist', ok: 'Create empty', fromQueue: false }) },
      { id: 'smart', label: 'New smart playlist…', run: () => openSmartEditor(null, () => { setKind('smart'); fireKind(); drawList(); }, S) },
      { id: 'queue', label: 'Save queue', run: () => openNamePrompt(anchor, { title: 'Save the queue', ok: 'Save queue', fromQueue: true }) },
      { id: 'import', label: 'Import…', run: () => { setKind('playlists'); fireKind(); chooseFile(S, afterImport); } }];
    if (onPhone()) return openSongSheet({ item: { title: 'New' }, label: 'New', items: () => items.map(({ id, label }) => ({ id, label })), run: async it => { items.find(x => x.id === it.id)?.run(); }, from: anchor });
    const r = anchor.getBoundingClientRect();
    return openCtx(r.left, r.bottom + 2, items.map(({ id, label, run }) => ({ id, label, onclick: run })), { label: 'New', from: anchor });
  }
  function pickKind(k) {
    if ((k === 'smart' ? 'smart' : 'playlists') === kind && !openId) return;
    setKind(k); fireKind(); drawList();
  }
  function chips() {
    const tab = (k, label) => h('button', { type: 'button', role: 'tab', 'data-plkind': k, class: kind === k ? 'on' : '', 'aria-selected': String(kind === k), onclick: ev => { ev.stopPropagation(); pickKind(k); } }, label);
    const newBtn = canControl(S) ? h('button', { type: 'button', class: 'librad-chip libpl-new', 'aria-haspopup': 'menu', 'aria-label': 'New', onclick: ev => { ev.stopPropagation(); openNewMenu(newBtn); } }, '+ New ▾') : null;
    return h('div', { class: 'tabs libpl-chips', role: 'tablist', 'aria-label': 'Playlists or Smart' }, tab('playlists', 'Playlists'), tab('smart', 'Smart'), newBtn);
  }
  async function drawList() {
    openId = null;
    if (kind === 'smart') return drawSmart();
    let lists = []; try { lists = await api('/playlists'); } catch (e) { root.replaceChildren(h('p', { class: 'err' }, e.message)); return; }
    const all = lists.length; if (filter) lists = lists.filter(p => String(p.name || '').toLowerCase().includes(filter.toLowerCase()));
    lastCounts = { shown: lists.length, all, q: filter, kind: 'playlists' };
    root.replaceChildren(h('p', { class: 'dim small pl-hint' }, listHint()),
      lists.length && view === 'grid' ? h('ul', { class: 'tilegrid tg-playlists' }, lists.map(p => plTile(p))) :
      lists.length ? h('ul', { class: 'list' }, lists.map(p => {
        const more = h('button', { class: 'more', type: 'button', 'aria-label': 'More for ' + p.name, 'aria-haspopup': 'menu', onclick: ev => { ev.stopPropagation(); openPlaylistMenu(S, p, more, drawList); } }, '⋯');
        const card = h('li', { class: 'item lb-plrow', style: 'cursor:pointer', onclick: ev => { if (!ev.target.closest('button,a,input')) drawOne(p.id); } },
          plMosaic(p, 'cover sm', 96),
          h('div', { class: 't' }, h('div', { class: 't1 ell' }, p.name), h('div', { class: 't2' }, `${p.count} item${p.count === 1 ? '' : 's'}`, p.imported ? pill('Imported', 'accent') : null, p.toReview ? pill(`${p.toReview} to review`, 'warn') : null)),
          canControl(S) ? [h('button', { class: 'btn primary', onclick: () => act(() => api('/stream/play', { method: 'POST', body: { kind: 'playlist', id: p.id } })) }, '▶'), h('button', { class: 'btn', onclick: () => act(() => api('/queue/add', { method: 'POST', body: { kind: 'playlist', id: p.id } }), 'Added to the queue') }, '＋')] : null,
          more);
        if (canControl(S)) dropTarget(card, ref => act(() => api(`/playlists/${p.id}/items`, { method: 'POST', body: ref }), `Added to ${p.name}`).then(drawList));
        return card;
      })) : h('p', { class: 'dim' }, filter && all ? `No playlist matches “${filter}”.` : 'No playlists yet.'));
  }
  // 0.8.2: Tiles view - the same tile size and grid as album tiles, a 2x2 mosaic of the first songs' covers, the name, the item count and the
  // Imported / to review pills. Tap opens it; ⋯, right-click and long-press open the same menu as the row; drop songs on it like on the row.
  function plTile(p) {
    const more = h('button', { class: 'more tilemore', type: 'button', 'aria-label': 'More for ' + p.name, 'aria-haspopup': 'menu', onclick: ev => { ev.stopPropagation(); openPlaylistMenu(S, p, more, drawList); } }, '⋯');
    const el = h('li', { class: 'tile pltile', tabindex: 0, onclick: ev => { if (!ev.target.closest('button,a,input')) drawOne(p.id); }, onkeydown: ev => { if (ev.key === 'Enter' && ev.target === el) drawOne(p.id); } },
      h('div', { class: 'tileart plart' }, plMosaic(p, 'cover lg plmos', 384),
        canControl(S) ? h('button', { type: 'button', class: 'tileplay', 'aria-label': `Play ${p.name}`, onclick: ev => { ev.stopPropagation(); act(() => api('/stream/play', { method: 'POST', body: { kind: 'playlist', id: p.id } })); } }, '▶') : null, more),
      h('div', { class: 't1 ell', title: p.name }, p.name),
      h('div', { class: 't2 pl-t2' }, `${p.count} item${p.count === 1 ? '' : 's'}`, p.imported ? pill('Imported', 'accent') : null, p.toReview ? pill(`${p.toReview} to review`, 'warn') : null));
    el.addEventListener('contextmenu', ev => { ev.preventDefault(); openPlaylistMenu(S, p, more, drawList); });
    longPress(el, () => openPlaylistMenu(S, p, more, drawList));
    if (canControl(S)) dropTarget(el, ref => act(() => api(`/playlists/${p.id}/items`, { method: 'POST', body: ref }), `Added to ${p.name}`).then(drawList));
    return el;
  }
  function smartArt(sp, cls, size) {
    if ((sp.artIds || []).some(Number.isInteger)) return plMosaic(sp, cls, size);
    const wrap = h('span', { class: cls + ' ap-has plsmart-art' });
    try { const g = genNode('album', sp.name, 'Smart playlist'); if (g) wrap.append(g); else wrap.append(coverGlyph('note')); }
    catch { wrap.append(coverGlyph('note')); }
    return wrap;
  }
  function openSmartMenu(sp, from) {
    const can = canControl(S);
    const items = [
      { id: 'play', label: 'Play', ic: 'play', disabled: !can, hint: can ? undefined : 'Your access is view-only.' },
      { id: 'add', label: 'Add to queue', disabled: !can },
      { sep: true },
      { id: 'edit', label: 'Edit', disabled: !can },
      { id: 'delete', label: 'Delete', ic: 'del', danger: true, disabled: !can },
    ];
    const run = async it => {
      try {
        if (it.id === 'play') await api('/stream/play', { method: 'POST', body: { kind: 'smart', id: sp.id } });
        else if (it.id === 'add') { await api('/queue/add', { method: 'POST', body: { kind: 'smart', id: sp.id } }); toast('Added to the queue'); }
        else if (it.id === 'edit') openSmartEditor(sp, drawList, S);
        else if (it.id === 'delete') { if (await ask(`Delete “${sp.name}”?`, 'The songs stay in your library.', { ok: 'Delete', danger: true })) { await api('/smart/' + sp.id, { method: 'DELETE' }); toast('Deleted'); drawList(); } }
      } catch (e) { toast(e.message, true); }
    };
    if (onPhone()) return openSongSheet({ item: { title: sp.name, artist: `${sp.count ?? 0} song${sp.count === 1 ? '' : 's'} · Smart playlist` }, label: 'Smart playlist', items: () => items.filter(x => !x.sep), run, from });
    const r = from.getBoundingClientRect();
    return openCtx(r.right, r.bottom + 2, items.map(it => it.sep ? it : { ...it, onclick: () => run(it) }), { label: sp.name, from });
  }
  function smartTile(sp) {
    const more = h('button', { class: 'more tilemore', type: 'button', 'aria-label': 'More for ' + sp.name, 'aria-haspopup': 'menu', onclick: ev => { ev.stopPropagation(); openSmartMenu(sp, more); } }, '⋯');
    const el = h('li', { class: 'tile pltile plsmart-tile', tabindex: 0, onclick: ev => { if (!ev.target.closest('button,a,input')) openSmartEditor(sp, drawList, S); }, onkeydown: ev => { if (ev.key === 'Enter' && ev.target === el) openSmartEditor(sp, drawList, S); } },
      h('div', { class: 'tileart plart' }, smartArt(sp, 'cover lg plmos', 384), h('span', { class: 'tilebadge smart' }, 'Smart'),
        canControl(S) ? h('button', { type: 'button', class: 'tileplay', 'aria-label': `Play ${sp.name}`, onclick: ev => { ev.stopPropagation(); act(() => api('/stream/play', { method: 'POST', body: { kind: 'smart', id: sp.id } })); } }, '▶') : null, more),
      h('div', { class: 't1 ell', title: sp.name }, sp.name),
      h('div', { class: 't2 pl-t2' }, `${sp.count ?? 0} song${sp.count === 1 ? '' : 's'}`));
    el.addEventListener('contextmenu', ev => { ev.preventDefault(); openSmartMenu(sp, more); });
    longPress(el, () => openSmartMenu(sp, more));
    return el;
  }
  function smartRow(sp) {
    const more = h('button', { class: 'more', type: 'button', 'aria-label': 'More for ' + sp.name, 'aria-haspopup': 'menu', onclick: ev => { ev.stopPropagation(); openSmartMenu(sp, more); } }, '⋯');
    return h('li', { class: 'item lb-plrow', style: 'cursor:pointer', onclick: ev => { if (!ev.target.closest('button,a,input')) openSmartEditor(sp, drawList, S); } },
      smartArt(sp, 'cover sm', 96),
      h('div', { class: 't' }, h('div', { class: 't1 ell' }, h('span', { class: 'qsrcpill smart', title: 'Smart playlist (rules)' }, 'Smart'), sp.name), h('div', { class: 't2 ell' }, `${sp.count ?? 0} song${sp.count === 1 ? '' : 's'}`, ruleSummary(sp.rules) ? ' • ' + ruleSummary(sp.rules) : '')),
      canControl(S) ? h('button', { class: 'btn primary', onclick: ev => { ev.stopPropagation(); act(() => api('/stream/play', { method: 'POST', body: { kind: 'smart', id: sp.id } })); } }, '▶') : null,
      more);
  }
  async function drawSmart() {
    let lists = []; try { lists = await api('/smart') || []; } catch (e) { root.replaceChildren(h('p', { class: 'err' }, e.message)); return; }
    const all = lists.length; if (filter) lists = lists.filter(sp => String(sp.name || '').toLowerCase().includes(filter.toLowerCase()));
    lastCounts = { shown: lists.length, all, q: filter, kind: 'smart' };
    root.replaceChildren(h('p', { class: 'dim small pl-hint' }, listHint()),
      lists.length && view === 'grid' ? h('ul', { class: 'tilegrid tg-playlists' }, lists.map(sp => smartTile(sp))) :
      lists.length ? h('ul', { class: 'list' }, lists.map(sp => smartRow(sp))) :
      h('p', { class: 'dim' }, filter && all ? `No smart playlist matches “${filter}”.` : 'No smart playlists yet. They fill themselves from rules like genre, year or recently added.'));
  }

  async function drawOne(id, focusIndex) {
    openId = id; let p; try { p = await api('/playlists/' + id); } catch (e) { toast(e.message, true); return drawList(); }
    let items = p.items.map(x => ({ kind: x.kind, refId: x.refId, title: x.title, artist: x.artist, album: x.album, durationMs: x.durationMs, location: x.location ?? null, artUrl: x.artUrl ?? null }));   // 0.8.3: remote songs carry their location
    const save = async () => { await act(() => api(`/playlists/${id}/items`, { method: 'PUT', body: { items: items.map(x => x.kind === 'remote' ? { kind: 'remote', location: x.location, title: x.title, artist: x.artist, album: x.album, durationMs: x.durationMs, artUrl: x.artUrl } : { kind: x.kind, refId: x.refId }) } })); await drawOne(id); };
    const move = (from, to) => { const next = movePlaylistItems(items, from, to); if (next === items) return; items = next; save(); };
    const showInLib = title => { try { window.dispatchEvent(new CustomEvent('wavwiz:showInLibrary', { detail: { title } })); } catch { /* node */ } };
    const runMenu = (it, i) => {
      const x = items[i]; if (!x) return;
      if (it.id === 'play') return act(() => api('/stream/play', { method: 'POST', body: { kind: 'playlist', id, index: i } }));
      if (it.id === 'next') { const ref = playlistItemRef(x); return ref && playNext(ref); }
      if (it.id === 'add') { const ref = playlistItemRef(x); return ref && addToQueue(ref); }
      if (it.id === 'up') return move(i, i - 1);
      if (it.id === 'down') return move(i, i + 1);
      if (it.id === 'top') return move(i, 0);
      if (it.id === 'bottom') return move(i, items.length - 1);
      if (it.id === 'remove') return act(() => api(`/playlists/${id}/items/${i}`, { method: 'DELETE' })).then(() => drawOne(id));
      if (it.id === 'library') return showInLib(x.title);
      if (it.id === 'favorite' && it.refId != null) return toggleFav(S, 'track', it.refId);
    };
    const total = items.reduce((a, x) => a + (x.durationMs || 0), 0);
    const nm = h('input', { type: 'text', value: p.name, maxlength: 80, 'aria-label': 'Playlist name' });
    const ul = h('ul', { class: 'list', 'aria-label': 'Songs in ' + p.name });
    items.forEach((x, i) => {
      const el = h('li', { class: 'item', 'data-i': String(i), onclick: () => canControl(S) && act(() => api('/stream/play', { method: 'POST', body: { kind: 'playlist', id, index: i } })) },
        canControl(S) ? h('button', { type: 'button', class: 'num plgrip', 'aria-label': 'Drag to reorder ' + (x.title || 'song'), title: 'Drag to reorder', tabindex: -1 }, '☰') : h('span', { class: 'num' }, i + 1),
        cover(x.kind === 'track' ? trackArt(x.refId, 96) : x.kind === 'remote' ? x.artUrl : null, 'sm', x.kind === 'radio' ? '📻' : '♪'),
        h('div', { class: 't' }, h('div', { class: 't1 ell' }, x.title), h('div', { class: 't2 ell' }, [x.artist, x.album].filter(Boolean).join(' • '))), h('span', { class: 'dur hide-s' }, isLive(x) ? 'LIVE' : fmtTime(x.durationMs)),
        canControl(S) ? [h('button', { class: 'more', 'aria-label': 'Move up', disabled: i === 0, onclick: ev => { ev.stopPropagation(); move(i, i - 1); } }, '▲'), h('button', { class: 'more', 'aria-label': 'Move down', disabled: i === items.length - 1, onclick: ev => { ev.stopPropagation(); move(i, i + 1); } }, '▼'),
          h('button', { class: 'more', 'aria-label': 'Remove from playlist', onclick: async ev => { ev.stopPropagation(); await act(() => api(`/playlists/${id}/items/${i}`, { method: 'DELETE' })); drawOne(id); } }, '✕')] : null);
      if (canControl(S)) {
        // Library songs can still be dropped onto a row (HTML5) to insert them; row reorder is the pointer grip, not a native row drag (touch cannot start those).
        el.addEventListener('dragover', ev => { if (ev.dataTransfer.types.includes(MIME)) { ev.preventDefault(); el.classList.add('dragover'); } });
        el.addEventListener('dragleave', () => el.classList.remove('dragover'));
        el.addEventListener('drop', async ev => {
          el.classList.remove('dragover'); const lib = ev.dataTransfer.getData(MIME);
          if (lib) { ev.preventDefault(); await act(() => api(`/playlists/${id}/items`, { method: 'POST', body: { ...JSON.parse(lib), position: i } }), 'Added'); drawOne(id); }
        });
      }
      const fav = x.kind === 'track' && x.refId != null ? (() => { const on = isFav('track', x.refId); return { id: 'favorite', label: on ? 'Remove from Favorites' : 'Add to Favorites', disabled: !canControl(S), hint: canControl(S) ? undefined : 'Only Control or Admin access can change favorites.', on, refId: x.refId }; })() : null;
      // 0.8.3: songs in an opened playlist can be multi-selected too (Ctrl/Shift-click; "Select" in the menu on a phone)
      const pickable = canControl(S) && x.kind === 'track' && Number.isInteger(x.refId);
      if (pickable) bindSelectable(el, x.refId);
      attachCtx(el, () => [...playlistMenuItems({ i, n: items.length, can: canControl(S), kind: x.kind, favorite: fav }).map(it => it.sep ? it : { ...it, onclick: () => runMenu(it, i) }),
        ...(pickable ? [{ sep: true }, { id: 'select', label: isSelected(x.refId) ? 'Deselect' : 'Select', onclick: () => toggleSel(x.refId) }] : [])], x.title || 'Song');
      ul.append(el);
    });
    if (canControl(S) && items.length >= 2) attachPlaylistReorder(ul, { can: () => canControl(S), onMove: mv => move(mv.from, mv.to) });
    const tail = h('div', { class: 'card', style: 'text-align:center;color:var(--dim)' }, canControl(S) ? 'Drop songs here to add them to the end' : 'End of playlist');
    if (canControl(S)) dropTarget(tail, async ref => { await act(() => api(`/playlists/${id}/items`, { method: 'POST', body: ref }), 'Added'); drawOne(id); });
    // 0.8.1 HWMP-37: .plpage marks the opened playlist so CSS can keep song rows as one-line
    // ellipsized lists (the 0.6.9 wrap-anywhere rule is for tiles / category rows). .plname
    // keeps the name field readable in the narrow Library column; buttons wrap under it.
    root.replaceChildren(h('div', { class: 'plpage' },
      h('div', { class: 'crumbs' }, h('button', { class: 'btn', onclick: drawList }, '‹ Playlists')),
      h('div', { class: 'row wrap plhead' }, h('div', { class: 'grow plname' }, nm), canControl(S) ? [h('button', { class: 'btn', onclick: () => act(() => api('/playlists/' + id, { method: 'PUT', body: { name: nm.value } }), 'Renamed').then(() => drawOne(id)) }, 'Rename'), h('button', { class: 'btn primary', onclick: () => act(() => api('/stream/play', { method: 'POST', body: { kind: 'playlist', id } })) }, '▶ Play'),
        h('button', { class: 'btn danger', onclick: async () => { if (await ask('Delete playlist', `Delete the playlist “${p.name}”? The songs stay in your library.`)) { await act(() => api('/playlists/' + id, { method: 'DELETE' }), 'Deleted'); drawList(); } } }, 'Delete')] : null),
      h('p', { class: 'dim small' }, `${items.length} items${total ? ' • ' + fmtDur(total) : ''}`), items.length ? ul : h('p', { class: 'dim' }, 'Empty. Add songs from the Library.'), tail));
  }
  window.addEventListener('wavwiz:playlists', () => { openId ? drawOne(openId) : drawList(); });
  // F250-P2: a lazy phone Library adapter owns its first/serialized reload.
  // Direct routes and desktop retain the original eager initialization.
  if (!opts.deferInitial) drawList();
  // 0.8.2: open(id) - a search result opens that playlist on the next reload (the Library then switches to Playlists)
  return { el: root, reload: () => (openId ? drawOne(openId) : drawList()), setFilter: q => { const f = String(q || '').trim(); if (f !== filter) openId = null; filter = f; }, open: id => { filter = ''; setKind('playlists'); openId = id; lastCounts = null; }, setView: v => { view = v === 'grid' ? 'grid' : 'list'; }, setKind, kind: () => kind, counts: () => openId ? null : lastCounts, chips: () => chips() };
}

/** 0.8.2: a playlist's art - a 2x2 mosaic of its first songs' covers (one cover when it has fewer than 4), else the note glyph.
 *  The ids come with the /playlists reply (artIds), so no extra request per playlist. */
export function plMosaic(p, cls, size) {
  // 0.8.3 render fix: the server sends up to 8 candidate song ids (different albums first). The first four that actually load fill the 2x2;
  // a song without art (the image fails) is skipped and the next candidate takes its place. Fewer than four covers -> one cover; none -> the note glyph.
  const ids = [...new Set((p.artIds || []).filter(Number.isInteger))];
  if (!ids.length) return h('span', { class: cls }, coverGlyph('note'));
  const wrap = h('span', { class: cls + ' ap-has' });
  const mos = h('span', { class: 'ap-mos n' + (ids.length >= 4 ? 4 : 1), 'aria-hidden': 'true' });
  wrap.append(mos);
  const want = ids.length >= 4 ? 4 : 1;
  let next = 0;
  const lay = () => {   // after a failure: collapse to one cover if fewer than four remain, or the placeholder if none
    const imgs = [...mos.querySelectorAll('img')];
    if (!imgs.length) { wrap.classList.remove('ap-has'); wrap.replaceChildren(coverGlyph('note')); return; }
    if (imgs.length < 4 && mos.classList.contains('n4')) { mos.className = 'ap-mos n1'; imgs.slice(1).forEach(im => im.remove()); }
  };
  const add = () => {
    if (next >= ids.length) return false;
    const id = ids[next++];
    const im = h('img', { src: trackArt(id, size), alt: '', loading: 'lazy', decoding: 'async' });
    im.addEventListener('error', () => {
      if (next < ids.length) {   // replace in the same quadrant with the next candidate
        const id2 = ids[next++]; im.setAttribute('src', trackArt(id2, size));
      } else { im.remove(); lay(); }
    });
    mos.append(im); return true;
  };
  for (let k = 0; k < want; k++) add();
  return wrap;
}
