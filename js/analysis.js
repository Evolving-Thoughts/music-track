// Aus Tönen werden Zahlen: Takt, Energie, Tonhöhe, Bass, Abschnitte und Drops.
// Alles rechnet mit dmath.js, damit jeder Browser dasselbe Ergebnis liefert.
// Das Ergebnis ("Bauplan") besteht nur aus ganzen Zahlen und ist wenige Kilobyte groß.
import { PI, dsin, dcos, dlog2, dexp2, makeFFT, hann, hashBytes, clamp, b64enc, b64dec } from './dmath.js?v=16216232';

export const ANALYSIS_VERSION = 2;
const HOP = 256, WIN = 1024;          // bei rund 22 kHz: 11,6 ms Raster
const BANDS = 24;
const MEL_LO = 50, MEL_N = 37;        // Melodie von D3 bis D6

// ---------- Hilfen ----------
function quantile(arr, q) {
  const a = Float64Array.from(arr).sort();
  if (!a.length) return 0;
  return a[clamp(Math.floor(q * (a.length - 1) + 0.5), 0, a.length - 1)];
}
function boxSmooth(x, r) {
  const n = x.length, out = new Float64Array(n), c = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) c[i + 1] = c[i] + x[i];
  for (let i = 0; i < n; i++) { const a = Math.max(0, i - r), b = Math.min(n, i + r + 1); out[i] = (c[b] - c[a]) / (b - a); }
  return out;
}
const q255 = v => clamp(Math.floor(v * 255 + 0.5), 0, 255);

// Stereo zu Mono, dann auf rund 22 kHz heruntersetzen (Tiefpass plus Auslassen)
export function prepare(channels, sr) {
  const n = channels[0].length, C = channels.length;
  const f = Math.max(1, Math.floor(sr / 22050 + 0.25));
  const m = Math.floor(n / f), out = new Float64Array(m);
  const taps = f === 1 ? 1 : 16 * f + 1, half = (taps - 1) / 2, h = new Float64Array(taps);
  let sum = 0;
  for (let i = 0; i < taps; i++) {
    const x = i - half, fc = 0.46 / f;
    h[i] = (x === 0 ? 2 * fc : dsin(2 * PI * fc * x) / (PI * x)) * (taps === 1 ? 1 : 0.5 + 0.5 * dcos(PI * x / (half + 1)));
    sum += h[i];
  }
  for (let i = 0; i < taps; i++) h[i] /= sum;
  const L = channels[0], R = C > 1 ? channels[1] : L;
  let e = 0;
  for (let i = 0; i < m; i++) {
    let s = 0; const c = i * f;
    for (let k = 0; k < taps; k++) { const j = c + k - half; if (j >= 0 && j < n) s += h[k] * (L[j] + R[j]) * 0.5; }
    if (!(s < 4 && s > -4)) s = 0;
    out[i] = s; e += s * s;
  }
  // Lautheit angleichen, damit die Aufnahmelautstärke egal ist
  const rms = Math.sqrt(e / Math.max(1, m)), g = rms > 1e-7 ? 0.1 / rms : 0;
  for (let i = 0; i < m; i++) out[i] *= g;
  return { x: out, sr: sr / f };
}

