// WavWiz Premium r5 Library › Inputs: Input settings popover / sheet (render desktop-audio-input-settings, phone-audio-input-settings(-2))
// and "Turn on another input", on the real inputs API: GET /inputs, PUT /inputs/{id} {name, enabled, gainDb, turntable, autoStart, liveSource,
// localMode, syncSpeakers, spareOutput}, POST /inputs/{id}/stop {pausePc}. "When you stop" is kept per browser (pm.inStopPause) and sent with Stop.
// HWMP-118 (Trevor, Dec 20 2026): Library > Inputs cards redesigned so the name is never squeezed into a narrow column.
// Top row: type icon + type badge (Audio loopback / Mic input / Line-in -> server) on the left, status pill + settings gear on the right.
// Body: the name across the full card width (max 2 lines, ellipsis) + one-line subtitle saying what it sends to the server. Bottom: full-width meter + actions.
export const INPUTS_INTRO = 'Inputs stream live audio, like a PC’s audio loopback (what that PC plays) or a microphone, from a PC running WavWiz Player to the WavWiz server and your zones. Admins set them up with the gear on each input.';
/** Pure: an input is shown as playable only while it is turned on (and, for a microphone, made a live source). */
export function inputPlayable(x) { return !!x && x.enabled !== false && !(x.kind === 'mic' && (x.muted || x.liveSource === false)); }
/** Pure: inputs listed on Library > Inputs (desktop and phone): only inputs that are turned on. */
export function inputsShown(list) { return (list || []).filter(x => x && x.enabled !== false); }
const pcOf = x => x.pc || x.pcName || String(x.source || '').split(' · ')[0] || '';
export function inputTypeBadge(x) { return x.kind === 'loopback' ? 'Audio loopback → server' : x.kind === 'mic' ? 'Mic input → server' : 'Line-in → server'; }
export function inputTitle(x) { return String(x.name || '').replace(/\s*\(what you hear\)\s*$/i, ''); }
export function inputSubtitle(x) {
  const pc = pcOf(x), on = pc ? ' on ' + pc : '';
  let s = x.kind === 'loopback' ? 'Audio loopback to server · Captures what plays' + on
    : x.kind === 'mic' ? 'Microphone input to server' + (pc ? ' · ' + pc : '')
    : (x.kind === 'spdif' ? 'S/PDIF input' : 'Line-in') + ' to server' + (pc ? ' · ' + pc : '');
  if (x.turntable) s += ' · Turntable mode on';
  return s;
}
/**
 * One Inputs card. o = { I, esc, adm, zoneName }.
 * A microphone that is turned on but Muted (Announce only) shows "Muted" and no Play buttons: it cannot stream to the zones.
 */
