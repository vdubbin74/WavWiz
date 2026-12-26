// WavWiz Premium Phase 3: pure UI & logic helpers for redesigned calibration (desktop popover + phone sheet).
// Kept DOM-free so Node unit tests and preview renderers can import and test every state directly.

/**
 * Decides which phone calibration mode to show:
 * - 'in-app': on a phone over HTTPS (window.isSecureContext === true) -> run directly with this phone's mic, no QR loop, no HTTPS cert loop.
 * - 'needs-https': on a phone over plain HTTP -> show plain-language message with direct link to Phone & HTTPS settings.
 * - 'qr': on desktop -> keep QR code + Copy link flow.
 */
export function phoneCalMode({ isPhone, isSecureContext }) {
  if (!isPhone) return 'qr';
  return isSecureContext ? 'in-app' : 'needs-https';
}

/**
 * Maps raw calibration error codes / server strings into plain-language title, explanation, and clear next step.
 * Never surfaces raw jargon like SESSION_FAILED or "that zone's player is offline".
 */
export function friendlyCalError(raw) {
  const s = String(raw || '').trim();
  const lo = s.toLowerCase();
  if (!s) {
    return {
      title: 'Calibration did not finish',
      body: 'Something interrupted the measurement before it could finish.',
      hint: 'Check that your speakers are awake and try again.'
    };
  }
  if (/in_app_browser|in-app/.test(lo)) {
    return {
      title: 'Open WavWiz in Safari or Chrome',
      body: 'Built-in app browsers block microphone access.',
      hint: 'Open WavWiz in Safari (or your Home Screen app) and try again.'
    };
  }
  if (/insecure|secure context|https/.test(lo)) {
    return {
      title: 'Secure HTTPS connection needed',
      body: 'Your phone browser only allows microphone access over a secure HTTPS connection.',
      hint: 'Open Phone & HTTPS settings to turn on the secure connection, then try again.'
    };
  }
  if (/notallowed|permission|denied|mic_denied/.test(lo)) {
    return {
      title: 'Microphone access was blocked',
      body: 'WavWiz could not hear the test tones because microphone permission was turned off.',
      hint: 'Allow microphone access for this site in your browser settings, then tap Retry.'
    };
  }
  if (/mic_silent|microphone is silent|no audio track|mic_none/.test(lo)) {
    return {
      title: 'The microphone heard silence',
      body: 'No audio came through from the selected microphone.',
      hint: 'Make sure the microphone is not muted or covered, and try again.'
    };
  }
  if (/not_heard|was not heard|could not hear|no chirp|too quiet/.test(lo)) {
    return {
      title: 'Test tone was too quiet to hear',
      body: 'The microphone did not pick up a clear test tone from the speaker.',
      hint: 'Raise the Test volume slider, hold the phone closer to the speaker, and keep the space quiet.'
    };
  }
  if (/clock_timeout|clock_ws_failed|wifi_unstable|clock_unstable/.test(lo)) {
    return {
      title: 'Wi-Fi timing was too shaky',
      body: 'The phone could not lock onto a steady timing signal with the server.',
      hint: 'Move closer to your Wi-Fi router, make sure VPN is off, and try again.'
    };
  }
  if (/airplay|sonos/.test(lo) && /offline|reconnect|not found/.test(lo)) {
    return {
      title: 'AirPlay / Sonos speaker is offline',
      body: 'The server could not reach that AirPlay or Sonos speaker to play the test tone.',
      hint: 'Check that the speaker is powered on and connected in Zones, then try again.'
    };
  }
  if (/player is offline|went offline|offline/.test(lo)) {
    return {
      title: 'A speaker went offline',
      body: 'One of the selected speakers disconnected before its test tone could play.',
      hint: 'Make sure the speaker is online in Zones, then start calibration again.'
    };
  }
  if (/upload_failed/.test(lo)) {
    return {
      title: 'Could not send the recording',
      body: 'The phone lost contact with the WavWiz server while uploading the test recording.',
      hint: 'Check your Wi-Fi connection and try again.'
    };
  }
  if (/screen_hidden/.test(lo)) {
    return {
      title: 'Calibration paused when the screen closed',
      body: 'Keep WavWiz open on screen while the phone is listening.',
      hint: 'Tap Retry and leave the screen on until the tones finish.'
    };
  }
  if (/session_failed/.test(lo)) {
    const cleaned = s.replace(/session_faileds*[·:-]?s*/i, '').trim();
    if (cleaned) return friendlyCalError(cleaned);
    return {
      title: 'Could not start the test tone',
      body: 'The server could not schedule the test tone on that speaker.',
      hint: 'Check that all selected speakers are online in Zones and try again.'
    };
  }
  if (/session expired/.test(lo)) {
    return {
      title: 'Calibration timed out',
      body: 'This calibration session expired before finishing.',
      hint: 'Start a fresh calibration when you are ready.'
    };
  }
  return {
    title: 'Calibration did not finish',
    body: s.replace(/^error:s*/i, ''),
    hint: 'Check that your speakers are online and the space is quiet, then try again.'
  };
}

