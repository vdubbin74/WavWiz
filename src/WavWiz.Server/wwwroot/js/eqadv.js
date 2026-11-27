// 0.8.0 batch 6: the Sound / EQ "Advanced" card - parametric EQ (16 bands), Room correction (REW / Equalizer APO import), FIR filter
// (WAV / text impulse import) and the Loudness curve. Same preset as the rest of the Sound editor; every change previews live.
import { h, api, toast } from './util.js';
import { PEQ_TYPES, PEQ_MAX, PASS_TYPES, normBand, LOUD_CURVES } from './roomeq.js';
import { fmtDb } from './eqstyle.js';

export const TYPE_NAMES = { peak: 'Peak', lowshelf: 'Low shelf', highshelf: 'High shelf', lowpass: 'Low pass', highpass: 'High pass', notch: 'Notch' };
export const TYPE_SHORT = { peak: 'PK', lowshelf: 'LS', highshelf: 'HS', lowpass: 'LP', highpass: 'HP', notch: 'NO' };
export const CURVE_NAMES = { classic: 'Classic', equal: 'Equal-loudness', gentle: 'Gentle' };
export const CURVE_HINTS = { classic: 'Bass and treble lift, as before', equal: 'Follows how hearing changes with level (ISO 226)', gentle: 'About half of Classic' };
/** Pure: the band types without a gain (low pass, high pass, notch). */
export const gainUsed = type => !PASS_TYPES.includes(type);
/** Pure: "1.2 kHz" / "63.5 Hz". */
export const fmtHz = hz => (hz >= 1000 ? `${+(hz / 1000).toFixed(hz >= 10000 ? 1 : 2)} kHz` : `${+(+hz).toFixed(hz < 100 ? 1 : 0)} Hz`);
/** Pure: one band as a short line, "PK 63.5 Hz −8.0 dB Q 5". */
export const bandText = b => [TYPE_SHORT[b.type] || 'PK', fmtHz(b.hz), gainUsed(b.type) ? `${fmtDb(b.gainDb).replace('-', '−')} dB` : null, `Q ${+(+b.q).toFixed(2)}`].filter(Boolean).join(' ');
/** Pure: a new band placed where none is yet (1 kHz, then octaves around it). */
export function newBand(bands) {
  const used = (bands || []).map(b => b.hz);
  const hz = [1000, 2000, 500, 4000, 250, 8000, 125, 63, 16000].find(f => !used.some(u => Math.abs(Math.log2(u / f)) < 0.4)) ?? 1000;
  return { on: true, type: 'peak', hz, gainDb: 0, q: 1 };
}
/** Pure: what the FIR section says about the loaded filter (fir = the preset's fir, info = /dsp/response fir). */
export function firText(fir, info) {
  if (!fir || !fir.hash) return null;
  if (info && info.missing) return { bad: true, text: 'This FIR file is not on this server any more (or it is damaged). Import it again.' };
  if (!info) return { bad: false, text: '' };
  const ch = info.channels === 2 ? 'stereo' : 'mono';
  return { bad: false, text: `${info.taps.toLocaleString('en-US')} taps · ${+(info.rate / 1000).toFixed(1)} kHz · ${ch}`, delay: `Adds ${info.latencyMs} ms - other speakers are held back so they stay in sync.` };
}
/** Pure: the room correction summary. */
export const roomText = room => (room && room.bands && room.bands.length ? `${room.bands.length} filter${room.bands.length === 1 ? '' : 's'} · preamp ${fmtDb(room.preampDb || 0).replace('-', '−')} dB${room.source ? ' · ' + room.source : ''}` : '');

const OPEN_KEY = 'wavwiz.eqadv.open';
const loadOpen = () => { try { return JSON.parse(localStorage.getItem(OPEN_KEY) || '{}') || {}; } catch { return {}; } };
const saveOpen = (k, v) => { try { localStorage.setItem(OPEN_KEY, JSON.stringify({ ...loadOpen(), [k]: v })); } catch { /* private mode */ } };

