// Musik und Geräusche. Die Musik hängt am Auto: Was man hört, ist immer genau das, worüber man gerade fährt.
// Ob der Song dabei schneller und langsamer wird, ist einstellbar, siehe tape.js.
import { clamp } from './dmath.js?v=5844965f';

const clampNum = (x, a, b) => clamp(Number.isFinite(x) ? x : 0.02, a, b);
// Anschläge im Song: Stellen, an denen es plötzlich lauter oder heller wird. Als Abtastwert, für das Tonband
export function onsets(pcm, sr, min = 0.55) {
  const hop = Math.round(sr * 0.003), n = Math.floor(pcm.length / 2 / hop), hf = new Float32Array(n), lf = new Float32Array(n); let p = 0, sum = 0;
  for (let i = 0, q = 0; i < n; i++) { let a = 0, b = 0; for (let k = 0; k < hop; k++, q += 2) { const x = pcm[q] + pcm[q + 1]; a += Math.abs(x - p); b += Math.abs(x); p = x; } hf[i] = a / hop; lf[i] = b / hop; sum += hf[i]; }
  const fh = sum / n * 0.15 + 1, d = new Float32Array(n), W = 9;
  const rise = (e, f, i) => { let m = 0; for (let k = i - W; k < i - 1; k++) m += e[k]; return Math.log((Math.max(e[i], (e[i] + (e[i + 1] || 0)) / 2) + f) / (m / (W - 1) + f)); };
  for (let i = W; i < n; i++) d[i] = Math.max(rise(hf, fh, i), rise(lf, fh * 6, i) * 0.9);
  const out = []; let last = -99; for (let i = W; i < n; i++) { if (d[i] < min) continue; let top = true; for (let k = Math.max(0, i - 8); k <= i + 8 && k < n; k++) if (d[k] > d[i] || (d[k] === d[i] && k < i)) { top = false; break; } if (!top) continue; let s = i; while (s > i - 5 && d[s - 1] > d[i] * 0.4) s--; if (s - last < 14) continue; last = s; out.push(s * hop); }
  return Float64Array.from(out);
}

