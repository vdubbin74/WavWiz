// WavWiz 0.3.0 §5: ONE "Scenes & Schedules" window (replaces the separate Scenes and Schedules pages). Same dialog shell and size as Settings
// (up to 1200 px); a full-screen sheet on phones (≤ 1100 px). Roles: View = read-only with disabled buttons + ADMIN tag; Control = Run scenes,
// Run now / Skip next / Snooze / Stop; Admin = everything. The UI checks isAdmin before offering edit actions (the API requires Admin for them).
import { wsel } from './wwselect.js';
import * as Z from './zones40.js';
import { h, api, toast, dialog, ask } from './util.js';
import { inlineDraft, editingIn } from './popover.js';   // 0.7.1 t2033u
import { canControl, isAdmin, adminOnly } from './ui.js';
import { undoToast } from './settingsui.js';
import { NARROW_MAX } from './phonelook.js';

export const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const ACTIONS = [['play', 'Play something'], ['scene', 'Apply a scene'], ['volumes', 'Set volumes'], ['stop', 'Stop playback'], ['all_off', 'All off']];
export const LABELS = { play: 'Play something', play_radio: 'Play radio', scene: 'Apply a scene', volumes: 'Set volumes', stop: 'Stop playback', all_off: 'All off' };
export const SLEEP = [['off', 'Off'], [15, '15 min'], [30, '30 min'], [45, '45 min'], [60, '60 min'], [90, '90 min'], ['song', 'End of song'], ['album', 'End of album'], ['custom', 'Custom…']];
const SEG_KEY = 'wavwiz.ss.seg';
const phone = () => typeof window !== 'undefined' && window.innerWidth <= NARROW_MAX;

/** "7:00 AM" or "07:00" depending on the locale (12/24 h follows the locale). */
export function fmtHm(hm, locale) {
  const [H, M] = String(hm || '0:0').split(':').map(Number); const d = new Date(2000, 0, 1, H, M);
  try { return d.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' }); } catch { return hm; }
}
/** Save allowed? At least one day, or a once-only date. */
export const canSave = (days, onceDate) => !!onceDate || !!(days && days.length > 0);
/** Plain one-line summary of what a schedule does. */
export function summary(r, { scenes = [], stations = [], zones = [], groups = [], jb = null } = {}) {
  const p = r.payload || {}; const zn = p.zoneKey ? Z.targetName(p.zoneKey, groups, jb) : ''; const zt = !zn ? '' : zn === 'zone unavailable' ? ' · zone unavailable' : ` · in ${zn}`; const sc = id => scenes.find(s => s.id === id)?.name; const st = id => stations.find(s => s.id === id)?.name;
  const where = p.sceneId ? ` · scene ${sc(p.sceneId) || '(deleted)'}` : (p.deviceIds || []).length ? ' · ' + p.deviceIds.map(id => zones.find(z => z.id === id)?.name || 'speaker').join(' + ') : '';
  switch (r.action) {
    case 'play': { const what = { playlist: 'playlist', album: 'album', track: 'song', radio: 'radio' }[p.source] || 'radio';
      return `Play ${what}: ${p.name || (p.source === 'radio' ? st(p.id) : '') || '…'}${where}${zt}${p.fadeMin ? ` · fade ${p.fadeMin} min` : ''}`; }
    case 'play_radio': return `Play radio: ${st(p.radioId) || '…'}${where}${zt}`;
    case 'scene': return `Apply scene: ${sc(p.sceneId) || '(deleted)'}`;
    case 'volumes': return `Set volumes on ${(p.devices || []).length} speaker(s)`;
    case 'stop': return 'Stop playback' + (p.zoneKey ? ` in ${Z.targetName(p.zoneKey, groups, jb)}` : '');
    case 'all_off': return 'All off · everything stops and speakers turn off';
  }
  return LABELS[r.action] || 'Schedule';
}
/** "Today 6:00 PM", "Tue 6:30 AM" relative to the server clock. */
export function whenLabel(iso, nowIso, locale) {
  if (!iso) return 'Paused';
  const d = new Date(iso), n = new Date(nowIso || Date.now()); const dd = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - new Date(n.getFullYear(), n.getMonth(), n.getDate())) / 864e5);
  const day = dd === 0 ? 'Today' : dd === 1 ? 'Tomorrow' : DAYS[d.getDay()];
  return `${day} ${fmtHm(`${d.getHours()}:${d.getMinutes()}`, locale)}`;
}
export function countdown(iso, nowIso) {
  const ms = new Date(iso) - new Date(nowIso || Date.now()); if (!(ms > 0)) return 'now';
  const m = Math.round(ms / 60000), hh = Math.floor(m / 60); return hh ? `in ${hh} h ${m % 60} m` : `in ${m} m`;
}

function sw(on, label, onchange, disabled) {
  const i = h('input', { type: 'checkbox', role: 'switch', checked: on, 'aria-label': label, disabled, onchange });
  return h('label', { class: 'switch ss-sw' }, i, h('span', { 'aria-hidden': 'true' }));
}
function moreMenu(items) {
  const btn = h('button', { class: 'btn sm iconsq', type: 'button', 'aria-haspopup': 'menu', 'aria-label': 'More', title: 'More' }, '⋯');
  btn.addEventListener('click', ev => {
    ev.stopPropagation(); document.querySelectorAll('.ss-menu').forEach(m => m.remove());
    const m = h('div', { class: 'ss-menu menu-pop', role: 'menu' }, items.filter(Boolean).map(([t, fn, dis]) => h('button', { role: 'menuitem', type: 'button', disabled: dis, onclick: () => { m.remove(); btn.focus({ preventScroll: true }); fn(); } }, t)));   // t2035u: focus back on ⋯ first - a confirm opens next to it
    btn.after(m); const off = e => { if (!m.contains(e.target)) { m.remove(); document.removeEventListener('pointerdown', off, true); } }; document.addEventListener('pointerdown', off, true);
    m.querySelector('button:not([disabled])')?.focus();
  });
  return btn;
}
const adminTag = () => h('span', { class: 'tag admintag', title: 'Only an administrator can change this.' }, 'ADMIN');

