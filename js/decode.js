// Tondatei zu Samples. MP3, FLAC und WAV werden mit eigenen Decodern gelesen, damit überall
// exakt dieselben Samples herauskommen. Alles andere (M4A, OGG ...) übernimmt der Browser.

export function sniff(u8) {
  const s = (o, n) => String.fromCharCode(...u8.subarray(o, o + n));
  if (s(0, 4) === 'RIFF' && s(8, 4) === 'WAVE') return 'wav';
  if (s(0, 4) === 'fLaC') return 'flac';
  if (s(0, 4) === 'OggS') return 'ogg';
  if (s(4, 4) === 'ftyp') return 'm4a';
  if (s(0, 3) === 'ID3') {
    const n = 10 + ((u8[6] & 127) << 21 | (u8[7] & 127) << 14 | (u8[8] & 127) << 7 | (u8[9] & 127));
    if (s(n, 4) === 'fLaC') return 'flac';
    return 'mp3';
  }
  if (u8[0] === 0xff && (u8[1] & 0xe0) === 0xe0) return (u8[1] & 0x06) === 0 ? 'aac' : 'mp3';
  return 'andere';
}

export function decodeWav(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength); let p = 12, fmt = null;
  while (p + 8 <= dv.byteLength) {
    const id = dv.getUint32(p, false), size = dv.getUint32(p + 4, true), o = p + 8;
    if (id === 0x666d7420) { fmt = { tag: dv.getUint16(o, true), ch: dv.getUint16(o + 2, true), sr: dv.getUint32(o + 4, true), bits: dv.getUint16(o + 14, true) }; if (fmt.tag === 0xfffe && size >= 26) fmt.tag = dv.getUint16(o + 24, true); }
    if (id === 0x64617461 && fmt) {
      const by = fmt.bits >> 3, n = Math.floor(Math.min(size, dv.byteLength - o) / by / fmt.ch), out = [];
      const rd = fmt.tag === 3 ? (by === 8 ? q => dv.getFloat64(q, true) : q => dv.getFloat32(q, true)) : by === 1 ? q => (dv.getUint8(q) - 128) / 128 : by === 2 ? q => dv.getInt16(q, true) / 32768 : by === 3 ? q => ((dv.getInt8(q + 2) << 16) | dv.getUint16(q, true)) / 8388608 : q => dv.getInt32(q, true) / 2147483648;
      for (let c = 0; c < Math.min(2, fmt.ch); c++) { const a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = rd(o + (i * fmt.ch + c) * by); out.push(a); }
      return { channels: out, sampleRate: fmt.sr };
    }
    p = o + size + (size & 1);
  }
  throw new Error('WAV ohne Tondaten');
}

// lib: { MPEGDecoder, FLACDecoder }, vom Aufrufer geladen
export async function decodeExact(u8, kind, lib) {
  if (kind === 'wav') return decodeWav(u8);
  const D = kind === 'mp3' ? lib.MPEGDecoder : kind === 'flac' ? lib.FLACDecoder : null;
  if (!D) return null;
  const d = new D(); await d.ready;
  let r = kind === 'mp3' ? d.decode(u8) : await d.decodeFile(u8);
  if (!(r.samplesDecoded > r.sampleRate)) { d.free(); throw new Error('Datei enthält keinen lesbaren Ton'); }
  const channels = r.channelData.slice(0, 2).map(c => c.length === r.samplesDecoded ? c : c.slice(0, r.samplesDecoded));
  d.free();
  return { channels, sampleRate: r.sampleRate };
}

// Titel und Interpret aus dem ID3-Kopf einer MP3
export function readTags(u8) {
  const out = {}; if (!(u8[0] === 0x49 && u8[1] === 0x44 && u8[2] === 0x33)) return out;
  const ver = u8[3], ss = o => (u8[o] & 127) << 21 | (u8[o + 1] & 127) << 14 | (u8[o + 2] & 127) << 7 | (u8[o + 3] & 127), be = o => (u8[o] << 24 | u8[o + 1] << 16 | u8[o + 2] << 8 | u8[o + 3]) >>> 0;
  const end = Math.min(u8.length, 10 + ss(6)); let p = 10; const map = ver === 2 ? { TT2: 'title', TP1: 'artist' } : { TIT2: 'title', TPE1: 'artist' }, idn = ver === 2 ? 3 : 4, hd = ver === 2 ? 6 : 10;
  while (p + hd < end) {
    const id = String.fromCharCode(...u8.subarray(p, p + idn)); if (!/^[A-Z0-9]+$/.test(id)) break;
    const size = ver === 2 ? (u8[p + 3] << 16 | u8[p + 4] << 8 | u8[p + 5]) : ver === 4 ? ss(p + 4) : be(p + 4);
    if (map[id] && size > 1 && size < 2000) {
      const enc = u8[p + hd], b = u8.subarray(p + hd + 1, p + hd + size);
      try { out[map[id]] = new TextDecoder(enc === 1 && b[0] === 0xfe && b[1] === 0xff ? 'utf-16be' : ['windows-1252', 'utf-16', 'utf-16be', 'utf-8'][enc] || 'utf-8').decode(b).split('\0')[0].trim().slice(0, 120); } catch { /* Kopf unlesbar */ }
    }
    p += hd + size;
  }
  return out;
}
