// Phase 2: Queue-first UI module (Sonos-style Speaker Checklist, Queue Switcher,
// simplified per-speaker Volume + Volume Lock, main-window Desktop Zone detail,
// Phone 5-tab Zones/Scenes sub-tabs & Speaker slide-up sheet, and clean Scenes/Alarms cards).

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// HWMP-139 (Trevor, Dec 21 2026, iPhone): a locked Volume Lock is drawn as a CLOSED padlock with a bold slash through it,
// so locked and unlocked never look alike (unlocked keeps the plain open-shackle outline).
export function lockSvg(sz = 12, locked = false) {
  const body = locked
    ? '<rect x="5" y="10.5" width="14" height="9.5" rx="2.5" fill="currentColor" fill-opacity=".28"/><path d="M8.5 10.5V7.5a3.5 3.5 0 0 1 7 0v3"/><path class="lock-slash-bg" d="M3.5 3.5l17 17" stroke="var(--spklk-bg,#14161a)" stroke-width="4.2"/><path class="lock-slash" d="M3.5 3.5l17 17" stroke-width="2.3"/>'
    : '<rect x="5" y="10.5" width="14" height="9.5" rx="2.5"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>';
  return '<svg class="i lock-i' + (locked ? ' lock-locked' : '') + '" width="' + sz + '" height="' + sz + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + body + '</svg>';
}

export function speakerVolCeiling(d, S) {
  if (!d) return null;
  const sp = (S?.qstate?.speakers || []).find(x => String(x.id) === String(d.id));
  if (sp && sp.volumeCeiling != null && Number.isFinite(+sp.volumeCeiling)) {
    return Math.max(0, Math.min(100, Math.round(+sp.volumeCeiling)));
  }
  return null;
}

// HWMP-139: phone Speaker cards get - / + fine-tune buttons (1% per tap) beside the volume slider. They go through the same
// input/change path as dragging the slider, so the Volume Lock cap (data-cap) is respected.
export function phoneStepBtnHtml(d, dir) {
  const lbl = (dir < 0 ? 'Volume down 1%: ' : 'Volume up 1%: ') + d.name;
  return '<button type="button" class="spg-step" data-spgstep="' + dir + '" data-did="' + d.id + '" data-stop="1" aria-label="' + esc(lbl) + '" title="' + (dir < 0 ? 'Volume \u22121%' : 'Volume +1%') + '">' + (dir < 0 ? '\u2212' : '+') + '</button>';
}

// Dec 27 2026 (Trevor): Devices pages get a round Mute button on the right of each speaker volume row (under the options button).
// Muted shows only as the glowing crossed-out speaker icon; there is no "Muted" word. Same mute setting as the speaker menu's Mute.
const SPK_SVG5 = '<svg class="i" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" fill="currentColor" stroke="none"/><path d="M16 9a4 4 0 0 1 0 6"/><path d="M18.6 6.4a8 8 0 0 1 0 11.2"/></svg>';
const MUTED_SVG5 = '<svg class="i" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" fill="currentColor" stroke="none"/><path d="M16.5 9.5l5 5"/><path d="M21.5 9.5l-5 5"/></svg>';
export function speakerMuteBtnHtml(d) {
  const m = !!d?.muted, name = d?.name || 'speaker';
  const title = (m ? 'Unmute ' : 'Mute ') + name;
  return '<button type="button" class="spkmute5' + (m ? ' on' : '') + '" data-act="spkmute5" data-stop="1" data-did="' + esc(d?.id) + '" aria-pressed="' + (m ? 'true' : 'false') + '" aria-label="' + esc(title) + '" title="' + esc(title) + '">' + (m ? MUTED_SVG5 : SPK_SVG5) + '</button>';
}

export function speakerLockBtnHtml(did, cap) {
  const on = cap != null;
  const title = on ? 'Volume Lock on (max ' + cap + '% — click to unlock)' : 'Lock max volume at current level';
  return '<button type="button" class="spklk' + (on ? ' on' : '') + '" data-act="spkvollock" data-stop="1" data-did="' + did + '" data-on="' + (on ? '0' : '1') + '" aria-pressed="' + (on ? 'true' : 'false') + '" aria-label="' + title + '" title="' + title + '">' + lockSvg(on ? 14 : 12, on) + '</button>';
}

// Dec 25 2026 (Trevor, phone Devices page: "When I adjust the volume on this page the all the volume sliders flash"): the colored fill of a
// native range is background-size var(--wp) and --wp used to be set only by script after drawing, so markup drawn by a refresh had no fill
// until sliders5.js painted it. The fill percentage is now part of the markup (same formula as ftPaint in sliders5.js), so a redraw keeps the color.
export function rangeFillStyle(value, min = 0, max = 100) {
  min = +min; max = +max; const v = +value || 0;
  const p = max > min ? Math.max(0, Math.min(100, (v - min) / (max - min) * 100)) : 0;
  return ' style="--wp:' + p.toFixed(2) + '%"';
}

export function volSliderHtml(vol, attrs, cap) {
  const v = cap != null ? Math.min(vol, cap) : vol;
  const capAttr = cap != null ? ' data-cap="' + cap + '"' : '';
  // every caller passes min="0" max="100" (the defaults of rangeFillStyle)
  const inp = '<input type="range" ' + attrs + ' value="' + v + '"' + capAttr + rangeFillStyle(v) + '>';
  if (cap != null && cap < 100) {
    return '<span class="vcap-wrap" style="--cap:' + cap + '%">' + inp +
      '<span class="vcap-hatch" aria-hidden="true" title="Volume Lock cap: ' + cap + '%"></span>' +
      '<span class="vcap-mark" aria-hidden="true"></span></span>';
  }
  return inp;
}

export function activeQueueId(S) {
  const qs = S.qstate?.queues || [];
  if (S.activeQueue && qs.some(q => q.id === S.activeQueue)) return S.activeQueue;
  return qs[0]?.id || 'default';
}

export function activeQueueObj(S) {
  const id = activeQueueId(S);
  return (S.qstate?.queues || []).find(q => q.id === id) || {
    id: 'default', name: 'Main Queue', isDefault: true, isJukebox: false, locked: false,
    volumeLock: false, volume: 0, deviceIds: [], zoneIds: [], state: 'stopped', playing: false, trackCount: 0
  };
}

