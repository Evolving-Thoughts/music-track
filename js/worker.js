// Rechnet im Hintergrund: Datei lesen, Musik analysieren, Tonspur fürs Abspielen verpacken.
import { analyze, songId } from './analysis.js?v=5844965f';
import { sniff, decodeExact, readTags } from './decode.js?v=5844965f';
import { MPEGDecoder, FLACDecoder } from '../vendor/decoders.min.js?v=7fff7fbf';

function toWav(ch, sr) {      // 16 Bit Stereo. So liegt der Ton beim Abspielen exakt auf der Analyse
  const n = ch[0].length, L = ch[0], R = ch[1] || L, b = new ArrayBuffer(44 + n * 4), v = new DataView(b), o = new Int16Array(b, 44), s = (p, t) => { for (let i = 0; i < t.length; i++) v.setUint8(p + i, t.charCodeAt(i)); };
  s(0, 'RIFF'); v.setUint32(4, 36 + n * 4, true); s(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true); v.setUint32(24, sr, true); v.setUint32(28, sr * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true); s(36, 'data'); v.setUint32(40, n * 4, true);
  for (let i = 0; i < n; i++) { const l = L[i], r = R[i]; o[i * 2] = l > 1 ? 32767 : l < -1 ? -32767 : l * 32767; o[i * 2 + 1] = r > 1 ? 32767 : r < -1 ? -32767 : r * 32767; }
  return b;
}

onmessage = async e => {
  const { buf, channels, sampleRate, name } = e.data;
  try {
    const post = p => postMessage({ progress: p }), u8 = buf ? new Uint8Array(buf) : null; let pcm = channels ? { channels, sampleRate } : null, tags = {};
    if (u8) {
      tags = readTags(u8); const kind = sniff(u8); post(0.02);
      if (['mp3', 'flac', 'wav'].includes(kind)) { try { pcm = await decodeExact(u8, kind, { MPEGDecoder, FLACDecoder }); } catch (err) { console.warn('Eigener Decoder gescheitert:', err); } }
      if (!pcm) { postMessage({ needBrowser: true, tags }); return; }        // M4A, OGG und Exoten liest der Browser
    }
    const sec = pcm.channels[0].length / pcm.sampleRate;
    if (sec < 15) throw new Error('kurz'); if (sec > 20 * 60) throw new Error('lang');
    post(0.2);
    const r = analyze(pcm.channels, pcm.sampleRate, p => post(0.2 + p * 0.7)); if (JSON.parse(JSON.stringify(r.bp.secs)).length < 1) throw new Error('leer');
    const wav = toWav(pcm.channels, pcm.sampleRate); post(1);
    postMessage({ done: { bp: r.bp, fp: r.fp, viz: r.viz, id: songId(r.bp), wav, tags, name } }, [wav, r.viz.land.buffer, r.viz.wave.buffer]);
  } catch (err) { postMessage({ error: String(err && err.message || err) }); }
};
