// Premium 0.1.0: slim title bar for the Windows Player. The Player hides the Windows caption and adds "WavWizChrome/1" to its user agent;
// this bar then drags the window (app-region: drag, double-click maximizes) and carries minimize / maximize-restore / close, the same
// messages as the classic titlebar.js ({cmd:'win',act:'min'|'max'|'close'|'ready'}; the host answers {cmd:'win',state:'max'|'normal'}).
// Plain browsers, phones, TV and the mini player never get the token, so they never see it.
import { hasCustomChrome, GLYPH } from '/js/titlebar.js';
import { PRODUCT, emblemSvg } from './brand.js';

export const inPlayerChrome = (ua = navigator.userAgent) => hasCustomChrome(ua) && !/WavWizMini/.test(ua) && !document.documentElement.classList.contains('handset');
const post = m => { try { window.chrome?.webview?.postMessage(m); } catch { /* not the Player */ } };

export function installPremiumTitlebar(ua) {
  if (!inPlayerChrome(ua) || document.querySelector('.pmtb')) return false;
  const H = document.documentElement; H.classList.add('pmtb');
  const bar = document.createElement('div'); bar.className = 'pmtb-bar';
  bar.innerHTML = '' + emblemSvg('pmtb-logo') + '<span class="pmtb-name">' + PRODUCT.name + '</span><span class="pmtb-beta">BETA</span><span class="pmtb-sp"></span>' +
    '<div class="pmtb-ctl" role="group" aria-label="Window">' +
    '<button type="button" class="pmtb-btn" data-win="min" aria-label="Minimize" title="Minimize"><span class="pmtb-g">' + GLYPH.min + '</span></button>' +
    '<button type="button" class="pmtb-btn pmtb-max" data-win="max" aria-label="Maximize" title="Maximize"><span class="pmtb-g">' + GLYPH.max + '</span></button>' +
    '<button type="button" class="pmtb-btn pmtb-close" data-win="close" aria-label="Close" title="Close"><span class="pmtb-g">' + GLYPH.close + '</span></button></div>';
  document.body.prepend(bar);
  bar.addEventListener('click', e => { const b = e.target.closest('[data-win]'); if (b) { e.stopPropagation(); post({ cmd: 'win', act: b.dataset.win }); } });
  const max = bar.querySelector('.pmtb-max');
  const setState = state => { const on = state === 'max'; H.classList.toggle('pmtb-maxed', on);
    max.querySelector('.pmtb-g').textContent = on ? GLYPH.restore : GLYPH.max; max.setAttribute('aria-label', on ? 'Restore' : 'Maximize'); max.title = on ? 'Restore' : 'Maximize'; };
  try { window.chrome?.webview?.addEventListener('message', ev => { const d = ev.data; if (d && d.cmd === 'win' && d.state) setState(d.state); }); } catch { /* not the Player */ }
  addEventListener('blur', () => H.classList.add('pmtb-inactive'));
  addEventListener('focus', () => H.classList.remove('pmtb-inactive'));
  post({ cmd: 'win', act: 'ready' });
  return true;
}