export function openScenesSchedules(S, refresh, { at } = {}) {
  const admin = isAdmin(S), ctlOk = canControl(S), locale = navigator.language;
  const body = h('div', { class: 'ss' });
  const clock = h('span', { class: 'small dim ss-clock' }, 'Server clock…');
  const sleepBtn = h('button', { class: 'btn sm ss-sleepbtn', type: 'button', 'aria-haspopup': 'menu' }, '☾ Sleep timer: Off');
  const d = dialog('Scenes & Schedules', body, [{ text: 'Close' }], { cls: 'settings-dlg ss-dlg' + (phone() ? ' ss-phone' : ''), onClose: () => { clearInterval(iv); refresh?.(); } });
  d.el.querySelector('header .grow').after(clock, sleepBtn);
  let data = { scenes: [], rows: [], stations: [], playlists: [], now: null, sleep: null, active: null };
  const seg = { v: (() => { try { return localStorage.getItem(SEG_KEY) || 'scenes'; } catch { return 'scenes'; } })() };

  async function load() {
    try {
      const [scenes, rows, ck, sl, stations] = await Promise.all([api('/scenes'), api('/schedules'), api('/schedules/clock'), api('/sleep'), api('/radio').catch(() => [])]);
      data = { ...data, scenes, rows, now: ck.now, server: ck.server, sleep: sl, stations };
    } catch (e) { body.replaceChildren(h('p', { class: 'err' }, 'Scenes and schedules could not be loaded. ', h('button', { class: 'btn sm', onclick: load }, 'Retry'))); return; }
    if (editingIn(body)) return;   // t2033u: a scene name is being typed - redraw when it ends
    draw();
  }
  function drawHead() {
    clock.textContent = `Times use the server PC’s clock (${data.server || 'server'}, ${data.now ? fmtHm(data.now.slice(11, 16), locale) : '—'})`;
    const s = data.sleep; sleepBtn.textContent = s && s.mode !== 'off' ? (phone() ? `☾ ${Math.ceil(s.remainingSec / 60)} min` : `☾ Sleep: ${Math.ceil(s.remainingSec / 60)} min`) : (phone() ? '☾ Sleep' : '☾ Sleep timer: Off'); sleepBtn.setAttribute('aria-label', s && s.mode !== 'off' ? `Sleep timer: ${Math.ceil(s.remainingSec / 60)} min` : 'Sleep timer: Off');
    if (!ctlOk) { sleepBtn.disabled = true; sleepBtn.title = 'View-only access.'; }
  }
  sleepBtn.addEventListener('click', () => openSleep(S, () => load()));

  function draw() {
    drawHead();
    const next = data.rows.find(r => r.enabled && r.nextRunAt);
    // F103: Next up is a vertical stack (title · countdown · summary) with its actions on their own row; icon in its own column.
    const nextStrip = next ? h('div', { class: 'ss-next' },
      h('div', { class: 'ss-nx-top' }, h('span', { class: 'ss-nx-ic', 'aria-hidden': 'true' }, next.alarm ? '⏰' : '🗓'),
        h('div', { class: 'ss-nx-txt' }, h('div', { class: 'ss-nx-t' }, h('b', null, 'Next up'), ` · ${next.name} · ${whenLabel(next.nextRunAt, data.now, locale)}`),
          h('div', { class: 'ss-nx-cd' }, countdown(next.nextRunAt, data.now)), h('div', { class: 'ss-nx-sum small dim' }, summary(next, data)))),
      h('div', { class: 'ss-nx-a' }, h('button', { class: 'btn sm', type: 'button', disabled: !ctlOk, onclick: () => skip(next) }, 'Skip next'),
        admin ? h('button', { class: 'btn sm', type: 'button', onclick: () => edit(next) }, 'Edit') : adminOnly(S, h('button', { class: 'btn sm', type: 'button' }, 'Edit')))) : null;
    const scenesCol = h('section', { class: 'ss-col', 'data-col': 'scenes', 'aria-label': 'Scenes' },
      h('div', { class: 'ss-ch' }, h('span', { class: 'ss-t' }, 'SCENES'), h('span', { class: 'dim' }, String(data.scenes.length)), h('span', { class: 'grow' }), admin ? null : adminTag(),
        adminOnly(S, h('button', { class: 'btn sm', type: 'button', onclick: capture }, '+ From current setup')), adminOnly(S, h('button', { class: 'btn sm', type: 'button', onclick: () => editScene(null) }, '+ New'))),
      data.scenes.length ? h('div', { class: 'ss-cards' }, data.scenes.map(sceneCard)) : h('p', { class: 'dim small' }, 'No scenes yet. A scene remembers which speakers are on and how loud they are.'));
    const schedCol = h('section', { class: 'ss-col', 'data-col': 'schedules', 'aria-label': 'Schedules and alarms' },
      h('div', { class: 'ss-ch' }, h('span', { class: 'ss-t' }, 'SCHEDULES & ALARMS'), h('span', { class: 'dim' }, String(data.rows.length)), h('span', { class: 'grow' }), admin ? null : adminTag(),
        adminOnly(S, h('button', { class: 'btn sm primary', type: 'button', onclick: () => edit(null, 'play') }, '+ Alarm')), adminOnly(S, h('button', { class: 'btn sm', type: 'button', onclick: () => edit(null, 'scene') }, '+ Schedule'))),
      data.rows.length ? h('div', { class: 'ss-rows' }, h('div', { class: 'ss-grp small dim' }, 'SORTED BY NEXT RUN'), data.rows.map(schedRow)) : h('p', { class: 'dim small' }, 'No schedules yet. Add an alarm to wake up to music, or a schedule to switch scenes.'),
      lastRun());
    const segBar = h('div', { class: 'seg ss-seg', role: 'tablist' }, [['scenes', `Scenes (${data.scenes.length})`], ['schedules', `Schedules & alarms (${data.rows.length})`]].map(([k, t]) =>
      h('button', { role: 'tab', type: 'button', 'aria-selected': String(seg.v === k), class: seg.v === k ? 'on' : '', onclick: () => { seg.v = k; try { localStorage.setItem(SEG_KEY, k); } catch { /* ok */ } draw(); } }, t)));
    const fab = admin && !phone() ? h('button', { class: 'btn primary ss-fab', type: 'button', 'aria-label': 'Add', onclick: () => seg.v === 'scenes' ? fabMenu([['From current setup', capture], ['New scene', () => editScene(null)]]) : fabMenu([['Alarm', () => edit(null, 'play')], ['Schedule', () => edit(null, 'scene')]]) }, '+') : null;
    body.replaceChildren(nextStrip, segBar, h('div', { class: 'ss-cols', 'data-seg': seg.v }, scenesCol, schedCol), fab);
  }
  function fabMenu(items) { const m = h('div', { class: 'ss-menu ss-fabmenu', role: 'menu' }, items.map(([t, fn]) => h('button', { role: 'menuitem', type: 'button', onclick: () => { m.remove(); fn(); } }, t))); body.append(m); const off = e => { if (!m.contains(e.target)) { m.remove(); document.removeEventListener('pointerdown', off, true); } }; setTimeout(() => document.addEventListener('pointerdown', off, true)); }
  function lastRun() {
    const last = data.rows.filter(r => r.lastRunAt).sort((a, b) => b.lastRunAt.localeCompare(a.lastRunAt))[0];
    return last ? h('div', { class: 'small dim ss-foot' }, `Last ran: ${last.name}, ${whenLabel(last.lastRunAt, data.now, locale)} · ${last.lastResult === 'OK' ? '✓' : (last.lastResult || '')}`) : null;
  }
  function sceneCard(sc) {
    const zones = S.zones || []; const on = (sc.members || []).filter(m => m.enabled); const vols = on.map(m => Math.round(m.volume));
    const used = data.rows.filter(r => r.payload?.sceneId === sc.id).length;
    return h('div', { class: 'card ss-card' + (sc.active ? ' on' : ''), 'data-scene': sc.id },
      h('div', { class: 'ss-n' }, h('span', { 'aria-hidden': 'true' }, sc.icon || '🎛'), h('b', null, sc.name), h('span', { class: 'grow' }), sc.active ? h('span', { class: 'tag c' }, 'ACTIVE') : null),
      h('div', { class: 'ss-dots', 'aria-label': `${on.length} of ${zones.length} speakers on` }, zones.map(z => h('i', { class: on.some(m => m.deviceId === z.id) ? '' : 'o', title: z.name }))),
      h('div', { class: 'small dim' }, `${on.length} speaker${on.length === 1 ? '' : 's'}${vols.length ? ' · ' + (Math.min(...vols) === Math.max(...vols) ? `${vols[0]}%` : `${Math.min(...vols)}–${Math.max(...vols)}%`) : ''}${used ? ` · used by ${used} schedule${used === 1 ? '' : 's'}` : ''}`),
      h('div', { class: 'row ss-a' }, h('button', { class: 'btn sm primary', type: 'button', disabled: !ctlOk, onclick: () => runScene(sc) }, 'Run'),
        adminOnly(S, h('button', { class: 'btn sm', type: 'button', onclick: () => editScene(sc) }, 'Edit')),
        moreMenu([['Update from current setup', () => captureInto(sc), !admin], ['Duplicate', () => dupScene(sc), !admin], ['Delete…', () => delScene(sc), !admin]])));
  }
  function schedRow(r) {
    const days = h('span', { class: 'ss-days', 'aria-label': r.onceDate ? 'Once' : 'Days: ' + [...r.days].map(x => DAYS[+x]).join(', ') }, r.onceDate ? h('b', null, 'Once ' + r.onceDate) : DAYS.map((t, i) => r.days.includes(String(i)) ? h('b', null, t[0]) : h('span', null, t[0])));
    const nxt = !r.enabled ? 'Paused' : r.skippedRunAt && r.skippedRunAt !== r.nextRunAt ? `Skipped ${whenLabel(r.skippedRunAt, data.now, locale).split(' ')[0]} · Next ${whenLabel(r.nextRunAt, data.now, locale)}` : r.nextRunAt ? 'Next: ' + whenLabel(r.nextRunAt, data.now, locale) : 'Done';
    return h('div', { class: 'ss-row' + (r.enabled ? '' : ' off'), 'data-sched': r.id },
      h('span', { class: 'ss-tm' }, fmtHm(r.time, locale)),
      h('div', { class: 'grow ss-mid' }, h('b', null, r.name), ' ', h('span', { class: 'tag' + (r.alarm ? ' al' : '') }, r.alarm ? 'ALARM' : 'SCHEDULE'), h('div', { class: 'small dim' }, summary(r, { ...data, zones: S.zones || [] }))),
      h('div', { class: 'ss-when' }, days, h('div', { class: 'small dim' }, nxt)),
      adminOnly(S, sw(r.enabled, `${r.name} on or off`, async ev => { try { await api(`/schedules/${r.id}`, { method: 'PUT', body: { enabled: ev.target.checked } }); load(); } catch (e) { ev.target.checked = !ev.target.checked; toast('Could not switch it. ' + e.message, true); } }).querySelector('input')).closest?.('label') || null,
      moreMenu([['Edit', () => edit(r), !admin], ['Run now', () => runNow(r), !ctlOk], [r.skippedRunAt && r.skippedRunAt !== r.nextRunAt ? 'Don’t skip' : 'Skip next', () => skip(r), !ctlOk || !r.enabled], ['Duplicate', () => dup(r), !admin], ['Delete…', () => del(r), !admin]]));
  }

  async function runScene(sc) { try { await api(`/scenes/${sc.id}/apply`, { method: 'POST' }); toast(`${sc.name} is on`); load(); refresh?.(); } catch (e) { toast('The scene could not run. ' + e.message, true); } }
  // 0.7.1 t2033u: the new scene's name is typed in a draft card at the top of the Scenes column (no centered pop-up)
  function capture(ev) {
    const col = ev?.currentTarget?.closest?.('.ss-col') || body.querySelector('.ss-col[data-col="scenes"]'); if (!col) return;
    const hd = col.querySelector('.ss-ch');
    inlineDraft(col, { before: hd ? hd.nextSibling : undefined, cls: 'ss-draft', label: 'New scene name', placeholder: 'Scene name, e.g. Party', ok: 'Save', hint: 'Saves which speakers are on and how loud they are right now. Enter to save · Esc to cancel',
      opener: ev?.currentTarget?.isConnected ? ev.currentTarget : null, onEnd: () => setTimeout(load, 0), save: async v => { await api('/scenes/capture', { method: 'POST', body: { name: v } }); toast(`Scene “${v}” saved`); } });
  }
  async function captureInto(sc) { if (!(await ask('Update scene', `Replace “${sc.name}” with the speakers and volumes playing now?`, { ok: 'Update' }))) return; try { await api('/scenes/capture', { method: 'POST', body: { name: sc.name, id: sc.id } }); load(); } catch (e) { toast(e.message, true); } }
  async function dupScene(sc) { try { await api('/scenes', { method: 'POST', body: { name: (sc.name + ' copy').slice(0, 60), icon: sc.icon, members: sc.members } }); load(); } catch (e) { toast(e.message, true); } }
  async function delScene(sc) {
    if (!(await ask('Delete scene', `Delete the scene “${sc.name}”?`, { ok: 'Delete', danger: true }))) return;
    try { await api(`/scenes/${sc.id}`, { method: 'DELETE' }); load(); }
    catch (e) {
      if (e.status !== 409) return toast(e.message, true);
      if (await ask('Scene in use', `${e.message} Delete it anyway? Those schedules will stop applying a scene.`, { ok: 'Delete anyway', danger: true })) { try { await api(`/scenes/${sc.id}?force=true`, { method: 'DELETE' }); load(); } catch (e2) { toast(e2.message, true); } }
    }
  }
  function editScene(sc) {
    const name = h('input', { type: 'text', maxlength: 60, value: sc?.name || '', 'aria-label': 'Scene name' });
    const iconIn = h('input', { type: 'text', maxlength: 4, value: sc?.icon || '🎛', 'aria-label': 'Icon', style: 'width:56px' });
    const members = (S.zones || []).map(z => { const ex = (sc?.members || []).find(m => m.deviceId === z.id);
      const en = h('input', { type: 'checkbox', checked: ex ? ex.enabled : z.enabled, 'aria-label': `${z.name} on` });
      const out = h('span', { class: 'mono small', style: 'width:40px;text-align:right' }, `${Math.round(ex ? ex.volume : z.volume)}%`);
      const vol = h('input', { type: 'range', min: 0, max: 100, step: 1, 'data-coarse': 5, value: Math.round(ex ? ex.volume : z.volume), class: 'grow', 'aria-label': `${z.name} volume`, oninput: ev => { out.textContent = ev.target.value + '%'; } });
      return { z, en, vol, row: h('label', { class: 'row ss-mem' }, en, h('span', { style: 'width:130px' }, z.name), vol, out) }; });
    dialog(sc ? 'Edit scene' : 'New scene', [h('div', { class: 'row' }, h('div', { class: 'field grow' }, h('label', null, 'Name'), name), h('div', { class: 'field' }, h('label', null, 'Icon'), iconIn)), h('p', { class: 'small dim' }, 'Speakers and volumes (mouse wheel ±1, Shift ±5)'), members.map(m => m.row)],
      [{ text: 'Save', cls: 'primary', onclick: async () => { const b = { name: name.value, icon: iconIn.value, members: members.map(m => ({ deviceId: m.z.id, enabled: m.en.checked, volume: +m.vol.value })) };
        try { if (sc) await api(`/scenes/${sc.id}`, { method: 'PUT', body: b }); else await api('/scenes', { method: 'POST', body: b }); load(); } catch (e) { toast(e.message, true); return false; } } }, { text: 'Cancel' }]);
  }
  async function skip(r) { try { const x = await api(`/schedules/${r.id}/skip`, { method: 'POST' }); toast(x.skipped ? `Skipping the next “${r.name}”` : `“${r.name}” runs as usual`); load(); } catch (e) { toast(e.message, true); } }
  async function runNow(r) { try { await api(`/schedules/${r.id}/run`, { method: 'POST' }); toast(`Ran “${r.name}”`); load(); } catch (e) { toast(e.message, true); } }
  async function dup(r) { try { await api('/schedules', { method: 'POST', body: { name: (r.name + ' copy').slice(0, 60), time: r.time, days: r.days || '0123456', onceDate: r.onceDate || '', action: r.action, payload: r.payload, enabled: false } }); load(); } catch (e) { toast(e.message, true); } }
  async function del(r) { if (!(await ask('Delete', `Delete “${r.name}”?`, { ok: 'Delete', danger: true }))) return; try { await api(`/schedules/${r.id}`, { method: 'DELETE' }); load(); } catch (e) { toast(e.message, true); } }
  function edit(r, kind) { openScheduleEditor(S, r, kind, data, load); }

  const iv = setInterval(() => { if (d.el.isConnected) load(); }, 30000);
  const onWs = () => { if (d.el.isConnected) load(); };
  window.addEventListener('wavwiz:schedules', onWs); window.addEventListener('wavwiz:sleep', onWs);
  load(); if (at === 'alarm') setTimeout(() => edit(null, 'play'), 50);
  return d;
}

