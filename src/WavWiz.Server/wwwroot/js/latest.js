// 0.8.1 HWMP-31: never let a slow server (or a dead renderer behind it) queue up the UI. Two tiny pure helpers, node-testable.
// - sendLatest(key, fn): at most ONE request per key in flight; calls made meanwhile collapse into the newest, sent when the first settles
//   (or after STALL ms if it hangs, so one lost request cannot freeze a slider). The UI never awaits it: the control is already painted.
// - coalesced(fn): one run at a time; any number of calls while it runs make exactly ONE more run (so 7 "zones" events = 2 refreshes, not 7 x 5 fetches).
// - levelKey(path, method, body): the key for an absolute level write (a volume, a zone / master level, a max volume); null for anything that must not be dropped.
export const STALL = 3000;
const flight = new Map();
export function sendLatest(key, fn, onError, stall = STALL) {
  const f = flight.get(key);
  if (f) { f.next = fn; return f.done; }
  const st = { next: null, done: null }; flight.set(key, st);
  const guarded = cur => { let t; const stalled = new Promise(r => { t = setTimeout(r, stall); }); return Promise.race([Promise.resolve().then(cur).catch(e => { try { onError?.(e); } catch { /* */ } }), stalled]).finally(() => clearTimeout(t)); };
  st.done = (async () => { let cur = fn; for (;;) { await guarded(cur); if (!st.next) break; cur = st.next; st.next = null; } flight.delete(key); })();
  return st.done;
}
export const pendingSends = () => flight.size;
export function coalesced(fn, stall = 8000) {
  let cur = null, queued = null, at = 0;
  const start = () => { at = Date.now(); const p = (async () => { try { await fn(); } catch (e) { console.error(e); } finally { if (cur === p) cur = null; } })(); cur = p; return p; };
  return () => { if (!cur || Date.now() - at > stall) return start(); if (!queued) queued = cur.then(() => { queued = null; return start(); }); return queued; };
}
/** Absolute level writes only (latest wins is safe): {volume} on a zone, {set} on a zone group / master, {cap[, locked]} on a max volume. Relative moves (delta / scale) never. */
export function levelKey(path, method, body) {
  if (!body || typeof body !== 'object') return null; const m = String(method || 'POST').toUpperCase(), ks = Object.keys(body);
  if (m === 'PATCH' && /^\/zones\/\d+$/.test(path) && ks.length === 1 && ks[0] === 'volume' && Number.isFinite(+body.volume)) return m + ' ' + path;
  if (m === 'POST' && (/^\/groups\/\d+\/volume$/.test(path) || path === '/zones/master') && ks.length === 1 && ks[0] === 'set' && Number.isFinite(+body.set)) return m + ' ' + path;
  if (m === 'PUT' && /^\/zones\/\d+\/volcap$/.test(path) && ks.every(k => k === 'cap' || k === 'locked') && 'cap' in body) return m + ' ' + path;
  return null;
}
