/* 0.8.0 t2309u: if the modules never load or the API hangs (phone off this Wi-Fi), don't leave "Loading…" forever.
 * A classic (non-module) script so it still runs when the module scripts fail; external so the CSP (script-src 'self') allows it.
 * 0.8.2 (older LG TV): ES5. If the page's script never ran at all (this browser couldn't run it, and the legacy build failed too) or a script
 * error was reported, say so with the error text and the browser - that is not a Wi-Fi problem, so don't send the user to the firewall. */
(function (g) {
  var MS = 8000;
  var MSG = '<section class="jb-card"><h1>WavWiz Jukebox</h1><p>Can\'t reach the Jukebox. Phone must be on the same Wi-Fi as the server. If this PC\'s network is Public, or the firewall is blocking WavWiz, check Help &gt; Diagnostics.</p></section>';
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function fire() {
    var a = g.document.getElementById('app');
    if (!a || a.getAttribute('data-ready')) return false;
    a.setAttribute('data-ready', '1');
    var err = g.__wwBootError ? g.__wwBootError() : null, ran = !!g.__wwModOk;   // set by js/modok.js (also inside the legacy bundle)
    if (!ran && (err || g.__wwLegacyJs)) {
      a.innerHTML = '<section class="jb-card"><h1>WavWiz Jukebox</h1><p>This browser couldn\'t run the Jukebox page' + (err ? ': ' + esc(err) : '.') + '</p><p class="jb-dim" style="font-size:13px;word-break:break-all">' + esc(g.navigator.userAgent) + '</p></section>';
      return true;
    }
    a.innerHTML = MSG;
    return true;
  }
  g.setTimeout(fire, MS);
})(typeof window !== 'undefined' ? window : globalThis);
