/** The OS the *server* is running on (from /auth serverOs). Missing = an older Windows server.
 *  main.js also sets document.documentElement.dataset.serverOs so cards without S.auth can call isWindowsServer(). */
export function serverOs(auth) {
  const v = auth?.serverOs ?? (typeof document !== 'undefined' ? document.documentElement?.dataset?.serverOs : '');
  return (v === 'linux' || v === 'other') ? v : 'windows';
}
export const isWindowsServer = auth => serverOs(auth) === 'windows';
export const isLinuxServer = auth => serverOs(auth) === 'linux';
export function rememberServerOs(auth) {
  try { if (typeof document !== 'undefined' && document.documentElement) document.documentElement.dataset.serverOs = serverOs(auth); } catch { /* node */ }
}