// HWMP-107 (Dec 20 2026, Trevor: "These should show what output is selected on the device like HDMI or analog optical etc not just say speakers",
// "If it's AirPlay put AirPlay", "Or cast dnla etc"): one short output label per speaker, from the real data the server sends:
// - AirPlay: the session kind saved when the speaker connected (/zones playerKind, or /airplay/health kind) -> "AirPlay 2" / "AirPlay 1";
//   "AirPlay" only when neither is known (never guessed).
// - Cast / DLNA: "Cast" / "DLNA". Browser players: "Browser · phone" / "Browser".
// - WavWiz Player on a PC / Pi: the SELECTED output (active, else the chosen one, else the first): its kind and its device name.
export function airPlayVersionLabel(...kinds) {
  for (const k of kinds) { const t = String(k || ''); if (/airplay\s*2/i.test(t)) return 'AirPlay 2'; if (/airplay\s*1/i.test(t)) return 'AirPlay 1'; }
  return 'AirPlay';
}
export function selectedOutput(d) {
  const os = d?.outputs || [];
  return os.find(o => o.active) || os.find(o => o.deviceId != null && o.deviceId === d?.chosenDeviceId) || os[0] || null;
}
// a device name made short: drop a trailing driver part in brackets ("Speakers (Realtek(R) Audio)" -> "Speakers"), keep it readable
function shortName(n) {
  let t = String(n || '').replace(/\s*\([^()]*(\([^()]*\)[^()]*)*\)\s*$/, '').trim() || String(n || '').trim();
  if (t.length > 24) t = t.slice(0, 23).trimEnd() + '…';
  return t;
}
export function localOutputLabel(o, phone) {
  if (!o) return 'Audio output';
  const kind = String(o.kind || '').toLowerCase(), name = String(o.name || '').trim(), n = name.toLowerCase();
  if (/headphone|headset|earphones/.test(n) && kind !== 'bluetooth') return 'Headphones';
  if (kind === 'hdmi' || /\bhdmi\b|displayport/.test(n)) return 'HDMI';
  if (/optical|toslink/.test(n)) return 'Optical';
  if (/s\/?pdif|iec958/.test(n)) return 'SPDIF';
  if (kind === 'spdif') return 'Optical';
  if (kind === 'bluetooth' || /bluetooth/.test(n)) return 'Bluetooth';
  if (kind === 'usb' || (kind !== 'analog' && kind !== 'wired' && /\busb\b/.test(n))) return phone ? 'USB audio' : 'USB';
  if (/line[\s-]?out|line level/.test(n)) return 'Line Out';
  if (/^system default/.test(n)) return 'System default';
  if (/^(speakers?|analog( output)?)$/.test(shortName(name).toLowerCase())) return 'Analog';   // Windows calls the analog jack "Speakers (...)"
  if (name) return shortName(name);
  if (kind === 'analog' || kind === 'wired') return 'Analog';
  return 'Audio output';
}
export function speakerOutputLabel(d, phone, apHealthKind) {
  const pid = String(d?.playerId || '');
  if (pid.startsWith('airplay:')) return airPlayVersionLabel(apHealthKind, d?.playerKind);
  if (pid.startsWith('cast:')) return 'Cast';
  if (pid.startsWith('dlna:') || d?.externalState != null) return 'DLNA';
  if (d?.isWeb) return /iPhone|iPad|Android|phone|tablet/i.test(d?.name || '') ? 'Browser · phone' : 'Browser';
  return localOutputLabel(selectedOutput(d), phone);
}

// HWMP-122 (Trevor, Dec 20 2026): speaker cards use a device-matched icon instead of the generic speaker icon:
// phone / tablet browser -> smartphone, TV / DLNA / HDMI -> TV screen, AirPlay / Sonos / Cast / wireless -> smart speaker,
// PC / desktop players (Windows, Linux, Pi, Analog, USB) -> desktop monitor. Icons are the same stroke style as the rest of Premium.
export function speakerDeviceIcon(d) {
  const pid = String(d?.playerId || ''), name = String(d?.name || '');
  const out = selectedOutput(d);
  const kind = String(out?.kind || '').toLowerCase(), on = String(out?.name || '');
  if (pid.startsWith('airplay:') || pid.startsWith('cast:') || pid.startsWith('sonos:') || /\bsonos\b/i.test(name)) return 'speaker';
  if (pid.startsWith('dlna:') || d?.externalState != null || /\b(tv|television|webos|tizen)\b/i.test(name)) return 'devtv';
  if (kind === 'hdmi' || /\bhdmi\b|displayport/i.test(on)) return 'devtv';
  if (kind === 'bluetooth') return 'speaker';
  if (d?.isWeb || pid.startsWith('web-')) return /iPhone|iPad|Android|phone|tablet|Mobile/i.test(name) ? 'devphone' : 'system';
  return 'system';
}
export function speakerIconBadgeHtml(d, I, sz = 16, extra = '') {
  const ic = speakerDeviceIcon(d);
  return '<div class="chk-ico dev-ico' + (d?.connected ? ' on' : ' off') + extra + '" data-devicon="' + ic + '">' + I(ic, sz) + '</div>';
}

export function speakerTags(d) {
  const tags = [];
  const pid = String(d?.playerId || '');
  const out = selectedOutput(d);
  if (pid.startsWith('airplay:')) tags.push({ label: airPlayVersionLabel(d?.apHealthKind, d?.playerKind), cls: 'tag-ap' });
  else if (pid.startsWith('cast:')) tags.push({ label: 'Cast', cls: 'tag-ap' });
  else if (pid.startsWith('dlna:')) tags.push({ label: 'DLNA', cls: 'tag-ap' });
  else if (String(out?.kind || '').toLowerCase() === 'hdmi') tags.push({ label: 'HDMI', cls: 'tag-hdmi' });
  else if (d?.isWeb) tags.push({ label: /iPhone|iPad|Android|phone|tablet/i.test(d?.name || '') ? 'Browser · phone' : 'Browser', cls: 'tag-web' });
  else if (d?.connected && (out?.bitPerfect || out?.exclusive)) tags.push({ label: 'Direct', cls: 'tag-direct' });   // HWMP-134: out.direct is now the DSP 'Direct (no processing)' flag, shown as its own Direct tag by speakerDspTags
  else tags.push({ label: localOutputLabel(out, false), cls: String(out?.kind || '').toLowerCase() === 'hdmi' ? 'tag-hdmi' : 'tag-web' });
  if (out?.bitPerfect && d?.connected) tags.push({ label: 'Bit-perfect', cls: 'tag-bp' });
  return tags;
}


export function speakerDspSummary(d, S) {
  const out = (d?.outputs || []).find(o => o.active) || (d?.outputs || [])[0];
  const devId = out?.deviceId || d?.activeDeviceId || null;
  const raw = devId && S?.dsp ? S.dsp[devId] : null;
  const j = raw ? (raw.preset || raw.json || null) : null;
  const loaded = !!raw;
  const bypass = !!raw?.bypass;
  const name = raw?.name || j?.name || null;
  const fmtDb = v => {
    const n = Math.round((Number(v) || 0) * 10) / 10;
    return n === 0 ? '0' : (n > 0 ? '+' : '−') + Math.abs(n);
  };
  const bass = j?.bass?.gainDb || 0;
  const treble = j?.treble?.gainDb || 0;
  const trim = j?.trimDb || 0;
  const bal = Math.round(j?.balance || 0);
  const loud = !!j?.loudness?.enabled;
  const direct = !!j?.direct;
  const eq = !loaded ? 'EQ' : direct ? 'Direct' : bypass ? 'EQ Off' : ('EQ ' + (name || 'Flat'));
  const tone = loaded ? ('Tone ' + fmtDb(bass) + ' / ' + fmtDb(treble)) : 'Tone';
  const trimLabel = loaded ? ('Trim ' + fmtDb(trim) + ' dB') : 'Trim';
  const balance = !loaded ? 'Balance' : (bal === 0 ? 'Balance Center' : 'Balance ' + (bal < 0 ? 'L' : 'R') + Math.abs(bal));
  const loudness = !loaded ? 'Loudness' : (loud ? 'Loudness On' : 'Loudness Off');
  const delay = out ? Math.round(out.latencyMs || 0) : 0;
  return {
    loaded, eq, tone, trim: trimLabel, balance, loudness, delay,
    hasTone: !!(bass || treble), hasBal: !!bal, hasLoud: loud,
    toneShort: loaded ? (fmtDb(bass) + ' / ' + fmtDb(treble)) : '—',
    trimShort: loaded ? (fmtDb(trim) + ' dB') : '—',
    balShort: !loaded ? '—' : (bal === 0 ? 'Center' : (bal < 0 ? 'L ' : 'R ') + Math.abs(bal)),
    eqShort: !loaded ? '—' : direct ? 'Direct' : bypass ? 'Off' : (name || 'Flat'),
    loudShort: !loaded ? '—' : (loud ? 'On' : 'Off')
  };
}

