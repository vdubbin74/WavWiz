import { openNowSongMenu, currentSongContext } from './npsongmenu.js';
import { canHover } from './hovermode.js';
import { holdPage } from './motion.js';
import { h, api, toast, fmtTime, fmtDur, dialog } from './util.js';
import { openSleep } from './scenesched.js';   // 0.3.5 J8
import { cover, npCover, npKey, itemArtUrl, liveRadioItem, setMediaSession, updateMediaSessionPosition, isLive, isReceiver, sourceLabel, streamingChip } from './art.js';
import { isHandset } from './phonejoin.js';
import { Viz, vizPrefs, saveVizPrefs, inDesktopPlayer, isPhone, isRealPhone, setVizProgress } from './viz.js';
import { icon, setIcon, iconSvg, setChev } from './icons.js';
import { mixerButton } from './mixer.js';
import { shortcutsRow, shortcutsSide } from './shortcuts.js';
import { canControl, thisDevice, repeatClickNext, repeatChrome, wireRepeatOne } from './ui.js';
import { loadNpPrefs, npVars, waveBars, eqBars, applyNpClasses, applyBtnClass } from './npstyle.js';
import { npArtBox, recordEl, watchCover, setRecordText } from './npart.js';   // 0.5.0 F98: Album art axis on the compact strips too
import { heartBtn } from './fav.js';
import { starsEl, rateChipButton, loadRatings } from './rating.js';   // 0.8.2 ratings
import { loadCenter, saveCenter, toggleLabel, centerEq } from './centerview.js';
import { kioskOpen } from './jukebox-kiosk.js';
import { mountMini } from './mini.js';
import { loadPanels, savePanels } from './panels.js';
import { scaleTo, phoneZoneMembers, phoneZoneLevel } from './mixer-core.js';   // 0.4.9 F68 + F250-P8: phone NP max-based; Jukebox bound via same contract
import { volSpeaker, watchVol, markBusy, isBusy, shownLevel, unlocked } from './volstore.js';   // 0.8.1 HWMP-35 rest: NP sliders on the volume store
import { zoneBpLocked } from './bitperfect.js';   // HWMP-36: a fixed 100 % bit-perfect device slider stays at 100 and is locked
import { zoneLink, current as currentZone } from './zones40.js';   // 0.4.5 F27: the inline "on <zone> ▾" is the only Controlling picker in Now Playing views
import { loadEqLock, saveEqLock } from './eqstyle.js';
import { guardMedia } from './phonepause.js';
import { loadLooks, btnOpacity, overlayButtons, looksRows, getLook, setLook, resetLooks, stepPct, ovSvg } from './looks.js';
import { PHONE_WIDE_MQ } from './phonelook.js';
import { isRadio, liveLabel } from './livecore.js';   // 0.8.3: LIVE · 128 kbps AAC + the live wave
import { setLiveWave } from './livewave.js';

/** Now Playing - 0.0.8 layout per the "waveform river" mockup:
 *  [bordered visualizer panel: look name top-left, progress bar along its bottom edge with elapsed (left) / look name (center) / remaining (right)]
 *  [album art | title, artist (accent), genre line with an equalizer icon | divider | bordered transport box: shuffle, prev, big round play, next, repeat]
 *  [Up next ─────────]
 * 0.2.0 item 9: the panel's volume and Mute control ONLY this device (the speaker this page plays on - see ui.js thisDevice).
 * 0.2.1 F10/F11: no pop-up menu, no Stop, Sound (EQ) is a regular button; no speaker status in the header (it lives in the Devices panel).
 * Master volume moved to the top of Devices (item 10). The same this-device volume/Mute sits on the full-width mini bar (items 16 + 27). */