/**
 * Builds the per-speaker step list shown during calibration:
 * Reference speaker -> each target speaker -> Applying delay.
 */
export function buildStepItems(ref, targets) {
  const items = [];
  if (ref) items.push({ key: 'ref:' + ref.id, zoneId: ref.id, name: ref.name, role: 'Reference', status: 'pending' });
  for (const t of (targets || [])) {
    items.push({ key: 'dev:' + t.id, zoneId: t.id, name: t.name, role: isAirPlaySpeaker(t) ? 'AirPlay / Sonos' : 'Speaker', status: 'pending' });
  }
  items.push({ key: 'apply', zoneId: 0, name: 'Review & apply delay', role: 'Final step', status: 'pending' });
  return items;
}

export function isAirPlaySpeaker(z) {
  return /^airplay:/i.test(String(z?.playerId || ''));
}

const _esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function btn(t, k, c = '', extra = '') {
  return '<button type="button" class="btn sm ' + c + '" data-c5="' + k + '"' + (extra ? ' ' + extra : '') + '>' + t + '</button>';
}

function sw(on, k) {
  return '<div class="sw' + (on ? ' on' : '') + '" role="switch" tabindex="0" aria-checked="' + !!on + '" data-c5="' + k + '"></div>';
}

function ck(on, I) {
  return '<span class="ck' + (on ? ' on' : '') + '">' + (on ? I('check') : '') + '</span>';
}

function rng(l, p, v, k) {
  return '<div class="rng"><span>' + l + '</span><div class="track" data-c5r="' + k + '" role="slider" tabindex="0" aria-label="' + l + '" aria-valuenow="' + p + '"><i style="width:' + p + '%"></i><b style="left:' + p + '%"></b></div><b>' + v + '</b></div>';
}