// Dec 21 2026 (Trevor): REF tag on the Speaker card of the reference speaker. A speaker in a zone is the reference when its zone's
// referenceId (S.groups) is this speaker; d.reference (/zones) marks the house reference, which is what counts for an ungrouped speaker.
export const REF_TAG_TITLE = 'Reference (0 ms) — other speakers are synced to this one';
export function speakerIsRef(d, S, gid) {
  if (!d) return false;
  const groups = S?.groups || [];
  const g = gid != null && gid !== '' ? groups.find(x => String(x.id) === String(gid)) : groups.find(x => (x.deviceIds || []).some(id => String(id) === String(d.id)));
  if (g) return g.referenceId != null && String(g.referenceId) === String(d.id);
  return !!d.reference;
}
export function speakerRefTagHtml(d, S, gid) {
  return speakerIsRef(d, S, gid) ? '<span class="mode-tag dsp-tag ref-tag" data-ref="1" title="' + REF_TAG_TITLE + '">REF</span>' : '';
}
export const DIRECT_TAG_TITLE = 'Direct (no processing) — skips EQ, tone, loudness, limiter';
export function speakerDirectOn(d, S) {
  const out = selectedOutput(d);
  const devId = out?.deviceId || d?.activeDeviceId || null;
  // the server's /zones flag is refreshed on every "zones" event (DSP saves publish one), so it is never stale
  if (out && typeof out.direct === 'boolean') return out.direct;
  const raw = devId && S?.dsp ? S.dsp[devId] : null;
  if (raw) { const j = raw.preset || raw.json || null; return !!j?.direct; }
  return false;
}

// Dec 20 2026 (Trevor): on Zone detail speaker cards the EQ / Trim / Delay tags sit beside the device-type tag
// (same compact pill size), not next to the volume slider, so every speaker's volume bar is the same width.
// A tag only shows when that setting is actually in use: EQ when a preset is assigned to the output and not bypassed, Trim when the
// trim is not 0 dB, Delay when the delay is above 0 ms.
export function speakerDspTags(d, S) {
  const dsp = speakerDspSummary(d, S);
  const out = (d?.outputs || []).find(o => o.active) || (d?.outputs || [])[0];
  const devId = out?.deviceId || d?.activeDeviceId || null;
  const raw = devId && S?.dsp ? S.dsp[devId] : null;
  const j = raw ? (raw.preset || raw.json || null) : null;
  const tags = [];
  if (dsp.loaded && j && !raw?.bypass && !j?.bypass && !j?.direct) tags.push({ label: dsp.eq, tab: 'sound' });
  if (dsp.loaded && Math.abs(Number(j?.trimDb) || 0) > 0.049) tags.push({ label: dsp.trim, tab: 'sound' });
  if (dsp.delay > 0) tags.push({ label: 'Delay ' + dsp.delay + ' ms', tab: 'timing' });
  // HWMP-134 (Trevor, Dec 21 2026): a Direct tag while "Direct (no processing)" is on for this speaker. The server reports it on the
  // speaker's output (/zones outputs[].direct), so it shows on page load and updates live when Direct is flipped.
  if (speakerDirectOn(d, S)) tags.unshift({ label: 'Direct', tab: 'sound', cls: 'direct-tag', title: DIRECT_TAG_TITLE });
  return tags;
}

export function speakerBtnHtml(S, I) {
  const q = activeQueueObj(S);
  // HWMP-151: same rule as the Speakers sheet header - only speakers that still exist are counted.
  const known = S.qstate?.speakers;
  const n = known ? (q.deviceIds || []).filter(id => known.some(sp => String(sp.id) === String(id))).length : (q.deviceIds || []).length;
  return '<button type="button" class="spk-btn' + (S.spkOpen ? ' on' : '') + '" data-act="spksheet" title="Choose speakers for ' + esc(q.name) + '" aria-label="Devices (' + n + ')">' +
    I('rooms', 16) + '<span>' + n + '</span></button>';
}

export function queuePillHtml(S, I, compact) {
  const qs = S.qstate?.queues || [];
  const q = activeQueueObj(S);
  if (qs.length <= 1 && compact) return '';
  return '<button type="button" class="q-pill' + (q.isJukebox ? ' jb' : '') + '" data-act="qswitch" title="Switch active queue">' +
    '<span class="q-dot' + (q.playing ? ' live' : '') + '"></span>' +
    '<span class="q-pill-name">' + esc(q.name) + '</span>' +
    I('down', 12) + '</button>';   // HWMP-116: the pill always opens the queue submenu, so it always shows the chevron
}