// ---------- Hauptfunktion ----------
export function analyze(channels, sampleRate, progress = () => {}) {
  const { x, sr } = prepare(channels, sampleRate);
  progress(0.12);
  const fps = sr / HOP, T = Math.max(8, Math.floor((x.length - WIN) / HOP));
  const fft = makeFFT(WIN), win = hann(WIN);

  // 1) Spektrum in 24 Bändern
  const edges = [];
  for (let b = 0; b <= BANDS; b++) edges.push(clamp(Math.floor(38 * dexp2(b / BANDS * 8.05) / (sr / WIN) + 0.5), 1, WIN / 2 - 1));
  for (let b = 1; b <= BANDS; b++) if (edges[b] <= edges[b - 1]) edges[b] = edges[b - 1] + 1;
  const spec = new Float32Array(T * BANDS), loud = new Float64Array(T);
  const re = new Float64Array(WIN), im = new Float64Array(WIN), p1 = new Float64Array(WIN / 2), p2 = new Float64Array(WIN / 2);
  const put = (t, p) => {
    let tot = 0;
    for (let b = 0; b < BANDS; b++) {
      let s = 0; for (let k = edges[b]; k < edges[b + 1] && k < WIN / 2; k++) s += p[k];
      tot += s;
      spec[t * BANDS + b] = dlog2(1 + 40 * s / (edges[b + 1] - edges[b]));
    }
    loud[t] = tot;
  };
  for (let t = 0; t < T; t += 2) {
    const o1 = t * HOP, o2 = Math.min(t + 1, T - 1) * HOP;
    for (let i = 0; i < WIN; i++) { re[i] = x[o1 + i] * win[i]; im[i] = x[o2 + i] * win[i]; }
    fft(re, im);
    for (let k = 1; k < WIN / 2; k++) {
      const n = WIN - k, ar = re[k] + re[n], ai = im[k] - im[n], br = im[k] + im[n], bi = re[n] - re[k];
      p1[k] = (ar * ar + ai * ai) * 0.25; p2[k] = (br * br + bi * bi) * 0.25;
    }
    put(t, p1); if (t + 1 < T) put(t + 1, p2);
  }
  progress(0.4);

  // 2) Anschläge (Spectral Flux) in Bass, Mitten, Höhen
  const LOWB = 7, MIDB = 15;
  const on = new Float64Array(T), onLow = new Float64Array(T), onSn = new Float64Array(T);
  for (let t = 2; t < T; t++) {
    let lo = 0, mi = 0, hi = 0;
    for (let b = 0; b < BANDS; b++) {
      const c = spec[t * BANDS + b], q = (t - 2) * BANDS + b;
      let m = spec[q]; if (b > 0 && spec[q - 1] > m) m = spec[q - 1]; if (b < BANDS - 1 && spec[q + 1] > m) m = spec[q + 1];
      const d = c - m; if (d > 0) { if (b < LOWB) lo += d; else if (b < MIDB) mi += d; else hi += d; }
    }
    on[t] = lo * 1.4 + mi + hi * 0.8; onLow[t] = lo; onSn[t] = Math.sqrt(mi * hi);          // Snare und Klatschen treffen Mitten und Höhen zugleich
  }
  const mean = boxSmooth(on, Math.floor(fps * 0.6)), env = new Float64Array(T);
  let va = 0; for (let t = 0; t < T; t++) { const d = on[t] - mean[t]; env[t] = d > 0 ? d : 0; va += env[t] * env[t]; }
  const sd = Math.sqrt(va / T) || 1; for (let t = 0; t < T; t++) env[t] /= sd;
  const envS = new Float64Array(T);
  for (let t = 0; t < T; t++) envS[t] = 0.5 * env[t] + 0.25 * ((env[t - 1] || 0) + (env[t + 1] || 0));

  // 3) Tempo aus der Autokorrelation
  const lagMin = Math.floor(fps * 60 / 210), lagMax = Math.ceil(fps * 60 / 45);
  const ac = new Float64Array(lagMax * 8 + 4);
  for (let l = 1; l < ac.length; l++) { let s = 0; for (let t = l; t < T; t++) s += envS[t] * envS[t - l]; ac[l] = s / Math.max(1, T - l * 0.5); }
  const near = l => { const i = Math.floor(l + 0.5); return Math.max(ac[i - 1] || 0, ac[i] || 0, ac[i + 1] || 0); };
  // Viertelschritte, damit auch das Achtfache der Periode noch genau trifft
  let best = 0, period = fps * 0.5;
  for (let q = lagMin * 4; q <= lagMax * 4; q++) {
    const l = q / 4, oct = dlog2(l / (fps * 60 / 122)), w = dexp2(-0.72 * (oct / 0.85) * (oct / 0.85));
    const sc = (0.7 * near(l) + 0.7 * near(2 * l) + 0.9 * near(4 * l) + 0.5 * near(8 * l)) * w;
    if (sc > best) { best = sc; period = l; }
  }
  { // Feinabstimmung über das Vierfache der Periode
    const c = Math.floor(period * 4 + 0.5); let bv = -1, bl = c;
    for (let l = c - 3; l <= c + 3; l++) if (ac[l] > bv) { bv = ac[l]; bl = l; }
    const a = ac[bl - 1], b = ac[bl], c2 = ac[bl + 1] || 0, den = a - 2 * b + c2;
    period = (bl + (den < 0 ? clamp(0.5 * (a - c2) / den, -0.5, 0.5) : 0)) / 4;
  }
  const minP = fps * 60 / 172, maxP = fps * 60 / 80;
  while (period < minP) period *= 2;
  while (period > maxP) period /= 2;

  // 4) Beats per dynamischer Programmierung (nach Ellis)
  const D = new Float64Array(T), P = new Int32Array(T).fill(-1);
  const pMin = Math.floor(period * 0.55), pMax = Math.ceil(period * 1.9), pen = new Float64Array(pMax + 1);
  for (let l = pMin; l <= pMax; l++) { const o = dlog2(l / period); pen[l] = -260 * o * o; }
  for (let t = 0; t < T; t++) {
    let bv = 0, bi = -1;
    for (let l = pMin; l <= pMax && l <= t; l++) { const v = D[t - l] + pen[l]; if (v > bv) { bv = v; bi = t - l; } }
    D[t] = envS[t] + bv; P[t] = bi;
  }
  let end = T - 1, bv = -1;
  for (let t = Math.max(0, T - Math.ceil(period * 2)); t < T; t++) if (D[t] > bv) { bv = D[t]; end = t; }
  let raw = []; for (let t = end; t >= 0; t = P[t]) raw.push(t);
  raw.reverse();
  // glätten: jeder Beat liegt auf der Geraden durch seine Nachbarn
  const bt = raw.map((_, i) => {
    let sx = 0, sy = 0, sxx = 0, sxy = 0, n = 0;
    for (let k = Math.max(0, i - 5); k <= Math.min(raw.length - 1, i + 5); k++) { const d = k - i; sx += d; sy += raw[k]; sxx += d * d; sxy += d * raw[k]; n++; }
    const den = n * sxx - sx * sx; if (den === 0) return raw[i];
    const s = (n * sxy - sx * sy) / den; return (sy - s * sx) / n;
  });
  const toMs = f => (f * HOP + WIN / 2) / sr * 1000;
  // Raster bis an Anfang und Ende verlängern
  const durMs = x.length / sr * 1000;
  let beats = bt.map(toMs); const pMs = period * HOP / sr * 1000;
  if (beats.length < 4) { beats = []; for (let t = 0; t < durMs; t += pMs) beats.push(t); }
  while (beats[0] - pMs > 0) beats.unshift(beats[0] - pMs);
  while (beats[beats.length - 1] + pMs < durMs) beats.push(beats[beats.length - 1] + pMs);
  beats = beats.map(b => Math.max(0, Math.floor(b - 7 + 0.5)));      // der Anschlag wird im Raster rund 7 ms zu spät erkannt
  const nb = beats.length;
  // Achtel gerade oder triolisch? Danach richtet sich das Raster der Noten
  const lenOf = i => (i + 1 < nb ? beats[i + 1] : beats[i] + pMs) - beats[i], frac = q => { let s = 0; for (let i = 0; i < nb; i++) { const f = clamp(Math.floor(((beats[i] + q * lenOf(i) + 7) / 1000 * sr - WIN / 2) / HOP + 0.5), 1, T - 2); s += Math.max(env[f - 1], env[f], env[f + 1]); } return s / nb; };
  const sub = pMs > 330 && frac(2 / 3) > 1.35 * Math.max(frac(1 / 2), frac(3 / 4)) ? 3 : 4;
  progress(0.6);

  // 5) Töne: Melodie und Harmonie aus einem feinen Spektrum
  const W2 = 4096, H2 = 1024, T2 = Math.max(2, Math.floor((x.length - W2) / H2)), fft2 = makeFFT(W2), win2 = hann(W2);
  const r2 = new Float64Array(W2), i2 = new Float64Array(W2), mg = new Float64Array(W2 / 2);
  const sal = new Float32Array(T2 * MEL_N), chr = new Float32Array(T2 * 12);
  const semi = []; for (let m = 0; m < 88; m++) semi.push(440 * dexp2((m + 21 - 69) / 12) / (sr / W2));
  const pick = bin => { const k = Math.floor(bin + 0.5); if (k < 2 || k >= W2 / 2 - 2) return 0; return Math.max(mg[k - 1], mg[k], mg[k + 1]); };
  const tones = t => {
    for (let m = 0; m < MEL_N; m++) {
      const f = semi[m + MEL_LO - 21];
      sal[t * MEL_N + m] = pick(f) + 0.7 * pick(2 * f) + 0.45 * pick(3 * f) + 0.3 * pick(4 * f);
    }
    for (let m = 12; m < 72; m++) chr[t * 12 + (m + 21) % 12] += pick(semi[m]);
  };
  for (let t = 0; t < T2; t += 2) {
    const o1 = t * H2, o2 = Math.min(t + 1, T2 - 1) * H2;
    for (let i = 0; i < W2; i++) { r2[i] = x[o1 + i] * win2[i]; i2[i] = x[o2 + i] * win2[i]; }
    fft2(r2, i2);
    for (let pass = 0; pass < 2; pass++) {
      if (t + pass >= T2) break;
      for (let k = 1; k < W2 / 2; k++) {
        const n = W2 - k; let a, b;
        if (pass === 0) { a = r2[k] + r2[n]; b = i2[k] - i2[n]; } else { a = i2[k] + i2[n]; b = r2[n] - r2[k]; }
        mg[k] = Math.sqrt(Math.sqrt(a * a + b * b));       // gestaucht, damit leise Töne mitzählen
      }
      tones(t + pass);
    }
  }
  progress(0.8);

  // 6) Alles auf Beats zusammenfassen
  const msToF = ms => clamp(Math.floor((ms / 1000 * sr - WIN / 2) / HOP + 0.5), 0, T - 1);
  const msToF2 = ms => clamp(Math.floor((ms / 1000 * sr - W2 / 2) / H2 + 0.5), 0, T2 - 1);
  const bspec = new Float64Array(nb * BANDS), bl = new Float64Array(nb), bass = new Float64Array(nb), hiE = new Float64Array(nb);
  const bright = new Float64Array(nb), dens = new Float64Array(nb), hits = new Float64Array(nb * 4), kik = new Float64Array(nb * 4), snr = new Float64Array(nb * 4), low = new Float64Array(nb), bchr = new Float64Array(nb * 12);
  for (let i = 0; i < nb; i++) {
    const a = msToF(beats[i]), b = Math.max(a + 1, msToF(i + 1 < nb ? beats[i + 1] : beats[i] + pMs));
    let s = 0, n = b - a;
    for (let t = a; t < b; t++) { for (let k = 0; k < BANDS; k++) bspec[i * BANDS + k] += spec[Math.min(t, T - 1) * BANDS + k] / n; s += loud[Math.min(t, T - 1)] / n; dens[i] += env[Math.min(t, T - 1)] / n; }
    bl[i] = dlog2(1 + s * 0.02);
    let lo = 0, hi = 0, num = 0, den = 0;
    for (let k = 0; k < BANDS; k++) { const v = bspec[i * BANDS + k]; if (k < LOWB) lo += v / LOWB; if (k >= MIDB) hi += v / (BANDS - MIDB); num += v * k; den += v; }
    bass[i] = lo; hiE[i] = hi; bright[i] = den > 0.5 ? num / den : 8;
    for (let q = 0; q < 4; q++) {
      if (q >= sub) break; const c = beats[i] + 7 + (q / sub) * lenOf(i), f = msToF(c); let m = 0;
      for (let t = Math.max(0, f - 3); t <= Math.min(T - 1, f + 3); t++) if (env[t] > m) m = env[t];
      hits[i * 4 + q] = m; for (let t = Math.max(0, f - 3); t <= Math.min(T - 1, f + 3); t++) { if (onLow[t] > kik[i * 4 + q]) kik[i * 4 + q] = onLow[t]; if (onSn[t] > snr[i * 4 + q]) snr[i * 4 + q] = onSn[t]; } if (q === 0) { let l = 0; for (let t = Math.max(0, f - 3); t <= Math.min(T - 1, f + 3); t++) if (onLow[t] > l) l = onLow[t]; low[i] = l; }
    }
    const c1 = msToF2(beats[i]), c2 = Math.max(c1 + 1, msToF2(i + 1 < nb ? beats[i + 1] : beats[i] + pMs)); let cs = 0;
    for (let t = c1; t < c2; t++) for (let k = 0; k < 12; k++) { const v = chr[Math.min(t, T2 - 1) * 12 + k]; bchr[i * 12 + k] += v; }
    let mn = 1e9; for (let k = 0; k < 12; k++) mn = Math.min(mn, bchr[i * 12 + k]);
    for (let k = 0; k < 12; k++) { bchr[i * 12 + k] -= mn; cs += bchr[i * 12 + k] * bchr[i * 12 + k]; }
    cs = Math.sqrt(cs) || 1; for (let k = 0; k < 12; k++) bchr[i * 12 + k] /= cs;
  }

  // Melodie als ruhigster Weg durch die lautesten Töne, zwei Werte je Beat
  const nh = nb * 2, em = new Float64Array(nh * MEL_N);
  for (let h = 0; h < nh; h++) {
    const i = h >> 1, nx = i + 1 < nb ? beats[i + 1] : beats[i] + pMs, c = beats[i] + (h & 1 ? 0.75 : 0.25) * (nx - beats[i]), f = msToF2(c);
    let mx = 1e-9, mn = 1e9;
    for (let m = 0; m < MEL_N; m++) { const v = sal[f * MEL_N + m]; if (v > mx) mx = v; if (v < mn) mn = v; }
    for (let m = 0; m < MEL_N; m++) em[h * MEL_N + m] = (sal[f * MEL_N + m] - mn) / (mx - mn + 1e-9);
  }
  const V = new Float64Array(nh * MEL_N), B = new Int8Array(nh * MEL_N);
  for (let m = 0; m < MEL_N; m++) V[m] = em[m];
  for (let h = 1; h < nh; h++) for (let m = 0; m < MEL_N; m++) {
    let v = -1e9, bi = m;
    for (let k = Math.max(0, m - 9); k <= Math.min(MEL_N - 1, m + 9); k++) { const c = V[(h - 1) * MEL_N + k] - 0.05 * Math.abs(k - m); if (c > v) { v = c; bi = k; } }
    V[h * MEL_N + m] = v + em[h * MEL_N + m]; B[h * MEL_N + m] = bi;
  }
  const mel = new Uint8Array(nh);      // untere 6 Bit: Ton, obere 2 Bit: wie deutlich er zu hören ist
  { let m = 0; for (let k = 1; k < MEL_N; k++) if (V[(nh - 1) * MEL_N + k] > V[(nh - 1) * MEL_N + m]) m = k; for (let h = nh - 1; h >= 0; h--) { mel[h] = m; m = B[h * MEL_N + m]; } }
  { const cl = new Float64Array(nh); for (let h = 0; h < nh; h++) { let s = 0; for (let k = 0; k < MEL_N; k++) s += em[h * MEL_N + k]; const f = msToF(beats[h >> 1] + (h & 1 ? 0.75 : 0.25) * lenOf(h >> 1)); cl[h] = em[h * MEL_N + mel[h]] - s / MEL_N; if (loud[f] < 0.02) cl[h] = 0; } const a = quantile(cl, 0.2), b = quantile(cl, 0.85); for (let h = 0; h < nh; h++) mel[h] |= clamp(Math.floor((cl[h] - a) / Math.max(0.05, b - a) * 3 + 0.8), cl[h] > 0.2 ? 1 : 0, 3) << 6; }

  // 7) Dreier- oder Vierertakt, und wo die Eins liegt
  const chg = new Float64Array(nb);
  for (let i = 1; i < nb; i++) {
    let dot = 0; for (let k = 0; k < 12; k++) dot += bchr[i * 12 + k] * bchr[(i - 1) * 12 + k];
    let d = 0; for (let k = 0; k < BANDS; k++) d += Math.abs(bspec[i * BANDS + k] - bspec[(i - 1) * BANDS + k]);
    chg[i] = (1 - dot) * 3 + d / BANDS * 0.35;
  }
  const lowN = quantile(low, 0.9) || 1, acc = new Float64Array(nb);
  for (let i = 0; i < nb; i++) acc[i] = chg[i] + 0.8 * Math.min(1.5, low[i] / lowN) + 0.12 * Math.min(6, hits[i * 4]);
  const cyc = m => { let bestS = -1, bp = 0; for (let k = 0; k < m; k++) { let s = 0, n = 0; for (let i = k; i < nb; i += m) { s += acc[i]; n++; } s /= n || 1; if (s > bestS) { bestS = s; bp = k; } } let tot = 0; for (let i = 0; i < nb; i++) tot += acc[i]; return [bestS / (tot / nb), bp]; };
  const c3 = cyc(3), c4 = cyc(4);
  const meter = c3[0] > c4[0] * 1.09 ? 3 : 4, phase = meter === 3 ? c3[1] : c4[1];

  // 8) Abschnitte: Wo klingt das Lied plötzlich anders?
  const nBars = Math.max(1, Math.floor((nb - phase) / meter)), FD = BANDS + 12, bar = new Float64Array(nBars * FD);
  const sdB = new Float64Array(BANDS), mB = new Float64Array(BANDS);
  for (let k = 0; k < BANDS; k++) { let s = 0, s2 = 0; for (let i = 0; i < nb; i++) { const v = bspec[i * BANDS + k]; s += v; s2 += v * v; } mB[k] = s / nb; sdB[k] = Math.sqrt(Math.max(0.05, s2 / nb - mB[k] * mB[k])); }
  for (let j = 0; j < nBars; j++) for (let q = 0; q < meter; q++) {
    const i = phase + j * meter + q;
    for (let k = 0; k < BANDS; k++) bar[j * FD + k] += (bspec[i * BANDS + k] - mB[k]) / sdB[k] / meter;
    for (let k = 0; k < 12; k++) bar[j * FD + BANDS + k] += bchr[i * 12 + k] * 1.1 / meter;
  }
  const dist = (a, b) => { let s = 0; for (let k = 0; k < FD; k++) { const d = bar[a * FD + k] - bar[b * FD + k]; s += d * d; } return Math.sqrt(s / FD); };
  const nov = new Float64Array(nBars + 1);
  for (let j = 1; j < nBars; j++) {
    let inA = 0, inB = 0, cr = 0, n1 = 0, n2 = 0, n3 = 0;
    for (let a = 1; a <= 4; a++) for (let b = 1; b <= 4; b++) {
      if (j - a >= 0 && j - b >= 0 && a !== b) { inA += dist(j - a, j - b); n1++; }
      if (j + a - 1 < nBars && j + b - 1 < nBars && a !== b) { inB += dist(j + a - 1, j + b - 1); n2++; }
      if (j - a >= 0 && j + b - 1 < nBars) { cr += dist(j - a, j + b - 1); n3++; }
    }
    nov[j] = n3 ? Math.max(0, cr / n3 - 0.5 * ((n1 ? inA / n1 : 0) + (n2 ? inB / n2 : 0))) : 0;
  }
  const nvN = quantile(nov, 0.95) || 1;
  // beste Zerlegung: Grenzen an starken Wechseln, bevorzugt nach 4, 8 oder 16 Takten
  const cost = L => L < 2 ? 9 : L === 8 ? 0 : L === 16 ? 0.12 : L === 4 ? 0.34 : L === 12 ? 0.25 : L % 4 === 0 ? 0.3 : L % 2 === 0 ? 0.55 : 0.8;
  const DP = new Float64Array(nBars + 1).fill(-1e9), BK = new Int32Array(nBars + 1); DP[0] = 0;
  for (let j = 1; j <= nBars; j++) for (let L = 1; L <= Math.min(20, j); L++) {
    const v = DP[j - L] + (j < nBars ? Math.min(1.4, nov[j] / nvN) - 0.42 : 0) - cost(L) * (j === nBars ? 0.3 : 1);
    if (v > DP[j]) { DP[j] = v; BK[j] = j - L; }
  }
  const cuts = []; for (let j = nBars; j > 0; j = BK[j]) cuts.push(j); cuts.push(0); cuts.reverse();

  // 9) Energie und Kennwerte je Beat, auf 0..255
  const sL = boxSmooth(bl, 2), sB = boxSmooth(bass, 2), sD = boxSmooth(dens, 2), sH = boxSmooth(hiE, 2);
  const norm = (a, lo, hi) => { const l = quantile(a, lo), h = quantile(a, hi), r = Math.max(h - l, 0.12 * Math.abs(h) + 1e-6); return i => clamp((a[i] - l) / r, 0, 1); };
  const nL = norm(sL, 0.06, 0.95), nB = norm(sB, 0.06, 0.95), nD = norm(sD, 0.06, 0.95), nH = norm(sH, 0.06, 0.95);
  // Wie viel passiert im Lied überhaupt? Ein ruhiges Lied soll auch ruhig fahren.
  const drive = clamp((quantile(dens, 0.6) - 0.12) / 0.33, 0, 1) * 0.6 + clamp((dlog2(120 / (60000 / pMs)) * -1 + 0.6) / 1.2, 0, 1) * 0.4;
  const energy = new Uint8Array(nb), bas = new Uint8Array(nb), tilt = new Uint8Array(nb), rhythm = new Uint8Array(nb);
  const sBr = boxSmooth(bright, 1), nBr = norm(sBr, 0.05, 0.95);
  for (let i = 0; i < nb; i++) {
    const rel = 0.42 * nL(i) + 0.26 * nB(i) + 0.2 * nD(i) + 0.12 * nH(i);
    energy[i] = q255(rel * (0.62 + 0.38 * drive)); bas[i] = q255(nB(i)); tilt[i] = q255(nBr(i)); rhythm[i] = q255(nD(i));
  }
  const hN = quantile(hits, 0.93) || 1, hit = new Uint8Array(nb * 2);
  for (let i = 0; i < nb; i++) { const v = q => clamp(Math.floor(hits[i * 4 + q] / hN * 15 + 0.5), 0, 15); hit[i * 2] = v(0) * 16 + v(1); hit[i * 2 + 1] = v(2) * 16 + v(3); }

  const kN = quantile(kik, 0.94) || 1, sN = quantile(snr, 0.95) || 1, drum = new Uint8Array(nb * 4);
  for (let i = 0; i < nb * 4; i++) drum[i] = clamp(Math.floor(kik[i] / kN * 13 + 0.5), 0, 15) << 4 | clamp(Math.floor(snr[i] / sN * 13 + 0.5), 0, 15);

  // 10) Abschnitte beschriften: gleicher Klang = gleicher Buchstabe
  const secs = [], reps = [];
  for (let s = 0; s + 1 < cuts.length; s++) {
    const a = cuts[s], b = cuts[s + 1], v = new Float64Array(FD); let e = 0;
    for (let j = a; j < b; j++) { for (let k = 0; k < FD; k++) v[k] += bar[j * FD + k] / (b - a); for (let q = 0; q < meter; q++) e += energy[phase + j * meter + q] / meter / (b - a); }
    let lab = -1, bd = 0.42; reps.forEach((r, i) => { let d = 0; for (let k = 0; k < FD; k++) { const q = r[k] - v[k]; d += q * q; } d = Math.sqrt(d / FD); if (d < bd) { bd = d; lab = i; } });
    if (lab < 0) { lab = reps.length; reps.push(v); }
    secs.push({ bar: a, len: b - a, e: Math.floor(e + 0.5), label: Math.min(lab, 25), drop: 0 });
  }
  // Drop: Energie und Bass springen an einer Grenze nach oben
  for (let s = 1; s < secs.length; s++) {
    const i = phase + secs[s].bar * meter; let up = 0, bu = 0, pre = 0;
    for (let q = 0; q < 2 * meter; q++) { if (i + q < nb) { up += energy[i + q]; bu += bas[i + q]; } if (i - 1 - q >= 0) { up -= energy[i - 1 - q]; bu -= bas[i - 1 - q]; pre++; } }
    const d = (up * 0.6 + bu * 0.4) / (2 * meter);
    secs[s].drop = clamp(Math.floor((d - 14) * 3), 0, 255);
  }

  // 11) Tonart für die Farben
  const maj = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88], min = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
  const tot = new Float64Array(12); for (let i = 0; i < nb; i++) for (let k = 0; k < 12; k++) tot[k] += bchr[i * 12 + k];
  let key = 0, mode = 1, ks = -1e9;
  for (let r = 0; r < 12; r++) for (let m = 0; m < 2; m++) { const p = m ? maj : min; let mp = 0, mt = 0; for (let k = 0; k < 12; k++) { mp += p[k] / 12; mt += tot[k] / 12; } let a = 0, b = 0, c = 0; for (let k = 0; k < 12; k++) { const u = p[k] - mp, w = tot[(k + r) % 12] - mt; a += u * w; b += u * u; c += w * w; } const s = a / (Math.sqrt(b * c) || 1); if (s > ks) { ks = s; key = r; mode = m; } }
  // Harmonie je Takt: stärkster Ton, bestimmt links oder rechts
  const root = new Uint8Array(nBars);
  for (let j = 0; j < nBars; j++) { let m = 0; const s = new Float64Array(12); for (let q = 0; q < meter; q++) for (let k = 0; k < 12; k++) s[k] += bchr[(phase + j * meter + q) * 12 + k]; for (let k = 0; k < 12; k++) if (s[k] > s[m]) m = k; root[j] = m; }

  // Anfang und Ende ohne Stille
  let first = 0, last = nb - 1; const mid = quantile(sL, 0.5), thr = mid > 1 ? mid * 0.18 : quantile(sL, 0.9) * 0.15;      // mehr als die Hälfte Stille: an den lauten Stellen messen
  while (first < nb - 8 && sL[first] < thr) first++;
  while (last > 8 && sL[last] < thr) last--;
  progress(0.95);

  const bp = {
    v: ANALYSIS_VERSION, dur: Math.floor(durMs + 0.5), bpm: Math.floor(600 * 1000 * 60 / pMs / 60 + 0.5) / 10 * 1, meter, phase, key, mode,
    drive: q255(drive), first, last, sub,
    beats: packBeats(beats), energy: b64enc(energy), bass: b64enc(bas), tilt: b64enc(tilt), rhythm: b64enc(rhythm), mel: b64enc(mel), hit: b64enc(hit), drum: b64enc(drum), root: b64enc(root),
    secs: secs.map(s => [s.bar, s.len, s.e, s.label, s.drop]),
  };
  bp.bpm = Math.floor(60000 / pMs * 10 + 0.5) / 10;
  const fpData = fingerprint(spec, T, fps);
  const viz = landscape(spec, T, fps, loud);
  progress(1);
  return { bp, fp: b64enc(fpData), viz };
}