/** The single editor for alarms and schedules ("What should happen?"). */
export function openScheduleEditor(S, r, kind, data, done, host = null, onClose = null) {
  const p = r?.payload || {}; let action = r?.action === 'play_radio' ? 'play' : r?.action || kind || 'play';
  const name = h('input', { type: 'text', maxlength: 60, value: r?.name || (action === 'play' ? 'Wake up' : ''), 'aria-label': 'Name' });
  const time = h('input', { type: 'time', value: r?.time || '07:00', step: 60, 'aria-label': 'Time (server clock)' });
  time.addEventListener('wheel', ev => { ev.preventDefault(); const [H, M] = time.value.split(':').map(Number); let m = (H * 60 + M + (ev.deltaY < 0 ? 1 : -1) * (ev.shiftKey ? 15 : 1) + 1440) % 1440; time.value = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; preview(); }, { passive: false });
  let days = new Set((r?.days ?? (action === 'play' ? '12345' : '0123456')).split('').filter(Boolean)); let once = r?.onceDate || '';
  const onceIn = h('input', { type: 'date', value: once, 'aria-label': 'Date (once)', hidden: !once, oninput: () => { once = onceIn.value; sync(); } });
  const dayBtns = DAYS.map((t, i) => h('button', { type: 'button', class: 'ss-day', 'aria-pressed': 'false', 'aria-label': t, onclick: () => { once = ''; onceIn.hidden = true; days.has(String(i)) ? days.delete(String(i)) : days.add(String(i)); sync(); } }, t.slice(0, 2)));
  const short = (t, fn) => h('button', { type: 'button', class: 'btn sm', onclick: () => { fn(); sync(); } }, t);
  const hint = h('span', { class: 'small warn-t ss-hint', role: 'status' });
  const save = h('button', { class: 'btn primary', type: 'button' }, 'Save');
  const segA = h('div', { class: 'seg ss-what', role: 'radiogroup', 'aria-label': 'What should happen?' });
  const src = wsel({ 'aria-label': 'Source' }, [['playlist', 'Playlist'], ['album', 'Album'], ['track', 'Song'], ['radio', 'Radio']].map(([v, t]) => h('option', { value: v, selected: (p.source || (r?.action === 'play_radio' ? 'radio' : 'playlist')) === v }, t)));
  const pick = wsel({ 'aria-label': 'What to play' }); const pickQ = h('input', { type: 'search', placeholder: 'Search…', 'aria-label': 'Search what to play' });
  const sceneSel = wsel({ 'aria-label': 'Scene' }, h('option', { value: '' }, '—'), (data.scenes || []).map(x => h('option', { value: x.id, selected: (p.sceneId) === x.id }, x.name)));
  const onWhat = wsel({ 'aria-label': 'Play on' }, h('option', { value: 'speakers', selected: !p.sceneId }, 'Speakers'), h('option', { value: 'scene', selected: !!p.sceneId }, 'A scene'));
  const chosen = new Set(p.deviceIds || []);
  // 0.4.0: which zone's music (and speakers) the alarm / stop acts on; "Everything" = today's behavior
  const zoneT = wsel({ 'aria-label': 'Zone', 'data-zone-target': '' }, h('option', { value: '' }, 'Everything (all linked zones)'), Z.targetKeys(S.groups, S.jb).map(([k, n]) => h('option', { value: k, selected: p.zoneKey === k }, n)), p.zoneKey && !Z.targetKeys(S.groups, S.jb).some(([k]) => k === p.zoneKey) ? h('option', { value: p.zoneKey, selected: true }, 'Zone unavailable') : null);
  zoneT.addEventListener('change', () => preview());
  // 0.4.2: alarms and schedules target ZONES only. The chips are zones; the stored deviceIds are the speakers of the chosen zones (an older alarm keeps any speaker it already had).
  const zs = (S.groups || []).filter(g => (g.deviceIds || []).length), inZ = new Set(zs.flatMap(g => g.deviceIds)), legacy = [...chosen].filter(id => !inZ.has(id));
  const zon = g => (g.deviceIds || []).every(id => chosen.has(id));
  const chips = h('div', { class: 'row wrap ss-chips', 'data-zone-chips': '' }, zs.length ? zs.map(g => h('button', { type: 'button', class: 'chip', 'data-zone-chip': g.id, 'aria-pressed': String(zon(g)), onclick: ev => { const on = !zon(g); for (const id of g.deviceIds) on ? chosen.add(id) : chosen.delete(id); ev.currentTarget.setAttribute('aria-pressed', String(zon(g))); preview(); } }, g.name)) : [h('span', { class: 'small dim' }, 'Create a zone first.')]);
  void legacy;
  const rng = (v, l) => h('input', { type: 'range', min: 0, max: 100, step: 1, 'data-coarse': 5, value: v, 'aria-label': l, oninput: () => preview() });
  const sv = rng(p.startVol ?? 10, 'Start volume'), ev2 = rng(p.endVol ?? 40, 'End volume');
  const fade = h('input', { type: 'range', min: 0, max: 30, step: 1, 'data-coarse': 5, value: p.fadeMin ?? 5, 'aria-label': 'Fade in over (minutes)', oninput: () => preview() });
  const fadeOut = h('span', { class: 'small mono' }, `${p.fadeMin ?? 5} min`); fade.addEventListener('input', () => { fadeOut.textContent = `${fade.value} min`; });
  const snooze = wsel({ 'aria-label': 'Snooze' }, [5, 9, 15].map(m => h('option', { value: m, selected: (p.snoozeMin ?? 9) === m }, `${m} min`)));
  const autoStop = wsel({ 'aria-label': 'Stop by itself' }, [[30, 'after 30 min'], [60, 'after 1 h'], [0, 'never']].map(([m, t]) => h('option', { value: m, selected: (p.autoStopMin ?? 30) === m }, t)));
  const vols = (S.zones || []).map(z => { const ex = (p.devices || []).find(x => x.deviceId === z.id); return { z, r: rng(Math.round(ex?.volume ?? z.volume), `${z.name} volume`) }; });
  const items = { playlist: [], album: [], track: [], radio: data.stations || [] };
  const sentence = h('p', { class: 'ss-sentence', 'aria-live': 'polite' });
  const fields = h('div', { class: 'ss-fields' });

  async function loadPick() {
    const s = src.value, q = pickQ.value.trim();
    try {
      if (s === 'playlist' && !items.playlist.length) items.playlist = (await api('/playlists')).map(x => ({ id: x.id, name: x.name }));
      if ((s === 'album' || s === 'track') && q.length >= 2) { const res = await api('/library/search?q=' + encodeURIComponent(q) + '&limit=40');
        const rows = Array.isArray(res) ? res : (res.tracks || []); const seen = new Map();
        for (const t of rows) { const ar = t.albumArtist || t.artist, k = `${ar}\u001f${t.album}`; if (t.album && !seen.has(k)) seen.set(k, { ref: k, name: `${t.album} · ${ar}` }); }
        items.album = [...seen.values()]; items.track = rows.map(t => ({ id: t.id, name: `${t.title} · ${t.artist}` })); }
    } catch { /* offline */ }
    const list = items[s] || []; const cur = p.source === s ? (p.id ?? p.ref) : null;
    pick.replaceChildren(list.length ? list.map(x => h('option', { value: x.ref ?? x.id, selected: String(x.ref ?? x.id) === String(cur) }, x.name)) : h('option', { value: '' }, s === 'album' || s === 'track' ? 'Type 2+ letters to search' : 'Nothing here yet'));
    if (!list.length && p.source === s && p.name) pick.replaceChildren(h('option', { value: p.id ?? p.ref, selected: true }, p.name));
    pickQ.hidden = !(s === 'album' || s === 'track'); preview();
  }
  src.addEventListener('change', loadPick); pickQ.addEventListener('input', () => { clearTimeout(pickQ._t); pickQ._t = setTimeout(loadPick, 250); }); pick.addEventListener('change', preview);

  const fld = (l, ...c) => h('div', { class: 'field' }, h('label', null, l), ...c);
  function drawFields() {
    segA.replaceChildren(ACTIONS.map(([k, t]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(action === k), class: action === k ? 'on' : '', onclick: () => { action = k; drawFields(); } }, t)));
    fields.replaceChildren(
      action === 'play' ? [fld('Source', h('div', { class: 'row' }, src, pickQ, pick)), (S.groups || []).length > 1 || S.jb?.own ? fld('Zone', zoneT) : null, fld('On', h('div', { class: 'row' }, onWhat, onWhat.value === 'scene' ? sceneSel : chips)),
        fld('Volume: start → end', h('div', { class: 'row' }, sv, h('span', null, '→'), ev2)), fld('Fade in over', h('div', { class: 'row' }, fade, fadeOut)),
        h('div', { class: 'row wrap' }, fld('Snooze', snooze), fld('Stop by itself', autoStop))] : null,
      action === 'stop' && ((S.groups || []).length > 1 || S.jb?.own) ? fld('Zone', zoneT) : null,
      action === 'scene' ? fld('Scene', sceneSel) : null,
      action === 'volumes' ? [h('p', { class: 'small dim' }, 'Mouse wheel ±1, Shift ±5'), vols.map(v => h('label', { class: 'row ss-mem' }, h('span', { style: 'width:130px' }, v.z.name), v.r))] : null);
    onWhat.onchange = drawFields; preview();
  }
  function sync() {
    dayBtns.forEach((b, i) => { const on = !once && days.has(String(i)); b.setAttribute('aria-pressed', String(on)); b.classList.toggle('on', on); });
    const ok = canSave([...days].join(''), once); save.disabled = !ok; hint.textContent = ok ? '' : 'Pick at least one day (or Once with a date).'; preview();
  }
  function payload() {
    if (action === 'play') { const opt = pick.selectedOptions[0]; const pl = { source: src.value, name: opt?.textContent || '', startVol: +sv.value, endVol: +ev2.value, fadeMin: +fade.value, snoozeMin: +snooze.value, autoStopMin: +autoStop.value };
      if (src.value === 'album') pl.ref = pick.value; else pl.id = +pick.value || undefined;
      if (zoneT.value) pl.zoneKey = zoneT.value;
      if (onWhat.value === 'scene' && sceneSel.value) pl.sceneId = +sceneSel.value; else pl.deviceIds = [...chosen]; return pl; }
    if (action === 'scene') return { sceneId: +sceneSel.value || undefined };
    if (action === 'volumes') return { devices: vols.map(v => ({ deviceId: v.z.id, volume: +v.r.value })) };
    if (action === 'stop' && zoneT.value) return { zoneKey: zoneT.value };
    return {};
  }
  function preview() {
    const when = once ? `on ${once}` : days.size === 7 ? 'every day' : [...days].sort().join('') === '12345' ? 'on weekdays' : [...days].sort().join('') === '06' ? 'on weekends' : 'on ' + [...days].sort().map(x => DAYS[+x]).join(', ');
    sentence.textContent = `At ${fmtHm(time.value, navigator.language)} ${when}: ${summary({ action, payload: payload() }, { ...data, zones: S.zones || [], groups: S.groups || [], jb: S.jb })}.`;
  }
  const testBtn = h('button', { class: 'btn sm', type: 'button', disabled: !r, title: r ? 'Runs it once now with a 10 s fade' : 'Save first, then Test now', onclick: async () => { try { await api(`/schedules/${r.id}/run?testFadeSec=10`, { method: 'POST' }); toast('Testing (10 s fade)…'); } catch (e) { toast(e.message, true); } } }, 'Test now');
  const form = h('div', { class: 'ss-editor' },
    fld('What should happen?', segA), fld('Name', name),
    h('div', { class: 'row wrap' }, fld('Time (server clock)', time), fld('Repeat', h('div', { class: 'row wrap' }, short('Weekdays', () => { once = ''; onceIn.hidden = true; days = new Set('12345'); }), short('Every day', () => { once = ''; onceIn.hidden = true; days = new Set('0123456'); }), short('Once', () => { onceIn.hidden = false; if (!onceIn.value) { const t = new Date(Date.now() + 864e5); onceIn.value = t.toISOString().slice(0, 10); } once = onceIn.value; }), onceIn))),
    h('div', { class: 'ss-daygrid', role: 'group', 'aria-label': 'Days' }, dayBtns), hint, fields, sentence);
  const title = r ? (r.alarm ? 'Edit alarm' : 'Edit schedule') + (host ? `: ${r.name}` : '') : action === 'play' ? 'New alarm' : 'New schedule';
  let dd;
  if (host) {   // 0.3.5 J7: inline in the Scenes & Schedules column, in place of the row (or at the top for a new one)
    let enabled = r ? !!r.enabled : true;
    const en = h('button', { type: 'button', class: 'onpill' + (enabled ? ' on' : ''), role: 'switch', 'aria-checked': String(enabled), 'aria-label': 'Enabled', onclick: () => { enabled = !enabled; en.classList.toggle('on', enabled); en.setAttribute('aria-checked', String(enabled)); } }, h('span', { class: 'op-off' }, 'OFF'), h('span', { class: 'op-on' }, 'ON'));
    const del = r ? h('button', { type: 'button', class: 'btn sm danger', onclick: async () => { if (!(await ask('Delete', `Delete “${r.name}”?`, { ok: 'Delete', danger: true }))) return; try { await api(`/schedules/${r.id}`, { method: 'DELETE' }); dd.close(); done?.(); } catch (e) { toast(e.message, true); } } }, 'Delete…') : null;
    const wrap = h('div', { class: 'card ss-inline ss-edit', role: 'group', 'aria-label': title, 'data-edit': r ? r.id : 'new' },
      h('div', { class: 'row ss-ih' }, h('b', { class: 'grow' }, title), h('span', { class: 'small dim' }, 'Enabled'), en, testBtn), form,
      h('div', { class: 'row ss-savebar' }, del, h('span', { class: 'grow' }), h('button', { class: 'btn', type: 'button', onclick: () => dd.close() }, 'Cancel'), save));
    wrap._enabled = () => enabled;
    wrap.addEventListener('keydown', ev => { if (ev.key === 'Escape' && !ev.target.closest('select')) { ev.preventDefault(); ev.stopPropagation(); dd.close(); } });
    host.replaceChildren(wrap); dd = { el: wrap, close: () => { wrap.remove(); onClose?.(); } };
  } else {
    dd = dialog(title, form, [], { cls: 'settings-dlg ss-dlg ss-edit' + (phone() ? ' ss-phone' : '') });
    dd.el.querySelector('header .grow').after(testBtn);
    const cancel = h('button', { class: 'btn', type: 'button', onclick: () => dd.close() }, 'Cancel');
    dd.el.append(h('footer', { class: 'ss-savebar' }, cancel, save));
  }
  save.addEventListener('click', async () => {
    const b = { name: name.value, time: time.value, days: once ? '' : [...days].sort().join(''), onceDate: once || '', action, payload: payload() };
    if (dd.el._enabled) b.enabled = dd.el._enabled();
    try { if (r) await api(`/schedules/${r.id}`, { method: 'PUT', body: b }); else await api('/schedules', { method: 'POST', body: b }); dd.close(); done?.(); }
    catch (e) { hint.textContent = 'Not saved: ' + e.message; }
  });
  name.addEventListener('input', preview); time.addEventListener('input', preview);
  drawFields(); sync(); loadPick();
  return dd;
}