export function speakerChecklistHtml(S, I, isPhone) {
  const st = S.qstate || { queues: [activeQueueObj(S)], zones: [], speakers: [] };
  const q = activeQueueObj(S);
  const qs = st.queues || [];
  // HWMP-125: Speakers-first queue picker — Zones sit at the top as 1-tap quick-select pills, and every speaker is listed directly below.
  const zones = (st.zones || []).filter(z => (z.deviceIds || []).length > 0);
  const spks = st.speakers || [];
  const spkById = Object.fromEntries(spks.map(x => [String(x.id), x]));
  const qDevSet = new Set((q.deviceIds || []).map(String));
  // HWMP-151: count only speakers that still exist (and are listed below), so a speaker forgotten while checked on this queue
  // can't make the header say "1 of 4 speakers" with every checkbox empty. The server also drops such ids from saved queues.
  const activeCount = spks.filter(sp => qDevSet.has(String(sp.id))).length;
  const totalCount = spks.length;
  const allOn = totalCount > 0 && spks.every(sp => qDevSet.has(String(sp.id)));

  // Map each speaker to its zone name(s) for a subtle group label
  const spkZoneName = {};
  const orderedIds = [];
  const seen = new Set();
  for (const z of zones) {
    for (const did of (z.deviceIds || [])) {
      const k = String(did);
      if (!spkZoneName[k]) spkZoneName[k] = z.name;
      if (!seen.has(k) && spkById[k]) { seen.add(k); orderedIds.push(did); }
    }
  }
  for (const sp of spks) {
    const k = String(sp.id);
    if (!seen.has(k)) { seen.add(k); orderedIds.push(sp.id); }
  }

  const zoneChips = '<div class="chk-zchips" role="group" aria-label="Quick-select by zone">' +
    '<button type="button" class="chk-zchip' + (allOn ? ' on' : '') + '" data-act="qall" data-qid="' + esc(q.id) + '" data-on="' + (allOn ? '0' : '1') + '" aria-pressed="' + allOn + '">Everywhere</button>' +
    zones.map(z => {
      const devIds = z.deviceIds || [];
      const inThis = devIds.length > 0 && devIds.every(id => qDevSet.has(String(id)));
      const partial = !inThis && devIds.some(id => qDevSet.has(String(id)));
      return '<button type="button" class="chk-zchip' + (inThis ? ' on' : partial ? ' part' : '') + '" data-act="qzone" data-qid="' + esc(q.id) + '" data-zid="' + z.id + '" data-on="' + (inThis ? '0' : '1') + '" aria-pressed="' + inThis + '">' + esc(z.name) + '</button>';
    }).join('') + '</div>';

  const spkRowHtml = did => {
    const sp = spkById[String(did)];
    if (!sp) return '';
    const spIn = qDevSet.has(String(did));
    const spBusy = !spIn && sp.queueId && sp.queueId !== q.id;
    const spLocked = spBusy && sp.locked;
    const sbox = spLocked
      ? '<span class="chk-box sm locked" aria-disabled="true" title="Locked by ' + esc(sp.queueName || 'another queue') + '">' + lockSvg(11) + '</span>'
      : '<button type="button" class="chk-box sm' + (spIn ? ' on' : '') + '" data-act="qspk" data-qid="' + esc(q.id) + '" data-did="' + did + '" data-on="' + (spIn ? '0' : '1') + '" aria-pressed="' + spIn + '">' + (spIn ? '✓' : '') + '</button>';
    const devFull = (S.devices || []).find(x => String(x.id) === String(did)) || sp;
    const cap = speakerVolCeiling(devFull, S);
    const volSp = Math.round(sp.volume || 0);
    const shownVol = cap != null ? Math.min(volSp, cap) : volSp;
    // Dec 25 2026 (Trevor, t4119u): show Online/Offline here, not the zone name, so it's clear whether the device is connected.
    const subTxt = spBusy ? ('Playing: ' + (sp.queueName || 'Another queue')) : (sp.connected ? 'Online' : 'Offline');
    return '<div class="chk-spkrow' + (spLocked ? ' disabled' : '') + (sp.connected === false ? ' offline' : '') + '"' + (sp.connected === false ? ' title="Offline"' : '') + '>' +
      '<div class="chk-spktop">' + sbox + speakerIconBadgeHtml(devFull, I, 15) +
      '<div class="chk-spkmeta"><b>' + esc(sp.name) + '</b><span class="chk-sub ' + (spIn ? 'on' : spBusy ? 'busy' : 'idle') + '">' + esc(subTxt) + '</span></div>' +
      '</div>' +
      '<div class="chk-spkvol">' + speakerLockBtnHtml(did, cap) +
      volSliderHtml(volSp, 'class="pm-rng" min="0" max="100" data-act="spkvol" data-did="' + did + '" aria-label="' + esc(sp.name) + ' volume"', cap) +
      '<span class="chk-pct">' + shownVol + '</span>' + speakerMuteBtnHtml(devFull) + '</div></div>';
  };
  // Dec 25 2026 (Trevor): group the speakers already checked for this queue at the top ("In this queue"), and put the others behind an
  // "Add speakers" dropdown that starts closed. Checking a speaker moves it up into the group; unchecking moves it back into the dropdown.
  // Each group keeps the zone order used before. The dropdown rows line up with the top rows (see .chk-addlist in premium.css).
  const inIds = orderedIds.filter(did => spkById[String(did)] && qDevSet.has(String(did)));
  const outIds = orderedIds.filter(did => spkById[String(did)] && !qDevSet.has(String(did)));
  const addOpen = !!S.spkAddOpen;
  const inGroup = inIds.length
    ? '<div class="chk-grp"><span class="eyebrow">In this queue</span><span class="chk-grpcnt">' + inIds.length + '</span></div>' +
      '<div class="chk-grp-list">' + inIds.map(spkRowHtml).join('') + '</div>'
    : '';
  const addDrop = outIds.length
    ? '<div class="chk-add' + (addOpen ? ' open' : '') + '"><button type="button" class="chk-addbtn" data-act="spkaddtoggle" aria-expanded="' + addOpen + '">' +
      '<span>Add speakers</span><span class="chk-addcnt">' + outIds.length + '</span><span class="chk-addchev">' + I('down', 14) + '</span></button>' +
      '<div class="chk-addlist">' + outIds.map(spkRowHtml).join('') + '</div></div>'
    : '';
  const spkRows = inGroup + addDrop;

  const body = '<div class="chk-head"><div><div class="eyebrow">Devices</div><h3>' + esc(q.name) + '</h3></div><span class="dim chk-cnt">' + activeCount + ' of ' + totalCount + ' device' + (totalCount === 1 ? '' : 's') + '</span></div>' +
    '<div class="chk-vbar"><span class="chk-vlbl">Queue volume</span>' +
    '<input type="range" class="pm-rng" min="0" max="100" value="' + Math.round(q.volume || 0) + '" data-act="qvol" data-qid="' + esc(q.id) + '" aria-label="Queue volume"' + rangeFillStyle(Math.round(q.volume || 0)) + '>' +
    '<span class="chk-pct">' + Math.round(q.volume || 0) + '%</span></div>' +
    zoneChips +
    '<div class="chk-list">' + (spkRows || '<div class="empty">No devices connected yet.</div>') + '</div>' +
    '<div class="chk-foot"><button type="button" class="chk-newq" data-act="newqueue">+ New queue</button><div class="chk-qpills">' +
    qs.map(x => '<button type="button" class="q-tab' + (x.id === q.id ? ' on' : '') + (x.isJukebox ? ' jb' : '') + '" data-act="selqueue" data-qid="' + esc(x.id) + '">' +
      (x.locked ? lockSvg(12) + ' ' : '') + esc(x.name) + '</button>').join('') +
    '</div></div>';

  if (isPhone) {
    return '<div class="spk-scrim" data-act="closespksheet"></div><div class="spk-sheet" role="dialog" aria-label="Devices"><div class="sheet-handle"></div>' + body + '</div>';
  }
  return '<div class="spk-scrim trans" data-act="closespksheet"></div><div class="glass spk-pop" role="dialog" aria-label="Devices">' + body + '</div>';
}

// HWMP-125 (Trevor, Dec 21 2026, t3659u-t3660u): Unified Speakers-first screen — every speaker is right up front with its volume slider,
// Volume Lock, active queue pill, and single-row tags, organized under collapsible Zone group headers + an Ungrouped section.
// Zone headers keep only group-level actions (queue pill, Hold to talk on PC, •••; Calibrate lives in the zone ••• menu, Trevor Dec 23 2026); no Zone volume, Zone Lock, or split-queue warnings.
// Trevor, Dec 23 2026 (t3867u/t3868u): on the Speakers screen, a speaker inside a zone gets a small "Queue: <name>" tag on its
// tag line only when it is on a different queue from the zone's own queue (the one shown on the zone header pill). If the zone has
// no queue, a speaker that is on some queue gets the tag. Speakers that match the zone, speakers on no queue, and ungrouped speakers get none.
export function zoneDiffQueueTagHtml(g, d, S) {
  if (!g) return '';
  const st = S?.qstate || {};
  const sp = (st.speakers || []).find(x => String(x.id) === String(d.id));
  const sq = sp?.queueId ? String(sp.queueId) : null;
  if (!sq) return '';
  const zi = (st.zones || []).find(z => String(z.id) === String(g.id)) || {};
  const zq = zi.queueId ? String(zi.queueId) : null;
  if (zq && zq === sq) return '';
  const q = (st.queues || []).find(x => String(x.id) === sq);
  const name = q?.name || sp.queueName || 'Another queue';
  return '<span class="zd-qbadge5" title="This speaker is playing ' + esc(name) + '">Queue: ' + esc(name) + '</span>';
}

