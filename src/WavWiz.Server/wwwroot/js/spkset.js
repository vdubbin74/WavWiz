// WavWiz 0.3.6 K5 / K6: the Speaker Settings column of the expanded Devices view - the widest column (~1050 px at 1920), roomy sliders for volume,
// volume cap, delay, balance, bass and treble, the EQ and the output, and the speaker PROFILE row (dropdown, Save, Save as with an inline name, modified dot).
// Profiles are stored on the server (/profiles); loading one snaps the sliders and shows "Loaded <name>". Nothing here opens a window.
import { wsel } from './wwselect.js';
import { h, api, toast } from './util.js';
import { inlineDraft } from './popover.js';   // 0.7.1 t2033u
import { icon } from './icons.js';
import { isAdmin, canTune, canControl, ADMIN_HINT } from './ui.js';
import { flatEq } from './eq.js';
import { loadEqPrefs, ownEqName, loadEqLock, saveEqLock } from './eqstyle.js';
import { eqArea, eqLockBox } from './eqview.js';
import { groupPresets } from './eqsettings.js';
import { spectrumTap } from './viz.js';
import { bitPerfectCard, bpVolumeLocked, bpSkipsProcessing, bpFellBack, DIRECT_BP_NOTE, DIRECT_BP_FALLBACK_NOTE, DIRECT_BP_FALLBACK_OFF_NOTE } from './bitperfect.js';   // 0.8.0
import { capBypass } from './bplock.js';   // 0.8.3
import { setLocal, watchVol, isBusy, speaker } from './volstore.js';   // 0.8.1 HWMP-35 rest: live preview on every other bar
import { TEXT_MS, SAVED_FADE_MS, SAVED_TEXT, FAIL_TEXT, snapSpeaker, snapDiff, speakerWriter, textDebounce, fieldHold } from './spkautosave.js';
import { CHANNELS, normChannel } from './roomeq.js';   // 0.8.1 item 12 Stereo pair

