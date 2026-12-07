// 0.8.2 (older LG webOS TVs): picks the legacy build ONLY for engines that can't run the normal app. ES5, classic script, runs before main.js.
//  - CSS: if this browser ignores native CSS nesting (Chromium < 112, Safari < 16.5), the stylesheets are swapped for /legacy/*.css (same rules,
//    nesting flattened, var() given static fallbacks, newer syntax lowered). Browsers with nesting keep the normal files untouched.
//  - JS: main.js's graph imports ./modok.js FIRST, which sets window.__wwModOk. Module scripts run before DOMContentLoaded, so if the flag is still
//    missing then (no module support, or a syntax error anywhere in the graph = the whole graph never ran) /legacy/<entry>.legacy.js is loaded
//    (data-entry on the script tag: main for index.html, jukebox-guest for jukebox.html):
//    the same app bundled, compiled to ES5 and polyfilled. A browser where main.js runs never loads it.
// Generated files: node tools/legacy/build-legacy.mjs (tests/js/legacybuild.test.mjs fails when they are stale).
(function () {
  var d = document, h = d.documentElement;
  var me = d.currentScript, entry = (me && me.getAttribute('data-entry')) || 'main';   // which page's bundle: main (index.html) or jukebox-guest
  // First script error (message + file:line) for the on-screen "couldn't start" texts; index.html's bootguard.js keeps its own richer one.
  if (!window.__wwBootError) {
    var firstErr = null;
    window.addEventListener('error', function (e) {
      if (firstErr || !e) return;
      if (e.target && e.target !== window && e.target.tagName) { if (/^(SCRIPT|LINK)$/.test(e.target.tagName)) firstErr = 'Could not load ' + (e.target.src || e.target.href); return; }
      firstErr = String(e.message || 'Script error') + (e.filename ? ' (' + String(e.filename).replace(location.protocol + '//' + location.host, '') + ':' + (e.lineno || 0) + ')' : '');
    }, true);
    window.__wwBootError = function () { return firstErr; };
    window.__wwBootErrorReset = function () { firstErr = null; };   // the modules' expected SyntaxError is not news once the legacy build loads
  }
  var CSS_FILES = ['app.css', 'mini.css', 'jukebox-palette.css', 'jukebox.css', 'ss-premium.css', 'eq-premium.css', 'panel-rail.css'];
  function mark(k) { var v = h.getAttribute('data-ww-legacy') || ''; if ((' ' + v + ' ').indexOf(' ' + k + ' ') < 0) h.setAttribute('data-ww-legacy', (v ? v + ' ' : '') + k); }
  function nestingWorks() {
    try {
      var st = d.createElement('style'); st.textContent = '#ww-nest-probe{position:absolute;visibility:hidden;& > i{display:block;width:7px}}';
      var box = d.createElement('div'); box.id = 'ww-nest-probe'; var i = d.createElement('i'); box.appendChild(i);
      h.appendChild(st); h.appendChild(box);
      var ok = i.offsetWidth === 7;
      h.removeChild(box); h.removeChild(st);
      return ok;
    } catch (e) { return false; }
  }
  if (!nestingWorks()) {
    var links = d.getElementsByTagName('link');
    for (var k = 0; k < links.length; k++) {
      var l = links[k], href = l.getAttribute('href') || '';
      if (!/stylesheet/i.test(l.rel || '')) continue;
      var m = /^\/([\w-]+\.css)$/.exec(href);
      if (m && CSS_FILES.indexOf(m[1]) >= 0) l.setAttribute('href', '/legacy/' + m[1]);
    }
    mark('css');
  }
  function loadJs() {
    if (window.__wwModOk || window.__wwLegacyJs) return;
    window.__wwLegacyJs = true; mark('js');
    if (window.__wwBootErrorReset) window.__wwBootErrorReset();
    var s = d.createElement('script'); s.src = '/legacy/' + entry + '.legacy.js'; (d.body || h).appendChild(s);
  }
  if (d.readyState === 'loading') d.addEventListener('DOMContentLoaded', loadJs); else setTimeout(loadJs, 0);
})();