/** Sleep timer picker. 0.3.5 J8/J9 #7: a small menu of times under the Now Playing Sleep button (no window). */
export function openSleep(S, done, anchor = null) {
  document.querySelector('.sleepmenu')?.remove();
  anchor = anchor || document.querySelector('.npsleep:not([hidden])') || document.getElementById('sleepchip');
  const zones = S.zones || []; const zoneSel = wsel({ 'aria-label': 'Which speakers' }, h('option', { value: '' }, 'All speakers'), zones.map(z => h('option', { value: z.id }, z.name)));
  // 0.4.0: a timer for one zone stops that zone's music (and fades its speakers); "Everything" is the old behavior
  const zoneT = Z.targetKeys(S.groups, S.jb).length > 1 ? wsel({ 'aria-label': 'Which zone', 'data-sleep-zone': '' }, h('option', { value: '' }, 'Every zone'), Z.targetKeys(S.groups, S.jb).map(([k, n]) => h('option', { value: k }, n))) : null;
  const custom = h('input', { type: 'number', min: 1, max: 1440, value: 20, 'aria-label': 'Minutes', style: 'width:72px', hidden: true, onkeydown: ev => { if (ev.key === 'Enter') set('custom'); } });
  const close = () => { menu.remove(); document.removeEventListener('pointerdown', out, true); document.removeEventListener('keydown', esc, true); };
  const out = ev => { if (!menu.contains(ev.target) && ev.target !== anchor && !anchor?.contains?.(ev.target)) close(); }, esc = ev => { if (ev.key === 'Escape') close(); };
  const set = async v => {
    const body = { zoneIds: zoneSel.value ? [+zoneSel.value] : [] }; if (zoneT?.value) body.zoneKey = zoneT.value;
    if (v === 'off' || v === 'song' || v === 'album') body.mode = v; else body.minutes = v === 'custom' ? +custom.value : v;
    try { const st = await api('/sleep', { method: 'POST', body }); close(); sleepChip(S, st); done?.(); } catch (e) { toast(e.message, true); }
  };
  const menu = h('div', { class: 'sleepmenu mpanel', role: 'menu', 'aria-label': 'Sleep timer' },
    h('div', { class: 'small dim sm-h' }, 'Sleep timer · fades out over the last 30 s'), zoneT, (S.groups || []).length ? null : zoneSel,
    ...SLEEP.map(([v, t]) => h('button', { type: 'button', role: 'menuitem', 'data-sleep': String(v), onclick: () => { if (v === 'custom' && custom.hidden) { custom.hidden = false; custom.focus(); return; } set(v); } }, t)), custom);
  document.body.append(menu);
  const z = Number(getComputedStyle(document.documentElement).getPropertyValue('--z')) || 1, r = anchor?.getBoundingClientRect?.(), mr = menu.getBoundingClientRect();
  const vw = innerWidth / z, vh = innerHeight / z;
  const x = r ? r.left / z : vw / 2 - mr.width / 2, y = r ? (r.top / z - mr.height - 6 > 4 ? r.top / z - mr.height - 6 : r.bottom / z + 6) : vh / 2 - mr.height / 2;
  menu.style.left = Math.max(4, Math.min(x, vw - mr.width - 4)) + 'px'; menu.style.top = Math.max(4, Math.min(y, vh - mr.height - 4)) + 'px';
  setTimeout(() => { document.addEventListener('pointerdown', out, true); document.addEventListener('keydown', esc, true); }, 0);
  return { el: menu, close };
}

