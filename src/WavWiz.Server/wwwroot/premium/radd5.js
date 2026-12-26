// WavWiz Premium r5 Library › Radio: Add station / Add podcast popover (phone: sheet). One address field with a
// "looks like a stream / podcast feed" hint, optional name for stations. POST /radio {name, url} or POST /podcasts {url}.
// Renders: desktop-radio-add-station, desktop-radio-add-podcast, phone-radio-add.
export function installRadd5(ctx) {
  const { esc, api, toast, panel, refresh } = ctx;
  const looksFeed = u => /(rss|feed|\.xml|podcast|atom)/i.test(u), looksUrl = u => /^https?:\/\/[^\s]+\.[^\s]+/i.test(u);
  function open(kind, at) {
    const pod = kind === 'podcast', pn = panel(pod ? 'Add podcast' : 'Add station', at);
    pn.p.classList.add('acc-form', 'rad5'); pn.body.classList.add('accf'); pn.p.querySelector('.pm-sheet-c')?.classList.add('rad5');
    pn.body.innerHTML = '<input class="inp" data-u placeholder="' + (pod ? 'https://example.com/podcast/feed.xml' : 'https://stream.example.com/live') + '" autocomplete="off" inputmode="url" aria-label="' + (pod ? 'Podcast feed address' : 'Stream address') + '">' +
      (pod ? '' : '<input class="inp" data-n placeholder="Name (optional)" maxlength="80" autocomplete="off" aria-label="Station name">') +
      '<div class="d rad5h" aria-live="polite">' + (pod ? 'Paste the podcast’s RSS feed address.' : 'Paste the stream address (http or https).') + '</div><div class="pf"><button class="btn pri" data-add>Add</button></div>';
    const u = pn.body.querySelector('[data-u]'), h = pn.body.querySelector('.rad5h');
    u.addEventListener('input', () => { const v = u.value.trim(); h.textContent = !v ? '' : !looksUrl(v) ? 'Start with http:// or https://' : looksFeed(v) ? (pod ? 'This looks like a podcast feed.' : 'This looks like a podcast feed. Use Add podcast instead?') : (pod ? 'This looks like a stream. Use Add station instead?' : 'This looks like a stream.'); });
    const go = async () => {
      const url = u.value.trim(); if (!url) return u.focus();
      let name = pn.body.querySelector('[data-n]')?.value.trim(); if (!pod && !name) { try { name = new URL(url).hostname.replace(/^www\.|^stream\./, ''); } catch { name = 'Radio'; } }
      try { await api(pod ? '/podcasts' : '/radio', { method: 'POST', body: pod ? { url } : { name: name.slice(0, 80), url } }); toast(pod ? 'Podcast added' : 'Station added'); pn.close(); refresh(); }
      catch (e) { h.textContent = e.message; h.classList.add('bad'); }
    };
    pn.body.querySelector('[data-add]').onclick = go; pn.body.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
    pn.fit(); setTimeout(() => u.focus(), 30);
  }
  return { open };
}