export function calStartHtml(st, { zs, groups, isPhone, isSecureContext, I, esc = _esc, inline = false }) {
  const ref = zs.find(z => z.id === st.ref);
  const pool = zs.filter(z => z.id !== st.ref);
  const pc = (st.pcs || []).find(p => p.playerId === st.pc);
  const mic = pc?.mics?.find(m => m.id === st.mic);
  const phoneLabel = isPhone ? 'Use this phone' : 'Use your phone';
  const pcLabel = isPhone ? 'PC mic' : 'This PC’s mic';
  const selCount = [...st.sel].filter(id => id !== st.ref).length;
  const mode = phoneCalMode({ isPhone, isSecureContext });

  let micBody = '';
  if (st.how === 'pc') {
    micBody = st.pcs.length
      ? '<div class="c5sub">' +
          '<div class="inp c5pick" role="button" tabindex="0" data-c5="mic">' +
            '<span>' + esc((mic?.label || mic?.name || 'Pick a microphone') + (st.pcs.length > 1 && pc ? ' · ' + pc.name : '')) + '</span>' + I('down') +
          '</div>' +
          '<div class="rng"><span>Mic level</span><div class="track c5mtr" role="meter" aria-label="Microphone level" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i style="width:0%"></i></div><b class="c5mtv">…</b></div>' +
          (mic?.bluetooth && st.btWarn ? '<div class="nt warn">' + esc(st.btWarn) + '</div>' : '') +
        '</div>'
      : '<div class="c5banner"><b>No PC microphone found</b><span>Plug in a USB or headset mic on a WavWiz Player PC, or switch to ' + esc(phoneLabel) + '.</span></div>';
  } else if (st.how === 'phone') {
    if (mode === 'in-app') {
      micBody = '<div class="c5banner ok"><b>Ready on this phone</b><span>Uses this phone’s microphone right inside WavWiz over your secure connection. Music pauses automatically and resumes when done.</span></div>';
    } else if (mode === 'needs-https') {
      micBody = '<div class="c5banner warn"><b>HTTPS needed for this phone’s mic</b><span>Turn on Phone &amp; HTTPS in Settings so Safari can use this phone’s microphone.</span><div class="c5bact">' + btn('Open Phone &amp; HTTPS', 'gohttps', 'pri') + '</div></div>';
    } else {
      micBody = '<div class="c5banner"><b>Measure from your listening spot</b><span>Next step shows a QR code and a copyable link for your phone. Music pauses and resumes automatically.</span></div>';
    }
  } else {
    micBody = '<div class="c5banner"><b>Line up by ear</b><span>Plays paired clicks on the reference and each speaker so you can nudge the delay until they sound as one.</span></div>';
  }

  const startLabel = st.how === 'phone'
    ? (mode === 'in-app' ? 'Continue with this phone' : mode === 'needs-https' ? 'Open Phone &amp; HTTPS' : 'Show phone QR &amp; link')
    : st.how === 'ear' ? 'Start by ear' : 'Start calibration';

  return '<div class="c5intro">Line up speakers across your Zones so music plays in sync everywhere. Music pauses during measurement and resumes automatically.</div>' +
    '<div class="c5card">' +
      '<div class="c5ch"><span class="lb2">Reference</span><span class="c5badge">0 ms anchor</span></div>' +
      '<div class="lr c5ref">' +
        '<span class="ic">' + I('speaker', 17) + '</span>' +
        '<div class="grow"><b>' + esc(ref?.name || 'Pick a reference') + '</b><small>Left untouched · all other speakers match this one</small></div>' +
        btn('Change', 'pickref', 'ghost') +
      '</div>' +
    '</div>' +
    '<div class="c5card">' +
      '<div class="c5ch"><span class="lb2">Devices to calibrate' + (st.zoneName ? ' · ' + esc(st.zoneName) : '') + '</span><span class="c5selall"><button type="button" class="c5lnk" data-c5="selall">Select all</button><span aria-hidden="true">/</span><button type="button" class="c5lnk" data-c5="selnone">None</button><span class="c5count">' + selCount + ' selected</span></span></div>' +
      (pool.length ? '' : '<div class="sm">No other speaker is online.</div>') +
      pool.map(z => {
        const zName = (groups || []).find(x => (x.deviceIds || []).includes(z.id))?.name || 'Unassigned';
        const ap = isAirPlaySpeaker(z);
        return '<div class="sr" role="checkbox" tabindex="0" aria-checked="' + st.sel.has(z.id) + '" data-c5="tog" data-v="' + z.id + '">' +
          ck(st.sel.has(z.id), I) +
          '<div class="grow"><b>' + esc(z.name) + '</b><small>' + esc(zName) + (ap ? ' · <span class="c5tag">AirPlay / Sonos</span>' : '') + '</small></div>' +
        '</div>';
      }).join('') +
    '</div>' +
    '<div class="c5card">' +
      '<div class="c5ch"><span class="lb2">Microphone</span></div>' +
      '<div class="seg full">' +
        [['phone', phoneLabel], ['pc', pcLabel], ['ear', 'By ear']].map(([v, l]) =>
          '<span' + (st.how === v ? ' class="on"' : '') + ' data-c5="how" data-v="' + v + '">' + l + '</span>'
        ).join('') +
      '</div>' +
      micBody +
    '</div>' +
    (st.how === 'ear' ? '' :
      '<div class="c5card">' +
        '<div class="sr c5opt"><div class="grow"><b>Thorough mode</b><small>Three tests per speaker plus a drift check. Off = Quick.</small></div>' + sw(st.quality === 'thorough', 'thorough') + '</div>' +
        rng('Test volume', st.testVolume, st.testVolume + '%', 'tv') +
      '</div>') +
    // HWMP-156: on a phone over plain HTTP the amber "HTTPS needed" box already has "Open Phone & HTTPS", so the lower duplicate start button is left out.
    (st.how === 'phone' && mode === 'needs-https'
      ? (inline ? '' : '<div class="pf">' + btn('Cancel', 'close', 'ghost') + '</div>')
      : '<div class="pf">' + (inline ? '' : btn('Cancel', 'close', 'ghost')) + btn(startLabel, 'start', 'pri') + '</div>');
}

