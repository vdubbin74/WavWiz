// Phase 3 (Trevor: Library categories stuck on "Loading" over Tailscale): stale-while-revalidate cache for the Library category lists
// (Artists, Albums, Genres, Years, Recently added, Folders, Favorites). A list seen before is shown at once from memory, or from localStorage
// after a reload; the server is asked quietly in the background (with the saved ETag, so an unchanged list is a tiny 304) and the page only
// redraws when the answer changed. Storage failures (quota, private mode, blocked storage) are ignored: the memory cache still works.

export const LIBCACHE_PREFIX = 'pm.libcat.';
export const LIBCACHE_MAX_CHARS = 400000;    // one list bigger than this stays in memory only (localStorage is ~5 MB per site)
export const LIBCACHE_MAX_AGE = 30 * 24 * 3600e3;

/** localStorage when it works, else null. */
export function safeStorage(ls) {
  try { const s = ls === undefined ? globalThis.localStorage : ls; if (!s) return null; const k = LIBCACHE_PREFIX + 'probe'; s.setItem(k, '1'); s.removeItem(k); return s; } catch { return null; }
}

export function createLibCache(opts = {}) {
  const store = safeStorage(opts.storage);
  const fetchFn = opts.fetch || ((url, init) => fetch(url, init));
  const now = opts.now || (() => Date.now());
  const mem = new Map();          // key -> { data, etag, at }
  const inflight = new Map();     // key -> promise
  const stats = { hits: 0, misses: 0, saved: 0, notModified: 0, changed: 0, storeErrors: 0 };

  function read(key) {
    if (mem.has(key)) return mem.get(key);
    if (!store) return null;
    try {
      const raw = store.getItem(LIBCACHE_PREFIX + key); if (!raw) return null;
      const o = JSON.parse(raw);
      if (!o || o.v !== 1 || now() - (o.at || 0) > LIBCACHE_MAX_AGE) { store.removeItem(LIBCACHE_PREFIX + key); return null; }
      const e = { data: o.data, etag: o.etag || null, at: o.at || 0 }; mem.set(key, e); return e;
    } catch { stats.storeErrors++; return null; }
  }
  function write(key, e) {
    mem.set(key, e);
    if (!store) return;
    let raw; try { raw = JSON.stringify({ v: 1, at: e.at, etag: e.etag, data: e.data }); } catch { return; }
    if (raw.length > LIBCACHE_MAX_CHARS) { try { store.removeItem(LIBCACHE_PREFIX + key); } catch { } return; }
    try { store.setItem(LIBCACHE_PREFIX + key, raw); stats.saved++; }
    catch {
      // quota: drop the other cached lists and try once more; give up quietly if it still fails
      stats.storeErrors++;
      try { clearStored(); store.setItem(LIBCACHE_PREFIX + key, raw); stats.saved++; } catch { stats.storeErrors++; }
    }
  }
  function clearStored() {
    if (!store) return;
    try { const drop = []; for (let i = 0; i < store.length; i++) { const k = store.key(i); if (k && k.startsWith(LIBCACHE_PREFIX)) drop.push(k); } drop.forEach(k => store.removeItem(k)); } catch { }
  }

  /** Cached data for a key, or undefined. */
  function peek(key) { const e = read(key); if (e) stats.hits++; else stats.misses++; return e ? e.data : undefined; }

  /** Ask the server. Resolves { data, changed, notModified }. Throws on network / HTTP errors (the cached copy stays). */
  function revalidate(key, url) {
    if (inflight.has(key)) return inflight.get(key);
    const p = (async () => {
      const old = read(key);
      const headers = {}; if (old?.etag) headers['If-None-Match'] = old.etag;
      const r = await fetchFn(url, { credentials: 'same-origin', headers });
      if (r.status === 304 && old) { stats.notModified++; old.at = now(); return { data: old.data, changed: false, notModified: true }; }
      if (!r.ok) throw Object.assign(new Error('HTTP ' + r.status), { status: r.status });
      const text = await r.text(); const data = text ? JSON.parse(text) : null;
      const changed = !old || JSON.stringify(old.data) !== JSON.stringify(data);
      if (changed) stats.changed++;
      write(key, { data, etag: r.headers?.get?.('ETag') || r.headers?.get?.('etag') || null, at: now() });
      return { data, changed, notModified: false };
    })().finally(() => inflight.delete(key));
    inflight.set(key, p); return p;
  }

  /** Forget everything (sign-out / other server). */
  function clear() { mem.clear(); clearStored(); }

  return { peek, revalidate, clear, stats, _mem: mem };
}
