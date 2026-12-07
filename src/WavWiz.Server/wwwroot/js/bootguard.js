// 0.0.8: never leave a blank page. A classic (non-module) script: if the app has not drawn anything 8 s after load (a module failed to load,
// the WebView's engine choked, an old cached file), show a readable message with "Reload" and "Sign in again" instead of an empty gray/dark window.
// 0.8.2 (older LG TV): ES5 only (this must run on a 2014 webOS browser), no fetch, and the message now shows the FIRST script error
// (message + file:line) and the browser's user agent, so a photo of the screen says exactly what broke and which engine it was.
(function () {
  var first = null, last = null;
  function note(msg, file, line, col) {
    last = String(msg || 'Script error') + (file ? ' (' + String(file).replace(location.protocol + '//' + location.host, '') + ':' + (line || 0) + (col ? ':' + col : '') + ')' : '');
    if (!first) first = last;
  }
  window.addEventListener('error', function (e) {
    if (e && e.target && e.target !== window && e.target.tagName) { if (!/^(SCRIPT|LINK)$/.test(e.target.tagName)) return; note('Could not load ' + (e.target.src || e.target.href || e.target.tagName), '', 0); return; }
    note(e && (e.message || (e.error && e.error.message)), e && e.filename, e && e.lineno, e && e.colno);
  }, true);
  window.__wwBootError = function () { return first; };
  function show() {
    var app = document.getElementById('app'); if (!app) return;
    for (var i = 0; i < app.children.length; i++) if (app.children[i].tagName !== 'NOSCRIPT') return;
    app.innerHTML = '';
    var box = document.createElement('div'); box.className = 'card auth bootfail';
    var h = document.createElement('h2'); h.textContent = 'WavWiz is still starting'; box.appendChild(h);
    var p = document.createElement('p'); p.className = 'dim'; p.textContent = 'The page did not finish loading. Reload it; if that does not help, sign in again (Player or Administrator).'; box.appendChild(p);
    var r = document.createElement('button'); r.className = 'btn primary'; r.textContent = 'Reload'; r.onclick = function () { location.reload(); }; box.appendChild(r);
    var s = document.createElement('button'); s.className = 'btn'; s.textContent = 'Sign in again'; s.style.marginLeft = '8px';
    s.onclick = function () {
      try { var x = new XMLHttpRequest(); x.open('POST', '/api/v1/auth/logout', true); x.setRequestHeader('Content-Type', 'application/json'); x.onloadend = function () { location.reload(); }; x.send('{}'); }
      catch (err) { location.reload(); }
    };
    box.appendChild(s);
    // What broke, for a photo of the screen: the first script error and the engine (user agent).
    var d = document.createElement('p'); d.className = 'dim bootfail-why'; d.style.fontSize = '13px'; d.style.wordBreak = 'break-all'; d.style.marginTop = '14px';
    d.textContent = 'Details: ' + (first || 'no script error was reported') + (last && last !== first ? ' | last: ' + last : '') + ' | ' + (document.documentElement.getAttribute('data-ww-legacy') ? 'legacy build ' + document.documentElement.getAttribute('data-ww-legacy') + ' | ' : '') + navigator.userAgent;
    box.appendChild(d);
    app.appendChild(box);
  }
  window.addEventListener('load', function () { setTimeout(show, 8000); });
  document.addEventListener('DOMContentLoaded', function () {
    var m = document.querySelector('script[type=module]'); if (m) m.addEventListener('error', function () { setTimeout(show, 50); });
  });
})();