function packBeats(b) { const u = new Uint32Array(b); return b64enc(new Uint8Array(u.buffer)); }

// Bauplan auspacken
export function unpack(bp) {
  const u8 = b64dec(bp.beats), beats = new Uint32Array(u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength));
  return {
    ...bp, beats: Array.from(beats), energy: b64dec(bp.energy), bass: b64dec(bp.bass), tilt: b64dec(bp.tilt), rhythm: b64dec(bp.rhythm), mel: b64dec(bp.mel).map(m => m & 63), melc: b64dec(bp.mel).map(m => m >> 6), hit: b64dec(bp.hit), drum: b64dec(bp.drum), root: b64dec(bp.root),
    secs: bp.secs.map(s => ({ bar: s[0], len: s[1], e: s[2], label: s[3], drop: s[4] })),
  };
}
export function songId(bp) {
  const s = JSON.stringify([bp.v, bp.meter, bp.phase, bp.first, bp.last, bp.beats, bp.energy, bp.bass, bp.tilt, bp.rhythm, bp.mel, bp.hit, bp.drum, bp.sub, bp.root, bp.secs]);
  return hashBytes(new TextEncoder().encode(s));
}

// ---------- Fingerabdruck: erkennt dieselbe Aufnahme auch in anderer Kodierung ----------
const FP_STEP = 0.25, FP_BANDS = 17;
function fpEnergies(spec, T, fps, t0) {        // geglättete Bandenergie um den Zeitpunkt t0
  const a = clamp(Math.floor((t0 - 0.3) * fps + 0.5), 0, T - 1), b = clamp(Math.floor((t0 + 0.3) * fps + 0.5), a + 1, T), o = new Float64Array(FP_BANDS);
  for (let t = a; t < b; t++) for (let k = 0; k < FP_BANDS; k++) o[k] += spec[t * BANDS + k + 4];
  for (let k = 0; k < FP_BANDS; k++) o[k] /= b - a; return o;
}
function fpBits(spec, T, fps, t) {
  const A = fpEnergies(spec, T, fps, t), B = fpEnergies(spec, T, fps, t - 0.7); let bits = 0;
  for (let k = 0; k < 16; k++) if ((A[k] - A[k + 1]) - (B[k] - B[k + 1]) > 0) bits |= 1 << k;
  return bits;
}
function fingerprint(spec, T, fps) {
  const n = Math.floor(T / fps / FP_STEP), out = new Uint8Array(n * 2);
  for (let i = 0; i < n; i++) { const b = fpBits(spec, T, fps, i * FP_STEP); out[i * 2] = b & 255; out[i * 2 + 1] = b >> 8; }
  return out;
}
const POP = new Uint8Array(65536); for (let i = 1; i < 65536; i++) POP[i] = POP[i >> 1] + (i & 1);
// Vergleicht zwei Fingerabdrücke. Ergebnis: Fehleranteil (0 = gleich, 0,5 = fremd) und Versatz in Sekunden.
// Beide liegen im Raster von 0,25 s. Weil jeder Wert über 0,6 s gemittelt ist, reicht das auch bei krummem Versatz.
export function compareFp(aStr, bStr, maxShift = 9.5) {
  const a = b64dec(aStr), b = b64dec(bStr), na = a.length >> 1, nb = b.length >> 1;
  const K = Math.floor(maxShift / FP_STEP), E = new Float64Array(2 * K + 3).fill(1); let m = 0;
  for (let s = -K; s <= K; s++) {
    let e = 0, n = 0; for (let i = Math.max(4, 4 - s); i < na - 4 && i + s < nb - 4; i++) { e += POP[(a[i * 2] | a[i * 2 + 1] << 8) ^ (b[(i + s) * 2] | b[(i + s) * 2 + 1] << 8)]; n += 16; }
    if (n > 800 || (n > 200 && Math.min(na, nb) < 80)) { E[s + K + 1] = e / n; if (e / n < E[m]) m = s + K + 1; }
  }
  if (E[m] === 1) return { ber: 1, shift: 0 };
  // Der Fehler steigt links und rechts vom Treffer gleich steil an. Aus den Nachbarn folgt der Versatz auf wenige Millisekunden.
  const l = E[m - 1], r = E[m + 1], q = Math.max(l, r) - E[m];
  return { ber: E[m], shift: (m - K - 1 + (q > 0 && l < 1 && r < 1 ? (l - r) / (2 * q) : 0)) * FP_STEP };
}
// Feiner Versatz: die Beats beider Analysen übereinanderlegen. local = blueprint + off
export function alignBeats(localBeats, bpBeats, coarseMs) {
  let best = 1e18, off = coarseMs;
  const score = o => { let s = 0, j = 0, n = 0; for (let i = 4; i < bpBeats.length - 4; i++) { const t = bpBeats[i] + o; while (j + 1 < localBeats.length && Math.abs(localBeats[j + 1] - t) <= Math.abs(localBeats[j] - t)) j++; s += Math.min(150, Math.abs(localBeats[j] - t)); n++; } return s / Math.max(1, n); };
  for (let o = coarseMs - 40; o <= coarseMs + 40; o += 2) { const s = score(o) + Math.abs(o - coarseMs) * 0.02; if (s < best) { best = s; off = o; } }
  return best < 10 ? { off, err: best } : { off: coarseMs, err: best };
}