/** The card. get() returns the preset being edited (mutated in place), changed() previews it. Returns { el, paint, setInfo }. */
export function eqAdvanced({ get, changed }) {
  let firInfo = null;
  const el = h('div', { class: 'card eqadv' });
  const section = (key, title, sub, ...kids) => {
    const d = h('details', { class: 'eqadv-sec', 'data-sec': key, open: !!loadOpen()[key], ontoggle: ev => saveOpen(key, ev.target.open) },
      h('summary', null, h('b', null, title), sub ? h('span', { class: 'small dim eqadv-sum' }, sub) : null), h('div', { class: 'eqadv-body' }, ...kids));
    return d;
  };
  const sw = (lbl, checked, set) => h('label', { class: 'eqadv-sw' }, h('span', { class: 'switch' }, h('input', { type: 'checkbox', role: 'switch', checked, 'aria-label': lbl, onchange: ev => { set(ev.target.checked); changed(); paint(); } }), h('span', { 'aria-hidden': 'true' })), h('b', null, lbl));
  const num = (lbl, value, min, max, step, set, disabled) => h('label', { class: 'eqadv-num' }, h('span', { class: 'small dim' }, lbl),
    h('input', { type: 'number', inputmode: 'decimal', min, max, step, value, disabled, 'aria-label': lbl, onchange: ev => { const v = parseFloat(String(ev.target.value).replace(',', '.')); if (!isFinite(v)) { ev.target.value = value; return; } set(v); changed(); paint(); } }));
  const pickFile = (accept, onFile) => { const i = h('input', { type: 'file', accept, hidden: true, onchange: () => { const f = i.files && i.files[0]; i.remove(); if (f) onFile(f); } }); document.body.append(i); i.click(); };

  function peqSec(cur) {
    const bands = cur.peq;
    const rows = bands.map((b, i) => {
      const set = patch => { bands[i] = normBand({ ...bands[i], ...patch }); };
      const type = h('select', { 'aria-label': `Band ${i + 1} type`, onchange: ev => { set({ type: ev.target.value }); changed(); paint(); } }, ...PEQ_TYPES.map(t => h('option', { value: t, selected: t === b.type }, TYPE_NAMES[t])));
      return h('div', { class: 'eqpeq-row' + (b.on ? '' : ' off'), 'data-band': i },
        h('span', { class: 'eqpeq-n mono' }, h('span', { class: 'eqpeq-word' }, 'Band '), String(i + 1)),
        h('span', { class: 'switch sm' }, h('input', { type: 'checkbox', role: 'switch', checked: b.on, 'aria-label': `Band ${i + 1} on`, onchange: ev => { set({ on: ev.target.checked }); changed(); paint(); } }), h('span', { 'aria-hidden': 'true' })),
        h('span', { class: 'eqpeq-type' }, type),
        h('span', { class: 'eqpeq-nums' }, num('Hz', b.hz, 10, 22000, 1, v => set({ hz: v })),
          num('Gain dB', b.gainDb, -24, 12, 0.5, v => set({ gainDb: v }), !gainUsed(b.type)),
          num('Q', b.q, 0.1, 40, 0.01, v => set({ q: v }))),
        h('button', { class: 'btn sm eqpeq-x', type: 'button', 'aria-label': `Remove band ${i + 1}`, title: 'Remove', onclick: () => { bands.splice(i, 1); changed(); paint(); } }, '×'));
    });
    const add = h('button', { class: 'btn sm', type: 'button', disabled: bands.length >= PEQ_MAX, onclick: () => { bands.push(newBand(bands)); changed(); paint(); } }, '+ Add band');
    return section('peq', 'Parametric EQ', bands.length ? `${bands.filter(b => b.on).length} of ${bands.length} band${bands.length === 1 ? '' : 's'} on` : 'Off',
      h('p', { class: 'small dim' }, 'Up to 16 bands on top of the 10-band EQ: peak, shelves, low / high pass and notch.'),
      rows.length ? h('div', { class: 'eqpeq' }, h('div', { class: 'eqpeq-head small dim', 'aria-hidden': 'true' }, h('span'), h('span'), h('span', null, 'Type'), h('span', null, 'Hz'), h('span', null, 'Gain dB'), h('span', null, 'Q'), h('span')), ...rows) : null,
      h('div', { class: 'row eqadv-actions' }, add, h('span', { class: 'small dim' }, `${bands.length} / ${PEQ_MAX}`)));
  }

  function roomSec(cur) {
    const room = cur.room, has = room.bands && room.bands.length;
    const imp = () => pickFile('.txt,.cfg,text/plain', async f => {
      if (f.size > 200000) return toast('That file is too large for a filter list.', true);
      try {
        const r = await api('/dsp/import/rew', { method: 'POST', body: { text: await f.text(), name: f.name.replace(/\.[^.]+$/, '') } });
        if (!r.ok) return toast(r.error || 'No filters found in that file.', true);
        cur.room = { ...r.room, enabled: true }; roomNotes = r.notes || []; changed(); paint();
        toast(`Room correction: ${r.room.bands.length} filters imported`);
      } catch (e) { toast(e.message, true); }
    });
    if (!has) return section('room', 'Room correction', 'None', h('p', { class: 'small dim' }, 'Import the filter file REW (Export filter settings as text) or Equalizer APO makes for this speaker. It runs before the EQ and has its own switch.'),
      h('div', { class: 'row eqadv-actions' }, h('button', { class: 'btn sm', type: 'button', onclick: imp }, 'Import filter file…')));
    return section('room', 'Room correction', room.enabled ? 'On' : 'Off',
      h('div', { class: 'eqadv-file' }, sw('Use room correction', room.enabled, v => { room.enabled = v; }),
        h('div', { class: 'eqadv-name' }, h('b', null, room.name || 'Room correction'), h('span', { class: 'small dim' }, roomText(room)))),
      h('div', { class: 'eqroom-bands' + (room.enabled ? '' : ' off') }, ...room.bands.map(b => h('span', { class: 'eqroom-b mono' + (b.on ? '' : ' off') }, bandText(b)))),
      roomNotes.length ? h('ul', { class: 'small dim eqadv-notes' }, ...roomNotes.slice(0, 4).map(n => h('li', null, n))) : null,
      h('div', { class: 'row eqadv-actions' }, h('button', { class: 'btn sm', type: 'button', onclick: imp }, 'Replace…'), h('button', { class: 'btn sm', type: 'button', onclick: () => { cur.room = { enabled: false, bands: [], preampDb: 0 }; roomNotes = []; changed(); paint(); } }, 'Remove')));
  }
  let roomNotes = [];

  function firSec(cur) {
    const fir = cur.fir, t = firText(fir, firInfo);
    const imp = () => pickFile('.wav,.txt,.csv,audio/wav,text/plain', async f => {
      if (f.size > 8000000) return toast('That file is too large (8 MB at most).', true);
      try {
        const r = await api(`/dsp/import/fir?name=${encodeURIComponent(f.name)}`, { method: 'POST', raw: await f.arrayBuffer() });
        cur.fir = { ...r.fir, enabled: true }; firInfo = null; changed(); paint();
        toast(r.trimmedFrom ? `FIR imported (silent tail trimmed from ${r.trimmedFrom.toLocaleString('en-US')} taps)` : 'FIR imported');
      } catch (e) { toast(e.message, true); }
    });
    if (!t) return section('fir', 'FIR filter', 'None', h('p', { class: 'small dim' }, 'Import an impulse response (.wav or text, up to 16,384 taps) made for this speaker, for example by REW or rePhase. It runs after the EQ.'),
      h('div', { class: 'row eqadv-actions' }, h('button', { class: 'btn sm', type: 'button', onclick: imp }, 'Import FIR file…')));
    return section('fir', 'FIR filter', t.bad ? 'Missing' : fir.enabled ? 'On' : 'Off',
      h('div', { class: 'eqadv-file' }, sw('Use FIR filter', fir.enabled && !t.bad, v => { fir.enabled = v; }),
        h('div', { class: 'eqadv-name' }, h('b', null, fir.name || 'FIR filter'), h('span', { class: 'small ' + (t.bad ? 'eqadv-bad' : 'dim') }, t.text || 'Reading…'))),
      t.delay && fir.enabled ? h('p', { class: 'small dim' }, t.delay) : null,
      h('div', { class: 'row eqadv-actions' }, h('button', { class: 'btn sm', type: 'button', onclick: imp }, t.bad ? 'Import again…' : 'Replace…'), h('button', { class: 'btn sm', type: 'button', onclick: () => { cur.fir = { enabled: false }; firInfo = null; changed(); paint(); } }, 'Remove')));
  }

  function loudSec(cur) {
    const l = cur.loudness, curve = LOUD_CURVES.includes(l.curve) ? l.curve : 'classic', amt = l.amount ?? 100;
    const out = h('b', { class: 'mono' }, amt + '%');
    return section('loud', 'Loudness curve', `${CURVE_NAMES[curve]}${l.enabled ? '' : ' · Loudness is off'}`,
      h('div', { class: 'eqloud' + (l.enabled ? '' : ' off') },
        h('label', { class: 'eqadv-num' }, h('span', { class: 'small dim' }, 'Curve'), h('select', { 'aria-label': 'Loudness curve', onchange: ev => { cur.loudness = { ...cur.loudness, curve: ev.target.value }; changed(); paint(); } }, ...LOUD_CURVES.map(c => h('option', { value: c, selected: c === curve }, CURVE_NAMES[c])))),
        h('label', { class: 'eqloud-amt' }, h('span', { class: 'row' }, h('span', { class: 'small dim grow' }, 'Amount'), out), h('input', { type: 'range', min: 25, max: 150, step: 5, value: amt, 'aria-label': 'Loudness amount', oninput: ev => { out.textContent = ev.target.value + '%'; cur.loudness = { ...cur.loudness, amount: +ev.target.value }; changed(); } }))),
      h('p', { class: 'small dim' }, CURVE_HINTS[curve] + (l.enabled ? '.' : '. Switch Loudness on above to hear it.')));
  }

  function paint() {
    const cur = get();
    cur.peq = Array.isArray(cur.peq) ? cur.peq : []; cur.room = cur.room || { enabled: false, bands: [], preampDb: 0 }; cur.room.bands = cur.room.bands || []; cur.fir = cur.fir || { enabled: false };
    const open = [...el.querySelectorAll('details[open]')].map(d => d.dataset.sec), focus = document.activeElement && el.contains(document.activeElement);
    el.replaceChildren(h('div', { class: 'eqadv-h row' }, h('b', { class: 'eqlbl' }, 'ADVANCED'), cur.bypass || cur.direct ? h('span', { class: 'small eqadv-bad' }, 'Bypass is on - none of this is heard') : null),
      peqSec(cur), roomSec(cur), firSec(cur), loudSec(cur));
    if (focus) open.forEach(k => { const d = el.querySelector(`details[data-sec="${k}"]`); if (d) d.open = true; });
  }
  return { el, paint, setInfo: info => { const was = JSON.stringify(firInfo); firInfo = info || null; if (JSON.stringify(firInfo) !== was) paint(); } };
}
