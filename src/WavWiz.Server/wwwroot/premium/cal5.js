// WavWiz Premium Phase 3: redesigned Calibrate speakers (desktop popover + phone slide-up sheet),
// direct in-app phone calibration on HTTPS (no QR loop, no redundant HTTPS cert setup),
// desktop QR + Copy link, server-side AirPlay/Sonos chirp playback, auto-resume, and plain-language errors.
import { isLowConfidence, confText, RATE_WORD, earStartMs, micLevelPct } from '/js/calibrate.js';
import { openMicFirst, requestMicSync, buildPlan, guideGroups, guideText } from '/js/calmic-core.js';
import { rms } from '/js/calerrors.js';
import { OffsetEstimator, pairClocks } from '/js/roomsched.js';
import { liveSocket } from '/js/wsconn.js';
import {
  phoneCalMode, friendlyCalError, buildStepItems,
  calStartHtml, calPhoneDirectHtml, calPhoneHttpsHtml, calDesktopQrHtml, premiumCalUrl,
  calProgressHtml, calErrorHtml, calResultsHtml
} from './cal5-ui.js';

// ---------------------------------------------------------------- HWMP-114: the desktop QR / link opens Premium's built-in phone calibration
/** fetch wrapper for a phone that came in through the QR link code (no Premium sign-in needed; calibration endpoints only). */
export function linkApi(token) {
  return async (path, opts = {}) => {
    const headers = { 'X-WavWiz-Cal': token };
    const init = { method: opts.method || 'GET', headers, credentials: 'same-origin', cache: 'no-store' };
    if (opts.body !== undefined) { headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(opts.body); }
    let r;
    try { r = await fetch('/api/v1' + path, init); } catch { throw new Error('Cannot reach the WavWiz server. Check that it is running and you are on the home Wi-Fi.'); }
    let data = null; const text = await r.text(); try { data = text ? JSON.parse(text) : null; } catch { }
    if (!r.ok) throw Object.assign(new Error((data && data.error) || ('Unexpected answer from the server (' + r.status + ').')), { status: r.status, data });
    return data;
  };
}

function linkHello(token, state) {
  try { fetch('/api/v1/calibration/phone-link/' + encodeURIComponent(token) + '/hello', { method: 'POST', keepalive: true, credentials: 'same-origin', headers: { 'X-WavWiz-Cal': token, 'Content-Type': 'application/json' }, body: JSON.stringify({ state }) }).catch(() => {}); } catch { }
}

/**
 * A phone opened /?cal=CODE (the desktop "Use your phone" QR code or copied link): show Premium's built-in phone calibration full page,
 * without starting the rest of the app (so this phone never joins as a speaker before the microphone opens - the 0.2.4 iOS bug).
 * Works in Safari and in the Home Screen app, signed in or not (the link code authorizes the calibration calls).
 */