export class Sound {
  constructor() { this.vol = { music: 0.9, fx: 0.7 }; this.mode = 'folgt'; this.ratio = 1; }
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const C = window.AudioContext || window.webkitAudioContext; if (!C) return; let c; try { c = new C({ latencyHint: 'interactive', sampleRate: 44100 }); } catch { c = new C(); } this.ctx = c; try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* nur Safari */ }
    this.out = c.createDynamicsCompressor(); this.out.threshold.value = -8; this.out.ratio.value = 5; this.out.connect(c.destination);
    this.mg = c.createGain(); this.lp = c.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.frequency.value = 20000; this.lp.Q.value = 0.8; this.lp.connect(this.mg); this.mg.connect(this.out);
    this.fg = c.createGain(); this.fg.connect(this.out);
    const n = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = n.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; this.noise = n;
    // Motor aus zwei Schwingungen, dazu Fahrtwind und Reifen
    const eg = this.eg = c.createGain(); eg.gain.value = 0; const ef = this.ef = c.createBiquadFilter(); ef.type = 'lowpass'; ef.frequency.value = 400; ef.Q.value = 3; ef.connect(eg); eg.connect(this.fg);
    this.e1 = c.createOscillator(); this.e1.type = 'sawtooth'; this.e2 = c.createOscillator(); this.e2.type = 'square'; const g2 = c.createGain(); g2.gain.value = 0.4; this.e1.connect(ef); this.e2.connect(g2); g2.connect(ef); this.e1.start(); this.e2.start();
    const loop = (type, f, q) => { const s = c.createBufferSource(); s.buffer = n; s.loop = true; const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; const g = c.createGain(); g.gain.value = 0; s.connect(b); b.connect(g); g.connect(this.fg); s.start(); return { g, b }; };
    this.wind = loop('bandpass', 700, 0.5); this.skid = loop('bandpass', 1900, 2.5); this.applyVol(); this.prime();
  }
  applyVol() { if (!this.ctx) return; const t = this.ctx.currentTime; this.mg.gain.setTargetAtTime(this.vol.music, t, 0.03); this.fg.gain.setTargetAtTime(this.vol.fx, t, 0.03); }

  // ---- Song ----
  // wav: 16 Bit Stereo aus worker.js, beats: Schläge in Sekunden auf der Zeitachse der Datei
  load(wav, beats) { this.song = { wav, beats: Float64Array.from(beats) }; this.sent = null; this.on = false; this.rep = null; this.prime(); }
  async prime() {
    if (!this.ctx || !this.song || this.sent === this.song) return; const c = this.ctx, song = this.song;
    try { await (this.mod ||= c.audioWorklet.addModule(new URL('./tape.js?v=5844965f', import.meta.url))); } catch (e) { console.warn('Tonband:', e); this.mod = null; return; }
    if (this.song !== song || this.sent === song) return;
    if (!this.tape) { this.tape = new AudioWorkletNode(c, 'tape', { numberOfInputs: 0, outputChannelCount: [2] }); this.tape.port.onmessage = e => { this.rep = e.data; }; this.tape.connect(this.lp); }
    const v = new DataView(song.wav), pcm = new Int16Array(song.wav.slice(44)); const sr = v.getUint32(24, true), hits = song.hits ||= onsets(pcm, sr); this.tape.port.postMessage({ pcm, sr, beats: song.beats, hits, mode: this.mode }, [pcm.buffer]); this.sent = song; if (this.want !== undefined) { const w = this.want; this.want = undefined; this.play(w); }
  }
  post(m) { this.tape?.port.postMessage(m); }
  // 'folgt': Tempo wie das Auto, 'platte': auch die Tonhöhe, 'original': fast immer das Tempo des Songs. Siehe tape.js
  setMode(k) { this.mode = k; this.post({ mode: k }); }
  cue() { this.prime(); this.on = false; this.rep = null; this.want = undefined; this.post({ stop: 1 }); this.quiet(); }        // still sein bis zum Start
  play(at) { if (this.sent !== this.song || !this.song) { this.want = at; this.prime(); return; } this.on = true; this.rep = null; this.post({ go: at }); this.applyVol(); this.filter(false, 0.01); }
  pause() { this.on = false; this.want = undefined; this.post({ stop: 1 }); this.quiet(); }
  resume() { this.on = true; this.post({ cont: 1 }); }
  jump(at) { if (!this.song) return; this.on = true; this.rep = null; this.post({ jump: at }); }
  fade(sec) { if (!this.ctx) return; const t = this.ctx.currentTime; this.mg.gain.cancelScheduledValues(t); this.mg.gain.setTargetAtTime(0, t, sec / 3); this.on = false; const s = this.song; this.post({ sync: null }); clearTimeout(this.ft); this.ft = setTimeout(() => { if (!this.on && this.song === s) this.post({ stop: 1 }); }, sec * 1000 + 100); }
  // Uhr des Tongeräts. Sie springt in Stufen, darum wird sie an der Uhr des Browsers geglättet.
  clock() { const n = performance.now() / 1000, d = this.ctx.currentTime - n; this.off = this.off === undefined || Math.abs(d - this.off) > 0.08 ? d : Math.max(d, this.off - (n - this.offT) * 0.002); this.offT = n; return n + this.off; }
  latency() { return clampNum(this.ctx.outputLatency || this.ctx.baseLatency || 0.02, 0, 0.35); }
  // target: Songzeit am Ort des Autos, ratio: Autotempo geteilt durch Solltempo
  sync(target, ratio, dt) {
    if (!this.on || !this.tape) return; this.ratio += (ratio - this.ratio) * (1 - Math.exp(-(this.mode === 'original' ? 9 : 16) * dt));
    this.post({ sync: { t: target, r: this.ratio, at: this.clock(), lat: this.latency() - 0.016 } });
  }
  // Songzeit, die gerade aus dem Lautsprecher kommt
  heard() { const p = this.rep; return p && this.on ? p.a + (this.clock() - p.at - this.latency()) * p.rate : null; }
  filter(closed, t = 0.12) { if (this.ctx && this.closed !== closed) { this.closed = closed; this.lp.frequency.cancelScheduledValues(this.ctx.currentTime); this.lp.frequency.setTargetAtTime(closed ? 900 : 20000, this.ctx.currentTime, t); } }

  // ---- Geräusche ----
  engine(car, gas) {
    if (!this.ctx) return; const t = this.ctx.currentTime, v = car.speed, gear = [0, 26, 44, 62, 80, 200], g = gear.findIndex((x, i) => v < gear[i + 1]), k = (v - gear[g]) / (gear[g + 1] - gear[g]), f = 48 + k * 62 + g * 9 + (car.ground ? 0 : 22);
    this.e1.frequency.setTargetAtTime(f, t, 0.04); this.e2.frequency.setTargetAtTime(f / 2, t, 0.04); this.ef.frequency.setTargetAtTime(260 + v * 7 + (gas ? 260 : 0), t, 0.06); this.eg.gain.setTargetAtTime(0.028 + (gas ? 0.026 : 0), t, 0.08);
    this.wind.g.gain.setTargetAtTime(Math.min(0.11, (v / 100) ** 2 * 0.09) + (car.ground ? 0 : 0.03), t, 0.1); this.wind.b.frequency.setTargetAtTime(420 + v * 9, t, 0.1); const slip = car.drifting ? Math.min(1, Math.abs(car.slip) / 16) : 0; this.skid.b.frequency.setTargetAtTime(car.scrape ? 2300 : 1050 + slip * 500, t, 0.05); this.skid.g.gain.setTargetAtTime(car.scrape ? 0.16 : slip * 0.24, t, 0.04);
  }
  quiet() { if (!this.ctx) return; const t = this.ctx.currentTime; for (const g of [this.eg, this.wind.g, this.skid.g]) g.gain.setTargetAtTime(0, t, 0.08); }
  tone(f, len, vol, type = 'sine', slide = 1, when = 0) { if (!this.ctx) return; const c = this.ctx, t = c.currentTime + when, o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); if (slide !== 1) o.frequency.exponentialRampToValueAtTime(f * slide, t + len); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0005, t + len); o.connect(g); g.connect(this.fg); o.start(t); o.stop(t + len + 0.02); }
  hiss(len, vol, f0, f1, q = 1) { if (!this.ctx) return; const c = this.ctx, t = c.currentTime, s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.noise; b.type = 'bandpass'; b.Q.value = q; b.frequency.setValueAtTime(f0, t); b.frequency.exponentialRampToValueAtTime(f1, t + len); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0005, t + len); s.connect(b); b.connect(g); g.connect(this.fg); s.start(t, Math.random()); s.stop(t + len); }
  note(key, mode, step) { const sc = mode ? [0, 2, 4, 7, 9] : [0, 3, 5, 7, 10], n = clamp(step, 0, 14); return 261.63 * 2 ** ((key + sc[n % 5] + 12 * Math.floor(n / 5)) / 12); }
}