export function calPhoneDirectHtml({ ref, targets, testVolume, quality, I, esc = _esc, linked = false }) {
  const names = (targets || []).map(z => '<span class="c5pill">' + esc(z.name) + (isAirPlaySpeaker(z) ? ' · AirPlay' : '') + '</span>').join('');
  return '<div class="c5card c5hero">' +
      '<div class="c5hero-ic">' + I('mic', 22) + '</div>' +
      '<h3>Use this phone’s microphone</h3>' +
      '<p class="sm">Hold your phone at ear height where you listen. Keep the space quiet—music pauses automatically and resumes when calibration ends.</p>' +
    '</div>' +
    '<div class="c5card">' +
      '<div class="c5ch"><span class="lb2">Measurement plan</span><span class="c5badge">' + (quality === 'thorough' ? 'Thorough' : 'Quick') + ' · ' + Math.round(testVolume) + '% vol</span></div>' +
      '<div class="c5plan-row"><span class="sm">Reference</span><b>' + esc(ref?.name || 'Reference') + '</b></div>' +
      '<div class="c5plan-row"><span class="sm">Measuring</span><div class="c5pills">' + names + '</div></div>' +
    '</div>' +
    '<div class="c5actions">' +
      '<button type="button" class="btn pri c5big" data-c5="start-this-phone">' + I('mic', 15) + '<span>Allow mic &amp; start</span></button>' +
      '<div class="c5secrow">' + (linked ? '' : btn('Copy link for another phone', 'copylink', 'ghost')) + btn('Back', 'back-start', 'ghost') + '</div>' +
    '</div>';
}

export function calPhoneHttpsHtml({ I, esc = _esc }) {
  return '<div class="c5card c5hero warn">' +
      '<div class="c5hero-ic">' + I('lock', 22) + '</div>' +
      '<h3>Secure HTTPS connection needed</h3>' +
      '<p class="sm">To use this phone’s microphone directly inside WavWiz, open WavWiz over its secure HTTPS address. You only need to set this up once.</p>' +
    '</div>' +
    '<div class="c5actions">' +
      '<button type="button" class="btn pri c5big" data-c5="gohttps">Open Phone &amp; HTTPS settings</button>' +
      '<div class="c5secrow">' + btn('Copy link', 'copylink', 'ghost') + btn('Close', 'close', 'ghost') + '</div>' +
    '</div>';
}

