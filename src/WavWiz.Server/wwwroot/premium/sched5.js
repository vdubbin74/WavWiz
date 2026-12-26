// WavWiz Premium r5 Scenes & schedules editors.
//  - Scene editor (own Premium popover / phone sheet): name, icon, Zone 1-tap shortcuts + speakers on/off + volume (mouse wheel ±1, Shift ±5),
//    Update from current setup, Duplicate, Delete, Save. APIs: POST /scenes, PUT /scenes/{id}, DELETE /scenes/{id}.
//  - Alarm / schedule editor: Speakers-first picker (Zone 1-tap shortcuts + individual speaker chips + filtered target volume sliders on Play & Set volumes).
import * as Z from '../js/zones40.js';
import { rangeFillStyle } from './queues5.js';   // Dec 25 2026: slider fill (--wp) written into the markup so a redraw does not flash
// HWMP-124 (Trevor, Dec 21 2026, t3649u): Alarms are wake-up / music actions; scheduled shutoff and volume changes belong to Schedules.
export const WHAT_ALL = [['play', 'Play something'], ['scene', 'Apply a scene'], ['volumes', 'Set volumes'], ['stop', 'Stop playback']];
export const ALARM_WHAT = [['play', 'Play something'], ['scene', 'Apply a scene']];
export const SCHED_WHAT = [['scene', 'Apply a scene'], ['volumes', 'Set volumes'], ['stop', 'Stop playback'], ['play', 'Play something']];
export const STOP_HINT = 'Scheduled shutoff — stops playback at this time (e.g. bedtime).';
/** Pure: the actions an editor offers. A legacy alarm saved with Set volumes / Stop playback keeps its own action selectable. */
export function actionsFor(isAlarm, current) {
  if (!isAlarm) return SCHED_WHAT;
  const list = ALARM_WHAT.slice();
  if (current && !list.some(([k]) => k === current)) { const w = WHAT_ALL.find(([k]) => k === current); if (w) list.push(w); }
  return list;
}
/** Pure: speakers of the picked zone keys (union). No keys = Everywhere = every speaker. */
export function speakersInZones(keys, groups, devices, jb) {
  const all = devices || [];
  if (!keys || !keys.length) return all;
  const ids = new Set();
  for (const k of keys) {
    if (k === 'jukebox') { for (const d of jb?.deviceIds || jb?.devices || []) ids.add(String(d?.id ?? d)); continue; }
    const g = (groups || []).find(x => 'g:' + x.id === k);
    for (const d of g?.deviceIds || []) ids.add(String(d));
  }
  return all.filter(d => ids.has(String(d.id)));
}
/** Pure: zone quick-select pill state ('on' if all zone speakers are selected, 'part' if some, '' if none). */
export function zoneMatchState(zoneDevIds, selectedSet) {
  const ids = (zoneDevIds || []).map(String);
  if (!ids.length) return '';
  let hit = 0;
  for (const id of ids) if (selectedSet.has(id)) hit++;
  return hit === ids.length ? 'on' : hit > 0 ? 'part' : '';
}
/** Pure: speakers a scene sets with their saved volume (off = the scene turns it off). Zones in the scene are expanded to their speakers. */
export function sceneSpeakers(sc, groups, devices) {
  if (!sc) return [];
  const r = sc.recipe || null, out = [], seen = new Set();
  const dev = id => (devices || []).find(x => String(x.id) === String(id));
  const mem = id => (sc.members || []).find(m => String(m.deviceId) === String(id));
  const add = (id, v, off) => {
    const k = String(id); if (seen.has(k)) return; seen.add(k);
    const d = dev(id); if (!d) return; const m = mem(id);
    if (v == null && m && !off) v = m.volume;
    out.push({ id: d.id, name: d.name, vol: off ? null : v != null ? Math.round(v) : null, off: !!off });
  };
  if (r && ((r.zoneIds || []).length || (r.deviceIds || []).length)) {
    const vols = r.volumes || {};
    for (const did of r.deviceIds || []) add(did, vols['d:' + did]);
    for (const zid of r.zoneIds || []) { const g = (groups || []).find(x => String(x.id) === String(zid)); for (const did of g?.deviceIds || []) add(did, vols['d:' + did] ?? vols['z:' + zid]); }
    return out;
  }
  for (const m of sc.members || []) add(m.deviceId, m.enabled ? m.volume : null, !m.enabled);
  return out;
}
// HWMP-124 (t3654u): the alarm fades each speaker up to its target volume; only the fade length is chosen.
export const FADE_OPTS = [[0, 'Off'], [1, '1 min'], [3, '3 min'], [5, '5 min'], [10, '10 min']];