export async function startLinkedCalibration(root, code) {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const I = (n, sz) => '<svg class="i"' + (sz ? ' style="width:' + sz + 'px;height:' + sz + 'px"' : '') + '><use href="#i-' + n + '"/></svg>';
  const phone = /iPhone|iPod|Android.+Mobile/i.test(navigator.userAgent) || matchMedia('(max-width: 600px)').matches;
  if (phone) document.documentElement.classList.add('handset');
  document.documentElement.classList.add('pm');
  document.title = 'WavWiz · Device calibration';
  const sp = await fetch('/premium/sprite.svg').then(r => r.text()).catch(() => ''); const d = document.createElement('div'); d.style.display = 'none'; d.innerHTML = sp; document.body.prepend(d);
  root.innerHTML = '<div class="c5linkpage"><div class="c5linkhd"><img src="/premium/art/emblem.svg" alt=""><b>Device calibration</b></div><div class="glass c5linkcard r5 cal5" id="c5linkhost"></div><div class="c5linkft"><a href="/">Open WavWiz</a></div></div>';
  const host = root.querySelector('#c5linkhost');
  const toast = (msg, bad) => {
    msg = String(msg ?? ''); if (!msg) return;
    let st = document.getElementById('pm-toasts'); if (!st) { st = document.createElement('div'); st.id = 'pm-toasts'; st.setAttribute('role', 'status'); document.body.append(st); }
    const t = document.createElement('div'); t.className = 'pm-toast' + (bad ? ' bad' : ''); t.textContent = msg; st.append(t); setTimeout(() => t.remove(), bad ? 6500 : 3800);
  };
  const note = (title, body) => { host.innerHTML = '<div class="c5card"><div class="c5banner warn"><b>' + esc(title) + '</b><span>' + esc(body) + '</span></div></div>'; };
  if (!/^[A-Za-z0-9]{6}$/.test(code || '')) return note('Calibration link missing', 'Scan the QR code on the PC again (Settings › Devices & zones › Calibration › Phone).');
  const api = linkApi(code);
  let plan;
  try { plan = await api('/calibration/phone-link/' + encodeURIComponent(code) + '/plan'); }
  catch (e) { return note('This calibration link has expired', 'Open Calibration on the PC again and scan the new QR code.'); }
  const ref = plan.reference && plan.reference.id ? plan.reference : null;
  const spk = Array.isArray(plan.speakers) ? plan.speakers : [];
  const dev = x => ({ id: x.id, name: x.name, connected: x.connected !== false, outputs: [{ active: true }], playerId: '' });
  const S = { devices: [...(ref ? [dev(ref)] : []), ...spk.map(dev)], groups: (plan.zones || []).map(z => ({ id: z.id, name: z.name, referenceId: z.referenceId, deviceIds: [] })) };
  // zone membership is not in the plan; the desktop scope (zone) already limits plan.speakers, and its checklist pick is applied below
  const panel = () => ({ p: host, body: host, fit: () => {}, inline: true, close: () => { host.innerHTML = '<div class="c5card"><div class="c5banner ok"><b>Calibration closed</b><span>You can close this page, or open Calibration on the PC again for a new link.</span></div></div>'; linkHello(code, 'done'); } });
  const cal = installCal5({ S, api, esc, I, toast, isPhone: () => phone, panel, refresh: () => {}, menu: () => {}, goHttps: () => {}, linkToken: code });
  host.classList.add('c5inline');
  await cal.openLink({ token: code, refId: plan.refId ?? ref?.id ?? null, picked: Array.isArray(plan.picked) ? plan.picked : null, quality: plan.quality, testVolume: plan.testVolume, scope: plan.scope });
  addEventListener('pagehide', () => linkHello(code, 'left'));
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

export function installCal5(ctx) {
  const { S, esc, I, toast, isPhone, panel, refresh, goHttps } = ctx;
  // HWMP-114: a phone that opened the desktop QR link (/?cal=CODE) is not signed in to Premium; the link code authorizes calibration calls
  // (X-WavWiz-Cal header, ?cal= on the clock WebSocket) exactly like the old mic-only page did.
  const linkToken = ctx.linkToken || null;
  const api = linkToken ? linkApi(linkToken) : ctx.api;
  let live = null;   // active panel's cleanup (polling timers, mic tracks, session end)
  const end = () => { const l = live; live = null; l?.(); };
  const online = () => S.devices.filter(z => z.connected && (z.outputs || []).some(o => o.active));
  const btn = (t, k, c = '') => '<button type="button" class="btn sm ' + c + '" data-c5="' + k + '">' + t + '</button>';
  const mark = pn => { pn.p.classList.add('r5', 'cal5'); pn.p.querySelector('.pm-sheet-c')?.classList.add('r5', 'cal5'); };
  const calErr = m => friendlyCalError(m).body;
  const openHttpsSettings = pn => { end(); pn?.close(); goHttps?.(); };

  async function copyUrlText(url) {
    try { await navigator.clipboard.writeText(url); toast('Calibration link copied'); return true; }
    catch { toast('Could not copy link', true); return false; }
  }

  // Live PC mic level over /ws (renewed every 20 s)
  function micMeter(root, getSel) {
    let sock = null, t = 0, cur = '';
    const paint = x => {
      const sel = getSel(); if (!sel || x?.playerId !== sel.pc || x?.micId !== sel.mic) return;
      const el = root.querySelector('.c5mtr'); if (!el) return;
      const v = micLevelPct(x.db);
      el.querySelector('i').style.width = v + '%'; el.setAttribute('aria-valuenow', v);
      const tx = root.querySelector('.c5mtv'); if (tx) tx.textContent = x.db > -90 ? Math.round(x.db) + ' dB' : 'silent';
    };
    const on = v => { const sel = getSel(); clearTimeout(t); if (!sel) return; api('/calibration/pc-mics/level', { method: 'POST', body: { playerId: sel.pc, micId: sel.mic, on: v } }).catch(() => {}); if (v) t = setTimeout(() => on(true), 20000); };
    const sync = () => { const sel = getSel(), k = sel ? sel.pc + '|' + sel.mic : ''; if (k === cur) return; if (cur) { const [pc, mic] = cur.split('|'); api('/calibration/pc-mics/level', { method: 'POST', body: { playerId: pc, micId: mic, on: false } }).catch(() => {}); } cur = k; if (k) on(true); };
    try { sock = liveSocket('/ws', { onMessage: ev => { let m; try { m = JSON.parse(ev.data); } catch { return; } if (m.type === 'miclevel') paint(m.data); } }); } catch { }
    return { sync, stop: () => { clearTimeout(t); if (cur) { const [pc, mic] = cur.split('|'); api('/calibration/pc-mics/level', { method: 'POST', body: { playerId: pc, micId: mic, on: false } }).catch(() => {}); } cur = ''; try { sock?.close?.(); } catch { } } };
  }

  // ------------------------------------------------------------ 1. start screen (reference, speakers, mic, thorough, test volume)
  // HWMP-108: Settings › Zones & speakers shows the same calibration flow INLINE in its one Calibration card (no popover). The inline
  // host behaves like a panel: "Close" / "Cancel" go back to the inline start screen instead of removing a popover.
  let inl = null;   // { host }
  function inlinePanel(host) {
    host.classList.add('r5', 'cal5', 'c5inline');
    return { p: host, body: host, fit: () => {}, inline: true, close: () => { host.__c5mounted = false; mountInline(host); } };
  }
  async function mountInline(host) {
    if (!host || host.__c5mounted) return;
    host.__c5mounted = true;
    end();
    inl = { host };
    let prefs = {}; try { prefs = await api('/settings'); } catch { }
    if (!host.isConnected || inl?.host !== host) return;
    await open(null, null, inlinePanel(host), { how: prefs['calibration.micDefault'], levelDb: prefs['calibration.testLevelDb'] });
  }
  const mountAll = root => { (root || document).querySelectorAll('[data-s5cal]').forEach(h => mountInline(h)); };
  // leaving the Settings page ends an inline run (stops the mic / ends the session, music resumes)
  const watchInline = () => { if (inl && !inl.host.isConnected) { inl = null; end(); } };

  async function open(g, at, hostPn = null, prefs = null) {
    if (!hostPn) { end(); inl = null; }
    const zs = online(); const pn = hostPn || panel('Device calibration' + (g ? ' · ' + g.name : ''), at); if (!hostPn) mark(pn); pn.body.classList.add('accf');
    if (zs.length < 2) {
      pn.body.innerHTML = '<div class="c5card"><div class="c5banner"><b>Connect at least two speakers</b><span>One speaker acts as the 0 ms reference and the others are lined up against it.</span></div></div><div class="pf">' + btn('Close', 'close', 'ghost') + '</div>';
      wire(pn); pn.fit(); return;
    }
    const members = g ? zs.filter(z => (g.deviceIds || []).includes(z.id)) : zs;
    const lp = prefs && prefs.link ? prefs.link : null;   // HWMP-114: opened from the desktop QR link: the desktop's reference + checklist choice
    const st = {
      ref: (lp && zs.find(z => z.id === lp.refId)?.id) ?? (g && zs.find(z => z.id === g.referenceId)?.id) ?? members[0]?.id ?? zs[0].id,
      sel: null,
      how: prefs && prefs.force && ['pc', 'phone', 'ear'].includes(prefs.how) ? prefs.how : prefs && ['pc', 'phone', 'ear'].includes(prefs.how) ? prefs.how : isPhone() ? 'phone' : 'pc',
      levelDb: prefs && prefs.levelDb != null && Number.isFinite(+prefs.levelDb) ? +prefs.levelDb : -12,
      quality: lp && lp.quality === 'thorough' ? 'thorough' : 'quick',
      testVolume: lp && lp.testVolume != null && Number.isFinite(+lp.testVolume) ? +lp.testVolume : 100,
      pc: null,
      mic: null,
      pcs: []
    };
    // HWMP-114: "Calibrate zone" pre-checks that zone's speakers (even a one-speaker zone); otherwise every eligible speaker is checked.
    st.sel = new Set((g ? members : zs).filter(z => z.id !== st.ref).map(z => z.id));
    const tid = prefs && prefs.targetId != null ? Number(prefs.targetId) : null;
    if (tid != null && zs.some(z => z.id === tid)) {
      if (st.ref === tid) {
        const alt = (g ? members : zs).find(z => z.id !== tid) || zs.find(z => z.id !== tid);
        if (alt) st.ref = alt.id;
      }
      st.sel = new Set(tid !== st.ref ? [tid] : []);
    }
    if (lp && Array.isArray(lp.picked)) st.sel = new Set(lp.picked.map(Number).filter(id => id !== st.ref && zs.some(z => z.id === id)));
    st.zoneName = g ? g.name : null;
    try {
      const m = await api('/calibration/pc-mics');
      st.pcs = (m.pcs || []).filter(p => p.supportsMic && p.mics?.length);
      const pc = st.pcs.find(p => p.mine) || st.pcs[0];
      if (pc) { st.pc = pc.playerId; st.mic = pc.selected || pc.mics[0].id; }
      else if (!isPhone()) st.how = 'phone';
      st.btWarn = m.bluetoothWarning;
    } catch { }

    const paint = () => {
      pn.body.innerHTML = calStartHtml(st, { zs, groups: S.groups || [], isPhone: isPhone(), isSecureContext: !!window.isSecureContext, I, esc, inline: !!pn.inline });
      pn.fit(); meter.sync();
    };
    const meter = micMeter(pn.body, () => st.how === 'pc' && st.pc && pn.p.isConnected && !pn.body.querySelector('.c5now') ? { pc: st.pc, mic: st.mic } : null);
    onClose(pn, () => meter.stop());

    pn.body.onclick = async ev => {
      const el = ev.target.closest('[data-c5]'); if (!el) return; const k = el.dataset.c5, v = el.dataset.v;
      if (k === 'close') { pn.close(); return; }
      if (k === 'gohttps') return openHttpsSettings(pn);
      if (k === 'selall') { zs.forEach(z => { if (z.id !== st.ref) st.sel.add(z.id); }); return paint(); }
      if (k === 'selnone') { st.sel.clear(); return paint(); }
      if (k === 'tog') { const id = +v; st.sel.has(id) ? st.sel.delete(id) : st.sel.add(id); return paint(); }
      if (k === 'how') { st.how = v; if (pn.inline) api('/settings', { method: 'PUT', body: { 'calibration.micDefault': v } }).catch(() => {}); return paint(); }
      if (k === 'thorough') { st.quality = st.quality === 'thorough' ? 'quick' : 'thorough'; return paint(); }
      if (k === 'pickref') return ctx.menu(ev.clientX, ev.clientY, [{ h: 'Reference' }, ...zs.map(z => ({ label: z.name + (z.id === st.ref ? '  ✓' : ''), run: () => { st.ref = z.id; st.sel.delete(z.id); paint(); } }))]);
      if (k === 'mic') return ctx.menu(ev.clientX, ev.clientY, [{ h: 'Microphone' }, ...st.pcs.flatMap(p => p.mics.map(m => ({ label: (m.label || m.name) + (st.pcs.length > 1 ? ' · ' + p.name : '') + (m.id === st.mic && p.playerId === st.pc ? '  ✓' : ''), run: () => { st.pc = p.playerId; st.mic = m.id; paint(); } })))]);
      if (k !== 'start') return;
      const ids = [...st.sel].filter(id => id !== st.ref);
      if (!ids.length) { toast('Choose at least one speaker to calibrate.', true); return; }
      const refObj = zs.find(z => z.id === st.ref);
      const targetObjs = ids.map(id => zs.find(z => z.id === id)).filter(Boolean);
      if (st.how === 'ear') return ear(pn, st.ref, ids);
      if (st.how === 'phone') {
        meter.stop();
        const mode = phoneCalMode({ isPhone: isPhone(), isSecureContext: !!window.isSecureContext });
        if (mode === 'needs-https') return openHttpsSettings(pn);
        if (mode === 'in-app') return phoneInApp(pn, { ref: refObj, targets: targetObjs, testVolume: st.testVolume, quality: st.quality, g, onBack: () => pn.inline ? pn.close() : open(g, at) });
        return phoneQr(pn, g, { ref: st.ref, refName: refObj?.name, ids, names: targetObjs.map(t => t.name), quality: st.quality, testVolume: st.testVolume }, () => pn.inline ? pn.close() : open(g, at));
      }
      if (!st.pc) { toast('No PC microphone found—switch to your phone or By ear.', true); return; }
      try {
        const sess = await api('/calibration/sessions', { method: 'POST', body: { mode: 'pc-mic', micPlayerId: st.pc, micId: st.mic, referenceZoneId: st.ref, zoneIds: ids, levelDb: st.levelDb ?? -12, testVolume: st.testVolume, quality: st.quality } });
        meter.stop();
        runPc(pn, sess.id, 'Listening with ' + (sess.micName || 'PC microphone'), false, sess.bluetoothWarning, refObj, targetObjs, () => open(g, at));
      } catch (e) {
        toast(calErr(e.message), true);
      }
    };
    slider(pn.body, 'tv', v => { st.testVolume = v; paint(); });
    keys(pn.body); paint();
    if (lp) linkHello(lp.token, 'opened');
  }

  function slider(root, key, onSet) {
    root.addEventListener('pointerdown', ev => {
      const tr = ev.target.closest('[data-c5r="' + key + '"]'); if (!tr) return; ev.preventDefault();
      const at = e => { const r = tr.getBoundingClientRect(); return Math.round(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * 100); };
      const mv = e => { const p = at(e); tr.querySelector('i').style.width = p + '%'; tr.querySelector('b').style.left = p + '%'; };
      const up = e => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); onSet(at(e)); };
      addEventListener('pointermove', mv); addEventListener('pointerup', up);
    });
    root.addEventListener('keydown', ev => {
      const tr = ev.target.closest?.('[data-c5r="' + key + '"]'); if (!tr) return;
      const d = { ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5 }[ev.key]; if (!d) return;
      ev.preventDefault(); onSet(Math.max(0, Math.min(100, +tr.getAttribute('aria-valuenow') + d))); root.querySelector('[data-c5r="' + key + '"]')?.focus();
    });
  }
  const keys = root => root.addEventListener('keydown', ev => { const b = ev.target.closest?.('[data-c5]'); if (b && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); b.click(); } });
  function wire(pn, onBack) {
    pn.body.onclick = ev => {
      const el = ev.target.closest('[data-c5]'); if (!el) return;
      const k = el.dataset.c5;
      if (k === 'close') pn.close();
      else if (k === 'gohttps') openHttpsSettings(pn);
      else if (k === 'back-start' && onBack) onBack();
    };
  }
  const onClose = (pn, fn) => { const o = new MutationObserver(() => { if (!pn.p.isConnected) { o.disconnect(); fn(); } }); o.observe(document.body, pn.inline ? { childList: true, subtree: true } : { childList: true }); };

  // ------------------------------------------------------------ 2. live run (PC mic or remote phone session) -> results
  function runPc(pn, id, title, isPhoneRun, warn, refObj, targetObjs, onBack) {
    let timer = 0, gone = false;
    const stepsList = buildStepItems(refObj, targetObjs);
    const stop = () => { gone = true; clearTimeout(timer); };
    const endSess = () => api('/calibration/sessions/' + id + '/end', { method: 'POST' }).catch(() => {});
    live = () => { stop(); endSess(); }; onClose(pn, () => { if (!gone) { stop(); endSess(); } });

    const renderProg = (pct, statusText, guidePrompt, log) => {
      pn.body.innerHTML = calProgressHtml({ title, stepsList, pct, statusText, guidePrompt, log, warn, I, esc });
      pn.fit();
    };
    renderProg(0, 'Starting…', null, []);

    const send = async (action, zoneId) => {
      try { await api('/calibration/sessions/' + id + '/guide', { method: 'POST', body: { action, zoneId } }); }
      catch (e) { toast(calErr(e.message), true); }
      poll();
    };
    pn.body.onclick = ev => {
      const el = ev.target.closest('[data-c5]'); if (!el) return; const k = el.dataset.c5;
      if (k === 'cancel') { stop(); endSess(); live = null; pn.close(); }
      else if (k === 'ready' || k === 'skip' || k === 'continue') send(k, +el.dataset.v);
    };

    const paint = p => {
      if (gone) return;
      const pct = p.step && p.steps ? Math.round(p.step / p.steps * 100) : 0;
      const skippedSet = new Set(p.skipped || []);
      const curZoneId = p.prompt?.zoneId || 0;
      for (const st of stepsList) {
        if (st.key === 'apply') { st.status = p.phase === 'done' ? 'done' : 'pending'; continue; }
        if (skippedSet.has(st.zoneId)) { st.status = 'skipped'; continue; }
        if (curZoneId && st.zoneId === curZoneId) { st.status = 'measuring'; continue; }
        if (p.phase === 'done') st.status = 'done';
      }
      if (p.phase === 'failed') {
        stop(); endSess(); live = null;
        pn.body.innerHTML = calErrorHtml({ raw: p.error || 'The measurement failed.', isPhone: isPhone(), I, esc });
        wire(pn, onBack); pn.fit(); return;
      }
      if (p.proposals && (p.phase === 'done' || isPhoneRun)) {
        stop(); return results(pn, id, p.proposals, p.messages || []);
      }
      const pr = p.phase === 'waiting' ? p.prompt : null;
      renderProg(pct, p.label || 'Measuring…', pr, p.log || []);
    };

    const poll = async () => {
      clearTimeout(timer); if (gone) return;
      try { paint(await api('/calibration/sessions/' + id)); }
      catch (e) {
        if (e.status === 404) {
          stop(); live = null;
          pn.body.innerHTML = '<div class="c5card"><div class="c5banner"><b>Session ended</b><span>Calibration ended' + (isPhoneRun ? ' on the phone' : '') + '. Music has resumed automatically.</span></div></div><div class="pf">' + btn('Close', 'close', 'ghost') + '</div>';
          wire(pn, onBack); pn.fit(); refresh(); return;
        }
      }
      if (!gone) timer = setTimeout(poll, 700);
    };
    poll();
  }

  // ------------------------------------------------------------ 3. Direct in-app phone calibration (HTTPS, no QR loop!)
  function phoneInApp(pn, { ref, targets, testVolume, quality, g, onBack }) {
    let mic = null, wake = null, sid = null, canceled = false, hidden = false;
    const release = started => {
      if (!mic && started) started.promise.then(st => st.getTracks().forEach(t => t.stop()), () => {});
      try { mic?.stream?.getTracks().forEach(t => t.stop()); } catch { }
      try { mic?.ctx?.close(); } catch { }
      try { wake?.release?.(); } catch { }
      mic = null; wake = null;
    };
    const endSess = () => {
      if (!sid) return;
      const cur = sid; sid = null;
      api('/calibration/sessions/' + cur + '/end', { method: 'POST' }).catch(() => {});
    };
    const cleanup = () => { canceled = true; release(); endSess(); };
    live = cleanup; onClose(pn, () => { if (!canceled) cleanup(); });

    const showPreStart = () => {
      pn.body.innerHTML = calPhoneDirectHtml({ ref, targets, testVolume, quality, I, esc, linked: !!linkToken });
      pn.fit();
      pn.body.onclick = async ev => {
        const el = ev.target.closest('[data-c5]'); if (!el) return;
        const k = el.dataset.c5;
        if (k === 'close') { pn.close(); return; }
        if (k === 'back-start') { onBack?.(); return; }
        if (k === 'copylink') {
          try {
            const l = await api('/calibration/phone-link', { method: 'POST', body: { scope: g ? String(g.id) : 'all' } });
            const url = l.https && l.secureUrl ? l.secureUrl : l.shortUrl;
            await copyUrlText(url);
          } catch (e) { toast(calErr(e.message), true); }
          return;
        }
        if (k === 'start-this-phone') {
          // CRITICAL iOS Safari requirement: requestMicSync MUST run synchronously inside the tap handler before any await!
          if (!window.isSecureContext) { pn.body.innerHTML = calPhoneHttpsHtml({ I, esc }); wire(pn, onBack); pn.fit(); return; }
          if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            pn.body.innerHTML = calErrorHtml({ raw: 'NO_MEDIA_API', isPhone: true, I, esc }); wire(pn, onBack); pn.fit(); return;
          }
          const started = requestMicSync({ nav: navigator });
          started.promise.catch(() => {});
          runThisPhone(started);
        }
      };
    };

    async function makeRecorder(c, stream) {
      const src = c.createMediaStreamSource(stream); let blocks = [], total = 0, first = null, on = false;
      const toPerfMs = ctxTime => {
        const reads = []; for (let i = 0; i < 8; i++) reads.push({ ctxSec: c.currentTime, perfMs: performance.now() });
        const p = pairClocks(reads); return p.perfUs / 1000 + (ctxTime - p.ctxSec) * 1000;
      };
      const finish = () => {
        const all = new Float32Array(total); let p = 0;
        for (const b of blocks) { all.set(b, p); p += b.length; }
        return { samples: all, total, startPerfMs: first ? toPerfMs(first.time) : performance.now() - total / c.sampleRate * 1000 };
      };
      if (c.audioWorklet && window.AudioWorkletNode) {
        try {
          await c.audioWorklet.addModule('/js/recorder-worklet.js');
          const node = new AudioWorkletNode(c, 'wavwiz-recorder', { numberOfInputs: 1, numberOfOutputs: 0 });
          src.connect(node);
          node.port.onmessage = ev => { const m = ev.data; if (!on) return; if (!first) first = m; blocks.push(m.samples); total += m.samples.length; };
          return { start() { blocks = []; total = 0; first = null; on = true; node.port.postMessage('start'); }, async stop() { node.port.postMessage('stop'); await sleep(150); on = false; return finish(); } };
        } catch { }
      }
      const sp = c.createScriptProcessor(2048, 1, 1), mute = c.createGain(); mute.gain.value = 0;
      sp.onaudioprocess = e => { if (!on) return; const d = e.inputBuffer.getChannelData(0), copy = new Float32Array(d); if (!first) first = { time: e.playbackTime - copy.length / c.sampleRate }; blocks.push(copy); total += copy.length; };
      src.connect(sp); sp.connect(mute); mute.connect(c.destination);
      return { start() { blocks = []; total = 0; first = null; on = true; }, async stop() { await sleep(120); on = false; return finish(); } };
    }

    async function syncClock() {
      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      const ws = new WebSocket(proto + '://' + location.host + '/ws/clock' + (linkToken ? '?cal=' + encodeURIComponent(linkToken) : ''));
      await new Promise((res, rej) => {
        const t = setTimeout(() => { try { ws.close(); } catch { } rej(new Error('CLOCK_TIMEOUT')); }, 6000);
        ws.onopen = () => { clearTimeout(t); res(); };
        ws.onerror = () => { clearTimeout(t); rej(new Error('CLOCK_WS_FAILED')); };
      });
      const est = new OffsetEstimator(40), got = new Map();
      ws.onmessage = ev => { let m; try { m = JSON.parse(ev.data); } catch { return; } if (m.type === 'clock.pong') got.set(m.seq, { t0: m.t0, t1: m.t1, t2: m.t2, t3: performance.now() * 1000 }); };
      for (let i = 0; i < 20; i++) { ws.send(JSON.stringify({ type: 'clock.ping', seq: i, t0: performance.now() * 1000 })); await sleep(60); }
      await sleep(400);
      for (const v of got.values()) est.add(v.t0, v.t1, v.t2, v.t3);
      ws.close();
      if (!got.size) throw new Error('CLOCK_TIMEOUT');
      if (got.size < 8 || est.samples.length < 8) throw new Error('WIFI_UNSTABLE');
      return { offsetUs: est.offsetUs, rttMs: est.rttUs / 1000 };
    }

    async function uploadCapture(sessionId, q, buffer) {
      const r = await fetch('/api/v1/calibration/sessions/' + encodeURIComponent(sessionId) + '/capture?' + q, {
        method: 'POST', headers: linkToken ? { 'Content-Type': 'application/octet-stream', 'X-WavWiz-Cal': linkToken } : { 'Content-Type': 'application/octet-stream' }, body: buffer, credentials: 'same-origin', cache: 'no-store'
      });
      let j = null; try { j = await r.json(); } catch { }
      if (!r.ok) throw new Error((j && (j.error || j.message)) || ('UPLOAD_FAILED HTTP ' + r.status));
      return j;
    }

    async function runThisPhone(started) {
      canceled = false; hidden = false;
      const stepsList = buildStepItems(ref, targets);
      const log = [];
      let waitResolve = null;
      const onVis = () => { if (document.visibilityState === 'hidden') hidden = true; };
      document.addEventListener('visibilitychange', onVis);

      const paintProg = (pct, statusText, subText, guidePrompt) => {
        if (canceled) return;
        pn.body.innerHTML = calProgressHtml({ title: 'Calibrating with this phone', stepsList, pct, statusText, subText, guidePrompt, log, I, esc });
        pn.fit();
        pn.body.onclick = ev => {
          const el = ev.target.closest('[data-c5]'); if (!el) return;
          const k = el.dataset.c5;
          if (k === 'cancel') { cleanup(); live = null; pn.close(); }
          else if ((k === 'ready' || k === 'skip') && waitResolve) { const r = waitResolve; waitResolve = null; r(k); }
        };
      };

      try {
        paintProg(5, 'Requesting microphone…', 'Tap Allow if your phone asks.');
        mic = await openMicFirst({ nav: navigator, win: window, started });
        if (canceled) return release(started);
        if (!mic.stream.getAudioTracks()[0]) throw new Error('MIC_NONE');
        if (mic.ctx.state !== 'running') { try { await mic.ctx.resume(); } catch { } }
        const rec = await makeRecorder(mic.ctx, mic.stream);
        try { wake = await navigator.wakeLock?.request('screen'); } catch { }

        paintProg(12, 'Syncing timing clock…', 'Locking onto server clock over Wi-Fi.');
        let off = await syncClock();
        log.push('Clock synced (' + off.rttMs.toFixed(1) + ' ms round trip)');

        paintProg(18, 'Starting calibration…', 'Pausing music in affected Zones.');
        const sess = await api('/calibration/sessions', {
          method: 'POST',
          body: { mode: 'phone', referenceZoneId: ref.id, zoneIds: targets.map(t => t.id), micSource: 'phone', micProcessing: mic.rawOk ? 'raw' : 'processed', testVolume, quality }
        });
        sid = sess.id;
        if (canceled) { endSess(); return; }
        log.push('Music paused while measuring');

        const planObj = { reference: { id: ref.id, name: ref.name }, speakers: targets.map(t => ({ id: t.id, name: t.name })), quality };
        const steps = buildPlan(planObj, quality === 'thorough' ? 3 : 1);
        const groups = guideGroups(steps);
        let done = 0, heard = 0;

        for (let gi = 0; gi < groups.length; gi++) {
          const grp = groups[gi]; if (canceled) return;
          const stRow = stepsList.find(x => x.zoneId === grp.zone);
          if (stRow) stRow.status = 'measuring';
          const pctBase = 20 + Math.round((done / Math.max(1, steps.length)) * 72);
          const ans = await new Promise(res => {
            waitResolve = res;
            paintProg(pctBase, 'Up next: ' + grp.name, guideText(grp.name), { name: grp.name, zoneId: grp.zone, kind: grp.kind, text: guideText(grp.name), canSkip: grp.canSkip });
          });
          if (canceled) return;
          if (ans === 'skip') {
            if (stRow) stRow.status = 'skipped';
            api('/calibration/sessions/' + sid + '/guide', { method: 'POST', body: { action: 'skip', zoneId: grp.zone } }).catch(() => {});
            log.push(grp.name + ': skipped');
            done += grp.steps.length;
            continue;
          }
          for (const r of grp.steps) {
            if (canceled) return;
            paintProg(20 + Math.round((done / Math.max(1, steps.length)) * 72), 'Listening to ' + r.label, 'Keep the space quiet…');
            off = await syncClock();
            rec.start(); await sleep(350);
            const play = await api('/calibration/sessions/' + sid + '/play', { method: 'POST', body: { kind: r.kind, zoneId: r.zone, distanceM: 0, levelDb: -12 } });
            const serverNow = () => performance.now() * 1000 + off.offsetUs;
            const until = Date.now() + Math.max(0, (play.atUs - serverNow()) / 1000) + play.patternMs + 1500;
            while (Date.now() < until) {
              if (canceled) return;
              if (hidden) throw new Error('SCREEN_HIDDEN');
              await sleep(100);
            }
            const got = await rec.stop();
            if (!got.total || rms(got.samples) < 1e-5) throw new Error('MIC_SILENT');
            const q = new URLSearchParams({ zoneId: String(r.zone), kind: r.kind, rate: String(mic.ctx.sampleRate), startServerUs: (got.startPerfMs * 1000 + off.offsetUs).toFixed(0) });
            const res = await uploadCapture(sid, q, got.samples.buffer);
            done++;
            if (res.ok) { heard++; log.push(r.label + ': heard'); }
            else { log.push(r.label + ': ' + (res.note || 'not heard')); }
            await sleep(250);
          }
          if (stRow) stRow.status = 'done';
        }
        if (!heard) throw new Error('NOT_HEARD');
        const applyRow = stepsList.find(x => x.key === 'apply');
        if (applyRow) applyRow.status = 'measuring';
        paintProg(96, 'Calculating delays…', 'Comparing each speaker to ' + ref.name);
        const fin = await api('/calibration/sessions/' + sid + '/finish', { method: 'POST' });
        if (applyRow) applyRow.status = 'done';
        release(started);
        document.removeEventListener('visibilitychange', onVis);
        const finishedId = sid; sid = null;
        results(pn, finishedId, fin.proposals || [], fin.messages || []);
      } catch (e) {
        document.removeEventListener('visibilitychange', onVis);
        release(started);
        endSess();
        live = null;
        if (!canceled) {
          pn.body.innerHTML = calErrorHtml({ raw: e && e.message ? e.message : String(e), isPhone: true, I, esc });
          wire(pn, showPreStart); pn.fit();
        }
      }
    }

    showPreStart();
  }

  // ------------------------------------------------------------ 4. Results -> Save / Cancel (auto-resumes music on server)
  function results(pn, id, props, messages) {
    const keep = new Map(props.map(p => [p.zoneId, !!p.commit]));
    const draw = () => {
      pn.body.innerHTML = calResultsHtml({ props, keep, messages, isLowConfidence, confText, I, esc });
      pn.fit();
    };
    pn.body.onclick = async ev => {
      const el = ev.target.closest('[data-c5]'); if (!el) return; const k = el.dataset.c5;
      if (k === 'keep') { if (el.getAttribute('aria-disabled')) return; const z = +el.dataset.v; keep.set(z, !keep.get(z)); return draw(); }
      if (k === 'cancel') { api('/calibration/sessions/' + id + '/end', { method: 'POST' }).catch(() => {}); live = null; pn.close(); return; }
      if (k === 'commit') {
        try {
          const r = await api('/calibration/sessions/' + id + '/commit', { method: 'POST', body: { zoneIds: [...keep].filter(([, v]) => v).map(([z]) => z) } });
          toast('Saved ' + r.saved + ' device' + (r.saved === 1 ? '' : 's') + (r.resumed ? ' · music resumed' : ''));
          live = null; pn.close(); refresh();
        } catch (e) { toast(calErr(e.message), true); }
      }
    };
    draw();
  }

  // ------------------------------------------------------------ 5. Check with phone entry point
  async function phone(pn, g, at, targetId) {
    // HWMP-114: "Check with phone" shows the same start screen (with the Speakers to calibrate checklist), Phone pre-selected.
    if (!pn) return open(g, at, null, { how: 'phone', force: true, ...(targetId != null ? { targetId } : {}) });
    if (!pn) { end(); pn = panel('Calibrate with phone' + (g ? ' · ' + g.name : ''), at); mark(pn); pn.body.classList.add('accf'); }
    const mode = phoneCalMode({ isPhone: isPhone(), isSecureContext: !!window.isSecureContext });
    if (mode === 'needs-https') {
      pn.body.innerHTML = calPhoneHttpsHtml({ I, esc });
      pn.fit();
      pn.body.onclick = async ev => {
        const el = ev.target.closest('[data-c5]'); if (!el) return;
        const k = el.dataset.c5;
        if (k === 'close') pn.close();
        else if (k === 'gohttps') openHttpsSettings(pn);
        else if (k === 'copylink') {
          try { const l = await api('/calibration/phone-link', { method: 'POST', body: { scope: g ? String(g.id) : 'all' } }); await copyUrlText(l.https && l.secureUrl ? l.secureUrl : l.shortUrl); }
          catch (e) { toast(calErr(e.message), true); }
        }
      };
      return;
    }
    if (mode === 'in-app') {
      const zs = online();
      if (zs.length < 2) {
        pn.body.innerHTML = '<div class="c5card"><div class="c5banner"><b>Connect at least two speakers</b><span>One speaker acts as the 0 ms reference and the others are lined up against it.</span></div></div><div class="pf">' + btn('Close', 'close', 'ghost') + '</div>';
        wire(pn); pn.fit(); return;
      }
      const members = g ? zs.filter(z => (g.deviceIds || []).includes(z.id)) : zs;
      const refId = (g && zs.find(z => z.id === g.referenceId)?.id) ?? members[0]?.id ?? zs[0].id;
      const refObj = zs.find(z => z.id === refId);
      const targetObjs = (members.length > 1 ? members : zs).filter(z => z.id !== refId);
      return phoneInApp(pn, { ref: refObj, targets: targetObjs, testVolume: 100, quality: 'quick', g, onBack: () => pn.inline ? pn.close() : open(g, at) });
    }
    return phoneQr(pn, g);
  }

  async function phoneQr(pn, g, pick = null, onBack = null) {
    let l;
    // HWMP-114: the checklist choice (reference + picked speakers) is stored with the link; the phone reads it from the link's plan.
    try { l = await api('/calibration/phone-link', { method: 'POST', body: { scope: g ? String(g.id) : 'all', ...(pick ? { ref: pick.ref, ids: pick.ids, quality: pick.quality, testVolume: pick.testVolume } : {}) } }); }
    catch (e) { toast(calErr(e.message), true); pn.close(); return; }
    const url = premiumCalUrl(l.https && l.secureUrl ? l.secureUrl : l.shortUrl, l.token, l.https);
    pn.body.innerHTML = calDesktopQrHtml({ token: l.token, url, statusText: 'Waiting for your phone…', I, esc, pick });
    pn.fit();
    pn.body.onclick = ev => {
      const el = ev.target.closest('[data-c5]'); if (!el) return;
      if (el.dataset.c5 === 'close') pn.close();
      else if (el.dataset.c5 === 'back-start' && onBack) { live?.(); live = null; onBack(); }
      else if (el.dataset.c5 === 'copylink') copyUrlText(url);
    };
    let t = 0, gone = false;
    live = () => { gone = true; clearTimeout(t); api('/calibration/phone-link/' + encodeURIComponent(l.token) + '/stop', { method: 'POST' }).catch(() => {}); };
    onClose(pn, () => { if (!gone) live?.(); });
    const poll = async () => {
      if (gone) return;
      try {
        const s = await api('/calibration/phone-link/' + encodeURIComponent(l.token));
        const el = pn.body.querySelector('.c5ph');
        if (el) el.textContent = s.device ? 'Connected: ' + s.device : 'Waiting for your phone…';
        if (s.sessionId) { gone = true; return runPc(pn, s.sessionId, 'Phone connected · measuring', true, null, null, []); }
      } catch (e) {
        const el = pn.body.querySelector('.c5ph'); if (el) el.textContent = calErr(e.message);
      }
      t = setTimeout(poll, 1000);
    };
    poll();
  }

  // ------------------------------------------------------------ 6. By ear
  async function ear(pn, refId, ids, g, at) {
    if (!pn) { end(); pn = panel('Line up by ear' + (g ? ' · ' + g.name : ''), at); mark(pn); pn.body.classList.add('accf'); }
    const zs = online(), ref = zs.find(z => z.id === refId);
    if (!ref || !ids.length) {
      pn.body.innerHTML = '<div class="c5card"><div class="c5banner"><b>Connect at least two speakers</b><span>You need a reference and at least one other speaker to line up by ear.</span></div></div><div class="pf">' + btn('Close', 'close', 'ghost') + '</div>';
      wire(pn); pn.fit(); return;
    }
    let sid = null;
    try { sid = (await api('/calibration/sessions', { method: 'POST', body: { mode: 'ear', referenceZoneId: refId, zoneIds: ids } })).id; }
    catch (e) { toast(calErr(e.message), true); }
    const endS = () => { if (sid) api('/calibration/sessions/' + sid + '/end', { method: 'POST' }).catch(() => {}); sid = null; };
    live = endS; onClose(pn, endS);
    const list = ids.map(id => zs.find(z => z.id === id)).filter(Boolean); let i = 0, ms = 0;
    const show = () => {
      const z = list[i]; if (!z) { endS(); live = null; pn.close(); refresh(); return; }
      const base = ref.outputs.find(o => o.active)?.latencyMs ?? 0, out = z.outputs.find(o => o.active);
      ms = Math.round(earStartMs(out, base) || 0);
      const p = Math.min(100, ms / 6);
      pn.body.innerHTML = '<div class="c5card"><div class="c5ch"><span class="lb2">Device ' + (i + 1) + ' of ' + list.length + '</span><span class="c5badge">vs ' + esc(ref.name) + '</span></div>' +
        '<div class="lr"><span class="ic">' + I('speaker', 17) + '</span><div class="grow"><b>' + esc(z.name) + '</b><small>Play clicks and nudge until they sound as one</small></div>' + btn(I('play', 13) + 'Play', 'play', 'pri') + '</div>' +
        '<div class="rng"><span>Extra delay</span><div class="track" data-c5r="ear" role="slider" tabindex="0" aria-label="Extra delay" aria-valuenow="' + p + '"><i style="width:' + p + '%"></i><b style="left:' + p + '%"></b></div><b class="c5ms">' + ms + ' ms</b></div>' +
        '<div class="c5nudge">' + btn('−10', 'm10') + btn('−1', 'm1') + btn('+1', 'p1') + btn('+10', 'p10') + '</div></div>' +
        '<div class="pf">' + btn('Skip', 'next', 'ghost') + btn('Save &amp; next', 'save', 'pri') + '</div>';
      pn.fit();
    };
    const setMs = v => {
      ms = Math.max(0, Math.min(600, Math.round(v)));
      const tr = pn.body.querySelector('[data-c5r=ear]');
      if (tr) { const p = ms / 6; tr.querySelector('i').style.width = p + '%'; tr.querySelector('b').style.left = p + '%'; tr.setAttribute('aria-valuenow', p); }
      const m = pn.body.querySelector('.c5ms'); if (m) m.textContent = ms + ' ms';
    };
    slider(pn.body, 'ear', v => setMs(v * 6));
    pn.body.onclick = async ev => {
      const el = ev.target.closest('[data-c5]'); if (!el) return; const k = el.dataset.c5, z = list[i];
      if (k === 'close') { pn.close(); return; }
      if (k === 'play') { try { await api('/calibration/ear/play', { method: 'POST', body: { referenceZoneId: refId, deviceZoneId: z.id, candidateMs: ms, sessionId: sid } }); } catch (e) { toast(calErr(e.message), true); } return; }
      if (k === 'm10' || k === 'm1' || k === 'p1' || k === 'p10') return setMs(ms + { m10: -10, m1: -1, p1: 1, p10: 10 }[k]);
      if (k === 'save') {
        const o = z.outputs.find(x => x.active);
        try { await api('/outputs/' + encodeURIComponent(o.deviceId) + '/latency', { method: 'PUT', body: { latencyMs: ms, playerId: z.playerId, method: 'ear' } }); toast(z.name + ': ' + ms + ' ms saved'); }
        catch (e) { toast(calErr(e.message), true); return; }
      }
      if (k === 'save' || k === 'next') { i++; show(); }
    };
    keys(pn.body); show();
  }

  // ------------------------------------------------------------ 7. Delay defaults
  async function defaults(at) {
    end(); const pn = panel('Delay defaults', at); mark(pn); pn.body.classList.add('accf');
    let s = {}; try { s = await api('/settings'); } catch { }
    const v = (k, d) => Number.isFinite(+s[k]) && s[k] !== undefined && s[k] !== null ? +s[k] : d;
    pn.body.innerHTML = '<div class="c5card"><div class="sm">Used until a speaker is calibrated.</div><div class="lb2">Bluetooth speaker (typical)</div><input class="inp" inputmode="numeric" data-k="bt.defaultLatencyMs" value="' + v('bt.defaultLatencyMs', 200) + '" aria-label="Bluetooth default delay in ms">' +
      '<div class="lb2">Wired / HDMI / built-in</div><input class="inp" inputmode="numeric" data-k="wired.defaultLatencyMs" value="' + v('wired.defaultLatencyMs', 0) + '" aria-label="Wired default delay in ms"></div><div class="pf">' + btn('Cancel', 'close', 'ghost') + btn('Save', 'save', 'pri') + '</div>';
    pn.fit();
    pn.body.onclick = async ev => {
      const el = ev.target.closest('[data-c5]'); if (!el) return;
      if (el.dataset.c5 === 'close') return pn.close();
      const body = {}; pn.body.querySelectorAll('input[data-k]').forEach(i => { body[i.dataset.k] = Math.max(0, Math.round(+i.value || 0)); });
      try { await api('/settings', { method: 'PUT', body }); toast('Delay defaults saved'); pn.close(); } catch (e) { toast(calErr(e.message), true); }
    };
  }

  return {
    open,
    openLink: link => open(null, null, null, { how: 'phone', force: true, link }),
    phone: (g, at, targetId) => phone(null, g, at, targetId),
    ear: (g, at, targetId) => {
      const zs = online();
      const tid = targetId != null ? Number(targetId) : null;
      const hasTarget = tid != null && zs.some(z => z.id === tid);
      let refId = (g && zs.find(z => z.id === g.referenceId)?.id) ?? zs.find(z => z.reference)?.id ?? zs[0]?.id;
      if (hasTarget && refId === tid) {
        const members = g ? zs.filter(z => (g.deviceIds || []).includes(z.id)) : zs;
        refId = (members.find(z => z.id !== tid) || zs.find(z => z.id !== tid))?.id ?? refId;
      }
      const ids = hasTarget
        ? (tid !== refId ? [tid] : [])
        : zs.filter(z => z.id !== refId && (!g || (g.deviceIds || []).includes(z.id))).map(z => z.id);
      return ear(null, refId, ids, g, at);
    },
    defaults,
    mountInline: mountAll,
    watchInline
  };
}
