// Dec 14 2026 design review: when may the "Tap to play on this phone" chip show? Pure rule, no imports, so a node test can run it.
// It showed while the mini player said "Nothing playing · Guest suite". The chip now needs ALL of these:
//  - this phone is a running speaker ("plays here") and is the device with its own web player id;
//  - the phone is in a zone whose playback is "playing" AND that has a song / station (a "playing" state with nothing loaded is not playing);
//  - the zone the app is showing in the mini player (the current zone) agrees: if it is that same zone, the stream state must say playing too.
export const hasSong = n => !!(n && (n.title || n.liveTitle || n.liveSong || n.item?.title));
export function curGroupOf(groups, zoneId) {
  return (groups || []).find(g => String(g.id) === String(zoneId)) || (groups || []).find(g => g.now?.state === 'playing') || (groups || [])[0] || null;
}
/** s = { groups, devices, zone, now, myPlayerId, running, plays, queues } -> true when the chip may count this phone as a playback target.
 *  0.1.9 Queue-first: a phone checked onto a queue plays that QUEUE's music, while each zone's now is its old per-zone group (often
 *  stopped). So when the queue list is known, the chip follows the queue this phone is checked onto instead of the zone state. */
function queueTarget(s, d) {
  const q = s.queues.find(x => (x.deviceIds || []).some(id => String(id) === String(d.id)));
  if (!q) return false;
  return !!(q.playing || q.state === 'playing') && !!(q.nowTitle || q.trackCount > 0 || q.live);
}
export function unlockTarget(s) {
  if (!s || !s.running || !s.plays || !s.myPlayerId) return false;
  const d = (s.devices || []).find(x => x.playerId === s.myPlayerId); if (!d) return false;
  if (Array.isArray(s.queues) && s.queues.length) return queueTarget(s, d);
  const cur = curGroupOf(s.groups, s.zone);
  return (s.groups || []).some(g => {
    if ((g.deviceIds || []).indexOf(d.id) < 0) return false;
    if (g.now?.state !== 'playing' || !hasSong(g.now)) return false;
    if (cur && String(cur.id) === String(g.id) && !(s.now?.state === 'playing' && hasSong(s.now))) return false;   // the mini player says nothing is playing here
    return true;
  });
}
