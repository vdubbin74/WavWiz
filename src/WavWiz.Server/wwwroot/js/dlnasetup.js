import { api, toast } from './util.js';

/** 0.8.0: DLNA / UPnP speakers tab of the Add speaker sheet. The same Find / Test / Add steps, row / badge / status styling and per-device state as
 *  the Cast tab (castsetup.js), without the old in-tree card or Add by IP (a renderer that SSDP can't see has no description URL to read).
 *  Paints go through the sheet ('wavwiz:dlsetup-paint'). Nothing is retried on its own: Retry is always a button. */

// ---------------------------------------------------------------- pure parts (unit-tested)
export function dlRow(d) {
  if (d.added) return { pick: false, kind: 'added', note: 'Already added - it is in Devices' };
  if (d.remembered && !d.online) return { pick: false, kind: 'offline', note: 'Remembered · Offline' };
  const note = [d.model, d.address, d.volume === false ? 'No volume control: WavWiz sets the level' : null].filter(Boolean).join(' · ');
  return { pick: true, kind: 'ok', note };
}
export const dlBadge = () => ({ text: 'DLNA · UPnP', kind: 'ap1' });
export function dlStatus(d, st = {}) {
  if (st.busy) return { text: st.busy === 'Adding…' ? 'Adding…' : 'Testing…', kind: 'busy' };
  if (st.problem) return { text: st.problem.title || 'Couldn’t connect', kind: 'err' };
  if (st.added) return { text: 'Added', kind: 'ok' };
  if (st.heard === 'ask' || st.heard === 'yes') return { text: '✓ Test sound played', kind: 'ok' };
  if (st.heard === 'no') return { text: 'No chime', kind: 'err' };
  if (d.added) return { text: 'Added', kind: 'ok' };
  if (d.remembered && !d.online) return { text: 'Remembered · Offline', kind: 'dim' };
  if (d.connected) return { text: 'Connected', kind: 'ok' };
  return { text: '', kind: '' };
}
export function dlProblem(err, name) {
  const b = err && err.data || {};
  if (b.code) return { code: b.code, title: b.title || 'Couldn’t connect', text: b.text || String(err.message || ''), retry: b.retry !== false };
  return { code: err && err.status === 0 ? 'server' : 'other', title: 'Couldn’t connect', text: (err && err.message) || `Couldn’t connect to ${name}.`, retry: true };
}
/** Browse results + remembered DLNA speakers from zones (playerId dlna:…) that the last search didn't list. Pure. */
export function dlMergeRemembered(devs, zones) {
  const list = (devs || []).map(d => ({ ...d }));
  const seen = new Set(list.map(d => d.id));
  for (const z of zones || []) {
    const pid = String(z.playerId || '');
    if (!pid.startsWith('dlna:')) continue;
    const key = pid.slice(5);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    list.push({ id: key, name: z.name || key, remembered: true, online: !!z.connected, connected: !!z.connected, added: true });
  }
  return list;
}
export const DL_SYNC_NOTE = 'DLNA speakers keep their own buffer of a few seconds, so with other speakers in the same zone they line up only roughly. Fine-tune with the speaker’s Delay or ear calibration.';
export const DL_TIPS = ['Check the speaker or receiver is switched on, on the same network as this PC (VPN off), and set to its network / DLNA input.',
  'The firewall or router can block the search (SSDP, UDP 1900). The speaker also fetches the audio from this PC on port 47800.'];
export const DL_NOCHIME = ['Turn the speaker’s own volume up and check its input is set to network / DLNA.',
  'DLNA speakers buffer a few seconds before they start. Play it again.',
  'Still silent: the PC firewall may block the speaker from fetching WavWiz’s audio. Allow WavWiz on the private network.'];
