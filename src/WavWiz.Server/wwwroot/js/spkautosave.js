// 0.8.1: Speaker settings auto-save helpers. Every field writes through one in-flight
// queue per speaker (last write for a key wins). Text/number changes wait TEXT_MS
// (and flush on blur / Enter). A short hold keeps a server poll from snapping back
// a field the user is still editing, same idea as volstore's HOLD_MS.
export const TEXT_MS = 600;
export const SAVED_FADE_MS = 1500;
export const FIELD_HOLD_MS = 1500;
export const SAVED_TEXT = 'Saved ✓';
export const FAIL_TEXT = "Couldn't save, retry";

const deep = v => (typeof structuredClone === 'function' ? structuredClone(v) : JSON.parse(JSON.stringify(v)));

/** Opening (or current) snapshot of every field Revert can restore. Pure. */
export function snapSpeaker(z, out, real) {
  const o = out || (z?.outputs || []).find(x => x.active) || (z?.outputs || [])[0] || null;
  return {
    name: z?.name ?? '',
    volume: z?.volume ?? 0,
    muted: !!z?.muted,
    volCap: z?.volCap ?? 100,
    volLocked: !!z?.volLocked,
    channel: z?.channel || 'both',
    eiscpWake: z?.eiscpWake ?? null,
    latencyMs: Math.round(o?.latencyMs ?? 0),
    deviceId: o?.deviceId || null,
    endpointId: o?.endpointDbId ?? o?.endpointId ?? null,
    bitPerfect: !!o?.bitPerfect,
    bitPerfectVolume: o?.bitPerfectVolume || null,
    eq: real?.cur ? deep(real.cur) : null
  };
}

/** Keys whose values differ between two snapshots. `eq` is ignored while either side is still loading (null). */
export function snapDiff(a, b) {
  if (!a || !b) return [];
  const keys = Object.keys(a), out = [];
  for (const k of keys) {
    if (k === 'eq' && (a.eq == null || b.eq == null)) continue;
    if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) out.push(k);
  }
  return out;
}
export const snapChanged = (a, b) => snapDiff(a, b).length > 0;

/** Debounce a typed value: later() resets the timer, flush() sends now (blur / Enter). */
export function textDebounce(send, ms = TEXT_MS) {
  let t = 0, pend, has = false;
  const fire = () => { t = 0; if (!has) return; const v = pend; has = false; pend = undefined; return send(v); };
  return {
    later(v) { has = true; pend = v; clearTimeout(t); t = setTimeout(fire, ms); },
    flush() { clearTimeout(t); return fire(); },
    cancel() { clearTimeout(t); t = 0; has = false; pend = undefined; },
    get pending() { return has; }
  };
}

/** Remember a key the user just edited so a poll cannot overwrite it for FIELD_HOLD_MS. */
export function fieldHold(ms = FIELD_HOLD_MS) {
  const held = new Map();
  return {
    touch(key, now = Date.now()) { held.set(key, now + ms); },
    isHeld(key, now = Date.now()) { const u = held.get(key); return !!(u && now < u); },
    clear(key) { if (key == null) held.clear(); else held.delete(key); }
  };
}

/**
 * One in-flight write at a time. enqueue(key, fn) replaces any waiting write for that
 * key (last write wins). A failure calls onError and keeps the queued/latest value;
 * the next enqueue retries with whatever is newest.
 */
export function speakerWriter({ onSaved, onError } = {}) {
  const pending = new Map();
  let chain = Promise.resolve();
  let running = 0;
  let failed = false;

  const runOne = async (key, fn) => {
    running++;
    try {
      await fn();
      if (pending.has(key)) return;   // superseded — the newer write will report
      failed = false;
      onSaved?.(key);
    } catch (e) {
      if (pending.has(key)) return;
      failed = true;
      onError?.(e, key);
    } finally { running--; }
  };

  const pump = async () => {
    while (pending.size) {
      const batch = [...pending];
      pending.clear();
      for (const [key, fn] of batch) {
        if (pending.has(key)) continue;   // a newer one arrived while an earlier key ran
        await runOne(key, fn);
      }
    }
  };

  return {
    enqueue(key, fn) {
      pending.set(key, fn);
      chain = chain.then(pump, pump);
      return chain;
    },
    flush() { return chain; },
    get busy() { return running > 0 || pending.size > 0; },
    get failed() { return failed; }
  };
}