export function speakersGroupedHtml(S, I, opts = {}) {
  const phone = !!opts.isPhone;
  const canTalk = opts.canTalk !== false;
  const allDevs = S.devices || [];
  const groups = S.groups || [];
  const devById = Object.fromEntries(allDevs.map(d => [String(d.id), d]));
  const inZone = new Set(groups.flatMap(g => (g.deviceIds || []).map(String)));
  const ungrouped = allDevs.filter(d => !inZone.has(String(d.id)));
  const qSpkById = Object.fromEntries((S.qstate?.speakers || []).map(x => [String(x.id), x]));
  const qById = Object.fromEntries((S.qstate?.queues || []).map(q => [String(q.id), q]));
  const col = S.zCol || {};

  const spkQueueInfo = d => {
    const qs = qSpkById[String(d.id)];
    if (!qs || !qs.queueId) return null;
    const q = qById[String(qs.queueId)];
    return { id: qs.queueId, name: q?.name || qs.queueName || 'Queue', playing: !!q?.playing };
  };

  const renderCard = (d, gid, zone = null) => {
    const tags = speakerTags(d).map(t => '<span class="mode-tag ' + t.cls + '">' + esc(t.label) + '</span>').join('');
    const dspTags = speakerDspTags(d, S).map(t => '<button type="button" class="mode-tag dsp-tag"' + (t.cls ? ' data-direct="1"' : '') + (t.title ? ' title="' + esc(t.title) + '"' : '') + ' data-act="openspkdsp" data-gid="' + esc(gid) + '" data-did="' + d.id + '" data-tab="' + t.tab + '">' + esc(t.label) + '</button>').join('');
    const refTag = speakerRefTagHtml(d, S, gid);
    const volD = Math.round(d.volume || 0);
    const cap = speakerVolCeiling(d, S);
    const shownVol = cap != null ? Math.min(volD, cap) : volD;
    // HWMP-194 (Dec 25 2026, Design B): the tags sit on the status line ("Online · USB") instead of on their own strip.
    const tagStrip = '<div class="mode-tags spk-tagstrip5">' + tags + refTag + dspTags + zoneDiffQueueTagHtml(zone, d, S) + '</div>';
    const online = d.connected ? '<span class="spk-st on"><i class="sdot"></i>Online</span>' : '<span class="spk-st off">Offline</span>';

    if (phone) {
      return '<div class="card pspk-card spg-card" role="button" tabindex="0" data-act="openspkdsp" data-gid="' + esc(gid) + '" data-did="' + d.id + '" data-dev="' + d.id + '" data-tab="sound">' +
        '<div class="spg-ptop">' + speakerIconBadgeHtml(d, I, 16) +
        '<div class="grow spg-pmeta"><b>' + esc(d.name) + '</b><div class="spg-psub">' + online + tagStrip + '</div></div>' +
        '<button type="button" class="ibtn sm" data-act="spkmenu" data-stop="1" data-gid="' + esc(gid) + '" data-did="' + d.id + '" data-dev="' + d.id + '" title="Speaker options" aria-label="Options for ' + esc(d.name) + '">' + I('sliders', 16) + '</button></div>' +
        '<div class="row pspk-vol spg-pvol" style="gap:8px" data-stop="1">' + speakerLockBtnHtml(d.id, cap) + phoneStepBtnHtml(d, -1) + volSliderHtml(volD, 'class="pm-rng" min="0" max="100" data-act="spkvol" data-did="' + d.id + '" aria-label="' + esc(d.name) + ' volume"', cap) + phoneStepBtnHtml(d, 1) +
        '<span class="chk-pct">' + shownVol + '%</span>' + speakerMuteBtnHtml(d) + '</div>' +
        '</div>';
    }

    // HWMP-126 (Trevor, Dec 21 2026): desktop speaker cards use strict fixed grid columns
    // (icon | name | queue pill | volume slider | % + lock + •••) so every slider starts and ends at the same X,
    // and the tags sit on their own full-width bottom strip.
    return '<div class="card spk-card spg-card" role="button" tabindex="0" data-act="openspkdsp" data-gid="' + esc(gid) + '" data-did="' + d.id + '" data-dev="' + d.id + '" data-tab="sound">' +
      speakerIconBadgeHtml(d, I, 18, ' spg-ico') +
      '<div class="spg-namecol"><b class="spg-nm" title="' + esc(d.name) + '">' + esc(d.name) + '</b><div class="dpc-sub">' + online + tagStrip + '</div></div>' +
      '<div class="spk-cvol spg-vol" data-stop="1"><div class="row" style="gap:8px">' + speakerLockBtnHtml(d.id, cap) +
      volSliderHtml(volD, 'class="pm-rng spk-wheel" min="0" max="100" data-act="spkvol" data-did="' + d.id + '" aria-label="' + esc(d.name) + ' volume"', cap) +
      '</div></div>' +
      '<div class="spg-ctl" data-stop="1"><span class="chk-pct">' + shownVol + '%</span>' + speakerMuteBtnHtml(d) +
      '<button type="button" class="ibtn sm" data-act="spkmenu" data-stop="1" data-gid="' + esc(gid) + '" data-did="' + d.id + '" data-dev="' + d.id + '" title="Speaker options" aria-label="Options for ' + esc(d.name) + '">' + I('sliders', 16) + '</button>' +
      '</div>' +
      '</div>';
  };

  const zoneSections = groups.map(g => {
    const spks = (g.deviceIds || []).map(id => devById[String(id)]).filter(Boolean);
    const isCol = !!col[String(g.id)];
    const cntLbl = spks.length + ' device' + (spks.length === 1 ? '' : 's');
    return '<section class="spg-sec dpc' + (isCol ? ' collapsed' : '') + '" data-zgrp="' + g.id + '">' +
      '<header class="spg-hd">' +
        '<button type="button" class="spg-tog" data-act="zcol" data-zid="' + g.id + '" aria-expanded="' + (!isCol) + '">' +
          '<span class="spg-chev">' + (isCol ? '▸' : '▾') + '</span>' +
          '<h3>' + esc(g.name) + '</h3>' +
          '<span class="spg-cnt spg-cntico" title="' + cntLbl + '">' + I('rooms', 16) + '<span>' + cntLbl.split(' ')[0] + '</span></span>' +
        '</button>' +
        '<div class="spg-acts">' +
          (() => { const zq = (S.qstate?.zones || []).find(z => z.id === g.id) || {}; const qn = zq.queueName || (zq.queueId ? (qById[String(zq.queueId)]?.name || 'Queue') : '');
            return '<button type="button" class="spg-zqpill' + (qn ? ' on' : '') + '" data-act="zpickqueue" data-zid="' + g.id + '" title="Queue for ' + esc(g.name) + '">' +
              (qn ? '<span class="q-dot"></span>' : '') + '<span class="spg-zqn">' + esc(qn || 'No queue') + '</span>' + I('down', 12) + '</button>'; })() +
          (phone || !canTalk ? '' : '<button type="button" class="btn sm ghost zd-talk5" data-act="talk" data-target="' + g.id + '">' + I('mic', 14) + 'Hold to talk</button>') +
          '<button type="button" class="ibtn sm" data-act="zonemenu" data-id="' + g.id + '" title="Zone options" aria-label="Zone options for ' + esc(g.name) + '">' + I('sliders', 16) + '</button>' +
        '</div>' +
      '</header>' +
      (isCol ? '' : '<div class="spg-list">' + (spks.length ? spks.map(d => renderCard(d, g.id, g)).join('') : '<div class="spg-empty">No devices in this zone yet — use ••• to add one.</div>') + '</div>') +
    '</section>';
  }).join('');

  const ungroupedSection = ungrouped.length ? (() => {
    const isCol = !!col['ungrouped'];
    const cntLbl = ungrouped.length + ' device' + (ungrouped.length === 1 ? '' : 's');
    return '<section class="spg-sec dpc spg-ungrouped' + (isCol ? ' collapsed' : '') + '" data-zgrp="ungrouped">' +
      '<header class="spg-hd">' +
        '<button type="button" class="spg-tog" data-act="zcol" data-zid="ungrouped" aria-expanded="' + (!isCol) + '">' +
          '<span class="spg-chev">' + (isCol ? '▸' : '▾') + '</span>' +
          '<h3>Ungrouped</h3>' +
          '<span class="spg-cnt spg-cntico" title="' + cntLbl + '">' + I('rooms', 16) + '<span>' + cntLbl.split(' ')[0] + '</span></span>' +
        '</button>' +
      '</header>' +
      (isCol ? '' : '<div class="spg-list">' + ungrouped.map(d => renderCard(d, '')).join('') + '</div>') +
    '</section>';
  })() : '';

  if (!zoneSections && !ungroupedSection) {
    return '<div class="card spg-emptycard"><h3>No devices connected yet</h3><p class="dim">Connect a computer, phone, AirPlay, Sonos, or DLNA speaker to start listening.</p><button type="button" class="btn pri" data-act="addspk">' + I('plus', 15) + 'Add a device</button></div>';
  }
  return '<div class="spg-wrap' + (phone ? ' spg-ph' : '') + '">' + zoneSections + ungroupedSection + '</div>';
}

