// WavWiz Premium r5 Settings › Music: "Folders & view" and "Artwork & history" tabs (renders desktop-settings-music, desktop-settings-music-advanced,
// phone-settings-music(-2,-3), phone-settings-music-advanced(-2,-3)) on the real APIs: /library/roots (+ DELETE, POST /library/rescan), /library/status,
// /library/nas (+ /test, /remove), /remote/servers (+ /test, /remove), /settings (library.onlineArt, acoustid.apiKey), POST /library/art/rebuild,
// /history, /lastfm (+ /connect, /finish, /disconnect).
import { loadLibPrefs, saveLibPrefs, resetLibView, DEF_SORTS } from '../js/libsort.js';
// HWMP-122 (Trevor, Dec 20 2026): Premium Library tile size is Small / Medium / Large (Medium default), kept per device in localStorage pm.libTileSize.
export const PM_TILE_KEY = 'pm.libTileSize';
export const PM_TILE_SIZES = [['small', 'Small'], ['medium', 'Medium'], ['large', 'Large']];
export function pmTileSize(store = globalThis.localStorage) { try { const v = store?.getItem(PM_TILE_KEY); return PM_TILE_SIZES.some(([k]) => k === v) ? v : 'medium'; } catch { return 'medium'; } }
export function applyPmTileSize() { try { document.documentElement.dataset.pmtiles = pmTileSize(); } catch { } }   // Library view (this device), shared with classic
import { loadPlAsk, savePlAsk } from '../js/plsave.js';
export function installMus5(ctx) {
  const { S, api, esc, I, toast, render } = ctx;
  const D = { roots: null, st: null, nas: null, rem: null, set: null, lf: null, hist: null, at: 0, remType: 'subsonic' };
  async function load(force) {
    if (!force && Date.now() - D.at < 8000) return; D.at = Date.now();
    const [roots, st, nas, rem, set, lf, hist] = await Promise.all(['/library/roots', '/library/status', '/library/nas', '/remote/servers', '/settings', '/lastfm', '/history?limit=6'].map(u => api(u).catch(() => null)));
    Object.assign(D, { roots: roots || [], st, nas, rem, set: set || {}, lf, hist: Array.isArray(hist) ? hist : (hist?.items || []) }); render();
  }
  const card = (t, d, b, wide) => '<div class="card s5c' + (wide ? ' s5wide' : '') + '"><h3>' + t + '</h3>' + (d ? '<div class="d">' + d + '</div>' : '') + b + '</div>';
  const btn = (t, k, v = '', c = '') => '<span class="btn sm ' + c + '" role="button" tabindex="0" data-m5="' + k + '"' + (v !== '' ? ' data-v="' + esc(v) + '"' : '') + '>' + t + '</span>';
  const inp = (k, ph, type = 'text') => '<input class="m5in" data-m5i="' + k + '" type="' + type + '" placeholder="' + esc(ph) + '" aria-label="' + esc(ph) + '" autocomplete="off">';
  const lr = (ic, t, d, right) => '<div class="lr"><span class="ic">' + I(ic, 15) + '</span><div class="grow"><b>' + t + '</b><small>' + d + '</small></div>' + right + '</div>';
  function tabs(cur) { return '<div class="seg pc5tabs m5tabs">' + [['folders', 'Folders &amp; view'], ['art', 'Artwork &amp; history']].map(([k, l]) => '<span' + (cur === k ? ' class="on"' : '') + ' data-m5="tab" data-v="' + k + '">' + l + '</span>').join('') + '</div>'; }
  // Library view (this device): classic's wavwiz.libprefs.v1 keys, so both UIs open the Library the same way. Redraws listeners via 'wavwiz:libprefs'.
  function libView() {
    const p = loadLibPrefs(), sg = (k, cur, opts) => '<div class="seg">' + opts.map(([v, l]) => '<span role="radio" tabindex="0" aria-checked="' + (cur === v) + '"' + (cur === v ? ' class="on"' : '') + ' data-m5="lv" data-k="' + k + '" data-v="' + v + '">' + l + '</span>').join('') + '</div>';
    const sw = (on, k, l) => '<div class="sw' + (on ? ' on' : '') + '" role="switch" tabindex="0" aria-checked="' + !!on + '" aria-label="' + l + '" data-m5="lv" data-k="' + k + '"></div>';
    const row = (t, s, c) => '<div class="tgl m5lv"><div class="grow"><b>' + t + '</b>' + (s ? '<small>' + s + '</small>' : '') + '</div>' + c + '</div>';
    return '<div class="card s5c s5wide m5lvc"><div class="row" style="gap:10px"><h3 class="grow">Library view</h3><span class="chip">This device</span></div><div class="d">How the Library looks on this device. Tile size applies everywhere the Library shows tiles.</div>' +
      row('Default view', '', sg('defView', p.defView, [['grid', 'Tiles'], ['list', 'List']])) + row('Tile size', 'Small, Medium or Large tiles in the Library and on Home', sg('tileSize', pmTileSize(), PM_TILE_SIZES)) +
      row('Default sort', 'Artist, Album, Recently added, or Year', phoneUi() ? defSortPill(p.defSort) : sg('defSort', p.defSort, DEF_SORTS)) + row('Remember view per tab', 'Switching a tab to List keeps it that way', sw(p.remember, 'remember', 'Remember view per tab')) +
      row('Ask to save playlist changes when clearing the queue', 'Only when the queue has edits that are not saved to its playlist', sw(loadPlAsk(), 'plask', 'Ask to save playlist changes')) +
      '<div class="row" style="justify-content:flex-end;margin-top:8px"><span class="btn sm ghost" role="button" tabindex="0" data-m5="lv" data-k="reset">Reset to defaults</span></div></div>';
  }
  // Dec 25 2026 (Trevor, iPhone: the Default sort choices wrapped onto two lines; he picked option 2): on the phone the Default sort row shows one pill
  // with the current sort and a down chevron. Tapping it opens a bottom sheet like the Library "Sort by" sheet. Desktop keeps the four chips.
  const phoneUi = () => document.documentElement.classList.contains('handset');
  const sortLabel = v => (DEF_SORTS.find(([k]) => k === v) || DEF_SORTS[0])[1];
  function defSortPill(cur) {
    const lab = sortLabel(cur);
    return '<div class="ds-pick" role="button" tabindex="0" aria-haspopup="dialog" aria-label="Default sort: ' + esc(lab) + '" data-m5="dsopen"><span class="ds-val">' + esc(lab) + '</span><span class="ds-ch" aria-hidden="true">' + I('down', 14) + '</span></div>';
  }
  function openDefSortSheet() {
    document.querySelectorAll('.ds-sheet').forEach(x => x.remove());
    const cur = loadLibPrefs().defSort;
    const w = document.createElement('div'); w.className = 'pm-sheet pm-sort5 ds-sheet';
    w.innerHTML = '<div class="pm-sheet-bg"></div><div class="glass pm-pop pm-sheet-c" role="dialog" aria-label="Default sort"><div class="pm-sheet-grip"></div><div class="h">Default sort</div><div class="s5rows" role="menu">' +
      DEF_SORTS.map(([v, l]) => '<div class="s5r' + (cur === v ? ' on' : '') + '" role="menuitemradio" aria-checked="' + (cur === v) + '" tabindex="0" data-ds="' + v + '"><span class="ck">' + (cur === v ? I('check', 17) : '') + '</span><b>' + esc(l) + '</b></div>').join('') + '</div></div>';
    // The sheet sits on <body>, outside the app's click handler, so it handles its own taps.
    w.onclick = e => {
      if (e.target.closest('.pm-sheet-bg')) return w.remove();
      const r = e.target.closest('[data-ds]'); if (!r) return;
      w.remove();
      lvAct('defSort', r.dataset.ds);   // same save as the Default sort chips
    };
    w.onkeydown = e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.closest?.('[data-ds]')) { e.preventDefault(); e.target.closest('[data-ds]').click(); } };
    document.body.append(w);
  }
  function lvAct(k, v) {
    const p = loadLibPrefs();
    if (k === 'plask') savePlAsk(!loadPlAsk());
    else if (k === 'reset') { try { localStorage.removeItem(PM_TILE_KEY); } catch { } applyPmTileSize(); saveLibPrefs(resetLibView(p)); toast('Library view reset to defaults'); }
    else if (k === 'remember') saveLibPrefs({ ...p, remember: !p.remember });
    else if (k === 'defSort') saveLibPrefs({ ...p, defSort: v, sort: { ...p.sort, albums: v } });
    else if (k === 'tileSize') { try { localStorage.setItem(PM_TILE_KEY, PM_TILE_SIZES.some(([x]) => x === v) ? v : 'medium'); } catch { } applyPmTileSize(); }
    else saveLibPrefs({ ...p, [k]: v });
    window.dispatchEvent(new CustomEvent('wavwiz:libprefs')); render();
  }
  function folders() { const f = foldersBase(); return D.roots ? f + libView() : f; }
  function foldersBase() {
    if (!D.roots) { load(); return '<div class="card s5c s5wide"><div class="d">Loading…</div></div>'; }
    const sc = D.st?.progress || D.st?.library?.progress, scanning = D.st?.scanning || D.st?.library?.scanning;
    return card('Music folders', 'Read from the server PC. Files are never modified.', D.roots.map(r => lr('folder', esc(r.path), (r.tracks ?? 0).toLocaleString() + ' tracks' + (r.lastError ? ' · ' + esc(r.lastError) : ''), btn('Remove', 'rmroot', r.id, 'dng'))).join('') +
        '<div class="m5row">' + inp('path', 'D:\\Music or \\\\NAS\\music') + btn('Add', 'addroot', '', 'pri') + '</div><div class="row" style="gap:12px;margin-top:12px">' + btn('Rescan now', 'rescan') + '<span class="d" style="margin:0">' + (scanning ? 'Scanning' + (sc ? ' ' + sc.done + '/' + sc.total + '…' : '…') : '') + '</span></div>', true) +
      card('Network share logins (NAS)', 'Save the login first, then add the folder above. The password is encrypted and never shown again.', (D.nas?.shares || []).map(n => lr('lock', esc(n.share), 'as ' + esc(n.user || '') + (n.connected ? ' · connected' : n.lastError ? ' · ' + esc(n.lastError) : ''), btn('Test', 'nastest', n.share) + btn('Forget', 'nasrm', n.share, 'dng'))).join('') +
        // HWMP-122 (Trevor, Dec 20 2026): one clean horizontal form row on the full-width card
        '<div class="m5row m5form5">' + inp('nshare', '\\\\NAS\\Music') + inp('nuser', 'User name') + inp('npass', 'Password', 'password') + btn('Save', 'nassave', '', 'pri') + '</div>', true) +
      (() => {
        const isJf = D.remType === 'jellyfin';
        const isPh = document.documentElement.classList.contains('handset');
        const srvRows = (D.rem?.servers || []).map(x => {
          const jf = x.type === 'jellyfin';
          const status = x.auth === 'signin' ? 'sign in again' : x.online ? 'connected' : x.lastError ? x.lastError : 'saved';
          const ver = jf && x.serverVersion ? ' · Jellyfin ' + x.serverVersion : '';
          const sub = isPh
            ? (jf ? 'Jellyfin' : 'Subsonic') + ' · ' + esc(status)
            : esc(x.url) + ' · as ' + esc(x.user || '') + ' · ' + esc(status) + esc(ver);
          const pill = jf ? '<span class="rem-type-pill">Jellyfin</span>' : '';
          const head = '<div class="rem-srv-card' + (x.lastError ? ' err' : '') + '"><div class="rem-srv-top"><div class="grow rem-srv-info"><div class="rem-srv-name"><b>' + esc(x.label || x.url) + '</b>' + pill + '</div><small>' + sub + '</small></div><div class="rem-srv-acts">' + btn('Test', 'remtest', x.id) + btn('Remove', 'remrm', x.id, 'dng') + '</div></div>' +
            (jf && x.auth === 'signin' ? '<div class="m5row rem-signin-row"><input class="m5in" data-m5si="' + esc(x.id) + '" type="password" placeholder="Password" aria-label="Password" autocomplete="current-password">' + btn('Sign in', 'remsignin', x.id, 'pri') + '</div>' : '') +
            '</div>';
          const switches = jf ? '<div class="rem-switches">' +
            '<div class="tgl m5lv"><div class="grow"><b>Report plays to Jellyfin</b><small>Tells Jellyfin when a song starts, how far it plays, and when it stops.</small></div><div class="sw' + (x.reportPlays !== false ? ' on' : '') + '" role="switch" tabindex="0" aria-checked="' + (x.reportPlays !== false) + '" aria-label="Report plays to Jellyfin" data-m5="remopt" data-k="reportPlays" data-v="' + esc(x.id) + '"></div></div>' +
            '<div class="tgl m5lv"><div class="grow"><b>Sync favorites</b><small>Hearts on songs from this server stay in sync both ways.</small></div><div class="sw' + (x.syncFavorites !== false ? ' on' : '') + '" role="switch" tabindex="0" aria-checked="' + (x.syncFavorites !== false) + '" aria-label="Sync favorites" data-m5="remopt" data-k="syncFavorites" data-v="' + esc(x.id) + '"></div></div>' +
            '</div>' : '';
          return head + switches;
        }).join('');
        const typeRow = '<div class="tgl m5lv rem-type-row"><div class="grow"><b>Server type</b></div><div class="seg" role="radiogroup" aria-label="Server type">' +
          '<span role="radio" tabindex="0" aria-checked="' + (!isJf) + '"' + (!isJf ? ' class="on"' : '') + ' data-m5="remtype" data-v="subsonic">Navidrome / Subsonic</span>' +
          '<span role="radio" tabindex="0" aria-checked="' + isJf + '"' + (isJf ? ' class="on"' : '') + ' data-m5="remtype" data-v="jellyfin">Jellyfin</span>' +
          '</div></div>';
        const form = '<div class="m5row m5form5">' + inp('rurl', isJf ? 'http://192.168.1.20:8096' : 'http://192.168.1.20:4533') + inp('ruser', 'User name') + inp('rpass', 'Password', 'password') + inp('rlabel', 'Label (optional)') + btn('Add', 'remadd', '', 'pri') + '</div>';
        const note = isJf ? '<div class="rem-note">The password is not saved. WavWiz keeps only a sign-in token, stored encrypted on this server. If the token is revoked, you sign in again.</div>' : '';
        return card('Remote libraries', 'Subsonic / OpenSubsonic servers such as Navidrome, and Jellyfin servers. Songs show under Library › Remote.', srvRows + typeRow + form + note, true);
      })();
  }
  function art() {
    if (!D.set) { load(); return '<div class="card s5c s5wide"><div class="d">Loading…</div></div>'; }
    const on = D.set['library.onlineArt'] !== false, key = D.set['acoustid.apiKey'], lf = D.lf;
    return card('Online art', 'Only artist and album names are sent.', '<div class="tgl"><div class="grow"><b>Look up covers and photos online</b></div><div class="sw' + (on ? ' on' : '') + '" role="switch" tabindex="0" aria-checked="' + on + '" data-m5="art"></div></div><div class="row" style="gap:8px;margin-top:10px">' + btn('Rebuild covers', 'rebuild') + btn('Look up missing covers', 'lookup') + '</div><div class="d">Sources: MusicBrainz, Cover Art Archive, Wikidata, Wikimedia Commons, TheAudioDB.</div>') +
      card('AcoustID / Chromaprint (tag auto-fill)', 'Used by Tag &amp; cover fix to look up MusicBrainz recordings.', '<div class="m5row">' + inp('acoustid', key ? 'Key saved · paste a new one to replace it' : 'Paste AcoustID application API key') + btn('Save', 'acoustid', '', 'pri') + '</div><div class="d">' + (key ? 'Key saved.' : 'No key yet — fingerprint lookup stays off until one is saved.') + '</div>') +
      card('Listening history', 'Recently played', (D.hist || []).slice(0, 4).map(h => lr('music', esc(h.title || h.item?.title || ''), esc([h.artist || h.item?.artist, h.zone || h.zoneName].filter(Boolean).join(' · ')), '')).join('') + '<div class="row" style="margin-top:10px">' + btn('Refresh', 'refresh') + '</div><div class="d">A song counts after half of it plays (or 4 minutes). The last 500 plays are kept.</div>') +
      card('Last.fm', 'Scrobble what plays.', !lf ? '<div class="d">Only the administrator can change this.</div>' : (lf.connected ? '<div class="d">Connected as ' + esc(lf.user || '') + '.</div><div class="row" style="gap:8px;margin-top:10px">' + btn('Disconnect', 'lfoff', '', 'dng') + '</div>'
        : inp('lfkey', lf.hasKey ? 'API key saved' : 'Last.fm API key') + inp('lfsecret', lf.hasKey ? 'Shared secret saved' : 'Last.fm shared secret', 'password') + '<div class="row" style="gap:8px;margin-top:10px">' + btn('Save keys', 'lfkeys', '', 'pri') + (lf.hasKey ? btn('Connect', 'lfconnect') : '') + (lf.pending ? btn('Finish', 'lffinish') : '') + '</div><div class="d">You need your own Last.fm API key. Allow WavWiz on Last.fm, then press Finish.</div>'));
  }
  const val = (root, k) => (root.querySelector('[data-m5i="' + k + '"]')?.value || '').trim();
  async function act(el) {
    const k = el.dataset.m5, v = el.dataset.v, root = el.closest('.cards, .s5cards') || document;
    if (k === 'tab') { S.musTab = v; return render(); }
    if (k === 'lv') return lvAct(el.dataset.k, v);
    if (k === 'remtype') { D.remType = v === 'jellyfin' ? 'jellyfin' : 'subsonic'; render(); return; }
    if (k === 'dsopen') return openDefSortSheet();
    try {
      switch (k) {
        case 'refresh': return load(true);
        case 'rmroot': await api('/library/roots/' + v, { method: 'DELETE' }); toast('Folder removed'); break;
        case 'addroot': { const p = val(root, 'path'); if (!p) return; await api('/library/roots', { method: 'POST', body: { path: p } }); toast('Folder added · scanning'); break; }
        case 'rescan': await api('/library/rescan', { method: 'POST', body: {} }); toast('Rescanning'); break;
        case 'nastest': { const r = await api('/library/nas/test', { method: 'POST', body: { share: v } }); toast(r.ok === false ? (r.error || 'Could not connect') : 'Connected', r.ok === false); break; }
        case 'nasrm': await api('/library/nas/remove', { method: 'POST', body: { share: v } }); toast('Login forgotten'); break;
        case 'nassave': { const share = val(root, 'nshare'), user = val(root, 'nuser'), password = root.querySelector('[data-m5i=npass]')?.value || ''; if (!share || !user) return toast('Type the share and the user name.', true); const r = await api('/library/nas', { method: 'POST', body: { share, user, password } }); toast(r.message || 'Saved'); break; }
        case 'remtest': { const r = await api('/remote/servers/test', { method: 'POST', body: { id: v } }); toast(r.ok ? 'Connected' : (r.error || 'Could not connect'), !r.ok); break; }
        case 'remrm': await api('/remote/servers/remove', { method: 'POST', body: { id: v } }); toast('Removed'); break;
        case 'remadd': { const url = val(root, 'rurl'), user = val(root, 'ruser'), password = root.querySelector('[data-m5i=rpass]')?.value || '', label = val(root, 'rlabel'); if (!url) return toast('Type the server address.', true); const r = await api('/remote/servers', { method: 'POST', body: { type: D.remType, url, user, password, label: label || null } }); const pwEl = root.querySelector('[data-m5i=rpass]'); if (pwEl) pwEl.value = ''; toast(r.message || 'Saved'); break; }
        case 'remopt': { const optKey = el.dataset.k; const cur = (D.rem?.servers || []).find(s => s.id === v); if (!cur || !optKey) return; const next = !(cur[optKey] !== false); await api('/remote/servers/options', { method: 'POST', body: { id: v, [optKey]: next } }); break; }
        case 'remsignin': { const pwEl = root.querySelector('[data-m5si="' + v + '"]'); const password = pwEl?.value || ''; if (!password) return toast('Enter the password.', true); const r = await api('/remote/servers/signin', { method: 'POST', body: { id: v, password } }); if (pwEl) pwEl.value = ''; toast(r.message || 'Signed in'); break; }
        case 'art': await api('/settings', { method: 'PUT', body: { 'library.onlineArt': !(D.set['library.onlineArt'] !== false) } }); break;
        case 'lookup': { const r = await api('/library/online-art/retry', { method: 'POST', body: {} }); toast('Looking up ' + (r.queued ?? 0) + ' missing covers and photos'); break; }   // Phase 3: the only manual online lookup
        case 'rebuild': await api('/library/art/rebuild', { method: 'POST', body: {} }); toast('Rebuilding covers'); break;
        case 'acoustid': { const key = val(root, 'acoustid'); if (!key) return; await api('/settings', { method: 'PUT', body: { 'acoustid.apiKey': key } }); toast('AcoustID key saved'); break; }
        case 'lfkeys': { const apiKey = val(root, 'lfkey'), secret = root.querySelector('[data-m5i=lfsecret]')?.value?.trim() || ''; if (!apiKey || !secret) return toast('Type the API key and the shared secret.', true); await api('/lastfm', { method: 'PUT', body: { apiKey, secret, enabled: true } }); toast('Keys saved. Press Connect.'); break; }
        case 'lfconnect': { const r = await api('/lastfm/connect', { method: 'POST', body: {} }); if (r.url) window.open(r.url, '_blank', 'noopener'); toast('Allow WavWiz on Last.fm, then press Finish.'); break; }
        case 'lffinish': await api('/lastfm/finish', { method: 'POST', body: {} }); toast('Last.fm connected'); break;
        case 'lfoff': await api('/lastfm/disconnect', { method: 'POST', body: {} }); toast('Last.fm disconnected'); break;
      }
    } catch (e) { toast(e.message, true); }
    load(true);
  }
  return { tabs, folders, art, act, load };
}
