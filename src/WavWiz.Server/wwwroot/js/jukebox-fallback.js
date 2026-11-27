/* 0.8.0 t2309u: if the modules never load or the API hangs (phone off this Wi-Fi), don't leave "Loading…" forever.
 * A classic (non-module) script so it still runs when the module scripts fail; external so the CSP (script-src 'self') allows it. */
(function (g) {
  var MS = 8000;
  var MSG = '<section class="jb-card"><h1>WavWiz Jukebox</h1><p>Can\'t reach the Jukebox. Phone must be on the same Wi-Fi as the server. If this PC\'s network is Public, or the firewall is blocking WavWiz, check Help &gt; Diagnostics.</p></section>';
  function fire() {
    var a = g.document.getElementById('app');
    if (!a || a.getAttribute('data-ready')) return false;
    a.setAttribute('data-ready', '1');
    a.innerHTML = MSG;
    return true;
  }
  g.setTimeout(fire, MS);
})(typeof window !== 'undefined' ? window : globalThis);
