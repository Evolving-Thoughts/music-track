// Der Streckenbauer: macht aus dem Bauplan eines Songs eine fahrbare Strecke.
//
// So wird Musik zu Strecke:
//   Takt        Jede Kurve beginnt auf einer Eins, jedes Kunststück auch. Man lenkt im Takt um
//   Melodie     steigt sie, geht es nach rechts und bergauf, fällt sie, nach links und bergab. Ihr Verlauf liegt als Band auf der Straße
//   Schläge     jeder kräftige Schlag des Songs ist ein Feld auf der Straße: Bassdrum, Snare oder Ton
//   Abschnitte  Strophe, Aufbau, Refrain und Pause fahren sich verschieden. Kehrt der Refrain wieder, kehrt auch seine Strecke wieder
//   Energie     Tempo der Strecke, Härte der Kurven, Schräglage
//   Drops       vorher bergauf, dann Sprung, Landung genau auf dem Drop
//   Tonhöhe     hohe Töne machen die Straße schmal, tiefe machen sie breit
import { PI, clamp, lerp, smooth, rng } from './dmath.js?v=5844965f';
import { unpack } from './analysis.js?v=5844965f';

export const TRACK_VERSION = 2;
export const G = 25;              // Schwerkraft im Spiel, kräftiger als echt, damit Sprünge knackig sind
export const DS = 2;              // Abstand der Streckenpunkte in Metern
export const START = 6;            // hier steht das Auto beim Start, hier beginnt der Song
const SUB = 16;                   // Schritte je Beat
export const E = { NONE: 0, LOOP: 1, CORK: 2, HELIX: 3, JUMP: 4, WALL: 5, WAVES: 6, DROP: 7 };
export const KINDS = { intro: 'Intro', strophe: 'Strophe', aufbau: 'Aufbau', refrain: 'Refrain', pause: 'Pause', outro: 'Outro' };
export const ELEM_NAMES = ['', 'Looping', 'Fassrolle', 'Spirale', 'Sprung', 'Steilkurve', 'Wellen', 'Drop-Sprung'];

const boxS = (x, r) => { const n = x.length, c = new Float64Array(n + 1), o = new Float64Array(n); for (let i = 0; i < n; i++) c[i + 1] = c[i] + x[i]; for (let i = 0; i < n; i++) { const a = Math.max(0, i - r), b = Math.min(n, i + r + 1); o[i] = (c[b] - c[a]) / (b - a); } return o; };
const trap = (p, e) => p < e ? smooth(p / e) : p > 1 - e ? smooth((1 - p) / e) : 1;   // weiches Trapez, Fläche 1 - e

export function buildTrack(bpRaw) {
  const bans = {}; let limit = 1.15, out = null;
  for (let tries = 0; tries < 14; tries++) {
    out = attempt(bpRaw, bans, limit);
    const hit = out.crossing;
    if (!hit) break;
    // Überschneidung: das spätere Kunststück dort weglassen, sonst enger geradeaus halten
    const key = hit.key;
    if (key && !bans[key]) bans[key] = true; else limit *= 0.8;
  }
  out.tries = Object.keys(bans).length;
  return out;
}