/** Full-screen alarm takeover (every phone) / banner on Now Playing (desktop). Control and up can Snooze / Stop. */
let alarmEl = null;
export function showAlarm(S, a) {
  alarmEl?.remove(); alarmEl = null;
  if (!a || a.stopped || !a.ringing) return;
  const can = canControl(S), full = phone();
  const btn = (t, path, cls) => h('button', { class: 'btn ' + cls, type: 'button', disabled: !can, onclick: async () => { try { await api(path, { method: 'POST' }); alarmEl?.remove(); } catch (e) { toast(e.message, true); } } }, t);
  alarmEl = h('div', { class: full ? 'alarm-take' : 'alarm-banner', role: 'alertdialog', 'aria-label': 'Alarm' },
    h('div', { class: 'alarm-time' }, new Date().toLocaleTimeString(navigator.language, { hour: 'numeric', minute: '2-digit' })), h('div', { class: 'alarm-name' }, a.name + (a.zoneName ? ' · ' + a.zoneName : '')),
    h('div', { class: 'alarm-fade small dim' }, `Fading in · ${Math.round((a.progress || 0) * 100)}%`),
    h('div', { class: 'alarm-btns' }, btn(`Snooze (${a.snoozeMin || 9} min)`, '/alarm/snooze', 'primary'), btn('Stop', '/alarm/stop', '')));
  document.body.append(alarmEl);
}

