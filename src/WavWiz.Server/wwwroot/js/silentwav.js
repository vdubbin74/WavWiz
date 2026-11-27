// 0.8.0 (t2279u): the silent <audio> that keeps an iPhone playing as media is also the page's "now playing" media element.
// It used to be a 1-second WAV with loop=true, so it seeked back to 0 every second. On each loop iOS refreshed the lock screen
// from that element (position ~0), and the next Media Session setPositionState put the real position back, so the
// progress line jumped between 0 and the real position. Now the clip is 60 s (8 kHz, 8-bit mono, ~469 KB) and every loop or
// restart re-sends the real position at once (room.js fires wavwiz:silentloop; art.js re-asserts setPositionState).
export const SILENT_SECONDS = 60;
export const SILENT_RATE = 8000;
/** A silent mono 8-bit PCM WAV (unsigned 8-bit silence = 0x80). */
export function silentWav(seconds = SILENT_SECONDS, sampleRate = SILENT_RATE) {
  const n = Math.max(1, Math.round(seconds * sampleRate)), buf = new ArrayBuffer(44 + n), dv = new DataView(buf);
  const w = (o, t) => { for (let i = 0; i < t.length; i++) dv.setUint8(o + i, t.charCodeAt(i)); };
  w(0, 'RIFF'); dv.setUint32(4, 36 + n, true); w(8, 'WAVEfmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
  dv.setUint32(24, sampleRate, true); dv.setUint32(28, sampleRate, true); dv.setUint16(32, 1, true); dv.setUint16(34, 8, true); w(36, 'data'); dv.setUint32(40, n, true);
  new Uint8Array(buf, 44).fill(0x80);
  return buf;
}
