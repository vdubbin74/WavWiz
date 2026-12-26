// WavWiz Premium r5: zone panel Sound / Timing & sync / Output on the real DSP, delay and output APIs (renders desktop-zone-eq-editor,
// desktop-zone-room-filters, desktop-zone-timing-sync, desktop-zone-output; phone-eq-editor, phone-room-filters, phone-timing-sync, phone-output).
// Same logic as the classic speaker settings (js/spkset.js): changes preview live on the speaker (/dsp/preview), Save writes "<speaker> EQ"
// as the speaker's own preset and assigns it, Revert drops the preview. Delay, channel, bit-perfect, output and rename save at once.
import { rangeFillStyle } from './queues5.js';   // Dec 25 2026: slider fill (--wp) written into the markup so a redraw does not flash
export function installZone5(ctx) {
  const { S, api, esc, I, toast, render, refresh, isPhone, outOf, askName, menu, openClassic, speakerTags, moveSpeaker, forgetSpeaker } = ctx;
  const BANDS = ['31', '62', '125', '250', '500', '1k', '2k', '4k', '8k', '16k'], HZ = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
  const flat = () => ({ name: 'Flat', trimDb: 0, preampDb: 0, autoPreamp: true, bypass: false, direct: false, balance: 0, channel: 'both', graphicDb: Array(10).fill(0),
    bass: { gainDb: 0, hz: 100 }, treble: { gainDb: 0, hz: 10000 }, loudness: { enabled: false, refVolume: 80, curve: 'classic', amount: 100 },
    limiter: { enabled: true, ceilingDb: -0.3, releaseMs: 120, lookaheadMs: 0 }, peq: [], room: { enabled: false, name: null, source: null, preampDb: 0, bands: [] },
    fir: { enabled: false, name: null, rate: 48000, channels: 1, taps: null, hash: null } });
  const deep = o => JSON.parse(JSON.stringify(o));
  const Z = { dev: null, presets: [], cur: null, saved: null, presetId: null, dirty: false, busy: false, tab: 'sound', sub: null, spk: null, rewNotes: [] };
  const ownName = d => String(d?.name || 'This speaker').trim().slice(0, 30) + ' EQ';

  // ---------- which speaker the panel edits: the picked one, else the zone's reference, else the first
  const speakers = g => S.devices.filter(d => (g.deviceIds || []).includes(d.id));
  const pick = g => { const sp = speakers(g); return sp.find(d => String(d.id) === String(Z.spk)) || sp.find(d => d.reference || d.id === g.referenceId) || sp[0] || null; };
  const syncDspCache = () => {
    if (!Z.dev || !Z.cur) return;
    S.dsp = S.dsp || {};
    const pname = Z.presets.find(p => p.id === Z.presetId)?.name || Z.cur.name || 'Flat';
    S.dsp[Z.dev] = { preset: deep(Z.cur), name: pname, bypass: !!Z.cur.bypass, presetId: Z.presetId };
  };
  async function load(g, force) {
    const d = pick(g), o = d && outOf(d), dev = o?.deviceId || null;
    if (dev === Z.dev && Z.dirty && Z.cur) return;
    if (!force && dev === Z.dev) return;
    Z.dev = dev; Z.cur = null; Z.dirty = false; Z.rewNotes = []; if (!dev) { render(); return; }
    try {
      const [presets, a] = await Promise.all([api('/dsp/presets'), api('/dsp/assignments/' + encodeURIComponent(dev)).catch(() => null)]);
      if (Z.dev !== dev) return;
      const p = a && a.presetId != null ? presets.find(x => x.id === a.presetId) : null;
      Z.presets = presets; Z.presetId = p?.id ?? null; Z.cur = { ...flat(), ...(p ? deep(p.json) : {}) }; Z.cur.bypass = !!a?.bypass; Z.saved = deep(Z.cur);
      syncDspCache();
    } catch (e) { Z.cur = null; toast(e.message || 'Could not load the sound settings', true); }
    render();
  }
  let pt = 0;
  const preview = () => { Z.dirty = true; syncDspCache(); clearTimeout(pt); const dev = Z.dev, p = deep(Z.cur); pt = setTimeout(() => api('/dsp/preview', { method: 'POST', body: { deviceId: dev, preset: p, bypass: !!p.bypass } }).catch(e => toast(e.message, true)), 120); };
  async function save(g, asName) {
    const d = pick(g); if (!d || !Z.cur) return;
    const name = asName || ownName(d), body = { name, preset: { ...Z.cur, name } };
    try {
      const mine = Z.presets.find(x => x.source !== 'builtin' && x.name === name); let id;
      if (mine) { await api('/dsp/presets/' + mine.id, { method: 'PUT', body }); id = mine.id; } else id = (await api('/dsp/presets', { method: 'POST', body })).id;
      await api('/dsp/assignments/' + encodeURIComponent(Z.dev), { method: 'PUT', body: { presetId: id, enabled: true, bypass: !!Z.cur.bypass } });
      Z.presets = await api('/dsp/presets'); Z.presetId = id; Z.saved = deep(Z.cur); Z.dirty = false; syncDspCache(); toast('Saved as ' + name); render();
    } catch (e) { toast(e.message || 'Could not save', true); }
  }
  /** EQ preset = ONLY the EQ bands (10-band + parametric), kept in the preset list; it never touches the speaker's profile. Profile = everything for this speaker (EQ, tone, trim, loudness, room, FIR), assigned to it. */
  async function saveEq(g) {
    const d = pick(g); if (!d || !Z.cur) return;
    const n = await askName('Save EQ preset as', { value: (Z.presets.find(p => p.id === Z.presetId)?.name || 'My EQ'), ok: 'Save' }); if (!n) return;
    const body = { name: n, preset: { ...flat(), name: n, graphicDb: [...Z.cur.graphicDb], peq: deep(Z.cur.peq) } };
    try {
      const mine = Z.presets.find(x => x.source !== 'builtin' && x.name === n);
      if (mine) await api('/dsp/presets/' + mine.id, { method: 'PUT', body }); else await api('/dsp/presets', { method: 'POST', body });
      Z.presets = await api('/dsp/presets'); toast('Saved EQ preset “' + n + '” (EQ bands only; the speaker’s profile is unchanged)'); render();
    } catch (e) { toast(e.message || 'Could not save', true); }
  }
  /** the Profile picker: choosing one loads it into this speaker and keeps it (assignment) */
  async function useProfile(g, p) {
    if (!Z.dev) return;
    try {
      await api('/dsp/assignments/' + encodeURIComponent(Z.dev), { method: 'PUT', body: { presetId: p.id, enabled: true, bypass: false } });
      Z.cur = { ...flat(), ...deep(p.json), bypass: false }; Z.presetId = p.id; Z.saved = deep(Z.cur); Z.dirty = false;
      api('/dsp/preview', { method: 'POST', body: { deviceId: Z.dev, preset: deep(Z.cur), bypass: false } }).catch(() => {});
      toast('Profile: ' + p.name); render();
    } catch (e) { toast(e.message || 'Could not apply the profile', true); }
  }
  async function profileMenu(g, at) {
    const d = pick(g);
    if (d && eqLocked(d)) { toast('Sound is locked for ' + d.name + ' — unlock it to make changes.', true); return; }
    await load(g); if (!Z.presets.length) { try { Z.presets = await api('/dsp/presets'); } catch (e) { return toast(e.message, true); } }
    return menu(at.x, at.y, [{ h: 'Sound profiles' }, ...Z.presets.map(p => ({ label: p.name + (p.id === Z.presetId ? '  ✓' : ''), run: () => useProfile(g, p) }))]);
  }
  async function revert() { if (!Z.dev) return; Z.cur = deep(Z.saved); Z.dirty = false; Z.rewNotes = []; syncDspCache(); await api('/dsp/revert', { method: 'POST', body: { deviceId: Z.dev } }).catch(() => {}); render(); }

  // ---------- render helpers (same markup as the render lib: sw, seg, btn, chip, rng, opt, sr, card)
  const sw = (on, k, st) => '<div class="sw' + (on ? ' on' : '') + '" role="switch" tabindex="0" aria-checked="' + !!on + '" data-z5="' + k + '"' + (st ? ' style="' + st + '"' : '') + '></div>';
  const seg = (opts, on, k) => '<div class="seg full">' + opts.map(([v, l]) => '<span' + (v === on ? ' class="on"' : '') + ' data-z5="' + k + '" data-v="' + v + '">' + l + '</span>').join('') + '</div>';
  const btn = (t, k, c = '', extra = '') => '<span class="btn sm ' + c + '" role="button" tabindex="0" data-z5="' + k + '"' + extra + '>' + t + '</span>';
  const chip = (t, c = '') => '<span class="chip ' + c + '">' + t + '</span>';
  const R = {   // slider ranges: [min, max, step, label]
    bass: [-12, 12, .5, v => db(v)], treble: [-12, 12, .5, v => db(v)], balance: [-100, 100, 1, v => v === 0 ? 'Center' : (v < 0 ? 'L ' : 'R ') + Math.abs(v)],
    trim: [-24, 6, .5, v => db(v)], amount: [25, 150, 5, v => v + '%'], delay: [0, 600, 1, v => v + ' ms'] };
  const db = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(1).replace(/\.0$/, '') + ' dB';
  const rng = (label, k, v) => { const [lo, hi, , f] = R[k], p = (v - lo) / (hi - lo) * 100;
    return '<div class="rng"><span>' + label + '</span><div class="track" data-z5r="' + k + '" role="slider" tabindex="0" aria-label="' + label + '" aria-valuemin="' + lo + '" aria-valuemax="' + hi + '" aria-valuenow="' + v + '"><i style="width:' + p + '%"></i><b style="left:' + p + '%"></b></div><b>' + f(v) + '</b></div>'; };
  const opt = (t, s, on, k, v) => '<div class="opt' + (on ? ' on' : '') + '" data-z5="' + k + '" data-v="' + v + '"><span class="rd"></span><div><b>' + t + '</b><small>' + s + '</small></div></div>';
  const card = (t, body, d = '', tc = '') => '<div class="card"><h3>' + t + tc + '</h3>' + (d ? '<div class="d">' + d + '</div>' : '') + body + '</div>';
  const sr = (t, s, ctl) => '<div class="sr"><div class="grow"><b>' + t + '</b>' + (s ? '<small>' + s + '</small>' : '') + '</div>' + ctl + '</div>';
  const fileRow = (name, sub, ctl = '') => '<div class="file">' + I('folder', 18) + '<div class="grow"><b style="font-weight:600">' + esc(name) + '</b><small>' + esc(sub) + '</small></div>' + ctl + '</div>';

  // ---------- values
  const out = g => { const d = pick(g); return d ? outOf(d) : null; };
  function get(k, g) {
    const c = Z.cur || flat(), o = out(g);
    return { bass: c.bass.gainDb, treble: c.treble.gainDb, balance: c.balance, trim: c.trimDb, amount: c.loudness.amount, delay: Math.round(o?.latencyMs || 0) }[k];
  }
  function set(k, v, g, final) {
    const c = Z.cur; const d = pick(g), o = out(g);
    if (k === 'delay') { if (o) o.latencyMs = v; if (final) writeDelay(d, o, v); return; }
    if (!c) return;
    if (k === 'bass') c.bass.gainDb = v; else if (k === 'treble') c.treble.gainDb = v; else if (k === 'balance') c.balance = v; else if (k === 'trim') c.trimDb = v; else if (k === 'amount') c.loudness.amount = v;
    else if (k.startsWith('band')) c.graphicDb[+k.slice(4)] = v;
    preview();
  }
  let dt = 0;
  const writeDelay = (d, o, v) => { clearTimeout(dt); dt = setTimeout(() => api('/outputs/' + encodeURIComponent(o.deviceId) + '/latency', { method: 'PUT', body: { latencyMs: v, playerId: d.playerId, live: true, method: 'manual' } }).catch(e => toast(e.message, true)), 150); };

  // response curve: sum of the 10 peaking bands + shelves (display only; same shape the classic curve draws)
  const curveD = c => {
    const pts = []; for (let x = 0; x <= 600; x += 10) { const f = 20 * Math.pow(1000, x / 600); let y = 0;
      c.graphicDb.forEach((gdb, i) => { const r = Math.log2(f / HZ[i]); y += gdb * Math.exp(-r * r * 1.6); });
      y += c.bass.gainDb / (1 + Math.pow(f / c.bass.hz, 2)) + c.treble.gainDb / (1 + Math.pow(c.treble.hz / f, 2));
      pts.push(x + ' ' + (60 - Math.max(-12, Math.min(12, y)) * 4.4).toFixed(1)); }
    return 'M' + pts.join(' L');
  };
  function curve(c) {
    return '<div class="curve"><svg viewBox="0 0 600 120" preserveAspectRatio="none"><path d="M0 60 H600" stroke="rgba(255,255,255,.12)"/><path class="z5cl" d="' + curveD(c) + '" fill="none" stroke="#12D6C2" stroke-width="2.5"' + (c.bypass ? ' opacity=".35"' : '') + '/></svg></div>';
  }
  const presetName = () => (Z.presets.find(p => p.id === Z.presetId)?.name || 'Flat') + (Z.dirty ? ' (edited)' : '');
  // Dec 15 2026 (Trevor): the 10 EQ bands are the analog knobs of the original WavWiz (js/eqview.js, look "dials", reused as is: relative drag, wheel, keys, double-click = 0 dB,
  // live level ticks around every knob). The host below is opaque to the page render; syncKnobs() mounts the knobs and hands them the gains after every render.
  const eqBands = () => '<div class="z5k" data-z5k></div>';
  const LOUD = [['classic', 'Classic'], ['equal', 'Equal-loudness'], ['gentle', 'Gentle']];
  const TYPES = [['peak', 'Peak'], ['lowshelf', 'Low shelf'], ['highshelf', 'High shelf'], ['lowpass', 'Low pass'], ['highpass', 'High pass'], ['notch', 'Notch']];
  const peqTable = c => '<table class="tbl z5peq"><tr><th>Band</th><th>Type</th><th>Hz</th><th>Gain dB</th><th>Q</th><th></th></tr>' + c.peq.map((b, i) =>
    '<tr><td>' + (i + 1) + '</td><td><select class="z5in" data-peq="' + i + '" data-f="type">' + TYPES.map(([v, l]) => '<option value="' + v + '"' + (b.type === v ? ' selected' : '') + '>' + l + '</option>').join('') + '</select></td>' +
    ['hz', 'gainDb', 'q'].map(f => '<td><input class="z5in" inputmode="decimal" data-peq="' + i + '" data-f="' + f + '" value="' + (b[f] ?? '') + '"></td>').join('') +
    '<td><span class="z5x" role="button" tabindex="0" aria-label="Remove band ' + (i + 1) + '" data-z5="peqdel" data-v="' + i + '">' + I('x', 14) + '</span></td></tr>').join('') + '</table>' + (c.peq.length ? '' : '<div class="sm" style="margin-top:8px">No bands yet.</div>');
  const roomBody = c => (c.room?.bands?.length ? fileRow(c.room.name || 'Room correction', (c.room.bands.length + ' filters · preamp ' + db(c.room.preampDb || 0)), sw(c.room.enabled, 'roomon')) : '<div class="sm" style="margin-top:8px">No filter file loaded.</div>') +
    (Z.rewNotes.length ? '<div class="nt z5rewnotes">' + Z.rewNotes.map(n => esc(n)).join('<br>') + '</div>' : '') +
    '<div class="bts">' + btn(c.room?.bands?.length ? 'Replace…' : 'Import filter file…', 'roomimp', c.room?.bands?.length ? 'ghost' : '') + (c.room?.bands?.length ? btn('Remove', 'roomdel', 'dng') : '') + '</div>';
  const firBody = (c, phone) => (c.fir?.taps || c.fir?.hash || c.fir?.name ? fileRow(c.fir.name || 'FIR filter', (c.fir.rate ? (c.fir.rate / 1000) + ' kHz' : '') + (c.fir.channels ? ' · ' + c.fir.channels + ' ch' : '')) + sr('Use FIR filter', '', sw(c.fir.enabled, 'firon')) : '<div class="sm" style="margin-top:8px">No FIR file loaded.</div>') +
    (phone ? '' : '<div class="nt">Other zones are held back by that delay so the house stays in sync.</div>') + '<div class="bts">' + btn(c.fir?.hash || c.fir?.name ? 'Import again…' : 'Import FIR file…', 'firimp', c.fir?.hash || c.fir?.name ? 'ghost' : '') + (c.fir?.hash || c.fir?.name ? btn('Remove', 'firdel', 'dng') : '') + '</div>';
  const howSet = o => !o ? '' : o.notCalibrated ? 'Not calibrated yet' : ({ manual: 'Set by hand', ear: 'Set by ear', phone: 'Measured by phone', loopback: 'Measured by loopback' }[o.measuredWith] || (o.measuredWith ? 'Measured by microphone' : 'Set by hand'));
  const lastMeas = o => o?.measuredAt ? 'Last measured' + (o.measuredWith === 'phone' ? ' by phone' : o.measuredWith && o.measuredWith !== 'manual' ? ' by microphone' : '') + ' · ' + new Date(o.measuredAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : 'Not measured yet';
  const bpOpts = o => '<div class="lb2">Volume while bit-perfect</div><div class="z5bpopts">' + opt('DAC volume', 'The zone volume moves the DAC’s own volume control.', (o?.bitPerfectVolume || 'dac') !== 'fixed', 'bpvol', 'dac') + opt('Fixed 100 %', 'The DAC plays at full level; use your amplifier’s volume.', o?.bitPerfectVolume === 'fixed', 'bpvol', 'fixed') + '</div>';
  const directNote = (c, g) => { const d = pick(g); return c.direct ? '<div class="nt">✓ Volume ' + Math.round(g.volume || 0) + '%' + (Math.round(g.volume || 0) === 100 ? ' - samples not scaled' : '') + (out(g)?.bitPerfect ? '' : '<br>⚠ Music is resampled to the output rate') + '</div>' : ''; };
  // Dec 21 2026 (Trevor): Speaker settings are two tabs now, Sound and Output & sync (Timing & sync + Output merged). 'timing' stays an alias of 'output'.
  const deskTab = () => Z.tab === 'timing' || Z.tab === 'outputs' ? 'output' : Z.tab;
  const tabs = on => { on = on === 'timing' || on === 'outputs' ? 'output' : on; return '<div class="tt"><div class="tabs2">' + [['sound', 'sound', 'Sound'], ['output', 'cast', 'Output &amp; sync']].map(([k, ic, t]) => '<span' + (k === on ? ' class="on"' : '') + ' role="tab" tabindex="0" aria-selected="' + (k === on) + '" data-z5="tab" data-v="' + k + '">' + I(ic, 15) + t + '</span>').join('') + '</div><span class="dim" style="font-size:12.5px">' + (Z.dirty ? 'Edited · Save keeps it' : 'Changes preview live · Done saves') + '</span></div>'; };

  // ---------- Connection & sync health (Output & sync): GET /zones/{id}/health (room state, link, events) + the speaker's own /zones fields (sync error, buffer, underruns)
  const HL = { id: null, data: null, err: null, at: 0, busy: false, timer: 0 };
  function loadHealth(d, force) {
    if (!d) return;
    const id = String(d.id);
    if (HL.busy) return;
    if (!force && HL.id === id && Date.now() - HL.at < 5000) return;
    HL.busy = true; if (HL.id !== id) { HL.data = null; HL.err = null; } HL.id = id;
    api('/zones/' + encodeURIComponent(id) + '/health').then(h => { if (HL.id === id) { HL.data = h || {}; HL.err = null; } }, e => { if (HL.id === id) { HL.err = e?.status === 404 ? 'Speaker not found' : 'Health unavailable'; } })
      .then(() => { HL.busy = false; HL.at = Date.now(); if (document.querySelector('[data-z5health]')) render(); });
    if (!HL.timer) HL.timer = setInterval(() => {
      if (!document.querySelector('[data-z5health]')) { clearInterval(HL.timer); HL.timer = 0; return; }
      const dd = S.devices.find(x => String(x.id) === HL.id); if (dd) { HL.at = 0; loadHealth(dd, true); }
    }, 5000);
  }
  const LINK = { wifi: 'Wi-Fi', lan: 'Wired LAN', ethernet: 'Wired LAN', wired: 'Wired', bt: 'Bluetooth', bluetooth: 'Bluetooth', usb: 'USB' };
  function healthCard(d) {
    loadHealth(d);
    const h = HL.id === String(d.id) ? HL.data : null, room = h?.room || d.room || null;
    const link = h?.link ?? d.link, isWeb = h?.isWeb ?? d.isWeb;
    const linkTxt = isWeb ? 'Browser' : link ? (LINK[String(link).toLowerCase()] || String(link)) : '—';
    const online = !!d.connected;
    const state = room?.state || (online ? 'ok' : 'offline');
    const status = room?.text || (online ? 'Online' : 'Offline');
    const tone = !online || state === 'offline' || state === 'dropped' ? 'bad' : state === 'reconnecting' || state === 'warn' ? 'warn' : 'ok';
    const ms = v => v == null || v === '' || !isFinite(+v) ? '—' : (Math.round(+v * 10) / 10) + ' ms';
    const n = v => v == null ? '—' : String(v);
    const drops = room ? (room.drops ?? 0) + ' drop' + ((room.drops ?? 0) === 1 ? '' : 's') + ' · ' + (room.reconnects ?? 0) + ' reconnect' + ((room.reconnects ?? 0) === 1 ? '' : 's') : '—';
    const cell = (k, v) => '<div class="z5hc"><small>' + k + '</small><b>' + esc(v) + '</b></div>';
    const foot = HL.id === String(d.id) && HL.err ? HL.err + (online ? '' : ' · speaker is offline') : !online ? 'Speaker is offline — showing the last known values.' : room?.detail || '';
    return '<div class="cd z5health" data-z5health="' + esc(d.id) + '"><h4>Connection &amp; sync health<span class="z5hst ' + tone + '"><i></i>' + esc(status) + '</span>' +
      btn('Refresh', 'healthref', 'ghost', ' style="margin-left:8px"') + '</h4>' +
      '<div class="z5hgrid">' + cell('Link', linkTxt) + cell('Sync error', ms(d.syncErrorMs)) + cell('Buffer', ms(d.bufferMs)) + cell('Underruns', n(d.underruns ?? room?.underrunEvents)) + cell('Drops · reconnects', drops) +
      (d.hardResyncs != null ? cell('Hard resyncs', n(d.hardResyncs)) : '') + '</div>' + (foot ? '<div class="nt">' + esc(foot) + '</div>' : '') + '</div>';
  }

  // ---------- EQ Lock (Dec 21 2026, Trevor): locks every Sound control of one speaker so scrolling / touching never bumps it. Kept per speaker in localStorage.
  const eqLockKey = d => 'wavwiz.premium.eqLock.' + (d?.id ?? '');
  const eqLocked = d => { try { return !!d && localStorage.getItem(eqLockKey(d)) === '1'; } catch { return false; } };
  const setEqLock = (d, on) => { try { if (on) localStorage.setItem(eqLockKey(d), '1'); else localStorage.removeItem(eqLockKey(d)); } catch { /* private mode */ } };
  const LOCK_SVG = '<svg class="i lock-i" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="10.5" width="14" height="9.5" rx="2.5"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/></svg>';
  const lockBtn = d => { const on = eqLocked(d); return '<span class="btn sm z5lockbtn' + (on ? ' on' : '') + '" role="button" tabindex="0" aria-pressed="' + on + '" data-z5="eqlock" title="' + (on ? 'Sound is locked — click to unlock' : 'Lock the Sound settings of this speaker so scrolling cannot change them') + '">' + LOCK_SVG + (on ? 'Locked' : 'Lock') + '</span>'; };
  const lockOpen = d => eqLocked(d) ? '<div class="z5eqlk" data-eqlk="1" aria-disabled="true">' : '<div class="z5eqlk">';
  const lockNote = d => eqLocked(d) ? '<div class="nt z5lknote">' + LOCK_SVG + ' Sound is locked for this speaker. Unlock it to change EQ, tone, level, loudness or filters.</div>' : '';
  // Sound controls a lock blocks (delay / sync, output, channel, bit-perfect and speaker actions stay usable)
  const SOUND_KEYS = new Set(['eqon', 'flat', 'revert', 'saveeq', 'preset', 'autopre', 'loud', 'curve', 'peqadd', 'peqdel', 'roomimp', 'roomon', 'roomdel', 'firimp', 'firon', 'firdel', 'direct', 'save', 'saveas', 'profile']);

  // ---------- desktop right column
  const selected = g => speakers(g).find(d => Z.spk != null && String(d.id) === String(Z.spk)) || null;
  function right(g) {
    // Premium 0.1.4: Whole zone has no EQ, tone, timing or output of its own: those are per speaker
    if (!selected(g)) return '<div class="cd z5whole"><h4>Whole zone</h4><div class="d">Sound, timing and output are set per speaker — pick one.</div></div>';
    load(g);
    const d = pick(g), o = out(g), c = Z.cur;
    if (!d) return tabs(Z.tab) + '<div class="cd"><h4>No speaker in this zone</h4><div class="d">Add a device in Devices first.</div></div>';
    if (!c) return tabs(Z.tab) + '<div class="cd"><div class="d">Loading ' + esc(d.name) + '…</div></div>';
    let h = tabs(Z.tab);
    if (deskTab() === 'sound') {
      h += lockOpen(d) + '<div class="cd" style="padding:16px 22px"><div class="row z5eqhdr" style="gap:10px;flex-wrap:wrap"><h4 class="grow">Equalizer · 10 bands</h4><span class="dim" style="font-size:12.5px">EQ on</span>' + sw(!c.bypass, 'eqon') + lockBtn(d) +
        '<div class="inp z5pre" role="button" tabindex="0" data-z5="preset" title="' + esc(presetName()) + '"><span class="z5pn">Preset: ' + esc(presetName()) + '</span>' + I('down') + '</div>' + btn('Flat', 'flat', 'ghost') + btn('Revert', 'revert', 'ghost') + btn('Save EQ preset…', 'saveeq') + '</div>' +
        curve(c) + eqBands(c) + '<div class="row" style="justify-content:space-between;font-size:11.5px;color:var(--dim);margin-top:4px"><span>Drag a knob up or down · double-click for 0 dB</span><span>' + esc(d.name) + '</span></div>' + (c.bypass ? '<div class="note z5bpnote">Bypass is on (EQ off) — none of the EQ or filters below are heard. The trim stays.</div>' : '') + '</div>' +
        '<div class="rg3"><div class="cd"><h4>Tone</h4>' + rng('Bass', 'bass', c.bass.gainDb) + rng('Treble', 'treble', c.treble.gainDb) + rng('Balance', 'balance', c.balance) + '</div>' +
        '<div class="cd"><h4>Level</h4>' + rng('Trim', 'trim', c.trimDb) + '<div class="row" style="gap:10px;margin-top:12px"><div class="grow sm">Auto pre-gain</div>' + sw(c.autoPreamp, 'autopre') + '</div></div>' +
        '<div class="cd"><h4>Loudness' + sw(c.loudness.enabled, 'loud', 'margin-left:auto') + '</h4>' + seg(LOUD, c.loudness.curve, 'curve') + rng('Amount', 'amount', c.loudness.amount) + '</div></div>' +
        '<div class="rg2"><div class="cd"><h4>Parametric EQ' + chip(c.peq.length + ' / 16') + '</h4><div class="d">Up to 16 bands on top of the 10-band EQ: peak, shelves, low / high pass and notch.</div>' + peqTable(c) + '<div class="bts">' + btn(I('plus', 13) + 'Add band', 'peqadd', '', c.peq.length >= 16 ? ' aria-disabled="true"' : '') + '</div></div>' +
        '<div class="cd"><h4>Room correction' + chip('REW / APO') + '</h4><div class="d">Import the filter file REW or Equalizer APO makes. Runs before the EQ.</div>' + roomBody(c) + '</div></div>' +
        '<div class="rg2"><div class="cd"><h4>FIR filter' + chip('Advanced') + '</h4><div class="d">Impulse response (.wav or text, up to 16,384 taps). Runs after the EQ.</div>' + firBody(c) + '</div>' + '<div class="cd"><h4>Direct (no processing)' + sw(!!c.direct, 'direct', 'margin-left:auto') + '</h4><div class="d">Turns off EQ, Bass / Treble, Balance, Trim, Loudness, pre-gain and the limiter. Settings are kept.</div>' + directNote(c, g) + '</div></div>' + '</div>' + lockNote(d);
    } else {
      // Dec 21 2026 (Trevor): Output & sync = the old Output tab + Timing & sync, plus Play test sound, Move to zone, Forget speaker and Connection & sync health.
      const v = get('delay', g), inZone = S.groups.some(z => (z.deviceIds || []).map(String).includes(String(d.id)));
      const refD = speakers(g).find(x => x.reference || x.id === g.referenceId) || d;
      h += '<div class="z5outcols z5os">' +
        '<div class="z5outcol">' +
          '<div class="cd"><h4>Output device</h4><div class="d">Switching gives the output its own delay back.</div>' +
            '<div class="row z5odrow" style="gap:8px;margin-top:10px"><div class="inp" role="button" tabindex="0" data-z5="outdev" style="cursor:pointer;flex:1;min-width:0">' + esc(o?.name || 'No output') + I('down') + '</div>' +
            btn(I('sound', 14) + 'Play test sound', 'spktest', '', ' title="Plays a short test tone on this speaker"') + '</div>' +
            ((d.outputs || []).length < 2 ? '<div class="nt">This speaker reports only one output.</div>' : '') + '</div>' +
          '<div class="cd"><h4>Channel</h4><div class="d">Left + Right in one zone make a stereo pair. Use Trim to even out levels.</div><div style="margin-top:10px">' + seg([['left', 'Left'], ['both', 'Both'], ['right', 'Right']], d.channel || 'both', 'chan') + '</div></div>' +
          '<div class="cd z5delay"><h4>Delay / sync offset' + chip(howSet(o), o?.notCalibrated ? '' : 'teal') + '</h4><div class="d">Holds this speaker back so it plays in time with the reference.</div>' + rng('Delay', 'delay', v) +
            '<div class="row z5dstep" style="gap:8px;margin-top:8px">' + btn('−', 'dminus') + '<input class="inp z5in" inputmode="numeric" data-z5d="1" aria-label="Delay in ms" value="' + v + '" style="width:70px;text-align:center">' + '<span class="sm">ms</span>' + btn('+', 'dplus') + '<span class="sm" style="margin-left:auto">Timing vs house: ' + (g.houseOffsetMs || 0) + ' ms · 0–600 ms · wheel fine-tunes</span></div></div>' +
          '<div class="cd"><h4>Calibrate</h4><div class="d">' + esc(lastMeas(o)) + ' · How it was set: ' + esc(howSet(o)) + '.</div><div class="bts">' + btn(I('mic', 14) + 'Calibrate…', 'cal', 'pri') + btn('Check with phone', 'calphone') + btn('Line up by ear', 'calear', 'ghost') + '</div></div>' +
        '</div>' +
        '<div class="z5outcol">' +
          '<div class="cd z5bp"><h4>Bit-perfect' + sw(!!o?.bitPerfect, 'bp', 'margin-left:auto') + '</h4><div class="d">Plays the file untouched at its native rate. EQ and processing turn off while it is on.</div>' + (o?.bitPerfectCannot ? '<div class="nt">' + esc(o.bitPerfectCannot) + '</div>' : '') + bpOpts(o) + '</div>' +
          healthCard(d) +
          '<div class="cd z5spkcard"><div class="z5refrow"><div class="grow"><h4>Reference</h4><div class="d">' + (inZone ? esc(refD.name) + ' is this zone’s reference. Every other speaker is measured against it.' : 'Not in a zone — this speaker is timed on its own.') + '</div></div>' + (inZone ? btn('Change the reference…', 'ref') : '') + '</div>' +
            '<div class="z5spkacts"><h4>Speaker</h4><div class="bts">' + btn(I('pencil', 13) + 'Rename', 'rename') + btn('Move to zone…', 'movezone', 'ghost') + btn('Save profile', 'save', 'ghost') + btn('Save profile as…', 'saveas', 'ghost') + (d.playerId ? btn('Forget speaker…', 'forget', 'dng') : '') + '</div></div></div>' +
        '</div></div>'; + '</div>'
    }
    // edits to EQ / tone / trim play live; the profile is only saved when asked, so the Sound tab shows Revert / Save profile as soon as something changed
    if (Z.tab === 'sound' && Z.dirty) h += '<div class="cd z5dirty"><div class="row" style="gap:10px"><div class="grow sm">Unsaved changes are playing live on this speaker.</div>' + btn('Revert', 'revert', 'ghost' + (eqLocked(d) ? ' z5locked' : ''), eqLocked(d) ? ' aria-disabled="true"' : '') + btn('Save profile', 'save', 'pri') + '</div></div>';
    return h;
  }

  // ---------- phone single scrollable Speaker page (Zone › Speaker: Volume, Sound, Timing & Calibration, Output & Device all on one page)
  function phoneSpeakerPage(g) {
    load(g);
    const d = pick(g), o = out(g), c = Z.cur;
    if (!d) {
      return '<div class="zsp z5p r5 z5spk-page"><div class="zsi"><div class="z5top"><div class="back" role="button" tabindex="0" data-z5="back"><span class="ib"><svg class="i" viewBox="0 0 24 24" style="width:20px;height:20px"><path d="M15 5l-7 7 7 7"/></svg></span>' + esc(g.name) + '</div></div>' +
        card('No speaker', '', 'Add a speaker to this zone first.') + '</div></div>';
    }
    const volD = Math.round(d.volume || 0);
    const onlineHtml = d.connected ? '<span class="spk-st on"><i class="sdot"></i>Online</span>' : '<span class="spk-st off">Offline</span>';
    const modeTags = (speakerTags ? speakerTags(d) : []).map(t => '<span class="mode-tag ' + t.cls + '">' + esc(t.label) + '</span>').join('');
    let body = '';
    // 1. Volume & Quick actions
    body += card('Volume', '<div class="row" style="gap:10px;margin-top:6px">' + I('vol', 16) +
      '<input type="range" class="pm-rng" min="0" max="100" value="' + volD + '" data-act="spkvol" data-did="' + d.id + '" aria-label="' + esc(d.name) + ' volume"' + rangeFillStyle(volD) + '>' +
      '<span class="chk-pct">' + volD + '%</span></div>' +
      '<div class="bts">' +
      btn(I('vol', 14) + (d.muted ? 'Unmute' : 'Mute'), 'spkmute', d.muted ? 'pri' : '') +
      btn(I('sound', 14) + 'Test sound', 'spktest', 'ghost') +
      '</div>' +
      (modeTags ? '<div class="mode-tags" style="margin-top:10px">' + modeTags + '</div>' : ''));
    if (!c) {
      body += card('Sound', '', 'Loading ' + esc(d.name) + '…');
    } else {
      const v = get('delay', g);
      // 2. Sound (Equalizer & Tone)
      body += '<div class="z5sec-lbl z5seclock">Sound' + lockBtn(d) + '</div>' +
        lockOpen(d) + card('Equalizer · 10 bands', sr('EQ on', '', sw(!c.bypass, 'eqon')) +
          '<div class="row" style="gap:8px;margin-top:8px"><div class="inp" role="button" tabindex="0" data-z5="preset" style="flex:1;min-width:0"><span class="z5pn">Preset: ' + esc(presetName()) + '</span>' + I('down') + '</div>' + btn('Flat', 'flat', 'ghost') + '</div>' +
          curve(c) + eqBands(c) +
          '<div class="bts">' + btn('Revert', 'revert', 'ghost') + btn('Save EQ preset…', 'saveeq') + '</div>', 'Changes play live on this speaker.') +
        card('Tone &amp; level', rng('Bass', 'bass', c.bass.gainDb) + rng('Treble', 'treble', c.treble.gainDb) + rng('Balance', 'balance', c.balance) + rng('Trim', 'trim', c.trimDb) +
          sr('Auto pre-gain', 'Takes back part of a boost so it does not clip', sw(c.autoPreamp, 'autopre')) +
          sr('Loudness', 'More bass and treble at low volume', sw(c.loudness.enabled, 'loud')) +
          (c.loudness.enabled ? '<div class="lb2">Curve</div>' + seg(LOUD, c.loudness.curve, 'curve') + rng('Amount', 'amount', c.loudness.amount) : '') +
          sr('Direct (no processing)', 'Skips EQ, tone, balance, trim, loudness, limiter', sw(!!c.direct, 'direct')) + directNote(c, g)) +
        '<details class="card z5adv"' + (advFiltersOpen() ? ' open' : '') + '><summary>Advanced filters (Parametric EQ · Room · FIR)</summary>' +
          '<div class="z5adv-in"><div class="lb2" style="margin-top:8px">Parametric EQ (' + c.peq.length + ' / 16)</div>' + peqTable(c) + '<div class="bts">' + btn(I('plus', 13) + 'Add band', 'peqadd') + '</div>' +
          '<div class="lb2">Room correction (REW / APO)</div>' + roomBody(c) +
          '<div class="lb2">FIR filter</div>' + firBody(c, true) + '</div></details>';
      body += '</div>' + lockNote(d);
      // 3. Timing & Calibration
      body += '<div class="z5sec-lbl">Timing &amp; calibration</div>' +
        card('Delay / sync offset', rng('Delay', 'delay', v) +
          '<div class="row" style="gap:8px;margin-top:12px">' + btn('−', 'dminus') + '<input class="inp z5in" inputmode="numeric" data-z5d="1" aria-label="Delay in ms" value="' + v + '" style="width:70px;text-align:center"><span class="sm">ms</span>' + btn('+', 'dplus') + '</div>' +
          '<div class="sm" style="margin-top:8px">' + esc(howSet(o)) + ' · timing vs house ' + (g.houseOffsetMs || 0) + ' ms</div>' +
          '<div class="lb2">Calibrate</div><div class="sm" style="margin-top:4px">' + esc(lastMeas(o)) + '</div>' +
          '<div class="bts">' + btn(I('mic', 14) + 'Calibrate…', 'cal', 'pri') + btn('Check with phone', 'calphone') + btn('Line up by ear', 'calear', 'ghost') + '</div>' +
          '<div class="lb2">Reference</div><div class="sm" style="margin-top:4px">' + (S.groups.some(z => (z.deviceIds || []).map(String).includes(String(d.id))) ? esc((speakers(g).find(x => x.reference || x.id === g.referenceId) || d).name) + ' is the zone reference.' : 'Not in a zone — this speaker is timed on its own.') + '</div>' +
          (S.groups.some(z => (z.deviceIds || []).map(String).includes(String(d.id))) ? '<div class="bts">' + btn('Change the reference…', 'ref', 'ghost') + '</div>' : ''), '0 to 600 ms.');
      // 4. Output & Device
      body += '<div class="z5sec-lbl">Output &amp; device</div>' +
        card('Output &amp; channel',
          '<div class="lb2" style="margin-top:2px">Output device</div><div class="inp" role="button" tabindex="0" data-z5="outdev" style="margin-top:6px">' + esc(o?.name || 'No output') + I('down') + '</div>' +
          ((d.outputs || []).length < 2 ? '<div class="sm" style="margin-top:6px">This speaker reports only one output.</div>' : '') +
          '<div class="lb2">Channel</div><div style="margin-top:6px">' + seg([['left', 'Left'], ['both', 'Both'], ['right', 'Right']], d.channel || 'both', 'chan') + '</div>' +
          sr('Bit-perfect', 'EQ and processing turn off while on', sw(!!o?.bitPerfect, 'bp')) +
          (o?.bitPerfectCannot ? '<div class="sm" style="margin-top:6px">' + esc(o.bitPerfectCannot) + '</div>' : '') +
          bpOpts(o)) +
        card('Device',
          '<div class="bts">' +
          btn(I('pencil', 13) + 'Rename', 'rename') +
          btn('Move to zone…', 'movezone', 'ghost') +
          btn('Save profile', 'save', 'ghost') +
          btn('Save profile as…', 'saveas', 'ghost') +
          (d.playerId ? btn('Forget speaker', 'forget', 'dng') : '') +
          '</div>', 'This speaker’s zone assignment.');
      if (Z.dirty) body += '<div class="card z5dirty"><div class="row" style="gap:10px"><div class="grow sm">Unsaved changes are playing live on this speaker.</div>' + btn('Revert', 'revert', 'ghost' + (eqLocked(d) ? ' z5locked' : ''), eqLocked(d) ? ' aria-disabled="true"' : '') + btn('Save profile', 'save', 'pri') + '</div></div>';
    }
    return '<div class="zsp z5p r5 z5spk-page"><div class="zsi">' +
      '<div class="z5top"><div class="back" role="button" tabindex="0" data-z5="back"><span class="ib"><svg class="i" viewBox="0 0 24 24" style="width:20px;height:20px"><path d="M15 5l-7 7 7 7"/></svg></span>' + esc(g.name) + '</div>' +
      '<button type="button" class="ibtn" data-act="spkmenu" data-dev="' + esc(d.id) + '" data-did="' + esc(d.id) + '" aria-label="Speaker options">' + I('dots', 18) + '</button></div>' +
      '<div class="zh"><h1>' + esc(d.name) + '</h1><div class="z5meta">' + onlineHtml + '</div></div>' +
      body + '</div></div>';
  }

  // Dec 24 2026 (Trevor, phone: "Every time I add or remove an advance filter the dropdown closes"): adding / removing a band and the
  // Room / FIR import, enable and remove redraw the speaker page, and the new markup had no open attribute, so the dropdown came back closed.
  // Carry the live dropdown's open state into the redraw: open stays open, and one the user closed stays closed.
  const advFiltersOpen = () => { try { return !!document.querySelector('details.z5adv')?.open; } catch { return false; } };

  // ---------- phone sub-pages (Zone › Speaker single page, plus fallback sub-pages)
  function phone(g) {
    if (Z.sub === 'speaker') return phoneSpeakerPage(g);
    load(g);
    const d = pick(g), o = out(g), c = Z.cur, sub = Z.sub;
    const T = { eq: 'Equalizer', filters: 'Room filters', timing: 'Timing &amp; sync', output: 'Output' }[sub] || 'Speaker';
    let b = '';
    if (!d) b = card('No speaker', '', 'Add a speaker to this zone first.');
    else if (!c) b = card('Loading…', '', esc(d.name));
    else if (sub === 'eq') b = '<div class="row z5seclock z5sublock">' + lockBtn(d) + '</div>' + lockOpen(d) + card('Equalizer · 10 bands', sr('EQ on', '', sw(!c.bypass, 'eqon')) + '<div class="row" style="gap:8px;margin-top:6px"><div class="inp" role="button" tabindex="0" data-z5="preset" style="flex:1">Preset: ' + esc(presetName()) + I('down') + '</div>' + btn('Flat', 'flat', 'ghost') + '</div>' + curve(c) +
        eqBands(c) + '<div class="bts">' + btn('Revert', 'revert', 'ghost') + btn('Save EQ preset…', 'saveeq') + '</div>', 'Changes play live on this speaker.') +
      card('Tone', rng('Bass', 'bass', c.bass.gainDb) + rng('Treble', 'treble', c.treble.gainDb) + rng('Balance', 'balance', c.balance) + rng('Trim', 'trim', c.trimDb) + sr('Auto pre-gain', 'Takes back part of a boost so it does not clip', sw(c.autoPreamp, 'autopre'))) +
      card('Loudness', sr('Loudness', 'More bass and treble at low volume', sw(c.loudness.enabled, 'loud')) + '<div class="lb2">Curve</div>' + seg(LOUD, c.loudness.curve, 'curve') + rng('Amount', 'amount', c.loudness.amount)) + '</div>';
    else if (sub === 'filters') b = '<div class="row z5seclock z5sublock">' + lockBtn(d) + '</div>' + lockOpen(d) + card('Parametric EQ', peqTable(c) + '<div class="bts">' + btn(I('plus', 13) + 'Add band', 'peqadd') + '</div>', 'Up to 16 bands: peak, shelves, low / high pass, notch.', chip(c.peq.length + ' / 16')) +
      card('Room correction', roomBody(c), 'REW or Equalizer APO filter file. Runs before the EQ.', chip('REW / APO')) + card('FIR filter', firBody(c, true), 'Runs after the EQ. Other zones are held back by its delay.') +
      (Z.dirty ? '<div class="bts">' + btn('Revert', 'revert', 'ghost') + btn('Save profile', 'save', 'pri') + '</div>' : '') + '</div>';
    else if (sub === 'timing') { const v = get('delay', g); b = card('Delay / sync offset', rng('Delay', 'delay', v) + '<div class="row" style="gap:8px;margin-top:12px">' + btn('−', 'dminus') + '<input class="inp z5in" inputmode="numeric" data-z5d="1" aria-label="Delay in ms" value="' + v + '" style="width:70px;text-align:center"><span class="sm">ms</span>' + btn('+', 'dplus') + '</div><div class="sm" style="margin-top:8px">' + esc(howSet(o)) + ' · timing vs house ' + (g.houseOffsetMs || 0) + ' ms</div>', '0 to 600 ms.') +
      card('Calibrate', '<div class="bts">' + btn(I('mic', 14) + 'Calibrate…', 'cal', 'pri') + btn('Check with phone', 'calphone') + btn('Line up by ear', 'calear', 'ghost') + '</div>', esc(lastMeas(o))) +
      card('Reference', S.groups.some(z => (z.deviceIds || []).map(String).includes(String(d.id))) ? '<div class="bts">' + btn('Change the reference…', 'ref') + '</div>' : '', S.groups.some(z => (z.deviceIds || []).map(String).includes(String(d.id))) ? esc((speakers(g).find(x => x.reference || x.id === g.referenceId) || d).name) + ' is the zone reference.' : 'Not in a zone — this speaker is timed on its own.'); }
    else b = card('Output device', '<div class="inp" role="button" tabindex="0" data-z5="outdev">' + esc(o?.name || 'No output') + I('down') + '</div>', 'Switching gives the output its own delay back.') +
      card('Bit-perfect', sr('Bit-perfect', 'EQ and processing turn off while on', sw(!!o?.bitPerfect, 'bp')) + bpOpts(o)) + card('Direct (no processing)', sr('Direct', 'Turns off EQ, tone, balance, trim, loudness, limiter', sw(!!c.direct, 'direct')) + directNote(c, g)) +
      card('Channel', seg([['left', 'Left'], ['both', 'Both'], ['right', 'Right']], d.channel || 'both', 'chan'), 'Stereo pair: one Left and one Right speaker in this zone.') +
      card('Speaker', '<div class="bts">' + btn('Rename', 'rename') + btn('Save profile', 'save', 'ghost') + btn('Save profile as…', 'saveas', 'ghost') + '</div>');
    return '<div class="zsp z5p r5"><div class="zsi"><div class="back" role="button" tabindex="0" data-z5="back"><span class="ib"><svg class="i" viewBox="0 0 24 24" style="width:20px;height:20px"><path d="M15 5l-7 7 7 7"/></svg></span>' + esc(g.name) + '</div>' +
      '<div class="zh"><div class="eyebrow">Zone · ' + esc(g.name) + (d ? ' · ' + esc(d.name) : '') + '</div><h1>' + T + '</h1></div>' + b + '</div></div>';
  }


  // ---------- phone speaker sheet (Zone > one speaker): every per-speaker setting the desktop panel has, as boxed cards with real controls.
  // Dec 15 2026 (Trevor): the sheet showed a bare Direct row, had no Trim, and the Bit-perfect / EQ / Room cards were look-only. Order: Profile,
  // Level & tone (Trim first), Loudness, Direct, then ADVANCED AUDIO (Bit-perfect, Equalizer, Parametric, Room filters, FIR, Timing & sync, Calibrate,
  // Reference, Output, Channel, Speaker). The Equalizer / Room filters / Timing / Output pages still open for the full editors.
  function sheet(g) {
    const d = pick(g); if (!d) return '';
    load(g);
    const o = out(g), c = Z.cur;
    const hd = (t, ctl, note, body) => '<div class="cd"><div class="row" style="gap:10px"><h5 class="grow">' + t + '</h5>' + (ctl || '') + '</div>' + (note ? '<div class="nt">' + note + '</div>' : '') + (body || '') + '</div>';
    const lnk = (t, sub, k, v) => '<div class="cd cdrow" role="button" tabindex="0" data-z5="' + k + '"' + (v ? ' data-v="' + v + '"' : '') + '><div class="row" style="gap:10px"><div class="grow"><h5>' + t + '</h5>' + (sub ? '<div class="nt" style="margin-top:2px">' + sub + '</div>' : '') + '</div>' + I('right', 15) + '</div></div>';
    const profName = Z.presets.find(p => p.id === Z.presetId)?.name;
    const inZone = S.groups.some(z => (z.deviceIds || []).map(String).includes(String(d.id)));
    let h = '<div class="cd cdrow' + (eqLocked(d) ? ' z5locked' : '') + '" role="button" tabindex="0"' + (eqLocked(d) ? ' aria-disabled="true"' : '') + ' data-act="profiles" data-id="' + g.id + '" data-dev="' + esc(d.id) + '"><div class="row" style="gap:10px"><div class="grow"><h5>Profile</h5><div class="nt" style="margin-top:2px">' + esc(profName || 'Choose a profile') + '</div></div>' + I('down', 15) + '</div></div>';
    if (!c) return h + '<div class="cd"><div class="nt">Loading ' + esc(d.name) + '…</div></div>';
    const v = get('delay', g);
    h += lockOpen(d) + hd('Level &amp; tone', '', 'Trim evens out level between speakers. Changes play live.', rng('Trim', 'trim', c.trimDb) + rng('Bass', 'bass', c.bass.gainDb) + rng('Treble', 'treble', c.treble.gainDb) + rng('Balance', 'balance', c.balance) + sr('Auto pre-gain', 'Takes back part of a boost so it does not clip', sw(c.autoPreamp, 'autopre'))) +
      hd('Loudness', sw(c.loudness.enabled, 'loud'), 'More bass and treble at low volume', seg(LOUD, c.loudness.curve, 'curve') + rng('Amount', 'amount', c.loudness.amount)) +
      hd('Direct (no processing)', sw(!!c.direct, 'direct'), 'Skips EQ, tone, loudness, limiter. Settings are kept.', directNote(c, g)) +
      '</div>' + '<div class="row z5advhd"><h4 class="sec grow">Advanced audio</h4>' + lockBtn(d) + '</div>' +
      hd('Bit-perfect', sw(!!o?.bitPerfect, 'bp'), 'Plays the file untouched at its native rate. Volume moves to your DAC or amp, and EQ and processing turn off while it is on.', (o?.bitPerfectCannot ? '<div class="nt">' + esc(o.bitPerfectCannot) + '</div>' : '') + bpOpts(o)) +
      lockOpen(d) + hd('Equalizer · 10 bands', sw(!c.bypass, 'eqon'), 'Changes play live on this speaker.', '<div class="row" style="gap:8px;margin-top:10px"><div class="inp" role="button" tabindex="0" data-z5="preset" style="flex:1;min-width:0">Preset: ' + esc(presetName()) + I('down') + '</div>' + btn('Flat', 'flat', 'ghost') + '</div>' + curve(c) +
        eqBands(c) + '<div class="bts">' + btn('Revert', 'revert', 'ghost') + btn('Save EQ preset…', 'saveeq') + '</div>') +
      lnk('Parametric EQ', c.peq.length + ' of 16 bands · peak, shelves, low / high pass, notch', 'sub', 'filters') +
      hd('Room filters', chip('REW / APO'), 'Filter files run before the EQ.', roomBody(c)) +
      hd('FIR filter', '', 'Runs after the EQ. Other zones are held back by its delay.', firBody(c, true)) +
      '</div>' + lockNote(d) + hd('Timing &amp; sync', chip(howSet(o), o?.notCalibrated ? '' : 'teal'), 'Holds this speaker back so it plays in time. Timing vs house ' + (g.houseOffsetMs || 0) + ' ms.', rng('Delay', 'delay', v) + '<div class="row" style="gap:8px;margin-top:12px">' + btn('−', 'dminus') + '<input class="inp z5in" inputmode="numeric" data-z5d="1" aria-label="Delay in ms" value="' + v + '" style="width:70px;text-align:center"><span class="sm">ms</span>' + btn('+', 'dplus') + '</div>') +
      hd('Calibrate', '', esc(lastMeas(o)), '<div class="bts">' + btn(I('mic', 14) + 'Calibrate…', 'cal', 'pri') + btn('Check with phone', 'calphone') + btn('Line up by ear', 'calear', 'ghost') + '</div>') +
      hd('Reference', '', inZone ? esc((speakers(g).find(x => x.reference || x.id === g.referenceId) || d).name) + ' is this zone’s reference. Every other speaker is measured against it.' : 'Not in a zone — this speaker is timed on its own.', inZone ? '<div class="bts">' + btn('Change the reference…', 'ref') + '</div>' : '') +
      hd('Output device', chip(esc(o?.name || 'No output')), 'Switching gives the output its own delay back.', '<div class="inp" role="button" tabindex="0" data-z5="outdev" style="margin-top:10px">' + esc(o?.name || 'No output') + I('down') + '</div>' + ((d.outputs || []).length < 2 ? '<div class="nt">This speaker reports only one output.</div>' : '')) +
      hd('Channel', '', 'Left + Right in one zone make a stereo pair. Use Trim to even out levels.', '<div style="margin-top:10px">' + seg([['left', 'Left'], ['both', 'Both'], ['right', 'Right']], d.channel || 'both', 'chan') + '</div>') +
      hd('Speaker', '', '', '<div class="bts">' + btn(I('pencil', 13) + 'Rename', 'rename') + btn('Save profile', 'save', 'ghost') + btn('Save profile as…', 'saveas', 'ghost') + '</div>');
    if (Z.dirty) h += '<div class="cd z5dirty"><div class="row" style="gap:10px"><div class="grow sm">Unsaved changes are playing live on this speaker.</div>' + btn('Revert', 'revert', 'ghost' + (eqLocked(d) ? ' z5locked' : ''), eqLocked(d) ? ' aria-disabled="true"' : '') + btn('Save profile', 'save', 'pri') + '</div></div>';
    return h;
  }

  // ---------- files
  const pickFile = accept => new Promise(res => { const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.onchange = () => res(i.files?.[0] || null); i.click(); });
  async function importRoom() {
    const f = await pickFile('.txt,.cfg,text/plain'); if (!f) return;
    try { const r = await api('/dsp/import/rew', { method: 'POST', body: { text: await f.text(), name: f.name } }); if (!r.ok) { Z.rewNotes = Array.isArray(r.notes) ? r.notes : []; render(); toast(r.error || 'No filters found', true); return; }
      Z.cur.room = { ...r.room, enabled: true }; Z.rewNotes = Array.isArray(r.notes) ? r.notes : []; preview(); render(); toast('Imported ' + (r.room.bands?.length || 0) + ' filters · Save keeps them'); } catch (e) { toast(e.message, true); }
  }
  async function importFir() {
    const f = await pickFile('.wav,.txt,.csv'); if (!f) return;
    try { const r = await fetch('/api/v1/dsp/import/fir?name=' + encodeURIComponent(f.name), { method: 'POST', credentials: 'same-origin', body: await f.arrayBuffer() });
      const j = await r.json().catch(() => ({})); if (!r.ok || !j.fir) { toast(j.error || j.title || 'Not an FIR file', true); return; }
      Z.cur.fir = { ...j.fir, enabled: true }; preview(); render(); toast('FIR filter loaded' + (j.trimmedFrom ? ' (trimmed from ' + j.trimmedFrom + ' taps)' : '') + ' · Save keeps it'); } catch (e) { toast(e.message, true); }
  }

  // ---------- events
  async function act(el, ev, g) {
    const k = el.dataset.z5, v = el.dataset.v, d = pick(g), o = out(g), c = Z.cur;
    if (k === 'eqlock') { if (!d) return; const on = !eqLocked(d); setEqLock(d, on); toast(on ? 'Sound locked for ' + d.name : 'Sound unlocked for ' + d.name); return render(); }
    if (d && eqLocked(d) && SOUND_KEYS.has(k) && (el.closest('.z5eqlk') || k === 'revert' || k === 'profile')) { toast('Sound is locked for ' + d.name + ' — unlock it to make changes.', true); return; }
    const at = ev && ev.clientX ? { x: ev.clientX, y: ev.clientY } : (() => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.bottom + 6 }; })();
    switch (k) {
      case 'tab': Z.tab = v === 'timing' || v === 'outputs' ? 'output' : v; return render();
      case 'back': if (Z.dirty) await save(g); Z.sub = null; return render();
      case 'sub': Z.sub = v; return render();
      case 'eqon': c.bypass = !c.bypass; preview(); return render();
      case 'flat': c.graphicDb = Array(10).fill(0); preview(); return render();
      case 'revert': return revert();
      case 'save': return save(g);
      case 'saveeq': return saveEq(g);
      case 'profile': return profileMenu(g, at);
      case 'saveas': { const n = await askName('Save sound profile as', { value: ownName(d), ok: 'Save' }); if (n) await save(g, n); return; }
      case 'preset': return menu(at.x, at.y, [{ h: 'Presets' }, ...Z.presets.map(p => ({ label: p.name + (p.id === Z.presetId ? '  ✓' : ''), run: () => { const by = c.bypass; Z.cur = { ...flat(), ...deep(p.json), bypass: by }; Z.presetId = p.id; preview(); render(); } }))]);
      case 'autopre': c.autoPreamp = !c.autoPreamp; preview(); return render();
      case 'loud': c.loudness.enabled = !c.loudness.enabled; preview(); return render();
      case 'curve': c.loudness.curve = v; preview(); return render();
      case 'peqadd': if (c.peq.length >= 16) return; c.peq.push({ on: true, type: 'peak', hz: 1000, gainDb: 0, q: 1 }); preview(); return render();
      case 'peqdel': c.peq.splice(+v, 1); preview(); return render();
      case 'roomimp': return importRoom();
      case 'roomon': c.room.enabled = !c.room.enabled; preview(); return render();
      case 'roomdel': c.room = flat().room; Z.rewNotes = []; preview(); return render();
      case 'firimp': return importFir();
      case 'firon': c.fir.enabled = !c.fir.enabled; preview(); return render();
      case 'firdel': c.fir = flat().fir; preview(); return render();
      case 'dminus': case 'dplus': { const nv = Math.max(0, Math.min(600, get('delay', g) + (k === 'dplus' ? 1 : -1))); set('delay', nv, g, true); return render(); }
      case 'cal': return openClassic('calibrate', at, d?.id);   // Premium r5: cal5.js popover (desktop) / sheet (phone)
      case 'calphone': return openClassic('calphone', at, d?.id);
      case 'calear': return openClassic('calear', at, d?.id);
      case 'ref': return menu(at.x, at.y, [{ h: 'Reference' }, ...speakers(g).map(x => ({ label: x.name, run: async () => { try { await api('/groups/' + g.id + '/reference', { method: 'PUT', body: { zoneId: x.id } }); toast(x.name + ' is now the reference'); refresh(); } catch (e) { toast(e.message, true); } } }))]);
      case 'outdev': return menu(at.x, at.y, [{ h: 'Output device' }, ...(d.outputs || []).map(x => ({ label: x.name + (x.active ? '  ✓' : ''), run: async () => { try { await api('/zones/' + d.id + '/output', { method: 'POST', body: { endpointId: x.endpointDbId } }); toast('Playing on ' + x.name); Z.dev = null; refresh(); } catch (e) { toast(e.message, true); } } }))]);
      case 'bp': case 'bpvol': { const on = k === 'bp' ? !o?.bitPerfect : true, vol = k === 'bpvol' ? v : (o?.bitPerfectVolume || 'dac');
        try { await api('/outputs/' + encodeURIComponent(o.deviceId) + '/bitperfect', { method: 'PUT', body: { on, volume: vol } }); o.bitPerfect = on; o.bitPerfectVolume = vol; render(); setTimeout(refresh, 300); } catch (e) { toast(e.message, true); } return; }
      case 'direct': c.direct = !c.direct; preview(); render(); return save(g);
      case 'chan': try { await api('/zones/' + d.id + '/channel', { method: 'PUT', body: { channel: v } }); d.channel = v; render(); } catch (e) { toast(e.message, true); } return;
      case 'spkmute': if (!d) return; try { await api('/zones/' + d.id, { method: 'PATCH', body: { muted: !d.muted } }); d.muted = !d.muted; render(); refresh(); } catch (e) { toast(e.message, true); } return;
      case 'spktest': if (!d) return;   // quick feedback on the button itself as well as the toast
        el.classList.add('busy'); el.setAttribute('aria-busy', 'true');
        try { await api('/zones/' + d.id + '/test-sound', { method: 'POST', body: {} }); toast('Playing a test sound on ' + d.name); el.classList.remove('busy'); el.classList.add('ok'); el.innerHTML = '✓ Test sound sent'; setTimeout(() => { if (el.isConnected) { el.classList.remove('ok'); render(); } }, 1800); }
        catch (e) { el.classList.remove('busy'); toast(e.message || 'Could not play the test sound', true); } return;
      case 'healthref': if (d) { HL.at = 0; loadHealth(d, true); } return;
      case 'movezone': { if (!d || !moveSpeaker) return;   // same move as the phone Speaker page / speaker menu: PATCH /groups/{id} {deviceIds}
        const from = S.groups.find(z => (z.deviceIds || []).map(String).includes(String(d.id))) || null;
        return menu(at.x, at.y, [{ h: 'Move ' + d.name + ' to' }, ...S.groups.filter(z => !from || String(z.id) !== String(from.id)).map(z => ({ label: z.name + (from ? '' : ''), icon: 'rooms', run: () => { Z.sub = null; moveSpeaker(d.id, z.id); } })),
          ...(from ? [{ label: 'Remove from ' + from.name, icon: 'right', warn: true, run: () => { Z.sub = null; moveSpeaker(d.id, null); } }] : []),
          ...(!from && !S.groups.length ? [{ label: 'No zones yet', icon: 'rooms' }] : [])]); }
      case 'forget': if (!d || !forgetSpeaker) return; return forgetSpeaker(d.id, at);
      case 'rename': { const n = await askName('Rename speaker', { value: d.name, ok: 'Save', at }); if (!n || n === d.name) return; try { await api('/zones/' + d.id, { method: 'PATCH', body: { name: n } }); toast('Renamed to ' + n); refresh(); } catch (e) { toast(e.message, true); } return; }
    }
  }
  // ---------- analog knobs (original WavWiz dials) mounted into every [data-z5k] host
  const KN = { mods: null, loading: null, live: new Set(), rt: 0 };
  const knobMods = () => KN.mods ? Promise.resolve(KN.mods) : (KN.loading = KN.loading || Promise.all([import('/js/eqview.js'), import('/js/viz.js'), import('/js/eqstyle.js')]).then(([E, V, P]) => (KN.mods = { E, V, P })).catch(e => { KN.loading = null; throw e; }));
  let getZone = () => null;
  function onKnob(host, i, db) {
    const g = getZone(), c = Z.cur; if (!g || !c) return;
    if (host.closest('.z5eqlk[data-eqlk]')) { render(); return; }   // EQ Lock
    set('band' + i, db, g, false);                                                   // same path the old sliders used: previews live on the speaker
    host.parentElement?.querySelector('.curve .z5cl')?.setAttribute('d', curveD(c));   // the curve above the knobs follows while dragging
    clearTimeout(KN.rt); KN.rt = setTimeout(() => render(), 160);                    // Revert / Save and "(edited)" appear; the knobs themselves are kept
  }
  function syncKnobs(root) {
    for (const k of [...KN.live]) if (!k.host.isConnected) { try { k.area.destroy(); } catch { /* gone */ } KN.live.delete(k); }
    const c = Z.cur; if (!c) return;
    root.querySelectorAll('[data-z5k]').forEach(host => {
      if (host._k) { const a = host._k.area; if (!host.querySelector('.eqarea.dragging')) a.setGains(c.graphicDb); a.el.classList.toggle('z5off', !!c.bypass); a.setLocked?.(!!host.closest('.z5eqlk[data-eqlk]')); return; }
      if (host._kLoading) return; host._kLoading = true;
      knobMods().then(({ E, V, P }) => {
        host._kLoading = false; if (!host.isConnected || host._k || !Z.cur) return;
        const area = E.eqArea({ style: 'dials', gains: [...Z.cur.graphicDb], glow: P.loadEqPrefs().glow, interactive: true, locked: false, onChange: (i, db) => onKnob(host, i, db) });
        host.replaceChildren(area.el); host._k = { host, area }; KN.live.add(host._k);
        area.el.classList.toggle('z5off', !!Z.cur.bypass); area.setLocked?.(!!host.closest('.z5eqlk[data-eqlk]')); area.startLive(V.spectrumTap);   // the level ticks follow the music of the zone this page controls; dark when nothing plays
      }).catch(e => { host._kLoading = false; host.textContent = 'The knobs could not load: ' + (e.message || e); });
    });
  }
  // sliders (horizontal .track and vertical EQ .tr): drag, click, keyboard, wheel
  function valFrom(el, ev) {
    const k = el.dataset.z5r, r = el.getBoundingClientRect();
    if (k.startsWith('band')) { const f = 1 - Math.max(0, Math.min(1, (ev.clientY - r.top) / r.height)); return Math.round((f * 24 - 12) * 2) / 2; }
    const [lo, hi, st] = R[k], f = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)); return Math.round((lo + f * (hi - lo)) / st) * st;
  }
  const stepOf = k => k.startsWith('band') ? .5 : R[k][2], clampK = (k, v) => k.startsWith('band') ? Math.max(-12, Math.min(12, v)) : Math.max(R[k][0], Math.min(R[k][1], v));
  const curOf = (k, g) => k.startsWith('band') ? (Z.cur?.graphicDb[+k.slice(4)] || 0) : get(k, g);
  function paint(el, k, v) {   // update just this control while dragging (a full render would drop the pointer capture)
    if (k.startsWith('band')) { const i = el.querySelector('i'); if (i) i.style.top = (50 - v / 12 * 46) + '%'; return; }
    const [lo, hi, , f] = R[k], p = (v - lo) / (hi - lo) * 100; el.querySelector('i').style.width = p + '%'; el.querySelector('b').style.left = p + '%'; const lab = el.parentElement.querySelector(':scope > b'); if (lab) lab.textContent = f(v);
  }
  function install(rootEl, curZone) {
    getZone = curZone;
    rootEl.addEventListener('pointerdown', ev => {
      const el = ev.target.closest('[data-z5r]'); if (!el) return; const g = curZone(); if (!g) return;
      if (el.closest('.z5eqlk[data-eqlk]')) return;   // EQ Lock: let the touch / pointer scroll the page instead
      ev.preventDefault(); ev.stopPropagation();
      const k = el.dataset.z5r; el.setPointerCapture?.(ev.pointerId);
      const mv = e => { const v = valFrom(el, e); paint(el, k, v); set(k, v, g, false); };
      const up = e => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); const v = valFrom(el, e); set(k, v, g, true); render(); };
      el.addEventListener('pointercancel', up);
      el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up); mv(ev);
    }, true);
    rootEl.addEventListener('keydown', ev => {
      const el = ev.target.closest?.('[data-z5r]'); const g = curZone();
      if (el && el.closest('.z5eqlk[data-eqlk]')) return;
      if (el && g) { const k = el.dataset.z5r, s = stepOf(k), dir = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[ev.key]; if (!dir) return; ev.preventDefault(); set(k, clampK(k, curOf(k, g) + dir * s), g, true); render(); rootEl.querySelector('[data-z5r="' + k + '"]')?.focus(); return; }
      const b = ev.target.closest?.('[data-z5]'); if (b && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); b.click(); }
    });
    rootEl.addEventListener('wheel', ev => { const el = ev.target.closest('[data-z5r]'); const g = curZone(); if (!el || !g) return; if (el.closest('.z5eqlk[data-eqlk]')) return; ev.preventDefault(); const k = el.dataset.z5r; set(k, clampK(k, curOf(k, g) + (ev.deltaY < 0 ? 1 : -1) * stepOf(k)), g, true); render(); }, { passive: false });
    rootEl.addEventListener('change', ev => {
      const t = ev.target, g = curZone(); if (!g || !t.classList?.contains('z5in')) return;
      if (t.dataset.z5d) { const v = Math.max(0, Math.min(600, Math.round(+t.value || 0))); set('delay', v, g, true); render(); return; }
      const i = +t.dataset.peq, f = t.dataset.f, b = Z.cur?.peq[i]; if (!b) return; if (t.closest('.z5eqlk[data-eqlk]')) return render();
      if (f === 'type') b.type = t.value; else { const n = parseFloat(String(t.value).replace(',', '.').replace('−', '-')); if (!isFinite(n)) { render(); return; } b[f] = f === 'hz' ? Math.max(20, Math.min(20000, n)) : f === 'q' ? Math.max(.1, Math.min(20, n)) : Math.max(-24, Math.min(12, n)); }
      preview(); render();
    });
  }
  return { Z, right, phone, sheet, act, install, syncKnobs, load, save: g => Z.dirty ? save(g) : null, profile: profileMenu, pickSpeaker: id => { const nid = (id && typeof id === 'object') ? id.id : id; if (nid != null && String(nid) === String(Z.spk) && Z.dirty && Z.cur) { Z.sub = null; return; } Z.spk = nid; Z.dev = null; Z.cur = null; Z.dirty = false; Z.rewNotes = []; Z.sub = null; }, selected };
}