// HWMP-115 (Dec 20 2026, Trevor: "if music is playing in the zone it should have the album cover and track title somewhere"):
// frosted-glass Now playing pill for the Zone detail header. now = { qid, title, artist, album, cover, playing } or null.
export function zoneNowStripHtml(now, I, phone) {
  if (!now || !now.title) return '';
  const qid = esc(now.qid || '');
  return '<div class="zd-np glass' + (now.playing ? ' live' : ' paused') + (phone ? ' ph' : '') + '" data-act="zdnp" data-qid="' + qid + '" role="button" tabindex="0" title="Open Now Playing for ' + esc(now.qname || 'this queue') + '">' +
    '<div class="zd-np-art" data-gk="album" data-gn="' + esc(now.album || now.title) + '" data-ga="' + esc(now.artist || '') + '" style="--cover:' + (now.cover || 'linear-gradient(transparent,transparent)') + '"></div>' +
    '<div class="zd-np-tx"><small>' + (now.playing ? 'Now playing' : 'Paused') + (now.qname ? ' · ' + esc(now.qname) : '') + (now.splitNote || '') + '</small><b>' + esc(now.title) + '</b>' + (now.artist ? '<span>' + esc(now.artist) + '</span>' : '') + '</div>' +
    '<button type="button" class="zd-np-pp" data-act="zdnppp" data-qid="' + qid + '" data-state="' + (now.playing ? 'playing' : 'paused') + '" aria-label="' + (now.playing ? 'Pause' : 'Play') + '" title="' + (now.playing ? 'Pause' : 'Play') + '">' + I(now.playing ? 'pause' : 'play', phone ? 16 : 17) + '</button></div>';
}

// HWMP-122 (Trevor, Dec 20 2026): split queues inside one zone. Each speaker's queue comes from qstate.speakers[].queueId.
// The zone's primary queue is the one most of its speakers are on (the zone's own queue wins a tie). When speakers are on more than
// one queue, rows on a different queue get a small "Queue: <name>" badge and the Now playing pill notes "+N in other queue(s)".
export function zoneQueueSplit(g, S) {
  const st = S?.qstate || {};
  const byId = Object.fromEntries((st.speakers || []).map(x => [String(x.id), x]));
  const names = Object.fromEntries((st.queues || []).map(q => [String(q.id), q.name]));
  const zi = (st.zones || []).find(z => String(z.id) === String(g?.id)) || {};
  const spkQ = {};
  const counts = new Map();
  for (const id of (g?.deviceIds || [])) {
    const sp = byId[String(id)];
    const qid = sp?.queueId ? String(sp.queueId) : null;
    if (!qid) continue;
    spkQ[String(id)] = { qid, name: names[qid] || sp.queueName || 'Another queue' };
    counts.set(qid, (counts.get(qid) || 0) + 1);
  }
  const zoneQ = zi.queueId ? String(zi.queueId) : null;
  let primary = zoneQ;
  if (counts.size) {
    const top = Math.max(...counts.values());
    const leaders = [...counts.keys()].filter(q => counts.get(q) === top);
    primary = (zoneQ && leaders.includes(zoneQ)) ? zoneQ : leaders[0];
  }
  const others = [...counts.keys()].filter(q => q !== primary);
  return { primary, spkQ, split: counts.size > 1, otherQueues: others.length };
}
export function zoneSplitBadgeHtml(split, d) {
  if (!split || !split.split) return '';
  const q = split.spkQ[String(d.id)];
  if (!q || q.qid === split.primary) return '';
  return '<span class="zd-qbadge5" title="This speaker is playing ' + esc(q.name) + '">Queue: ' + esc(q.name) + '</span>';
}
export function zoneSplitNoteHtml(split) {
  if (!split || !split.split || !split.otherQueues) return '';
  const n = split.otherQueues;
  return '<span class="zd-split5">+' + n + ' in other queue' + (n === 1 ? '' : 's') + '</span>';
}


