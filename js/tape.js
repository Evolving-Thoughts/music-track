// Das Tonband: spielt den Song im Audio-Thread und hält ihn genau am Auto, ohne dass man es dem Klang anhört.
//  * Das Tempo weicht nie mehr als ein paar Prozent vom Original ab. Kleine Unterschiede gleicht das Band aus, indem es
//    an gut passenden Stellen kurz überblendet. Die Tonhöhe bleibt, und ohne Abweichung läuft das Original unverändert.
//  * Bleibt das Auto hängen, wird der Song nicht langsam: Er hält den letzten Schlag im Takt fest, bis es weitergeht.
//    Gesprungen wird immer nur um ganze Schläge.
//
// Drei Arten, umschaltbar beim Fahren:
//  'folgt'    Jede Stelle der Straße gehört fest zu einer Stelle im Song. Langsames Auto, langsamer Song. Die Tonhöhe bleibt:
//             Zwischen zwei Anschlägen wird Klang wiederholt oder ausgelassen, die Anschläge selbst klingen unverändert.
//             Erst wenn das Auto fast steht, sinkt auch die Tonhöhe und der Song läuft aus wie eine Platte.
//  'platte'   Genauso fest, aber wie ein Plattenspieler: Langsamer heißt auch tiefer, rückwärts heißt rückwärts.
//  'original' Der Song behält sein Tempo, wie oben beschrieben.
const PRE = 0.005, HOLD = 0.038, FADE = 0.016, SINK = 0.6;       // so viel vor und nach einem Anschlag bleibt unangetastet
const SLIP = 0.012, SEEK = 0.009, MAX = 0.08;
class Tape extends AudioWorkletProcessor {
  constructor() { super(); this.on = false; this.R = this.A = 0; this.R2 = -1; this.xf = 0; this.tgt = null; this.rate = 1; this.vol = 0; this.goal = 0; this.n = 0; this.bi = 0; this.mode = 'folgt'; this.oi = 0; this.lv = this.pit = 1; this.es = this.age = 0; this.port.onmessage = e => this.msg(e.data); }
  msg(m) {
    if (m.pcm) { this.d = m.pcm; this.sr = m.sr; this.len = m.pcm.length >> 1; this.step = m.sr / sampleRate; this.beats = m.beats; this.hits = m.hits || []; this.on = false; this.vol = this.goal = 0; this.tgt = null; }
    if (m.beats && this.d) this.beats = m.beats;
    if (m.mode) this.setMode(m.mode);
    if (m.go !== undefined || m.jump !== undefined || m.mode) this.es = 0;
    if (m.go !== undefined && this.d) { this.A = this.R = Math.max(0, Math.round(m.go * this.sr)); this.xf = 0; this.R2 = -1; this.tgt = null; this.rate = 1; this.age = 0; this.on = true; this.goal = 1; this.seekBeat(); }
    if (m.jump !== undefined && this.d) { this.A = Math.max(0, m.jump * this.sr); this.fade(Math.round(this.A), 0.03); this.on = true; this.goal = 1; this.seekBeat(); }
    if (m.stop) { this.goal = 0; this.stopping = true; this.tgt = null; } else if (m.go !== undefined || m.jump !== undefined || m.cont) { this.stopping = false; if (m.cont) { this.on = !!this.d; this.goal = 1; this.tgt = null; } }
    if (m.sync !== undefined) this.tgt = m.sync;                // { t: Songzeit am Auto, r: Autotempo durch Solltempo, at: Uhrzeit des Tongeräts, lat: Laufzeit bis zum Ohr }
  }
  setMode(k) { if (k === this.mode) return; const was = this.mode; this.mode = k; if (!this.d) return; if (was === 'platte') { this.R = Math.round(this.A); this.xf = 0; } else if (this.on) this.fade(Math.round(this.A), 0.02); this.seekBeat(); }
  seekBeat() { const B = this.beats, s = this.A / this.sr; let a = 0, b = B.length; while (a < b) { const m = (a + b) >> 1; if (B[m] <= s + 0.005) a = m + 1; else b = m; } this.bi = a; }
  fade(to, sec) { this.R2 = this.R; this.R = to; this.xn = this.xf = Math.max(32, Math.round(sec * sampleRate)); }
  // sucht in der Nähe von c die Stelle, die sich am glattesten an das gerade Gespielte anschließt
  match(c, W = 1100, lo = -1e9, hi = 1e9, sec = SEEK) {
    const d = this.d, S = Math.round(sec * this.sr), r0 = Math.round(this.R); c = Math.round(c); if (r0 + W >= this.len || r0 < 0) return c; let best = -2, bo = 0;
    const sc = (o, st) => { const q = c + o; if (q < 0 || q + W >= this.len || q < lo || q > hi) return -3; let xy = 0, xx = 1, yy = 1; for (let i = 0; i < W; i += st) { const x = d[(r0 + i) * 2] + d[(r0 + i) * 2 + 1], y = d[(q + i) * 2] + d[(q + i) * 2 + 1]; xy += x * y; xx += x * x; yy += y * y; } return xy / Math.sqrt(xx * yy) - Math.abs(o) / S * 0.03; };
    for (let o = -S; o <= S; o += 5) { const v = sc(o, 6); if (v > best) { best = v; bo = o; } }
    const m = bo; best = -2; for (let o = m - 5; o <= m + 5; o++) { const v = sc(o, 3); if (v > best) { best = v; bo = o; } } return c + bo;
  }
  read(p, ch) { if (this.step !== 1) return this.soft(p, ch); const i = p | 0; return i >= 0 && i < this.len ? this.d[i * 2 + ch] : 0; }
  // Wie schnell läuft der Song, wenn er fest an der Straße hängt?
  coupled(N) {
    const g = this.tgt, sr = this.sr; let rate = 1; this.age += N / sampleRate;
    if (g) {
      const T = g.t + g.r * (Math.min(0.25, currentTime - g.at) + g.lat), rec = this.mode === 'platte', lim = this.age < 1.5 ? 0.1 : 0.5; let e = T - this.A / sr;
      if (Math.abs(e) > 0.4) { this.A = Math.max(0, T * sr); this.fade(Math.round(this.A), 0.02); e = this.es = 0; }
      if (rec) e = this.es += (e - this.es) * (1 - Math.exp(-N / sampleRate / 0.14));              // sonst hörte man kleine Ruckler im Bild als Zittern der Tonhöhe
      rate = Math.max(rec && g.r < -0.05 ? -1.5 : 0, Math.min(1.8, g.r + Math.max(-lim, Math.min(lim, e * (rec ? 2.5 : 4))))); this.err = e;
    }
    const was = this.rate; this.rate += (rate - was) * (1 - Math.exp(-N / sampleRate / 0.045)); return was;
  }
  // Tonhöhe halten: entscheidet, ob an eine andere Stelle übergeblendet wird. Anschläge kommen genau dann, wenn das Auto dort ist
  stretch(r) {
    const H = this.hits, sr = this.sr, ms = sr / 1000, A = this.A, R = this.R, off = R - A, pre = PRE * sr; let i = this.oi;
    while (i < H.length && H[i] - pre <= R) i++; while (i > 0 && H[i - 1] - pre > R) i--; this.oi = i;
    const U = i < H.length ? H[i] - pre : Infinity, lo = i > 0 ? H[i - 1] + HOLD * sr : 0;
    if (A >= U) { if (U - R > 4 * ms) this.fade(Math.round(U), 0.004); return; }                  // Auto ist schon am Anschlag: sofort hin
    const X = FADE * sr;
    if (U - R <= X + ms) {                                                                         // Anschlag steht bevor, das Auto braucht noch
      const w = (U - A) / Math.max(0.04, r) - (U - R), room = R - lo; if (w < 7 * ms) return;
      if (room > 14 * ms) { const J = Math.max(12 * ms, Math.min(w, room, 120 * ms)), q = Math.max(12 * ms, J * 0.45); this.fade(this.match(R - (J + q) / 2, 1100, lo, R - 7 * ms, (J - q) / 2 / sr + 0.003), FADE); }
      else if (w > 30 * ms) this.fade(this.match(R - Math.min(w, 60 * ms), 1100, 0, R - 7 * ms), FADE);
    } else if (off > 45 * ms) { const c = Math.max(lo, A - 20 * ms); if (R - c > 20 * ms) this.fade(this.match(c, 1100, lo, R - 8 * ms, 0.018), FADE); }
    else if (off < -35 * ms && R > lo) { const c = A + 15 * ms; if (c < U - 10 * ms) this.fade(this.match(c, 1100, R, U), 0.012); }
  }
  // zwischen zwei Abtastwerten lesen
  soft(p, ch) { const d = this.d, i = Math.floor(p), f = p - i; if (i < 1 || i + 2 >= this.len) return 0; const a = d[(i - 1) * 2 + ch], b = d[i * 2 + ch], c = d[(i + 1) * 2 + ch], e = d[(i + 2) * 2 + ch]; return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - e + f * (3 * (b - c) + e - a))); }
  report(N) { if (this.stopping && this.vol === 0) this.on = false; if (++this.n % 8 === 0) this.port.postMessage({ a: this.A / this.sr, r: this.R / this.sr, at: currentTime + N / sampleRate, rate: this.rate, err: this.err || 0 }); return true; }
  process(_, outs) {
    const o = outs[0], L = o[0], R = o[1] || o[0], N = L.length; if (!this.on || !this.d) return true;
    if (this.mode !== 'original') {
      const rec = this.mode === 'platte', was = this.coupled(N), now = this.rate, k = 1 / 32768, dv = 1 / (0.03 * sampleRate), q = Math.min(1, Math.abs(now) / 0.12), lv0 = this.lv, lv1 = this.lv += (q * q * (3 - 2 * q) - lv0) * 0.12;
      const p0 = rec ? was : this.pit, p1 = this.pit = rec ? now : Math.min(1, now / SINK), one = this.step * p0 === 1 && this.step * p1 === 1;       // so schnell läuft der Tonkopf
      if (rec) this.R = this.A; else { this.A += now * this.step * N; if (!this.xf) this.stretch(p1 > 0.02 ? now / p1 : SINK); }
      for (let i = 0; i < N; i++) {
        const inc = one ? 1 : this.step * (p0 + (p1 - p0) * i / N), whole = one && Number.isInteger(this.R); let l, r; if (whole) { l = this.read(this.R, 0); r = this.read(this.R, 1); } else { l = this.soft(this.R, 0); r = this.soft(this.R, 1); } this.R += inc;
        if (this.xf) { const x = this.xf / this.xn, w = x * x * (3 - 2 * x); l = l * (1 - w) + this.soft(this.R2, 0) * w; r = r * (1 - w) + this.soft(this.R2, 1) * w; this.R2 += inc; this.xf--; }
        if (this.vol !== this.goal) this.vol = this.vol < this.goal ? Math.min(this.goal, this.vol + dv) : Math.max(this.goal, this.vol - dv);
        const v = k * this.vol * (lv0 + (lv1 - lv0) * i / N); L[i] = l * v; R[i] = r * v;
      }
      if (rec) this.A = Math.max(0, this.R); return this.report(N);
    }
    const g = this.tgt, sr = this.sr; let rate = 1;
    if (g) {
      const T = g.t + g.r * (Math.min(0.25, currentTime - g.at) + g.lat), e = T - this.A / sr;
      if (g.r > 0.8 && g.r < 1.25) { const m = Math.abs(e) > 0.09 ? MAX * 1.35 : MAX; rate = Math.max(1 - m, Math.min(1 + m, g.r + e * 1.6)); }
      // Schlag überfahren: Liegt das Auto mehr als einen halben Schlag daneben, um ganze Schläge springen
      const B = this.beats; if (this.bi < B.length && this.A / sr >= B[this.bi]) { const b = this.bi++, len = (B[Math.min(B.length - 1, b + 1)] - B[Math.max(0, b - 1)]) / (Math.min(B.length - 1, b + 1) - Math.max(0, b - 1)) || 0.5, n = Math.round(e / len); if (n) { const to = Math.max(0, Math.min(B.length - 1, b + n)); if (to !== b) { this.A = B[to] * sr + (this.A - B[b] * sr); this.fade(this.match(this.A), 0.012); this.bi = to + 1; } } }
      this.err = e;
    }
    this.rate += (rate - this.rate) * 0.02; this.A += this.rate * this.step * N;
    const off = this.A - N * this.step - this.R; this.wait = (this.wait || 0) - N; if (!this.xf && this.wait <= 0 && Math.abs(off) > SLIP * sr) { this.fade(this.match(this.A - N * this.step + Math.sign(off) * 0.005 * sr), 0.012); this.wait = 0.04 * sampleRate; }
    const k = 1 / 32768, dv = 1 / (0.03 * sampleRate);
    for (let i = 0; i < N; i++) {
      let l = this.read(this.R, 0), r = this.read(this.R, 1); this.R += this.step;
      if (this.xf) { const q = this.xf / this.xn, w = q * q * (3 - 2 * q); l = l * (1 - w) + this.read(this.R2, 0) * w; r = r * (1 - w) + this.read(this.R2, 1) * w; this.R2 += this.step; this.xf--; }
      if (this.vol !== this.goal) this.vol = this.vol < this.goal ? Math.min(this.goal, this.vol + dv) : Math.max(this.goal, this.vol - dv);
      L[i] = l * k * this.vol; R[i] = r * k * this.vol;
    }
    return this.report(N);
  }
}
registerProcessor('tape', Tape);
