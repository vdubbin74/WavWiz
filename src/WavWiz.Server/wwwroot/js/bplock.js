// 0.8.3: pure bit-perfect volume rules (no imports), for mixer-core.js, devices.js, tree42.js, spkset.js and node tests. bitperfect.js keeps its own copy (a test loads it as a data: URL, so it can't import); v083bpzonevol.test.mjs checks the two agree.
/** 0.8.1 HWMP-36: true while this output really plays bit-perfect at a FIXED 100 % (the "Fixed 100 %" choice, or a DAC with no volume control). Its Volume then
 *  shows 100 % and is locked; the saved level is kept and comes back when bit-perfect goes off. A refused device ("Bit-perfect not active ...") plays normally, so
 *  its slider stays live. Pure. o = the output (OutputDto). Mirrors ZoneManager.IsFixedBitPerfect on the server. */
export function bpVolumeLocked(o) {
  if (!o || !o.bitPerfect || o.bitPerfectCannot || o.active === false) return false;
  const s = o.bitPerfectState; if (!s || /^Bit-perfect not active/.test(s)) return false;
  return o.bitPerfectVolume === 'fixed' || /no volume control: fixed at 100 %/.test(s);
}
/** The same for a speaker row (zone) of /zones: its active output. */
export const zoneBpLocked = z => bpVolumeLocked((z?.outputs || []).find(o => o.active));
/** 0.8.2: Bit-perfect is ON and the device is NOT known to have refused it ("Bit-perfect not active ..."), so the output plays untouched (or will, the moment it is in
 *  use): every processing stage is skipped and the Direct card has nothing left to do. Pure. o = the output (OutputDto). */
export const bpSkipsProcessing = o => !!o && !!o.bitPerfect && !o.bitPerfectCannot && !/^Bit-perfect not active/.test(o.bitPerfectState || '');
/** 0.8.2: Bit-perfect is ON but the device could not be opened exclusively, so the output plays through the normal shared path. Pure. */
export const bpFellBack = o => !!o && !!o.bitPerfect && !o.bitPerfectCannot && /^Bit-perfect not active/.test(o.bitPerfectState || '');
/** 0.8.3: the speakers of a zone whose level the zone slider shows and moves (a fixed 100 % bit-perfect speaker is neither). Pure. */
export const levelMembers = zs => (zs || []).filter(z => z && !zoneBpLocked(z));
/** 0.8.3: every member of the zone is fixed at 100 %: the zone slider shows 100 and is locked (nothing it could move). Pure. */
export const allBpLocked = zs => (zs || []).length > 0 && (zs || []).every(z => zoneBpLocked(z));
/** 0.8.3: why a speaker's Max volume does nothing right now (null = it works). A fixed 100 % bit-perfect output gets no software volume at all, so the
 *  cap can't limit it; the saved cap is kept and works again when the bypass ends. In "DAC volume" mode the zone volume still moves the DAC's own
 *  control and the server still keeps it at or below the cap, so the cap stays live there. Pure. */
export function capBypass(z) {
  const o = (z?.outputs || []).find(x => x.active);
  if (!bpVolumeLocked(o)) return null;
  return /no volume control: fixed at 100 %/.test(o.bitPerfectState || '') && o.bitPerfectVolume !== 'fixed'
    ? 'Bypassed: this DAC has no volume control, so it plays at 100 %. Use your amplifier’s volume.'
    : 'Bypassed: volume is fixed at 100 % (Bit-perfect). Use your amplifier’s volume.';
}