function attempt(bpRaw, bans, HEAD) {
  const bp = unpack(bpRaw), { beats, meter, phase } = bp;
  const first = bp.first, last = Math.max(bp.first + 8, bp.last), nBeats = last - first, N = nBeats * SUB;
  const beatAt = i => i < beats.length ? beats[i] : beats[beats.length - 1] + (i - beats.length + 1) * (60000 / bp.bpm);
  const t = new Float64Array(N + 1), dt = new Float64Array(N + 1);
  for (let k = 0; k <= N; k++) { const b = first + Math.floor(k / SUB), f = (k % SUB) / SUB; t[k] = lerp(beatAt(b), beatAt(b + 1), f) / 1000; if (k) dt[k] = t[k] - t[k - 1]; }
  dt[0] = dt[1];
  const beatDur = 60 / bp.bpm, barSub = SUB * meter;
  const feat = (a, b) => a[clamp(b, 0, a.length - 1)] / 255;

  // Solltempo der Strecke
  const secOf = new Int32Array(bp.beats.length + 1); bp.secs.forEach((s, i) => { for (let b = phase + s.bar * meter; b < Math.min(secOf.length, phase + (s.bar + s.len) * meter); b++) secOf[b] = i; });
  for (let b = phase + (bp.secs.at(-1).bar + bp.secs.at(-1).len) * meter; b < secOf.length; b++) secOf[b] = bp.secs.length - 1;
  const eRank = (() => { const s = bp.secs.map(x => x.e).sort((a, b) => a - b); return e => s.findIndex(x => x >= e) / Math.max(1, s.length - 1); })();
  const levelOf = s => { const a = s.e / 255 * 0.72 + eRank(s.e) * (0.14 + 0.24 * bp.drive / 255); return a < 0.3 ? 0 : a < 0.48 ? 1 : a < 0.68 ? 2 : 3; };
  const kinds = sectionKinds(bp, levelOf), kindAt = b => kinds[secOf[clamp(b, 0, secOf.length - 1)]];
  // Lautstärke-Unterschiede etwas überzeichnen: Laute Teile sind deutlich schneller. Beschleunigt wird ab der Eins, nicht davor
  const eBeat = new Float64Array(nBeats + 1), eBar = boxS(Float64Array.from({ length: nBeats + 1 }, (_, i) => feat(bp.energy, first + i)), meter >> 1); let eMean = 0;
  for (let i = 0; i <= nBeats; i++) { const b = first + i; eBeat[i] = 0.62 * bp.secs[secOf[Math.min(b, secOf.length - 1)]].e / 255 + 0.38 * eBar[i]; eMean += eBeat[i] / (nBeats + 1); }
  const v = new Float64Array(N + 1); let vs = 0;
  for (let k = 0; k <= N; k++) { const i = Math.min(nBeats, Math.floor(k / SUB)), kd = kindAt(first + i), e = clamp(eMean + (eBeat[i] - eMean) * 1.3, 0, 1), goal = 45 + 47 * e + (kd === 'refrain' ? 5 : kd === 'pause' ? -5 : 0); vs = k ? clamp(goal, vs - 9 * dt[k], vs + 24 * dt[k]) : goal; v[k] = vs * (1 - 0.985 * Math.exp(-(t[k] - t[0]) / 1.9)); }

  // Zustand der Strecke je Schritt
  const F = () => new Float64Array(N + 1), w = F(), th = F(), roll = F(), offR = F(), offU = F(), wid = F(), stick = F();
  const gap = new Uint8Array(N + 1), rail = new Uint8Array(N + 1).fill(3), boost = new Uint8Array(N + 1), el = new Uint8Array(N + 1), eid = new Int32Array(N + 1), air = new Uint8Array(N + 1);
  const cur = { k: 0, th: 0, psi: 0, y: 60 }, elems = [], keys = {};
  let nextId = 1;
  const step = k => { cur.psi += w[k] * dt[k]; cur.y += v[k] * Math.sin(th[k]) * dt[k]; cur.k = k; };
  const run = (n, fn) => { const k0 = cur.k; for (let i = 1; i <= n && cur.k < N; i++) { const k = k0 + i; fn(k, i / n, i); step(k); } };
  const begin = (type, key) => { const e = { type, id: nextId++, k0: cur.k, key }; elems.push(e); keys[e.id] = key; return e; };
  const finish = e => { e.k1 = cur.k; for (let k = e.k0 + 1; k <= e.k1; k++) { el[k] = e.type; eid[k] = e.id; } };

  // ---- Bausteine ----
  const curve = (n, turn, th1, bf, e = 0.25, extra) => {
    const th0 = cur.th, T = t[Math.min(N, cur.k + n)] - t[cur.k];
    run(n, (k, p) => { w[k] = turn / T * trap(p, e) / (1 - e); th[k] = lerp(th0, th1, smooth(p)); const a = v[k] * w[k]; roll[k] = Math.atan(a / G) * bf; if (extra) extra(k, p); });
    cur.th = th1;
  };
  const level = (th1 = 0) => { if (Math.abs(cur.th - th1) < 0.004) { cur.th = th1; return; } const n = Math.max(SUB / 2, Math.min(barSub, Math.ceil(Math.abs(th1 - cur.th) * v[cur.k] / 14 / (beatDur / SUB)))); curve(Math.ceil(n / (SUB / 2)) * SUB / 2, 0, th1, 0); };

  const loop = (dir, key, count = 1) => {
    level(0);
    const e = begin(E.LOOP, key), nB = clamp(2 * Math.floor(150 / v[cur.k] / beatDur / 2 + 0.5), 2, 6);
    e.count = count;
    for (let c = 0; c < count; c++) {
      const sh = p => trap(p, 0.16) * (0.8 + 0.4 * Math.sin(PI * p) ** 2), n = nB * SUB; let tot = 0; for (let i = 1; i <= n; i++) tot += sh((i - 0.5) / n);
      let a = 0; const o0 = offR[cur.k];
      run(n, (k, p, i) => { a += sh((i - 0.5) / n) / tot * 2 * PI; th[k] = a; offR[k] = o0 + dir * 19 * smooth((p - 0.12) / 0.76); stick[k] = 1; });
      cur.th = 0;
    }
    finish(e);
  };
  const cork = (dir, key) => {
    level(0);
    const nB = Math.max(4, 2 * Math.floor(3.4 / beatDur / 2 + 0.5)), e = begin(E.CORK, key), R = 10.5, n = nB * SUB, ed = 0.25;
    let a = 0, tot = 0; for (let i = 1; i <= n; i++) tot += trap((i - 0.5) / n, ed);
    const r0 = offR[cur.k] || 0;
    run(n, (k, p, i) => { a += trap((i - 0.5) / n, ed) / tot * 2 * PI; roll[k] = dir * a; offR[k] = r0 - dir * R * Math.sin(a); offU[k] = R * (1 - Math.cos(a)); stick[k] = 1; });
    roll[cur.k] = 0; finish(e);
  };
  const helix = (dir, up, key, bars) => {
    level(0);
    const e = begin(E.HELIX, key), n = bars * barSub, T = t[Math.min(N, cur.k + n)] - t[cur.k], th1 = (up ? 1 : -1) * clamp(46 / (v[cur.k] * T), 0.07, 0.2), ed = 0.14;
    run(n, (k, p) => { w[k] = dir * 2 * PI / T * trap(p, ed) / (1 - ed); th[k] = th1 * trap(p, 0.1); roll[k] = Math.atan(v[k] * w[k] / G) * 0.86; });
    cur.th = 0; cur.psi -= dir * 2 * PI; finish(e);
  };
  const waves = (nB, key) => {
    level(0); const e = begin(E.WAVES, key), th0 = cur.th;
    run(nB * SUB, (k, p, i) => { th[k] = th0 * (1 - p) + 0.085 * Math.sin(PI * i / SUB) * smooth(p * nB / 1.5) * smooth((1 - p) * nB / 1.5); });
    cur.th = 0; finish(e);
  };
  // Sprung: Die Landefläche läuft flach unter der Flugbahn her, damit man weich aufsetzt. Kommt das Auto etwas zu langsam, trifft es
  // früher und härter auf, kommt es viel zu langsam, fällt es in die Lücke
  const herm = (x0, y0, m0, x1, y1, m1) => { const L = x1 - x0; return x => { const q = (x - x0) / L, q2 = q * q; return ((6 * q2 - 6 * q) * (y0 - y1)) / L + (3 * q2 - 4 * q + 1) * m0 + (3 * q2 - 2 * q) * m1; }; };
  const jumpPlan = (k, T) => {
    const V = v[Math.min(N, k)] * 1.02, thL = Math.asin(clamp(G * T / 2 / V, 0.08, 0.42)), tL = Math.tan(thL), u = V * Math.cos(thL), xT = u * T, par = (x, r) => x * tL - G * x * x / (2 * r * r * u * u);
    const yT = par(xT, 1), mL = 0.7 * Math.min(-0.06, tL - G * T / u), xG = 0.72 * xT, yG = par(xG, 0.9) - 0.5, xS = 0.88 * xT, yS = yT - mL * (xT - xS), mG = 0.25 * tL, hold = 0.3 * xT, ease = Math.max(45, 0.75 * V), A = herm(0, 0, tL, xG, yG, mG), B = herm(xG, yG, mG, xS, yS, mL);
    return { thL, xT, xG, slope: x => x < xG ? A(x) : x < xS ? B(x) : x < xT + hold ? mL : mL * (1 - smooth((x - xT - hold) / ease)), xEnd: xT + hold + ease };
  };
  const stepsToLand = (k, T) => { const P = jumpPlan(k, T); let x = 0, i = 0; while (x < P.xT && k + i < N) { i++; x += v[k + i] * dt[k + i] * Math.cos(Math.atan(P.slope(x))); } return i; };
  // springt so ab, dass die Landung auf Schritt kLand fällt
  const jump = (kLand, T, type, key, climb = 0) => {
    let lip = kLand; for (let q = 0; q < 4; q++) lip = kLand - stepsToLand(lip, T);
    const P = jumpPlan(lip, T), rampN = Math.max(6, Math.ceil(0.42 * (1 + P.thL) / (beatDur / SUB))), pre = lip - cur.k - rampN;
    if (pre < SUB / 2) return false;
    const e = begin(type, key);
    // Anlauf, bei Drops als Steigung
    if (climb > 0) { const a = Math.min(pre, SUB * 2); curve(a, 0, climb, 0); if (pre > a) curve(pre - a, 0, climb, 0); } else { const a = Math.min(pre, SUB * 1.5); curve(a, 0, 0, 0); if (pre > a) curve(pre - a, 0, 0, 0); }
    for (let k = Math.max(e.k0 + 1, lip - Math.ceil(1.5 / (beatDur / SUB))); k <= lip - 2; k++) boost[k] = 2;
    curve(rampN, 0, P.thL, 0);
    let x = 0; e.lip = cur.k;
    while (x < P.xEnd && cur.k < N) { const k = cur.k + 1, a = Math.atan(P.slope(x)); th[k] = a; if (x < P.xG) gap[k] = 1; if (x < P.xT) air[k] = 1; if (x < P.xT * 1.25) rail[k] = 0; x += v[k] * dt[k] * Math.cos(a); step(k); cur.th = a; if (x < P.xT) e.land = k; }
    if (type === E.DROP) for (let k = e.land + 3; k <= N && t[k] - t[e.land] < 0.6; k++) if (!gap[k]) boost[k] = 2;
    e.T = T; finish(e); return true;
  };

  // ---- Ablauf ----
  const med = (() => { const a = Array.from(bp.mel).sort((x, y) => x - y); return a[a.length >> 1]; })();
  const kOfBar = j => (phase + j * meter - first) * SUB, barOfK = k => Math.floor((k / SUB + first - phase) / meter);
  const barMean = (a, j, per = 1) => { let s = 0, n = 0; for (let b = phase + j * meter; b < phase + (j + 1) * meter; b++) for (let q = 0; q < per; q++) { const i = b * per + q; if (i >= 0 && i < a.length) { s += a[i]; n++; } } return n ? s / n : 0; };
  const rootAt = j => bp.root[clamp(j, 0, bp.root.length - 1)], fifth = j => ((rootAt(j) - bp.key + 12) % 12 * 7) % 12;
  const dropOrder = bp.secs.map((s, i) => [s.drop, i]).filter(d => d[0] > 45 || (d[0] > 15 && kinds[d[1]] === 'refrain')).sort((a, b) => b[0] - a[0] || a[1] - b[1]).slice(0, Math.max(1, Math.floor((t[N] - t[0]) / 24)));
  const isDrop = new Map(dropOrder.map((d, r) => [d[1], r]));
  const motifs = {}, used = {}, launch = []; let lastPiece = 0, lastDir = 1;

  const pickDir = (want, turn) => { let d = want >= 0 ? 1 : -1; if (Math.abs(cur.psi + d * turn) > HEAD) d = -d; return d; };
  // Wie viele Schläge dauert eine Kurve? Immer eine musikalische Einheit: halber Takt, Takt, zwei Takte
  const unitOf = minT => { let n = meter === 3 ? 3 : 1; while (n * beatDur < minT) n *= 2; return n * SUB; }, UNIT = { refrain: unitOf(1.3), strophe: unitOf(1.7), aufbau: unitOf(1.7), pause: unitOf(3.2), intro: unitOf(3), outro: unitOf(3) };
  const melMean = (k0, k1) => { const a = clamp(Math.floor((first + k0 / SUB) * 2), 0, bp.mel.length - 1), b = clamp(Math.ceil((first + k1 / SUB) * 2), a + 1, bp.mel.length); let s = 0; for (let i = a; i < b; i++) s += bp.mel[i]; return s / (b - a); };
  const targetTh = (n, T, lv, kd) => {        // die Straße steigt und fällt mit der Melodie
    const yT = 60 + clamp((melMean(cur.k, cur.k + n) - med) * 2, -20, 26) + (kd === 'pause' ? 6 : kd === 'refrain' ? -5 : 0), m = 0.08 + 0.035 * lv;
    let a = (yT - cur.y) / Math.max(20, v[Math.min(N, cur.k + SUB)] * T); if (cur.y < 32) a = Math.max(a, 0.04); return clamp(a, -m * 1.25, m);
  };
  let mot = {}, dirI = 0, row = 0;
  // Freie Fahrt: Kurven, die auf musikalischen Grenzen umschlagen. flat: am Ende eben, damit ein Kunststück anschließen kann
  const cruise = (nSub, lv, kd = 'strophe', flat = false) => {
    while (nSub > 0 && cur.k < N) {
      const unit = UNIT[kd] || UNIT.strophe, pos = (((cur.k - kOfBar(0)) % unit) + unit) % unit, n = Math.min(nSub, unit - pos), T = t[Math.min(N, cur.k + n)] - t[cur.k], V = v[Math.min(N, cur.k + (n >> 1))], j = barOfK(cur.k + 1);
      const rh = feat(bp.rhythm, phase + j * meter + 1), early = t[cur.k] - t[0] < 3, aMax = [14, 20, 27, 33][lv] * (0.68 + 0.42 * rh) * (early ? 0.4 : 1), end0 = flat && n === nSub;
      // Kuppen und Senken nur so scharf, dass das Auto am Boden bleibt; kurze Reststücke bleiben gerade
      const dMax = 15 * T / (1.5 * V), want1 = early || end0 ? 0 : targetTh(n, T, lv, kd), th1 = end0 ? 0 : clamp(want1, cur.th - dMax, cur.th + dMax * 1.6), bf = 0.42 + 0.1 * lv;
      if (n < unit * 0.6 && T < 1) { curve(n, 0, th1, bf); nSub -= n; continue; }
      const up = melMean(cur.k + n / 2, cur.k + n) - melMean(cur.k, cur.k + n / 2) + 0.6 * (melMean(cur.k, cur.k + n) - melMean(Math.max(0, cur.k - n), cur.k));
      let want = kd === 'refrain' || Math.abs(up) < 1 ? -lastDir : Math.sign(up); const mem = mot.dirs ||= []; if (mem[dirI] === undefined) mem[dirI] = want; else want = mem[dirI]; dirI++;
      const force = kd === 'refrain' ? 1 : clamp(0.66 + Math.abs(up) / 9, 0.66, 1.08), h = n >> 1;
      if (lv === 3 && kd === 'refrain' && rh > 0.5 && n === unit && meter === 4 && T > 1.55 && dirI % 2 === 0 && !early) {
        // Schikane: zwei Kurven in einer Einheit
        const turn = aMax * 0.95 / V * T / 2 * 0.72, d = pickDir(want, turn); curve(h, d * turn, lerp(cur.th, th1, 0.5), bf, 0.28); curve(n - h, -d * turn, th1, bf, 0.28); lastDir = -d;
      } else { const turn = Math.min(aMax * force / V * T * 0.74, 1.3), d = pickDir(want, turn); curve(n, d * turn, th1, bf, 0.22); lastDir = d; }
      nSub -= n;
    }
  };

  const piece = (type, si, ph, lv, room) => {     // Kunststück setzen, liefert false, wenn es nicht passt
    const key = `${si}:${ph}:${type}`; if (bans[key]) return false;
    const j = barOfK(cur.k + 1), dir = pickDir(mot[`d${ph}`] ||= fifth(j) < 6 ? 1 : -1, 0.1), V = v[cur.k]; if (V < 40) return false;
    if (type === E.LOOP) { const nB = clamp(2 * Math.floor(150 / V / beatDur / 2 + 0.5), 2, 6), dbl = lv === 3 && room >= (nB * 2 + 3) * SUB && feat(bp.bass, first + (cur.k / SUB | 0)) > 0.7; if (room < (nB + 1.5) * SUB) return false; loop(dir, key, dbl ? 2 : 1); return true; }
    if (type === E.CORK) { if (room < (Math.max(4, 2 * Math.floor(3.4 / beatDur / 2 + 0.5)) + 1.5) * SUB) return false; cork(dir, key); return true; }
    if (type === E.HELIX) { let bars = 0; for (let b = 2; b <= 8; b++) { const T = b * meter * beatDur, a = V * 2 * PI / T; if (a < 66 && a > 24) { bars = b; break; } } if (!bars || room < bars * barSub + SUB) return false; helix(dir, cur.y < 62, key, bars); return true; }
    if (type === E.WAVES) { const nB = meter === 3 ? 6 : 8; if (room < (nB + 1) * SUB) return false; waves(nB, key); return true; }
    if (type === E.WALL) {
      if (room < 2 * barSub) return false; const e = begin(E.WALL, key);
      for (let q = 0; q < 2; q++) { const T = t[Math.min(N, cur.k + barSub)] - t[cur.k], turn = Math.min(52 / v[cur.k] * T * 0.72, 1.35), d = q ? -Math.sign(w[cur.k - barSub / 2] || 1) : pickDir(dir, turn); curve(barSub, d * turn, q ? 0 : 0.03, 0.95, 0.28); lastDir = d; }
      finish(e); return true;
    }
    if (type === E.JUMP) {
      const T = clamp(beatDur * 2, 0.95, 1.5); let kl = Math.ceil((cur.k + (1.6 + T) / (beatDur / SUB)) / barSub) * barSub + ((phase - first) * SUB) % barSub; while (kl - cur.k < (1.35 + T) / (beatDur / SUB)) kl += barSub; if (kl + 1.5 * barSub - cur.k > room + barSub) return false;
      return jump(kl, T, E.JUMP, key);
    }
    return false;
  };

  // Welche Kunststücke passen zu welchem Teil?
  const TASTE = { refrain: { [E.LOOP]: 0.22, [E.CORK]: 0.16, [E.WALL]: 0.08, [E.WAVES]: 0.2, [E.HELIX]: -0.15 }, strophe: { [E.JUMP]: 0.12, [E.WAVES]: 0.3, [E.HELIX]: 0.05, [E.LOOP]: -0.22, [E.CORK]: -0.2 }, pause: { [E.HELIX]: 0.6, [E.LOOP]: -0.9, [E.CORK]: -0.9, [E.WALL]: -0.6, [E.WAVES]: -0.4, [E.JUMP]: -0.2 } };
  const EVERY = { refrain: 1, strophe: 2, pause: 2, intro: 9, outro: 9, aufbau: 9 }, phraseBars = beatDur * meter >= 1.3 ? 4 : 8;
  // Vorspann bis zur ersten Eins
  if (kOfBar(bp.secs[0].bar) > 0) cruise(Math.min(N, kOfBar(0)), 0, 'intro');
  bp.secs.forEach((S, si) => {
    const kEnd = si + 1 < bp.secs.length ? Math.min(N, kOfBar(S.bar + S.len)) : N, lv = levelOf(S), kd = kinds[si];
    if (kEnd <= cur.k) return;
    const nx = si + 1, dropNext = isDrop.has(nx) && !bans[`d${nx}`]; let reserve = 0, dT = 0, climb = 0;
    if (dropNext && nx < bp.secs.length) {
      const rank = isDrop.get(nx); dT = rank === 0 ? 2.3 : rank < 3 ? 1.85 : 1.5; climb = rank === 0 ? 0.2 : 0.14;
      const want = Math.ceil((dT + (rank === 0 ? 4.2 : 3)) / (beatDur * meter)) * barSub; reserve = Math.min(want, Math.max(0, kEnd - cur.k));
      if (reserve < (dT + 1.6) / (beatDur / SUB)) reserve = 0;
    }
    const stop = kEnd - reserve; row = si && bp.secs[si - 1].label === S.label ? 1 - row : 0; mot = motifs[`${S.label}:${row}`] ||= {}; dirI = 0;       // zweimal hintereinander derselbe Klang: abwechseln
    // Ein lauter Teil ohne Sprung davor beginnt mit einem Turbo auf der Eins
    if (kd === 'refrain' && cur.k > 6 * SUB && kinds[si - 1] !== 'refrain' && !gap[cur.k] && !air[cur.k] && !isDrop.has(si)) launch.push(cur.k);
    // auf ganzen Takt auffüllen (nach einer Landung steht der Bau mitten im Takt)
    const over = ((cur.k - kOfBar(S.bar)) % barSub + barSub) % barSub; if (over && cur.k < stop) cruise(Math.min(barSub - over, stop - cur.k), Math.min(lv, 1), kd);
    let ph = 0; const every = lv === 3 && kd === 'strophe' ? 1 : EVERY[kd];
    while (cur.k < stop) {
      const room = stop - cur.k, j = barOfK(cur.k + 1), phrase = Math.min(room, phraseBars * barSub), k0 = cur.k;
      let done = false;
      if (ph % every === every - 1 && cur.k > 3.5 * barSub && phrase >= 2 * barSub && t[N] - t[cur.k] > 9) {
        // welches Kunststück passt zum Klang dieser Takte? Kehrt der Abschnitt wieder, kehrt auch das Kunststück wieder
        let type = mot[ph];
        if (type === undefined) {
          const f = a => { let s = 0; for (let q = 0; q < 4; q++) s += barMean(a, j + q) / 1020; return s; }, bass = f(bp.bass), hi = f(bp.tilt), rh = f(bp.rhythm), en = f(bp.energy);
          const mv = (barMean(bp.mel, j + 3, 2) - barMean(bp.mel, j, 2)) / 12, chg = new Set([0, 1, 2, 3].map(q => rootAt(j + q))).size / 4;
          const sc = { [E.LOOP]: 0.55 * bass + 0.4 * en + 0.1, [E.CORK]: 0.6 * hi + 0.3 * en + 0.08, [E.HELIX]: 0.3 + 0.3 * Math.min(1, Math.abs(mv)) + 0.35 * (1 - rh), [E.JUMP]: 0.42 + 0.35 * rh, [E.WALL]: 0.25 + 0.55 * chg + 0.1 * en, [E.WAVES]: 0.2 + 0.45 * rh * (1 - 0.5 * bass) };
          for (const q in TASTE[kd] || {}) sc[q] += TASTE[kd][q]; if (lv < 2) { sc[E.LOOP] -= 0.25; sc[E.CORK] -= 0.2; sc[E.WALL] -= 0.1; }
          const mn = Math.min(...Object.keys(sc).map(q => used[q] || 0)); for (const q in sc) sc[q] -= 0.22 * ((used[q] || 0) - mn); if (lastPiece) sc[lastPiece] -= 0.4;
          type = mot[ph] = Object.keys(sc).map(Number).sort((a, b) => sc[b] - sc[a] || a - b).slice(0, 4);
        }
        // erst Fahrt, dann das Kunststück genau auf einer Eins
        const lead = phrase >= 4 * barSub ? (beatDur * meter < 2.2 ? 2 : 1) * barSub : 0; if (lead) cruise(lead, lv, kd, true);
        for (const ty of type) { if (piece(ty, si, ph, lv, stop - cur.k)) { done = true; used[ty] = (used[ty] || 0) + 1; lastPiece = ty; break; } }
      }
      // Rest der Phrase als freie Fahrt
      let goal = Math.min(stop, k0 + phrase); if (done) { while (goal <= cur.k && goal < stop) goal = Math.min(stop, goal + barSub); }
      if (goal > cur.k) { const o = ((cur.k - kOfBar(0)) % barSub + barSub) % barSub; if (o && barSub - o < goal - cur.k) cruise(barSub - o, Math.min(lv, 2), kd); cruise(goal - cur.k, lv, kd); }
      ph++; if (cur.k === k0) cruise(Math.min(barSub, N - cur.k), lv, kd);
    }
    if (reserve) {
      if (!jump(kEnd, dT, E.DROP, `d${nx}`, climb)) cruise(kEnd - cur.k, lv, kd);
    }
  });
  if (cur.k < N) cruise(N - cur.k, 0, 'outro');
  for (const k0 of launch) for (let k = k0; k <= N && t[k] - t[k0] < 0.6; k++) if (!gap[k] && !stick[k]) boost[k] = 2;

  // Breite: hohe Töne schmal, tiefe breit
  const tiltB = new Float64Array(nBeats + 1); for (let i = 0; i <= nBeats; i++) { const b = first + i, m = bp.mel[clamp(b * 2, 0, bp.mel.length - 1)]; tiltB[i] = 0.5 * feat(bp.tilt, b) + 0.5 * clamp((m - med + 12) / 24, 0, 1) - 0.25 * (feat(bp.bass, b) - 0.5); }
  const tB = boxS(tiltB, 2);
  for (let k = 0; k <= N; k++) {
    const i = Math.floor(k / SUB); let W = lerp(27, 12.5, clamp(lerp(tB[i], tB[Math.min(nBeats, i + 1)], (k % SUB) / SUB) * 1.25 - 0.12, 0, 1));
    const a = Math.abs(v[k] * w[k]); W = Math.max(W, 12.5 + Math.min(5, a * 0.12));
    if (el[k] === E.LOOP) W = 13; if (el[k] === E.CORK) W = 13.5; if (el[k] === E.HELIX || el[k] === E.WALL) W = 16; if (el[k] === E.JUMP || el[k] === E.DROP) W = 21; if (el[k] === E.DROP && rail[k]) { const e = elems.find(q => q.id === eid[k]); if (e && k < e.lip) W = lerp(20, 14.5, (k - e.k0) / (e.lip - e.k0)); } if (t[k] - t[0] < 3) W = 20;
    wid[k] = W;
  }
  const wS = boxS(wid, Math.floor(SUB * 0.8));
  // offene Stellen ohne Bande: schmal, hoch und halbwegs gerade
  for (let k = 0; k <= N; k++) if (!el[k] && wS[k] < 16.5 && Math.abs(v[k] * w[k]) < 9 && t[k] - t[0] > 26) rail[k] = 0;
  for (let k = 1; k <= N; k++) if (rail[k] !== rail[k - 1]) { let n = 1; while (k + n <= N && rail[k + n] === rail[k]) n++; if (n < SUB * 1.5 && !el[k]) { for (let q = 0; q < n; q++) rail[k + q] = rail[k - 1]; } }

  // ---- Bahn ausrechnen ----
  const px = F(), py = F(), pz = F(), nx = F(), ny = F(), nz = F(); let psi = 0, X = 0, Y = 0, Z = 0;
  let accR = 0, relR = 0;
  for (let k = 0; k <= N; k++) {
    const mid = k ? psi + w[k] * dt[k] / 2 : psi, a = k ? (el[k] === E.LOOP ? (th[k - 1] > th[k] + 3 ? th[k] / 2 : (th[k] + th[k - 1]) / 2) : th[k]) : 0, d = v[k] * (k ? dt[k] : 0);
    X += d * Math.cos(a) * Math.sin(mid); Y += d * Math.sin(a); Z -= d * Math.cos(a) * Math.cos(mid); if (k) psi += w[k] * dt[k];
    // seitlicher Versatz von Loopings bleibt danach bestehen
    if (k && Math.abs(offR[k] - offR[k - 1]) > 9) accR += offR[k - 1] - offR[k];
    const oR = offR[k] + accR, rx = Math.cos(psi), rz = Math.sin(psi);
    // Versatz senkrecht zur aktuellen Richtung wandert mit; dafür den Zuwachs aufsummieren
    const dR = oR - relR; relR = oR; X += rx * dR; Z += rz * dR;
    const ct = Math.cos(th[k]), st = Math.sin(th[k]), ux = -st * Math.sin(psi), uy = ct, uz = st * Math.cos(psi), cr = Math.cos(roll[k]), sr = Math.sin(roll[k]);
    px[k] = X; py[k] = Y + offU[k]; pz[k] = Z; nx[k] = cr * ux + sr * rx; ny[k] = cr * uy; nz[k] = cr * uz + sr * rz;
  }

  // ---- auf gleiche Abstände umrechnen ----
  const cum = F(); cum[0] = START; for (let k = 1; k <= N; k++) cum[k] = cum[k - 1] + Math.hypot(px[k] - px[k - 1], py[k] - py[k - 1], pz[k] - pz[k - 1]);
  const lenTime = cum[N], RUN = 260, M = Math.floor((lenTime + RUN) / DS) + 1;
  const f32 = () => new Float32Array(M), tr = { n: M, px: f32(), py: f32(), pz: f32(), nx: f32(), ny: f32(), nz: f32(), tx: f32(), ty: f32(), tz: f32(), bx: f32(), by: f32(), bz: f32(), w: f32(), v: f32(), time: f32(), a: f32(), stick: new Uint8Array(M), gap: new Uint8Array(M), rail: new Uint8Array(M), boost: new Uint8Array(M), el: new Uint8Array(M), air: new Uint8Array(M), eid: new Int32Array(M) };
  let k = 0; const P = [0, 0, 0]; const eps = 1e-9;
  const cat = (a, k, f) => { const p0 = a[Math.max(0, k - 1)], p1 = a[k], p2 = a[k + 1], p3 = a[Math.min(N, k + 2)]; return 0.5 * (2 * p1 + (p2 - p0) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f + (3 * p1 - p0 - 3 * p2 + p3) * f * f * f); };
  const lx = px[N] - px[N - 1], ly = py[N] - py[N - 1], lz = pz[N] - pz[N - 1], ll = Math.hypot(lx, ly, lz) || 1;
  for (let i = 0; i < M; i++) {
    const s = i * DS;
    if (s >= lenTime) { const d = s - lenTime, q = Math.exp(-d / 60), hx = lx / ll, hy = ly / ll, hz = lz / ll; tr.px[i] = px[N] + hx * d; tr.py[i] = py[N] + hy * 60 * (1 - q); tr.pz[i] = pz[N] + hz * d; tr.nx[i] = nx[N] * q; tr.ny[i] = lerp(1, ny[N], q); tr.nz[i] = nz[N] * q; tr.w[i] = 22; tr.v[i] = Math.max(8, v[N] * (1 - d / RUN)); tr.time[i] = t[N] + d / v[N]; tr.rail[i] = 3; continue; }
    if (s < START) { tr.px[i] = px[0]; tr.py[i] = py[0]; tr.pz[i] = pz[0] + START - s; tr.nx[i] = 0; tr.ny[i] = 1; tr.nz[i] = 0; tr.w[i] = wS[0]; tr.v[i] = v[0]; tr.time[i] = t[0]; tr.rail[i] = 3; continue; }
    while (k < N - 1 && cum[k + 1] <= s) k++;
    const f = (s - cum[k]) / (cum[k + 1] - cum[k] + eps), q = f < 0.5 ? k : k + 1;
    tr.px[i] = cat(px, k, f); tr.py[i] = cat(py, k, f); tr.pz[i] = cat(pz, k, f); tr.nx[i] = lerp(nx[k], nx[k + 1], f); tr.ny[i] = lerp(ny[k], ny[k + 1], f); tr.nz[i] = lerp(nz[k], nz[k + 1], f);
    tr.w[i] = lerp(wS[k], wS[k + 1], f); tr.v[i] = lerp(v[k], v[k + 1], f); tr.time[i] = lerp(t[k], t[k + 1], f); tr.a[i] = v[q] * w[q];
    tr.stick[i] = stick[q]; tr.gap[i] = gap[q]; tr.rail[i] = rail[q]; tr.boost[i] = boost[q]; tr.el[i] = el[q]; tr.air[i] = air[q]; tr.eid[i] = eid[q];
  }
  let minY = 1e9; for (let i = 0; i < M; i++) if (tr.py[i] < minY) minY = tr.py[i]; for (let i = 0; i < M; i++) tr.py[i] += 3.5 - minY;
  for (let i = 0; i < M; i++) {
    const a = Math.max(0, i - 1), b = Math.min(M - 1, i + 1); let x = tr.px[b] - tr.px[a], y = tr.py[b] - tr.py[a], z = tr.pz[b] - tr.pz[a], l = Math.hypot(x, y, z) || 1; x /= l; y /= l; z /= l;
    let ax = tr.nx[i], ay = tr.ny[i], az = tr.nz[i]; const d = ax * x + ay * y + az * z; ax -= d * x; ay -= d * y; az -= d * z; l = Math.hypot(ax, ay, az) || 1; ax /= l; ay /= l; az /= l;
    tr.tx[i] = x; tr.ty[i] = y; tr.tz[i] = z; tr.nx[i] = ax; tr.ny[i] = ay; tr.nz[i] = az; tr.bx[i] = y * az - z * ay; tr.by[i] = z * ax - x * az; tr.bz[i] = x * ay - y * ax;
  }
  tr.len = lenTime; tr.total = (M - 1) * DS; tr.t0 = t[0]; tr.t1 = t[N]; tr.version = TRACK_VERSION;

  const sOfK = k => cum[clamp(Math.round(k), 0, N)], sOfTime = T => { let a = 0, b = N; while (b - a > 1) { const m = (a + b) >> 1; if (t[m] <= T) a = m; else b = m; } return cum[a] + (cum[b] - cum[a]) * clamp((T - t[a]) / (t[b] - t[a] + eps), 0, 1); };
  tr.elems = elems.map(e => ({ type: e.type, s0: sOfK(e.k0), s1: sOfK(e.k1), lip: e.lip ? sOfK(e.lip) : 0, land: e.land ? sOfK(e.land) : 0, T: e.T || 0, count: e.count || 1 }));
  tr.beats = []; for (let i = 0; i <= nBeats; i++) tr.beats.push({ s: cum[i * SUB], t: t[i * SUB], down: (first + i - phase) % meter === 0 ? 1 : 0 });
  tr.secs = bp.secs.map((S, i) => ({ s0: sOfK(clamp(kOfBar(S.bar), 0, N)), s1: sOfK(clamp(kOfBar(S.bar + S.len), 0, N)), label: S.label, level: levelOf(S), kind: kinds[i], e: S.e, drop: isDrop.has(i) ? 1 : 0 })); tr.secs[0].s0 = 0; tr.secs.at(-1).s1 = lenTime;

  tr.bpm = bp.bpm; tr.meter = meter; tr.sub = bp.sub; placeMusic(tr, bp, { first, nBeats, meter, phase, cum, SUB, med, beatDur });
  placeCheckpoints(tr);
  tr.crossing = findCrossing(tr, i => keys[tr.eid[i]]);
  tr.stats = { km: lenTime / 1000, loops: elems.reduce((s, e) => s + (e.type === E.LOOP ? e.count : 0), 0), jumps: elems.filter(e => e.type === E.JUMP || e.type === E.DROP).length, corks: elems.filter(e => e.type === E.CORK).length, helix: elems.filter(e => e.type === E.HELIX).length, walls: elems.filter(e => e.type === E.WALL).length, waves: elems.filter(e => e.type === E.WAVES).length, drops: elems.filter(e => e.type === E.DROP).length };
  tr.key = bp.key; tr.mode = bp.mode; tr.drive = bp.drive;
  return tr;
}