export function calDesktopQrHtml({ token, url, statusText, I, esc = _esc, pick = null }) {
  return '<div class="c5card">' +
      '<div class="c5qrrow">' +
        '<img class="c5qr" alt="QR code for the phone" src="/api/v1/calibration/phone-link/' + encodeURIComponent(token) + '/qr.svg">' +
        '<div>' +
          '<b>Scan with your phone</b>' +
          '<div class="sm" style="margin-top:4px">Stand at your listening spot. Your phone measures each speaker and music resumes automatically when done.</div>' +
          '<div class="sm c5qrhint">Opens WavWiz calibration right on your phone (Safari or the Home Screen app).</div>' +
          '<div class="c5urlbox"><span class="mono">' + esc(url) + '</span>' + btn('Copy link', 'copylink', 'ghost') + '</div>' +
        '</div>' +
      '</div>' +
    '</div>' +
    (pick && pick.names ? '<div class="c5card c5qrpick"><div class="c5ch"><span class="lb2">Devices to calibrate</span><span class="c5count">' + pick.names.length + ' selected</span></div><div class="c5pills">' + pick.names.map(n => '<span class="c5pill">' + esc(n) + '</span>').join('') + '</div>' + (pick.refName ? '<div class="sm c5qrhint">Measured against ' + esc(pick.refName) + ' (reference)</div>' : '') + '</div>' : '') +
    '<div class="c5status" aria-live="polite"><span class="c5dot"></span><span class="c5ph">' + esc(statusText || 'Waiting for your phone…') + '</span></div>' +
    '<div class="pf">' + btn('Back', 'back-start', 'ghost') + btn('Close', 'close', 'ghost') + '</div>';
}

export function calProgressHtml({ title, stepsList, pct, statusText, subText, guidePrompt, log, warn, I, esc = _esc }) {
  const stepRows = (stepsList || []).map(st => {
    const ic = st.status === 'done' ? I('check', 13) : st.status === 'measuring' ? '<span class="c5spin"></span>' : st.status === 'error' ? '!' : st.status === 'skipped' ? '–' : '';
    const stWord = st.status === 'done' ? 'Measured' : st.status === 'measuring' ? 'Measuring…' : st.status === 'skipped' ? 'Skipped' : st.status === 'error' ? 'Issue' : 'Waiting';
    return '<li class="c5st ' + st.status + '"><span class="c5stic">' + ic + '</span><div class="grow"><b>' + esc(st.name) + '</b><small>' + esc(st.role) + '</small></div><span class="c5stlbl">' + stWord + '</span></li>';
  }).join('');

  let guideHtml = '';
  if (guidePrompt) {
    const problem = ['quiet', 'weak', 'silent'].includes(guidePrompt.kind);
    guideHtml = '<div class="c5card c5guidebox' + (problem ? ' warn' : '') + '">' +
      '<b>' + esc(guidePrompt.name) + '</b>' +
      '<div class="sm" style="margin-top:3px">' + esc(guidePrompt.text || '') + '</div>' +
      '<div class="bts">' +
        '<button type="button" class="btn sm pri" data-c5="ready" data-v="' + guidePrompt.zoneId + '">' + (problem ? (guidePrompt.kind === 'silent' ? 'Retry speaker' : 'Check again') : 'Ready') + '</button>' +
        (problem && guidePrompt.kind !== 'silent' ? '<button type="button" class="btn sm" data-c5="continue" data-v="' + guidePrompt.zoneId + '">Continue anyway</button>' : '') +
        (guidePrompt.canSkip ? '<button type="button" class="btn sm ghost" data-c5="skip" data-v="' + guidePrompt.zoneId + '">Skip</button>' : '') +
      '</div></div>';
  }

  return '<div class="c5card">' +
      '<div class="c5ch"><span class="lb2">' + esc(title) + '</span><span class="c5count c5steps">' + Math.round(pct || 0) + '%</span></div>' +
      (warn ? '<div class="nt warn" style="margin-top:6px">' + esc(warn) + '</div>' : '') +
      '<div class="c5now" aria-live="polite">' + esc(statusText || 'Starting…') + '</div>' +
      (subText ? '<div class="sm c5subt">' + esc(subText) + '</div>' : '') +
      '<div class="c5bar"><i style="width:' + Math.max(0, Math.min(100, Math.round(pct || 0))) + '%"></i></div>' +
    '</div>' +
    (stepRows ? '<ul class="c5steplist">' + stepRows + '</ul>' : '') +
    '<div class="c5guide">' + guideHtml + '</div>' +
    (log && log.length ? '<ul class="sm c5log">' + log.slice(-4).map(t => '<li>' + esc(t) + '</li>').join('') + '</ul>' : '<ul class="sm c5log"></ul>') +
    '<div class="pf">' + btn('Cancel', 'cancel', 'ghost') + '</div>';
}

