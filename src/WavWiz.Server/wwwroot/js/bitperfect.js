// 0.8.0 per-output bit-perfect: the speaker page card. The output plays the music untouched at its own rate (WASAPI exclusive on Windows,
// the ALSA hw device on Linux); EQ / room correction / software volume are off for it, the zone's other speakers get the normal copy in sync.
import { h, api, toast } from './util.js';

export const BP_TITLE = 'BIT-PERFECT';
export const BP_OFF_SUB = 'Send this DAC the music exactly as recorded, at its own sample rate (44.1 to 192 kHz). Other speakers in the zone stay in sync.';
export const BP_ON_SUB = 'This output gets the music untouched at its own rate. EQ, Bass / Treble, Balance, Trim, Loudness and the limiter are off for it; your settings are kept. A short gap plays when the next song has another sample rate.';
export const BP_VOL = [['dac', 'DAC volume', 'The zone volume moves the DAC’s own volume control (the samples stay untouched).'],
  ['fixed', 'Fixed 100 %', 'The DAC plays at full level; use your amplifier’s volume. Best for a DAC with no volume control.']];

/** The state line under the card. Pure. o = the output (OutputDto). */
export function bpLine(o) {
  if (!o) return { cls: 'dim', text: 'No output yet.' };
  if (o.bitPerfectCannot) return { cls: 'dim', text: o.bitPerfectCannot };
  if (!o.bitPerfect) return { cls: 'dim', text: '' };
  const s = o.bitPerfectState;
  if (!s) return { cls: 'dim', text: o.active ? 'Starting…' : 'Turns on when this output is in use.' };
  if (/^Bit-perfect not active/.test(s)) return { cls: 'warn', text: s };
  const fixed = /no volume control: fixed at 100 %/.test(s);
  return { cls: 'ok', text: '● ' + s.replace(/, this DAC has no volume control: fixed at 100 %/, ''), note: fixed ? 'This DAC has no volume control, so it plays at 100 %. Use your amplifier’s volume.' : '' };
}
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
/** 0.8.2: Bit-perfect is ON but the device could not be opened exclusively, so the output plays through the normal shared path - there Direct (when its saved value is on) is
 *  what applies. Pure. */
export const bpFellBack = o => !!o && !!o.bitPerfect && !o.bitPerfectCannot && /^Bit-perfect not active/.test(o.bitPerfectState || '');
export const DIRECT_BP_NOTE = 'Bit-perfect already skips all processing. Your Direct choice is kept and applies again if Bit-perfect is turned off.';
export const DIRECT_BP_FALLBACK_OFF_NOTE = 'Bit-perfect could not open this device exclusively and is playing through the normal path. Turn Direct on if you want no processing there.';
export const DIRECT_BP_FALLBACK_NOTE = 'Bit-perfect could not open this device exclusively and is playing through the normal path, so Direct applies to it instead.';

/** The chips shown while Bit-perfect is really engaged (like Direct's): the rate and "No processing". The volume choice is NOT a chip - the segmented control below shows it
 *  (0.8.2: it used to appear twice). None on a fallback (nothing bit-perfect is happening). Pure. */
export function bpChips(o) {
  if (!o?.bitPerfect || o.bitPerfectCannot || bpFellBack(o)) return [];
  const m = /(\d+(?:\.\d)?) kHz/.exec(o.bitPerfectState || '');
  return [['bp-rate', m ? m[1] + ' kHz' : 'Native rate'], ['bp-dsp', 'No processing']];
}

/** The card. cur() = the active output; tune = may change the sound; onChange() after a save (the caller refreshes). */
export function bitPerfectCard({ cur, tune, onChange, onError, hint = 'Only this device’s own owner or an admin can change the sound.' }) {
  const pill = h('button', { type: 'button', class: 'onpill spk-bpon', role: 'switch', 'data-act': 'bitperfect', 'aria-label': 'Bit-perfect on or off' }, h('span', { class: 'op-off' }, 'OFF'), h('span', { class: 'op-on' }, 'ON'));
  const sub = h('div', { class: 'spk-direct-sub spk-bp-sub' }), chips = h('div', { class: 'spk-direct-chips' }), line = h('div', { class: 'small spk-bp-line' }), note = h('div', { class: 'small spk-bp-note' });
  const seg = h('div', { class: 'spk-bp-vol seg', role: 'radiogroup', 'aria-label': 'Volume while bit-perfect' });
  const segBtns = BP_VOL.map(([k, t, tip]) => h('button', { type: 'button', role: 'radio', 'data-vol': k, title: tip, onclick: () => save(true, k) }, t));
  seg.append(...segBtns);
  const card = h('div', { class: 'spk-direct spk-bp', 'data-act': 'spk-bitperfect' }, h('div', { class: 'spk-direct-h' }, h('span', { class: 'dlbl' }, BP_TITLE), pill), sub, chips, seg, line, note);
  let busy = false;
  async function save(on, volume) {
    const o = cur(); if (!o?.deviceId || busy || !tune()) return;
    busy = true; pill.disabled = true;
    try {
      await api(`/outputs/${encodeURIComponent(o.deviceId)}/bitperfect`, { method: 'PUT', body: volume ? { on, volume } : { on } });
      o.bitPerfect = on; if (volume) o.bitPerfectVolume = volume; if (!on) o.bitPerfectState = null;
      toast(on ? `${o.name}: bit-perfect on` : `${o.name}: bit-perfect off`);
      onChange?.();
    } catch (e) { toast(e.message, true); onError?.(e); }
    finally { busy = false; paint(); }
  }
  pill.onclick = () => { const o = cur(); if (o) save(!o.bitPerfect); };
  function paint() {
    const o = cur(), on = !!o?.bitPerfect && !o?.bitPerfectCannot, can = !!o && !o.bitPerfectCannot && tune();
    pill.classList.toggle('on', on); pill.setAttribute('aria-checked', String(on)); pill.disabled = !can || busy;
    pill.title = !o ? 'No output yet.' : o.bitPerfectCannot || (tune() ? '' : hint);
    card.classList.toggle('on', on); card.classList.toggle('cannot', !!o?.bitPerfectCannot);
    sub.textContent = on ? BP_ON_SUB : BP_OFF_SUB;
    chips.replaceChildren(...bpChips(o).map(([k, t]) => h('span', { class: 'spk-chip ' + k }, t)));
    seg.hidden = !on;
    // 0.8.2: a DAC with no volume control shows what really happens (Fixed 100 %); the saved choice is not changed
    segBtns.forEach(b => { const sel = (bpVolumeLocked(o) ? 'fixed' : (o?.bitPerfectVolume || 'dac')) === b.dataset.vol; b.classList.toggle('on', sel); b.setAttribute('aria-checked', String(sel)); b.disabled = !can; });
    const l = bpLine(o); line.className = 'small spk-bp-line ' + l.cls; line.textContent = l.text; line.hidden = !l.text;
    note.textContent = l.note || ''; note.hidden = !l.note;
  }
  paint();
  card._paint = paint; card._on = () => !!cur()?.bitPerfect && !cur()?.bitPerfectCannot;
  return card;
}