// Welche Rolle spielt jeder Abschnitt? Der Refrain ist der laute Klang, der wiederkehrt
function sectionKinds(bp, levelOf) {
  const S = bp.secs, n = S.length, by = {}; for (const s of S) { const g = by[s.label] ||= { e: 0, len: 0, n: 0 }; g.e += s.e * s.len; g.len += s.len; g.n++; }
  let ref = -1, bs = -1; for (const l in by) { const g = by[l], sc = g.e / g.len / 255 + (g.n > 1 ? 0.1 : 0) + Math.min(0.06, g.len / 400); if (sc > bs) { bs = sc; ref = +l; } }
  const top = by[ref].e / by[ref].len, slope = s => { const h = s.len * bp.meter >> 1, a = bp.phase + s.bar * bp.meter; let x = 0, y = 0; for (let i = 0; i < h; i++) { x += bp.energy[Math.min(bp.energy.length - 1, a + i)]; y += bp.energy[Math.min(bp.energy.length - 1, a + h + i)]; } return h ? (y - x) / h : 0; };
  const k = S.map(s => s.label === ref || (levelOf(s) === 3 && s.e >= top * 0.96) ? 'refrain' : '');
  return k.map((q, i) => {
    if (q) return q; const s = S[i], lo = levelOf(s); if (i === 0 && n > 1 && (lo < 2 || s.e < S[1].e)) return 'intro'; if (i === n - 1 && n > 1 && s.e < S[i - 1].e) return 'outro';
    if (k[i + 1] && s.e < S[i + 1].e * 0.94 && (s.len <= 4 || (s.len <= 10 && slope(s) > 12))) return 'aufbau';
    if (i > 0 && lo < 2 && s.e < S[i - 1].e * 0.8) return 'pause'; return 'strophe';
  });
}

