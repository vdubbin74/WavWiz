// HWMP-121: /?jukebox=tv (the Jukebox big screen and the Premium Screen preview) is the classic kiosk. Runs synchronously in <head> so the classic app shell is hidden
// before the first paint (html.jb-prehide, see index.html); js/jukebox-kiosk.js shows it again only when the kiosk is not used.
try { if (new URLSearchParams(location.search).get('jukebox') === 'tv') document.documentElement.classList.add('jb-prehide'); } catch (e) { /* old browser */ }