/** 0.2.1 F9: the live control panel, so Settings > Appearance can preview it with the very same markup + CSS (cloned, scaled down). */
let panelTpl = null;
export const npPanelTemplate = () => panelTpl;
export function createNow(S, ctl) {
  const mkSc = cls => shortcutsRow({ run: id => ctl.runShortcut?.(id), home: () => ctl.goHome?.(), cls }).el;   // 0.3.7 L5/L11: Home (far right) + up to 3 pins
  let ctlPanel = null;
  // 0.5.0 F130: NP header = one Shortcuts toggle -> vertical side icon strip (pins + Home); the bar / mini keep their rows
  const scSide = shortcutsSide({ run: id => ctl.runShortcut?.(id), home: () => ctl.goHome?.(), cls: 'np-scside', onChange: o => ctlPanel?.classList.toggle('scopen', o) });
  const E = {}; let viz = null, vizState = { audible: false, error: null, preset: '' }, overlay = null, receivers = null;
  const act = ctl.act;
  const stage = h('div', { class: 'stage np-stage' }), coverHolder = h('div', { class: 'stagecover' }), host = h('div', { class: 'vizhost' }), vname = h('div', { class: 'vname' }), vbtns = h('div', { class: 'vbtns' });
  // 0.2.1 F3: clean visualizer panel - no "VISUALIZER" title and no look-name label; only the small Looks / full screen / pop-out buttons.
  // The AirPlay / Spotify Connect source chip (shown only while a phone streams) floats in the stage's top-left corner instead.
  const srcChip = h('div', { class: 'np-srcchip', hidden: true });
  stage.append(coverHolder, host, srcChip, vname, vbtns);
  const art = h('div', { class: 'npart' });
  const t1 = h('div', { class: 't1' }, 'Nothing playing'), t2 = h('div', { class: 't2' }, ' '), t3line = h('div', { class: 't3line' }, ''), t3 = h('div', { class: 'notice' });
  const fill = h('div', { class: 'fill' }), knob = h('div', { class: 'knob' }), elv = h('span', { class: 'np-elv' }, '--:--'), rev = h('span', { class: 'np-rev' }, '-:--');
  const seek = ev => { if (!canControl(S) || !S.now?.item || isLive(S.now.item)) return; const r = prog.getBoundingClientRect(); act('/stream/seek', { ms: Math.round(Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)) * S.now.durationMs) }); };
  const prog = h('div', { class: 'prog', role: 'slider', 'aria-label': 'Position', tabindex: 0, onclick: seek }, h('div', { class: 'bar' }), fill, knob);
  const play = h('button', { class: 'tbtn play', 'aria-label': 'Play or pause', onclick: () => act(S.now?.state === 'playing' ? '/stream/pause' : S.now?.state === 'paused' ? '/stream/resume' : (S.queue.length ? '/stream/jump' : '/stream/resume'), S.now?.state === 'stopped' ? { index: Math.max(0, S.now.index) } : undefined) }, icon('play'));
  const shuffle = h('button', { class: 'tbtn tog ww-shuf', 'aria-label': 'Shuffle', 'aria-pressed': 'false', onclick: () => act('/stream/shuffle', { on: !S.now?.shuffle }) }, icon('shuffle'));
  // F230: click = off↔all only; One via long-press / Alt-click (wireRepeatOne)
  const setRepeat = mode => act('/stream/repeat', { mode });
  const cycleRepeat = () => setRepeat(repeatClickNext(S.now?.repeat));
  const oneRepeat = () => { setRepeat('one'); toast('Repeat one track'); };
  const repeat = h('button', { class: 'tbtn tog ww-rep', 'aria-label': 'Repeat off', 'aria-pressed': 'false', title: 'Repeat off — click for all; long-press for one track', onclick: cycleRepeat }, icon('repeat'));
  wireRepeatOne(repeat, oneRepeat);
  const me = () => thisDevice(S);
  const setMyVol = v => { const z = me(); if (!z || zoneBpLocked(z)) return; volSpeaker(z.id, v); };   // HWMP-35 rest: through the store (paints every other bar)
  const mkVol = () => { const r = h('input', { type: 'range', min: 0, max: 100, value: 0, class: 'myvol', 'aria-label': 'Volume of this device', oninput: ev => { markBusy(r); const z = me(); if (!z || zoneBpLocked(z)) return; const v = +ev.target.value; syncVol(v, r); volSpeaker(z.id, v); } });
    return watchVol(r, () => { const z = me(), lock = zoneBpLocked(z); r.disabled = !canControl(S) || !z || lock; const v = !z ? 0 : shownLevel(z); if (+r.value !== v) r.value = String(v); }, () => isBusy(r)); };
  const toggleMute = () => { const z = me(); if (!z || !canControl(S)) return; z.muted = !z.muted; act(`/zones/${z.id}`, { muted: z.muted }, 'PATCH'); drawMine(); };
  const mkMute = () => h('button', { class: 'tbtn tog mutebtn', 'aria-label': 'Mute this device', 'aria-pressed': 'false', title: 'Mute this device', onclick: toggleMute }, icon('volume'));
  // 0.3.5 J8: the Sleep timer's permanent home - a Sleep button in Now Playing (small menu of times; shows the countdown while it runs)
  // 0.6.8-#11a: icon form (moon) for the phone row; the countdown shows beside the moon while it runs (scenesched.js paints .npsl-t)
  function mkSleepIc() { const b = h('button', { class: 'tbtn npsleep npsleep-ic', type: 'button', 'aria-haspopup': 'menu', 'aria-label': 'Sleep timer', title: 'Sleep timer', onclick: () => { if (!canControl(S)) return toast('Your access is view-only.'); openSleep(S, null, b); } }, icon('moon'), h('span', { class: 'npsl-t' })); return b; }
  // 0.7.1 t2051u: a phone's Now Playing keeps the tab bar (its Queue tab), so the Queue / Sound pair under the volume is gone there (CSS)
  // and Sound opens from More playback controls. 0.7.3 t2225u: a narrow PC window looks the same (html.phonelook: tab bar + Sound there),
  // and its row keeps the desktop extras (Master volume + pins).
  function mkSoundX() { return h('button', { class: 'btn sm np-phone-sound np-phone-xsound', type: 'button', 'aria-haspopup': 'dialog', 'aria-label': 'Sound settings', title: 'Sound settings', onclick: () => ctl.openEq?.() }, icon('eq'), h('span', null, 'Sound')); }
  function mkSleep() { const b = h('button', { class: 'btn sm npsleep', type: 'button', 'aria-haspopup': 'menu', title: 'Sleep timer', onclick: () => { if (!canControl(S)) return toast('Your access is view-only.'); openSleep(S, null, b); } }, 'Sleep'); return b; }
  const vol = mkVol(), muteBtn = mkMute();
  const volPct = h('span', { class: 'volpct small dim' }, '');
  const genre = h('div', { class: 'np-genre' }, h('span', { class: 'np-eq', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('i')), t3line);
  // 0.2.1 F10: no three-dot menu and no Stop - Sound (EQ) is a regular panel button next to Mute (one click), styled like Shuffle / Repeat
  const mkMix = () => mixerButton('tbtn');   // 0.4.8 F49
  const mkEq = () => h('button', { class: 'tbtn eqbtn', 'aria-label': 'Sound (EQ)', title: 'Sound (EQ)', onclick: () => ctl.openEq() }, icon('eq'));
  const eqBtn = mkEq();
  const upnext = h('div', { class: 'upnext np-upnext', 'aria-label': 'Up next' });
  const strip = h('div', { class: 'phone-only' }), checklist = h('div', { class: 'checklist' });
  Object.assign(E, { t1, t2, t3, elv, rev, fill, knob, play, shuffle, repeat, vol });
  const prev = h('button', { class: 'tbtn', 'aria-label': 'Previous', onclick: () => act('/stream/prev') }, icon('prev')), next = h('button', { class: 'tbtn', 'aria-label': 'Next', onclick: () => act('/stream/next') }, icon('next'));
  // 0.1.2 panel hotfix: controls live in their own SOLID panel below a separate visualizer panel (same chrome as Library / Devices / Playlist).
  // Control layout is unchanged: title/times | transport | master volume, device dots underneath.
  const ovAl = h('div', { class: 'np-album ell' }), ovT1 = h('div', { class: 't1' }, 'Nothing playing'),   /* 0.4.9 F68: album line (phone remote only) */ ovT2 = h('div', { class: 't2' }, ' '), ovAA = h('span', { class: 'pn-aa ell' });   // 0.3.6 K21: artist - album on the time line (Center style)
  // 0.2.0 item 8: four panel styles (Classic default, Center, Stack, Horizon) share one set of controls; CSS (.pn-<style>) shows each
  // style's art + seek treatment. Art LEFT, one matching button style per panel, volume = speaker icon + slider + %, then Mute and More.
  const seekFrac = f => { if (!canControl(S) || !S.now?.item || isLive(S.now.item) || !S.now.durationMs) return; act('/stream/seek', { ms: Math.round(Math.min(1, Math.max(0, f)) * S.now.durationMs) }); };
  const fracAt = (el, ev) => { const r = el.getBoundingClientRect(); return (ev.clientX - r.left) / r.width; };
  const pnCover = h('div', { class: 'pn-cover' }), pnRefl = h('div', { class: 'pn-refl', 'aria-hidden': 'true' }), pnDisc = h('div', { class: 'pn-disc', 'aria-hidden': 'true' }, h('i'));
  // 0.5.0 F97: cassette shell (art: cassette) - opaque body, gold meta bar under the label (cover art moves into the label), hubs spin while playing, brown tape behind each hub tracks --np-frac
  const cassSpool = side => h('span', { class: 'pc-sp pc-' + side }, h('i', { class: 'pc-tape' }), h('i', { class: 'pc-hub' }));
  const pnCass = h('div', { class: 'pn-cass', 'aria-hidden': 'true' }, h('i', { class: 'pc-lbl' }),   // F104: Matte Tape - no grips / gold TYPE I bar; recessed label window frame
    ...['tl', 'tr', 'bl', 'br', 'bc'].map(c => h('i', { class: 'pc-scr pc-' + c })),
    h('div', { class: 'pc-well' }, h('i', { class: 'pc-bridge' }), cassSpool('l'), cassSpool('r')), h('div', { class: 'pc-notch' }, h('i'), h('i'), h('i')));
  const pnRing = h('span', { class: 'pn-ring', 'aria-hidden': 'true' });
  pnRing.innerHTML = '<svg viewBox="0 0 100 100" preserveAspectRatio="none"><rect class="trk" x="1.5" y="1.5" width="97" height="97" rx="9" pathLength="100"/><rect class="val" x="1.5" y="1.5" width="97" height="97" rx="9" pathLength="100"/></svg>';
  const ringVal = pnRing.querySelector('.val'), ringDot = h('span', { class: 'pn-ringdot', 'aria-hidden': 'true' });
  const npHeart = h('span', { class: 'np-heartslot' }), barHeart = h('span', { class: 'np-heartslot' });   // 0.2.0 item 14: heart the playing song
  const idleHeart = () => { const b = h('button', { type: 'button', class: 'heart tbtn ico', disabled: true, 'aria-label': 'Favorite (nothing playing)', title: 'Nothing playing' }); b.innerHTML = iconSvg('heart'); return b; };
  const xHeart = h('span', { class: 'np-heartslot np-xheart' }, idleHeart());   // 0.2.1 F10: Classic shows the heart as a round button left of Shuffle
  const pnArt = h('div', { class: 'pn-art' }, pnDisc, pnCass, pnCover, pnRing, ringDot, pnRefl, recordEl());   // F96: ring (square) / spinning cover (disc) / turntable (record, 0.8.1) per pn-art-*; reflection stays off
  const pillElv = h('span', { class: 'pn-pel' }, '--:--'), pillDur = h('span', { class: 'pn-pdur' }, '-:--');
  const pnPill = h('div', { class: 'pn-pill' }, h('i', { 'aria-hidden': 'true' }), pillElv, h('span', { class: 'dim' }, ' / '), pillDur);
  const waveBase = h('div', { class: 'pn-wbars' }), waveTop = h('div', { class: 'pn-wbars on' }), waveClip = h('div', { class: 'pn-wclip' }, waveTop);
  const pnWave = h('div', { class: 'pn-wave', role: 'slider', 'aria-label': 'Position', tabindex: 0, onclick: ev => seekFrac(fracAt(pnWave, ev)) }, waveBase, waveClip);
  const clockVal = h('span', { class: 'pn-cval' }, '--:--'), pnClock = h('div', { class: 'pn-clock', 'aria-hidden': 'true' }, h('span', { class: 'pn-cghost' }, '88:88'), clockVal);
  const trackNo = h('span', { class: 'pn-trk' }, 'TRACK --'), lcdRev = h('span', { class: 'pn-lrev' }, '-:--');
  const ledFill = h('div', { class: 'pn-ledfill' });
  const pnLed = h('div', { class: 'pn-led', role: 'slider', 'aria-label': 'Position', tabindex: 0, onclick: ev => seekFrac(fracAt(pnLed, ev)) }, ledFill);
  // 0.5.0 F95: EQ-bars seek - even-width bars of varying height, the played part lit (clip), click seeks by x like wave / LED
  const eqBase = h('div', { class: 'pn-eqbars' }), eqTop = h('div', { class: 'pn-eqbars on' }), eqClip = h('div', { class: 'pn-wclip pn-eqclip' }, eqTop);
  const pnEq = h('div', { class: 'pn-eq', role: 'slider', 'aria-label': 'Position', tabindex: 0, onclick: ev => seekFrac(fracAt(pnEq, ev)) }, eqBase, eqClip);
  // keyboard: left / right nudge 5 s on any of the bar seeks
  const keySeek = ev => { const d = { ArrowLeft: -5000, ArrowRight: 5000 }[ev.key]; const n0 = S.now; if (!d || !n0?.durationMs) return; ev.preventDefault();
    const pos = smoothPosition(n0); seekFrac((pos + d) / n0.durationMs); };
  for (const s of [pnWave, pnLed, pnEq]) s.addEventListener('keydown', keySeek);
  // 0.5.0 F130: labeled ARTIST · ALBUM line (desktop flat NP); album part omitted when missing
  const aaArtist = h('span', { class: 'np-aav ell' }), aaAlbum = h('span', { class: 'np-aav ell' });
  const aaAlbumWrap = h('span', { class: 'np-aapart np-aaalb' }, h('span', { class: 'np-aadot', 'aria-hidden': 'true' }, '·'), h('span', { class: 'np-aal' }, 'Album'), aaAlbum);
  const aaArtistLbl = h('span', { class: 'np-aal' }, 'Artist');
  const aaLine = h('div', { class: 'np-aaline' }, h('span', { class: 'np-aapart' }, aaArtistLbl, aaArtist), aaAlbumWrap);
  const tableMeta = h('div', { class: 'np-tablemeta pn-meta' },
    h('div', { class: 'pn-titlerow' }, h('div', { class: 'np-tabletitles' }, ovT1, ovT2, ovAl, aaLine), npHeart, pnClock),
    h('div', { class: 'pn-lcdrow' }, trackNo, lcdRev), pnLed, pnPill, pnWave, pnEq,
    h('div', { class: 'np-tableseek' }, prog, h('div', { class: 'np-times' }, elv, ovAA, rev)));
  const tableXport = h('div', { class: 'transport np-tablexport', role: 'group', 'aria-label': 'Transport' }, xHeart, shuffle, prev, play, next, repeat);
  const phoneZoneVol = zoneVolRow();
  const tableVol = h('div', { class: 'np-tablevol' },
    h('div', { class: 'np-vollbl sr-only' }, 'Volume'),
    h('div', { class: 'np-volrow' }, muteBtn, mkMix(), h('div', { class: 'np-vol' }, eqBtn), mkSleep()),   /* 0.4.8 F54: no volume slider in the play bars - the mixer button is in its place */
    zoneLink('zl-ov'));   // 0.5.0 F130: "on <zone> ▾" sits bottom-right under mute / mixer / EQ / Sleep (same F119 picker; phone grid-area unchanged)
  // 0.4.9 F68: phone remote - one volume + mute for the zone in the "on <zone>" picker; same scaling (scaleTo / caps) as the Volume Mixer's zone slider
  // F250-P8: selected zone OR Jukebox; same max-based members as phone Devices (enabled !== false, unique).
  function zoneGroup() {
    const c = currentZone();
    if (c?.kind === 'zone') return (S.groups || []).find(g => g.id === c.id) || null;
    if (c?.kind === 'jukebox' && S.jb) return { id: -1, name: 'Jukebox', deviceIds: S.jb.deviceIds || [], jukebox: true };
    return null;
  }
  function zoneMembers() { const g = zoneGroup(); return g ? phoneZoneMembers(S.zones, g.deviceIds) : []; }
  function zoneVolRow() {
    let base = null, pointerTarget = null; const timers = new Map();
    const target = () => JSON.stringify([currentZone()?.key, currentZone()?.playbackId,
      zoneMembers().map(z => [z.id, z.volCap ?? 100, z.enabled])]);
    const cancel = (endGesture = false) => { for (const t of timers.values()) clearTimeout(t); timers.clear(); base = null; if (endGesture) pointerTarget = null; };
    const send = (z, body) => { const key = target(); clearTimeout(timers.get(z.id)); timers.set(z.id, setTimeout(() => {
      timers.delete(z.id); if (canControl(S) && key === target()) act(`/zones/${z.id}`, body, 'PATCH');
    }, 90)); };
    const r = h('input', { type: 'range', min: 0, max: 100, step: 1, value: 0, class: 'np-zvol', 'aria-label': 'Selected zone volume' });
    const pct = h('span', { class: 'np-zpct' }, '—');
    const mute = h('button', { type: 'button', class: 'tbtn tog np-zmute', 'aria-label': 'Mute this zone', 'aria-pressed': 'false', onclick: () => {
      const g = zoneGroup(), zs = zoneMembers(); if (!g || !zs.length || !canControl(S)) return; const m = !zs.every(z => z.muted); for (const z of zs) z.muted = m;
      // F250-P8: Jukebox mute uses real /jukebox/zone/mute; normal zones keep /groups/{id}/mute.
      const muteReq = g.jukebox
        ? api('/jukebox/zone/mute', { method: 'POST', body: { muted: m } })
        : api(`/groups/${g.id}/mute`, { method: 'POST', body: { muted: m } });
      muteReq.catch(e => toast(e.message, true)); drawZoneVol(); } }, icon('volume'));
    r.addEventListener('pointerdown', () => { cancel(); pointerTarget = target(); });
    r.addEventListener('input', () => {
      markBusy(r);
      if (pointerTarget && pointerTarget !== target()) { cancel(); drawZoneVol(); return; }
      const zs = zoneMembers(); if (!zs.length || !canControl(S)) { cancel(); return; }
      if (base && base.key !== target()) { cancel(); drawZoneVol(); return; }
      const live = unlocked(zs); if (!live.length) return;
      if (!base) base = { zs: live, vols: live.map(z => z.volume), key: target() };
      const next = scaleTo(base.vols, +r.value, base.zs.map(z => z.volCap ?? 100));
      for (const [i, z] of base.zs.entries()) volSpeaker(z.id, next[i]);   // HWMP-35 rest: store (latest-wins, every other bar follows); HWMP-36: locked speakers were left out of live
      pct.textContent = r.value + '%'; r.style.setProperty('--v', r.value + '%'); });
    r.addEventListener('change', () => { base = null; pointerTarget = null; });
    r.addEventListener('pointerup', () => { pointerTarget = null; });
    r.addEventListener('pointercancel', () => { cancel(); pointerTarget = null; });
    window.addEventListener('wavwiz:zonesync', () => { cancel(); drawZoneVol(); });
    E.zoneVol = { r, pct, mute, cancel: () => cancel(true) };
    const wrap = h('div', { class: 'np-phvol', role: 'group', 'aria-label': 'Zone volume' }, mute, h('div', { class: 'np-zvolw' }, r, pct));
    watchVol(wrap, () => drawZoneVol(), () => isBusy(r));   // HWMP-35 rest: a speaker / mixer / Devices move repaints this bar in place
    return wrap;
  }
  function drawZoneVol() {
    const zv = E.zoneVol; if (!zv) return; const zs = zoneMembers(), v = phoneZoneLevel(zs), muted = !!zs.length && zs.every(z => z.muted);
    zv.r.disabled = zv.mute.disabled = !canControl(S) || !zs.length;
    if (!isBusy(zv.r) && document.activeElement !== zv.r) { zv.r.value = String(v); zv.r.style.setProperty('--v', v + '%'); }
    zv.pct.textContent = zs.length ? v + '%' : '—';
    zv.mute.classList.toggle('on', muted); zv.mute.setAttribute('aria-pressed', String(muted)); setIcon(zv.mute, muted ? 'mute' : 'volume'); zv.mute.setAttribute('aria-label', muted ? 'Unmute this zone' : 'Mute this zone');
  }
  // Collapse arrow = the same `plus listcol` toggle the Playlist uses (˅ / ˄, themed accent). Collapsing the control panel
  // slides it down to its header strip and the visualizer panel grows into the freed space. Saved per device.
  // 0.4.9 F67: on the phone the EQ / visualizer no longer take the space, so the card starts expanded unless the user folded it themselves
  const P0 = loadPanels(), phoneNp = typeof matchMedia === 'function' && matchMedia('(max-width:760px)').matches;
  // 0.4.9 F68: on the phone Now Playing IS the remote - never folded (the fold button is hidden there)
  let ctlCollapsed = P0.ctl === 'collapsed' && !phoneNp;   // 0.3.0 §6: one key for all panels
  const ctlColBtn = h('button', { class: 'plus listcol np-ctlcol', 'aria-label': 'Collapse or expand the playback controls', 'aria-expanded': String(!ctlCollapsed), title: 'Collapse / expand the controls', onclick: () => toggleCtl() }); setChev(ctlColBtn, ctlCollapsed ? 'u' : 'd');
  const ctlNow = h('span', { class: 'np-ctlnow small dim ell' }, '');
  // 0.2.3 U1 (replaces 0.2.2 T3): collapsed = ONE line - thumbnail, title · artist over a progress bar with elapsed / total, then every
  // control (heart, shuffle, prev, play/pause, next, repeat, volume + %, mute, EQ), all scaled to fit; nothing moves to the Playlist bar.
  // U3: the line wears the selected panel style (.pn-<style> on the panel: buttons, progress look, thumbnail effect) in the theme's colors.
  const sHeart = h('span', { class: 'np-heartslot' }, idleHeart());
  const sRate = h('span', { class: 'np-rateslot' });   // 0.8.2: 5 small stars after the heart in the bottom bar (local songs only)
  const sShuffle = h('button', { class: 'tbtn tog ww-shuf', 'aria-label': 'Shuffle', 'aria-pressed': 'false', onclick: () => shuffle.click() }, icon('shuffle'));
  const sRepeat = h('button', { class: 'tbtn tog ww-rep', 'aria-label': 'Repeat off', 'aria-pressed': 'false', title: 'Repeat off — click for all; long-press for one track', onclick: cycleRepeat }, icon('repeat'));
  wireRepeatOne(sRepeat, oneRepeat);   // F230: own secondary path (not only repeat.click())
  const sPrev = h('button', { class: 'tbtn', 'aria-label': 'Previous', onclick: () => act('/stream/prev') }, icon('prev'));
  const sNext = h('button', { class: 'tbtn', 'aria-label': 'Next', onclick: () => act('/stream/next') }, icon('next'));
  const sPlay = h('button', { class: 'tbtn play', 'aria-label': 'Play or pause', onclick: () => play.click() }, icon('play'));
  const sVol = mkVol(), sPct = h('span', { class: 'volpct' }, ''), sMute = mkMute(), sEq = mkEq();
  const sArtB = npArtBox({ cls: 'npa-sm' }), sArt = h('div', { class: 'ns-art' }, sArtB.el), sT1 = h('span', { class: 'ns-t1 ell' }, 'Nothing playing'), sT2 = h('span', { class: 'ns-t2 ell' }, '');
  const sElv = h('span', { class: 'ns-elv' }, '--:--'), sDur = h('span', { class: 'ns-dur' }, '-:--');
  const sFill = h('div', { class: 'fill' }), sKnob = h('div', { class: 'knob' }), sLedFill = h('div', { class: 'ns-ledfill' });
  const sWaveBase = h('div', { class: 'pn-wbars' }), sWaveTop = h('div', { class: 'pn-wbars on' }), sWaveClip = h('div', { class: 'pn-wclip' }, sWaveTop);
  const sEqBase = h('div', { class: 'pn-eqbars' }), sEqTop = h('div', { class: 'pn-eqbars on' }), sEqClip = h('div', { class: 'pn-wclip' }, sEqTop);
  const sProg = h('div', { class: 'ns-prog', role: 'slider', 'aria-label': 'Position', tabindex: 0, onclick: ev => seekFrac(fracAt(sProg, ev)) },
    h('div', { class: 'bar' }), sFill, sKnob, h('div', { class: 'ns-led', 'aria-hidden': 'true' }, sLedFill), h('div', { class: 'ns-wave', 'aria-hidden': 'true' }, sWaveBase, sWaveClip), h('div', { class: 'ns-eq', 'aria-hidden': 'true' }, sEqBase, sEqClip));
  const ctlStrip = h('div', { class: 'np-strip', role: 'group', 'aria-label': 'Now playing (compact)' },
    h('div', { class: 'ns-song' }, sArt, h('div', { class: 'ns-main' }, h('div', { class: 'ns-titles' }, sT1, h('span', { class: 'ns-dot', 'aria-hidden': 'true' }, '·'), sT2, zoneLink('zl-strip')), h('div', { class: 'ns-seek' }, sElv, sProg, sDur))),
    h('div', { class: 'ns-x', role: 'group', 'aria-label': 'Transport' }, sHeart, sRate, sShuffle, sPrev, sPlay, sNext, sRepeat),
    h('div', { class: 'ns-vol' }, sMute, mkMix(), sEq));
  // U2: with the Playlist minimized its title bar shows only "Up next: Title · Artist", centered on the Now Playing column (main.js places it)
  const nxArt = h('div', { class: 'pln-art' }), nxT1 = h('span', { class: 'pln-t1 ell' }, ''), nxT2 = h('span', { class: 'pln-t2 ell' }, '');
  const nextBlock = h('div', { class: 'plnext', 'aria-label': 'Up next', hidden: true }, h('span', { class: 'pln-lbl' }, 'UP NEXT'), nxArt, nxT1, h('span', { class: 'pln-dot', 'aria-hidden': 'true' }, '·'), nxT2);
  const ctlBody = h('div', { class: 'np-ctlbody' }, h('div', { class: 'np-tablemain' }, pnArt, tableMeta, h('div', { class: 'pn-ctl' }, tableXport, tableVol)));
  ctlPanel = h('section', { class: 'np-ctlpanel np-flat' + (ctlCollapsed ? ' collapsed' : '') + (scSide.isOpen() ? ' scopen' : ''), role: 'group', 'aria-label': 'Playback controls' },
    h('div', { class: 'pane-h' }, h('span', { class: 'np-ctltitle' }, 'NOW PLAYING'), ctlNow, ctlStrip, h('span', { class: 'grow' }), scSide.toggle, h('span', { class: 'row listcolwrap' }, ctlColBtn)), ctlBody, scSide.strip);
  let phoneFull = null;
  function applyNpStyle() {
    const p = loadNpPrefs();
    applyNpClasses(ctlPanel, p);   // F95: pn-seek-<line|wave|led|eq> + pn-btn-<round|soft|square|ring> + pn-art-<square|disc|record|cassette>
    for (const [k, v] of Object.entries(npVars(p))) ctlPanel.style.setProperty(k, v);
    if (phoneFull) applyBtnClass(phoneFull, p);   // 0.8.1 HWMP-29: phone transport row only (not seek/art, not the rest of the app)
  }
  panelTpl = ctlPanel;
  applyNpStyle(); window.addEventListener('wavwiz:npstyle', applyNpStyle);
  window.addEventListener('storage', ev => { if (ev.key === 'wavwiz.npstyle.v1') applyNpStyle(); });
  function toggleCtl(force) { holdPage();   // 0.4.9 F74: page held BEFORE the change (the scrollbar shows in the very first frame)
    ctlCollapsed = force ?? !ctlCollapsed;
    ctlPanel.classList.toggle('collapsed', ctlCollapsed);
    el.classList.toggle('ctlcollapsed', ctlCollapsed);
    setChev(ctlColBtn, ctlCollapsed ? 'u' : 'd');
    ctlColBtn.setAttribute('aria-expanded', String(!ctlCollapsed));
    savePanels({ ...loadPanels(), ctl: ctlCollapsed ? 'collapsed' : 'open', ctlSet: true });
    paintCollapsed();
    setTimeout(() => viz?.resize(), 340);
  }
  /** The desk knows the panel is collapsed (layout hooks); 0.2.3 U1: the song stays on the panel's own line. */
  function paintCollapsed() {
    el.closest?.('.desk')?.classList.toggle('npcollapsed', ctlCollapsed);
    window.dispatchEvent(new CustomEvent('wavwiz:npcollapsed', { detail: ctlCollapsed }));
  }
  // Visualizer panel: just the stage (0.2.1 F3: no header bar). Source chip (AirPlay / Spotify Connect) floats in the stage corner.
  // 0.8.2: on a TV the visualizer is hidden, so this band holds a large contain-fit album cover above the title/controls (CSS shows it only on html.tv).
  const tvArt = h('div', { class: 'np-tvart', 'aria-hidden': 'true' });
  const vizPanel = h('section', { class: 'np-vizpanel', 'aria-label': 'Visualizer' }, stage, tvArt);
  const ovTitles = { children: [ovT1, ovT2] };   // draw() updates title/artist via E.ovTitles
  const el = h('section', { class: 'nowcol np8 np12' + (ctlCollapsed ? ' ctlcollapsed' : ''), id: 'p-now', 'aria-label': 'Now playing' },
    h('h2', { class: 'sr-only' }, 'Now playing'), vizPanel,
    h('div', { class: 'np-row' },
      h('div', { class: 'np-meta' }, art, h('div', { class: 'titles' }, t1, t2, zoneLink('zl-meta'), genre, t3))),
    ctlPanel, upnext, strip, checklist);
  // F250-P5: a presentation of this persistent Now instance, not a second
  // player/clock. Full phone view deliberately maps saved NP looks to square
  // art + a line seek; preferences remain untouched for desktop/mini previews. (0.8.1: except the Record art, see phoneRec.)
  let songMenu = null;
  const closePhone = () => { songMenu?.close(); songMenu = null; E.zoneVol.cancel(); };
  const phoneCollapse = h('button', { type: 'button', class: 'np-phone-collapse', 'aria-label': 'Collapse Now Playing', onclick: () => ctl.go('now:collapse') }, icon('chevD'));   // 0.6.8-#11b: centered square chevron
  const phoneMore = h('button', { type: 'button', class: 'np-phone-more', 'aria-label': 'Current song actions', 'aria-haspopup': 'menu', disabled: true,
    onclick: () => { songMenu?.close(); songMenu = openNowSongMenu(S, ctl, phoneMore); } }, '⋯');
  const phoneArt = h('div', { class: 'np-phone-art' });
  // 0.8.1 render 4: the one saved look the full phone view keeps is the Record (approved render): the turntable sits over the square cover.
  const phoneRec = recordEl(); phoneArt.append(phoneRec);
  const paintPhoneArt = () => phoneArt.classList.toggle('pn-art-record', loadNpPrefs().art === 'record');
  paintPhoneArt(); window.addEventListener('wavwiz:npstyle', paintPhoneArt); window.addEventListener('storage', ev => { if (ev.key === 'wavwiz.npstyle.v1') paintPhoneArt(); });
  const phoneTitle = h('h1', {}, 'Nothing playing'), phoneArtist = h('div', { class: 'np-phone-artist' }), phoneHeart = h('span', { class: 'np-phone-heart' }, idleHeart()), phoneRate = h('span', { class: 'np-phone-rate' });   // 0.8.2 (approved 05c): star chip beside the heart -> rate popover
  const phoneFill = h('i'), phoneElapsed = h('span', {}, '--:--'), phoneDuration = h('span', {}, '--:--');
  const canSeekPhone = () => canControl(S) && !!S.now?.item && !isLive(S.now.item) && Number.isFinite(S.now.durationMs) && S.now.durationMs > 0;
  // 0.8.1 t2724u: the phone track bar follows Settings > Appearance > Now Playing > Track bar (data-seek = line | wave | led | eq), the same
  // bars as the PC panel and the Settings preview. The layers are drawn only (pointer-events none); a tap still seeks by x on phoneSeek.
  const pWaveBase = h('div', { class: 'pn-wbars' }), pWaveTop = h('div', { class: 'pn-wbars on' }), pWaveClip = h('div', { class: 'pn-wclip' }, pWaveTop);
  const pEqBase = h('div', { class: 'pn-eqbars' }), pEqTop = h('div', { class: 'pn-eqbars on' }), pEqClip = h('div', { class: 'pn-wclip pn-eqclip' }, pEqTop);
  const pLedFill = h('div', { class: 'pn-ledfill' });
  const phoneSeek = h('div', { class: 'np-phone-seek', role: 'slider', tabindex: 0, 'aria-label': 'Song position', 'aria-valuemin': 0, 'aria-valuemax': 100,
    onclick: ev => { if (canSeekPhone()) seekFrac(fracAt(phoneSeek, ev)); } }, phoneFill,
    h('div', { class: 'np-phone-sk np-phone-skwave', 'aria-hidden': 'true' }, pWaveBase, pWaveClip),
    h('div', { class: 'np-phone-sk np-phone-skeq', 'aria-hidden': 'true' }, pEqBase, pEqClip),
    h('div', { class: 'np-phone-sk np-phone-skled', 'aria-hidden': 'true' }, pLedFill));
  const paintPhoneSeek = () => { const p = loadNpPrefs(); phoneSeek.dataset.seek = p.seek; for (const [k, v] of Object.entries(npVars(p))) phoneSeek.style.setProperty(k, v); };
  paintPhoneSeek(); window.addEventListener('wavwiz:npstyle', paintPhoneSeek); window.addEventListener('storage', ev => { if (ev.key === 'wavwiz.npstyle.v1') paintPhoneSeek(); });
  phoneSeek.addEventListener('keydown', ev => { if (canSeekPhone()) keySeek(ev); });
  const proxy = (label, source, name) => h('button', { type: 'button', class: 'np-phone-' + name + (name === 'shuffle' ? ' ww-shuf' : name === 'repeat' ? ' ww-rep' : ''), 'aria-label': label,
    onclick: () => { if (canControl(S)) source.click(); } }, icon(name));
  const phoneShuffle = proxy('Shuffle', shuffle, 'shuffle'), phonePrev = proxy('Previous', prev, 'prev'), phonePlay = proxy('Play', play, 'play'), phoneNext = proxy('Next', next, 'next'), phoneRepeat = proxy('Repeat off', repeat, 'repeat');
  wireRepeatOne(phoneRepeat, () => { if (canControl(S)) oneRepeat(); });
  const phoneZone = h('span', { class: 'np-phone-zone-name' });
  const phoneLookOn = () => document.documentElement.classList.contains('phonelook');
  // 0.8.1 phone viz (option A, t2701 approved): on a real phone (html.handset - never a narrow PC window, phonelook stays look-only) a tap on
  // the art square swaps cover art / Record <-> the chosen visualizer drawn in the square. Default = cover art (first run unchanged); the choice
  // lasts for this tab session. The Viz exists ONLY while the visualizer side is on screen: cover art, another view, a hidden page or the
  // Jukebox screen destroy it (no rAF / analyser / GL work). Quality follows Settings > Visualizer (Auto = light on phones).
  const PV_KEY = 'wavwiz.phoneviz';
  const handsetOn = () => { const c = document.documentElement.classList; return c.contains('handset') && !c.contains('tv'); };   // an Android TV browser can carry handset; TV is html.tv
  let phoneVizOn = false; try { phoneVizOn = sessionStorage.getItem(PV_KEY) === '1'; } catch { /* private mode */ }
  let pviz = null;
  const phoneVizHost = h('div', { class: 'np-phone-viz', 'aria-hidden': 'true' });
  phoneArt.append(phoneVizHost);
  function ensurePhoneViz() {
    const hs = handsetOn(), showViz = hs && phoneVizOn;
    phoneArt.classList.toggle('pn-art-viz', showViz);
    if (hs) { phoneArt.setAttribute('role', 'button'); phoneArt.tabIndex = 0; phoneArt.setAttribute('aria-pressed', String(showViz)); phoneArt.setAttribute('aria-label', showViz ? 'Show album art' : 'Show visualizer'); }
    const want = showViz && phoneLookOn() && phoneArt.isConnected && phoneArt.offsetWidth > 0 && !document.hidden && !kioskOpen() && !vizPrefs().forced;
    if (!want) { if (pviz) { pviz.destroy(); pviz = null; } return; }
    if (!pviz) { pviz = new Viz(phoneVizHost); pviz.start(); }
  }
  function togglePhoneViz() {
    if (!handsetOn()) return;
    phoneVizOn = !phoneVizOn; try { sessionStorage.setItem(PV_KEY, phoneVizOn ? '1' : '0'); } catch { /* ok */ }
    ensurePhoneViz();
  }
  phoneArt.addEventListener('click', ev => { if (ev.target.closest?.('a,button,input')) return; togglePhoneViz(); });
  phoneArt.addEventListener('keydown', ev => { if (handsetOn() && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); togglePhoneViz(); } });
  try { new ResizeObserver(() => ensurePhoneViz()).observe(phoneArt); } catch { /* old browser */ }
  document.addEventListener('visibilitychange', () => ensurePhoneViz());
  window.addEventListener('wavwiz:kiosk', () => ensurePhoneViz());
  window.addEventListener('wavwiz:viz', () => { if (pviz) { const p = vizPrefs(); pviz.setLight(); if (pviz.engine !== p.engine) pviz.useEngine(p.engine); } ensurePhoneViz(); });
  phoneFull = h('section', { class: 'np-phone-full', hidden: !phoneLookOn(), 'aria-label': 'Full Now Playing' },
    // 0.7.3 fix073d (t2266u): the "on <zone> ▾" pill sits on the title line, right after "Now Playing" (like the Queue's "QUEUE" + pill);
    // its old row goes to the album art
    h('header', { class: 'np-phone-head' }, phoneCollapse, h('div', { class: 'np-phone-htitle' }, h('b', {}, 'Now Playing'), h('div', { class: 'np-phone-zone' }, phoneZone, zoneLink('zl-fullphone'))), phoneMore),
    phoneArt, h('div', { class: 'np-phone-titles' }, h('div', {}, phoneTitle, phoneArtist), phoneRate, phoneHeart),
    h('div', { class: 'np-phone-progress' }, phoneSeek, h('div', { class: 'np-phone-times' }, phoneElapsed, phoneDuration)),
    h('div', { class: 'np-phone-transport', role: 'group', 'aria-label': 'Transport' }, phoneShuffle, phonePrev, phonePlay, phoneNext, phoneRepeat), phoneZoneVol,
    h('div', { class: 'np-phone-actions' }, h('button', { type: 'button', class: 'np-phone-queue', onclick: () => ctl.go('queue') }, 'Queue'), h('button', { type: 'button', class: 'np-phone-sound', onclick: () => ctl.openEq?.() }, 'Sound')),
    h('details', { class: 'np-phone-extras' }, h('summary', {}, 'More playback controls'), (isRealPhone() ? h('div', { class: 'row wrap np-phone-xrow' }, ...(isHandset() ? [mkSleepIc(), mkSoundX()] : [mkMix(), mkSleepIc(), mkSc('np-phone-shortcuts')]))
      // 0.6.9 #8: a narrow PC window (not a phone or tablet): ONE no-wrap row - Sleep, Master volume, then the pins in the same rounded-square
      // buttons; no Home, and a Sleep / Master volume pin is not drawn again (the row already has them). Phones keep their 0.6.8 row.
      : h('div', { class: 'row np-phone-xrow np-xrow-pc' }, mkSleepIc(), mkSoundX(), mkMix(), shortcutsRow({ run: id => ctl.runShortcut?.(id), home: false, cls: 'np-phone-shortcuts np-xpins', exclude: ['sleep', 'mixer'], fit: 'siblings', btnW: 52 }).el))));   // 0.6.8-#11a/d: phones drop the extra mixer (Sound + the volume row cover it), Home and pins
  el.prepend(phoneFull);
  applyBtnClass(phoneFull, loadNpPrefs());
  const syncPhoneFull = () => { const on = phoneLookOn(); phoneFull.hidden = !on; if (!on) closePhone(); ensurePhoneViz(); };
  window.addEventListener('wavwiz:phonelook', syncPhoneFull);
  // 0.6.8-#4: zonesync fires on every zones refresh (poll / ws); close the song menu only when its song/zone context really changed
  window.addEventListener('wavwiz:zonesync', () => { if (songMenu && !songMenu.valid?.()) { songMenu.close(); songMenu = null; } phoneMore.disabled = !currentSongContext(S); const zc = currentZone(); phoneZone.textContent = zc?.name || 'No zone selected'; phoneZone.hidden = !!zc; });   // fix073d: the title-line pill and "No zone selected" never show together
  window.addEventListener('resize', () => { if (!phoneLookOn()) closePhone(); });
  E.ovTitles = ovTitles;

  const miniArtB = npArtBox({ cls: 'npa-sm npa-phone' }), miniCover = h('div', { class: 'mini-art', onclick: ev => { ev.stopPropagation(); ctl.go('now'); } }, miniArtB.el), miniT = h('div', { class: 't1 ell' }, 'Nothing playing'), miniS = h('div', { class: 't2 ell' });
  // F250-P1: one persistent projection of this Now instance, not another player.
  // Native body button is keyboard-reachable; the zone picker is not nested in it
  // (and the art is a sibling so it can span the full banner height on a phone).
  const miniPlay = h('button', { type: 'button', class: 'tbtn play mini-play', disabled: true, 'aria-label': 'Play', onclick: ev => { ev.stopPropagation(); if (canControl(S)) play.click(); } }, icon('play'));
  const miniOpen = h('button', { type: 'button', class: 'mini-open', 'aria-label': 'Open Now Playing', onclick: ev => { ev.stopPropagation(); ctl.go('now'); } }, h('div', { class: 'grow' }, miniT, miniS));
  const mini = h('section', { class: 'mini', 'aria-label': 'Now playing', onclick: () => ctl.go('now') }, miniCover, miniOpen, h('div', { class: 'mini-zone' }, zoneLink('zl-phone')), miniPlay);

  // 0.2.0 items 16 + 27: full-width Now Playing bar for the expanded Library / Devices views (art, titles, transport, seek + times,
  // this-device volume, Mute, More). Same Classic button style as the panel.
  const barArtB = npArtBox({ cls: 'npa-sm' }), barCover = h('div', { class: 'npb-art' }, barArtB.el), barT1 = h('div', { class: 't1 ell' }, 'Nothing playing'), barT2 = h('div', { class: 't2 ell' });
  const barFill = h('div', { class: 'fill' }), barKnob = h('div', { class: 'knob' }), barElv = h('span', { class: 'np-elv' }, '--:--'), barRev = h('span', { class: 'np-rev' }, '-:--');
  const barProg = h('div', { class: 'prog', role: 'slider', 'aria-label': 'Position', tabindex: 0, onclick: ev => { if (!canControl(S) || !S.now?.item || isLive(S.now.item)) return; const r = barProg.getBoundingClientRect(); act('/stream/seek', { ms: Math.round(Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)) * S.now.durationMs) }); } }, h('div', { class: 'bar' }), barFill, barKnob);
  const barPlay = h('button', { class: 'tbtn play', 'aria-label': 'Play or pause', onclick: () => play.click() }, icon('play'));
  const barVol = mkVol(), barMute = mkMute(), barPct = h('span', { class: 'volpct small dim' }, '');
  const barEq = mkEq();
  const npbar = h('section', { class: 'npbar', 'aria-label': 'Now playing (compact)' },
    barCover, h('div', { class: 'npb-titles' }, barT1, h('div', { class: 'zl-line' }, barT2, zoneLink('zl-bar'))), barHeart,
    h('div', { class: 'transport npb-x', role: 'group', 'aria-label': 'Transport' }, h('button', { class: 'tbtn', 'aria-label': 'Previous', onclick: () => act('/stream/prev') }, icon('prev')), barPlay, h('button', { class: 'tbtn', 'aria-label': 'Next', onclick: () => act('/stream/next') }, icon('next'))),
    h('div', { class: 'npb-seek' }, barElv, barProg, barRev),
    h('div', { class: 'npb-vol' }, mkSleep(), barMute, mkMix(), barEq), mkSc('npb-sc'));
  function syncVol(v, from) { for (const r of [vol, barVol, sVol]) if (r !== from && document.activeElement !== r) r.value = v; volPct.textContent = barPct.textContent = sPct.textContent = Math.round(v) + '%'; }
  /** This device's volume / mute on the panel, the mini bar and the header tag. */
  function drawMine() {
    const z = me(), can = canControl(S) && !!z;
    const lock = zoneBpLocked(z);
    for (const r of [vol, barVol, sVol]) { r.disabled = !can || lock; r.title = lock ? 'Bit-perfect, fixed 100 %: use your amplifier’s volume.' : (z ? `Volume of this device (${z.name})` : 'This page is not playing as a speaker yet'); }
    drawZoneVol();
    syncVol(z ? shownLevel(z) : 0); if (!z) volPct.textContent = barPct.textContent = sPct.textContent = '—';
    for (const b of [muteBtn, barMute, sMute]) { b.disabled = !can; b.classList.toggle('on', !!z?.muted); b.setAttribute('aria-pressed', String(!!z?.muted)); setIcon(b, z?.muted ? 'mute' : 'volume'); b.title = z?.muted ? 'Unmute this device' : 'Mute this device'; }
  }

  // 0.3.0 §3: EQ is the default center view; the toggle beside Looks switches EQ ⇄ Visualizer (remembered on this device)
  let center = loadCenter(), eqv = null; const eqHost = h('div', { class: 'np-eqhost' });
  stage.append(eqHost);
  function setCenter(m) { center = saveCenter(m); ensureViz(); drawVBtns(); paintStage(); }
  // 0.3.1 B18 (viz-controls-icons): ONE overlay group of 28x28 icon buttons in the stage's top-right corner, muted Lock EQ style, theme
  // variables only, labels in tooltips + aria-labels. B17: Lock EQ lives in this group, above every glow / visualizer layer.
  let looksPop = null;
  const OV_LABEL = { lock: l => (l ? 'Lock EQ (locked) - click to unlock' : 'Lock EQ'), swap: () => (center === 'eq' ? 'Show the visualizer' : 'Show the EQ'), looks: () => 'Looks', full: () => 'Full screen', power: on => (on ? 'Visualizer on - click to turn off' : 'Visualizer off - click to turn on'), popout: () => 'Pop out' };
  function ovBtn(name, label, on, onclick, iconName = name) {
    const b = h('button', { type: 'button', class: 'ib ov-' + name + (name === 'swap' ? ' np-centertoggle' : '') + (on ? ' on' : ''), 'aria-label': label, title: label, 'data-ov': name, onclick });
    if (name === 'lock' || name === 'swap' || name === 'power' || name === 'looks') b.setAttribute('aria-pressed', String(!!on));
    b.innerHTML = ovSvg(iconName); return b;
  }
  function applyLooks() {
    const l = loadLooks(), f = Math.min(1, l.overlay / 50), x = Math.max(0, (l.overlay - 50) / 50);
    vbtns.style.setProperty('--ov-rest', String(btnOpacity(l.btn)));
    stage.style.setProperty('--wz-ovf', f.toFixed(2)); stage.style.setProperty('--wz-ovx', x.toFixed(2));
  }
  // 0.5.1: refresh the open popover's values IN PLACE - rebuilding it on every input event (Overlay opacity / Button transparency save -> wavwiz:looks)
  // replaced the slider under the pointer, so those drags froze. The input being dragged is left alone.
  const syncLooks = () => { if (!looksPop) return; const eng = vizPrefs().engine; for (const r of looksPop.querySelectorAll('input[data-look]')) { if (r === document.activeElement) continue; const v = getLook(r.dataset.look, eng); r.value = v; const o = r.parentElement?.querySelector('.p'); if (o) o.textContent = v + '%'; } };
  window.addEventListener('wavwiz:looks', () => { applyLooks(); syncLooks(); });
  function drawVBtns() {
    const p = vizPrefs(), locked = loadEqLock(), mode = center;
    const want = overlayButtons(mode, { popout: !inDesktopPlayer() && !isRealPhone() });   // 0.6.8-#5: pop-out is kept in a narrow PC window
    const make = {
      lock: () => ovBtn('lock', OV_LABEL.lock(locked), locked, () => { saveEqLock(!loadEqLock()); drawVBtns(); }, locked ? 'lock' : 'unlock'),
      swap: () => ovBtn('swap', OV_LABEL.swap(), mode === 'viz', () => { closeLooks(); setCenter(mode === 'eq' ? 'viz' : 'eq'); }),
      looks: () => ovBtn('looks', OV_LABEL.looks(), !!looksPop, ev => { ev.stopPropagation(); looksPop ? closeLooks() : openLooks(); }),
      full: () => ovBtn('full', OV_LABEL.full(), false, () => (mode === 'viz' ? fullscreen() : stageFull())),
      power: () => ovBtn('power', OV_LABEL.power(p.on), p.on, () => { p.on = !p.on; saveVizPrefs(p); ensureViz(); drawVBtns(); paintStage(); }),
      popout: () => ovBtn('popout', OV_LABEL.popout(), false, () => window.open('/viz.html', 'wavwiz-viz', 'popup,width=960,height=600')),
    };
    vbtns.replaceChildren(...want.map(n => make[n]()));
    vbtns.setAttribute('role', 'toolbar'); vbtns.setAttribute('aria-label', mode === 'eq' ? 'EQ controls' : 'Visualizer controls');
    vbtns.classList.toggle('solid', !!looksPop); applyLooks();
  }
  // full screen in EQ mode = the whole stage (EQ + glow); visualizer mode keeps its own full-screen view
  function stageFull() { try { if (document.fullscreenElement) document.exitFullscreen(); else stage.requestFullscreen?.().catch(() => {}); } catch { /* optional */ } }
  /** The Looks popover: 300 px, --panel, 2 px accent top border; bottom sheet on phones. Closes on outside click / Esc / second click; focus trapped. */
  function openLooks() {
    closeLooks(); const ret = document.activeElement;
    looksPop = h('div', { class: 'looks-pop' + (isPhone() ? ' sheet' : ''), role: 'dialog', 'aria-modal': 'false', 'aria-label': (center === 'eq' ? 'EQ' : 'Visualizer') + ' looks' });
    looksPop._ret = ret; paintLooks(); stage.append(looksPop); drawVBtns();
    looksPop.querySelector('input')?.focus();
    setTimeout(() => document.addEventListener('pointerdown', outside, true), 0); document.addEventListener('keydown', popKeys, true);
  }
  function paintLooks() {
    const mode = center, eng = vizPrefs().engine, rows = looksRows(mode);
    const rowEl = ([k, label]) => {
      const v = getLook(k, eng), out = h('span', { class: 'p mono' }, v + '%');
      const r = h('input', { type: 'range', min: 0, max: 100, step: 1, value: v, class: 'dvol', 'aria-label': label, 'data-look': k, 'data-coarse': 10,
        oninput: ev => { out.textContent = setLook(k, +ev.target.value, eng) + '%'; } });
      r.addEventListener('keydown', ev => { if (!['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft'].includes(ev.key) || !ev.shiftKey) return; ev.preventDefault(); r.value = stepPct(+r.value, /Up|Right/.test(ev.key) ? 1 : -1, true); r.dispatchEvent(new Event('input')); });
      return h('label', { class: 'looks-row' }, h('span', null, label), r, out);
    };
    const extra = mode === 'viz' ? h('label', { class: 'looks-row looks-sw' }, h('span', null, 'Visualizer'), h('input', { type: 'checkbox', checked: vizPrefs().on, 'aria-label': 'Visualizer on', onchange: ev => { const p = vizPrefs(); p.on = ev.target.checked; saveVizPrefs(p); ensureViz(); drawVBtns(); paintStage(); } }), h('span', { class: 'p' }, '')) : null;
    looksPop.replaceChildren(h('h4', null, mode === 'eq' ? 'EQ LOOKS' : 'VISUALIZER LOOKS'), ...rows.map(rowEl), extra,
      h('div', { class: 'looks-ft' }, h('span', { class: 's' }, 'Wheel ±1 · Shift ±10'),
        h('button', { type: 'button', class: 'btn', onclick: () => { resetLooks(mode, eng); paintLooks(); } }, 'Reset'),
        h('button', { type: 'button', class: 'btn', onclick: () => { closeLooks(); ctl.go(mode === 'eq' ? 'settings:eqstyle' : 'visualizer'); } }, 'More…')));
  }
  const outside = ev => { if (looksPop && !looksPop.contains(ev.target) && !ev.target.closest?.('.ov-looks')) closeLooks(); };
  function popKeys(ev) {
    if (!looksPop) return;
    if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); closeLooks(true); return; }
    if (ev.key === 'Tab') {   // focus stays inside the popover
      const f = [...looksPop.querySelectorAll('input,button')].filter(e => !e.disabled); if (!f.length) return;
      const i = f.indexOf(document.activeElement); ev.preventDefault();
      f[(i + (ev.shiftKey ? -1 : 1) + f.length) % f.length].focus();
    }
  }
  function closeLooks(refocus) {
    if (!looksPop) return; const ret = looksPop._ret; looksPop.remove(); looksPop = null;
    document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', popKeys, true);
    drawVBtns(); if (refocus) (vbtns.querySelector('.ov-looks') || ret)?.focus?.();
  }
  window.addEventListener('wavwiz:eqlock', () => drawVBtns());
  function ensureViz() {
    const p = vizPrefs();
    // 0.3.0 §3: the EQ view lives only while shown; the visualizer renders ONLY while selected (no rAF, analyser or GL work when hidden or under the Jukebox screen)
    const covered = listCovers()   // 0.3.3 G5: Now Playing slid up over the EQ / visualizer - nothing renders underneath
      || (document.documentElement.classList.contains('handset') && !document.documentElement.classList.contains('tv'));   // 0.8.1 phone viz: a phone never shows this stage (the art square has its own Viz)
    if (center === 'eq' && !kioskOpen() && !covered) { if (!eqv) eqv = centerEq(S, eqHost); else eqv.refresh(); } else if (eqv) { eqv.destroy(); eqv = null; }
    if (!p.on || center !== 'viz' || kioskOpen() || document.hidden || covered) { if (viz) { viz.destroy(); viz = null; } vizState = { audible: false, error: null, preset: '' }; paintStage(); return; }
    // Start even when idle so every look can show its calm idle animation.
    if (!viz) {
      viz = new Viz(host, { onStatus: (k, t) => { if (k === 'audible') vizState.audible = t === 'yes'; else if (k === 'error') vizState.error = t; else if (k === 'preset') { vizState.preset = t; drawVBtnsSoon(); } paintStage(); } });
      viz.start().then(drawVBtns);
    }
  }
  let vbT = 0; const drawVBtnsSoon = () => { clearTimeout(vbT); vbT = setTimeout(drawVBtns, 50); };
  function paintStage() {
    const p = vizPrefs();
    // Show canvas whenever viz is on and healthy (including idle animation); cover only when viz off.
    const show = center === 'viz' && p.on && viz?.ok;
    stage.classList.toggle('viz', !!show); stage.classList.toggle('eqmode', center === 'eq'); vname.textContent = vizState.error ? vizState.error : '';
    vname.classList.toggle('bad', !!vizState.error);
  }
  let fullMini = null;
  function fullscreen() {
    if (overlay) return closeFull();
    overlay = h('div', { class: 'vizfull', role: 'dialog', 'aria-label': 'Visualizer full screen' }, h('button', { class: 'x ww-close', onclick: closeFull }, '✕ Close'));
    overlay.prepend(host); document.body.append(overlay); stage.classList.remove('viz'); viz?.resize();
    overlay.addEventListener('dblclick', closeFull); overlay.addEventListener('click', ev => { if (ev.target === host || ev.target.tagName === 'CANVAS') viz?.next(); });
    try { overlay.requestFullscreen?.().catch(() => {}); } catch { /* optional */ }
    // 0.3.8 L47: a softly glowing button bottom right; hover floats the mini player over the visualizer (same bridge + 300 ms grace as the Devices button, L41). The button dims and the cursor hides when the mouse is idle.
    const fm = h('div', { class: 'vfmini', 'data-vf': '1' }, h('button', { type: 'button', class: 'vfbtn', 'aria-label': 'Mini player', title: 'Mini player (hover)' }, '♪'), h('div', { class: 'vfpop' }));
    fm.querySelector('.vfbtn').addEventListener('click', () => { if (!canHover()) fm.classList.toggle('open'); });   // 0.8.1 (t2776u): touch has no hover, so a tap opens / closes the mini player
    overlay.append(fm); try { fullMini = mountMini(fm.querySelector('.vfpop'), { embedded: true, run: id => { closeFull(); ctl.runShortcut?.(id); }, home: () => { closeFull(); ctl.goHome?.(); } }); fm.querySelector('.vfpop').append(fullMini.root); } catch { /* optional */ }
    let idleT = 0; const wake = () => { overlay?.classList.remove('idle'); clearTimeout(idleT); idleT = setTimeout(() => { if (overlay && !fm.matches(':hover') && !fm.matches(':focus-within')) overlay.classList.add('idle'); }, 3000); };
    overlay.addEventListener('mousemove', wake); overlay.addEventListener('pointerdown', wake); wake(); overlay._idleStop = () => clearTimeout(idleT);
    document.addEventListener('fullscreenchange', fsc); document.addEventListener('keydown', esc);
  }
  const fsc = () => { if (!document.fullscreenElement && overlay) closeFull(); };
  const esc = ev => { if (ev.key === 'Escape' && overlay) closeFull(); };
  function closeFull() {
    if (!overlay) return; overlay._idleStop?.(); try { fullMini?.destroy(); } catch { /* ok */ } fullMini = null; document.removeEventListener('fullscreenchange', fsc); document.removeEventListener('keydown', esc);
    stage.insertBefore(host, srcChip); overlay.remove(); overlay = null; try { if (document.fullscreenElement) document.exitFullscreen(); } catch { /* ok */ } viz?.resize(); paintStage();
  }
  window.addEventListener('wavwiz:kiosk', () => { ensureViz(); paintStage(); });
  window.addEventListener('wavwiz:listcover', () => { ensureViz(); paintStage(); });
  document.addEventListener('visibilitychange', () => { ensureViz(); paintStage(); });
  window.addEventListener('wavwiz:viz', () => { const p = vizPrefs(); if (viz) { viz.setLight(); if (viz.engine !== p.engine) viz.useEngine(p.engine); } ensureViz(); drawVBtns(); paintStage(); });

  function draw() {
    const n = S.now; if (!n) return;
    const it = n.item, radio = it?.kind === 'radio';
    document.documentElement.classList.toggle('ww-liveradio', radio);   // 0.8.4: phone hides Shuffle / Repeat while live radio plays (CSS, html.handset only)
    // 0.6.8-#8: radio = song title / "artist · station" when the station names them (plain or iHeart key=value metadata)
    t1.textContent = it ? (radio ? (n.liveSong || n.liveTitle || it.title) : it.title) : 'Nothing playing';
    t2.textContent = it ? (radio ? (n.liveSong && n.liveArtist ? `${n.liveArtist} · ${it.title}` : n.liveTitle ? it.title : 'Internet radio') : (it.artist || ' ')) : 'Pick something from the library';
    if (E.ovTitles) { E.ovTitles.children[0].textContent = t1.textContent; E.ovTitles.children[1].textContent = t2.textContent; }
    { const it2 = S.now?.item; ovAA.textContent = it2 && it2.kind !== 'radio' ? [it2.artist, it2.album].filter(Boolean).join(' - ') : t2.textContent.trim(); ovAA.title = ovAA.textContent; ovAl.textContent = it2 && it2.kind !== 'radio' ? it2.album || '' : ''; for (const e of [t2, ovT2]) e.dataset.album = ovAl.textContent;
      const rad = !it2 || it2.kind === 'radio'; aaArtistLbl.hidden = rad; aaArtist.textContent = rad ? t2.textContent.trim() : (it2.artist || ''); aaAlbum.textContent = ovAl.textContent; aaAlbumWrap.hidden = !ovAl.textContent; aaLine.title = [aaArtist.textContent, aaAlbum.textContent].filter(Boolean).join(' · '); }   // F102e: phone shows Artist · Album on one line
    ctlNow.textContent = it ? [t1.textContent, t2.textContent.trim()].filter(Boolean).join(' — ') : '';
    // genre line (mockup: "Ambient • Electronica"); falls back to album • year when the file has no genre tag
    const genres = it?.genre ? String(it.genre).split(/\s*[;/,|]\s*/).filter(Boolean).slice(0, 3) : [];
    const bits = it ? (genres.length ? genres : [it.album, it.year || null].filter(Boolean)) : [];
    if (radio && it) t3line.textContent = [it.genre || null, 'Internet radio'].filter(Boolean).join(' • ');
    else if (isReceiver(it)) t3line.textContent = [it.album || null, sourceLabel(it)].filter(Boolean).join(' • ');
    else t3line.textContent = bits.length ? bits.join(' • ') : '';
    genre.title = it ? [it.album, it.year].filter(Boolean).join(' • ') : '';
    genre.classList.toggle('on', n.state === 'playing');
    t3.textContent = n.notice || '';
    phoneTitle.textContent = t1.textContent; phoneArtist.textContent = t2.textContent;
    const choice = currentZone(); phoneZone.textContent = choice?.name || 'No zone selected';
    // 0.6.8 zone fix: zoneLink names the zone itself now (one zone or many); this plain label only says "No zone selected" when there is none.
    phoneZone.hidden = !!choice;
    phoneMore.disabled = !currentSongContext(S);
    if (songMenu && !songMenu.valid()) { songMenu.close(); songMenu = null; }
    const ait = liveRadioItem(n);   // 0.6.8-#8: radio song picture when the station sends one
    const src = itemArtUrl(ait, 768), srcMd = itemArtUrl(ait, 384), srcSm = itemArtUrl(ait, 96);
    const npk = npKey(ait, src);   // 0.5.0 F123: key includes artist + album so a new track with the same (missing) art rebuilds
    if (coverHolder.dataset.src !== npk) {
      coverHolder.dataset.src = npk;
      const nowcol = ctlPanel.closest('.nowcol');
      pnArt.style.setProperty('--np-cover', 'none'); phoneArt.style.setProperty('--np-cover', 'none'); nowcol?.style.setProperty('--np-bloom', 'none');   // F123: only a loaded track picture feeds bloom / jacket
      const realMd = u => { if (coverHolder.dataset.src === npk) { pnArt.style.setProperty('--np-cover', `url("${u}")`); phoneArt.style.setProperty('--np-cover', `url("${u}")`); } };   // F104: Jacket vinyl center label = cover crop
      const realSm = u => { if (coverHolder.dataset.src === npk) nowcol?.style.setProperty('--np-bloom', `url("${u}")`); };   // F102: phone cover bloom
      coverHolder.replaceChildren(npCover(ait, 768, ''));
      art.replaceChildren(npCover(ait, 384, 'md', realMd));
      miniArtB.setCover(npCover(ait, 96, 'sm', realSm));
      phoneArt.replaceChildren(npCover(ait, 768, ''), phoneRec, phoneVizHost);   // 0.8.1: the art-square visualizer layer stays
      pnCover.replaceChildren(npCover(ait, 384, 'md')); pnRefl.replaceChildren(npCover(ait, 384, 'md'));
      // t2731u: each Record label follows the cover in its OWN box (the one laid out at that size; the hidden 'md' cover above is lazy and may
      // never load there), including the artist-photo fallback the Queue shows. Nothing loaded = the initials label (t2730u).
      const realLoaded = host => (host.style.getPropertyValue('--np-cover') || 'none') !== 'none';
      const recCov = (box, host) => watchCover(box.firstChild, u => { if (coverHolder.dataset.src === npk && (u || !realLoaded(host))) host.style.setProperty('--np-cover', u ? `url("${u}")` : 'none'); });
      recCov(phoneArt, phoneArt); recCov(pnCover, pnArt);
      sArtB.setCover(npCover(ait, 96, 'sm'));
      // 0.8.2: same art source / fallback as the thumbnail (npCover); empty when nothing is playing — never a broken image.
      if (ait) tvArt.replaceChildren(npCover(ait, 768, '')); else tvArt.replaceChildren();
    }
    { const ra = it ? (radio && n.liveArtist) || it.artist || '' : '', rt = it ? (radio && (n.liveSong || n.liveTitle)) || it.title || '' : ''; for (const r of [pnArt, phoneArt, sArtB.el, miniArtB.el, barArtB.el]) setRecordText(r, ra, rt); }   // t2730u: no-art record label
    const wseed = it ? (it.id ?? it.title ?? '') + '' : '';
    if (pnWave.dataset.seed !== wseed) {
      pnWave.dataset.seed = wseed; const hs = waveBars(wseed || 'idle');
      for (const box of [waveBase, waveTop, sWaveBase, sWaveTop]) box.replaceChildren(...hs.map(v => h('i', { style: `height:${Math.round(v * 100)}%` })));
      for (const box of [pWaveBase, pWaveTop]) box.replaceChildren(...hs.map(v => h('i', { style: `height:${Math.round(v * 100)}%` })));   // t2724u: phone track bar
      const es = eqBars(wseed || 'idle'), es2 = eqBars(wseed || 'idle', 16);
      for (const box of [eqBase, eqTop]) box.replaceChildren(...es.map(v => h('i', { style: `height:${Math.round(v * 100)}%` })));
      for (const box of [pEqBase, pEqTop]) box.replaceChildren(...es.map(v => h('i', { style: `height:${Math.round(v * 100)}%` })));   // t2724u
      for (const box of [sEqBase, sEqTop]) box.replaceChildren(...es2.map(v => h('i', { style: `height:${Math.round(v * 100)}%` })));
    }
    trackNo.textContent = 'TRACK ' + (it?.trackNo || it?.track ? String(it.trackNo || it.track).padStart(2, '0') : (n.index >= 0 ? String(n.index + 1).padStart(2, '0') : '--'));
    ctlPanel.classList.toggle('playing', n.state === 'playing'); phoneArt.classList.toggle('playing', n.state === 'playing'); for (const b of [sArtB, miniArtB, barArtB]) b.setPlaying(n.state === 'playing');
    const favId = it?.kind === 'track' && !isReceiver(it) ? it.refId : null;
    if (npHeart.dataset.id !== String(favId ?? '')) { npHeart.dataset.id = barHeart.dataset.id = String(favId ?? ''); npHeart.replaceChildren(...(favId ? [heartBtn(S, 'track', favId, it.title)] : [])); xHeart.replaceChildren(favId ? heartBtn(S, 'track', favId, it.title, { round: true }) : idleHeart()); sHeart.replaceChildren(favId ? heartBtn(S, 'track', favId, it.title, { round: true }) : idleHeart()); barHeart.replaceChildren(...(favId ? [heartBtn(S, 'track', favId, it.title)] : [])); }
    if (phoneHeart.dataset.id !== String(favId ?? '')) { phoneHeart.dataset.id = String(favId ?? ''); phoneHeart.replaceChildren(favId ? heartBtn(S, 'track', favId, it.title, { round: true }) : idleHeart()); }
    phoneHeart.querySelector('button').disabled = !favId || !canControl(S);
    const rateId = Number.isInteger(favId) ? favId : null;
    if (sRate.dataset.id !== String(rateId ?? '')) { sRate.dataset.id = phoneRate.dataset.id = String(rateId ?? ''); if (rateId) loadRatings();
      sRate.replaceChildren(...(rateId ? [starsEl(S, { trackId: rateId, cls: 'lb-npbar', label: 'Rate ' + (it.title || 'this song') })] : []));
      phoneRate.replaceChildren(...(rateId ? [rateChipButton(S, rateId)] : [])); }
    miniT.textContent = t1.textContent; miniS.textContent = it ? (radio && (n.liveSong || n.liveTitle) ? t2.textContent : it.artist || sourceLabel(it)) : '';   // 0.7.0: radio = Artist · Station
    const playing = n.state === 'playing'; setIcon(play, playing ? 'pause' : 'play'); setIcon(miniPlay, playing ? 'pause' : 'play'); play.classList.toggle('playing', playing);
    miniPlay.disabled = !canControl(S); miniPlay.setAttribute('aria-label', playing ? 'Pause' : 'Play'); miniPlay.title = canControl(S) ? (playing ? 'Pause' : 'Play') : 'Your access is view-only';
    setIcon(phonePlay, playing ? 'pause' : 'play'); phonePlay.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    for (const b of [phoneShuffle, phonePrev, phonePlay, phoneNext, phoneRepeat]) b.disabled = !canControl(S);
    for (const b of [shuffle, sShuffle, phoneShuffle]) { b.classList.toggle('on', !!n.shuffle); b.setAttribute('aria-pressed', String(!!n.shuffle)); }
    for (const b of [repeat, sRepeat, phoneRepeat]) {   // F230: clear All vs One chrome
      const c = repeatChrome(n.repeat); b.classList.toggle('on', c.on); b.classList.toggle('rep-one', c.one);
      b.setAttribute('aria-pressed', String(c.on)); b.setAttribute('aria-label', c.aria); b.title = c.title; setIcon(b, c.icon); }
    setIcon(sPlay, playing ? 'pause' : 'play'); sPlay.classList.toggle('playing', playing);
    sT1.textContent = t1.textContent; sT2.textContent = [t2.textContent.trim(), S.now?.item?.kind !== 'radio' && S.now?.item?.album].filter(Boolean).join(' · ');   /* F130: collapsed line = Artist · Album */ ctlStrip.querySelector('.ns-titles').title = [t1.textContent, t2.textContent.trim()].filter(Boolean).join(' · ');
    drawMine(); barT1.textContent = t1.textContent; barT2.textContent = t2.textContent; barPlay.classList.toggle('playing', playing); setIcon(barPlay, playing ? 'pause' : 'play');
    { const bk = npKey(ait, srcSm); if (barCover.dataset.src !== bk) { barCover.dataset.src = bk; barArtB.setCover(npCover(ait, 96, 'sm')); } }
    document.title = it ? `${t1.textContent} - WavWiz` : `WavWiz BETA ${S.auth?.appVersion ?? ''}`;
    setMediaSession(n, { play: guardMedia('play', () => act('/stream/resume')), pause: guardMedia('pause', () => act('/stream/pause')),   /* t2044u: an interruption only drops this phone */ nexttrack: () => act('/stream/next'), previoustrack: () => act('/stream/prev'),
      seekto: d => act('/stream/seek', { ms: Math.round((d.seekTime || 0) * 1000) }), stop: guardMedia('stop', () => act('/stream/stop')) },
      smoothPosition(n), S._smooth);   // F248: paused and playing share the reconciled ingest clock
    // Up next
    // 0.4.9 F73: the server says what really plays next (shuffle pick, Repeat All wrap, Repeat One); the list neighbour only for an older server
    const qi = n.index ?? -1; const nxt = 'nextIndex' in n ? (n.nextIndex >= 0 ? (S.queue?.[n.nextIndex]?.id === n.nextTrack?.id && S.queue?.[n.nextIndex] || n.nextTrack || null) : null)
      : (qi >= 0 && S.queue && qi + 1 < S.queue.length) ? S.queue[qi + 1] : null;
    upnext.replaceChildren(h('span', { class: 'np-uplbl' }, 'Up next'),
      nxt ? h('span', { class: 'ell np-uptitle' }, `${nxt.title}${nxt.artist ? ' - ' + nxt.artist : ''}${nxt.durationMs ? ' • ' + fmtDur(nxt.durationMs) : (nxt.kind === 'radio' ? ' • LIVE' : '')}`) : null,
      isPhone() ? null : h('span', { class: 'np-upline', 'aria-hidden': 'true' }));   // F102b: no decorative rule on phone
    upnext.title = nxt ? '' : (it ? 'Nothing queued after this' : 'Pick something from the library');
    drawNext(nxt);
    ensureViz(); tickPos(); drawChips(); paintSrcChip();
    if (isReceiver(S.now?.item)) refreshReceivers();
  }
  /** U2: the minimized Playlist's "Up next" line (next song in the queue; a quiet note when nothing follows). */
  function drawNext(nxt) {
    nextBlock.classList.toggle('none', !nxt);
    nxT1.textContent = nxt ? nxt.title || 'Untitled' : 'Nothing queued after this';
    nxT2.textContent = nxt ? (nxt.kind === 'radio' ? 'Internet radio' : nxt.artist || '') : '';
    const src = nxt ? itemArtUrl(nxt, 96) : null;
    const nk = nxt ? npKey(nxt, src) : ''; if (nxArt.dataset.src !== nk || !nxArt.firstChild) { nxArt.dataset.src = nk; nxArt.replaceChildren(nxt ? npCover(nxt, 96, 'sm') : ''); }   // F123
    nextBlock.title = nxt ? ['Up next', nxt.title, nxt.artist].filter(Boolean).join(' · ') : 'Nothing queued after this';
    window.dispatchEvent(new CustomEvent('wavwiz:upnext'));
  }
  const smoothPosition = n => Number.isFinite(S.localPos) ? S.localPos + ((S._smooth?.state || n.state) === 'playing' ? Math.max(0, performance.now() - S.localAt) : 0) : n.positionMs;
  function tickPos() {
    const n = S.now; if (!n) return;
    const pos = smoothPosition(n);
    const live = isLive(n.item), radio = isRadio(n.item), lab = live ? (radio ? liveLabel(n) : 'LIVE') : '', dur = Number.isFinite(n.durationMs) && n.durationMs > 0 ? n.durationMs : S._smooth?.durationMs;
    elv.textContent = n.item ? fmtTime(pos) : '--:--'; rev.textContent = !n.item ? '-:--' : live ? lab : '-' + fmtTime(Math.max(0, dur - pos));
    // 0.8.3: a live STATION shows 'LIVE · 128 kbps AAC' and its position line becomes a wave that bounces with the mid range (a receiver stays plain 'LIVE')
    for (const x of [prog, barProg, sProg, pnWave, pnLed, pnEq, phoneSeek]) setLiveWave(x, radio, (S._smooth?.state || n.state) === 'playing');
    for (const x of [rev, barRev, sDur, phoneDuration, pillDur, lcdRev]) x.classList.toggle('lw-lbl', radio);
    const frac = live || !dur ? 0 : Math.min(1, pos / dur); fill.style.width = barFill.style.width = frac * 100 + '%'; knob.style.left = barKnob.style.left = frac * 100 + '%'; setVizProgress(live || !dur ? null : frac);
    barElv.textContent = sElv.textContent = elv.textContent; barRev.textContent = rev.textContent;
    sDur.textContent = !n.item ? '-:--' : live ? lab : fmtTime(dur || 0);
    sFill.style.width = sLedFill.style.width = frac * 100 + '%'; sKnob.style.left = frac * 100 + '%'; sWaveClip.style.clipPath = sEqClip.style.clipPath = `inset(0 ${100 - frac * 100}% 0 0)`; ctlStrip.style.setProperty('--ns-frac', frac.toFixed(4));
    phoneElapsed.textContent = elv.textContent;
    phoneDuration.textContent = !n.item ? '--:--' : live ? lab : fmtTime(dur || 0);
    phoneFill.style.width = pLedFill.style.width = frac * 100 + '%'; pWaveClip.style.clipPath = pEqClip.style.clipPath = `inset(0 ${100 - frac * 100}% 0 0)`;   // t2724u
    const seekable = canSeekPhone();
    phoneSeek.setAttribute('aria-disabled', String(!seekable)); phoneSeek.tabIndex = seekable ? 0 : -1;
    phoneSeek.setAttribute('aria-valuenow', String(Math.round(frac * 100))); phoneSeek.setAttribute('aria-valuetext', phoneElapsed.textContent + ' of ' + phoneDuration.textContent);
    pillElv.textContent = clockVal.textContent = elv.textContent; lcdRev.textContent = rev.textContent;
    pillDur.textContent = !n.item ? '-:--' : live ? lab : fmtTime(dur || 0);
    ringVal.style.strokeDashoffset = String(100 - frac * 100); ctlPanel.style.setProperty('--np-frac', frac.toFixed(4)); phoneArt.style.setProperty('--np-frac', frac.toFixed(4)); for (const b of [sArtB, miniArtB, barArtB]) b.setFrac(frac);   // F96: sleeve vinyl
    ledFill.style.width = frac * 100 + '%';
    waveClip.style.clipPath = eqClip.style.clipPath = `inset(0 ${100 - frac * 100}% 0 0)`;
    for (const s of [pnWave, pnLed, pnEq]) s.setAttribute('aria-valuenow', String(Math.round(frac * 100)));
    updateMediaSessionPosition(n, pos, false, S._smooth);   // F204: lock-screen scrubber, throttled ~1s inside the helper
  }
  // 0.2.1 F11: no speaker status chips, live dot or "muted" tag in the panel header - device status lives in the Devices panel
  // (this device's Mute button still shows its own state). Kept as a hook: the zone refresh still repaints this device's volume / mute.
  function drawChips() { drawMine(); }
  async function refreshReceivers() {
    try { receivers = await api('/receivers'); } catch { receivers = null; }
    paintSrcChip();
  }
  function paintSrcChip() {
    const lab = streamingChip(S.now?.item, receivers);
    if (lab) { srcChip.hidden = false; srcChip.textContent = lab; }
    else { srcChip.hidden = true; srcChip.textContent = ''; }
  }
  function drawStrip() {
    if (!ctl.pill) return;
    strip.replaceChildren(S.zones.length ? h('div', { class: 'card', style: 'margin:0;cursor:pointer', onclick: () => ctl.go('devices') }, h('div', { class: 'sec', style: 'margin-top:0' }, 'Devices'),
      S.zones.map(z => h('div', { class: 'row', style: 'padding:3px 0' }, h('span', { class: 'grow ell' + (z.enabled ? '' : ' dim') }, z.name), ctl.pill(z)))) : h('div'));
    drawChips();
  }
  async function drawChecklist() { const { checklistCard } = await import('./diag.js'); const c = await checklistCard(S, ctl.checklistGo); checklist.replaceChildren(...(c ? [c] : [])); }
  window.addEventListener('wavwiz:checklist', drawChecklist);
  drawVBtns();
  queueMicrotask(paintCollapsed);
  /** 0.3.5: Playback > Sound / EQ shows the EQ in the center panel; Playback > Sleep timer opens the Sleep menu. */
  function showCenter(m) { setCenter(m); stage.scrollIntoView?.({ block: 'nearest' }); }
  function openSleepMenu() { const b = [...document.querySelectorAll('.npsleep')].find(x => x.getClientRects().length) || null; openSleep(S, null, b); }
  return { el, mini, npbar, hidePhone: closePhone, nextBlock, showCenter, toggleCtl, openSleep: openSleepMenu, ctlStrip, ctlPanel, draw, drawMine, tickPos, drawStrip, drawChecklist, stage, get viz() { return viz; } };
}

/** 0.3.3 G5: true while the expanded Playlist (with Now Playing slid up) covers the EQ / visualizer. */
export const listCovers = () => typeof document !== 'undefined' && !!document.getElementById('desk')?.classList.contains('listexpanded') && (typeof matchMedia !== 'function' || matchMedia(PHONE_WIDE_MQ).matches);