export function phoneSpeakerSheetHtml(d, g, I, S) {
  const tags = speakerTags(d).map(t => '<span class="mode-tag ' + t.cls + '">' + esc(t.label) + '</span>').join('');
  const dsp = speakerDspSummary(d, S);
  const delay = dsp.delay;
  const volD = Math.round(d.volume || 0);
  const cap = speakerVolCeiling(d, S);
  const shownVol = cap != null ? Math.min(volD, cap) : volD;
  return '<div class="spk-scrim" data-act="closespkdetail"></div><div class="spk-sheet" role="dialog" aria-label="' + esc(d.name) + ' settings">' +
    '<div class="sheet-handle"></div>' +
    '<div class="row" style="gap:12px;margin-bottom:14px">' + speakerIconBadgeHtml(d, I, 20, ' lg') + '<div><div class="eyebrow">Speaker · ' + esc(g?.name || '') + '</div><h3 style="margin:2px 0">' + esc(d.name) + '</h3><span class="spk-st ' + (d.connected ? 'on' : 'off') + '">' + (d.connected ? '<i class="sdot"></i>Online' : 'Offline') + '</span></div></div>' +
    '<div class="eyebrow">Volume</div><div class="row" style="gap:10px;margin:8px 0 14px">' + I('vol', 16) +
    volSliderHtml(volD, 'class="pm-rng" min="0" max="100" data-act="spkvol" data-did="' + d.id + '" aria-label="' + esc(d.name) + ' volume"', cap) +
    '<span class="chk-pct">' + shownVol + '%</span>' + speakerLockBtnHtml(d.id, cap) + '</div>' +
    '<div class="eyebrow">Audio mode</div><div class="mode-tags" style="margin:8px 0 14px">' + tags + '</div>' +
    '<div class="eyebrow">Sound</div>' +
    '<div class="pspk-list">' +
      '<div class="pspk-row" data-act="openspkdsp" data-gid="' + (g?.id ?? '') + '" data-did="' + d.id + '" data-tab="sound"><span>EQ</span><span class="dim">' + esc(dsp.eqShort) + ' ›</span></div>' +
      '<div class="pspk-row" data-act="openspkdsp" data-gid="' + (g?.id ?? '') + '" data-did="' + d.id + '" data-tab="sound"><span>Tone (bass / treble)</span><span class="dim">' + esc(dsp.toneShort) + ' ›</span></div>' +
      '<div class="pspk-row" data-act="openspkdsp" data-gid="' + (g?.id ?? '') + '" data-did="' + d.id + '" data-tab="sound"><span>Balance</span><span class="dim">' + esc(dsp.balShort) + ' ›</span></div>' +
      '<div class="pspk-row" data-act="openspkdsp" data-gid="' + (g?.id ?? '') + '" data-did="' + d.id + '" data-tab="sound"><span>Trim</span><span class="dim">' + esc(dsp.trimShort) + ' ›</span></div>' +
      '<div class="pspk-row" data-act="openspkdsp" data-gid="' + (g?.id ?? '') + '" data-did="' + d.id + '" data-tab="sound"><span>Loudness</span><span class="dim">' + esc(dsp.loudShort) + ' ›</span></div>' +
    '</div>' +
    '<div class="eyebrow" style="margin-top:14px">Calibration &amp; timing</div>' +
    '<div class="pspk-list">' +
      '<div class="pspk-row" data-act="openspkdsp" data-gid="' + (g?.id ?? '') + '" data-did="' + d.id + '" data-tab="timing"><div><b>Delay</b><small>Keeps this speaker in sync with the zone</small></div><span class="dim">' + delay + ' ms ›</span></div>' +
      '<div class="pspk-row" data-act="openspkdsp" data-gid="' + (g?.id ?? '') + '" data-did="' + d.id + '" data-tab="timing"><div><b>Calibration</b><small>Measured timing profile</small></div><span class="dim">Open ›</span></div>' +
    '</div></div>';
}

export function queueTabsHtml(S, I, isPhone) {
  const qs = S.qstate?.queues || [activeQueueObj(S)];
  const cur = activeQueueObj(S);
  return '<div class="q-tabs-bar"><div class="q-tabs-scroll">' +
    qs.map(q => '<button type="button" class="q-tab' + (q.id === cur.id ? ' on' : '') + (q.isJukebox ? ' jb' : '') + '" data-act="selqueue" data-qid="' + esc(q.id) + '" data-qmenu="' + esc(q.id) + '">' +
      (q.isJukebox ? '<span class="jb-badge">JUKEBOX</span>' : '<span class="q-dot' + (q.playing ? ' live' : '') + '"></span>') +
      (q.locked ? lockSvg(12) + ' ' : '') + '<b>' + esc(q.name) + '</b> <span class="dim">' + (q.deviceIds?.length || 0) + ' dev</span></button>').join('') +
    '<button type="button" class="q-tab add" data-act="newqueue">+ New queue</button></div>' +
    (S.newQueueOpen ? '<div class="q-newform"><input type="text" data-newq maxlength="60" placeholder="Queue name" aria-label="New queue name"><button type="button" class="btn pri sm" data-act="newqueuecreate">Create</button><button type="button" class="btn sm ghost" data-act="newqueuecancel">Cancel</button></div>' : '') +
    // HWMP-122 (Trevor, Dec 20 2026): Rename and Close queue sit together in one action group at the right end of the queue tab row
    // (Close queue used to wrap onto its own line under Pause all, and Rename floated alone), both as the standard glass pill.
    '<div class="q-acts5"><button type="button" class="btn sm ghost qpill5" data-act="renamequeue" data-qid="' + esc(cur.id) + '" title="Rename this queue">' + I('pencil', 14) + 'Rename</button>' +
    ((S.qstate?.queues?.length || 0) > 1 ? '<button type="button" class="btn sm ghost qpill5" data-act="closequeue" data-qid="' + esc(cur.id) + '">' + I('x', 14) + 'Close queue</button>' : '') + '</div>' +
    '</div>';
}

export function sceneRecipeCardHtml(s) {
  const r = s.recipe || {};
  const summary = s.summary || (s.members?.filter(m => m.enabled).length ? s.members.filter(m => m.enabled).length + ' device' + (s.members.filter(m => m.enabled).length === 1 ? '' : 's') : 'Saved scene');
  const chips = [];
  if (r.volumeLock) chips.push(lockSvg(11) + ' Volume Lock');
  if (r.zoneLock) chips.push(lockSvg(11) + ' Zone Lock');
  if (r.fadeInSec > 0) chips.push('Fade-in ' + Math.max(1, Math.round(r.fadeInSec / 60)) + 'm');
  if (r.sleepMin > 0) chips.push('Sleep ' + r.sleepMin + 'm');
  return '<div class="card sc-recipe">' +
    '<h3 class="sc-title">' + esc(s.name) + '</h3>' +
    '<div class="sc-sum">' + esc(summary) + '</div>' +
    (chips.length ? '<div class="sc-chips">' + chips.map(c => '<span class="sc-chip">' + c + '</span>').join('') + '</div>' : '') +
    '<div class="sc-acts"><button type="button" class="btn pri sm" data-act="scene" data-id="' + s.id + '">Run</button>' +
    '<button type="button" class="btn ghost sm" data-act="editscene" data-id="' + s.id + '">Edit</button></div></div>';
}

// Dec 25 2026 (Trevor, t4128u/t4129u: "We need a volume slider in the queue cards too" / "I keep having to bounce around looking for the volume"):
// the same Queue volume slider as the Devices sheet (native range, data-act=qvol + data-qid, so a drag changes only that queue's volume),
// shown along the bottom of each queue card and on the opened queue page (phone and desktop).
// data-act="qvolrow" on the bar: a tap on the bar's label or padding is not a tap on the card, so it does not open the queue.
export function queueVolBarHtml(q, cls = '') {
  const v = Math.round(q?.volume || 0);
  return '<div class="chk-vbar qv5-bar' + (cls ? ' ' + cls : '') + '" data-act="qvolrow">' +
    '<span class="chk-vlbl">Queue volume</span>' +
    '<input type="range" class="pm-rng" min="0" max="100" value="' + v + '" data-act="qvol" data-qid="' + esc(q.id) + '" aria-label="' + esc('Queue volume: ' + q.name) + '"' + rangeFillStyle(v) + '>' +
    '<span class="chk-pct">' + v + '%</span></div>';
}
// Opened queue page: the bar for the queue being viewed (the viewed queue is the active queue).
export function queueDetailVolHtml(S) { return queueVolBarHtml(activeQueueObj(S), 'qd5-vol'); }

