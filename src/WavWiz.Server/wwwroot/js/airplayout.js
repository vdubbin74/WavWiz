import { h, api, toast } from './util.js';
import { isWindowsServer } from './serveros.js';
import { adminTag } from './settingsui.js';

/** 0.5.0 stage 10 (WIP until the screenshots are approved): Settings > Network > "AirPlay speakers (experimental)".
 *  F159: the gate for Devices → AirPlay speakers (Add / Remove); firewall commands have Copy buttons (never run).
 *  Two switches (AirPlay 2 speakers, buffered AAC), the connected outputs and the firewall rules. Admin only. */
export function airplayOutCard(admin) {
  const box = h('div', { class: 'card', id: 'sec-airplay-out' });
  if (!admin) { box.append(h('h3', null, 'AirPlay speakers (experimental) ', adminTag()), h('p', { class: 'dim small' }, 'Only an administrator can change AirPlay speaker output.')); return box; }
  const sw = (key, label, on, hint) => h('label', { class: 'row apo-sw' },
    h('span', { class: 'switch' }, h('input', { type: 'checkbox', role: 'switch', checked: on, 'aria-label': label, 'data-apo': key, onchange: ev => save({ [key]: ev.target.checked }) }), h('span', { 'aria-hidden': 'true' })),
    h('span', { class: 'grow' }, h('b', null, label), h('span', { class: 'dim small apo-hint' }, hint)));
  async function save(body) { try { await api('/airplay/settings', { method: 'POST', body }); toast('Saved'); paint(); window.dispatchEvent(new CustomEvent('wavwiz:airplay-settings')); } catch (e) { toast(e.message, true); } }
  async function paint() {
    let s, outs = [];
    try { s = await api('/airplay/settings'); outs = await api('/dev/airplay/outputs'); } catch (e) { box.replaceChildren(h('h3', null, 'AirPlay speakers (experimental)'), h('span', { class: 'err' }, e.message)); return; }
    box.replaceChildren(h('h3', null, 'AirPlay speakers (experimental)'),
      h('p', { class: 'dim small' }, 'Play a WavWiz zone on AirPlay speakers on your Wi‑Fi. Sonos and WiiM use AirPlay 2 (experimental). AirPlay 1 speakers work without that switch. Add speakers in Devices.'),
      ...(isWindowsServer() ? [
        sw('airPlay2Experimental', 'AirPlay 2 speakers', s.airPlay2Experimental, 'Sonos, WiiM and some TVs need this on. Turns on Add in Devices. AirPlay 2 needs UDP 319/320 through the firewall (timing clock).'),
        sw('airPlay2Buffered', 'Buffered audio (AAC)', s.airPlay2Buffered, s.ffmpeg ? 'Faster pause and seek. Off: uncompressed realtime audio.' : 'Needs ffmpeg, which was not found - realtime audio is used.'),
        s.airPlay2Experimental ? h('p', { class: 'dim small', 'data-apo': 'ptp-hint' }, 'If a speaker or TV shows the song title but plays no audio and the progress bar stays at 0, Windows Firewall is probably blocking UDP 319 and 320. Add the rules below (or re-run WavWiz Setup). Then stop and start the song, or remove and add the speaker again.') : null
      ] : [
        h('p', { class: 'dim small' }, 'AirPlay 1 speakers work on this Linux server. AirPlay 2 speaker output is Windows only.')
      ]),
      h('div', { class: 'apo-list' }, outs.length ? outs.map(o => h('div', { class: 'apo-out', 'data-key': o.key },
        h('b', null, o.name), h('span', { class: 'dim small' }, ` ${o.kind} · ${o.address}`), o.error ? h('span', { class: 'err small' }, ' ' + o.error) : null, o.warning ? h('span', { class: 'err small' }, ' ' + o.warning) : null))
        : h('div', { class: 'dim small' }, 'No AirPlay speakers connected.')),
      isWindowsServer() ? h('details', { class: 'apo-fw', open: !!s.airPlay2Experimental }, h('summary', { class: 'small' }, 'Windows firewall rules'),
        h('p', { class: 'dim small' }, 'The next WavWiz Setup always allows AirPlay 2 timing (UDP 319-320) on the home network. To add the rules now, run these once in an administrator prompt (private networks, local subnet only). Then stop and start the song.'),
        ...s.firewall.map(r => h('div', { class: 'row apo-fwrow' }, h('pre', { class: 'mono small grow' }, r),
          h('button', { class: 'btn sm', type: 'button', 'data-act': 'apo-copy', title: 'Copy this command', onclick: async () => { try { await navigator.clipboard.writeText(r); toast('Copied'); } catch { toast('Couldn’t copy - select the text instead.', true); } } }, 'Copy')))) : h('p', { class: 'dim small' }, 'If a firewall is on, run sudo /opt/wavwiz-server/wavwiz-firewall.sh --apply on the server so AirPlay speakers can be found.'));
  }
  paint();
  // F112: Diagnostics Connect/Disconnect asks this card to refresh its connected list (listener drops itself once the card is gone)
  const onOuts = () => { if (!box.isConnected) { window.removeEventListener('wavwiz:airplay-outputs', onOuts); return; } paint(); };
  window.addEventListener('wavwiz:airplay-outputs', onOuts);
  return box;
}
