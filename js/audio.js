// Musik und Geräusche. Die Musik hängt am Auto: Ist es schneller als der Song, läuft auch der Song schneller,
// ohne dass sich die Tonhöhe ändert. So fällt der Drop immer genau auf die Landung.
import { clamp } from './dmath.js?v=97a1be14';

export class Sound {
  constructor() { this.vol = { music: 0.9, fx: 0.7 }; this.follow = true; }
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const C = window.AudioContext || window.webkitAudioContext; if (!C) return; const c = this.ctx = new C({ latencyHint: 'interactive' });
    this.out = c.createDynamicsCompressor(); this.out.threshold.value = -8; this.out.ratio.value = 5; this.out.connect(c.destination);
    this.mg = c.createGain(); this.lp = c.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.frequency.value = 20000; this.lp.Q.value = 0.8; this.lp.connect(this.mg); this.mg.connect(this.out);
    this.fg = c.createGain(); this.fg.connect(this.out);
    const n = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = n.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; this.noise = n;
    // Motor aus zwei Schwingungen, dazu Fahrtwind und Reifen
    const eg = this.eg = c.createGain(); eg.gain.value = 0; const ef = this.ef = c.createBiquadFilter(); ef.type = 'lowpass'; ef.frequency.value = 400; ef.Q.value = 3; ef.connect(eg); eg.connect(this.fg);
    this.e1 = c.createOscillator(); this.e1.type = 'sawtooth'; this.e2 = c.createOscillator(); this.e2.type = 'square'; const g2 = c.createGain(); g2.gain.value = 0.4; this.e1.connect(ef); this.e2.connect(g2); g2.connect(ef); this.e1.start(); this.e2.start();
    const loop = (type, f, q) => { const s = c.createBufferSource(); s.buffer = n; s.loop = true; const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; const g = c.createGain(); g.gain.value = 0; s.connect(b); b.connect(g); g.connect(this.fg); s.start(); return { g, b }; };
    this.wind = loop('bandpass', 700, 0.5); this.skid = loop('bandpass', 1900, 2.5); this.applyVol();
  }
  applyVol() { if (!this.ctx) return; const t = this.ctx.currentTime; this.mg.gain.setTargetAtTime(this.vol.music, t, 0.03); this.fg.gain.setTargetAtTime(this.vol.fx, t, 0.03); }

  load(wav) {
    this.drop(); const el = this.el = new Audio(); el.preservesPitch = el.mozPreservesPitch = el.webkitPreservesPitch = true; el.preload = 'auto'; this.url = URL.createObjectURL(new Blob([wav], { type: 'audio/wav' })); el.src = this.url;
    this.wired = false; this.rate = 1; this.ratio = 1; this.on = false;
  }
  wire() { if (!this.wired && this.el && this.ctx) { this.src = this.ctx.createMediaElementSource(this.el); this.src.connect(this.lp); this.wired = true; } }
  drop() { if (this.el) { this.el.pause(); this.src?.disconnect(); URL.revokeObjectURL(this.url); this.el.removeAttribute('src'); this.el = null; this.src = null; } }

  // Safari spielt nur ab, was schon einmal in einem Klick angespielt wurde. Darum hier kurz an und gleich wieder aus.
  cue(at) { this.wire(); if (this.el) { this.el.play().catch(() => {}); this.el.pause(); this.el.currentTime = Math.max(0, at); this.on = false; } }
  play(at) { this.wire(); if (!this.el) return; if (at !== undefined && Math.abs(this.el.currentTime - at) > 0.03) this.el.currentTime = Math.max(0, at); this.el.playbackRate = this.rate = 1; this.ratio = 1; this.on = true; this.el.play().catch(() => { this.on = false; }); this.applyVol(); this.filter(false, 0.01); }
  pause() { this.on = false; this.el?.pause(); this.quiet(); }
  resume() { if (this.el) { this.on = true; this.el.play().catch(() => {}); } }
  jump(at) { if (!this.el) return; this.el.currentTime = Math.max(0, at); this.ratio = 1; if (this.ctx) { const t = this.ctx.currentTime, g = this.mg.gain; g.cancelScheduledValues(t); g.setValueAtTime(0, t); g.linearRampToValueAtTime(this.vol.music, t + 0.18); } if (!this.on) this.resume(); }
  fade(sec) { if (!this.ctx) { this.pause(); return; } const t = this.ctx.currentTime, el = this.el; this.mg.gain.cancelScheduledValues(t); this.mg.gain.setTargetAtTime(0, t, sec / 3); setTimeout(() => { if (this.el === el && !this.on) el?.pause(); }, sec * 1000 + 100); this.on = false; }

  // target: Songzeit am Ort des Autos, ratio: Autotempo geteilt durch Solltempo
  sync(target, ratio, dt) {
    const el = this.el; if (!el || !this.on) return; this.ratio += (ratio - this.ratio) * (1 - Math.exp(-3.2 * dt)); if (!this.follow) { if (el.playbackRate !== 1) el.playbackRate = 1; return; }
    if (target > (el.duration || 1e9) - 0.15) return;
    const lat = this.ctx ? (this.ctx.outputLatency || 0.02) : 0.02, e = target + lat * this.ratio - el.currentTime;
    if (this.ratio < 0.3 && e < -0.12) { if (!el.paused) el.pause(); return; } if (el.paused && !el.ended) el.play().catch(() => {});
    if (Math.abs(e) > 0.7 && !el.seeking) { this.jump(target + lat); return; }
    this.acc = (this.acc || 0) + dt; if (this.acc < 0.09) return; this.acc = 0;
    const r = Math.round(clamp(this.ratio + clamp(e * 1.1, -0.22, 0.22), 0.5, 1.6) * 100) / 100; if (Math.abs(r - this.rate) >= 0.01) { this.rate = r; el.playbackRate = r; }
  }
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