// Styles live here (not premium.css) so this change stays in one file. Added once, after the page stylesheets.
const QV5_CSS = `
html.pm .qv5-bar{cursor:default;touch-action:manipulation}
html.pm .qc5 > .qc5-vol{margin:0;padding:6px 10px;border-radius:12px;gap:10px;position:relative;z-index:1}
html.pm .qc5 > .qc5-vol .chk-vlbl{font-size:12px;white-space:nowrap}
html.pm .qc5 > .qc5-vol .chk-pct{margin:0;min-width:34px}
/* Desktop queue cards are ~275 px wide: the label and % share the first line, the slider gets the whole second line. */
html.pm:not(.handset) .qc5 > .qc5-vol{flex-wrap:wrap!important;row-gap:2px}
html.pm:not(.handset) .qc5 > .qc5-vol .chk-vlbl{flex:1 1 auto}
html.pm:not(.handset) .qc5 > .qc5-vol > .ft-wrap,html.pm:not(.handset) .qc5 > .qc5-vol > input.pm-rng{flex:1 1 100%;order:3;width:100%}
html.pm .qd5-vol{margin:2px 0 12px;padding:8px 12px}
html.pm:not(.handset) .qd5-vol{max-width:520px}
html.pm.handset .qd5-vol{margin:0 0 10px}
/* Narrow phones (about 320-360 px): label and % on the first line, slider with its - / + on the second, so the slider stays usable. */
@media (max-width:370px){
html.pm.handset .qv5-bar{flex-wrap:wrap!important;row-gap:2px}
html.pm.handset .qv5-bar .chk-vlbl{flex:1 1 auto}
html.pm.handset .qv5-bar > .ft-wrap,html.pm.handset .qv5-bar > input.pm-rng{flex:1 1 100%;order:3;width:100%}
}
`;
if (typeof document !== 'undefined' && !document.getElementById('qv5-css')) {
  const st = document.createElement('style'); st.id = 'qv5-css'; st.textContent = QV5_CSS;
  (document.head || document.documentElement).appendChild(st);
}

// HWMP-123 (Trevor, Dec 21 2026, t3640u/t3641u: "Should we just make queue cards that open into the actual queue?" "Yes"):
// the Queues page opens on a card grid of all queues (like Zones); a card opens that queue's full-width Up next view.
// Card: cover art of what the queue plays, queue name, now playing (or "N songs · Idle"), speaker count pill, quick Play/Pause, and ••• menu.
// ctx = { I, artOf, isRadio, plural }
export function queueCardHtml(q, n, ctx) {
  const { I } = ctx;
  const it = n?.item || null;
  const playing = n ? n.state === 'playing' : !!q.playing;
  const title = n ? (ctx.isRadio(it) ? (n.liveSong || n.liveTitle || it?.title || '') : (it?.title || n.liveSong || n.liveTitle || '')) : (q.nowTitle || '');
  const artist = n ? (n.liveArtist && ctx.isRadio(it) ? n.liveArtist : (it?.artist || n.liveArtist || '')) : (q.nowArtist || '');
  const cnt = q.trackCount || 0;
  const songs = cnt + ' song' + (cnt === 1 ? '' : 's');
  const cover = n && title ? ctx.artOf(n) : '';
  const art = cover
    ? '<div class="qc5-art" data-gk="album" data-gn="' + esc(it?.album || title) + '" data-ga="' + esc(artist) + '" style="--cover:' + cover + '"></div>'
    : '<div class="qc5-art ph">' + I('queue', 26) + '</div>';
  const pp = '<button type="button" class="ibtn qc5-pp' + (playing ? ' on' : '') + '" data-act="qcardpp" data-qid="' + esc(q.id) + '" data-playing="' + (playing ? '1' : '0') + '" data-state="' + esc(n?.state || q.state || '') + '"' +
    (cnt || title ? '' : ' disabled') + ' title="' + (playing ? 'Pause' : 'Play') + ' ' + esc(q.name) + '" aria-label="' + (playing ? 'Pause' : 'Play') + ' ' + esc(q.name) + '">' + I(playing ? 'pause' : 'play', 16) + '</button>';
  // Dec 26 2026 (Trevor, t4265u/t4266u): Skip beside the card's Play/Pause, same round control. Skips this queue only (zoneId).
  const skip = '<button type="button" class="ibtn qc5-skip" data-act="qcardskip" data-qid="' + esc(q.id) + '"' +
    (cnt || title ? '' : ' disabled') + ' title="Skip ' + esc(q.name) + '" aria-label="Skip to next in ' + esc(q.name) + '">' + I('next', 16) + '</button>';
  return '<div class="card qc5' + (playing ? ' live' : '') + '" role="button" tabindex="0" data-act="openqueue" data-qid="' + esc(q.id) + '" data-qmenu="' + esc(q.id) + '" aria-label="Open queue ' + esc(q.name) + '">' +
    (cover ? '<div class="qc5-bg" aria-hidden="true" style="--cover:' + cover + '"></div><div class="qc5-veil" aria-hidden="true"></div>' : '') +
    '<div class="qc5-top"><span class="qc5-name">' + (q.isJukebox ? '<span class="jb-badge">JUKEBOX</span> ' : '') + (q.locked ? lockSvg(12) + ' ' : '') + '<b>' + esc(q.name) + '</b></span>' +
    '<button type="button" class="ibtn sm qc5-menu" data-act="queuemenu" data-qid="' + esc(q.id) + '" title="Queue options" aria-label="Options for ' + esc(q.name) + '" aria-haspopup="menu">' + I('dots', 16) + '</button></div>' +
    '<div class="qc5-now">' + art + '<div class="qc5-tx"><small>' + (playing ? '<i class="qc5-live"></i>Now playing' : title ? 'Paused' : 'Idle') + '</small><b>' + (title ? esc(title) : esc(cnt ? songs : 'Nothing queued')) + '</b>' +
    '<small class="qc5-ar">' + (title && artist ? esc(artist) : esc(title ? songs : '')) + '</small></div></div>' +
    '<div class="qc5-foot"><button type="button" class="qc5-spk" data-act="qcardspk" data-qid="' + esc(q.id) + '" title="Choose speakers for ' + esc(q.name) + '" aria-label="Choose speakers for ' + esc(q.name) + ' (' + plural0(spk0(q), ctx) + ')" aria-haspopup="dialog">' + I('rooms', 13) + '<span>' + plural0(spk0(q), ctx) + '</span><span class="qc5-spkchev" aria-hidden="true">' + I('down', 12) + '</span></button><span class="qc5-sp"></span>' + skip + pp + '</div>' +
    queueVolBarHtml(q, 'qc5-vol') + '</div>';
}
function spk0(q) { return (q.deviceIds || []).length; }
function plural0(n, ctx) { return n === 0 ? '0 devices' : ctx.plural(n, 'device'); }
export function queueCardsHtml(S, ctx) {
  const qs = S.qstate?.queues || [activeQueueObj(S)];
  return '<div class="qc5-grid">' + qs.map(q => queueCardHtml(q, S.qNow?.[q.id] || null, ctx)).join('') +
    '<div class="card qc5 qc5-add" role="button" tabindex="0" data-act="newqueue">' + ctx.I('plus', 22) + '<span>New queue</span></div></div>';
}
