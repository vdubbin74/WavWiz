// Premium 0.1.0 native panels for actions that used to fall through to the classic UI:
// Add a speaker (AirPlay / Cast / DLNA), Backup (export / import settings, back up now, restore), Administrator password,
// and the anchored "Sign in as admin" prompt. Desktop: popover at the pointer / trigger, clamped on screen. Phone: bottom sheet.
// Panels reuse the Premium menu look (.glass .pm-pop) and add only layout for forms.
import { api } from '/js/util.js';

export function installPanels(ctx) {
  const { S, isPhone, anchorPoint, placeAt, toast, refreshAll, esc, isAdmin, role, askName } = ctx;
  const closeAll = () => document.querySelectorAll('.pm-pop, .pm-sheet').forEach(p => p.remove());

  function panel(title, at) {
    closeAll();
    const p = document.createElement('div'); p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', title);
    const head = '<div class="pm-pn-h"><b>' + esc(title) + '</b><button type="button" class="pm-pn-x" aria-label="Close">✕</button></div><div class="pm-pn-b"></div>';
    if (isPhone()) { p.className = 'pm-sheet'; p.innerHTML = '<div class="pm-sheet-bg"></div><div class="glass pm-pop pm-sheet-c"><div class="pm-sheet-grip"></div>' + head + '</div>'; document.body.append(p); p.querySelector('.pm-sheet-bg').onclick = () => p.remove(); }
    else { p.className = 'glass pm-pop pm-panel'; p.innerHTML = head; document.body.append(p); }
    p.querySelector('.pm-pn-x').onclick = () => p.remove();
    p.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); p.remove(); } });
    const body = p.querySelector('.pm-pn-b');
    const fit = () => { if (!isPhone()) placeAt(p, at || anchorPoint()); };
    fit();
    return { p, body, fit, close: () => p.remove() };
  }
  const msg = (body, text, bad) => { let m = body.querySelector('.pm-pn-msg'); if (!m) { m = document.createElement('div'); m.className = 'pm-pn-msg'; body.append(m); } m.textContent = text; m.classList.toggle('bad', !!bad); };
  const download = async (path, name) => {
    const r = await fetch('/api/v1' + path, { credentials: 'same-origin' }); if (!r.ok) throw new Error('Could not download (' + r.status + ').');
    const url = URL.createObjectURL(await r.blob()); const a = document.createElement('a'); a.href = url; a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  // ---------------- Sign in as admin ----------------
  let pending = null;
  function signInAdmin(at, why, then) {
    pending = then || null;
    const { p, body, fit } = panel('Sign in as admin', at);
    body.innerHTML = '<p class="nt">' + esc(why || 'You are signed in as ' + (role() === 'view' ? 'View' : 'Control') + ', not administrator. Enter the administrator password to make changes.') + '</p>' +
      '<input type="password" class="pm-pn-in" autocomplete="current-password" placeholder="Administrator password" aria-label="Administrator password">' +
      '<div class="pm-pn-btns"><button type="button" data-c>Cancel</button><button type="button" class="pri" data-o>Sign in</button></div>';
    const inp = body.querySelector('input');
    const go = async () => { try { await api('/auth/elevate', { method: 'POST', body: { password: inp.value } }); p.remove(); toast('Signed in as admin'); await refreshAll(); const f = pending; pending = null; f?.(); } catch (e) { msg(body, e.message, true); inp.select(); fit(); } };
    body.querySelector('[data-o]').onclick = go; body.querySelector('[data-c]').onclick = () => p.remove();
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
    fit(); inp.focus();
  }
  const needAdmin = (at, why, then) => { if (isAdmin()) return true;   /* caller carries on itself */ signInAdmin(at, why, then); return false; };

  // ---------------- Add a speaker ----------------
  // Premium r5 Add a speaker (render desktop-add-speaker popover / phone-add-speaker sheet): AirPlay, Cast, DLNA, WavWiz Player, Browser tabs,
  // Show added, found list with Test / Add, Add to (Unassigned / zones / New zone…), Search again, Cast "Add by IP address".
  async function addSpeakerPanel(at, startKind) {
    if (!needAdmin(at, 'Adding a speaker needs the administrator. Enter the administrator password.', () => addSpeakerPanel(at, startKind))) return;
    const { p, body, fit: place } = panel('Add a device', at); p.classList.add('add5'); p.querySelector('.pm-sheet-c')?.classList.add('add5'); body.classList.add('accf');
    // Dec 20 2026 (HWMP-106): the popover is placed once and then keeps that top-left corner. placeAt() flips a popover above the click when it
    // does not fit below and clamps it to the screen, so re-placing it after every repaint made it jump as a tab's content got taller or shorter.
    let pin = null, pinW = innerWidth, pinH = innerHeight, pinned = false;
    const fit = () => {
      if (isPhone()) return;
      // while the first network search is still running the list is short: place it, but pin only once the results are in
      if (!pin || pinW !== innerWidth || pinH !== innerHeight || (!pinned && st.busy !== 'search')) {
        place(); measureLimit();
        // keep it above the bottom Now Playing bar: move it up if needed (once), never below the top edge
        const topMin = document.documentElement.classList.contains('pmtb') ? 40 : 8, h = Math.min(p.offsetHeight, Math.max(240, limit - topMin));
        let t = parseFloat(p.style.top) || topMin; if (t + h > limit) t = Math.max(topMin, limit - h);
        // use the room above the click too when the space down to the bar is short, so the found list and Add to fit without scrolling
        const want = Math.min(p.scrollHeight + (p.offsetHeight - p.clientHeight), limit - topMin);
        if (limit - t < want) t = Math.max(topMin, limit - want);
        p.style.top = t + 'px';
        pin = { left: p.style.left, top: p.style.top }; pinW = innerWidth; pinH = innerHeight; if (st.busy !== 'search') pinned = true; return;
      }
      p.style.left = pin.left; p.style.top = pin.top;
    };
    // Dec 20 2026: the bottom Now Playing bar (.bar) is reserved: the popover never reaches it. Measured once, at first placement.
    let limit = innerHeight - 8;
    const measureLimit = () => { let b = innerHeight - 8; for (const bar of document.querySelectorAll('.bar')) { const r = bar.getBoundingClientRect(); if (r.height > 0 && r.top > innerHeight / 2 && r.top < b) b = r.top - 8; } limit = b; };
    // the pinned popover can grow later (Show added, Add by IP): it then scrolls inside instead of moving
    const capHeight = () => { if (isPhone() || !pin) return; const t = parseFloat(pin.top) || 8; p.style.maxHeight = Math.max(240, limit - t) + 'px'; p.style.overflowY = 'auto'; };
    // the open Add to list is laid over the popover (absolute), upward when there is not enough room below it inside the popover / above the bar
    // when the content is taller than the popover, the found list scrolls on its own, so Add to and the buttons below it stay in view
    const fitList = () => {
      const list = body.querySelector('.a5list'); if (!list || isPhone()) return;
      list.style.maxHeight = ''; list.style.overflowY = '';
      const over = p.scrollHeight - p.clientHeight;
      if (over > 0) { list.style.maxHeight = Math.max(96, list.offsetHeight - over) + 'px'; list.style.overflowY = 'auto'; }
    };
    const placeMenu = () => {
      const pk = body.querySelector('.a5pk.open'), m = pk?.querySelector('.a5pkm'), b = pk?.querySelector('.a5pkb'); if (!m || !b) return;
      pk.classList.remove('up'); m.style.maxHeight = '';
      const pr = p.getBoundingClientRect(), br = b.getBoundingClientRect(), need = m.offsetHeight;
      const topEdge = Math.max(pr.top, 8) + 6, botEdge = Math.min(pr.bottom, limit) - 6;
      const below = botEdge - br.bottom - 4, above = br.top - 4 - topEdge;
      const up = below < need && above > below;
      pk.classList.toggle('up', up);
      const room = Math.max(80, up ? above : below);
      if (need > room) m.style.maxHeight = Math.floor(room) + 'px';
    };
    const TABS = [['airplay', 'AirPlay'], ['cast', 'Cast'], ['dlna', 'DLNA'], ['wavwiz', 'WavWiz Player'], ['browser', 'Browser']];
    const st = { kind: startKind || 'airplay', showAdded: false, to: 'none', found: [], busy: '', note: '', problem: '', byIp: false, pick: false };
    // HWMP-107: AirPlay 2 vs AirPlay 1 from the server's discovery flag (/airplay/setup/devices airplay2 = the speaker's AirPlay 2 features); unknown -> AirPlay
    const apLabel = d => { const v = d.airplay2 ?? d.ap2; return v === true ? 'AirPlay 2' : v === false ? 'AirPlay 1' : 'AirPlay'; };
    const local = k => S.devices.filter(z => { const pid = String(z.playerId || ''); const kk = /^(airplay|cast|dlna):/.test(pid) ? pid.split(':')[0] : z.isWeb ? 'browser' : 'wavwiz'; return kk === k && (k !== 'browser' || z.connected); });
    const inZone = id => S.groups.some(g => (g.deviceIds || []).includes(id));
    // Dec 20 2026 (HWMP-106): Add to is a Premium dark picker (button + listbox), not the browser's native <select> with its light system popup.
    const zoneOpts = () => [['none', 'Unassigned (no zone)'], ...S.groups.map(g => [String(g.id), g.name]), ['new', 'New zone…']];
    const zoneLabel = () => (zoneOpts().find(([v]) => v === String(st.to)) || zoneOpts()[0])[1];
    const zoneSel = () => '<div class="pm-pn-l" id="a5tol">Add to</div><div class="a5pk' + (st.pick ? ' open' : '') + '" data-pick>'
      + '<button type="button" class="a5pkb" data-pickbtn aria-haspopup="listbox" aria-expanded="' + st.pick + '" aria-labelledby="a5tol a5tov"><span id="a5tov">' + esc(zoneLabel()) + '</span><i aria-hidden="true">▾</i></button>'
      + (st.pick ? '<div class="a5pkm" role="listbox" aria-labelledby="a5tol">' + zoneOpts().map(([v, l]) => '<div role="option" tabindex="-1" data-zv="' + esc(v) + '" aria-selected="' + (String(st.to) === v) + '"' + (String(st.to) === v ? ' class="on"' : '') + '><span>' + esc(l) + '</span>' + (String(st.to) === v ? '<i aria-hidden="true">✓</i>' : '') + '</div>').join('') + '</div>' : '')
      + '</div>';
    // Remove (Show added on) takes the place of the Added label for speakers that are already added; blocked speakers keep their label.
    const row = (id, name, sub, added, extra = '', removable = false) => '<div class="a5r' + (added ? ' added' : '') + '"><span class="a5i">' + (st.kind === 'dlna' ? '📶' : '▭') + '</span><div class="grow"><b>' + esc(name) + '</b><small>' + esc(sub) + '</small></div>' + extra +
      (removable ? '<span class="a5added">Added</span><button type="button" class="btn sm a5rm" data-remove="' + esc(id) + '">Remove</button>'
        : added ? '<span class="a5added">Added</span>' : '<button type="button" class="btn sm" data-test="' + esc(id) + '">Test</button><button type="button" class="btn sm pri" data-add="' + esc(id) + '">Add</button>') + '</div>';
    const paint = () => {
      const isNet = ['airplay', 'cast', 'dlna'].includes(st.kind), k = TABS.find(x => x[0] === st.kind);
      let list;
      if (isNet) { const ds = st.found.filter(d => st.showAdded || !d.added);
        list = st.busy === 'search' && !ds.length ? '' : ds.length ? ds.map(d => row(d.id, d.name, [d.kind || (st.kind === 'airplay' ? apLabel(d) : k[1]), d.model, d.address, d.block ? d.block : '', d.added ? 'added' : 'not in a zone'].filter(Boolean).join(' · '), d.added || !!d.block, '', !!d.added)).join('')
          : '<div class="nt">No ' + k[1] + ' speakers found' + (st.showAdded ? '' : ' that are not added yet') + '. Make sure the speaker is on and on the same network, then Search again.</div>' + (st.problem ? '<div class="nt bad">' + esc(st.problem) + '</div>' : ''); }
      else { const ds = local(st.kind).filter(z => st.showAdded || !inZone(z.id));
        list = ds.length ? ds.map(z => row('z' + z.id, z.name, [st.kind === 'browser' ? 'Browser' : 'WavWiz Player', z.connected ? 'Online' : 'Offline', inZone(z.id) ? 'in ' + (S.groups.find(g => (g.deviceIds || []).includes(z.id))?.name || 'a zone') : 'not in a zone'].filter(Boolean).join(' · '), inZone(z.id), '', inZone(z.id))).join('')
          : '<div class="nt">' + (st.kind === 'browser' ? 'No browser is waiting to be added. Open ' + esc(location.origin + '/') + ' on another phone or PC on this network; it joins as a speaker after you sign in or pair.' : 'No WavWiz Player is waiting to be added. On that PC, open WavWiz Player and connect; approve it here, or pair it with a code in Settings › Devices & zones.') + '</div>'; }
      const keepTop = p.scrollTop, keepList = body.querySelector('.a5list')?.scrollTop || 0;   // a repaint keeps the scroll position (focusing a picker option must not jump it)
      body.innerHTML = '<div class="seg full a5tabs" role="tablist">' + TABS.map(([v, l]) => '<span role="tab" tabindex="0" aria-selected="' + (st.kind === v) + '"' + (st.kind === v ? ' class="on"' : '') + ' data-k="' + v + '">' + l + '</span>').join('') + '</div>' +
        '<div class="a5h"><span class="sm">' + (isNet ? 'On this network · ' + (st.busy === 'search' ? 'Searching…' : st.found.length + ' found') : st.kind === 'browser' ? 'Connected browsers' : 'Known WavWiz Players') + '</span><label class="a5sa"><span class="sm">Show added</span><span class="sw' + (st.showAdded ? ' on' : '') + '" role="switch" tabindex="0" aria-checked="' + st.showAdded + '" data-showadded></span></label></div>' +
        '<div class="a5list">' + list + '</div>' + zoneSel() + '<div class="sm a5also">Also: any zone, or New zone…</div>' +
        (st.note ? '<div class="nt a5note" role="status">' + st.note + '</div>' : '<div class="nt a5note dash">Speakers that need a PIN aren’t supported yet. After Test: did you hear it?</div>') +
        (st.byIp ? '<div class="a5ip"><input class="pm-pn-in" data-ipaddr placeholder="IP address, like 192.168.1.50" aria-label="IP address"><input class="pm-pn-in" data-ipname placeholder="Name (optional)" aria-label="Name"><button type="button" class="btn sm pri" data-ipadd>Add by IP</button></div>' : '') +
        '<div class="pm-pn-btns a5btns">' + (isNet ? '<button type="button" class="btn sm" data-again>Search again</button>' : '') + '<button type="button" class="btn sm" data-byip>Not listed? Add by IP address</button></div>';
      fit(); capHeight(); fitList(); placeMenu();
      if (st.pick) { const m = body.querySelector('.a5pkm'); if (m) { const on = m.querySelector('.on') || m.firstElementChild; on?.focus({ preventScroll: true });  p.scrollTop = keepTop; const l = body.querySelector('.a5list'); if (l) l.scrollTop = keepList; placeMenu(); } }
    };
    const setPick = (open, focusBtn) => { st.pick = open; paint(); if (!open && focusBtn) body.querySelector('[data-pickbtn]')?.focus({ preventScroll: true }); };
    const chooseZone = v => { st.to = v; setPick(false, true); };
    // Dec 24 2026 (HWMP-166, Trevor: the first Add a speaker search missed the AirPlay speakers, Search again found them): an AirPlay search starts discovery and
    // asks the network now (POST /airplay/setup/query, like Cast), then re-reads the list about every 500 ms for up to ~6 s while it is still empty, showing
    // "Searching…" meanwhile. Speakers already known show on the first read. A newer search, a tab change or closing the panel stops the re-reads.
    // 9:06 AM: Trevor asked to keep searching a couple of seconds after the list is populated, so slower speakers can join. Once a speaker is found the re-reads
    // go on for about 2.5 s more (never past the ~6 s cap); found speakers show as they arrive, with "Searching…" in the header until the search ends.
    let searchSeq = 0;
    const search = async again => {
      const k = st.kind, seq = ++searchSeq; if (!['airplay', 'cast', 'dlna'].includes(k)) return paint();
      const base = '/' + k + '/setup'; st.busy = 'search'; st.problem = ''; paint();
      const stale = () => seq !== searchSeq || st.kind !== k || !p.isConnected;
      const read = async () => { const r = await api(base + '/devices' + (again && k === 'dlna' ? '?refresh=1' : '')); if (stale()) return false;
        st.found = (r.devices || []).filter(d => !d.self); st.problem = r.problem || ''; return true; };
      try {
        if (k === 'airplay') {
          await api(base + '/query', { method: 'POST' }).catch(() => {});   // an older server without this call still answers /devices (which starts discovery)
          if (stale()) return;
          const end = Date.now() + 6000; let stopAt = end, shown = '';
          for (;;) {
            if (!await read()) return;
            if (st.found.length && stopAt === end) stopAt = Math.min(end, Date.now() + 2500);   // first speaker seen: keep looking ~2.5 s more
            const key = JSON.stringify(st.found); if (key !== shown) { shown = key; paint(); }   // show speakers as they arrive (header stays "Searching…")
            if (Date.now() + 500 > stopAt) break;
            await new Promise(r => setTimeout(r, 500)); if (stale()) return;
          }
        } else {
          if (again && k !== 'dlna') { if (k === 'cast') await api(base + '/query', { method: 'POST' }).catch(() => {}); await new Promise(r => setTimeout(r, 2500)); }
          if (!await read()) return;
        }
      } catch (e) { if (stale()) return; st.found = []; st.problem = e.status === 403 ? 'Adding a speaker needs the administrator.' : e.message; }
      if (stale()) return;
      st.busy = ''; paint();
    };
    const targetGroup = async () => {
      if (st.to === 'new') { const n = await askName('New zone name'); return n ? { newZone: n } : null; }
      return st.to === 'none' ? {} : { groupId: +st.to };
    };
    body.addEventListener('keydown', e => {
      const opt = e.target.closest('[data-zv]'), btn = e.target.closest('[data-pickbtn]');
      if (st.pick && (opt || btn)) {
        const opts = [...body.querySelectorAll('[data-zv]')], i = opts.indexOf(document.activeElement);
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); return setPick(false, true); }   // closes the picker only, not the popover
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const n = e.key === 'ArrowDown' ? Math.min(opts.length - 1, i + 1) : Math.max(0, i < 0 ? 0 : i - 1); opts[n]?.focus({ preventScroll: true }); return; }
        if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); opts[e.key === 'Home' ? 0 : opts.length - 1]?.focus({ preventScroll: true }); return; }
        if (e.key === 'Tab') { st.pick = false; return; }
        if (opt && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); return chooseZone(opt.dataset.zv); }
        if (btn && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); return setPick(false, true); }
        return;
      }
      if (btn && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); return setPick(true); }
      const t = e.target.closest('[data-k],[data-showadded]'); if (t && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); t.click(); }
    });
    p.addEventListener('click', e => { if (st.pick && e.target.isConnected && !body.contains(e.target) && !e.target.closest('.pm-pn-x')) { st.pick = false; paint(); } });   // a click on the panel header closes the open list (a repainted, detached target is a click the body already handled)
    body.onclick = async e => {
      if (e.target.closest('[data-pickbtn]')) return setPick(!st.pick);
      const zo = e.target.closest('[data-zv]'); if (zo) return chooseZone(zo.dataset.zv);
      if (st.pick && !e.target.closest('[data-pick]')) { st.pick = false; if (!e.target.closest('button,[data-k],[data-showadded],[data-remove],[data-test],[data-add],[data-ipadd],a,input')) return paint(); }   // a click elsewhere closes the list
      if (e.target.closest('[data-k],[data-showadded]')) st.pick = false;
      const rm = e.target.closest('[data-remove]');
      if (rm) {
        const id = rm.dataset.remove; rm.disabled = true; rm.textContent = 'Removing…';
        try {
          if (id[0] === 'z') {   // WavWiz Player / Browser: take it out of its zone(s), so it waits to be added again
            const zid = +id.slice(1);
            for (const g of S.groups.filter(g => (g.deviceIds || []).includes(zid))) await api('/groups/' + g.id, { method: 'PATCH', body: { name: g.name, deviceIds: g.deviceIds.filter(x => x !== zid) } });
          } else {   // AirPlay / Cast / DLNA: the same call as Forget speaker (leaves every zone, forgotten, disconnected)
            await api('/players/' + encodeURIComponent(st.kind + ':' + id), { method: 'DELETE' });
          }
          toast('Speaker removed'); await refreshAll(); return search(false);
        } catch (e2) { toast(e2.data?.text || e2.message, true); return paint(); }
      }
      const tab = e.target.closest('[data-k]'); if (tab) { st.kind = tab.dataset.k; st.found = []; st.note = ''; st.byIp = st.byIp && st.kind === 'cast'; return search(st.kind !== 'dlna'); }
      if (e.target.closest('[data-showadded]')) { st.showAdded = !st.showAdded; return paint(); }
      if (e.target.closest('[data-again]')) return search(true);
      if (e.target.closest('[data-byip]')) { st.byIp = true; if (st.kind !== 'cast') { st.kind = 'cast'; st.note = 'Add by IP address works for Cast speakers and TVs. For AirPlay or DLNA, check the speaker is on the same network and Search again.'; search(false); } else paint(); return; }
      const t = e.target.closest('[data-test]'), a = e.target.closest('[data-add]'), ip = e.target.closest('[data-ipadd]');
      try {
        if (t) { t.disabled = true; t.textContent = 'Playing…'; const id = t.dataset.test;
          if (id[0] === 'z') await api('/zones/' + id.slice(1) + '/test-sound', { method: 'POST', body: {} });
          else { const r = await api('/' + st.kind + '/setup/test', { method: 'POST', body: { key: id } }); if (r.ok === false) throw Object.assign(new Error(r.text || r.title || 'The test sound did not play.'), {}); }
          st.note = 'Test sound sent. Did you hear it? If yes, press Add. If not, check the speaker’s volume and input.'; return paint(); }
        if (a) { const tg = await targetGroup(); if (!tg) return; a.disabled = true; a.textContent = 'Adding…'; const id = a.dataset.add;
          if (id[0] === 'z') {
            const zid = +id.slice(1);
            if (tg.newZone) await api('/groups', { method: 'POST', body: { name: tg.newZone, deviceIds: [zid], own: true } });
            else { for (const g of S.groups.filter(g => (g.deviceIds || []).includes(zid) && g.id !== tg.groupId)) await api('/groups/' + g.id, { method: 'PATCH', body: { name: g.name, deviceIds: g.deviceIds.filter(x => x !== zid) } });
              const g = S.groups.find(x => x.id === tg.groupId); if (g) await api('/groups/' + g.id, { method: 'PATCH', body: { name: g.name, deviceIds: [...new Set([...(g.deviceIds || []), zid])] } }); }
          } else await api('/' + st.kind + '/setup/add', { method: 'POST', body: { key: id, ...tg } });
          toast('Speaker added'); await refreshAll(); return search(false); }
        if (ip) { const addr = body.querySelector('[data-ipaddr]').value.trim(), nm = body.querySelector('[data-ipname]').value.trim(); if (!addr) return toast('Type the speaker’s IP address.', true);
          await api('/cast/setup/byip', { method: 'POST', body: nm ? { address: addr, name: nm.slice(0, 40) } : { address: addr } }); st.byIp = false; toast('Looking for it at ' + addr); return search(false); }
      } catch (e2) { toast(e2.data?.text || e2.message, true); paint(); }
    };
    search(true);
  }

  // ---------------- Backup / File actions ----------------
  async function backupPanel(at) {
    if (!needAdmin(at, 'Backups need the administrator. Enter the administrator password.', () => backupPanel(at))) return;
    const { body, fit } = panel('Backup & admin password', at);
    body.innerHTML = '<div class="pm-pn-acts">' +
      '<div data-b="now"><b>Back up now</b><small>Saves a backup on the server PC (the last 10 are kept)</small></div>' +
      '<div data-b="export"><b>Export settings</b><small>Downloads a backup file to this device</small></div>' +
      (isPhone() ? '' : '<div data-b="import"><b>Import settings…</b><small>Restores from a backup file</small></div>') +
      '<div data-b="restore"><b>Restore backup…</b><small>Pick one of the backups saved on the server</small></div><hr>' +
      '<div data-b="pw"><b>Administrator password…</b><small>Change the admin password</small></div></div><div class="pm-pn-sub"></div>' +
      '<input type="file" accept=".wavwizbackup" hidden data-file>';
    const sub = body.querySelector('.pm-pn-sub'), file = body.querySelector('[data-file]');
    const summary = pv => pv && typeof pv === 'object' ? Object.entries(pv).filter(([, v]) => ['string', 'number'].includes(typeof v)).slice(0, 6).map(([k, v]) => esc(k) + ': ' + esc(v)).join(' · ') : '';
    file.onchange = async () => {
      const f = file.files?.[0]; file.value = ''; if (!f) return; const raw = await f.arrayBuffer();
      try { const pv = await api('/backup/preview', { method: 'POST', raw });
        sub.innerHTML = '<p class="nt">Import <b>' + esc(f.name) + '</b>? ' + summary(pv) + ' A backup of the current settings is saved first so you can undo.</p><div class="pm-pn-btns"><button type="button" data-x>Cancel</button><button type="button" class="pri" data-go>Import</button></div>';
        sub.querySelector('[data-x]').onclick = () => sub.innerHTML = '';
        sub.querySelector('[data-go]').onclick = async () => { try { await api('/backup/import', { method: 'POST', raw }); toast('Settings imported'); setTimeout(() => location.reload(), 800); } catch (e) { msg(sub, e.message, true); } };
      } catch (e) { sub.innerHTML = '<p class="nt bad">This file can\'t be used. ' + esc(e.message) + '</p>'; }
      fit();
    };
    body.querySelector('.pm-pn-acts').onclick = async e => {
      const b = e.target.closest('[data-b]'); if (!b) return;
      try {
        if (b.dataset.b === 'now') { const r = await api('/backup/now', { method: 'POST' }); toast('Backup saved on the server PC' + (r.createdAt ? ', ' + new Date(r.createdAt).toLocaleString() : '')); }
        if (b.dataset.b === 'export') { await download('/backup', 'WavWiz-' + new Date().toISOString().slice(0, 10) + '.wavwizbackup'); toast('Settings exported'); }
        if (b.dataset.b === 'import') file.click();
        if (b.dataset.b === 'restore') {
          const list = await api('/backup/list');
          sub.innerHTML = list.length ? '<p class="nt">Pick a backup saved on this server:</p>' + list.map(x => '<div class="pm-pn-row" data-r="' + esc(x.name) + '"><div class="grow"><b>' + esc(new Date(x.createdAt).toLocaleString()) + '</b><small>' + (x.kind === 'before-restore' ? 'saved before a restore · ' : '') + Math.max(1, Math.round((x.size || 0) / 1024)) + ' KB</small></div></div>').join('')
            : '<p class="nt">No saved backups yet. Use Back up now first.</p>';
          fit();
        }
        if (b.dataset.b === 'pw') {
          sub.innerHTML = '<input type="password" class="pm-pn-in" data-cur placeholder="Current password" autocomplete="current-password"><input type="password" class="pm-pn-in" data-new placeholder="New password (8+ characters)" autocomplete="new-password"><div class="pm-pn-btns"><button type="button" class="pri" data-pwgo>Change password</button></div>';
          sub.querySelector('[data-pwgo]').onclick = async () => { try { await api('/auth/password', { method: 'POST', body: { current: sub.querySelector('[data-cur]').value, password: sub.querySelector('[data-new]').value } }); toast('Administrator password changed'); sub.innerHTML = ''; } catch (x) { msg(sub, x.message, true); fit(); } };
          fit();
        }
      } catch (x) { toast(x.message, true); }
    };
    sub.onclick = async e => {
      const r = e.target.closest('[data-r]'); if (!r) return; const name = r.dataset.r, label = r.textContent.trim();
      try { const pv = await api('/backup/preview-saved', { method: 'POST', body: { name } });
        sub.innerHTML = '<p class="nt">Restore the backup from <b>' + esc(label) + '</b>? ' + summary(pv) + ' The current settings are saved first so you can undo.</p><div class="pm-pn-btns"><button type="button" data-x>Cancel</button><button type="button" class="pri" data-go>Restore</button></div>';
        sub.querySelector('[data-x]').onclick = () => sub.innerHTML = '';
        sub.querySelector('[data-go]').onclick = async () => { try { await api('/backup/restore-saved', { method: 'POST', body: { name } }); toast('Backup restored'); setTimeout(() => location.reload(), 800); } catch (x) { msg(sub, x.message, true); } };
        fit();
      } catch (x) { toast(x.message, true); }
    };
  }

  // ---------------- Premium r5: Music folders (was "coming soon", so a fresh install could not add music at all) ----------------
  async function musicFoldersPanel(at) {
    const pn = panel('Music folders', at); pn.p.classList.add('acc-form'); pn.body.classList.add('accf');
    const draw = async () => {
      let roots = [], st = null; try { [roots, st] = await Promise.all([api('/library/roots'), api('/library/status')]); } catch (x) { msg(pn.body, x.message, true); }
      pn.body.innerHTML = '<div class="sm">' + (st ? (st.scanning ? 'Scanning… ' + (st.progress ? st.progress.done + ' of ' + st.progress.total : '') : (st.tracks || 0).toLocaleString('en-US') + ' songs in the library') : '') + '</div>' +
        '<div class="lb2">Folders WavWiz scans</div>' + (roots.length ? roots.map(r => '<div class="mfr"><div class="grow"><b>' + esc(r.path).replace(/([\\/])/g, '$1<wbr>') + '</b><small>' + (r.lastError ? esc(r.lastError) : (r.tracks || 0) + ' songs') + '</small></div>' + (isAdmin() ? '<span class="btn sm dng" data-rm="' + r.id + '">Remove</span>' : '') + '</div>').join('') : '<div class="sm">No music folder yet. Add the folder that holds your music, for example D:\\Music or \\\\NAS\\Music.</div>') +
        (isAdmin() ? '<div class="lb2">Add a folder</div><div class="mfadd"><input class="inp" name="path" placeholder="D:\\Music or \\\\server\\share\\Music" autocomplete="off"><span class="btn pri" data-x="add">Add</span></div>' : '<div class="sm">Only an Admin can add folders.</div>') +
        '<div class="pm-pn-msg"></div><div class="pf"><span class="btn ghost" data-x="scan">Rescan</span><span class="btn" data-x="close">Done</span></div>';
      pn.body.querySelector('[data-x=close]').onclick = pn.close;
      pn.body.querySelector('[data-x=scan]').onclick = async () => { try { await api('/library/rescan', { method: 'POST', body: {} }); toast('Rescanning'); setTimeout(draw, 800); } catch (x) { msg(pn.body, x.message, true); } };
      pn.body.querySelectorAll('[data-rm]').forEach(b => b.onclick = async () => { try { await api('/library/roots/' + b.dataset.rm, { method: 'DELETE' }); draw(); refreshAll(); } catch (x) { msg(pn.body, x.message, true); } });
      const add = async () => { const v = pn.body.querySelector('[name=path]').value.trim(); if (!v) return; try { await api('/library/roots', { method: 'POST', body: { path: v } }); toast('Folder added · scanning'); draw(); setTimeout(refreshAll, 2500); } catch (x) { msg(pn.body, x.message, true); } };
      const ab = pn.body.querySelector('[data-x=add]'); if (ab) { ab.onclick = add; pn.body.querySelector('[name=path]').addEventListener('keydown', e => { if (e.key === 'Enter') add(); }); }
      pn.fit();
    };
    await draw();
    const t = setInterval(async () => { if (!pn.p.isConnected) return clearInterval(t); try { const st = await api('/library/status'); if (st.scanning) draw(); } catch { } }, 3000);
  }
  return { musicFoldersPanel, panel, signInAdmin, needAdmin, addSpeakerPanel, backupPanel, closeAll };
}