/** "Center" / "Left 20" / "Right 35". Pure. */
export const balanceLabel = v => { const n = Math.round(v); return n === 0 ? 'Center' : n < 0 ? `Left ${-n}` : `Right ${n}`; };
export const dbLabel = v => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(Math.round(v * 10) / 10)} dB`;
/** The accent dot next to the profile name shows when this speaker's settings changed after the profile was loaded. Pure. */
export const profileDot = st => !!(st && st.profileId != null && st.modified);

/** DIG-amend3 R3(a): per-speaker control epoch + accepted/intent volume across sheet reentry. */
const zoneControlEpoch = new Map();
const zoneSessionVol = new Map();
const bumpZoneControlEpoch = zid => {
  const n = (zoneControlEpoch.get(zid) || 0) + 1;
  zoneControlEpoch.set(zid, n);
  return n;
};
const readZoneControlEpoch = zid => zoneControlEpoch.get(zid) || 0;
const setZoneSessionVol = (zid, v) => { zoneSessionVol.set(zid, v); };
const readZoneSessionVol = zid => zoneSessionVol.get(zid);

/** 0.8.0: label for the DLNA wake toggle. Pure. Same wording for every DLNA device. */
export function wakeLabel(z) {
  void z;
  return 'Wake DLNA device when playing';
}

/** 0.8.0: shown for every DLNA speaker (z.eiscpWake is boolean). Hidden when null/undefined. Pure enough for tests. */
export function eiscpWakeRow(z, { can = true, patch, onSaved, onError } = {}) {
  if (z?.eiscpWake == null) return null;
  const label = wakeLabel(z);
  const inp = h('input', { type: 'checkbox', role: 'switch', 'aria-label': label, disabled: !can, onchange: ev => {
    z.eiscpWake = ev.target.checked;
    const go = patch || ((body) => api(`/zones/${z.id}`, { method: 'PATCH', body }));
    const noun = z.wakeKind === 'tv' ? 'the TV' : z.wakeKind === 'speaker' ? 'the speaker' : 'the receiver';
    Promise.resolve(go({ eiscpWake: ev.target.checked })).then(() => { toast(ev.target.checked ? `Will wake ${noun} when you press Play` : `Won’t wake ${noun} automatically`); onSaved?.(); }).catch(e => { toast(e.message, true); onError?.(e); });
  } });
  inp.checked = !!z.eiscpWake; if (z.eiscpWake) inp.setAttribute('checked', ''); else inp.removeAttribute('checked');
  return h('label', { class: 'eqsw spk-wake', 'data-act': 'eiscp-wake' },
    h('span', { class: 'switch' }, inp, h('span', { 'aria-hidden': 'true' })),
    h('span', null, h('b', null, label)));
}

export function speakerSettings(S, ctl, z0, parts = {}) {
  let z = { ...z0 }; bumpZoneControlEpoch(z.id); setZoneSessionVol(z.id, z.volume); const admin = isAdmin(S), can = canControl(S), tune = canTune(S, z);
  const mayTune = () => canTune(S, z);   // DIG-amend2 R4: revalidate ownership at DSP dispatch / after awaits
  const cur = () => (z.outputs || []).find(o => o.active) || (z.outputs || []).find(o => o.deviceId === z.chosenDeviceId) || (z.outputs || [])[0] || null;
  const ro = (el, ok, hint = ADMIN_HINT) => { if (!ok) { el.disabled = true; el.title = hint; el.classList.add('ro'); el.setAttribute('aria-disabled', 'true'); } return el; };
  const root = h('section', { class: 'spkset', 'aria-label': `Speaker settings, ${z.name}`, 'data-zone-id': z.id });
  let real = null, area = null, st = { profileId: null, modified: false }, profiles = [], naming = false, gone = false;
  // 0.8.1 auto-save: every field writes as it changes; Revert restores the opening snapshot and saves it.
  let previewing = false, gen = 0, userTouched = false;
  const deep = v => (typeof structuredClone === 'function' ? structuredClone(v) : JSON.parse(JSON.stringify(v)));
  let openAt = snapSpeaker(z, cur(), null);
  const holds = fieldHold();
  let showStatus = () => {};
  let paintRevert = () => {};
  const writer = speakerWriter({
    onSaved: key => { holds.clear(key); showStatus('saved'); paintRevert(); },
    onError: () => { showStatus('error'); paintRevert(); }
  });
  const markEdit = key => { userTouched = true; if (key) holds.touch(key); paintRevert(); };
  const nowSnap = () => snapSpeaker(z, cur(), real);

  // ---- live helpers
  const slider = ({ label, min, max, step = 1, value, fmt, onInput, onChange, ok = true, hint, cls = '' }) => {
    const out = h('span', { class: 'spk-v mono' }, fmt(value));
    const r = h('input', { type: 'range', min, max, step, value, class: 'spk-range', 'aria-label': label, 'data-coarse': step === 1 ? 5 : undefined });
    r.addEventListener('input', () => { out.textContent = fmt(+r.value); onInput?.(+r.value); });
    r.addEventListener('change', () => onChange?.(+r.value));
    r.addEventListener('pointerdown', () => { r._drag = true; }); const up = () => { r._drag = false; }; r.addEventListener('pointerup', up); r.addEventListener('pointercancel', up); r.addEventListener('blur', up);
    if (!ok) ro(r, false, hint);
    const row = h('div', { class: 'spk-row ' + cls }, h('div', { class: 'spk-l' }, h('span', null, label), out), r);
    row._set = v => { if (document.activeElement !== r && !r._drag) { r.value = String(v); out.textContent = fmt(+v); } };
    row._input = r; return row;
  };
  // DIG-R3: cancelable volume debounce; DIG-amend2 R3a flush on Done; R3d track in-flight so Cancel can compensate late PATCH
  let volT = 0, volFlight = [], controlEpoch = readZoneControlEpoch(z.id);
  const sendVol = v => writer.enqueue('volume', () => Promise.resolve().then(() => ctl.act(`/zones/${z.id}`, { volume: v }, 'PATCH')));
  const putVolRaw = v => { clearTimeout(volT); volT = setTimeout(() => { volT = 0; if (gone) return; sendVol(v); }, 90); };
  putVolRaw.cancel = () => { clearTimeout(volT); volT = 0; };
  putVolRaw.flush = async () => {
    if (volT) { clearTimeout(volT); volT = 0; if (!gone) sendVol(z.volume); }
    await writer.flush();
  };
  // 0.8.1: the speaker's locked max volume is a marker on its Volume line (the zone line's style) and the slider can't pass it
  let volLocked = false;   // 0.8.1 HWMP-36: fixed 100 % bit-perfect locks the Volume bar (see paintVolLock); the max-volume marker is hidden meanwhile
  const lockedCap = () => (z.volLocked && z.volCap != null && z.volCap < 100 ? Math.max(0, Math.min(100, z.volCap)) : null);
  const putVol = v => { if (volLocked) return; const c = lockedCap(); if (c != null && v > c) { v = c; vol._input.value = String(c); vol.querySelector('.spk-v').textContent = c + '%'; } z.volume = v; markEdit('volume'); setZoneSessionVol(z.id, v); setLocal({ [z.id]: v }); putVolRaw(v); };
  const vol = slider({ label: 'Volume', min: 0, max: 100, value: Math.round(z.volume), fmt: v => v + '%', onInput: putVol, ok: can, hint: 'Your access is view-only.', cls: 'spk-vol' });
  // 0.4.4 F25: mute / unmute this speaker, right of the Volume bar (same round button as the PC card)
  const muteB = h('button', { type: 'button', class: 'mutebtn spk-mute', onclick: () => { z.muted = !z.muted; markEdit('mute'); paintMute(); const muted = z.muted; writer.enqueue('mute', () => Promise.resolve().then(() => ctl.act(`/zones/${z.id}`, { muted }, 'PATCH'))); } });
  const paintMute = () => { muteB.classList.toggle('on', !!z.muted); muteB.setAttribute('aria-pressed', String(!!z.muted)); muteB.setAttribute('aria-label', (z.muted ? 'Unmute ' : 'Mute ') + z.name); muteB.title = z.muted ? 'Unmute' : 'Mute'; muteB.replaceChildren(icon(z.muted ? 'mute' : 'volume')); muteB.dataset.icon = z.muted ? 'mute' : 'volume'; };
  paintMute(); if (!can) ro(muteB, false, 'Your access is view-only.');
  const volBar = h('div', { class: 'vbar spk-vbar' });
  const paintCap = () => { const c = volLocked ? null : lockedCap(); volBar.classList.toggle('capped', c != null); if (c != null) volBar.style.setProperty('--cap', c + '%'); else volBar.style.removeProperty('--cap'); vol._input.setAttribute('aria-valuemax', String(c ?? 100)); };
  { const line = h('div', { class: 'spk-volline' }); vol._input.replaceWith(line); volBar.append(vol._input); line.append(volBar, muteB); paintCap(); }
  // HWMP-35 rest: an external move (another surface, another device) paints this bar in place, but never while the user is dragging, while this sheet has an uncommitted volume edit, or while bit-perfect has it locked at 100 %
  watchVol(vol, () => {
    if (volLocked || holds.isHeld('volume') || isBusy(vol._input) || vol._input._drag) return;
    const live = speaker(z.id); if (!live || Math.abs((z.volume ?? 0) - live.volume) < 0.05) { if (live) vol._set(Math.round(live.volume)); return; }
    z.volume = live.volume; setZoneSessionVol(z.id, live.volume); vol._set(Math.round(live.volume));
  }, () => volLocked || holds.isHeld('volume') || isBusy(vol._input) || !!vol._input._drag);
  const capVal = () => z.volCap ?? 100;
  const capRow = slider({ label: 'Max volume', min: 0, max: 100, value: capVal(), fmt: v => v + '%', ok: admin, hint: 'Only an admin can change the max volume.',
    onChange: v => { const lock = v < 100; z.volCap = v; z.volLocked = lock; paintCap(); markEdit('volcap'); writer.enqueue('volcap', () => Promise.resolve().then(() => ctl.act(`/zones/${z.id}/volcap`, { cap: v, locked: lock }, 'PUT')).then(() => toast(lock ? `${z.name}: max volume locked at ${v}%` : `${z.name}: no max volume`))); } });
  const capTitle = () => capRow.querySelector('.spk-l span').textContent = 'Max volume';
  // 0.8.3: while bit-perfect plays at a fixed 100 % the software volume is bypassed, so Max volume can't limit anything: greyed and not editable, with one
  // line saying why. The saved cap is kept (never written here) and the control comes back the moment the bypass ends.
  const capHint = h('div', { class: 'small dim spk-caphint', 'data-act': 'spk-caphint', hidden: true });
  capRow.append(capHint);
  let capOff = false;
  function paintCapBypass(why) {
    const r = capRow._input || capRow.querySelector('input[type=range]'); if (!r) return;
    capOff = !!why; capRow.classList.toggle('spk-bypassed', capOff); capHint.hidden = !capOff; capHint.textContent = why || '';
    if (capOff) { r.disabled = true; r.setAttribute('aria-disabled', 'true'); r.dataset.bpLocked = '1'; }
    else if (r.dataset.bpLocked) { delete r.dataset.bpLocked; if (admin) { r.disabled = false; r.removeAttribute('aria-disabled'); } }
  }
  const delayRow = () => { const o = cur(); return slider({ label: 'Delay / sync offset', min: 0, max: 600, step: 1, value: Math.round(o?.latencyMs ?? 0), fmt: v => `${v >= 0 ? '+' : ''}${v} ms`, ok: !!o && tune, hint: 'Only this device’s own owner or an admin can change the delay.',
    onChange: v => { const c = cur(); if (c) { c.latencyMs = v; markEdit('delay'); const did = c.deviceId, ms = v; writer.enqueue('delay', () => api(`/outputs/${encodeURIComponent(did)}/latency`, { method: 'PUT', body: { latencyMs: ms, playerId: z.playerId, live: true, method: 'manual' } }).then(() => { if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('wavwiz:zonesdata')); })); } } }); };
  // 0.4.6 F45: fine -/+ (1 ms per tap, press-and-hold repeats, accelerating) either side of the Delay value only. The wheel fine-tune stays.
  const fineDelay = row => { const r = row._input, out = row.querySelector('.spk-v'); if (!r || !out || r.disabled) return row;
    let commitT = 0, holdT = 0, n = 0;
    let pending = false; const commit = () => { clearTimeout(commitT); pending = true; commitT = setTimeout(() => { r.dispatchEvent(new Event('change', { bubbles: true })); setTimeout(() => { pending = false; }, 1500); }, TEXT_MS); };
    let holding = false;
    row._cancelFine = () => { clearTimeout(commitT); clearTimeout(holdT); commitT = holdT = 0; holding = false; pending = false; };
    const nudge = d => { const v = Math.max(+r.min, Math.min(+r.max, Math.round(+r.value) + d)); if (v === +r.value) return; r.value = String(v); r.dispatchEvent(new Event('input', { bubbles: true })); if (!holding) commit(); };
    const stop = () => { clearTimeout(holdT); holdT = 0; if (holding) { holding = false; commit(); } };
    const mk = (d, txt, lab) => { const b = h('button', { type: 'button', class: 'spk-fine', 'data-fine': d > 0 ? 'up' : 'down', 'aria-label': lab, title: lab }, txt);
      b.addEventListener('pointerdown', ev => { if (ev.button > 0) return; ev.preventDefault(); n = 0; stop(); holding = true; clearTimeout(commitT); nudge(d); const rep = () => { n++; nudge(d); holdT = setTimeout(rep, Math.max(35, 140 - n * 8)); }; holdT = setTimeout(rep, 400); });
      for (const e of ['pointerup', 'pointerleave', 'pointercancel', 'blur']) b.addEventListener(e, stop);
      b.addEventListener('click', ev => { if (ev.detail === 0) nudge(d); });   // keyboard Enter / Space
      return b; };
    // typed entry: numeric keypad (the range is 0..600, so no minus is needed; inputmode switches to 'text' if a range ever goes below 0)
    const num = h('input', { type: 'text', class: 'spk-num mono', inputmode: +r.min < 0 ? 'text' : 'numeric', pattern: +r.min < 0 ? '-?[0-9]*' : '[0-9]*', enterkeyhint: 'done', autocomplete: 'off', 'aria-label': 'Delay in milliseconds', value: String(Math.round(+r.value)) });
    const unit = h('span', { class: 'spk-unit small dim' }, 'ms');
    let typing = false;
    const apply = () => { const t = num.value.trim().replace(',', '.'); const v = Math.round(parseFloat(t)); if (!Number.isFinite(v)) { num.value = String(Math.round(+r.value)); return; }
      const c = Math.max(+r.min, Math.min(+r.max, v)); num.value = String(c); if (c !== +r.value) { r.value = String(c); r.dispatchEvent(new Event('input', { bubbles: true })); r.dispatchEvent(new Event('change', { bubbles: true })); } };
    num.addEventListener('focus', () => { typing = true; num.select?.(); });
    num.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); apply(); num.blur(); } else if (ev.key === 'Escape') { ev.stopPropagation(); num.value = String(Math.round(+r.value)); num.blur(); } else if (ev.key === 'ArrowUp' || ev.key === 'ArrowDown') { ev.preventDefault(); nudge(ev.key === 'ArrowUp' ? 1 : -1); } });
    num.addEventListener('blur', () => { if (typing) { typing = false; apply(); } });
    row._flushFine = () => { if (typing) { typing = false; apply(); } if (commitT) { clearTimeout(commitT); commitT = 0; r.dispatchEvent(new Event('change', { bubbles: true })); pending = false; } };
    r.addEventListener('input', () => { if (document.activeElement !== num) num.value = String(Math.round(+r.value)); });
    const set0 = row._set; row._set = v => { if (holding || typing || pending) return; set0(v); if (document.activeElement !== num) num.value = String(Math.round(+r.value)); };
    out.classList.add('spk-vhide');
    out.after(mk(-1, '−', 'Delay 1 ms less'), num, unit, mk(1, '+', 'Delay 1 ms more')); row.classList.add('spk-hasfine'); row._num = num; return row; };
  let delay = fineDelay(delayRow());

  // ---- device preset (balance, bass, treble, EQ): same own-preset flow as the center EQ
  const saveEq = async () => {
    // DIG-amend2 R4: recheck mayTune at dispatch and after each await; R3e: return false on failure (keep dirty/retryable)
    // DIG-amend3 R3(b): ownership loss mid-save — revert preview (no forbidden DSP persistence); cleaned abort may close
    const r = real; if (!r || gone) return true;
    const revertPreview = async () => {
      try { if (r.out?.deviceId) await api('/dsp/revert', { method: 'POST', body: { deviceId: r.out.deviceId } }); } catch { /* */ }
      previewing = false;
    };
    if (!mayTune()) { await revertPreview(); return true; }
    const name = ownEqName(z.name), body = { name, preset: { ...r.cur, name } }, g = ++gen;
    try {
      const mine = r.presets.find(x => x.source !== 'builtin' && x.name === name); let id;
      if (mine) { await api(`/dsp/presets/${mine.id}`, { method: 'PUT', body }); id = mine.id; } else id = (await api('/dsp/presets', { method: 'POST', body })).id;
      // DIG-amend4 R3: invalidated old save (gone/gen) must not revert — newer same-output session may own preview
      if (gone || g !== gen) return false;
      if (!mayTune()) { await revertPreview(); return true; }
      await api(`/dsp/assignments/${encodeURIComponent(r.out.deviceId)}`, { method: 'PUT', body: { presetId: id, enabled: true, bypass: r.cur.bypass } });
      if (gone || g !== gen) return false;
      if (!mayTune()) { await revertPreview(); return true; }
      r.presets = await api('/dsp/presets'); if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('wavwiz:eqchanged', { detail: { deviceId: r.out.deviceId } })); refreshProfile();
      previewing = false;
      return true;
    } catch (e) { throw e; }
  };
  let previewT = 0;
  // DIG-R3c: fence preview vs discard — late preview after Cancel must revert
  const previewEq = () => { clearTimeout(previewT); previewT = setTimeout(() => {
    if (!real || gone || !mayTune()) return;
    const g = gen, did = real.out.deviceId, preset = deep(real.cur);
    previewing = true;
    api('/dsp/preview', { method: 'POST', body: { deviceId: did, preset, bypass: preset.bypass } })
      .then(() => { if (gone || g !== gen) return api('/dsp/revert', { method: 'POST', body: { deviceId: did } }); })
      .catch(() => {});
  }, 120); };
  previewEq.cancel = () => { clearTimeout(previewT); previewT = 0; };
  // 0.8.1 auto-save: the EQ drag fires a change per band step, so the save (preset PUT + assignment PUT + presets GET) waits TEXT_MS after the
  // last change and then goes through the writer (one in flight, last write wins). The 120 ms live preview above is unchanged.
  const eqSave = textDebounce(() => writer.enqueue('eq', () => saveEq().then(ok => { if (ok === false) throw new Error(FAIL_TEXT); })), TEXT_MS);
  const edit = fn => { if (!real || !tune) return; fn(real.cur); markEdit('eq'); previewEq(); eqSave.later(1); };
  const balance = slider({ label: 'Balance', min: -100, max: 100, value: 0, fmt: balanceLabel, ok: tune, hint: 'Only this device’s own owner or an admin can change the sound.', onChange: v => edit(c => { c.balance = v; }) });
  const bass = slider({ label: 'Bass', min: -12, max: 12, step: 0.5, value: 0, fmt: dbLabel, ok: tune, hint: 'Only this device’s own owner or an admin can change the sound.', onChange: v => edit(c => { c.bass = { ...c.bass, gainDb: v }; }) });
  const treble = slider({ label: 'Treble', min: -12, max: 12, step: 0.5, value: 0, fmt: dbLabel, ok: tune, hint: 'Only this device’s own owner or an admin can change the sound.', onChange: v => edit(c => { c.treble = { ...c.treble, gainDb: v }; }) });
  // 0.5.0 F109b: Trim / Auto pre-gain / Limiter moved here from the old in-place All sound settings
  const trim = slider({ label: 'Trim', min: -24, max: 6, step: 0.5, value: 0, fmt: dbLabel, ok: tune, hint: 'Only this device’s own owner or an admin can change the sound.', onChange: v => edit(c => { c.trimDb = v; }) });
  [balance, bass, treble, trim].forEach(r => r.classList.add('spk-dsp'));
  // 0.8.1 item 12 Stereo pair: Both / Left / Right - which channel of the stereo mix THIS speaker plays (that channel on all its outputs).
  // Two speakers in one zone, one Left and one Right, make a stereo pair; Trim below evens out their levels. The side belongs to the speaker
  // (PUT /zones/{id}/channel), not to an EQ preset, so picking a preset or loading a profile never changes it. Routing, not processing: it
  // stays on with Direct (not grayed). Saved right away, like the speaker's volume cap.
  let side = normChannel(z.channel);
  const chanBtns = CHANNELS.map(([id, nm]) => ro(h('button', { type: 'button', role: 'radio', 'data-chan': id, 'aria-checked': 'false', onclick: () => setSide(id) }, nm), tune, 'Only this device’s own owner or an admin can change the sound.'));
  const chanSeg = h('div', { class: 'seg spk-chanseg', role: 'radiogroup', 'aria-label': 'Channel' }, ...chanBtns);
  const chanNote = h('div', { class: 'small dim spk-channote' });
  const channel = h('div', { class: 'spk-row spk-chan', 'data-act': 'spk-channel' }, h('div', { class: 'spk-l' }, h('span', null, 'Channel'), h('span', { class: 'spk-v' }, '')), chanSeg, chanNote);
  async function setSide(id) {
    if (!tune || id === side || gone) return; const was = side; side = id; z.channel = side; markEdit('channel'); paintChannel();
    try {
      await writer.enqueue('channel', async () => {
        const r = await api(`/zones/${z.id}/channel`, { method: 'PUT', body: { channel: id } });
        side = normChannel(r?.channel ?? id); z.channel = side;
      });
    } catch (e) { side = was; z.channel = was; if (!gone) paintChannel(); }
    if (!gone) paintChannel();
  }
  function paintChannel() {
    for (const b of chanBtns) { const on = b.dataset.chan === side; b.setAttribute('aria-checked', String(on)); b.classList.toggle('on', on); }
    channel.querySelector('.spk-v').textContent = side === 'both' ? 'Full stereo' : side === 'left' ? 'Left only' : 'Right only';
    chanNote.textContent = side === 'both' ? 'Stereo pair: put two speakers in one zone and set one to Left and one to Right.'
      : `Plays only the ${side} channel. Pair it with a ${side === 'left' ? 'Right' : 'Left'} speaker in this zone; use Trim to even out their levels. Not applied while Bit-perfect is on.`;
  }
  paintChannel();
  // 0.7.3: grayed while Direct (no processing) is on
  const eqHost = h('div', { class: 'spk-eq' });
  async function loadReal() {
    const o = cur(); if (!o) { real = null; if (!gone) paintEq(); return; }
    const wantId = o.deviceId;
    try {
      const [presets, a] = await Promise.all([api('/dsp/presets'), api(`/dsp/assignments/${encodeURIComponent(wantId)}`)]);
      // DIG-amend2 R3c: late GET must not resurrect meters after hide/destroy/target change
      if (gone || !root.isConnected) return;
      const now = cur(); if (!now || now.deviceId !== wantId) return;
      const p = a && a.presetId != null ? presets.find(x => x.id === a.presetId) : null;
      const c = { ...flatEq(), ...(p ? structuredClone(p.json) : {}) }; c.bypass = !!a?.bypass;
      real = { out: now, presets, cur: c };
    } catch { if (gone || !root.isConnected) return; const now = cur(); if (!now || now.deviceId !== wantId) return; /* DIG-amend3 R3(c): stale failure must not blank newer output */ real = null; }
    if (gone || !root.isConnected) return;
    paintEq(); syncSliders(); paintPresets(); const lc = loud.querySelector('input'); if (lc) { lc.checked = !!real?.cur.loudness?.enabled; lc.disabled = !mayTune(); } const pa = preamp.querySelector('input'); if (pa) { pa.checked = !!real?.cur.autoPreamp; pa.disabled = !mayTune(); } const li = limiter.querySelector('input'); if (li) { li.checked = !!real?.cur.limiter?.enabled; li.disabled = !mayTune(); }
    paintDirect();
    if (openAt.eq == null && real) openAt.eq = deep(real.cur);
    paintRevert();
  }
  function syncSliders() { if (!real) return; balance._set(real.cur.balance || 0); bass._set(real.cur.bass?.gainDb || 0); treble._set(real.cur.treble?.gainDb || 0); trim._set(real.cur.trimDb || 0); }
  function paintEq() {
    area?.stopLive?.(); area?.destroy?.(); area = null;
    if (!real) { eqHost.replaceChildren(h('p', { class: 'small dim' }, cur() ? 'The EQ could not be read.' : 'No output yet.')); return; }
    const p = loadEqPrefs();
    area = eqArea({ style: p.style, gains: [...real.cur.graphicDb], glow: p.glow, interactive: true, locked: !tune || loadEqLock(),   // 0.8.1: Lock EQ now holds here too (it was never locked in the speaker page)
      onChange: (i, db) => { if (!tune) return; edit(c => { c.graphicDb[i] = db; }); } });
    eqHost.replaceChildren(area.el); area.startLive?.(spectrumTap);   // DIG EQ light: live meters mirror center EQ
  }

  // ---- K6 profile row
  const profSel = wsel({ class: 'spk-prof', 'aria-label': 'Profile', onchange: ev => { const v = ev.target.value; if (v) loadProfile(+v); } });
  const dot = h('i', { class: 'spk-moddot', title: 'Changed since this profile was loaded', hidden: true });
  const saveBtn = ro(h('button', { type: 'button', class: 'btn sm', 'data-act': 'prof-save', title: 'Save the current settings into this profile', onclick: () => saveProfile(st.profileId, profiles.find(p => p.id === st.profileId)?.name) }, icon('save'), ' Save'), admin, 'Only an admin can save profiles.');
  const asBtn = ro(h('button', { type: 'button', class: 'btn sm', 'data-act': 'prof-saveas', onclick: () => { naming = true; paintProfile(); } }, '＋ New…'), admin, 'Only an admin can save profiles.');   // F264: new-profile entry; name field + Create/Cancel only while naming
  const nameIn = h('input', { type: 'text', maxlength: 60, placeholder: 'Profile name', 'aria-label': 'New profile name', class: 'spk-pname', onkeydown: ev => { if (ev.key === 'Enter') doAs(); if (ev.key === 'Escape') { ev.stopPropagation(); naming = false; paintProfile(); } } });
  const doAs = async () => { const n = nameIn.value.trim(); if (!n) { nameIn.focus(); return; } await saveProfile(null, n); naming = false; paintProfile(); };
  const delBtn = ro(h('button', { type: 'button', class: 'btn sm iconsq', 'data-act': 'prof-del', 'aria-label': 'Delete this profile', title: 'Delete this profile', onclick: async () => { const p = profiles.find(x => x.id === st.profileId); if (!p) return; try { await api(`/profiles/${p.id}`, { method: 'DELETE' }); toast(`Deleted “${p.name}”`); await refreshProfile(true); } catch (e) { toast(e.message, true); } } }, icon('trash')), admin, 'Only an admin can delete profiles.');
  const profRow = h('div', { class: 'spk-profrow', title: 'Saves volume, cap, delay, balance, bass, treble, EQ, output · loads on any speaker' });   // F264: helper as tooltip (text hidden on phone)
  function paintProfile() {
    profSel.replaceChildren(h('option', { value: '' }, st.profileId == null ? 'No profile' : '—'), ...profiles.map(p => h('option', { value: p.id, selected: p.id === st.profileId }, p.name)));
    profSel.value = st.profileId == null ? '' : String(st.profileId);
    dot.hidden = !profileDot(st);
    saveBtn.disabled = !admin || st.profileId == null; if (admin) saveBtn.title = st.profileId == null ? 'Pick a profile first, or use New…' : 'Save the current settings into this profile';
    delBtn.hidden = st.profileId == null || naming;   // F264: one Save at a time
    profRow.replaceChildren(h('span', { class: 'dlbl' }, 'PROFILE'), h('span', { class: 'spk-pwrap' }, dot, profSel), naming ? null : saveBtn, naming ? [nameIn, h('button', { type: 'button', class: 'btn sm primary', 'data-act': 'prof-saveas-ok', onclick: doAs }, 'Create'), h('button', { type: 'button', class: 'btn sm', onclick: () => { naming = false; paintProfile(); } }, 'Cancel')] : asBtn, delBtn,
      h('span', { class: 'grow' }), h('span', { class: 'small dim spk-hint' }, 'Saves volume, cap, delay, balance, bass, treble, EQ, output · loads on any speaker'));
    if (naming) queueMicrotask(() => nameIn.focus());
  }
  async function refreshProfile(reload) {
    if (gone) return;
    try { if (reload || !profiles.length) profiles = await api('/profiles'); st = await api(`/profiles/for/${z.id}`); } catch { /* keep */ }
    paintProfile();
  }
  async function saveProfile(id, name) {
    try { const r = await api('/profiles', { method: 'POST', body: { id: id || undefined, name, zoneId: z.id } }); toast(`Saved “${name}”`); st = { profileId: r.id, modified: false }; profiles = await api('/profiles'); paintProfile(); }
    catch (e) { toast(e.message, true); }
  }
  async function loadProfile(id) {
    const p = profiles.find(x => x.id === id); if (!p) return;
    try { const r = await api(`/profiles/${id}/apply`, { method: 'POST', body: { zoneId: z.id } }); await ctl.refreshAll?.(); await loadReal();
      toast(`Loaded ${p.name}${r.skipped?.length ? ` (skipped: ${r.skipped.join(', ')})` : ''}`); root.classList.add('spk-loaded'); setTimeout(() => root.classList.remove('spk-loaded'), 700); await refreshProfile(); }
    catch (e) { toast(e.message, true); await refreshProfile(); }
  }

  // ---- layout
  const o0 = () => cur();
  const outHost = parts.outputPicker ? parts.outputPicker(z, { onSaved: () => { markEdit('output'); showStatus('saved'); }, onError: () => showStatus('error') }) : null;
  const tagRow = h('div', { class: 'dtagrow spk-tags' });
  // F264: the Zone row is re-made when the speaker's zone (or the zone list) changes, unless its select is in use
  const zoneHost = h('div', { class: 'spk-zonehost' }); let zoneRowEl = parts.zoneRow ? parts.zoneRow(z) : null; if (zoneRowEl) zoneHost.append(zoneRowEl);
  const paintZoneRow = () => { if (!parts.zoneRow) return; const fresh = parts.zoneRow(z); if (zoneRowEl && fresh._zsig != null && fresh._zsig === zoneRowEl._zsig) return; if (zoneRowEl?.contains(document.activeElement) && zoneRowEl.querySelector('[aria-expanded="true"]')) return; zoneRowEl = fresh; zoneHost.replaceChildren(fresh); };
  // 0.4.4 F23: status ticks patch in place - the tags / title are only touched when what they show changed
  let tagSig = null, titleSig = null;
  const paintTags = () => { const els = parts.tags ? parts.tags(z) : [], sg = els.map(e => e.outerHTML).join(''); if (sg === tagSig) return; tagSig = sg; tagRow.replaceChildren(...els); };
  const status = h('span', { class: 'spk-status' }), title = h('h3', { class: 'spk-title' });
  const extOf = zz => zz.externalState === 'standby' ? 'standby' : (zz.connected || zz.externalState === 'connected') ? 'connected' : 'offline';
  const paintTitle = () => { const st = extOf(z), sg = z.name + '|' + st; if (sg === titleSig) return; titleSig = sg; title.replaceChildren(`SPEAKER SETTINGS · ${z.name.toUpperCase()} `, h('span', { class: 'spk-state' + (st === 'connected' ? ' ok' : st === 'standby' ? ' standby' : ''), title: st === 'standby' ? 'Reachable, not accepting audio yet' : undefined }, '● ' + (st === 'connected' ? 'online' : st === 'standby' ? 'standby' : 'offline'))); };
  paintTitle(); paintTags();
  const savedEl = h('span', { class: 'spk-saved', hidden: true, role: 'status' });
  let statusT = 0;
  // 0.8.2: a delay nudge / slider drag / typed value (and the other auto-save rows) must not bump the page or steal focus.
  // Remember every ancestor's scrollTop and put it back after a paint, and put focus back without scrolling to it.
  const pinScroll = fn => {
    const nodes = [];
    for (let n = root; n; n = n.parentElement || n.parentNode) {
      if (n.nodeType !== 1 && n !== (typeof document !== 'undefined' ? document.scrollingElement : null)) continue;
      const top = n.scrollTop || 0, left = n.scrollLeft || 0;
      if (top || left || ((n.scrollHeight || 0) - (n.clientHeight || 0) > 1)) nodes.push([n, top, left]);
    }
    const se = typeof document !== 'undefined' ? document.scrollingElement : null;
    if (se && !nodes.some(x => x[0] === se)) nodes.push([se, se.scrollTop || 0, se.scrollLeft || 0]);
    const active = typeof document !== 'undefined' ? document.activeElement : null;
    try { fn(); } finally {
      for (const [n, top, left] of nodes) { if (n.scrollTop !== top) n.scrollTop = top; if (n.scrollLeft !== left) n.scrollLeft = left; }
      if (active && root.contains(active) && (typeof document === 'undefined' || document.activeElement !== active)) {
        try { active.focus({ preventScroll: true }); } catch { active.focus(); }
      }
    }
  };
  showStatus = kind => {
    pinScroll(() => {
      clearTimeout(statusT);
      if (kind === 'saved') {
        savedEl.hidden = false; savedEl.classList.remove('is-err'); savedEl.textContent = SAVED_TEXT;
        statusT = setTimeout(() => { pinScroll(() => { savedEl.hidden = true; }); }, SAVED_FADE_MS);
      } else if (kind === 'error') {
        savedEl.hidden = false; savedEl.classList.add('is-err'); savedEl.textContent = FAIL_TEXT;
      }
    });
  };
  const flushSession = async () => {
    previewEq.cancel?.();
    eqSave.flush();
    delay?._flushFine?.();
    await putVolRaw.flush?.();
    await writer.flush();
    return !writer.failed;
  };
  const closePage = async () => {
    await flushSession();
    root._teardownLive?.();
    parts.onDone?.();
  };
  const revertAll = async () => {
    if (gone || !openAt) return;
    previewEq.cancel?.(); eqSave.cancel(); putVolRaw.cancel?.(); delay?._cancelFine?.();
    await writer.flush();   // let anything already in flight land first, so Revert's writes are the last word
    // 1) output device first: switching it gives that output its own saved delay back, and the delay / EQ / bit-perfect below belong to it
    const epNow = nowSnap().endpointId;
    if (openAt.endpointId != null && epNow != null && String(epNow) !== String(openAt.endpointId)) {
      holds.touch('output');
      writer.enqueue('output', async () => {
        await api(`/zones/${z.id}/output`, { method: 'POST', body: { endpointId: +openAt.endpointId } });
        for (const o of (z.outputs || [])) o.active = String(o.endpointDbId ?? o.endpointId) === String(openAt.endpointId);
        z.chosenDeviceId = openAt.deviceId || z.chosenDeviceId;
        await loadReal();
        ctl.refreshAll?.();
      });
      await writer.flush();
      if (writer.failed) { paintRevert(); return; }
    }
    // 2) everything else that differs now (after the output is back, so delay / EQ / bit-perfect are compared on the opening output)
    const keys = snapDiff(nowSnap(), openAt);
    z.name = openAt.name; z.volume = openAt.volume; z.muted = openAt.muted; z.volCap = openAt.volCap; z.volLocked = openAt.volLocked; z.channel = openAt.channel;
    if (openAt.eiscpWake != null) z.eiscpWake = openAt.eiscpWake;
    const o = cur(); if (o) o.latencyMs = openAt.latencyMs;
    if (real && openAt.eq) real.cur = deep(openAt.eq);
    side = normChannel(openAt.channel);
    vol._set(Math.round(z.volume)); paintMute(); capRow._set(z.volCap ?? 100); paintCap(); capTitle();
    delay._set(openAt.latencyMs); paintChannel(); paintTitle();
    if (real && openAt.eq) { paintEq(); syncSliders(); paintPresets(); paintDirect(); }
    const wakeIn = wakeRow?.querySelector?.('input[type=checkbox]'); if (wakeIn && openAt.eiscpWake != null) wakeIn.checked = !!openAt.eiscpWake;
    setZoneSessionVol(z.id, z.volume); setLocal({ [z.id]: z.volume });
    const want = key => keys.includes(key);
    const did = openAt.deviceId || o?.deviceId;
    if (want('volume')) writer.enqueue('volume', () => api(`/zones/${z.id}`, { method: 'PATCH', body: { volume: openAt.volume } }));
    if (want('muted')) writer.enqueue('mute', () => api(`/zones/${z.id}`, { method: 'PATCH', body: { muted: openAt.muted } }));
    if (want('volCap') || want('volLocked')) writer.enqueue('volcap', () => Promise.resolve().then(() => ctl.act(`/zones/${z.id}/volcap`, { cap: openAt.volCap, locked: openAt.volCap < 100 }, 'PUT')));
    if (want('latencyMs') && did) writer.enqueue('delay', () => api(`/outputs/${encodeURIComponent(did)}/latency`, { method: 'PUT', body: { latencyMs: openAt.latencyMs, playerId: z.playerId, live: true, method: 'manual' } }));
    if (want('channel')) writer.enqueue('channel', () => api(`/zones/${z.id}/channel`, { method: 'PUT', body: { channel: openAt.channel } }).then(r => { side = normChannel(r?.channel ?? openAt.channel); z.channel = side; }));
    if (want('name')) writer.enqueue('name', () => api(`/zones/${z.id}`, { method: 'PATCH', body: { name: openAt.name } }));
    if (want('eq') && real && mayTune()) writer.enqueue('eq', () => saveEq().then(ok => { if (ok === false) throw new Error(FAIL_TEXT); }));
    if (want('eiscpWake') && openAt.eiscpWake != null) writer.enqueue('eiscpWake', () => api(`/zones/${z.id}`, { method: 'PATCH', body: { eiscpWake: openAt.eiscpWake } }));
    if ((want('bitPerfect') || want('bitPerfectVolume')) && did) writer.enqueue('bp', () => api(`/outputs/${encodeURIComponent(did)}/bitperfect`, { method: 'PUT', body: openAt.bitPerfectVolume ? { on: openAt.bitPerfect, volume: openAt.bitPerfectVolume } : { on: openAt.bitPerfect } }).then(() => { const out = cur(); if (out) { out.bitPerfect = openAt.bitPerfect; out.bitPerfectVolume = openAt.bitPerfectVolume; if (!openAt.bitPerfect) out.bitPerfectState = null; } paintDirect(); }));
    await writer.flush();
    if (!writer.failed) userTouched = false;
    paintRevert();
  };
  const closeBtn = h('button', { type: 'button', class: 'btn sm spk-close', 'data-act': 'spk-close', onclick: () => closePage() }, 'Close');
  const revert = h('button', { type: 'button', class: 'btn sm spk-revert', 'data-act': 'spk-revert', disabled: true, onclick: () => revertAll() }, 'Revert');
  paintRevert = () => { revert.disabled = !userTouched && !writer.failed; revert.classList.toggle('dim', revert.disabled); };
  const btns = h('div', { class: 'row spk-btns' },
    parts.calibrate ? parts.calibrate(z) : null, parts.calhelp ? parts.calhelp(z) : null,   // 0.4.5 F29: '? How calibration works'
    ro(h('button', { type: 'button', class: 'btn', onclick: async () => { try { await api(`/zones/${z.id}/test-sound`, { method: 'POST' }); toast('Playing a chime in ' + z.name); } catch (e) { toast(e.message, true); } } }, 'Test sound'), can && (z.connected || z.externalState === 'standby'), can ? (z.externalState === 'standby' ? 'Reachable, not accepting audio yet' : 'This device is offline.') : 'Your access is view-only.'),
    parts.more ? parts.more(z) : null);
  // 0.4.3 #8: "Calibration: Done · Quick · Oct 18 · +42 ms" / "Calibration: Not calibrated" for the active output
  const calLine = h('div', { class: 'small spk-cal', 'data-cal': '1' }, 'Calibration: …');
  const paintCal = async () => { const o = cur(); if (!o?.deviceId) { calLine.textContent = 'Calibration: Not calibrated'; return; }
    try { const hs = await api(`/outputs/${encodeURIComponent(o.deviceId)}/calibrations`); calLine.textContent = calText(hs); } catch { calLine.textContent = 'Calibration: unknown'; } };
  const left = h('div', { class: 'spk-left' }, vol, capRow, delay, balance, channel, bass, treble, trim);
  // 0.7.1: REFERENCE card - the zone's reference / RECOMMENDED + one-tap Use, and its flags (built by the caller, refrec.js)
  const refCard = parts.refCard ? parts.refCard(z) : null;
  const refHost = refCard ? h('div', { class: 'spk-ref', 'data-act': 'spk-reference' }, h('div', { class: 'dlbl' }, 'REFERENCE'), refCard) : null;
  // ---- 0.4.2: EQ on/off, Reset, PRESETS row (8 built-ins, then "My presets"), Save as preset, loudness
  const eqOn = h('button', { type: 'button', class: 'onpill spk-eqon', role: 'switch', 'data-act': 'eq-on', 'aria-label': 'EQ on or off', onclick: () => { if (!real || !tune) return; edit(c => { c.bypass = !c.bypass; }); paintEqCtl(); } }, h('span', { class: 'op-off' }, 'OFF'), h('span', { class: 'op-on' }, 'ON'));
  ro(eqOn, tune, 'Only this device’s own owner or an admin can change the sound.');
  const resetBtn = ro(h('button', { type: 'button', class: 'btn sm', 'data-act': 'eq-reset', title: 'Back to flat', onclick: () => { if (!real) return; edit(c => { c.graphicDb = new Array(10).fill(0); c.bass = { ...c.bass, gainDb: 0 }; c.treble = { ...c.treble, gainDb: 0 }; c.balance = 0; c.trimDb = 0; }); paintEq(); syncSliders(); paintPresets(); } }, 'Reset'), tune, 'Only this device’s own owner or an admin can change the sound.');
  const saveAsBtn = ro(h('button', { type: 'button', class: 'btn sm', 'data-act': 'preset-saveas', onclick: ev => { if (!real) return; const at = ev.currentTarget.closest('.spk-presets'); inlineDraft(at.parentNode, { before: at.nextSibling, cls: 'spk-predraft', label: 'Preset name', placeholder: 'Preset name', ok: 'Save', hint: 'Enter to save · Esc to cancel', opener: ev.currentTarget, save: async v => { const body = { name: v, preset: { ...real.cur, name: v } }; await api('/dsp/presets', { method: 'POST', body }); real.presets = await api('/dsp/presets'); toast(`Saved preset “${v}”`); paintPresets(); } }); } }, 'Save as preset'), admin || tune, 'Only this device’s own owner or an admin can save presets.');   // 0.7.1 t2033u: the preset name is typed under the preset row (no pop-up)
  // 0.8.1: Lock EQ in the speaker settings too, the same one lock as the EQ dialog, Now Playing, the phone Sound sheet and Settings. It holds
  // the 10 bands and Bass / Treble / Trim against the mouse wheel, dragging, clicks and keys; presets, Reset and EQ on/off stay deliberate buttons.
  const lockBox = eqLockBox(loadEqLock(), v => saveEqLock(v));
  const paintLock = () => { const v = loadEqLock(); lockBox.set(v); area?.setLocked(!tune || v); [bass, treble, trim].forEach(e => e.classList.toggle('eqlocked', v)); };
  const eqCtl = h('span', { class: 'spk-eqctl' }, tune ? lockBox.el : null, eqOn);
  const paintEqCtl = () => { const on = real ? !real.cur.bypass : false; eqOn.classList.toggle('on', on); eqOn.setAttribute('aria-checked', String(on)); };
  // 0.4.4 F20: one themed dropdown "Preset: <name> ▾" (8 built-ins, then My presets; Custom when the bands match none), Reset + Save as preset beside it
  const presetSel = ro(wsel({ class: 'eqall-preset spk-presel', 'aria-label': 'Preset', 'data-act': 'preset', onchange: ev => { if (!tune || !real) return; const p = real.presets.find(x => String(x.id) === ev.target.value); if (!p) return; edit(c => { const j = structuredClone(p.json); Object.assign(c, j, { bypass: c.bypass, direct: !!c.direct, name: c.name }); }); paintEq(); syncSliders(); paintPresets(); } }), tune, 'Only this device’s own owner or an admin can change the sound.');
  const presetRow = h('div', { class: 'spk-presets', 'aria-label': 'Presets' }, h('label', { class: 'dlbl spk-prelbl' }, 'Preset:'), presetSel, resetBtn, saveAsBtn);
  function paintPresets() {
    paintEqCtl(); if (!real) { presetSel.replaceChildren(h('option', { value: '' }, '—')); presetSel.disabled = true; return; }
    presetSel.disabled = !tune;
    const groups = groupPresets(real.presets), act = activePreset(groups.flatMap(g => g.items), real.cur);   // 0.4.3 #4: exactly one is current (or Custom)
    const opt = p => h('option', { value: String(p.id), selected: p.name === act }, p.name);
    presetSel.replaceChildren(h('option', { value: '', selected: act == null, disabled: true }, 'Custom'), ...groups.flatMap(g => g.label ? [h('optgroup', { label: g.label }, ...g.items.map(opt))] : g.items.map(opt)));
  }
  const eqToggle = (cls, act, lbl, hint, set) => h('label', { class: 'eqsw spk-loud ' + cls },
    h('span', { class: 'switch' }, h('input', { type: 'checkbox', role: 'switch', 'data-act': act, 'aria-label': lbl, onchange: ev => edit(c => set(c, ev.target.checked)) }), h('span', { 'aria-hidden': 'true' })),
    h('span', null, h('b', null, lbl), h('span', { class: 'small dim' }, hint)));
  const loud = eqToggle('', 'loudness', 'Loudness', 'More bass and treble at low volume', (c, v) => { c.loudness = { ...c.loudness, enabled: v }; });
  const preamp = eqToggle('spk-preamp', 'autopreamp', 'Auto pre-gain', 'Prevents clipping when boosting.', (c, v) => { c.autoPreamp = v; });
  const limiter = eqToggle('spk-limiter', 'limiter', 'Limiter', 'Protects the speaker.', (c, v) => { c.limiter = { ...c.limiter, enabled: v }; });
  const extraSw = h('div', { class: 'spk-sw' }, loud, preamp, limiter);
  // ---- 0.7.3 DIRECT (NO PROCESSING): one switch per speaker, saved in the speaker's own preset (direct: true). Turns off EQ, Bass / Treble, Balance,
  // Trim, Loudness, pre-gain, the limiter's turning-down and the browser clip guard; the settings stay and come back. Volume, Max volume and Delay stay.
  const eqHead = h('div', { class: 'dlbl spk-eqh' }, h('span', null, 'EQUALIZER'), eqCtl);
  const dspBits = [eqHead, presetRow, eqHost, extraSw];
  dspBits.forEach(e => e.classList.add('spk-dsp'));
  const directOn = h('button', { type: 'button', class: 'onpill spk-directon', role: 'switch', 'data-act': 'direct', 'aria-label': 'Direct (no processing) on or off', onclick: () => { if (!real || !tune) return; edit(c => { c.direct = !c.direct; }); paintDirect(); } }, h('span', { class: 'op-off' }, 'OFF'), h('span', { class: 'op-on' }, 'ON'));
  ro(directOn, tune, 'Only this device’s own owner or an admin can change the sound.');
  const directSub = h('div', { class: 'spk-direct-sub' }), directChips = h('div', { class: 'spk-direct-chips' }), directBpNote = h('div', { class: 'small spk-direct-bpnote' });
  const directCard = h('div', { class: 'spk-direct', 'data-act': 'spk-direct' }, h('div', { class: 'spk-direct-h' }, h('span', { class: 'dlbl' }, 'DIRECT (NO PROCESSING)'), directOn), directSub, directChips, directBpNote);
  const bpCard = bitPerfectCard({ cur, tune: mayTune, onChange: () => { paintDirect(); parts.onBitPerfect?.(z); markEdit('bitPerfect'); showStatus('saved'); }, onError: () => showStatus('error') });   // 0.8.0 per-output bit-perfect
  const directNote = h('div', { class: 'small dim spk-direct-note' }, 'EQ, Bass / Treble, Balance, Trim, Loudness, Auto pre-gain and Limiter are off while Direct is on. Your settings are kept.');
  const volNote = h('div', { class: 'small spk-direct-vol' });
  // 0.8.1 HWMP-36: lock / unlock the Volume bar for fixed 100 % bit-perfect. z.volume (the saved level) is never touched, so unlocking puts it back.
  function paintVolLock(on) {
    const o = cur(); paintCapBypass(on ? capBypass({ outputs: [{ ...o, active: true }] }) : null);   // 0.8.3
    const r = vol._input; if (!r) return;
    if (on) { volLocked = true; r.value = '100'; vol.querySelector('.spk-v').textContent = '100%'; r.disabled = true; r.setAttribute('aria-disabled', 'true'); r.dataset.bpLocked = '1'; r.title = 'Bit-perfect, fixed 100 %: use your amplifier’s volume.'; volBar.classList.add('bp-locked'); paintCap(); }
    else if (volLocked) { volLocked = false; r.value = String(Math.round(z.volume)); vol.querySelector('.spk-v').textContent = Math.round(z.volume) + '%'; delete r.dataset.bpLocked; r.title = ''; volBar.classList.remove('bp-locked'); paintCap(); if (can) { r.disabled = false; r.removeAttribute('aria-disabled'); } }
  }
  function paintDirect() { pinScroll(() => {
    bpCard._paint(); const bp = bpSkipsProcessing(cur()), fell = bpFellBack(cur()); root.classList.toggle('spk-bp-on', bp);   // 0.8.0: bit-perfect bypasses the processing like Direct (0.8.2: only while it is not known to have fallen back to the shared path)
    const dOn = !!real?.cur?.direct, on = dOn || bp;
    directOn.classList.toggle('on', dOn); directOn.setAttribute('aria-checked', String(dOn));
    root.classList.toggle('spk-direct-on', dOn);
    // 0.8.2: Direct and Bit-perfect can no longer look like two live switches. While Bit-perfect skips the processing the Direct card is grayed and its switch locked (the saved
    // value is kept and shown as it is); when Bit-perfect fell back to the shared path, Direct is live again and the card says it is the one that applies.
    const lockD = bp; directCard.classList.toggle('bp-gray', lockD); directCard.classList.toggle('bp-fallback', fell);
    if (tune) { directOn.disabled = lockD; directOn.classList.toggle('ro', lockD); if (lockD) directOn.setAttribute('aria-disabled', 'true'); else directOn.removeAttribute('aria-disabled'); directOn.title = lockD ? DIRECT_BP_NOTE : ''; }
    directSub.hidden = lockD;   // the grayed card says one thing: Bit-perfect already skips all processing
    directBpNote.textContent = lockD ? DIRECT_BP_NOTE : fell ? (dOn ? DIRECT_BP_FALLBACK_NOTE : DIRECT_BP_FALLBACK_OFF_NOTE) : ''; directBpNote.hidden = !directBpNote.textContent;
    [balance, bass, treble, trim, ...dspBits].forEach(e => { e.inert = on; });
    directSub.textContent = dOn ? 'All sound processing is off for this speaker: EQ, Bass / Treble, Balance, Trim, Loudness, pre-gain and the limiter. Your settings are kept and come back when you turn this off.'
      : 'Turn off all sound processing (EQ, Bass / Treble, Balance, Trim, Loudness, pre-gain, limiter) and play the music as decoded.';
    directChips.replaceChildren(...(dOn && !lockD ? directChipList(z) : [])   // 0.8.2: no stale shared-mode chips (resampled / Windows shared mode / volume scaled) while Bit-perfect plays the device untouched
      .map(([k, t, tip]) => h('span', { class: 'spk-chip ' + k, title: tip || '' }, t)));
    paintVolLock(bpVolumeLocked(cur()));   // 0.8.1 HWMP-36: fixed 100 % bit-perfect - the Volume bar shows 100 % and is locked; the saved level is kept
    const v = Math.round(z.volume ?? 100); volNote.hidden = !on || (!bp && v >= 100);   // 0.8.2: the hint follows the REAL state: locked at 100 % (DAC without volume control, or the Fixed choice) vs the DAC's own control
    volNote.textContent = bp ? (bpVolumeLocked(cur()) ? 'Bit-perfect: fixed at 100 %, use your amplifier’s volume.' : 'Bit-perfect: Volume moves the DAC’s own control.') : 'Volume still works. Below 100% the samples are scaled.';
  }); }
  const right = h('div', { class: 'spk-right' }, directNote, eqHead, presetRow, eqHost, extraSw, h('div', { class: 'dlbl' }, 'OUTPUT DEVICE'), outHost?.el || h('p', { class: 'small dim' }, 'No output yet.'), calLine, btns, parts.extra ? parts.extra(z) : null);
  const wakeRow = eiscpWakeRow(z, { can, onSaved: () => { markEdit('eiscpWake'); showStatus('saved'); }, onError: () => showStatus('error') });
  root.append(h('div', { class: 'spk-head' }, title, parts.onRename ? ro(h('button', { type: 'button', class: 'btn sm spk-rename', 'data-act': 'spk-rename', onclick: ev => parts.onRename(z, ev.currentTarget) }, 'Rename'), admin, 'Only an administrator can rename a device.') : null, status, savedEl, h('span', { class: 'grow' }), revert, closeBtn), tagRow, zoneHost, profRow, refHost, wakeRow,   // 0.7.3 t2231u: tags sit under the name (were alone under the Zone row)
     h('div', { class: 'spk-body' }, directCard, bpCard, left, right));
  vol.append(volNote);
  vol._input?.addEventListener('input', () => queueMicrotask(paintDirect)); capRow._input?.addEventListener('change', () => queueMicrotask(paintDirect));   // 0.7.3: the volume chip follows the sliders
  capTitle();
  root.addEventListener('keydown', ev => { if (ev.key === 'Escape' && !ev.target.closest('input[type=text],select')) { ev.stopPropagation(); ev.preventDefault(); closePage(); } });
  // live values are patched in place - an open slider is never rebuilt
  root._patch = nz => { pinScroll(() => {
    const keep = {};
    if (holds.isHeld('volume') || isBusy(vol._input) || vol._input?._drag) keep.volume = z.volume;
    if (holds.isHeld('mute')) keep.muted = z.muted;
    if (holds.isHeld('volcap') || capRow._input?._drag) { keep.volCap = z.volCap; keep.volLocked = z.volLocked; }
    if (holds.isHeld('channel')) keep.channel = z.channel;
    if (holds.isHeld('eiscpWake')) keep.eiscpWake = z.eiscpWake;
    z = { ...z, ...nz, ...keep };
    paintTitle(); paintTags(); paintZoneRow();
    if (nz && nz.channel !== undefined && !holds.isHeld('channel')) { side = normChannel(z.channel); paintChannel(); }
    if (!holds.isHeld('volume') && !isBusy(vol._input) && !vol._input?._drag) vol._set(Math.round(z.volume));
    if (!holds.isHeld('mute')) paintMute();
    if (!holds.isHeld('volcap') && !capRow._input?._drag) { capRow._set(capVal()); capTitle(); }
    const o = cur();
    const delayBusy = holds.isHeld('delay') || delay._input?._drag || document.activeElement === delay._input || document.activeElement === delay._num;
    if (o && delay._input && !delayBusy) delay._set(Math.round(o.latencyMs ?? 0));
    outHost?.patch?.(nz); paintDirect();
    if (real && o && real.out.deviceId !== o.deviceId && !holds.isHeld('eq') && !holds.isHeld('output')) { loadReal(); paintCal(); }
  }); };
  // 0.8.1 auto-save: flush pending writes on close; Revert restores the opening snapshot and saves it.
  root._flushSession = flushSession;
  root._commitSession = flushSession;
  root._revertSession = revertAll;
  root._teardownLive = () => { area?.stopLive?.(); area?.destroy?.(); area = null; };
  root._resumeLive = () => { if (!gone && real && !area) paintEq(); root._syncEqStyle?.(); };
  root._destroy = () => {
    // a pane rebuild / close must not drop a write still waiting: flush first, mark gone once the writes have landed (saveEq stops on gone)
    root._teardownLive();
    void flushSession().finally(() => { gone = true; clearTimeout(statusT); putVolRaw.cancel?.(); previewEq.cancel?.(); eqSave.cancel(); delay?._cancelFine?.(); });
  };
  if (typeof window !== 'undefined') { const onLock = () => { if (gone || !root.isConnected) return window.removeEventListener('wavwiz:eqlock', onLock); paintLock(); }; window.addEventListener('wavwiz:eqlock', onLock); }
  // 0.8.3 (Trevor: Speaker settings EQ only showed the chosen EQ style while the main screen showed the EQ). Rebuild the EQ in the saved style on every
  // style change (same page, or another window via 'storage'), and when the page / speaker sheet comes back into view.
  if (typeof window !== 'undefined') {
    let spkStyle = loadEqPrefs().style;
    const onSpkStyle = () => { if (gone || !root.isConnected) { window.removeEventListener('wavwiz:eqstyle', onSpkStyle); window.removeEventListener('storage', onSpkStyle); return; } const s2 = loadEqPrefs().style; if (s2 === spkStyle && area) return; spkStyle = s2; if (real) paintEq(); };
    window.addEventListener('wavwiz:eqstyle', onSpkStyle); window.addEventListener('storage', onSpkStyle);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) onSpkStyle(); });
    root._syncEqStyle = onSpkStyle;
  }
  paintLock();
  if (typeof window !== 'undefined') window.addEventListener('wavwiz:eqchanged', e => { if (!gone && e.detail?.deviceId === real?.out?.deviceId && !root.contains(document.activeElement) && !holds.isHeld('eq')) loadReal(); });
  paintProfile(); refreshProfile(true); loadReal(); paintCal(); void o0;
  return root;
}

/** 0.7.3 Direct (no processing): the honest status chips [kind, text, tooltip] for a speaker. Never claims bit-perfect (that is 0.8.0). Pure. */
export function directChipList(z) {
  const v = Math.round(z?.volume ?? 100), cap = Math.round(z?.volCap ?? 100);
  return [
    ['ok', '✓ No EQ, tone, balance, trim or limiter'],
    v < 100 || cap < 100 ? ['warn', `⚠ Volume ${v}%${cap < 100 ? ` (Max volume ${cap}%)` : ''} - below 100% the samples are scaled`, 'WavWiz scales the samples for the volume; at 100% they pass unchanged']
      : ['ok', '✓ Volume 100% - samples not scaled'],
    ['warn', '⚠ Music is resampled to 48 kHz (96 kHz with Studio Max)', 'The house stream runs at one rate so every speaker stays in sync'],
    ['warn', '⚠ Windows shared mode / browser mixer', 'Windows (or the browser) mixes the sound and may apply its own effects'],
  ];
}

/** 0.4.3 #4: the ONE preset chip to light for the current EQ: the preset it was loaded from (cur.name) if the curve still matches it, else the first preset with the
 * same curve; null when the settings match no preset (custom, unsaved). Pure, unit-tested. */
export function activePreset(list, cur) {
  const k = a => JSON.stringify((a || []).map(Number)), mine = k(cur?.graphicDb);
  const same = (list || []).filter(p => k(p.json?.graphicDb) === mine);
  return (same.find(p => p.name === cur?.name) || same[0])?.name ?? null;
}

/** 0.4.3 #8: the calibration status line from the output's calibration history (newest first). Pure, unit-tested. */
export function calText(hist, fmtDate = d => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })) {
  const c = (hist || []).find(x => x.current); if (!c) return 'Calibration: Not calibrated';
  const d = new Date(c.measuredAt), off = Math.round(c.latencyMs || 0), how = c.method === 'manual' ? 'Set by hand' : c.method === 'ear' ? 'Done by ear' : 'Done';
  const mode = c.notes === 'quick' ? 'Quick' : c.notes === 'thorough' ? 'Thorough' : null;
  return ['Calibration: ' + how, mode, isNaN(d) ? null : fmtDate(d), `${off >= 0 ? '+' : ''}${off} ms`].filter(Boolean).join(' · ');
}