export const DL_SCAN_MS = 9000;
export function dlScanView({ phase = 'idle', n = 0, problem = null } = {}) {
  if (n) return { note: '', kind: 'list', title: '', text: '' };
  if (problem) return { note: 'Couldn’t search', kind: 'err', title: 'Couldn’t search for DLNA speakers', text: problem };
  if (phase === 'searching') return { note: 'Looking…', kind: 'busy', title: '', text: 'Looking for DLNA / UPnP speakers, receivers and TVs… answers usually arrive within a few seconds.' };
  return { note: 'None found', kind: 'none', title: 'No DLNA speakers found', text: '' };
}

// ---------------------------------------------------------------- module state
const stOf = () => ({ heard: null, tested: null, problem: null, busy: '', zonePick: 'new', newName: '', added: false });
let Sref = null, ctlRef = null, devs = [], byId = Object.create(null), lastProblem = null, scanPhase = 'idle', scanSeq = 0, attached = false;
const st = id => byId[id] || (byId[id] = stOf());
const paint = () => { try { window.dispatchEvent(new CustomEvent('wavwiz:dlsetup-paint')); } catch { /* node */ } };

async function load(refresh) {
  try { const r = await api('/dlna/setup/devices' + (refresh ? '?refresh=1' : '')) || {}; devs = dlMergeRemembered(r.devices || [], Sref?.zones); lastProblem = null; }
  catch (e) { lastProblem = dlProblem(e, '').text; }
}
async function rescan() {
  if (scanPhase === 'searching') return;
  const seq = ++scanSeq; scanPhase = 'searching'; lastProblem = null; paint();
  await load(true);
  if (seq !== scanSeq) return;
  scanPhase = 'done'; paint();
}
async function test(d) {
  const s = st(d.id); s.busy = 'Connecting…'; s.problem = null; s.heard = null; paint();
  try { const r = await api('/dlna/setup/test', { method: 'POST', body: { key: d.id } }); s.tested = { key: d.id, kind: r.kind, added: false }; s.busy = ''; s.heard = 'ask'; }
  catch (e) { s.busy = ''; s.problem = dlProblem(e, d.name); }
  paint();
}
async function add(d) {
  const s = st(d.id);
  if (s.heard !== 'yes' || s.added) return;   // Test and Yes first, as for Cast / AirPlay
  s.busy = 'Adding…'; s.problem = null; paint();
  const body = { key: d.id };
  if (s.zonePick === 'new') body.newZone = (s.newName || d.name).trim();
  else if (s.zonePick !== 'none') body.groupId = Number(s.zonePick);
  try {
    const r = await api('/dlna/setup/add', { method: 'POST', body });
    if (s.tested) s.tested.added = true; s.added = true; s.busy = '';
    toast(r.warning ? `Added ${d.name} (zone: ${r.warning})` : `Added ${d.name}`, !!r.warning);
    window.dispatchEvent(new CustomEvent('wavwiz:zones-changed'));
    ctlRef?.refreshAll?.();
    await load(false); paint();
  } catch (e) { s.busy = ''; s.problem = dlProblem(e, d.name); paint(); }
}
async function finish() {
  for (const s of Object.values(byId)) {
    if (s.tested && !s.tested.added && !s.added) { try { await api('/dlna/setup/cancel', { method: 'POST', body: { key: s.tested.key } }); } catch { /* */ } s.tested = null; }
  }
}

export function dlSheetAttach(S, ctl) { Sref = S; ctlRef = ctl; if (!attached) { attached = true; rescan(); } }
export function dlSheetDetach() { if (attached) { attached = false; scanSeq++; scanPhase = 'idle'; finish(); } }
export const dlSnapshot = () => ({ devs: devs.slice(), phase: scanPhase, problem: lastProblem });
export const dlUi = id => st(id);
export const dlTest = d => test(d);
export const dlAdd = d => add(d);
export const dlRescan = () => rescan();
export function _dlReset() { Sref = null; ctlRef = null; devs = []; byId = Object.create(null); lastProblem = null; scanPhase = 'idle'; scanSeq++; attached = false; }
try {
  window.__wwDlSnap = dlSnapshot; window.__wwDlUi = dlUi; window.__wwDlTest = dlTest; window.__wwDlAdd = dlAdd; window.__wwDlRescan = dlRescan;
} catch { /* node */ }