// Alles, was im Takt auf und an der Straße steht: Melodieband, Notenfelder, Taktbögen, Sperren
function placeMusic(tr, bp, { first, nBeats, meter, phase, cum, SUB, med, beatDur }) {
  const n = tr.n, secI = new Int32Array(n); { let q = 0; for (let i = 0; i < n; i++) { while (q + 1 < tr.secs.length && i * DS >= tr.secs[q].s1) q++; secI[i] = q; } } const secAt = s => tr.secs[secI[clamp(Math.round(s / DS), 0, n - 1)]], sub = bp.sub, last = bp.beats.length - 1;
  const spread = (() => { const a = Array.from(bp.mel).map(m => Math.abs(m - med)).sort((x, y) => x - y); return Math.max(3, a[Math.floor(a.length * 0.85)]); })();
  // 1) Melodieband: folgt der Tonhöhe und zieht in Kurven zur Innenseite. Das ist zugleich die Ideallinie
  let x = new Float64Array(n); const a = new Float32Array(n), melAt = new Float64Array(n), con = new Float64Array(n); let b = 0;
  for (let i = 0; i < n; i++) { const s = i * DS; while (b + 1 < nBeats && cum[(b + 1) * SUB] <= s) b++; const f = clamp((s - cum[b * SUB]) / Math.max(1, cum[(b + 1) * SUB] - cum[b * SUB]), 0, 1), h = Math.min(bp.mel.length - 1, (first + b) * 2 + (f >= 0.5 ? 1 : 0)); melAt[i] = bp.mel[h]; con[i] = bp.melc[h] / 3; }
  for (let i = 0; i < n; i++) { const half = tr.w[i] / 2 - 2.4, c = clamp(tr.a[i] / 26, -1, 1), m = clamp((melAt[i] - med) / spread, -1, 1); let q = c * 0.55 * half + m * half * 0.85 * (1 - 0.7 * Math.abs(c)); if (tr.stick[i]) q *= 0.25; if (tr.el[i] === E.JUMP || tr.el[i] === E.DROP || i * DS < 90 || i * DS > tr.len) q = 0; x[i] = q; }
  // so lange glätten, bis man es bequem lenken kann
  const blur = (src, sec) => { const o = new Float64Array(n), c = new Float64Array(n + 1); for (let i = 0; i < n; i++) c[i + 1] = c[i] + src[i]; for (let i = 0; i < n; i++) { const r = Math.max(1, Math.round(sec * Math.max(12, tr.v[i]) / DS)), p = Math.max(0, i - r), q = Math.min(n, i + r + 1); o[i] = (c[q] - c[p]) / (q - p); } return o; };
  x = blur(blur(x, 0.22), 0.22);
  for (let it = 0; it < 7; it++) { const y = blur(x, 0.3); let bad = 0; const lim = new Float64Array(n); for (let i = 0; i < n; i++) { const r = Math.max(2, Math.round(0.2 * Math.max(12, tr.v[i]) / DS)), p = x[Math.max(0, i - r)], q = x[Math.min(n - 1, i + r)], acc = Math.abs(p + q - 2 * x[i]) / 0.04; if (acc > 9) { bad++; lim[i] = 1; } } if (!bad) break; const w = blur(blur(lim, 0.5), 0.3); for (let i = 0; i < n; i++) x[i] = lerp(x[i], y[i], Math.min(1, w[i] * 4)); }
  for (let i = 0; i < n; i++) { const half = tr.w[i] / 2 - 2.4; x[i] = clamp(x[i], -half, half); const s = i * DS; a[i] = tr.gap[i] || tr.air[i] || tr.stick[i] || s < 100 || s > tr.len - 40 ? 0 : 0.25 + 0.75 * con[i]; }
  const as = blur(a, 0.25); tr.line = { x: Float32Array.from(x), a: Float32Array.from(as, (q, i) => tr.gap[i] || tr.air[i] ? 0 : q) };

  // 2) Felder: jeder kräftige Schlag des Songs an seiner echten Stelle
  const pads = [], blocks = [], posts = [], hs = Array.from(bp.hit).flatMap(h => [h >> 4, h & 15]).filter(Boolean).sort((p, q) => p - q), qt = f => hs.length ? hs[Math.floor(hs.length * f)] : 3, thr = Math.max(2, qt(0.35)), strong = Math.max(5, qt(0.72)), clean = k => { for (let q = -12; q < 3; q++) if (tr.air[clamp(k + q, 0, n - 1)]) return false; return true; }; let ls = -99;
  for (let i = 4; i < nBeats - 2; i++) {
    const bt = first + i, down = (bt - phase) % meter === 0, back = meter === 4 && (bt - phase) % 2 === 1;
    for (let q = 0; q < sub; q++) {
      const s = lerp(cum[i * SUB], cum[(i + 1) * SUB], q / sub), k = Math.round(s / DS), hb = bp.hit[bt * 2 + (q >> 1)] || 0, hit = q & 1 ? hb & 15 : hb >> 4, d = bp.drum[bt * 4 + q] || 0, K = d >> 4, S = d & 15, sec = secAt(s), lv = sec.level, loud = sec.kind === 'refrain' ? 1 : 0;
      if (k + 4 >= n || s < 150 || s > tr.len - 60 || s - ls < 9) continue;
      if (q === 0 ? hit < thr && !down : sub === 4 && q === 2 ? hit < strong - lv : hit < strong + 2 - loud || lv < 2) continue;
      if (tr.gap[k] || tr.air[k] || tr.boost[k] || tr.el[k] === E.CORK || !clean(k)) continue;
      const kd = S >= 6 && (back || S > K + 2) && lv > 0 ? 2 : K >= 6 && K >= S - 3 ? 1 : 3; pads.push({ s, x: tr.line.x[k], big: down ? 1 : 0, k: kd }); ls = s;
    }
  }
  // Trommelschläge mit Uhrzeit, daran hängen Licht und Federung
  tr.drums = []; for (let i = 0; i < nBeats; i++) for (let q = 0; q < sub; q++) { const d = bp.drum[(first + i) * 4 + q] || 0, K = d >> 4, S = d & 15, tm = lerp(tr.beats[i].t, tr.beats[i + 1].t, q / sub); if (K > 5) tr.drums.push({ t: tm, k: 1, v: Math.min(1, K / 12) }); if (S > 5) tr.drums.push({ t: tm, k: 2, v: Math.min(1, S / 12) }); }
  // 3) Taktbögen: an jedem Schlag ein Lichtpaar, auf der Eins im Refrain ein ganzer Bogen, vor dem Drop immer dichter
  const drops = tr.elems.filter(e => e.type === E.DROP), put = (s, k) => { const i = Math.round(s / DS); if (s < 60 || s > tr.len - 25 || tr.gap[i] || tr.stick[i]) return; for (let q = -5; q < 6; q++) if (tr.air[clamp(i + q, 0, n - 1)] || tr.stick[clamp(i + q, 0, n - 1)]) return; posts.push({ s, k }); };
  tr.beats.forEach((bt, i) => {
    const sec = secAt(bt.s), bar = Math.floor((first + i - phase) / meter), dr = drops.find(e => bt.s > e.s0 && bt.s < e.lip), left = dr ? (dr.lip - bt.s) / Math.max(20, tr.v[Math.round(bt.s / DS)]) : 9, calm = sec.kind === 'pause' || sec.kind === 'intro' || sec.kind === 'outro';
    if (dr) { put(bt.s, left < 3 || bt.down ? 1 : 0); if (left < 1.6 && i + 1 < tr.beats.length) put((bt.s + tr.beats[i + 1].s) / 2, 1); return; }
    if (calm && !bt.down) return; put(bt.s, bt.down && (sec.kind === 'refrain' || bar % 4 === 0) ? 1 : 0);
  });
  // 4) Sperren stehen auf den Trommelschlägen lauter Teile, abwechselnd links und rechts, immer neben der Ideallinie
  let lastB = -1e9, side0 = 1;
  tr.beats.forEach((bt, i) => {
    const sec = secAt(bt.s), k = Math.round(bt.s / DS); if (sec.level < 2 || sec.kind === 'aufbau' || k < 220 || bt.s > tr.len - 160) return; const V = tr.v[k], pos = (first + i - phase) % meter, every = sec.kind === 'refrain' ? (sec.level === 3 ? 3.2 : 5) : 7.5;
    if ((bt.s - lastB) / V < every || pos !== (meter === 4 ? (beatDur < 0.4 ? 2 : 3) : 0)) return;
    for (let q = -Math.round(V * 0.95 / DS); q < 14; q++) { const c = clamp(k + q, 0, n - 1); if (tr.el[c] || tr.air[c] || tr.gap[c] || tr.w[c] < 15 || tr.boost[c]) return; }
    const W = tr.w[k] / 2, lx = tr.line.x[k], room = d => W - d * lx, side = Math.abs(lx) < 1.2 ? -side0 : lx > 0 ? -1 : 1, free = room(side) - 4.4; if (free < 2.4) return;
    const wide = Math.min(4, Math.floor(free / 2.4)) * 1.2; blocks.push({ s: bt.s, x: side * (W - 0.2 - wide), w: wide, d: 0.7, h: 1.9, side }); lastB = bt.s; side0 = side;       // w und d sind halbe Maße
  });
  tr.pads = pads; tr.blocks = blocks; tr.posts = posts;
}