export function inputCardHtml(x, o) {
  const { I, esc } = o, id = esc(x.id), playable = inputPlayable(x), muted = x.kind === 'mic' && !playable && x.enabled !== false;
  const lv = x.peakDb == null || !playable ? 0 : Math.max(0, Math.min(1, (x.peakDb + 60) / 60));
  const meter = '<div class="meter" aria-hidden="true">' + Array.from({ length: 14 }, (_, i) => '<i style="height:' + Math.round(10 + (i / 13 <= lv ? 80 * lv * (0.7 + 0.3 * Math.sin(i * 1.7) ** 2) : 0)) + '%"></i>').join('') + '</div><div class="mrow"><span>−60</span><span>−18</span><span>0 dB</span></div>';
  const status = x.playing && playable ? '<span class="chip teal"><span class="dot"></span>Live</span>' : x.error ? '<span class="chip warn">Problem</span>' : muted ? '<span class="chip in5muted" title="Announce only">Muted</span>' : '<span class="chip">Idle</span>';
  const title = inputTitle(x);
  const acts = !playable ? '<div class="in5note">' + (muted ? 'Muted for Announce only. An administrator can make it a live source in Input settings.' : 'This input is turned off.') + '</div>'
    : '<div class="acts"><span class="btn sm' + (x.playing ? ' pri' : '') + '" role="button" tabindex="0" data-act="inplay" data-id="' + id + '">' + (x.playing ? 'Playing' + (o.queueName ? ' · ' + esc(o.queueName) : '') : 'Play') + '</span>' + (x.playing ? '<span class="btn sm ghost" role="button" tabindex="0" data-act="instop" data-id="' + id + '">Stop</span>' : '') + '</div>';
  return '<div class="glass in in5' + (x.playing && playable ? ' live' : '') + (playable ? '' : ' off') + '" data-inkind="' + esc(x.kind || '') + '" data-inid="' + id + '">' +
    '<div class="in5top"><div class="ic">' + I(x.kind === 'mic' ? 'mic' : 'sound', 18) + '</div><span class="in5badge">' + esc(inputTypeBadge(x)) + '</span><span class="in5sp"></span>' + status +
    (o.adm ? '<span class="ibtn sm" role="button" tabindex="0" title="Input settings" aria-label="Input settings for ' + esc(title) + '" data-act="inset" data-id="' + id + '">' + I('sliders', 16) + '</span>' : '') + '</div>' +
    '<div class="in5body"><b title="' + esc(title) + '">' + esc(title) + '</b><small>' + esc(inputSubtitle(x)) + '</small></div>' +
    meter + (x.error ? '<div class="nt bad">' + esc(x.error) + '</div>' : '') + acts + '</div>';
}
export function installInp5(ctx) {
  // HWMP-118: the redesigned Inputs card styles live in their own stylesheet (inputs118.css).
  if (typeof document !== 'undefined' && !document.querySelector('link[href="/premium/inputs118.css"]')) { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/premium/inputs118.css'; document.head.append(l); }
  const { S, api, esc, toast, panel, refresh } = ctx;
  const find = id => S.inputs.find(x => String(x.id) === String(id));
  const sw = (on, k, l) => '<span class="sw' + (on ? ' on' : '') + '" role="switch" tabindex="0" aria-checked="' + !!on + '" aria-label="' + esc(l) + '" data-i5="' + k + '"></span>';
  const setList = v => { S.inputs = Array.isArray(v) ? v : (v?.inputs || S.inputs); };
  async function patch(id, body) { try { setList(await api('/inputs/' + encodeURIComponent(id), { method: 'PUT', body })); return true; } catch (e) { toast(e.message, true); return false; } }
  const mark = pn => { pn.p.classList.add('inp5'); pn.p.querySelector('.pm-sheet-c')?.classList.add('inp5'); pn.body.classList.add('accf'); };
  function settings(id, at) {
    const pn = panel('Input settings', at); mark(pn);
    const paint = () => {
      const x = find(id); if (!x) { pn.body.innerHTML = '<div class="nt">This input is gone (its PC disconnected).</div>'; return; }
      pn.p.querySelector('.pm-pn-h b').textContent = 'Input settings · ' + x.name;
      const g = x.gainDb ?? 0, max = x.maxGainDb ?? 12, min = -12, p = Math.round((g - min) / (max - min) * 100), outs = x.outputs || [];
      const outName = oid => outs.find(o => o.id === oid)?.name || 'Pick an output';
      const stopPause = localStorage.getItem('pm.inStopPause') === '1';
      pn.body.innerHTML = '<div class="lb2">Display name</div><input class="pm-pn-in" data-i5n maxlength="40" value="' + esc(x.name === x.defaultName ? '' : x.name) + '" placeholder="' + esc(x.defaultName || '') + '" aria-label="Display name"><div class="sm">Shown in the Library, Now Playing and the queue. Leave empty to go back to the device name.</div>' +
        '<div class="i5g"><span class="sm">Gain</span><div class="track grow" data-i5r role="slider" tabindex="0" aria-label="Gain" aria-valuemin="' + min + '" aria-valuemax="' + max + '" aria-valuenow="' + g + '" data-min="' + min + '" data-max="' + max + '"><i style="width:' + p + '%"></i><b style="left:' + p + '%"></b></div><b class="i5gv">' + (g > 0 ? '+' : '') + g + ' dB</b></div>' +
        (x.kind === 'mic' ? '<div class="lb2">Mode</div><div class="seg full"><span' + (x.liveSource ? ' class="on"' : '') + ' data-i5="live" data-v="1">Live source</span><span' + (x.liveSource ? '' : ' class="on"') + ' data-i5="live" data-v="0">Muted (for Announce)</span></div>' : '') +
        (x.kind === 'aux' ? '<div class="i5t"><div class="grow"><b>Turntable mode</b><small>Start when the needle drops</small></div>' + sw(x.turntable, 'tt', 'Turntable mode') + '</div>' + (x.turntable ? '<div class="i5t"><div class="grow"><b>Start automatically</b><small>Plays when the record starts</small></div>' + sw(x.autoStart, 'auto', 'Start automatically') + '</div>' : '') + (x.phonoLow ? '<div class="nt">The level is very low: is the turntable’s phono preamp on?</div>' : '') : '') +
        (x.kind === 'loopback' ? '<div class="lb2">This PC’s sound (loopback) · playback on ' + esc(x.pc || 'this PC') + '</div>' + [['sync', 'Sync with WavWiz', 'The PC’s own speakers play the synced copy.'], ['realtime', 'Real time', 'No added delay on this PC; other zones play it synced.']].map(([k, t, d]) =>
            '<div class="s5rad' + ((x.localMode || 'realtime') === k ? ' on' : '') + '" role="radio" tabindex="0" aria-checked="' + ((x.localMode || 'realtime') === k) + '" data-i5="mode" data-v="' + k + '"><span class="rb"></span><div><b>' + t + '</b><small>' + d + '</small></div></div>').join('') +
          (x.localMode === 'sync' && outs.length ? '<div class="inp i5sel" role="button" tabindex="0" data-i5="spk">Play synced on: ' + esc(outName(x.syncSpeakers)) + '</div><div class="inp i5sel" role="button" tabindex="0" data-i5="spare">Spare output (captured): ' + esc(outName(x.spareOutput)) + '</div>' : '') + (x.syncNote ? '<div class="nt">' + esc(x.syncNote) + '</div>' : '') +
          '<div class="i5t"><div class="grow"><b>When you stop</b></div><div class="seg"><span' + (stopPause ? '' : ' class="on"') + ' data-i5="stopmode" data-v="0">Stop</span><span' + (stopPause ? ' class="on"' : '') + ' data-i5="stopmode" data-v="1">Pause PC audio &amp; stop</span></div></div>' : '') +
        (x.bluetooth ? '<div class="sm" style="margin-top:10px">Bluetooth headset mics switch the headset to call quality while open.</div>' : '') +
        '<div class="pf"><button type="button" class="btn sm ghost" data-i5="off">Turn off this input</button><button type="button" class="btn sm pri" data-i5="done">Done</button></div>';
      pn.fit();
    };
    const saveName = async () => { const inp = pn.body.querySelector('[data-i5n]'); if (!inp) return; const x = find(id), nv = inp.value.trim(); const cur = x.name === x.defaultName ? '' : x.name; if (nv === cur) return; await patch(id, { name: nv ? nv : null }); };
    pn.body.addEventListener('focusout', e => { if (e.target.matches('[data-i5n]')) saveName(); });
    pn.body.addEventListener('keydown', e => { if (e.target.matches('[data-i5n]') && e.key === 'Enter') { e.preventDefault(); saveName().then(paint); return; }
      const tr = e.target.closest('[data-i5r]'); if (tr) { const d = { ArrowRight: 0.5, ArrowUp: 0.5, ArrowLeft: -0.5, ArrowDown: -0.5 }[e.key]; if (!d) return; e.preventDefault(); const x = find(id); patch(id, { gainDb: Math.max(+tr.dataset.min, Math.min(+tr.dataset.max, (x.gainDb || 0) + d)) }).then(() => { paint(); pn.body.querySelector('[data-i5r]')?.focus(); }); return; }
      const b = e.target.closest('[data-i5]'); if (b && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); b.click(); } });
    pn.body.addEventListener('pointerdown', ev => { const tr = ev.target.closest('[data-i5r]'); if (!tr) return; ev.preventDefault(); const a = +tr.dataset.min, b = +tr.dataset.max;
      const val = e => { const r = tr.getBoundingClientRect(); return Math.round((a + Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * (b - a)) * 2) / 2; };
      const mv = e => { const x = val(e), p = (x - a) / (b - a) * 100; tr.querySelector('i').style.width = p + '%'; tr.querySelector('b').style.left = p + '%'; pn.body.querySelector('.i5gv').textContent = (x > 0 ? '+' : '') + x + ' dB'; };
      const up = e => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); patch(id, { gainDb: val(e) }).then(paint); };
      addEventListener('pointermove', mv); addEventListener('pointerup', up); mv(ev); });
    pn.body.onclick = async ev => {
      const el = ev.target.closest('[data-i5]'); if (!el) return; const k = el.dataset.i5, x = find(id); if (!x) return;
      if (k === 'done') { await saveName(); pn.close(); refresh(); return; }
      if (k === 'live') { if (await patch(id, { liveSource: el.dataset.v === '1' })) paint(); return; }
      if (k === 'tt') { if (await patch(id, { turntable: !x.turntable })) paint(); return; }
      if (k === 'auto') { if (await patch(id, { autoStart: !x.autoStart })) paint(); return; }
      if (k === 'mode') { if (await patch(id, { localMode: el.dataset.v })) paint(); return; }
      if (k === 'stopmode') { localStorage.setItem('pm.inStopPause', el.dataset.v); paint(); return; }
      if (k === 'spk' || k === 'spare') return ctx.menu(ev.clientX, ev.clientY, [{ h: k === 'spk' ? 'Play synced on' : 'Spare output' }, ...(x.outputs || []).map(o => ({ label: o.name + (o.headset ? ' (headset)' : '') + ((k === 'spk' ? x.syncSpeakers : x.spareOutput) === o.id ? '  ✓' : ''), run: async () => { if (await patch(id, { [k === 'spk' ? 'syncSpeakers' : 'spareOutput']: o.id })) paint(); } }))]);
      if (k === 'off') { if (await patch(id, { enabled: false })) { toast(x.name + ' turned off'); pn.close(); refresh(); } }
    };
    paint();
  }
  // "Turn on another input": every input a connected WavWiz Player offers that is still off
  function turnOn(at) {
    const pn = panel('Turn on another input', at); mark(pn);
    const paint = () => {
      const off = S.inputs.filter(x => !x.enabled);
      pn.body.innerHTML = (off.length ? off.map(x => '<div class="a5r"><div class="grow"><b>' + esc(x.name) + '</b><small>' + esc(x.source || x.pc || '') + (x.note && x.note !== 'monitor' ? ' · ' + esc(x.note) : '') + '</small></div><button type="button" class="btn sm pri" data-on="' + esc(x.id) + '">Turn on</button></div>').join('')
        : '<div class="nt">' + (S.inputsNote ? esc(S.inputsNote) : 'Every input the connected PCs offer is already on. Inputs come from PCs running WavWiz Player: Aux in, S/PDIF, microphones and This PC · Speakers.') + '</div>') + '<div class="pf"><button type="button" class="btn sm ghost" data-close>Close</button></div>';
      pn.fit();
    };
    pn.body.onclick = async ev => { if (ev.target.closest('[data-close]')) return pn.close(); const b = ev.target.closest('[data-on]'); if (!b) return; b.disabled = true; if (await patch(b.dataset.on, { enabled: true })) { toast('Input turned on'); refresh(); } paint(); };
    paint();
  }
  const stopBody = x => x?.kind === 'loopback' && localStorage.getItem('pm.inStopPause') === '1' ? { pausePc: true } : {};
  return { settings, turnOn, stopBody };
}
