import { h, api, toast, dialog, fmtTime, fmtDur, ask } from './util.js';
import { cover, coverGlyph, trackArt, isLive } from './art.js';
import { smartSection, openSmartEditor } from './smartpl.js';
import { popAt, closePop } from './popover.js';
import { canControl, dropTarget, playNext, addToQueue, MIME, isRemoteRef, REMOTE_PL_MSG, longPress } from './ui.js';
import { attachCtx } from './ctxmenu.js';
import { isFav, toggleFav } from './fav.js';
import { attachPlaylistReorder, movePlaylistItems, playlistMenuItems, playlistItemRef } from './plorder.js';
import { chooseFile, attachDropImport, openPlaylistMenu, ico, pill } from './plimport.js';

/** Saved playlists: create, play, rename, delete, add by drag/menu, and reorder / remove songs (drag the grip on any device, with auto-scroll; ▲▼ stay). */
export function playlistsView(S, opts = {}) {
  const root = h('div', { class: 'plroot' }); let openId = null, filter = '', view = 'list', lastCounts = null;   // 0.8.2: view = the Library's Tiles / List pick for Playlists   // 0.6.9 #4: filter = the Library search box text
  // 0.8.2: drop a playlist file anywhere while the Playlists list is on screen (PC); the import lands in the list and its report opens
  const afterImport = () => { openId ? drawOne(openId) : drawList(); };
  if (canControl(S)) attachDropImport(S, () => root.isConnected && root.getClientRects().length > 0 && openId == null, afterImport);
  const act = async (fn, okMsg) => { try { const r = await fn(); if (okMsg) toast(okMsg); return r; } catch (e) { toast(e.message, true); return null; } };
  const onPhone = () => typeof document !== 'undefined' && !!document.documentElement.classList.contains('handset');
  const listHint = () => canControl(S)
    ? (onPhone() ? "Add songs from any song's ⋯ menu or long-press." : "Add songs from any song's ⋯ menu, or drag them onto the Playlists tab.")
    : 'Your access is view-only.';
  async function createPlaylist(name, fromQueue) {
    const n = String(name || '').trim();
    if (!n) { toast('Type a name first.', true); return false; }
    return !!(await act(() => api('/playlists', { method: 'POST', body: { name: n, fromQueue } }), 'Playlist created'));
  }
  function openNamePrompt(anchor, { title, ok, fromQueue, extra }) {
    const nm = h('input', { type: 'text', class: 'grow plname', placeholder: 'New playlist name', maxlength: 80, 'aria-label': 'New playlist name' });
    const go = async () => { if (await createPlaylist(nm.value, fromQueue)) pop.close('done'), drawList(); };
    nm.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); go(); } });
    const kids = [h('div', { class: 'field' }, nm), h('button', { type: 'button', class: 'btn primary', onclick: go }, ok)];
    if (extra) kids.push(extra);
    const body = h('div', { class: 'pladd-pop' }, ...kids);
    const pop = popAt(anchor, body, { title, cls: 'pladd-popwrap', initialFocus: nm });
  }
  const newBtn = h('button', { type: 'button', class: 'librad-chip libpl-new', 'aria-haspopup': 'dialog', onclick: ev => {
    ev.stopPropagation();
    const smart = h('button', { type: 'button', class: 'btn', 'data-act': 'newsmart', onclick: () => { closePop(); openSmartEditor(null, drawList, S); } }, 'New smart playlist…');
    openNamePrompt(newBtn, { title: 'New playlist', ok: 'Create empty', fromQueue: false, extra: canControl(S) ? smart : null });
  } }, '+ New');
  const saveBtn = h('button', { type: 'button', class: 'librad-chip libpl-save', 'aria-haspopup': 'dialog', onclick: ev => {
    ev.stopPropagation();
    openNamePrompt(saveBtn, { title: 'Save the queue', ok: 'Save queue', fromQueue: true });
  } }, 'Save queue');
  const importBtn = h('button', { type: 'button', class: 'librad-chip libpl-import lb-import', 'data-act': 'import', onclick: ev => { ev.stopPropagation(); chooseFile(S, afterImport); } }, 'Import…');
  const chips = h('div', { class: 'tabs libpl-chips', role: 'toolbar', 'aria-label': 'Playlist actions' }, ...(canControl(S) ? [newBtn, saveBtn, importBtn] : []));

  async function drawList() {
    openId = null; let lists = []; try { lists = await api('/playlists'); } catch (e) { root.replaceChildren(h('p', { class: 'err' }, e.message)); return; }
    const all = lists.length; if (filter) lists = lists.filter(p => String(p.name || '').toLowerCase().includes(filter.toLowerCase()));   // 0.6.9 #4: Library search box
    lastCounts = { shown: lists.length, all, q: filter };
    // 0.8.3: heading and create form moved to the Library header (count line + + New / Save queue / Import… chips)
    root.replaceChildren(h('p', { class: 'dim small pl-hint' }, listHint()),
      lists.length && view === 'grid' ? h('ul', { class: 'tilegrid tg-playlists' }, lists.map(p => plTile(p))) :
      lists.length ? h('ul', { class: 'list' }, lists.map(p => {
        // 0.8.2: tapping the row opens it; Open became the ⋯ menu (Play, Shuffle, import report, Export, Rename, Delete); Imported / N to review pills
        const more = h('button', { class: 'more', type: 'button', 'aria-label': 'More for ' + p.name, 'aria-haspopup': 'menu', onclick: ev => { ev.stopPropagation(); openPlaylistMenu(S, p, more, drawList); } }, '⋯');
        const card = h('li', { class: 'item lb-plrow', style: 'cursor:pointer', onclick: ev => { if (!ev.target.closest('button,a,input')) drawOne(p.id); } },
          plMosaic(p, 'cover sm', 96),
          h('div', { class: 't' }, h('div', { class: 't1 ell' }, p.name), h('div', { class: 't2' }, `${p.count} item${p.count === 1 ? '' : 's'}`, p.imported ? pill('Imported', 'accent') : null, p.toReview ? pill(`${p.toReview} to review`, 'warn') : null)),
          canControl(S) ? [h('button', { class: 'btn primary', onclick: () => act(() => api('/stream/play', { method: 'POST', body: { kind: 'playlist', id: p.id } })) }, '▶'), h('button', { class: 'btn', onclick: () => act(() => api('/queue/add', { method: 'POST', body: { kind: 'playlist', id: p.id } }), 'Added to the queue') }, '＋')] : null,
          more);
        if (canControl(S)) dropTarget(card, ref => isRemoteRef(ref) ? toast(REMOTE_PL_MSG, true) : act(() => api(`/playlists/${p.id}/items`, { method: 'POST', body: ref }), `Added to ${p.name}`).then(drawList));
        return card;
      })) : h('p', { class: 'dim' }, filter && all ? `No playlist matches “${filter}”.` : 'No playlists yet.'));
    const sm = await smartSection(canControl(S), drawList, S, filter); if (sm && openId == null) root.append(sm);   // rule-based lists, marked Smart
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
    if (canControl(S)) dropTarget(el, ref => isRemoteRef(ref) ? toast(REMOTE_PL_MSG, true) : act(() => api(`/playlists/${p.id}/items`, { method: 'POST', body: ref }), `Added to ${p.name}`).then(drawList));
    return el;
  }

  async function drawOne(id, focusIndex) {
    openId = id; let p; try { p = await api('/playlists/' + id); } catch (e) { toast(e.message, true); return drawList(); }
    let items = p.items.map(x => ({ kind: x.kind, refId: x.refId, title: x.title, artist: x.artist, album: x.album, durationMs: x.durationMs }));
    const save = async () => { await act(() => api(`/playlists/${id}/items`, { method: 'PUT', body: { items: items.map(x => ({ kind: x.kind, refId: x.refId })) } })); await drawOne(id); };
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
        cover(x.kind === 'track' ? trackArt(x.refId, 96) : null, 'sm', x.kind === 'radio' ? '📻' : '♪'),
        h('div', { class: 't' }, h('div', { class: 't1 ell' }, x.title), h('div', { class: 't2 ell' }, [x.artist, x.album].filter(Boolean).join(' • '))), h('span', { class: 'dur hide-s' }, isLive(x) ? 'LIVE' : fmtTime(x.durationMs)),
        canControl(S) ? [h('button', { class: 'more', 'aria-label': 'Move up', disabled: i === 0, onclick: ev => { ev.stopPropagation(); move(i, i - 1); } }, '▲'), h('button', { class: 'more', 'aria-label': 'Move down', disabled: i === items.length - 1, onclick: ev => { ev.stopPropagation(); move(i, i + 1); } }, '▼'),
          h('button', { class: 'more', 'aria-label': 'Remove from playlist', onclick: async ev => { ev.stopPropagation(); await act(() => api(`/playlists/${id}/items/${i}`, { method: 'DELETE' })); drawOne(id); } }, '✕')] : null);
      if (canControl(S)) {
        // Library songs can still be dropped onto a row (HTML5) to insert them; row reorder is the pointer grip, not a native row drag (touch cannot start those).
        el.addEventListener('dragover', ev => { if (ev.dataTransfer.types.includes(MIME)) { ev.preventDefault(); el.classList.add('dragover'); } });
        el.addEventListener('dragleave', () => el.classList.remove('dragover'));
        el.addEventListener('drop', async ev => {
          el.classList.remove('dragover'); const lib = ev.dataTransfer.getData(MIME);
          if (lib) { ev.preventDefault(); if (isRemoteRef(JSON.parse(lib))) return toast(REMOTE_PL_MSG, true); await act(() => api(`/playlists/${id}/items`, { method: 'POST', body: { ...JSON.parse(lib), position: i } }), 'Added'); drawOne(id); }
        });
      }
      const fav = x.kind === 'track' && x.refId != null ? (() => { const on = isFav('track', x.refId); return { id: 'favorite', label: on ? 'Remove from Favorites' : 'Add to Favorites', disabled: !canControl(S), hint: canControl(S) ? undefined : 'Only Control or Admin access can change favorites.', on, refId: x.refId }; })() : null;
      attachCtx(el, () => playlistMenuItems({ i, n: items.length, can: canControl(S), kind: x.kind, favorite: fav }).map(it => it.sep ? it : { ...it, onclick: () => runMenu(it, i) }), x.title || 'Song');
      ul.append(el);
    });
    if (canControl(S) && items.length >= 2) attachPlaylistReorder(ul, { can: () => canControl(S), onMove: mv => move(mv.from, mv.to) });
    const tail = h('div', { class: 'card', style: 'text-align:center;color:var(--dim)' }, canControl(S) ? 'Drop songs here to add them to the end' : 'End of playlist');
    if (canControl(S)) dropTarget(tail, async ref => { if (isRemoteRef(ref)) return toast(REMOTE_PL_MSG, true); await act(() => api(`/playlists/${id}/items`, { method: 'POST', body: ref }), 'Added'); drawOne(id); });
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
  return { el: root, reload: () => (openId ? drawOne(openId) : drawList()), setFilter: q => { const f = String(q || '').trim(); if (f !== filter) openId = null; filter = f; }, open: id => { filter = ''; openId = id; lastCounts = null; }, setView: v => { view = v === 'grid' ? 'grid' : 'list'; }, counts: () => openId ? null : lastCounts, chips: () => chips };
}

/** 0.8.2: a playlist's art - a 2x2 mosaic of its first songs' covers (one cover when it has fewer than 4), else the note glyph.
 *  The ids come with the /playlists reply (artIds), so no extra request per playlist. */
export function plMosaic(p, cls, size) {
  const ids = (p.artIds || []).filter(Number.isInteger), n = ids.length >= 4 ? 4 : ids.length ? 1 : 0;
  if (!n) return h('span', { class: cls }, coverGlyph('note'));
  return h('span', { class: cls + ' ap-has' }, h('span', { class: 'ap-mos n' + n, 'aria-hidden': 'true' }, ids.slice(0, n).map(id => h('img', { src: trackArt(id, size), alt: '', loading: 'lazy', decoding: 'async' }))));
}