function placeCheckpoints(tr) {
  const cps = []; let lastS = 0; const good = [...tr.secs.map(s => s.s0), ...tr.elems.filter(e => e.type === E.DROP).map(e => e.s0 - 8)];       // am liebsten zu Beginn eines Abschnitts und vor den großen Sprüngen
  for (let i = 50; i < tr.n; i++) {
    const s = i * DS; if (s > tr.len - 350) break;
    const gapT = (s - lastS) / tr.v[i]; if (gapT < 8) continue;
    // ruhige Stelle: gerade, eben, genug Platz bis zum nächsten Kunststück
    let ok = Math.abs(tr.a[i]) < 12 && !tr.el[i] && tr.ny[i] > 0.93; const ahead = Math.floor(tr.v[i] * 1.6 / DS); for (let q = -12; ok && q < ahead; q++) { const c = clamp(i + q, 0, tr.n - 1); if (tr.gap[c] || tr.air[c] || (q < 10 && tr.el[c] && tr.el[c] !== E.DROP) || (q > 0 && tr.el[c] === E.LOOP && q < ahead / 2)) ok = false; }
    const wish = good.some(q => Math.abs(q - s) < 8); if (!ok || (gapT < 16 && !wish)) { if (gapT > 24 && !tr.el[i] && !tr.air[i]) ok = true; else continue; }
    if (!ok) continue; cps.push(s); lastS = s;
  }
  tr.cps = cps;
}