export function installSched5(ctx) {
  const { S, api, esc, I, toast, panel, loadAll } = ctx;
  const ICONS = [['✨', 'sparkle'], ['🌙', 'moon'], ['🎉', 'party'], ['🎵', 'music'], ['❤️', 'heart'], ['⭐', 'star']];

  async function scene(sc, at) {
    const profs = await api('/profiles').catch(() => []);
    const pn = panel(sc ? 'Edit scene' : 'New scene', at); pn.p.classList.add('acc-form', 'sc5'); pn.body.classList.add('accf'); pn.p.querySelector('.pm-sheet-c')?.classList.add('sc5');
    const devs = S.devices || [];
    const groups = (S.groups || []).filter(g => (g.deviceIds || []).length > 0);
    const st = { icon: sc?.icon || '✨', mem: new Map(devs.map(d => { const m = (sc?.members || []).find(x => x.deviceId === d.id); return [d.id, { on: m ? m.enabled : d.enabled !== false, vol: Math.round(m ? m.volume : d.volume ?? 30), pr: m?.profileId ?? null }]; })) };
    const draw = () => {
      const onSet = new Set([...st.mem].filter(([, m]) => m.on).map(([id]) => String(id)));
      const allOn = devs.length > 0 && onSet.size === devs.length;
      const zChips = groups.length ? '<div class="al5zones sc5zchips" role="group" aria-label="Quick-select by zone">' +
        '<span class="' + (allOn ? 'on' : '') + '" data-szk="" role="button" tabindex="0" aria-pressed="' + allOn + '">Everywhere</span>' +
        groups.map(g => {
          const ms = zoneMatchState(g.deviceIds, onSet);
          return '<span class="' + ms + '" data-szk="' + g.id + '" role="button" tabindex="0" aria-pressed="' + (ms === 'on') + '">' + esc(g.name) + '</span>';
        }).join('') + '</div>' : '';
      pn.body.innerHTML = '<input class="inp" data-n maxlength="60" placeholder="Scene name" value="' + esc(sc?.name || '') + '" aria-label="Scene name">' +
        '<div class="lb2">Icon</div><div class="sc5ic">' + ICONS.map(([e, ic]) => '<button type="button" class="' + (st.icon === e ? 'on' : '') + '" data-ic="' + e + '" aria-label="' + ic + '">' + I(ic, 16) + '</button>').join('') + '</div>' +
        '<div class="lb2">Speakers and volumes</div>' + zChips +
        devs.map(d => { const m = st.mem.get(d.id);
          return '<div class="sc5r"><div class="sw' + (m.on ? ' on' : '') + '" role="switch" tabindex="0" aria-checked="' + m.on + '" aria-label="' + esc(d.name) + ' on" data-on="' + d.id + '"></div><b>' + esc(d.name) + '</b>' + (profs.length ? '<select class="sc5p" data-pr="' + d.id + '" aria-label="' + esc(d.name) + ' speaker profile" title="Load a speaker profile on this device when the scene runs"><option value="">No profile</option>' + profs.map(q => '<option value="' + q.id + '"' + (m.pr === q.id ? ' selected' : '') + '>' + esc(q.name) + '</option>').join('') + '</select>' : '') + '<button type="button" class="sc5pm" data-spm="-1" data-sd="' + d.id + '" aria-label="' + esc(d.name) + ' volume down 1%" title="Volume −1%"' + (m.on ? '' : ' disabled') + '>−</button><input type="range" min="0" max="100" step="1" value="' + m.vol + '" data-v="' + d.id + '" aria-label="' + esc(d.name) + ' volume"' + rangeFillStyle(m.vol) + '"' + (m.on ? '' : ' disabled') + '><button type="button" class="sc5pm" data-spm="1" data-sd="' + d.id + '" aria-label="' + esc(d.name) + ' volume up 1%" title="Volume +1%"' + (m.on ? '' : ' disabled') + '>+</button><span class="mono">' + (m.on ? m.vol + '%' : 'Off') + '</span></div>'; }).join('') +
        '<div class="sm">Mouse wheel ±1, Shift ±5</div>' +
        '<div class="sc5b">' + '<button type="button" class="btn sm" data-x="cur">Update from current setup</button>' + (sc ? '<button type="button" class="btn sm" data-x="dup">Duplicate</button><button type="button" class="btn sm dng" data-x="del">Delete…</button>' : '') + '</div>' +
        '<div class="pm-pn-msg"></div><div class="pf"><button type="button" class="btn ghost" data-x="cancel">Cancel</button><button type="button" class="btn pri" data-x="save">Save</button></div>';
      pn.fit();
    };
    const name = () => pn.body.querySelector('[data-n]')?.value.trim() || '';
    const body = () => ({ name: name(), icon: st.icon, members: [...st.mem].map(([deviceId, m]) => ({ deviceId, enabled: m.on, volume: m.vol, profileId: m.pr ?? null })) });
    pn.body.addEventListener('change', e => { const q = e.target.closest('[data-pr]'); if (q) st.mem.get(+q.dataset.pr).pr = q.value ? +q.value : null; });
    pn.body.addEventListener('input', e => { const v = e.target.closest('[data-v]'); if (!v) return; const m = st.mem.get(+v.dataset.v); m.vol = +v.value; v.parentElement.querySelector('.mono').textContent = m.vol + '%'; });
    pn.body.addEventListener('wheel', e => { const v = e.target.closest('[data-v]'); if (!v || v.disabled) return; e.preventDefault(); const m = st.mem.get(+v.dataset.v); m.vol = Math.max(0, Math.min(100, m.vol + (e.deltaY < 0 ? 1 : -1) * (e.shiftKey ? 5 : 1))); v.value = m.vol; v.parentElement.querySelector('.mono').textContent = m.vol + '%'; }, { passive: false });
    pn.body.addEventListener('click', async e => {
      const pm = e.target.closest('[data-spm]');
      if (pm && !pm.disabled) {   // HWMP-133: - / + fine-tune the speaker volume by 1%
        const m = st.mem.get(+pm.dataset.sd); if (m && m.on) { m.vol = Math.max(0, Math.min(100, m.vol + (+pm.dataset.spm || 1))); const row = pm.parentElement, rg = row.querySelector('[data-v]'); if (rg) rg.value = m.vol; row.querySelector('.mono').textContent = m.vol + '%'; }
        return;
      }
      const ic = e.target.closest('[data-ic]'), on = e.target.closest('[data-on]'), szk = e.target.closest('[data-szk]'), x = e.target.closest('[data-x]')?.dataset.x; const keep = name();
      if (ic) { st.icon = ic.dataset.ic; draw(); pn.body.querySelector('[data-n]').value = keep; return; }
      if (on) { const m = st.mem.get(+on.dataset.on); m.on = !m.on; draw(); pn.body.querySelector('[data-n]').value = keep; return; }
      if (szk) {
        const k = szk.dataset.szk;
        if (!k) {
          const allOn = devs.length > 0 && devs.every(d => st.mem.get(d.id)?.on);
          devs.forEach(d => { const m = st.mem.get(d.id); if (m) m.on = !allOn; });
        } else {
          const g = groups.find(z => String(z.id) === k);
          const ids = (g?.deviceIds || []).filter(id => st.mem.has(id));
          const allIn = ids.length > 0 && ids.every(id => st.mem.get(id)?.on);
          ids.forEach(id => { st.mem.get(id).on = !allIn; });
        }
        draw(); pn.body.querySelector('[data-n]').value = keep; return;
      }
      try {
        if (x === 'cancel') return pn.close();
        if (x === 'cur') { devs.forEach(d => st.mem.set(d.id, { on: d.enabled !== false, vol: Math.round(d.volume ?? 30), pr: st.mem.get(d.id)?.pr ?? null })); draw(); pn.body.querySelector('[data-n]').value = keep; return toast('Speakers and volumes copied from the current setup'); }
        if (x === 'dup') { await api('/scenes', { method: 'POST', body: { ...body(), name: (keep || sc.name) + ' copy' } }); toast('Scene duplicated'); pn.close(); return loadAll(); }
        if (x === 'del') { if (e.target.dataset.sure !== '1') { e.target.dataset.sure = '1'; e.target.textContent = 'Delete “' + (sc.name || 'scene') + '”?'; return; } await api('/scenes/' + sc.id, { method: 'DELETE' }); toast('Scene deleted'); pn.close(); return loadAll(); }
        if (x === 'save') { if (!keep) return pn.body.querySelector('[data-n]').focus(); if (sc) await api('/scenes/' + sc.id, { method: 'PUT', body: body() }); else await api('/scenes', { method: 'POST', body: body() }); toast('Scene saved'); pn.close(); return loadAll(); }
      } catch (err) { const m = pn.body.querySelector('.pm-pn-msg'); if (m) m.textContent = err.message; }
    });
    draw();
  }

  // Premium r5 alarm / schedule editor (HWMP-125: Speakers-first with Zone 1-tap shortcuts + per-speaker target volumes).
  const DAYN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const SRC = [['playlist', 'Playlist'], ['album', 'Album'], ['track', 'Song'], ['radio', 'Radio']];
  async function schedule(r, kind, at) {
    const [scenes, stations, playlists, ck] = await Promise.all([api('/scenes').catch(() => S.scenes || []), api('/radio').catch(() => []), api('/playlists').catch(() => []), api('/schedules/clock').catch(() => ({}))]);
    const p = r?.payload || {};
    const st0Action = rr => rr?.action === 'play_radio' ? 'play' : rr?.action;
    const isA = r ? (r.alarm === true || r.kind === 'alarm') : (kind || 'play') === 'play';
    const devs = S.devices || [];
    const zoneOpts = Z.targetKeys(S.groups || [], S.jb).filter(([k]) => speakersInZones([k], S.groups || [], devs, S.jb).length > 0);
    // Initial selected speakers: explicit devices -> explicit deviceIds -> legacy zoneKeys/zoneKey -> Everywhere (all speakers)
    const initIds = new Set();
    if (Array.isArray(p.devices) && p.devices.length) {
      p.devices.forEach(x => { const id = x.deviceId ?? x.id; if (id != null) initIds.add(String(id)); });
    } else if (Array.isArray(p.deviceIds) && p.deviceIds.length) {
      p.deviceIds.forEach(id => initIds.add(String(id)));
    } else if ((Array.isArray(p.zoneKeys) && p.zoneKeys.length) || p.zoneKey) {
      const zks = Array.isArray(p.zoneKeys) && p.zoneKeys.length ? p.zoneKeys.map(String) : [String(p.zoneKey)];
      speakersInZones(zks, S.groups || [], devs, S.jb).forEach(d => initIds.add(String(d.id)));
    } else {
      devs.forEach(d => initIds.add(String(d.id)));
    }
    // HWMP-167: new alarms pick a scene; alarms saved with a scene use the scene editor. Legacy play alarms (own speakers / volumes),
    // legacy alarms with Set volumes / Stop playback, and legacy schedules (Set volumes, Stop playback, Play something) keep the old editor.
    const legacyAlarm = isA && r && !(p.sceneId) ;
    const sceneAlarm = isA && !legacyAlarm && (r ? st0Action(r) === 'play' : true);
    const sceneSched = !isA && (r ? r.action === 'scene' : (kind || 'scene') === 'scene');
    const st = {
      action: r?.action === 'play_radio' ? 'play' : r?.action || kind || 'play',
      src: p.source || (r?.action === 'play_radio' ? 'radio' : 'playlist'),
      pickId: p.id ?? p.ref ?? '',
      pickName: p.name || '',
      devIds: initIds,
      time: r?.time || '07:00',
      days: new Set((r?.days ?? ((kind || 'play') === 'play' ? '12345' : '0123456')).split('').filter(Boolean)),
      once: r?.onceDate || '',
      fade: p.fadeMin ?? 5,
      stop: p.autoStopMin ?? 60,
      snooze: p.snoozeMin ?? 9,
      enabled: r ? r.enabled !== false : true,
      scene: p.sceneId || '',
      hits: [],
      // HWMP-167: scene schedules. startOn / offOn each optional; an older scene schedule (no sceneSchedule flag) is start-only.
      startOn: p.sceneSchedule ? p.startOn !== false : true,
      offOn: p.sceneSchedule ? !!(p.offOn ?? p.offTime) && !!p.offTime : false,
      offTime: p.offTime || '23:00',
      vols: new Map(devs.map(d => [d.id, Math.round((p.devices || []).find(x => String(x.deviceId ?? x.id) === String(d.id))?.volume ?? d.volume ?? 30)]))
    };
    const selectedSpeakers = () => devs.filter(d => st.devIds.has(String(d.id)));

    // ---------------- HWMP-167: scene-based alarm and schedule editors (revised mockups, Dec 24 2026) ----------------
    if (sceneAlarm || sceneSched) {
      let sceneList = scenes.slice();
      if (!st.scene && !r) { const ev = sceneList.find(x => x.builtin === 'everywhere') || sceneList[0]; if (ev) st.scene = ev.id; }
      if (!r && !sceneAlarm && st.time === '07:00') st.time = '18:00';
      const pn2 = panel(r ? (sceneAlarm ? 'Edit alarm' : 'Edit schedule') : (sceneAlarm ? 'New alarm' : 'New schedule'), at);
      pn2.p.classList.add('acc-form', 'al5', 'sc167'); pn2.body.classList.add('accf'); pn2.p.querySelector('.pm-sheet-c')?.classList.add('al5');
      const seg2 = (k, opts, cur) => '<div class="seg al5seg" data-seg="' + k + '">' + opts.map(([v, l]) => '<span class="' + (String(cur) === String(v) ? 'on' : '') + '" data-v="' + v + '">' + l + '</span>').join('') + '</div>';
      const sel2 = (k, opts, cur, lab) => '<select class="inp" data-f="' + k + '" aria-label="' + lab + '">' + opts.map(([v, l]) => '<option value="' + esc(String(v)) + '"' + (String(cur) === String(v) ? ' selected' : '') + '>' + esc(l) + '</option>').join('') + '</select>';
      const fmtClock2 = iso => { try { return new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); } catch { return ''; } };
      const pickList2 = () => st.src === 'playlist' ? playlists.map(x => [x.id, x.name]) : st.src === 'radio' ? stations.map(x => [x.id, x.name]) : st.hits;
      const curScene = () => st.scene ? sceneList.find(x => String(x.id) === String(st.scene)) : null;
      const summary = () => {
        const sc = curScene(); if (!sc) return '';
        const sp = sceneSpeakers(sc, S.groups || [], devs);
        return '<div class="lb2">Speakers and volumes from this scene</div><div class="al5scsp s167sum" data-scene-speakers>' +
          (sp.length ? sp.map(x => '<div class="al5vol al5scv" data-scene-speaker="' + x.id + '"><span>' + esc(x.name) + '</span><span class="al5bar"><i style="width:' + (x.off ? 0 : x.vol ?? 0) + '%"></i></span><span class="mono">' + (x.off ? 'Off' : x.vol != null ? x.vol + '%' : '\u2014') + '</span></div>').join('') : '<div class="sm">This scene has no speakers selected.</div>') +
          '<span class="s167edit" data-x="editscene" role="button" tabindex="0">' + I('pencil', 12) + ' Edit scene</span></div>';
      };
      const scenePick = () => '<div class="lb2">Scene</div>' + sel2('scene', (sceneList.length ? [] : [['', 'No scenes yet']]).concat(st.scene ? [] : [['', 'Choose a scene']]).concat(sceneList.map(x => [x.id, x.name])), st.scene, 'Scene') + summary();
      const daysHtml = () => '<div class="al5days">' + DAYN.map((d, i) => '<span class="' + (!st.once && st.days.has(String(i)) ? 'on' : '') + '" data-day="' + i + '" role="button" tabindex="0" aria-pressed="' + (!st.once && st.days.has(String(i))) + '" aria-label="' + d + '">' + d + '</span>').join('') + '</div>' +
        '<div class="al5short"><span class="btn sm" data-x="every">Every day</span><span class="btn sm" data-x="week">Weekdays</span><span class="btn sm' + (st.once ? ' on' : '') + '" data-x="once">Date (once)</span>' + (st.once !== '' ? '<input class="inp" type="date" data-f="once" value="' + esc(st.once === '1' ? '' : st.once) + '" aria-label="Date">' : '') + '</div>';
      const tcard = (which, label, on, val, subOn, subOff) => '<div class="s167tc' + (on ? '' : ' off') + '"><div class="s167th"><div class="lb2">' + label + '<span class="s167opt">Optional</span></div>' +
        '<div class="sw s167sw' + (on ? ' on' : '') + '" role="switch" tabindex="0" aria-checked="' + on + '" aria-label="' + label + ' on or off" data-x="' + which + '"></div></div>' +
        (on ? '<div class="row al5time"><input class="inp" type="time" step="60" data-f="' + (which === 'startsw' ? 'time' : 'offtime') + '" value="' + esc(val) + '" aria-label="' + label + '"></div><div class="s167sub">' + subOn + '</div>'
            : '<div class="s167unset">Not set</div><div class="s167sub">' + subOff + '</div>') + '</div>';
      const foot = () => '<div class="pm-pn-msg"></div><div class="pf al5f">' + (r ? '<button type="button" class="btn sm" data-x="test">Test now</button><button type="button" class="btn sm dng" data-x="del">Delete\u2026</button>' : '') +
        '<span class="grow"></span><button type="button" class="btn ghost" data-x="cancel">Cancel</button><button type="button" class="btn pri" data-x="save">Save</button></div>';
      const draw2 = () => {
        let h = '<input class="inp al5name" data-f="name" maxlength="60" value="' + esc(r?.name ?? (sceneAlarm ? 'Wake up' : '')) + '" placeholder="Name" aria-label="Name">';
        h += scenePick();
        if (sceneAlarm) {
          const list = pickList2();
          h += '<div class="lb2">What to play</div><div class="al5play">' + seg2('src', SRC, st.src) +
            (st.src === 'album' || st.src === 'track' ? '<input class="inp" data-f="q" placeholder="Search ' + (st.src === 'album' ? 'albums' : 'songs') + '\u2026" value="' + esc(st.q || '') + '" aria-label="Search">' : '') +
            (list.length ? sel2('pick', list, st.pickId, 'What to play') : '<div class="sm" style="padding:8px 0">' + (st.src === 'album' || st.src === 'track' ? (st.pickName ? esc(st.pickName) : 'Type two letters to search') : 'Nothing here yet') + '</div>') + '</div>';
          h += '<div class="al5when"><div class="al5whenc"><div class="lb2">Time (server clock)</div><div class="row al5time"><input class="inp" type="time" step="60" data-f="time" value="' + esc(st.time) + '" aria-label="Time (server clock)">' + (ck?.now ? '<span class="sm">Server PC clock ' + esc(fmtClock2(ck.now)) + '</span>' : '') + '</div></div>';
          h += '<div class="al5whenc"><div class="lb2">Days</div>' + daysHtml() + '</div></div>';
          h += '<div class="al5opts" data-alarm-options><label class="al5opt"><span>Fade in</span>' + sel2('fade', FADE_OPTS.some(([v]) => String(v) === String(st.fade)) ? FADE_OPTS : FADE_OPTS.concat([[st.fade, st.fade + ' min']]), st.fade, 'Fade in') + '</label>' +
            '<label class="al5opt"><span>Auto-stop</span>' + sel2('stop', [[30, 'After 30 min'], [60, 'After 60 min'], [0, 'Never']], st.stop, 'Auto-stop') + '</label>' +
            '<label class="al5opt"><span>Snooze</span>' + sel2('snooze', [[5, '5 min'], [9, '9 min'], [15, '15 min']], st.snooze, 'Snooze') + '</label><label class="al5opt al5opt-en"><span>Enabled</span><div class="sw' + (st.enabled ? ' on' : '') + '" role="switch" tabindex="0" aria-checked="' + st.enabled + '" aria-label="Enabled" data-x="en"></div></label></div>' +
            '<div class="sm al5hint">Fade in slowly ramps each speaker up to the volume saved in the scene.</div>';
        } else {
          h += '<div class="s167times">' +
            tcard('startsw', 'Starts (server clock)', st.startOn, st.time, 'Applies the scene to its speakers', 'No start time. The scene is not applied by this schedule.') +
            tcard('offsw', 'Off time', st.offOn, st.offTime, "Stops playback on this scene's speakers", 'No off time. Playback keeps going until stopped.') + '</div>';
          h += '<div class="s167hint">Set a start time, an off time, or both. At least one is needed.</div>';
          if (ck?.now) h += '<div class="sm s167clock">Server PC clock ' + esc(fmtClock2(ck.now)) + '</div>';
          h += '<div class="al5when s167daysonly"><div class="al5whenc"><div class="lb2">Days</div>' + daysHtml() + '</div></div>';
          h += '<div class="al5en"><div class="al5row"><b>Enabled</b><div class="sw' + (st.enabled ? ' on' : '') + '" role="switch" tabindex="0" aria-checked="' + st.enabled + '" aria-label="Enabled" data-x="en"></div></div></div>';
        }
        h += foot();
        const keepName = pn2.body.querySelector('[data-f="name"]')?.value;
        pn2.body.innerHTML = h; if (keepName !== undefined) pn2.body.querySelector('[data-f="name"]').value = keepName;
        pn2.fit();
      };
      const msg2 = t => { const m = pn2.body.querySelector('.pm-pn-msg'); if (m) m.textContent = t; };
      let qt2 = 0;
      pn2.body.addEventListener('input', e => {
        const f = e.target.dataset?.f, v = e.target.value;
        if (f === 'time') st.time = v; else if (f === 'offtime') st.offTime = v; else if (f === 'once') st.once = v;
        else if (f === 'q') { st.q = v; clearTimeout(qt2); if (v.trim().length < 2) return; qt2 = setTimeout(async () => {
          const res = await api('/search?q=' + encodeURIComponent(v.trim()) + '&limit=12').catch(() => null);
          st.hits = st.src === 'album' ? (res?.albums || []).map(x => [x.artist + '|' + x.album, x.album + ' \u2014 ' + x.artist]) : (res?.tracks || []).map(x => [x.id, x.title + ' \u2014 ' + x.artist]);
          if (st.hits.length && !st.pickId) { st.pickId = st.hits[0][0]; st.pickName = st.hits[0][1]; } draw2(); pn2.body.querySelector('[data-f="q"]')?.focus();
        }, 220); }
      });
      pn2.body.addEventListener('change', e => {
        const f = e.target.dataset?.f, v = e.target.value;
        if (f === 'pick') { st.pickId = v; st.pickName = e.target.options[e.target.selectedIndex]?.text || ''; }
        else if (f === 'scene') { st.scene = v; draw2(); }
        else if (f === 'fade') st.fade = +v; else if (f === 'stop') st.stop = +v; else if (f === 'snooze') st.snooze = +v;
      });
      pn2.body.addEventListener('click', async e => {
        const sg = e.target.closest('[data-seg] span'); if (sg) { if (sg.parentElement.dataset.seg === 'src') { st.src = sg.dataset.v; st.pickId = ''; st.pickName = ''; st.hits = []; const l = pickList2(); if (l.length) { st.pickId = l[0][0]; st.pickName = l[0][1]; } } return draw2(); }
        const dy = e.target.closest('[data-day]'); if (dy) { st.once = ''; const d = dy.dataset.day; if (st.days.has(d)) st.days.delete(d); else st.days.add(d); return draw2(); }
        const x = e.target.closest('[data-x]')?.dataset.x; if (!x) return;
        if (x === 'every') { st.once = ''; st.days = new Set(['0', '1', '2', '3', '4', '5', '6']); return draw2(); }
        if (x === 'week') { st.once = ''; st.days = new Set(['1', '2', '3', '4', '5']); return draw2(); }
        if (x === 'once') { st.once = st.once ? '' : new Date().toISOString().slice(0, 10); return draw2(); }
        if (x === 'en') { st.enabled = !st.enabled; return draw2(); }
        if (x === 'startsw') { st.startOn = !st.startOn; return draw2(); }
        if (x === 'offsw') { st.offOn = !st.offOn; return draw2(); }
        if (x === 'cancel') return pn2.close();
        if (x === 'editscene') { const sc = curScene(); if (sc) scene(sc, at); return; }
        try {
          if (x === 'test') { await api('/schedules/' + r.id + '/run?testFadeSec=10', { method: 'POST', body: {} }); return toast('Running now (10 s test fade)'); }
          if (x === 'del') { if (e.target.dataset.sure !== '1') { e.target.dataset.sure = '1'; e.target.textContent = 'Delete \u201c' + r.name + '\u201d?'; return; } await api('/schedules/' + r.id, { method: 'DELETE' }); toast('Deleted'); pn2.close(); return loadAll(); }
          if (x === 'save') {
            const name = pn2.body.querySelector('[data-f="name"]')?.value.trim() || ''; if (!name) return msg2('Give it a name.');
            if (!st.scene) return msg2('Choose a scene.');
            if (sceneAlarm) {
              if (!st.pickId) { const l = pickList2(); if (l.length) { st.pickId = l[0][0]; st.pickName = l[0][1]; } }
              if (!st.pickId) return msg2('Choose something to play.');
            } else {
              if (!st.startOn && !st.offOn) return msg2('Set a start time, an off time, or both.');
              if (st.startOn && !st.time) return msg2('Pick the start time.');
              if (st.offOn && !st.offTime) return msg2('Pick the off time.');
            }
            if (!st.time) return msg2('Pick a time.');
            const once = st.once && st.once !== '1' ? st.once : ''; if (st.once === '1') return msg2('Pick the date.');
            if (!once && !st.days.size) return msg2('Pick at least one day.');
            let body;
            if (sceneAlarm) {
              const payload = { sceneId: +st.scene, source: st.src, name: st.pickName || (pickList2().find(([v]) => String(v) === String(st.pickId)) || [])[1] || '',
                fadeMin: st.fade, fadeToOwn: true, snoozeMin: st.snooze, autoStopMin: st.stop };
              if (st.src === 'album') payload.ref = st.pickId; else payload.id = +st.pickId || undefined;
              body = { name, time: st.time, days: once ? '' : [...st.days].sort().join(''), onceDate: once, action: 'play', payload, enabled: st.enabled };
            } else {
              const payload = { sceneId: +st.scene, sceneSchedule: true, startOn: st.startOn, offOn: st.offOn, offTime: st.offOn ? st.offTime : null };
              body = { name, time: st.startOn ? st.time : st.offTime, days: once ? '' : [...st.days].sort().join(''), onceDate: once, action: 'scene', payload, enabled: st.enabled };
            }
            if (r) await api('/schedules/' + r.id, { method: 'PUT', body }); else await api('/schedules', { method: 'POST', body });
            toast('Saved'); pn2.close(); return loadAll();
          }
        } catch (err) { msg2(err.message); }
      });
      // coming back from the scene editor: refresh the scene summary
      const onFocus = async () => { if (!pn2.p.isConnected) { window.removeEventListener('focus', onFocus); return; } sceneList = await api('/scenes').catch(() => sceneList); if (!document.querySelector('.sc5')) draw2(); };
      draw2();
      if ((st.src === 'album' || st.src === 'track') && st.pickName) st.hits = [[st.pickId, st.pickName]], draw2();
      return;
    }
    const title = (r ? (isA ? 'Edit alarm' : 'Edit schedule') : (isA ? 'New alarm' : 'New schedule')) + (r?.name ? ' · ' + r.name : '');
    const pn = panel(title, at); pn.p.classList.add('acc-form', 'al5'); pn.body.classList.add('accf'); pn.p.querySelector('.pm-sheet-c')?.classList.add('al5');
    const seg = (k, opts, cur) => '<div class="seg al5seg" data-seg="' + k + '">' + opts.map(([v, l]) => '<span class="' + (String(cur) === String(v) ? 'on' : '') + '" data-v="' + v + '">' + l + '</span>').join('') + '</div>';
    const sel = (k, opts, cur, lab) => '<select class="inp" data-f="' + k + '" aria-label="' + lab + '">' + opts.map(([v, l]) => '<option value="' + esc(String(v)) + '"' + (String(cur) === String(v) ? ' selected' : '') + '>' + esc(l) + '</option>').join('') + '</select>';
    const fmtClock = iso => { try { return new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); } catch { return ''; } };
    const pickList = () => st.src === 'playlist' ? playlists.map(x => [x.id, x.name]) : st.src === 'radio' ? stations.map(x => [x.id, x.name]) : st.hits;
    const row = (lab, right) => '<div class="al5row"><b>' + lab + '</b>' + right + '</div>';
    const draw = () => {
      const a = st.action, play = a === 'play';
      const selSpks = selectedSpeakers();
      const allOn = devs.length > 0 && selSpks.length === devs.length;
      let h = '<input class="inp al5name" data-f="name" maxlength="60" value="' + esc(r?.name || (play ? 'Wake up' : '')) + '" placeholder="Name" aria-label="Name">';
      h += '<div class="lb2">What should happen?</div>' + seg('action', actionsFor(isA, r ? st.action : null), a);
      if (!isA && a === 'stop') h += '<div class="sm al5hint" data-stop-hint>' + STOP_HINT + '</div>';
      if (play) {
        const list = pickList(), cur = st.pickId;
        h += '<div class="lb2">What to play</div><div class="al5play">' + seg('src', SRC, st.src) +
          (st.src === 'album' || st.src === 'track' ? '<input class="inp" data-f="q" placeholder="Search ' + (st.src === 'album' ? 'albums' : 'songs') + '…" value="' + esc(st.q || '') + '" aria-label="Search">' : '') +
          (list.length ? sel('pick', list, cur, 'What to play') : '<div class="sm" style="padding:8px 0">' + (st.src === 'album' || st.src === 'track' ? (st.pickName ? esc(st.pickName) : 'Type two letters to search') : 'Nothing here yet') + '</div>') + '</div>';
      }
      if (a === 'scene') {
        h += '<div class="lb2">Which scene</div>' + sel('scene', [['', 'Choose a scene']].concat(scenes.map(x => [x.id, x.name])), st.scene, 'Scene');
        const sc = st.scene ? scenes.find(x => String(x.id) === String(st.scene)) : null;
        if (sc) { const sp = sceneSpeakers(sc, S.groups || [], devs);
          h += '<div class="lb2">Speakers and volumes from this scene</div><div class="al5scsp" data-scene-speakers>' + (sp.length ? sp.map(x => '<div class="al5vol al5scv" data-scene-speaker="' + x.id + '"><span>' + esc(x.name) + '</span><span class="al5bar"><i style="width:' + (x.off ? 0 : x.vol ?? 0) + '%"></i></span><span class="mono">' + (x.off ? 'Off' : x.vol != null ? x.vol + '%' : '—') + '</span></div>').join('') : '<div class="sm">This scene has no speakers selected.</div>') + '</div>'; }
      }
      // HWMP-125: unified Speakers picker — Zone 1-tap shortcut pills on top + individual speaker chips right below.
      if (play || a === 'stop' || a === 'volumes') {
        h += '<div class="lb2">Speakers</div>';
        h += '<div class="al5zones" role="group" aria-label="Quick-select by zone">' +
          '<span class="' + (allOn ? 'on' : '') + '" data-zk="" role="button" tabindex="0" aria-pressed="' + allOn + '">Everywhere</span>' +
          zoneOpts.map(([k, n]) => {
            const zDevs = speakersInZones([k], S.groups || [], devs, S.jb).map(d => d.id);
            const ms = zoneMatchState(zDevs, st.devIds);
            return '<span class="' + ms + '" data-zk="' + esc(k) + '" role="button" tabindex="0" aria-pressed="' + (ms === 'on') + '">' + esc(n) + '</span>';
          }).join('') + '</div>';
        h += '<div class="al5spks" role="group" aria-label="Individual speakers">' +
          (devs.length ? devs.map(d => {
            const on = st.devIds.has(String(d.id));
            return '<span class="al5spk' + (on ? ' on' : '') + '" data-spk="' + d.id + '" role="button" tabindex="0" aria-pressed="' + on + '">' + (on ? '✓ ' : '') + esc(d.name) + '</span>';
          }).join('') : '<div class="sm">No devices connected yet.</div>') + '</div>';
      }
      // HWMP-125 (t3656u): filtered per-speaker target volume sliders for BOTH Play something and Set volumes!
      if (play || a === 'volumes') {
        h += '<div class="lb2">' + (play ? 'Target volumes' : 'Volumes') + '</div><div class="al5vols" data-target-volumes>' +
          (selSpks.length ? selSpks.map(d => '<div class="al5vol" data-tvol="' + d.id + '"><span>' + esc(d.name) + '</span><input type="range" min="0" max="100" data-vol="' + d.id + '" value="' + st.vols.get(d.id) + '" aria-label="' + esc(d.name) + ' target volume"' + rangeFillStyle(st.vols.get(d.id)) + '><span class="mono">' + st.vols.get(d.id) + '%</span></div>').join('') : '<div class="sm">Pick at least one speaker above.</div>') + '</div>';
      }
      h += '<div class="al5when"><div class="al5whenc"><div class="lb2">Time (server clock)</div><div class="row al5time"><input class="inp" type="time" step="60" data-f="time" value="' + esc(st.time) + '" aria-label="Time (server clock)">' + (ck?.now ? '<span class="sm">Server PC clock ' + esc(fmtClock(ck.now)) + '</span>' : '') + '</div></div>';
      h += '<div class="al5whenc"><div class="lb2">Days</div><div class="al5days">' + DAYN.map((d, i) => '<span class="' + (!st.once && st.days.has(String(i)) ? 'on' : '') + '" data-day="' + i + '" role="button" tabindex="0" aria-pressed="' + (!st.once && st.days.has(String(i))) + '" aria-label="' + d + '">' + d + '</span>').join('') + '</div>' +
        '<div class="al5short"><span class="btn sm" data-x="every">Every day</span><span class="btn sm" data-x="week">Weekdays</span><span class="btn sm' + (st.once ? ' on' : '') + '" data-x="once">Date (once)</span>' + (st.once !== '' ? '<input class="inp" type="date" data-f="once" value="' + esc(st.once === '1' ? '' : st.once) + '" aria-label="Date">' : '') + '</div></div></div>';
      if (play) {
        h += '<div class="al5opts" data-alarm-options><label class="al5opt"><span>Fade in</span>' + sel('fade', FADE_OPTS.some(([v]) => String(v) === String(st.fade)) ? FADE_OPTS : FADE_OPTS.concat([[st.fade, st.fade + ' min']]), st.fade, 'Fade in') + '</label>' +
          '<label class="al5opt"><span>Auto-stop</span>' + sel('stop', [[30, 'After 30 min'], [60, 'After 60 min'], [0, 'Never']], st.stop, 'Auto-stop') + '</label>' +
          '<label class="al5opt"><span>Snooze</span>' + sel('snooze', [[5, '5 min'], [9, '9 min'], [15, '15 min']], st.snooze, 'Snooze') + '</label><label class="al5opt al5opt-en"><span>Enabled</span><div class="sw' + (st.enabled ? ' on' : '') + '" role="switch" tabindex="0" aria-checked="' + st.enabled + '" aria-label="Enabled" data-x="en"></div></label></div>' +
          '<div class="sm al5hint">Fade in slowly ramps each speaker up to its target volume above.</div>';
      }
      if (!play) h += '<div class="al5en">' + row('Enabled', '<div class="sw' + (st.enabled ? ' on' : '') + '" role="switch" tabindex="0" aria-checked="' + st.enabled + '" aria-label="Enabled" data-x="en"></div>') + '</div>';
      h += '<div class="pm-pn-msg"></div><div class="pf al5f">' + (r ? '<button type="button" class="btn sm" data-x="test">Test now</button><button type="button" class="btn sm dng" data-x="del">Delete…</button>' : '') +
        '<span class="grow"></span><button type="button" class="btn ghost" data-x="cancel">Cancel</button><button type="button" class="btn pri" data-x="save">Save</button></div>';
      const keepName = pn.body.querySelector('[data-f="name"]')?.value;
      pn.body.innerHTML = h; if (keepName !== undefined) pn.body.querySelector('[data-f="name"]').value = keepName;
      pn.fit();
    };
    const msg = t => { const m = pn.body.querySelector('.pm-pn-msg'); if (m) m.textContent = t; };
    let qt = 0;
    pn.body.addEventListener('input', e => {
      const f = e.target.dataset?.f, v = e.target.value;
      if (f === 'time') st.time = v; else if (f === 'once') st.once = v;
      else if (f === 'q') { st.q = v; clearTimeout(qt); if (v.trim().length < 2) return; qt = setTimeout(async () => {
        const res = await api('/search?q=' + encodeURIComponent(v.trim()) + '&limit=12').catch(() => null);
        st.hits = st.src === 'album' ? (res?.albums || []).map(x => [x.artist + '|' + x.album, x.album + ' — ' + x.artist]) : (res?.tracks || []).map(x => [x.id, x.title + ' — ' + x.artist]);
        if (st.hits.length && !st.pickId) { st.pickId = st.hits[0][0]; st.pickName = st.hits[0][1]; } draw(); pn.body.querySelector('[data-f="q"]')?.focus();
      }, 220); }
      const vol = e.target.dataset?.vol; if (vol) { st.vols.set(+vol, +v); e.target.nextElementSibling.textContent = v + '%'; }
    });
    pn.body.addEventListener('wheel', e => {
      const vol = e.target.closest('[data-vol]'); if (!vol) return;
      e.preventDefault();
      const id = +vol.dataset.vol, cur = st.vols.get(id) ?? 30;
      const next = Math.max(0, Math.min(100, cur + (e.deltaY < 0 ? 1 : -1) * (e.shiftKey ? 5 : 1)));
      st.vols.set(id, next); vol.value = next; vol.nextElementSibling.textContent = next + '%';
    }, { passive: false });
    pn.body.addEventListener('change', e => {
      const f = e.target.dataset?.f, v = e.target.value;
      if (f === 'pick') { st.pickId = v; st.pickName = e.target.options[e.target.selectedIndex]?.text || ''; }
      else if (f === 'scene') { st.scene = v; draw(); }
      else if (f === 'fade') st.fade = +v; else if (f === 'stop') st.stop = +v; else if (f === 'snooze') st.snooze = +v;
    });
    pn.body.addEventListener('click', async e => {
      const sg = e.target.closest('[data-seg] span'); if (sg) { const k = sg.parentElement.dataset.seg, v = sg.dataset.v; if (k === 'action') st.action = v; else if (k === 'src') { st.src = v; st.pickId = ''; st.pickName = ''; st.hits = []; const l = pickList(); if (l.length) { st.pickId = l[0][0]; st.pickName = l[0][1]; } } return draw(); }
      const zk = e.target.closest('[data-zk]'); if (zk) {
        const k = zk.dataset.zk;
        if (!k) {
          const allOn = devs.length > 0 && devs.every(d => st.devIds.has(String(d.id)));
          st.devIds.clear();
          if (!allOn) devs.forEach(d => st.devIds.add(String(d.id)));
        } else {
          const zDevs = speakersInZones([k], S.groups || [], devs, S.jb);
          const allIn = zDevs.length > 0 && zDevs.every(d => st.devIds.has(String(d.id)));
          for (const d of zDevs) { if (allIn) st.devIds.delete(String(d.id)); else st.devIds.add(String(d.id)); }
        }
        return draw();
      }
      const spkEl = e.target.closest('[data-spk]'); if (spkEl) {
        const k = String(spkEl.dataset.spk);
        if (st.devIds.has(k)) st.devIds.delete(k); else st.devIds.add(k);
        return draw();
      }
      const dy = e.target.closest('[data-day]'); if (dy) { st.once = ''; const d = dy.dataset.day; if (st.days.has(d)) st.days.delete(d); else st.days.add(d); return draw(); }
      const x = e.target.closest('[data-x]')?.dataset.x; if (!x) return;
      if (x === 'every') { st.once = ''; st.days = new Set(['0', '1', '2', '3', '4', '5', '6']); return draw(); }
      if (x === 'week') { st.once = ''; st.days = new Set(['1', '2', '3', '4', '5']); return draw(); }
      if (x === 'once') { st.once = st.once ? '' : new Date().toISOString().slice(0, 10); return draw(); }
      if (x === 'en') { st.enabled = !st.enabled; return draw(); }
      if (x === 'cancel') return pn.close();
      try {
        if (x === 'test') { await api('/schedules/' + r.id + '/run?testFadeSec=10', { method: 'POST', body: {} }); return toast('Running now (10 s test fade)'); }
        if (x === 'del') { if (e.target.dataset.sure !== '1') { e.target.dataset.sure = '1'; e.target.textContent = 'Delete “' + r.name + '”?'; return; } await api('/schedules/' + r.id, { method: 'DELETE' }); toast('Deleted'); pn.close(); return loadAll(); }
        if (x === 'save') {
          const name = pn.body.querySelector('[data-f="name"]')?.value.trim() || ''; if (!name) return msg('Give it a name.');
          const selSpks = selectedSpeakers();
          const selectedIds = selSpks.map(d => d.id);
          if (st.action === 'play') {
            if (!st.pickId) { const l = pickList(); if (l.length) { st.pickId = l[0][0]; st.pickName = l[0][1]; } }
            if (!st.pickId) return msg('Choose something to play.');
          }
          if ((st.action === 'play' || st.action === 'volumes' || st.action === 'stop') && devs.length && !selectedIds.length) return msg('Pick at least one speaker.');
          if (st.action === 'scene' && !st.scene) return msg('Choose a scene.');
          const once = st.once && st.once !== '1' ? st.once : ''; if (st.once === '1') return msg('Pick the date.');
          if (!once && !st.days.size) return msg('Pick at least one day.');
          // Compute backward-compatible zoneKey/zoneKeys only when selection matches whole zone(s)
          const matchedZones = zoneOpts.filter(([k]) => {
            const zd = speakersInZones([k], S.groups || [], devs, S.jb);
            return zd.length > 0 && zd.every(d => st.devIds.has(String(d.id)));
          }).map(([k]) => k);
          const matchedSet = new Set(speakersInZones(matchedZones, S.groups || [], devs, S.jb).map(d => String(d.id)));
          const exactZones = matchedZones.length > 0 && matchedSet.size === st.devIds.size && selSpks.length < devs.length ? matchedZones : [];
          const zk = () => exactZones.length > 1 ? { zoneKey: exactZones[0], zoneKeys: exactZones.slice() } : exactZones.length === 1 ? { zoneKey: exactZones[0] } : {};
          let payload = {};
          if (st.action === 'play') {
            payload = {
              source: st.src,
              name: st.pickName || (pickList().find(([v]) => String(v) === String(st.pickId)) || [])[1] || '',
              fadeMin: st.fade,
              fadeToOwn: true,
              snoozeMin: st.snooze,
              autoStopMin: st.stop,
              deviceIds: selectedIds,
              devices: selectedIds.map(deviceId => ({ deviceId, volume: st.vols.get(deviceId) ?? 30 }))
            };
            if (st.src === 'album') payload.ref = st.pickId; else payload.id = +st.pickId || undefined;
            Object.assign(payload, zk());
          } else if (st.action === 'scene') {
            payload = { sceneId: +st.scene };
          } else if (st.action === 'volumes') {
            payload = { deviceIds: selectedIds, devices: selectedIds.map(deviceId => ({ deviceId, volume: st.vols.get(deviceId) ?? 30 })), ...zk() };
          } else if (st.action === 'stop') {
            payload = { deviceIds: selectedIds, ...zk() };
          }
          const body = { name, time: st.time, days: once ? '' : [...st.days].sort().join(''), onceDate: once, action: st.action, payload, enabled: st.enabled };
          if (r) await api('/schedules/' + r.id, { method: 'PUT', body }); else await api('/schedules', { method: 'POST', body });
          toast('Saved'); pn.close(); return loadAll();
        }
      } catch (err) { msg(err.message); }
    });
    draw();
    if ((st.src === 'album' || st.src === 'track') && st.pickName) st.hits = [[st.pickId, st.pickName]], draw();
  }
  return { scene, schedule };
}