/** Small countdown chip on Now Playing while the sleep timer runs. */
export function sleepChip(S, st) {
  let c = document.getElementById('sleepchip');
  if ((!st || st.mode === 'off') && !document.querySelector('.npsleep')) { c?.remove(); return; }
  // 0.3.5 J8: the permanent Now Playing Sleep buttons show the countdown too
  document.querySelectorAll('.npsleep').forEach(b => { b.classList.toggle('on', !!st && st.mode !== 'off'); b._st = st; });
  const slTxt = (b, t) => { const s = b.querySelector('.npsl-t'); if (s) s.textContent = t === 'Sleep' ? '' : t.replace(/^Sleep:? /, ''); else b.textContent = t; };   // 0.6.8-#11a: the moon button keeps its icon
  if (!st || st.mode === 'off') { document.querySelectorAll('.npsleep').forEach(b => { clearInterval(b._iv); slTxt(b, 'Sleep'); }); }
  else document.querySelectorAll('.npsleep').forEach(b => { const end = Date.now() + st.remainingSec * 1000; clearInterval(b._iv); const tick = () => { const s2 = Math.max(0, Math.round((end - Date.now()) / 1000)); slTxt(b, st.mode === 'song' && !st.remainingSec ? 'Sleep: song' : s2 > 90 ? `Sleep ${Math.ceil(s2 / 60)} min` : `Sleep ${s2} s`); if (!s2) clearInterval(b._iv); }; tick(); b._iv = setInterval(tick, 1000); });
  if (document.querySelector('.npsleep')) { c?.remove(); return; }
  if (!c) { c = h('button', { id: 'sleepchip', class: 'chip sleepchip', type: 'button', onclick: () => openSleep(S) }); (document.querySelector('.np-title,.nowtop,#now') || document.body).append(c); }
  const end = Date.now() + st.remainingSec * 1000; c._end = end; c.textContent = `☾ ${Math.ceil(st.remainingSec / 60)} min`;
  clearInterval(c._iv); c._iv = setInterval(() => { const s = Math.max(0, Math.round((c._end - Date.now()) / 1000)); c.textContent = s > 90 ? `☾ ${Math.ceil(s / 60)} min` : `☾ ${s} s`; if (!s) clearInterval(c._iv); }, 1000);
}

