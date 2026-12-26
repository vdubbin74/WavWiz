// HWMP-114: Premium - an old calibration link that lands on the legacy mic-only page goes on to the built-in Premium phone calibration
// (/?cal=CODE). TV browsers keep this page. External file because the mic page's CSP (script-src 'self') blocks inline scripts.
(function () {
  try {
    var q = new URLSearchParams(location.search), cal = q.get('cal') || '';
    var tv = /Web0S|webOS|Tizen|SmartTV|SMART-TV|NetCast|BRAVIA|AFT[A-Z]/i.test(navigator.userAgent) || q.has('tv');
    if (!tv) location.replace('/?cal=' + (/^[A-Za-z0-9]{6}$/.test(cal) ? encodeURIComponent(cal) : '1'));
  } catch (e) { /* stay on this page */ }
})();
