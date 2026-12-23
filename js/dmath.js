// Rechenfunktionen, die in jedem Browser bitgenau gleich rechnen.
// Math.sin, Math.log und Co. dürfen laut Standard je nach Browser in der letzten Stelle
// abweichen. Die Musikanalyse benutzt deshalb nur + - * / sqrt und diese Funktionen hier,
// damit dieselbe Datei überall dieselbe Strecke ergibt.

export const PI = 3.141592653589793;
const TAU = 6.283185307179586;

export function dsin(x) {
  let k = Math.floor(x / TAU + 0.5);
  x -= k * TAU;
  let s = 1;
  if (x > PI / 2) { x = PI - x; } else if (x < -PI / 2) { x = -PI - x; }
  const y = x * x;
  // Taylorreihe bis x^17, Fehler unter 1e-13 auf [-pi/2, pi/2]
  return s * x * (1 + y * (-1 / 6 + y * (1 / 120 + y * (-1 / 5040 + y * (1 / 362880 + y * (-1 / 39916800 +
    y * (1 / 6227020800 + y * (-1 / 1307674368000 + y / 355687428096000))))))));
}
export const dcos = x => dsin(x + PI / 2);

const fbuf = new Float64Array(1), ibuf = new Uint32Array(fbuf.buffer);
const LE = (() => { fbuf[0] = 1; return ibuf[1] === 0x3ff00000; })();
const HI = LE ? 1 : 0;
const SQRT2 = 1.4142135623730951, LN2 = 0.6931471805599453;

export function dlog2(x) {
  if (!(x > 0)) return -1074;
  fbuf[0] = x;
  let e = ((ibuf[HI] >>> 20) & 0x7ff);
  if (e === 0) return -1022;
  e -= 1023;
  ibuf[HI] = (ibuf[HI] & 0x000fffff) | 0x3ff00000;
  let m = fbuf[0];
  if (m > SQRT2) { m *= 0.5; e += 1; }
  const z = (m - 1) / (m + 1), y = z * z;
  const ln = 2 * z * (1 + y * (1 / 3 + y * (1 / 5 + y * (1 / 7 + y * (1 / 9 + y * (1 / 11 + y * (1 / 13 + y / 15)))))));
  return e + ln / LN2;
}

export function dexp2(x) {
  const n = Math.floor(x + 0.5), f = (x - n) * LN2;
  let t = 1, s = 1;
  for (let i = 1; i < 14; i++) { t *= f / i; s += t; }
  let p = 1, b = n < 0 ? 0.5 : 2, k = Math.abs(n);
  while (k > 0) { if (k & 1) p *= b; b *= b; k >>= 1; }
  return s * p;
}

// Komplexe Radix-2-FFT mit vorberechneten Tabellen
export function makeFFT(n) {
  const cos = new Float64Array(n / 2), sin = new Float64Array(n / 2);
  for (let i = 0; i < n / 2; i++) { cos[i] = dcos(TAU * i / n); sin[i] = -dsin(TAU * i / n); }
  const rev = new Uint32Array(n);
  let bits = 0; while ((1 << bits) < n) bits++;
  for (let i = 0; i < n; i++) { let r = 0; for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b); rev[i] = r; }
  return function fft(re, im) {
    for (let i = 0; i < n; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1, step = n / size;
      for (let i = 0; i < n; i += size) {
        for (let j = 0, k = 0; j < half; j++, k += step) {
          const a = i + j, b = a + half, c = cos[k], s = sin[k];
          const xr = re[b] * c - im[b] * s, xi = re[b] * s + im[b] * c;
          re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
        }
      }
    }
  };
}

export function hann(n) {
  const w = new Float64Array(n);
  for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * dcos(TAU * i / n);
  return w;
}

// Kleiner Zufallsgenerator mit festem Startwert (mulberry32)
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 53-Bit-Hash (cyrb53) über Bytes
export function hashBytes(bytes, seed = 0) {
  let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < bytes.length; i++) {
    const c = bytes[i];
    h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}

export const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
export const smoother = t => { t = clamp(t, 0, 1); return t * t * t * (t * (t * 6 - 15) + 10); };

export function b64enc(bytes) {
  let s = ''; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
  return btoa(s);
}
export function b64dec(str) {
  const s = atob(str), out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
