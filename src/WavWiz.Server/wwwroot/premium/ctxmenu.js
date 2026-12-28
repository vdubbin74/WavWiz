// Premium 0.1.0 right-click menus (desktop) and long-press menus (phone).
// Every menu is the existing Premium menu component (.glass .pm-pop, same rows, icons, hover pill and dividers as the Library "•••" menu).
// Desktop: opens at the pointer, clamped on screen; the Menu key / Shift+F10 opens it at the focused item. Arrow keys move, Enter picks, Esc closes.
// Phone: long-press shows the same menu as a bottom sheet.
export function installContextMenus(ctx) {
  const { plio5, smartEditor, RM, rate5, queueInMenu, speakerMenuItems, qLocked, tagEditor, accounts, root, S, isPhone, pop, I, esc, zp, act, api, toast, go, refresh, loadAll, moveSpeaker, addToPlaylistPicker, askName, needAdmin, openClassic, curGroup, isAdmin, openSpeakerPanel, renameSpeaker, openSceneEditor, openScheduleEditor5, zone5Of, moveZone } = ctx;
  const node = (kind, v) => ({ kind: 'node', node: kind + ':' + v });
  const pl = (label, body, ok) => ({ label, icon: 'play', run: () => act(zp('/stream/play'), body, ok) });

  // Phase 3 (HWMP-74): the Now Playing album art opens the song ratings popover / sheet instead of the Now Playing menu
  const NP_ART = '.bar .art, .mp .art, .pg-np .cov, .npw .cov';
  function npSong() { const it = S.now?.item, id = it && (!it.kind || it.kind === 'track') ? Number(it.refId) : 0; return id > 0 ? { id, title: it.title || S.now?.title || '', artist: it.artist || '' } : null; }
  function rateItem(song, pt) { return song && rate5 ? [{ label: 'Rate & favorite ›', icon: 'star', more: true, run: () => rate5.open(song, pt ? { x: pt.x, y: pt.y } : { x: LASTPT.x, y: LASTPT.y }) }] : []; }
  function itemsFor(t) {
    // songs / queue rows
    const qr = t.closest('.qr[data-qi]');
    if (qr) { const i = +qr.dataset.qi, x = S.queue[i] || {};
      const qs = x.kind === 'track' || !x.kind ? Number(x.refId) : 0;
      return [{ h: x.title || 'Song' }, { label: 'Play from here', icon: 'play', run: () => act(zp('/stream/jump'), { index: i }) },
        ...rateItem(qs > 0 ? { id: qs, title: x.title, artist: x.artist } : null),
        ...(i > 0 && !qLocked?.() ? [{ label: 'Move to top', icon: 'up', run: () => act(zp('/queue/move'), { from: i, to: 0 }) }] : []),
        ...(x.artist ? [{ label: 'Go to artist', icon: 'users', run: () => findLib(x.artist) }] : []),
        '-', qLocked?.() ? { label: 'Queue locked - unlock to remove', icon: 'lock', run: () => toast('The queue is locked - click the padlock to unlock it.') } : { label: 'Remove from queue', icon: 'x', warn: true, run: () => api(zp('/queue/' + i), { method: 'DELETE' }).then(() => refresh()).catch(e => toast(e.message, true)) }];
    }
    // songs (Library song rows: folders, favorites) - render desktop-context-menu-song; Edit tags… opens the tag editor popover (tools5.js)
    const sr = t.closest('[data-lb5=track]');
    if (sr) { const id = +sr.dataset.v, title = sr.querySelector('b')?.textContent || 'Song';
      return [{ h: title }, { label: 'Play now', icon: 'play', run: () => act(zp('/stream/play'), { kind: 'tracks', ids: [id] }) },
        { label: 'Play next', icon: 'next', run: () => act(zp('/queue/add'), { kind: 'tracks', ids: [id], next: true }, 'Will play next') },
        { label: 'Add to queue', icon: 'queue', run: () => act(zp('/queue/add'), { kind: 'tracks', ids: [id] }, 'Added to the queue') },
        { label: 'Add to queue in…', icon: 'queue', more: true, run: () => queueInMenu(LASTPT.x, LASTPT.y, { kind: 'tracks', ids: [id] }) },
        { label: 'Add to playlist…', icon: 'list', run: () => addToPlaylistPicker(LASTPT.x, LASTPT.y, { ids: [id] }) }, '-',
        ...rateItem({ id, title, artist: (sr.querySelector('small')?.textContent || sr.querySelectorAll('td')[2]?.textContent || '').split(' · ')[0] }),
        { label: 'Edit tags…', icon: 'tag', run: () => tagEditor?.([id], { x: LASTPT.x, y: LASTPT.y }, title) }];
    }
    // Dec 19 2026 (Trevor: Home music recommendations get the same right-click / long-press options as the Library): Home smart playlist tiles
    const hsp = t.closest('.hc[data-act="hsmart"]');
    if (hsp) { const id = hsp.dataset.id, name = hsp.getAttribute('title') || 'Smart playlist';
      return [{ h: name }, { label: 'Play', icon: 'play', run: () => act(zp('/stream/play'), { kind: 'smart', id }) },
        { label: 'Play next', icon: 'next', run: () => act(zp('/queue/add'), { kind: 'smart', id, next: true }, 'Will play next') },
        { label: 'Add to queue', icon: 'queue', run: () => act(zp('/queue/add'), { kind: 'smart', id }, 'Added to the queue') },
        { label: 'Add to queue in…', icon: 'queue', more: true, run: () => queueInMenu(LASTPT.x, LASTPT.y, { kind: 'smart', id }) }, '-',
        { label: 'Edit smart playlist…', icon: 'pencil', run: async () => { try { const sp = ((await api('/smart')) || []).find(x => String(x.id) === String(id)); if (sp) smartEditor?.(sp, { x: LASTPT.x, y: LASTPT.y }); else toast('That smart playlist is gone.', true); } catch (e) { toast(e.message, true); } } },
        { label: 'Open playlists', icon: 'list', run: () => hsp.click() }];
    }
    // playlists (tiles)
    const plt = t.closest('[data-pl]');
    if (plt) { const id = +plt.dataset.pl, p = S.playlists.find(x => x.id === id) || {};
      return [{ h: p.name || 'Playlist' }, { label: 'Play', icon: 'play', run: () => act(zp('/stream/play'), { kind: 'playlist', id }) },
        { label: 'Play next', icon: 'next', run: () => act(zp('/queue/add'), { kind: 'playlist', id, next: true }, 'Will play next') },
        { label: 'Add to queue', icon: 'queue', run: () => act(zp('/queue/add'), { kind: 'playlist', id }, 'Added to the queue') },
        { label: 'Add to queue in…', icon: 'queue', more: true, run: () => queueInMenu(LASTPT.x, LASTPT.y, { kind: 'playlist', id }) }, '-',
        ...(plio5 ? plio5.menuItems({ ...p, id }) : []),   // HWMP-170: Import report… (imported playlists), Export as M3U8 / CSV
        { label: 'Rename…', icon: 'pencil', run: async () => { const n = await askName('Rename playlist', { value: p.name, ok: 'Rename' }); if (n) { try { await api('/playlists/' + id, { method: 'PUT', body: { name: n } }); S.playlists = (await api('/playlists')) || []; refresh(); } catch (e) { toast(e.message, true); } } } },
        { label: 'Delete playlist', icon: 'x', warn: true, run: async () => { try { await api('/playlists/' + id, { method: 'DELETE' }); S.playlists = (await api('/playlists')) || []; refresh(); toast('Playlist deleted'); } catch (e) { toast(e.message, true); } } }];
    }
    // Dec 15 2026: remote songs / albums / artists (they used to get the LOCAL album menu, which played the wrong thing)
    const rsong = t.closest('[data-act="rmplaysong"]');
    if (rsong && RM?.open?.data?.songs) { const sid = rsong.dataset.sid, i = +rsong.dataset.i, songs = RM.open.data.songs, s = songs[i]; if (!s) return null;
      const one = list => ({ kind: 'remote', server: sid, songs: list.map(x => ({ id: x.id, title: x.title, artist: x.artist, album: x.album, durationMs: x.durationMs, coverArt: x.coverArt, trackNo: x.trackNo, year: x.year, genre: x.genre })) });
      return [{ h: s.title || 'Song' }, { label: 'Play from here', icon: 'play', run: () => act(zp('/stream/play'), one(songs.slice(i)), 'Playing') }, { label: 'Play this song only', icon: 'play', run: () => act(zp('/stream/play'), one([s]), 'Playing') },
        { label: 'Play next', icon: 'next', run: () => act(zp('/queue/add'), { ...one([s]), next: true }, 'Will play next') },
        { label: 'Add to queue', icon: 'queue', run: () => act(zp('/queue/add'), one([s]), 'Added to the queue') },
        { label: 'Add to queue in…', icon: 'queue', more: true, run: () => queueInMenu(LASTPT.x, LASTPT.y, one([s])) }];
    }
    // albums
    const al = t.closest('.al[data-album], .hc[data-album]');   // Dec 19 2026: Home recommendation album tiles get the Library album menu
    if (al) { const a = al.dataset.artist, b = al.dataset.album, n = node('album', a + '\u001f' + b);
      return [{ h: b }, { label: 'Play', icon: 'play', run: () => act(zp('/stream/play'), n) }, { label: 'Play next', icon: 'next', run: () => act(zp('/queue/add'), { ...n, next: true }, 'Will play next') },
        { label: 'Add to queue', icon: 'queue', run: () => act(zp('/queue/add'), n, 'Added to the queue') },
        { label: 'Add to queue in…', icon: 'queue', more: true, run: () => queueInMenu(LASTPT.x, LASTPT.y, n) },
        { label: 'Add to playlist…', icon: 'list', run: () => addToPlaylistPicker(LASTPT.x, LASTPT.y, { query: { artist: a, album: b } }) }, '-',
        { label: 'Go to artist', icon: 'users', run: () => findLib(a) },
        { label: 'Favorite', icon: 'heart', run: () => api('/favorites', { method: 'PUT', body: { kind: 'album', ref: (a || '') + '\u001f' + (b || ''), on: true } }).then(() => toast('Added to Favorites')).catch(e => toast(e.message, true)) }];
    }
    // radio
    const rd = t.closest('[data-act="playradio"]');
    if (rd) { const id = +rd.dataset.id, r = S.radio.find(x => x.id === id) || {};
      return [{ h: r.name || 'Station' }, { label: 'Play', icon: 'play', run: () => act(zp('/stream/play'), { kind: 'radio', id }) }, '-',
        { label: 'Rename…', icon: 'pencil', admin: true, run: async () => { const n = await askName('Rename station', { value: r.name, ok: 'Rename' }); if (n) { try { await api('/radio/' + id, { method: 'PUT', body: { name: n } }); await loadAll(); } catch (e) { toast(e.message, true); } } } },
        { label: 'Remove station', icon: 'x', warn: true, admin: true, run: async () => { try { await api('/radio/' + id, { method: 'DELETE' }); await loadAll(); } catch (e) { toast(e.message, true); } } }];
    }
    // speakers in zones / unassigned
    const sp = t.closest('.spk[data-dev], .sp2[data-dev], .spp [data-dev], [data-act="spkset"][data-dev], .spk-card[data-dev], .spk-card[data-did], .pspk-card[data-dev], .pspk-card[data-did]');
    if (sp) return speakerMenuItems(+(sp.dataset.dev || sp.dataset.did), LASTPT);   // Dec 13 2026: shared with the phone ••• sheet (EQ & sound, Set as reference added)
    // zones: home cards, edit-mode zone boxes, phone zone rows
    const z = !t.closest('.spk,.sp2') && t.closest('.room[data-id], .rm[data-zone], .zc[data-id], .zc2' + (isPhone() ? '' : ', section.spg-sec[data-zgrp]:not(.spg-ungrouped)'));
    if (z && !z.classList.contains('add')) { const id = +(z.dataset.id || z.dataset.zone || z.dataset.zgrp || z.querySelector('[data-target]')?.dataset.target), g = S.groups.find(x => x.id === id); if (!g) return null;
      return [{ h: g.name }, { label: g.muted ? 'Unmute zone' : 'Mute zone', icon: 'vol', run: () => act('/groups/' + id + '/mute', { muted: !g.muted }) },
        { label: g.enabled === false ? 'Turn zone on' : 'Turn zone off', icon: 'check', run: () => act('/groups/' + id + '/enabled', { enabled: g.enabled === false }) }, '-',
        // Dec 14 2026 (Trevor): reorder zones from the zone menu too (saved on the server)
        ...(S.groups.indexOf(g) > 0 ? [{ label: 'Move up', icon: 'up', admin: true, run: () => ctx.moveZone?.(id, -1) }] : []),
        ...(S.groups.indexOf(g) < S.groups.length - 1 ? [{ label: 'Move down', icon: 'down', admin: true, run: () => ctx.moveZone?.(id, 1) }] : []),
        { label: 'Rename zone…', icon: 'pencil', admin: true, run: async () => { const n = await askName('Rename zone', { value: g.name, ok: 'Rename' }); if (n) { try { await api('/groups/' + id, { method: 'PATCH', body: { name: n } }); refresh(); } catch (e) { adminErr(e, 'Sign in as admin to rename zones.'); } } } },
        { label: 'Timing & sync', icon: 'clock', run: () => { S.open = g.id; if (zone5Of()) { zone5Of().Z.tab = 'timing'; if (isPhone()) zone5Of().Z.sub = 'timing'; } refresh(); } }, '-',
        { label: 'Delete zone', icon: 'x', warn: true, admin: true, run: async () => { try { await api('/groups/' + id, { method: 'DELETE' }); await loadAll(); toast('Zone deleted'); } catch (e) { adminErr(e, 'Sign in as admin to delete zones.'); } } }];
    }
    // scenes
    const sc = t.closest('.glass.sc');
    if (sc) { const b = sc.querySelector('[data-act="scene"]'); if (!b) return null; const id = +b.dataset.id, s = S.scenes.find(x => x.id === id) || {};
      return [{ h: s.name || 'Scene' }, { label: 'Run scene', icon: 'play', run: () => act('/scenes/' + id + '/apply', {}, 'Scene started') }, '-',
        { label: 'Edit scene', icon: 'sliders', run: () => openSceneEditor(id, LASTPT) },
        { label: 'Delete scene', icon: 'x', warn: true, admin: true, run: async () => { try { await api('/scenes/' + id + '?force=1', { method: 'DELETE' }); await loadAll(); } catch (e) { adminErr(e, 'Sign in as admin to delete scenes.'); } } }];
    }
    // Now Playing (bar / full screen)
    const np = t.closest('.bar, .pg-np .amb, .pg-np');
    if (np && S.now?.item) { const it = S.now.item;
      return [{ h: it.title || 'Now playing' }, { label: S.now.state === 'playing' ? 'Pause' : 'Play', icon: 'play', run: () => act(zp(S.now.state === 'playing' ? '/stream/pause' : '/stream/resume')) },
        { label: 'Next', icon: 'next', run: () => act(zp('/stream/next')) }, { label: 'Previous', icon: 'prev', run: () => act(zp('/stream/prev')) },
        { label: 'Shuffle ' + (S.now.shuffle ? 'off' : 'on'), icon: 'shuffle', run: () => act(zp('/stream/shuffle'), { on: !S.now.shuffle }) }, '-',
        ...(it.artist ? [{ label: 'Go to artist', icon: 'users', run: () => findLib(it.artist) }] : []),
        ...(it.id ? [{ label: 'Add to playlist…', icon: 'list', run: () => addToPlaylistPicker(LASTPT.x, LASTPT.y, { ids: [it.id] }) }] : []),
        ...rateItem(npSong()),
        { label: 'Show queue', icon: 'queue', run: () => { S.qView = (S.qstate?.queues || []).some(q => q.id === S.activeQueue) ? S.activeQueue : ((S.qstate?.queues || [])[0]?.id || 'default'); go('queue', true); } }];
    }
    // Premium r5: artist / genre / year / folder tiles and rows (lib5.js) - render desktop-context-menu-artist
    const gt = t.closest('[data-lb5=open], [data-lb5=folder], .hc.hcat[data-k]');   // Dec 19 2026: Home Genres / Years tiles get the Library genre / year menu
    if (gt) { const k = gt.dataset.lb5 === 'folder' ? 'folder' : gt.dataset.k, v = gt.dataset.v, nd = { kind: 'node', node: k + ':' + v }, lbl = k === 'folder' ? (v.split(/[\\/]/).pop() || v) : v;
      return [{ h: lbl }, { label: 'Play', icon: 'play', run: () => act(zp('/stream/play'), nd) }, { label: 'Play next', icon: 'next', run: () => act(zp('/queue/add'), { ...nd, next: true }, 'Will play next') },
        { label: 'Add to queue', icon: 'queue', run: () => act(zp('/queue/add'), nd, 'Added to the queue') },
        { label: 'Add to queue in…', icon: 'queue', more: true, run: () => queueInMenu(LASTPT.x, LASTPT.y, nd) },
        ...(k === 'folder' ? [] : [{ label: 'Add to playlist…', icon: 'list', run: () => addToPlaylistPicker(LASTPT.x, LASTPT.y, { query: { [k]: v } }, { smart: k !== 'artist' }) }]), '-',
        { label: k === 'folder' ? 'Open folder' : 'Show albums', icon: 'grid', run: () => gt.click() }];
    }
    // Premium r5: saved backup rows (bk5.js) - render desktop-context-menu-backup-entry (no classic right-click: the row's own buttons)
    const bk = t.closest('.bk5row');
    if (bk) { const b = bk.querySelector('[data-bk5=restore]'); return [{ h: bk.querySelector('b')?.textContent || 'Backup' }, { label: 'Restore…', icon: 'undo', run: () => b?.click() }]; }
    // library pills (Artists / Genres / Years / Folders / Favorites) and the album list/grid toggle
    const lp = t.closest('.pills [data-pill]');
    if (lp) { const k = lp.dataset.pill;
      return [{ h: lp.textContent.trim() }, ...(k === 'albums' || k === 'recent' ? [{ label: 'Show ' + lp.textContent.trim(), icon: 'grid', run: () => lp.click() }] :
        [{ label: 'Open ' + lp.textContent.trim(), icon: 'list', run: () => lp.click() }])];
    }
    // schedules and alarms (same split as the Scenes page: alarms first, then the other schedules)
    const sc2 = t.closest('.glass.al');
    if (sc2 && sc2.closest('.pg-scenes')) {
      const before = []; let n = sc2.previousElementSibling; while (n && n.classList.contains('al')) { before.unshift(n); n = n.previousElementSibling; }
      const group = [sc2]; n = sc2.nextElementSibling; while (n && n.classList.contains('al')) { group.push(n); n = n.nextElementSibling; }
      group.unshift(...before);
      const isAl = x => x.kind === 'alarm' || x.alarm === true;
      const alarms = S.schedules.filter(isAl), other = S.schedules.filter(x => !isAl(x));
      const a = (sc2.querySelector('.tm') ? alarms : other)[before.length]; if (!a) return null;
      return [{ h: a.name || (a.time ? 'Alarm ' + a.time : 'Schedule') },
        { label: a.enabled ? 'Turn off' : 'Turn on', icon: 'check', admin: true, run: async () => { try { await api('/schedules/' + a.id, { method: 'PUT', body: { enabled: !a.enabled } }); await loadAll(); } catch (e) { adminErr(e, 'Sign in as admin to change schedules.'); } } },
        { label: 'Run now', icon: 'play', run: () => act('/schedules/' + a.id + '/run', {}, 'Started') },
        { label: 'Edit', icon: 'pencil', run: () => openScheduleEditor5(a.id, LASTPT) }, '-',
        { label: 'Delete', icon: 'x', warn: true, admin: true, run: async () => { try { await api('/schedules/' + a.id, { method: 'DELETE' }); await loadAll(); } catch (e) { adminErr(e, 'Sign in as admin to change schedules.'); } } }];
    }
    // library sources: Settings › Music cards (Music folders, Network share logins, Remote libraries, Library view)
    const mc = t.closest('.cards .card[data-what]');
    if (mc) { const w = mc.dataset.what, h = mc.querySelector('h3')?.textContent.trim() || '';
      return [{ h }, { label: w === 'glass' ? mc.querySelector('.btn')?.textContent.trim() || 'Toggle' : 'Open', icon: w === 'library' ? 'folder' : 'settings', run: () => (mc.querySelector('.btn') || mc).click() }];
    }
    return null;
  }
  function findLib(q) { go('library'); setTimeout(() => { const i = root.querySelector('[data-search]'); if (i) { i.value = q; i.dispatchEvent(new Event('input', { bubbles: true })); } }, 80); }
  const adminErr = (e, why) => { if (e.status === 403 || e.status === 401) needAdmin(LASTPT, why); else toast(e.message, true); };
  const LASTPT = { x: 0, y: 0 };

  function open(t, x, y) {
    // Premium r5: user rows (Edit, Reset password, Remove) and paired device / token rows (Revoke)
    const ur = t.closest?.('.urow[data-user]'); if (ur && accounts) { const u = accounts.userById(ur.dataset.user); if (u) { pop(x, y, accounts.menuItems(u, { x, y })); return true; } }
    const tr = t.closest?.('.dr[data-tok]'); if (tr) { pop(x, y, [{ label: 'Revoke', icon: 'x', warn: true, run: () => tr.querySelector('[data-act=acc-revoke]')?.click() }]); return true; }
    const art = t.closest?.(NP_ART);
    if (art && rate5) { const song = npSong(); if (song) { LASTPT.x = x; LASTPT.y = y; return rate5.open(song, { x, y, anchor: art }); } }
    let items = itemsFor(t); if (!items) return false;
    LASTPT.x = x; LASTPT.y = y;
    // Keep the open playlist page in step when its own More menu renames or deletes that playlist.
    const detail = t.closest?.('[data-act="plmenu"][data-pl]');
    if (detail) {
      const id = +detail.dataset.pl;
      items = items.map(it => {
        if (!it || (it.label !== 'Rename…' && it.label !== 'Delete playlist')) return it;
        return { ...it, run: async () => {
          await it.run();
          if (!S.openPl || +S.openPl.id !== id) return;
          const current = S.playlists.find(x => +x.id === id);
          if (!current && it.label === 'Delete playlist') S.openPl = null;
          else if (current && it.label === 'Rename…') S.openPl = { ...S.openPl, name: current.name };
          refresh();
        } };
      });
    }
    items = items.map(it => it && it.admin && !isAdmin() ? { ...it, run: () => needAdmin({ x, y }, 'Sign in as admin to do this.', it.run) } : it);
    if (isPhone()) sheet(items); else { pop(x, y, items); keys(); }
    return true;
  }
  function keys() {
    const p = document.querySelector('.pm-pop'); if (!p) return;
    const rows = [...p.querySelectorAll('[data-i]')]; rows.forEach(r => r.tabIndex = -1); p.tabIndex = -1; let k = -1;
    const sel = n => { if (!rows.length) return; k = (n + rows.length) % rows.length; rows.forEach((r, j) => r.classList.toggle('kbd', j === k)); rows[k].focus(); };
    p.addEventListener('keydown', e => { if (e.key === 'ArrowDown') { e.preventDefault(); sel(k + 1); } else if (e.key === 'ArrowUp') { e.preventDefault(); sel(k - 1); } else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); rows[k]?.click(); } else if (e.key === 'Escape') { p.remove(); } });
    p.focus();
  }
  function sheet(items) {
    document.querySelectorAll('.pm-pop, .pm-sheet').forEach(p => p.remove());
    const w = document.createElement('div'); w.className = 'pm-sheet';
    w.innerHTML = '<div class="pm-sheet-bg"></div><div class="glass pm-pop pm-sheet-c"><div class="pm-sheet-grip"></div>' +
      items.map(it => it === '-' ? '<hr>' : it.h ? '<div class="h">' + esc(it.h) + '</div>' : '<div data-i="' + items.indexOf(it) + '"' + (it.warn ? ' class="warn"' : '') + '>' + (it.icon ? I(it.icon) : '') + esc(it.label) + '</div>').join('') + '</div>';
    document.body.append(w);
    w.onclick = e => { if (e.target.closest('.pm-sheet-bg')) return w.remove(); const d = e.target.closest('[data-i]'); if (!d) return; w.remove(); items[+d.dataset.i].run?.(); };
  }

  root.addEventListener('contextmenu', e => {
    if (e.target.closest('input, textarea, select, [contenteditable]')) return;   // text fields keep normal editing keys; no menu
    if (open(e.target, e.clientX, e.clientY)) e.preventDefault();
    else if (!isPhone()) e.preventDefault();   // no browser menu anywhere in the app
  });
  addEventListener('keydown', e => {
    if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
      const f = document.activeElement && document.activeElement !== document.body ? document.activeElement : null; if (!f) return;
      const r = f.getBoundingClientRect(); if (open(f, r.left + 12, r.bottom - 4)) e.preventDefault();
    }
  });
  // phone long-press
  let lp = null;
  let lpOpened = false;
  // HWMP-139 (Trevor, Dec 21 2026, iPhone: dragging a Speaker card volume slider opened the long-press sheet): a press that starts on a
  // control (slider, - / + fine-tune, Volume Lock, mute, queue pill, buttons, fields) never starts the long-press timer.
  const LP_CONTROL = 'input, button, select, textarea, a, label, [contenteditable], [role="slider"], .pm-rng, .vcap-wrap, .vcap-hatch, .track, .sl-ft, .sl-pm, .spg-step, .spklk, .spg-qpill, .pspk-vol, .spk-cvol, .spg-vol, .spg-ctl, .chk-spkvol, [data-stop]';
  let lpX = 0, lpY = 0;
  root.addEventListener('pointerdown', e => { if (!isPhone() || e.pointerType === 'mouse') return; lpOpened = false; cancel(); if (e.target.closest?.(LP_CONTROL)) return; const x = e.clientX, y = e.clientY, t = e.target; lpX = x; lpY = y;
    lp = setTimeout(() => { lp = null; if (open(t, x, y)) { lpOpened = true; try { getSelection()?.removeAllRanges(); } catch { } } }, 500); });
  // touch events too: on iOS a horizontal slider drag can keep pointer moves small / cancel the pointer, so measure from the touch start
  root.addEventListener('touchstart', e => { if (lp && e.target.closest?.(LP_CONTROL)) cancel(); if (e.touches.length === 1) { lpX = e.touches[0].clientX; lpY = e.touches[0].clientY; } }, { passive: true });
  root.addEventListener('touchmove', e => { if (!lp || !e.touches.length) return; const dx = e.touches[0].clientX - lpX, dy = e.touches[0].clientY - lpY; if (dx * dx + dy * dy > 49) cancel(); }, { passive: true });
  // iOS: swallow the native long-press callout / selection that follows, and the click the finger lift would send to the row
  root.addEventListener('touchstart', e => { if (isPhone() && e.touches.length === 1 && !e.target.closest?.('input, textarea, select, [contenteditable]')) { /* keep scrolling; selection is disabled in CSS */ } }, { passive: true });
  root.addEventListener('selectstart', e => { if (isPhone() && lpOpened) e.preventDefault(); });
  // Dec 13 2026: the click that follows a long-press lands on the bottom sheet (appended to <body>, outside root): on the phone zone sheet it hit
  // "Remove from <zone>" under the finger and moved the speaker out. Swallow it document-wide, and cancel the synthesized click at touchend.
  let lpAt = 0;
  const swallow = e => { if (lpOpened || performance.now() - lpAt < 650) { lpOpened = false; lpAt = 0; e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); } };
  document.addEventListener('click', swallow, true);
  // Dec 14 2026 (Trevor, iPhone: after a long-press the stacked speaker sheet could not be closed): this preventDefault cancels the click that would
  // have cleared lpOpened, so lpOpened stayed true and EVERY later tap's touchend was cancelled - no button, backdrop or menu item reacted. Clear it here.
  document.addEventListener('touchend', e => { if (lpOpened) { lpOpened = false; lpAt = performance.now(); e.preventDefault(); } }, { capture: true, passive: false });
  document.addEventListener('touchcancel', () => { if (lpOpened) { lpOpened = false; lpAt = performance.now(); } }, { capture: true, passive: true });
  const cancel = () => { if (lp) clearTimeout(lp); lp = null; };
  root.addEventListener('pointerup', cancel); root.addEventListener('pointercancel', cancel);
  root.addEventListener('pointermove', e => { if (!lp) return; const dx = e.clientX - lpX, dy = e.clientY - lpY; if (dx * dx + dy * dy > 49 || e.movementX ** 2 + e.movementY ** 2 > 64) cancel(); });
}
