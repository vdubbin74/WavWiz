// Dedicated Home sections for remote libraries. Local Home shelves are rendered separately.
export function visibleRemoteHome(sections) {
  if (!Array.isArray(sections)) return [];
  return sections.filter(s => s && s.connected === true && s.id).map(s => ({
    ...s,
    shelves: (Array.isArray(s.shelves) ? s.shelves : []).filter(sh =>
      sh && ['resume', 'recent', 'frequent'].includes(sh.key) &&
      (sh.key !== 'resume' || s.type === 'jellyfin') &&
      Array.isArray(sh.albums) && sh.albums.length > 0)
  })).filter(s => s.shelves.length > 0);
}

export function remoteHomeShelfInfo(section, key) {
  const type = section.type === 'jellyfin' ? 'Jellyfin' : section.type === 'opensubsonic' ? 'OpenSubsonic' : 'Navidrome';
  if (key === 'resume') return ['Resume', 'Pick up a ' + type + ' album where it stopped'];
  if (key === 'recent') return ['Recently played', 'Last played on ' + type];
  return ['Most played', 'Most played on ' + type];
}

export function renderRemoteHome(sections, ui) {
  const { esc, I, cssUrl, fallback, hShelf, covers, loaded, playedLabel, playsLabel, fmt } = ui;
  return visibleRemoteHome(sections).map(s => {
    const shelves = s.shelves.map(sh => {
      const [title, sub] = remoteHomeShelfInfo(s, sh.key);
      const cards = sh.albums.map(a => {
        const k = 'remote\u001f' + s.id + '\u001f' + a.id;
        covers.set(k, a.artUrl ? cssUrl(a.artUrl) : fallback);
        const live = loaded.has(k);
        const third = sh.key === 'resume' ? 'Stopped partway'
          : sh.key === 'recent' ? (a.lastPlayed ? playedLabel(a.lastPlayed) : '')
          : (a.plays != null ? playsLabel(a.plays) : '');
        return '<div class="hc hremote" role="listitem" tabindex="0" data-act="hremote" data-sid="' + esc(s.id) + '" data-v="' + esc(a.id) + '" data-n="' + esc(a.album || '') + '" title="' + esc((a.album || '') + ' · ' + (a.artist || '')) + '">' +
          '<div class="art' + (a.artUrl ? '' : ' noart') + '" data-gk="album" data-gn="' + esc(a.album || '') + '" data-ga="' + esc(a.artist || '') + '" data-hk="' + esc(k) + '"' + (live ? ' style="--cover:' + covers.get(k) + '"' : '') + '>' +
          '<span class="tinyp" role="button" aria-label="Play ' + esc(a.album || '') + '" data-act="rmplayalbum" data-sid="' + esc(s.id) + '" data-v="' + esc(a.id) + '">' + I('play', 18) + '</span></div>' +
          '<b>' + esc(a.album || '') + '</b><span>' + esc(a.artist || '') + '</span>' +
          (third ? '<small>' + esc(third) + '</small>' : '') +
          '<small class="hremote-source">' + esc(s.label || 'Remote') + '</small>' +
          (sh.key === 'resume' ? '<small class="hremote-resume">Resume · ' + esc(fmt(a.positionMs)) + ' in</small>' : '') +
          '</div>';
      });
      return hShelf('remote-' + encodeURIComponent(s.id) + '-' + sh.key, title, sub, cards, true);
    }).join('');
    return '<div class="hremote-section" data-remote-server="' + esc(s.id) + '"><div class="hremote-head"><h2>' + esc(s.heading) + '</h2><small>' + esc(s.label || '') + '</small></div>' + shelves + '</div>';
  }).join('');
}