// Sucht Stellen, an denen sich die Strecke selbst durchdringt
function findCrossing(tr, keyAt) {
  const cell = 26, grid = new Map(), stepI = 4;
  for (let i = 0; i < tr.n; i += stepI) {
    const cx = Math.floor(tr.px[i] / cell), cy = Math.floor(tr.py[i] / cell), cz = Math.floor(tr.pz[i] / cell);
    for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) {
      const L = grid.get(`${cx + x},${cy + y},${cz + z}`); if (!L) continue;
      for (const j of L) {
        if (i - j < 22) continue; const dx = tr.px[j] - tr.px[i], dy = tr.py[j] - tr.py[i], dz = tr.pz[j] - tr.pz[i];
        const n = Math.abs(dx * tr.nx[i] + dy * tr.ny[i] + dz * tr.nz[i]), b = Math.abs(dx * tr.bx[i] + dy * tr.by[i] + dz * tr.bz[i]), a = Math.abs(dx * tr.tx[i] + dy * tr.ty[i] + dz * tr.tz[i]);
        if (n < 7.5 && b < (tr.w[i] + tr.w[j]) / 2 + 1.2 && a < 7) return { i, j, key: keyAt(i) || keyAt(j) };
      }
    }
    const key = `${cx},${cy},${cz}`; if (!grid.has(key)) grid.set(key, []); grid.get(key).push(i);
  }
  return null;
}
