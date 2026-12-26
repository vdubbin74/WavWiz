// HWMP-173: test helper for files whose checks pass but whose process never exits, because an app module they load
// starts a timer that keeps running (the slider-fill sweep in sliderstyle.js, the Add speaker setup poll / scan timer,
// the phone-link calibration poll, the visualizer feed reconnect). Import this FIRST (before any app module), then call
// stopTrackedTimers() in a root-level after() hook so the timers are cleared once every test in the file is done.
const live = new Set();
const oTimeout = globalThis.setTimeout, oInterval = globalThis.setInterval;
const oClearTimeout = globalThis.clearTimeout, oClearInterval = globalThis.clearInterval;
globalThis.setTimeout = function (...a) { const id = oTimeout.apply(this, a); live.add(id); return id; };
globalThis.setInterval = function (...a) { const id = oInterval.apply(this, a); live.add(id); return id; };
globalThis.clearTimeout = function (id) { live.delete(id); return oClearTimeout.call(this, id); };
globalThis.clearInterval = function (id) { live.delete(id); return oClearInterval.call(this, id); };
/** Clears every timeout / interval created since this helper was imported. Returns how many were still pending. */
export function stopTrackedTimers() {
  let n = 0;
  for (const id of live) { oClearTimeout.call(globalThis, id); oClearInterval.call(globalThis, id); n++; }
  live.clear();
  return n;
}