// ---------- Nur fürs Auge: Spektrum-Landschaft und Wellenform ----------
function landscape(spec, T, fps, loud) {
  const step = 0.2, n = Math.ceil(T / fps / step), B2 = 12, land = new Uint8Array(n * B2), wave = new Uint8Array(n);
  let mx = 1e-9; const lv = new Float64Array(n), tmp = new Float64Array(n * B2);
  for (let i = 0; i < n; i++) {
    const a = Math.floor(i * step * fps), b = Math.min(T, Math.max(a + 1, Math.floor((i + 1) * step * fps)));
    for (let t = a; t < b; t++) { lv[i] += loud[t] / (b - a); for (let k = 0; k < BANDS; k++) tmp[i * B2 + (k >> 1)] += spec[t * BANDS + k] / (b - a) / 2; }
    lv[i] = Math.sqrt(lv[i]); if (lv[i] > mx) mx = lv[i];
  }
  const bandMax = new Float64Array(B2).fill(0.5); for (let i = 0; i < n * B2; i++) if (tmp[i] > bandMax[i % B2]) bandMax[i % B2] = tmp[i];
  for (let i = 0; i < n * B2; i++) land[i] = q255(tmp[i] / bandMax[i % B2]);
  for (let i = 0; i < n; i++) wave[i] = q255(lv[i] / mx);
  return { step, bands: B2, land, wave };
}