export function calErrorHtml({ raw, isPhone, I, esc = _esc }) {
  const err = friendlyCalError(raw);
  const needsHttps = /https|secure/i.test(err.title + ' ' + err.body);
  return '<div class="c5card c5hero err" role="alert">' +
      '<div class="c5hero-ic">!</div>' +
      '<h3>' + esc(err.title) + '</h3>' +
      '<p class="sm">' + esc(err.body) + '</p>' +
      '<div class="c5hint">' + esc(err.hint) + '</div>' +
    '</div>' +
    '<div class="sm" style="margin-top:8px">Any music that was playing before calibration has resumed automatically.</div>' +
    '<div class="pf">' +
      btn('Close', 'close', 'ghost') +
      (needsHttps ? btn('Open Phone &amp; HTTPS', 'gohttps', 'pri') : btn('Try again', 'back-start', 'pri')) +
    '</div>';
}

export function calResultsHtml({ props, keep, messages, isLowConfidence, confText, I, esc = _esc }) {
  const hasLow = (props || []).some(p => !p.isReference && isLowConfidence(p));
  return '<div class="c5card">' +
      '<div class="c5ch"><span class="lb2">Measured delays</span><span class="c5badge">Ready to apply</span></div>' +
      (props.length
        ? '<table class="tbl"><tr><th></th><th>Speaker</th><th>Delay</th><th>Confidence</th></tr>' + props.map(p =>
            '<tr><td>' + (p.isReference ? '' : '<span role="checkbox" tabindex="0" aria-checked="' + !!keep.get(p.zoneId) + '" data-c5="keep" data-v="' + p.zoneId + '">' + ck(!!keep.get(p.zoneId), I) + '</span>') + '</td>' +
            '<td>' + esc(p.zoneName) + (p.isReference ? ' <small class="c5badge">Ref</small>' : '') + (p.warning ? '<div class="sm">' + esc(p.warning) + '</div>' : '') + '</td>' +
            '<td class="mono">' + Math.round(p.proposedLatencyMs) + ' ms</td>' +
            '<td' + (!p.isReference && isLowConfidence(p) ? ' class="warn"' : '') + '>' + confText(p.confidence) + '</td></tr>').join('') + '</table>'
        : '<div class="c5banner warn"><b>Nothing could be measured</b><span>Try raising the test volume or moving closer to each speaker.</span></div>') +
    '</div>' +
    (messages && messages.length ? '<div class="nt">' + messages.map(esc).join('<br>') + '</div>' : '') +
    (hasLow ? '<div class="nt warn">Low confidence on one or more speakers—line those up by ear instead of saving a weak reading.</div>' : '') +
    '<div class="sm" style="margin-top:8px">Music resumes automatically when you save or close.</div>' +
    '<div class="pf">' + btn('Close', 'cancel', 'ghost') + btn('Save delays', 'commit', 'pri') + '</div>';
}

/** The address shown / copied on the desktop QR card: always Premium (/?cal=CODE), never the legacy /calmic.html page. Pure. */
export function premiumCalUrl(url, token, https) {
  try {
    const u = new URL(url, location.href);
    if (/\/calmic\.html$/i.test(u.pathname)) { u.pathname = '/'; u.search = '?cal=' + encodeURIComponent(token); u.hash = ''; }
    return u.href;
  } catch { return https ? '/?cal=' + encodeURIComponent(token) : url; }
}