// ---- 0.3.5 J7: the Scenes & Schedules column of Expanded Devices is THE place to add, edit and delete scenes, schedules and alarms (inline,
// no windows). "+ New scene", "+ From current setup", "+ Alarm", "+ New schedule" and every ✎ open the editor right here; Run, Skip next and the
// OFF|ON pill work without opening anything. "Update from current setup" applies at once with Undo. Edit actions stay admin-only (read-only otherwise).
const pillEl = (on, label, ok, fn) => { const b = h('button', { type: 'button', class: 'onpill' + (on ? ' on' : ''), role: 'switch', 'aria-checked': String(!!on), 'aria-label': label, disabled: !ok, title: ok ? '' : 'Only an administrator can change this.', onclick: ev => { ev.stopPropagation(); fn(!on); } }, h('span', { class: 'op-off' }, 'OFF'), h('span', { class: 'op-on' }, 'ON')); if (!ok) b.classList.add('ro'); return b; };
const pencil = (label, ok, fn) => { const b = h('button', { type: 'button', class: 'btn sm iconsq ss-pen', 'aria-label': label, title: ok ? label : 'Only an administrator can change this.', disabled: !ok, onclick: fn }, '✎'); if (!ok) b.classList.add('ro'); return b; };
export function sceneRange(sc) { const vols = (sc.members || []).filter(m => m.enabled).map(m => Math.round(m.volume)); return !vols.length ? '' : Math.min(...vols) === Math.max(...vols) ? `${vols[0]}%` : `${Math.min(...vols)}–${Math.max(...vols)}%`; }
export function scenesColumn(S, { refresh } = {}) {
  const admin = isAdmin(S), ctlOk = canControl(S), locale = typeof navigator !== 'undefined' ? navigator.language : 'en-US';
  const root = h('section', { class: 'ssc-col', 'aria-label': 'Scenes and schedules' });
  let data = { scenes: [], rows: [], stations: [], now: null, server: null, profiles: [] }, editing = null;   // editing: {kind:'scene'|'sched'|'capture', id|null, kind2}
  const freshProfiles = async () => { try { data.profiles = await api('/profiles'); } catch { /* keep */ } };   // 0.3.6 K7: a profile saved a moment ago is in the picker
  const busy = () => !!editing || !!root.querySelector('input:focus,select:focus,.wwsel:focus,.wwsel[aria-expanded=true]');
  async function load(force) {
    if (!force && busy()) return;
    try { const [scenes, rows, ck, stations, profiles] = await Promise.all([api('/scenes'), api('/schedules'), api('/schedules/clock').catch(() => ({})), api('/radio').catch(() => []), api('/profiles').catch(() => [])]);
      data = { scenes, rows, now: ck.now, server: ck.server, stations, profiles }; } catch { /* offline: keep what we have */ }
    draw();
  }
  root._refresh = () => { if (!busy() && Date.now() - (root._at || 0) > 15000) { root._at = Date.now(); load(); } };
  const reload = () => { editing = null; load(true); refresh?.(); };
  function draw() {
    const next = data.rows.filter(r => r.enabled && r.nextRunAt).sort((a, b) => new Date(a.nextRunAt) - new Date(b.nextRunAt))[0];
    // F263: clock-minute changes are patched by patchLive; only a new day changes relative schedule labels.
    // F227: signature skip - no full remount when scenes/rows/clock-minute/next/chrome are unchanged; live text is patched in place (mirrors ssCompact F151 el._k)
    const sig = JSON.stringify([data.scenes.map(x => [x.id, x.name, x.icon, !!x.active, (x.members || []).map(m => [m.deviceId, m.enabled, m.volume, m.profileId])]),
      data.rows.map(r => [r.id, r.name, r.enabled, r.time, r.days, r.onceDate, r.alarm, r.nextRunAt, r.skippedRunAt, r.lastRunAt, r.lastResult, r.payload]),
      data.now ? data.now.slice(0, 10) : null, next?.id ?? null, admin, ctlOk, (S.zones || []).map(z => [z.id, z.name])]);
    if (!editing && root._k === sig && root.firstChild) { patchLive(next); return; }
    root._k = editing ? null : sig;
    // 0.4.3 #6: the header is the title alone (one line); the clock note is its own short line under it
    const head = h('div', { class: 'pane-h dsec-h ssc-h' }, h('span', { class: 'ssc-title' }, 'SCENES & SCHEDULES'));
    const clockLine = h('div', { class: 'small dim ss-clock ssc-clock', title: 'Times use the server PC’s clock' }, `Server PC clock: ${data.now ? fmtHm(data.now.slice(11, 16), locale) : '—'}`);
    const nextBar = next ? h('div', { class: 'ss-next ssc-next' }, h('span', { class: 'grow ell' }, h('b', null, 'Next up: '), h('span', { class: 'ssc-nwhen' }, nextWhen(next)), h('span', { class: 'dim' }, ' · ' + summary(next, { ...data, zones: S.zones || [] }))),
      h('button', { class: 'btn sm', type: 'button', disabled: !ctlOk, onclick: () => skip(next) }, 'Skip next')) : h('p', { class: 'small dim' }, 'Nothing scheduled.');
    const sceneHost = h('div', { class: 'ss-cards ssc-scenes' });
    const btn = (t, fn, cls = 'btn sm') => adminOnly(S, h('button', { class: cls, type: 'button', onclick: fn }, t));
    const scHead = h('div', { class: 'ss-ch' }, h('span', { class: 'ss-t' }, 'SCENES'), h('span', { class: 'dim' }, String(data.scenes.length)), h('span', { class: 'grow' }),
      h('div', { class: 'ss-acts' }, btn('+ From current setup', async () => { await freshProfiles(); editing = { kind: 'capture' }; draw(); }), btn('+ New scene', async () => { await freshProfiles(); editing = { kind: 'scene', id: null }; draw(); }, 'btn sm accent-o')));
    if (editing?.kind === 'capture') sceneHost.append(captureForm());
    if (editing?.kind === 'scene' && editing.id == null) sceneHost.append(sceneEditor(null));
    for (const sc of data.scenes) sceneHost.append(editing?.kind === 'scene' && editing.id === sc.id ? sceneEditor(sc) : sceneRow(sc));
    if (!data.scenes.length && !editing) sceneHost.append(h('p', { class: 'dim small' }, 'No scenes yet. A scene remembers which speakers are on and how loud they are.'));
    const rowsHost = h('div', { class: 'ss-rows ssc-rows' });
    const shHead = h('div', { class: 'ss-ch' }, h('span', { class: 'ss-t' }, 'SCHEDULES & ALARMS'), h('span', { class: 'dim' }, String(data.rows.length)), h('span', { class: 'grow' }),
      h('div', { class: 'ss-acts' }, btn('+ Alarm', () => openEdit(null, 'play'), 'btn sm accent-o'), btn('+ New schedule', () => openEdit(null, 'scene'), 'btn sm accent-o')));
    const newHost = h('div', { class: 'ssc-newsched' });
    rowsHost.append(newHost);
    const hosts = new Map();
    for (const r of data.rows) { const x = h('div', { class: 'ssc-slot' }, schedRow(r)); hosts.set(r.id, x); rowsHost.append(x); }
    if (!data.rows.length) rowsHost.append(h('p', { class: 'dim small' }, 'No schedules yet. Add an alarm to wake up to music, or a schedule to switch scenes.'));
    const last = data.rows.filter(r => r.lastRunAt).sort((a, b) => b.lastRunAt.localeCompare(a.lastRunAt))[0];
    // F227: a real redraw keeps the Devices scroller where it was (idle bottom-scroll must not bounce)
    const scr = []; for (let e = root.parentElement; e; e = e.parentElement) if (e.scrollTop) scr.push([e, e.scrollTop]);
    root.replaceChildren(head, clockLine, nextBar, scHead, sceneHost, shHead, rowsHost, last ? h('div', { class: 'small dim ss-foot' }, `Last ran: ${last.name}, ${whenLabel(last.lastRunAt, data.now, locale)} · ${last.lastResult === 'OK' ? 'OK' : (last.lastResult || '')}`) : null);
    for (const [e, t] of scr) if (e.scrollTop !== t) e.scrollTop = t;
    if (editing?.kind === 'sched') { const host = editing.id == null ? newHost : hosts.get(editing.id); const r = data.rows.find(x => x.id === editing.id) || null;
      if (host) openScheduleEditor(S, r, editing.kind2, data, reload, host, () => { editing = null; draw(); }); }
  }
  const nextWhen = next => `${next.name}, ${whenLabel(next.nextRunAt, data.now, locale)} (${countdown(next.nextRunAt, data.now)})`;
  function patchLive(next) {   // F227 A2: textContent-only patch, no replaceChildren
    const ck = root.querySelector('.ssc-clock'), t = `Server PC clock: ${data.now ? fmtHm(data.now.slice(11, 16), locale) : '—'}`;
    if (ck && ck.textContent !== t) ck.textContent = t;
    const nw = root.querySelector('.ssc-nwhen'); if (nw && next) { const v = nextWhen(next); if (nw.textContent !== v) nw.textContent = v; }
  }
  function openEdit(r, kind) { editing = { kind: 'sched', id: r ? r.id : null, kind2: kind }; draw(); root.querySelector('.ss-inline')?.scrollIntoView?.({ block: 'nearest' }); }
  function sceneRow(sc) {
    const on = (sc.members || []).filter(m => m.enabled), usedBy = data.rows.filter(r => r.payload?.sceneId === sc.id).map(r => r.name), used = usedBy.length;
    const names = on.map(m => (S.zones || []).find(z => z.id === m.deviceId)?.name).filter(Boolean);
    return h('div', { class: 'card ss-card ssc-scene' + (sc.active ? ' on' : ''), 'data-scene': sc.id },
      h('button', { type: 'button', class: 'ss-play', 'aria-label': `Run ${sc.name}`, disabled: !ctlOk, onclick: () => runScene(sc) }, '▶'),
      h('div', { class: 'grow ss-mid' }, h('div', { class: 'row' }, h('b', null, sc.name), sc.active ? h('span', { class: 'tag c dtag zplaying' }, 'ACTIVE') : null),
        h('div', { class: 'small dim ss-sub', title: [names.length > 6 ? names.slice(0, 6).join(' + ') + ` + ${names.length - 6} more` : names.join(' + '), used ? 'Used by ' + usedBy.join(', ') : ''].filter(Boolean).join('\n') }, `${on.length} speaker${on.length === 1 ? '' : 's'}${on.length ? ' · ' + sceneRange(sc) : ''}${on.some(m => m.profileId) ? ` · ${on.filter(m => m.profileId).length} with a profile` : ''}`, used ? h('span', { class: 'ss-usedby' }, ` · used by ${usedBy.join(', ')}`) : null)),
      h('button', { class: 'btn sm', type: 'button', disabled: !ctlOk, onclick: () => runScene(sc) }, 'Run'),
      pencil(`Edit scene ${sc.name}`, admin, async () => { await freshProfiles(); editing = { kind: 'scene', id: sc.id }; draw(); }));
  }
  function schedRow(r) {
    const days = h('span', { class: 'ss-days', 'aria-label': r.onceDate ? 'Once' : 'Days: ' + [...r.days].map(x => DAYS[+x]).join(', ') }, r.onceDate ? h('b', null, 'Once ' + r.onceDate) : DAYS.map((t, i) => r.days.includes(String(i)) ? h('b', null, t[0]) : h('span', null, t[0])));
    const nxt = !r.enabled ? 'Paused' : r.skippedRunAt && r.skippedRunAt !== r.nextRunAt ? `Skipped · Next ${whenLabel(r.nextRunAt, data.now, locale)}` : r.nextRunAt ? 'Next: ' + whenLabel(r.nextRunAt, data.now, locale) : 'Done';
    return h('div', { class: 'card ss-row ssc-sched' + (r.enabled ? '' : ' off'), 'data-sched': r.id },
      h('span', { class: 'ss-tm' }, fmtHm(r.time, locale)),
      h('div', { class: 'grow ss-mid' }, h('div', { class: 'row' }, h('b', null, r.name), h('span', { class: 'dtag' + (r.alarm ? ' muted' : '') }, r.alarm ? 'ALARM' : 'SCHEDULE')), h('div', { class: 'small dim ell' }, summary(r, { ...data, zones: S.zones || [] }))),
      h('div', { class: 'ss-when' }, days, h('div', { class: 'small dim' }, nxt)),
      pillEl(r.enabled, `${r.name} on or off`, admin, async v => { try { await api(`/schedules/${r.id}`, { method: 'PUT', body: { enabled: v } }); load(true); } catch (e) { toast('Could not switch it. ' + e.message, true); } }),
      pencil(`Edit ${r.name}`, admin, () => openEdit(r)));
  }
  function captureForm() {
    const n = h('input', { type: 'text', maxlength: 60, value: 'Party', 'aria-label': 'Scene name' });
    const save = async () => { try { await api('/scenes/capture', { method: 'POST', body: { name: n.value } }); toast(`Scene “${n.value.trim()}” saved`); reload(); } catch (e) { toast(e.message, true); } };
    n.addEventListener('keydown', ev => { if (ev.key === 'Enter') save(); if (ev.key === 'Escape') { editing = null; draw(); } });
    queueMicrotask(() => { n.focus?.(); n.select?.(); });
    return h('div', { class: 'card ss-inline ss-capture' }, h('b', null, 'New scene from current setup'), h('p', { class: 'small dim' }, 'Saves which speakers are on and how loud they are right now.'),
      h('div', { class: 'row' }, h('div', { class: 'field grow' }, h('label', null, 'Name'), n)), h('div', { class: 'row ss-savebar' }, h('span', { class: 'grow' }), h('button', { class: 'btn', type: 'button', onclick: () => { editing = null; draw(); } }, 'Cancel'), h('button', { class: 'btn primary', type: 'button', onclick: save }, 'Save')));
  }
  function sceneEditor(sc) {
    const name = h('input', { type: 'text', maxlength: 60, value: sc?.name || '', placeholder: 'e.g. Dinner party', 'aria-label': 'Scene name' });
    const iconIn = h('input', { type: 'text', maxlength: 4, value: sc?.icon || '🎛', 'aria-label': 'Icon', class: 'ss-icon' });
    const members = (S.zones || []).map(z => { const ex = (sc?.members || []).find(m => m.deviceId === z.id); let en = ex ? ex.enabled : sc ? false : z.enabled;
      const out = h('span', { class: 'mono small ss-pct' }, `${Math.round(ex ? ex.volume : z.volume)}%`);
      const vol = h('input', { type: 'range', min: 0, max: 100, step: 1, 'data-coarse': 5, value: Math.round(ex ? ex.volume : z.volume), class: 'grow', 'aria-label': `${z.name} volume`, oninput: ev => { out.textContent = ev.target.value + '%'; } });
      // 0.3.6 K7: an optional speaker profile per device - loaded first, then the scene's on/off and volume (zones are never touched by profiles)
      const prof = wsel({ class: 'ss-prof', 'aria-label': `${z.name} profile`, title: 'Load a speaker profile on this device when the scene runs', 'data-dev': z.id },
        h('option', { value: '' }, 'No profile'), ...(data.profiles || []).map(p => h('option', { value: p.id, selected: ex?.profileId === p.id }, p.name)));
      const m = { z, vol, prof, get en() { return en; } };
      // F147: two-line speaker block - row 1 name / ON-OFF / Profile, row 2 Volume label / full-width track / one % readout; OFF keeps the row, slider dimmed + disabled
      const sync = () => { vol.disabled = !en; m.row?.classList.toggle('off', !en); };
      const pill = pillEl(en, `${z.name} in this scene`, true, v => { en = v; pill.classList.toggle('on', v); pill.setAttribute('aria-checked', String(v)); sync(); pill.onclick = ev => { ev.stopPropagation(); en = !en; pill.classList.toggle('on', en); pill.setAttribute('aria-checked', String(en)); sync(); }; });
      m.row = h('div', { class: 'ss-mem ss-mem2' }, h('div', { class: 'row ss-mtop' }, h('span', { class: 'ss-mn ell', title: z.name }, z.name), pill, (data.profiles || []).length ? prof : null),
        h('div', { class: 'row ss-mvol' }, h('span', { class: 'ss-vl small dim' }, 'Volume'), vol, out));
      sync(); return m; });
    const err = h('span', { class: 'small err', role: 'status' });
    const body = () => ({ name: name.value, icon: iconIn.value, members: members.map(m => ({ deviceId: m.z.id, enabled: m.en, volume: +m.vol.value, profileId: m.prof.value ? +m.prof.value : null })) });
    const save = async () => { try { if (sc) await api(`/scenes/${sc.id}`, { method: 'PUT', body: body() }); else await api('/scenes', { method: 'POST', body: body() }); toast('Scene saved'); reload(); } catch (e) { err.textContent = 'Not saved: ' + e.message; } };
    const el = h('div', { class: 'card ss-inline ss-sceneedit', role: 'group', 'aria-label': sc ? `Edit scene ${sc.name}` : 'New scene', 'data-edit': sc ? sc.id : 'new' },
      h('div', { class: 'row ss-ih' }, h('b', { class: 'grow' }, sc ? `Edit scene: ${sc.name}` : 'New scene')),
      h('div', { class: 'row' }, h('div', { class: 'field grow' }, h('label', null, 'Name'), name), h('div', { class: 'field' }, h('label', null, 'Icon'), iconIn)),
      h('div', { class: 'row' }, h('span', { class: 'dlbl grow' }, 'SPEAKERS & VOLUMES'), h('button', { type: 'button', class: 'btn sm', onclick: () => { for (const m of members) { m.vol.value = String(Math.round(m.z.volume)); m.vol.dispatchEvent(new Event('input')); } } }, 'Use current volumes')),
      members.length ? members.map(m => m.row) : h('p', { class: 'small dim' }, 'No speakers yet.'), err,
      // 0.4.6 F47: "Update from current setup" gets its own full-width row; Delete / Duplicate left and Cancel / Save right on the row below (one line each, never clipped)
      sc ? h('div', { class: 'row ss-updrow' }, h('button', { type: 'button', class: 'btn sm ss-upd', title: 'Replace this scene with the speakers and volumes playing now', onclick: () => updateFromNow(sc) }, 'Update from current setup')) : null,
      h('div', { class: 'row ss-savebar' }, h('span', { class: 'ss-left' }, sc ? h('button', { type: 'button', class: 'btn sm danger', onclick: () => delScene(sc) }, 'Delete…') : null, sc ? h('button', { type: 'button', class: 'btn sm', onclick: () => dupScene(sc) }, 'Duplicate') : null),
        h('span', { class: 'ss-right' }, h('button', { class: 'btn', type: 'button', onclick: () => { editing = null; draw(); } }, 'Cancel'), h('button', { class: 'btn primary', type: 'button', onclick: save }, 'Save'))));
    el.addEventListener('keydown', ev => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); editing = null; draw(); } });
    return el;
  }
  async function runScene(sc) { try { await api(`/scenes/${sc.id}/apply`, { method: 'POST' }); toast(`${sc.name} is on`); load(true); refresh?.(); } catch (e) { toast('The scene could not run. ' + e.message, true); } }
  // J9 #6: no confirm window - the scene is updated at once, Undo puts the old speakers and volumes back
  async function updateFromNow(sc) {
    const before = { name: sc.name, icon: sc.icon, members: (sc.members || []).map(m => ({ deviceId: m.deviceId, enabled: m.enabled, volume: m.volume })) };
    try { await api('/scenes/capture', { method: 'POST', body: { name: sc.name, id: sc.id } }); reload();
      undoToast(`“${sc.name}” now uses the current speakers and volumes.`, async () => { await api(`/scenes/${sc.id}`, { method: 'PUT', body: before }); load(true); }); }
    catch (e) { toast(e.message, true); }
  }
  async function dupScene(sc) { try { await api('/scenes', { method: 'POST', body: { name: (sc.name + ' copy').slice(0, 60), icon: sc.icon, members: sc.members } }); reload(); } catch (e) { toast(e.message, true); } }
  async function delScene(sc) {
    if (!(await ask('Delete scene', `Delete the scene “${sc.name}”?`, { ok: 'Delete', danger: true }))) return;
    try { await api(`/scenes/${sc.id}`, { method: 'DELETE' }); reload(); }
    catch (e) {
      if (e.status !== 409) return toast(e.message, true);
      if (await ask('Scene in use', `${e.message} Delete it anyway? Those schedules will stop applying a scene.`, { ok: 'Delete anyway', danger: true })) { try { await api(`/scenes/${sc.id}?force=true`, { method: 'DELETE' }); reload(); } catch (e2) { toast(e2.message, true); } }
    }
  }
  async function skip(r) { try { const x = await api(`/schedules/${r.id}/skip`, { method: 'POST' }); toast(x.skipped ? `Skipping the next “${r.name}”` : `“${r.name}” runs as usual`); load(true); } catch (e) { toast(e.message, true); } }
  root._open = what => { if (what === 'alarm') openEdit(null, 'play'); else if (what === 'scene') { freshProfiles().then(() => { editing = { kind: 'scene', id: null }; draw(); }); } else if (what === 'schedule') openEdit(null, 'scene'); };
  if (typeof window !== 'undefined' && window.addEventListener) { const on = () => { if (root.isConnected) load(); }; window.addEventListener('wavwiz:schedules', on); window.addEventListener('wavwiz:sleep', on); }
  draw(); root._at = Date.now(); load(true);
  return root;
}
