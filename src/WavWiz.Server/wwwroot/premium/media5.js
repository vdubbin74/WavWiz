// WavWiz Premium 0.1.4 (HWMP-58): lock screen, media keys and the iPhone Dynamic Island.
//
// How classic WavWiz did it (js/room.js unlockAudio + js/silentwav.js + js/art.js setMediaSession + js/media.js):
//   1. On the first tap it created ONE looping silent <audio> (a 60 s, 8 kHz, 8-bit silent WAV from a Blob, volume 0.01, playsinline). iOS only draws the
//      moving waveform in the Dynamic Island / Now Playing for a page that is really playing media, and a silent looping element is how a phone that is
//      only a remote counts as "playing". (A phone that is a speaker already plays real audio through Web Audio plus the same silent element.)
//   2. navigator.audioSession.type = 'playback' (Safari 16.4+), so it also works with the silent switch on.
//   3. navigator.mediaSession: metadata (title, artist, album, artwork), playbackState, setPositionState, and action handlers
//      play / pause / nexttrack / previoustrack that call the zone (/stream/pause, /stream/play, /stream/next, /stream/prev).
// Premium does the same here. The silent element runs only on a phone, only while the controlled zone is PLAYING, and is paused when the zone pauses or
// stops, so the island waveform moves exactly while the music plays. It makes no audible sound; when "This device" is a speaker in the zone the classic
// player already owns the silent element and the phone plays real audio, so nothing extra is started.
import { silentWav } from '/js/silentwav.js';
import { coverSvg } from '/js/gencover.js';
import { guardAnnounce, guardMedia } from '/js/phonepause.js';   // Dec 25 2026: a Pause iOS sends because the announcement microphone interrupted the audio must not pause the zone
export function installMedia5({ S, api, zp, isPhone, refresh, artUrl }) {
  const ms = 'mediaSession' in navigator ? navigator.mediaSession : null;
  let el = null, unlocked = false, metaKey = '', posKey = '';
  // Dec 15 2026 (Trevor, iPhone lock screen: blank grey artwork for a radio station): the artwork list is absolute URLs of the server's own JPEG pictures
  // (384 and 768 px, with sizes and type, so iOS picks one it can draw), only once the picture is known to load; until then - and for anything without a
  // picture - a generated cover rendered to a real PNG (data URL) so the lock screen is never empty. Radio waits for its logo to be confirmed (it can take
  // seconds the first time the server fetches it); a library song's cover is trusted at once and swapped for the generated one if it turns out missing.
  const artOk = new Map(), probing = new Set(), genPng = new Map();
  const absU = u => { try { return new URL(u, location.href).href; } catch { return u; } };
  const sized = (u, n) => /^\/api\/v1\/art\//.test(u) ? (/([?&])size=\d+/.test(u) ? u.replace(/([?&])size=\d+/, '$1size=' + n) : u + (u.includes('?') ? '&' : '?') + 'size=' + n) : null;
  const realArt = u => !u ? [] : sized(u, 384) ? [{ src: absU(sized(u, 384)), sizes: '384x384', type: 'image/jpeg' }, { src: absU(sized(u, 768)), sizes: '768x768', type: 'image/jpeg' }] : [{ src: absU(u), sizes: '512x512' }];
  function probe(u) {
    if (probing.has(u)) return; probing.add(u);
    fetch(u, { credentials: 'same-origin' }).then(r => { artOk.set(u, r.status === 200 && (r.headers.get('content-type') || '').startsWith('image/')); }, () => { artOk.set(u, false); setTimeout(() => artOk.delete(u), 30000); /* network error: generated cover now, look again in 30 s */ })
      .finally(() => { probing.delete(u); metaKey = ''; sync(); });
  }
  const colorOf = (v, fb) => { try { const c = document.createElement('canvas').getContext('2d'); c.fillStyle = '#000'; c.fillStyle = (v || '').trim() || fb; return c.fillStyle; } catch { return fb; } };
  const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  function genArt(name, artist) {
    const k = name + '\u001f' + artist; if (genPng.has(k)) return Promise.resolve(genPng.get(k));
    return new Promise(res => {
      try {
        const st = getComputedStyle(document.documentElement), a = rgb(colorOf(st.getPropertyValue('--accent'), '#12d6c2')), b = rgb(colorOf(st.getPropertyValue('--accent2'), '#7a2cff'));
        // the cover's colors are color-mix() of the theme variables; a standalone image has no variables, so mix them here
        let svg = coverSvg(name, artist).replace(/color-mix\(in oklch, var\(--accent\) (\d+)%, var\(--accent2\)\)/g, (_, p) => '#' + a.map((x, i) => Math.round(x * p / 100 + b[i] * (100 - p) / 100).toString(16).padStart(2, '0')).join(''))
          .replace('<svg class="gencover"', '<svg width="512" height="512"');
        const img = new Image(); img.onload = () => { try { const c = document.createElement('canvas'); c.width = c.height = 512; c.getContext('2d').drawImage(img, 0, 0, 512, 512); const d = c.toDataURL('image/png'); genPng.set(k, d); res(d); } catch { res(''); } };
        img.onerror = () => res(''); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
      } catch { res(''); }
    });
  }
  const speakerHere = () => { try { return localStorage.getItem('wavwiz.remoteOnly') !== '1' && localStorage.getItem('wavwiz.webRoom.autojoin') !== '0'; } catch { return false; } };
  const wantSilent = () => isPhone() && !speakerHere() && S.now?.state === 'playing';
  function ensure() {
    if (el) return el;
    el = new Audio(URL.createObjectURL(new Blob([silentWav()], { type: 'audio/wav' })));
    el.loop = true; el.setAttribute('playsinline', ''); el.volume = 0.01; el.preload = 'auto'; el.dataset.pmSilent = '1';
    el.addEventListener?.('playing', bindHandlers);   // Dec 16 2026: iOS honours next / previous only when they are registered once the audio is Now Playing
    try { navigator.audioSession && (navigator.audioSession.type = 'playback'); } catch { /* Safari 16.4+ only */ }
    return el;
  }
  const call = async (path, body) => { try { await api(zp(path), { method: 'POST', body: body ?? {} }); } catch { /* the toast belongs to the buttons; the lock screen stays quiet */ } setTimeout(() => refresh(), 150); };
  // Dec 16 2026 (Trevor, iPhone lock screen: skip-10-seconds buttons instead of previous / next track): iOS ignores Media Session handlers that were
  // registered before the page's audio became "Now Playing", and without working previous / next handlers it falls back to its ±10 s skip buttons. So the handlers are
  // registered again whenever the silent audio starts or loops (its 'playing' event, and room.js 'wavwiz:silentloop' when this phone is a speaker) and from sync()
  // while the zone plays; the ±10 s actions are cleared so iOS shows previous / next track. seekto stays, so the lock-screen scrubber still works.
  function bindHandlers() {
    if (!ms) return;
    const set = (a, fn) => { try { ms.setActionHandler(a, fn); } catch { /* action not supported here */ } };
    set('play', guardAnnounce('play', () => call('/stream/resume'))); set('pause', guardAnnounce('pause', guardMedia('pause', () => call('/stream/pause'))));   // Dec 25 2026 10:44 PM: a Pause iOS sends on an app switch / another app taking the audio only interrupts this phone, never the queue (whether or not the phone is in it); announcement microphone interruption -> not a zone pause
    set('nexttrack', () => call('/stream/next')); set('previoustrack', () => call('/stream/prev'));
    set('seekto', d => { if (d && Number.isFinite(d.seekTime)) call('/stream/seek', { ms: Math.round(d.seekTime * 1000) }); });
    set('seekbackward', null); set('seekforward', null);
  }
  bindHandlers();
  addEventListener('wavwiz:silentloop', bindHandlers);
  // iOS lets a page start media only from a tap: the first tap prepares the element, sync() starts / stops it after that
  const gesture = () => {
    if (unlocked) return; unlocked = true;
    for (const t of ['pointerdown', 'touchend', 'click', 'keydown']) removeEventListener(t, gesture, true);
    if (!isPhone()) return;
    const p = ensure().play(); if (p) p.then(() => { if (!wantSilent()) el.pause(); }).catch(() => { unlocked = false; for (const t of ['pointerdown', 'touchend', 'click']) addEventListener(t, gesture, true); });
  };
  for (const t of ['pointerdown', 'touchend', 'click', 'keydown']) addEventListener(t, gesture, true);
  function sync() {
    const n = S.now, it = n?.item, st = n?.state === 'playing' ? 'playing' : n?.state === 'paused' ? 'paused' : 'none';
    if (st === 'playing') bindHandlers();
    if (isPhone()) { try { window.dispatchEvent(new CustomEvent('wavwiz:lockstate', { detail: { playing: S.now?.state === 'playing' } })); } catch { /* optional */ } }   // HWMP-171: room.js pauses its silent element while the zone is paused / stopped
    if (el && unlocked && isPhone()) {
      if (wantSilent()) { if (el.paused) { const p = el.play(); p && p.catch(() => { }); } } else if (!el.paused) el.pause();
    }
    if (!ms) return;
    try {
      if (!it) { if (metaKey !== 'none') { metaKey = 'none'; ms.metadata = null; } if (ms.playbackState !== 'none') ms.playbackState = 'none'; return; }
      const art = artUrl(it), probeU = art ? (sized(art, 384) || art) : '', known = probeU ? artOk.get(probeU) : false;
      const useReal = !!art && (known === true || (known === undefined && it.kind !== 'radio'));
      if (art && known === undefined) probe(probeU);
      const key = [it.id, it.refId, it.title, it.artist, it.album, art, useReal].join('\u0001');
      if (key !== metaKey) {
        metaKey = key; posKey = '';
        const meta = artwork => new MediaMetadata({ title: it.title || n.liveTitle || 'WavWiz', artist: it.artist || n.liveArtist || '', album: it.album || '', artwork });
        if (useReal) ms.metadata = meta(realArt(art));
        else {
          const gn = it.kind === 'radio' ? it.title || 'Radio' : it.album || it.title || 'WavWiz', ga = it.kind === 'radio' ? '' : it.artist || '';
          ms.metadata = meta(genPng.has(gn + '\u001f' + ga) ? [{ src: genPng.get(gn + '\u001f' + ga), sizes: '512x512', type: 'image/png' }] : []);
          genArt(gn, ga).then(png => { if (png && metaKey === key) ms.metadata = meta([{ src: png, sizes: '512x512', type: 'image/png' }]); });
        }
      }
      if (ms.playbackState !== st) ms.playbackState = st;
      const pk = key + '|' + st + '|' + Math.round((S.pos || 0) / 5000);
      if (pk !== posKey && typeof ms.setPositionState === 'function') {
        posKey = pk; const dur = (n.durationMs || 0) / 1000;
        if (dur > 0 && it.kind !== 'radio') ms.setPositionState({ duration: dur, playbackRate: 1, position: Math.min(dur, Math.max(0, (S.pos || 0) / 1000)) }); else ms.setPositionState();
      }
    } catch { /* old browser */ }
  }
  return { sync, el: () => el };
}
