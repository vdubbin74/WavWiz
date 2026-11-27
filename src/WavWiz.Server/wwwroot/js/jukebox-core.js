// WavWiz 0.3.0 §1 Jukebox (beta): pieces shared by the big screen (kiosk) and the guest phone page. No DOM work at import time.
export const GUEST_KEY = 'wavwiz.jukebox.guest';
export const NAME_KEY = 'wavwiz.jukebox.name';
export const STYLES = [['modern', 'Modern'], ['retro', 'Retro CD']];
/** A random id that stays on this phone so the per-guest limit and votes follow the person, not the tab. */
export function guestId(store = globalThis.localStorage, rnd = () => crypto.getRandomValues(new Uint32Array(2))) {
  try { const old = store?.getItem(GUEST_KEY); if (old && old.length >= 8) return old; } catch { /* private mode */ }
  const id = 'g-' + [...rnd()].map(n => n.toString(36)).join('-');
  try { store?.setItem(GUEST_KEY, id); } catch { /* ignore */ }
  return id;
}
/** Group heads, e.g. "Artists (2)". */
export const groupHead = (label, n) => `${label} (${n})`;
export const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
export const artistLine = a => plural(a.songs, 'song');
/** 0.3.4 H5: the server sends albums as { artist, name, tracks }; older builds used { artist, album }. One reader for both. */
export const albumName = a => (a ? (a.album ?? a.name ?? '') : '');
export const albumLine = a => `${a.artist} · ${plural(a.tracks, 'track')}`;
/** "Your songs in queue: 1 of 3" (Modern) / "Your picks: 1 of 3" (Retro CD). */
export function minePicks(board, gid) { return (board?.next || []).filter(x => x.mine || (x.guest && x.guest === gid)).length; }
/** Retro CD selection number for the LED readout ("SEL 107"). */
export const selNo = trackId => 100 + (Math.abs(Number(trackId) || 0) % 900);
/** Up next total, e.g. "5 songs · 19 min" (durations when known, else ~3.5 min a song). */
export function upNextLine(next) { const n = (next || []).length; if (!n) return plural(0, 'song'); const ms = next.reduce((a, x) => a + (x.durationMs > 0 ? x.durationMs : 210000), 0); return `${plural(n, 'song')} · ${Math.max(1, Math.round(ms / 60000))} min`; }
/** 0.3.5 J18: plays this guest has left - the server's own count (board.playsLeft, same rule as the per-guest limit), else from the board. */
export function playsLeft(board, gid) { const per = board?.perGuest ?? 3; if (Number.isFinite(board?.playsLeft)) return Math.max(0, Math.min(per, board.playsLeft)); return Math.max(0, per - minePicks(board, gid)); }
/** "3 available plays" / "1 available play" / "No plays left" */
export function playsLine(board, gid) { const n = playsLeft(board, gid); return n === 0 ? '0 available plays' : `${n} available play${n === 1 ? '' : 's'}`; }
/** "Your songs in queue: 1 of 3" */
export function mineLine(board, gid) {
  const mine = (board?.next || []).filter(x => x.mine || (x.guest && x.guest === gid)).length;
  return `Your songs in queue: ${mine} of ${board?.perGuest ?? 3}`;
}
/** Selection codes for the Retro CD typewriter strips: A1..A9, B1.. */
export const selCode = i => String.fromCharCode(65 + Math.floor(i / 9) % 26) + (i % 9 + 1);
/** Minutes left in "Up next" (rough: 3.5 min per song when lengths are unknown). */
export const upNextHead = next => `${plural(next.length, 'song')}`;
/** The kiosk exit gestures: long-press the corner logo, or Ctrl+Shift+J. */
export const isExitChord = e => e.ctrlKey && e.shiftKey && (e.key === 'J' || e.key === 'j');
/** Keys the kiosk swallows inside WavWiz (the OS keeps Ctrl+Alt+Del and the Windows key: see the setup guide, Windows Assigned Access). */
export function blockedKey(e) {
  if (isExitChord(e)) return false;
  if (e.key === 'Escape' || e.key === 'F11' || e.key === 'F5' || e.key === 'ContextMenu') return true;
  if (e.altKey && (e.key === 'Tab' || e.key === 'F4' || e.key === 'ArrowLeft' || e.key === 'ArrowRight')) return true;
  if (e.ctrlKey && /^[wrnqtlp]$/i.test(e.key)) return true;
  return false;
}
/** 0.8.0 t2309u: empty local library (host vs guest wording). */
export const EMPTY_LIBRARY_HOST = 'No songs in your library yet. Add a music folder in Settings > Library.';
export const EMPTY_LIBRARY_GUEST = 'No songs in the library yet. Ask the host to add a music folder in Settings > Library.';
/** Short line next to the Jukebox QR: the phone has to be on this network or the scan hangs. */
export const SAME_WIFI_HINT = 'Phone must be on the same Wi-Fi as the server.';
export const JUKEBOX_FIREWALL_HINT = SAME_WIFI_HINT + ' If the page will not open, this PC\'s network should be Private and the firewall should allow WavWiz (Help > Diagnostics).';
export const GUEST_FETCH_MS = 8000;
/** Phones could not reach the Jukebox URL (wrong Wi-Fi, firewall, or Public network). */
export function reachHint(host, url) {
  const where = url || (host ? 'http://' + host + '/jukebox.html' : 'the address on the big screen');
  return "Can't reach the Jukebox. " + SAME_WIFI_HINT + ' Try ' + where + '. If this PC\'s network is Public, or the firewall is blocking WavWiz, check Help > Diagnostics.';
}
/** Guest API: the session code rides in a header; no sign-in, no cookies. Times out so a phone off the LAN does not hang on Loading. */
export function guestApi(code, fetchFn = (...a) => fetch(...a), loc = typeof location !== 'undefined' ? location : null, timeoutMs = GUEST_FETCH_MS) {
  return async (path, body) => {
    let r;
    const ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ac && timeoutMs > 0 ? setTimeout(() => ac.abort(), timeoutMs) : null;
    try {
      r = await fetchFn('/api/v1/jukebox/guest' + path, { method: body ? 'POST' : 'GET', headers: { 'X-WavWiz-Guest': code, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: ac ? ac.signal : undefined });
    } catch (err) {
      const e = new Error(reachHint(loc?.host, loc ? (loc.origin + '/jukebox.html') : '')); e.status = 0; e.cause = err; throw e;
    } finally { if (timer) clearTimeout(timer); }
    let j = null; try { j = await r.json(); } catch { /* empty */ }
    if (!r.ok) { const e = new Error(j?.error || 'Something went wrong. Try again.'); e.status = r.status; throw e; }
    return j;
  };
}
/** 0.6.9 J4: instant feedback after an add - where the song landed in Up next (server's position: 0 = playing now, 1 = next). */
export function addedLine(pos) {
  if (pos === 0) return 'Added! It’s playing now.';
  if (pos === 1) return 'Added! You’re up next.';
  if (Number.isFinite(pos) && pos > 1) return `Added! You’re #${pos} in line.`;
  return 'Added to the queue.';
}
/** 0.6.9 J4: "2 of 3 picks left" (the phone's own allowance, server count). */
export function picksLeftLine(board, gid) { const per = board?.perGuest ?? 3; return `${playsLeft(board, gid)} of ${per} pick${per === 1 ? '' : 's'} left`; }
/** 0.6.9 J4: vote-to-skip progress 0..1 and its label ("Skip · 1 of 3 votes", "Voted · 2 of 3"). */
export function voteInfo(board) {
  const n = Math.max(1, board?.votesNeeded || 1), v = Math.max(0, Math.min(n, board?.votes || 0));
  return { frac: v / n, label: `${board?.voted ? 'Voted' : 'Skip'} · ${v} of ${n} vote${n === 1 ? '' : 's'}` };
}
/** 0.6.9 J4: the live position between board polls (3 s apart): the last server position plus the time since, while playing. */
export function livePos(now, sinceMs) { if (!now) return 0; const d = now.durationMs || 0, p = (now.positionMs || 0) + (now.state === 'playing' ? Math.max(0, sinceMs) : 0); return d > 0 ? Math.min(d, p) : p; }
