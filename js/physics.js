// Fahrphysik. Läuft in festen Schritten von 1/120 s, damit Zeiten auf jedem Rechner vergleichbar sind.
// Das Auto lebt frei im Raum: Es klebt nicht an der Strecke, sondern wird von Fliehkraft und
// Schwerkraft gehalten, hebt an Kuppen ab und fällt herunter, wenn es die Straße verpasst.
import { clamp } from './dmath.js';
import { G, DS, E } from './track.js';

export const STEP = 1 / 120;
const STEER_A = 41, GRIP = 64, GRIP_DRIFT = 27, DOWN = 7, ASSIST = 0.36, HALF_CAR = 1.15;

export function frame(tr, s, o = {}) {
  const q = clamp(s / DS, 0, tr.n - 1.001), i = Math.floor(q), f = q - i, j = i + 1, a = Math.max(0, i - 1), b = Math.min(tr.n - 1, i + 2);
  const c0 = f * (-0.5 + f * (1 - 0.5 * f)), c1 = 1 + f * f * (-2.5 + 1.5 * f), c2 = f * (0.5 + f * (2 - 1.5 * f)), c3 = f * f * (-0.5 + 0.5 * f), g = 1 - f;
  o.px = tr.px[a] * c0 + tr.px[i] * c1 + tr.px[j] * c2 + tr.px[b] * c3; o.py = tr.py[a] * c0 + tr.py[i] * c1 + tr.py[j] * c2 + tr.py[b] * c3; o.pz = tr.pz[a] * c0 + tr.pz[i] * c1 + tr.pz[j] * c2 + tr.pz[b] * c3;
  let x = tr.tx[i] * g + tr.tx[j] * f, y = tr.ty[i] * g + tr.ty[j] * f, z = tr.tz[i] * g + tr.tz[j] * f, l = Math.sqrt(x * x + y * y + z * z); o.tx = x /= l; o.ty = y /= l; o.tz = z /= l;
  let u = tr.nx[i] * g + tr.nx[j] * f, v = tr.ny[i] * g + tr.ny[j] * f, w = tr.nz[i] * g + tr.nz[j] * f; const d = u * x + v * y + w * z; u -= d * x; v -= d * y; w -= d * z; l = Math.sqrt(u * u + v * v + w * w); o.nx = u /= l; o.ny = v /= l; o.nz = w /= l;
  o.bx = y * w - z * v; o.by = z * u - x * w; o.bz = x * v - y * u;
  o.i = i; o.k = f < 0.5 ? i : j; o.w = tr.w[i] * g + tr.w[j] * f; o.v = tr.v[i] * g + tr.v[j] * f; o.time = tr.time[i] * g + tr.time[j] * f;
  o.kg = ((tr.tx[j] - tr.tx[i]) * o.bx + (tr.ty[j] - tr.ty[i]) * o.by + (tr.tz[j] - tr.tz[i]) * o.bz) / DS;
  return o;
}
export const lateral = (c, f) => (c.px - f.px) * f.bx + (c.py - f.py) * f.by + (c.pz - f.pz) * f.bz;

export class Car {
  constructor(tr) { this.tr = tr; this.fr = {}; this.events = []; this.restart(); }
  restart() {
    Object.assign(this, { t: 0, tick: 0, pad: 0, blk: 0, cp: 0, combo: 0, best: 0, hits: 0, falls: 0, boostV: 0, driftT: 0, steer: 0, done: false, splits: [], cpSpeed: [], gone: new Set(), got: new Set(), topSpeed: 0, airMax: 0 });
    this.place(6, 0);
  }
  place(s, speed) {
    const f = frame(this.tr, s, this.fr); this.s = s; this.x = 0; this.h = 0;
    this.px = f.px; this.py = f.py; this.pz = f.pz; this.fx = f.tx; this.fy = f.ty; this.fz = f.tz; this.nx = f.nx; this.ny = f.ny; this.nz = f.nz;
    this.ux = f.tx * speed; this.uy = f.ty * speed; this.uz = f.tz * speed; this.ground = true; this.airT = 0; this.lost = false; this.steer = 0; this.boostV = 0; this.driftT = 0; this.combo = 0; this.slip = 0;
  }
  respawn() {
    const n = this.cp; this.falls++; let s = 6, v = 0; if (n > 0) { s = this.tr.cps[n - 1]; v = Math.max(this.cpSpeed[n - 1], frame(this.tr, s, this.fr).v * 0.8); }
    this.place(s, v); while (this.pad > 0 && this.tr.pads[this.pad - 1].s > s) this.pad--; while (this.blk > 0 && this.tr.blocks[this.blk - 1].s > s) this.blk--; this.gone.clear();
    this.events.push({ type: 'respawn', s });
  }
  get speed() { return Math.sqrt(this.ux * this.ux + this.uy * this.uy + this.uz * this.uz); }

  step(inp) {
    if (this.done) return this.coast();
    const dt = STEP, tr = this.tr, f = this.fr; this.t = ++this.tick * dt;
    const want = clamp(inp.steer || 0, -1, 1), rate = (want === 0 || want * this.steer < 0 ? 9 : 5.5) * dt; this.steer += clamp(want - this.steer, -rate, rate);
    frame(tr, this.s, f);
    if (this.ground) this.drive(inp, dt, f); else this.fly(inp, dt, f);
    this.after(dt);
  }

  drive(inp, dt, f) {
    const tr = this.tr;
    // Blickrichtung in die Fahrbahnebene legen
    let d = this.fx * f.nx + this.fy * f.ny + this.fz * f.nz, x = this.fx - d * f.nx, y = this.fy - d * f.ny, z = this.fz - d * f.nz, l = Math.sqrt(x * x + y * y + z * z) || 1; x /= l; y /= l; z /= l;
    let rx = y * f.nz - z * f.ny, ry = z * f.nx - x * f.nz, rz = x * f.ny - y * f.nx;
    let vf = this.ux * x + this.uy * y + this.uz * z, vr = this.ux * rx + this.uy * ry + this.uz * rz;
    const sp = Math.abs(vf), stick = tr.stick[f.k], drift = !!inp.drift && sp > 25 && !stick, want0 = Math.abs(this.steer) < 0.05;
    // Lenken, dazu eine Lenkhilfe, die einen Teil der Kurve übernimmt
    const vt = this.ux * f.tx + this.uy * f.ty + this.uz * f.tz, om = this.steer * Math.min(2.3 * Math.min(1, sp / 7), STEER_A * (drift ? 1.45 : 1) / Math.max(1, sp)) * (vf < -0.5 ? -1 : 1) + vt * f.kg * (stick ? 1 : ASSIST);
    const c = Math.cos(om * dt), s = Math.sin(om * dt), qx = x * c + rx * s, qy = y * c + ry * s, qz = z * c + rz * s; rx = rx * c - x * s; ry = ry * c - y * s; rz = rz * c - z * s; x = qx; y = qy; z = qz;
    // in Kunststücken hält sich das Auto von selbst in Fahrtrichtung
    if (stick) { const q = 2.2 * dt; x += (f.tx - x) * q; y += (f.ty - y) * q; z += (f.tz - z) * q; l = Math.sqrt(x * x + y * y + z * z); x /= l; y /= l; z /= l; rx = y * f.nz - z * f.ny; ry = z * f.nx - x * f.nz; rz = x * f.ny - y * f.nx; }
    // Hände weg vom Lenkrad: Das Auto richtet sich langsam nach der Straße aus
    else if (want0 && vf > 5) { const q = 1.1 * dt; x += (f.tx - x) * q; y += (f.ty - y) * q; z += (f.tz - z) * q; l = Math.sqrt(x * x + y * y + z * z); x /= l; y /= l; z /= l; rx = y * f.nz - z * f.ny; ry = z * f.nx - x * f.nz; rz = x * f.ny - y * f.nx; }
    vf = this.ux * x + this.uy * y + this.uz * z; vr = this.ux * rx + this.uy * ry + this.uz * rz;
    // Motor: Die Musik gibt das Tempo vor
    const vmax = f.v * 1.005 + this.boostV; let a = 0;
    if (inp.brake && !drift) a = vf > 0.5 ? -46 : vf > -9 ? -14 : 0; else if (inp.gas) a = vf < vmax ? Math.min(36, (vmax - vf) * 1.7 + 2) : (vmax - vf) * 0.4; else a = -clamp(vf, -1, 1) * 4 - vf * 0.09;
    if (tr.boost[f.k] === 2 && vf < f.v * 1.08) { a = Math.max(a, 75); if (!this.onStrip) this.events.push({ type: 'strip' }); this.onStrip = true; } else this.onStrip = false;
    const gk = stick ? 0.45 : 1, gn = f.ny; vf += (a - G * gk * (y - gn * 0)) * dt; vr -= G * gk * ry * dt;
    const gr = (drift ? GRIP_DRIFT : GRIP) * dt; if (Math.abs(vr) <= gr) vr = 0; else vr -= Math.sign(vr) * gr; vf -= Math.min(Math.abs(vr), 14) * 0.16 * dt * Math.sign(vf);
    this.slip = vr;
    if (drift && Math.abs(vr) > 3) this.driftT += dt; else if (!drift) { if (this.driftT > 0.45) { const b = Math.min(8, this.driftT * 5); this.boostV = Math.min(16, this.boostV + b); this.events.push({ type: 'driftboost', b }); } this.driftT = 0; }
    this.drifting = drift && Math.abs(vr) > 3;
    this.ux = x * vf + rx * vr; this.uy = y * vf + ry * vr; this.uz = z * vf + rz * vr; this.fx = x; this.fy = y; this.fz = z;
    this.px += this.ux * dt; this.py += this.uy * dt; this.pz += this.uz * dt;
    this.locate(f);
    // Bleibt das Auto am Boden?
    const vn = this.ux * f.nx + this.uy * f.ny + this.uz * f.nz, off = Math.abs(this.x) > f.w / 2 + 0.3;
    const hold = (G * f.ny + DOWN + (tr.stick[f.k] ? 160 : 0)) * dt;
    if (tr.gap[f.k] || off || vn > hold) { this.ground = false; this.airT = 0; this.uy -= G * dt; return; }
    const v0 = this.speed; let ux = this.ux - vn * f.nx, uy = this.uy - vn * f.ny, uz = this.uz - vn * f.nz; const v1 = Math.sqrt(ux * ux + uy * uy + uz * uz) || 1, k = v0 / v1; this.ux = ux * k; this.uy = uy * k; this.uz = uz * k;
    this.px -= this.h * f.nx; this.py -= this.h * f.ny; this.pz -= this.h * f.nz; this.h = 0;
    this.rails(f, dt);
    const q = 1 - Math.exp(-18 * dt); this.lean(f.nx, f.ny, f.nz, q);
  }

  fly(inp, dt, f) {
    const tr = this.tr, h0 = this.h, x0 = this.x; this.airT += dt; this.uy -= G * dt;
    const as = this.steer * 15 * dt; this.ux += f.bx * as; this.uy += f.by * as * 0.2; this.uz += f.bz * as;
    this.px += this.ux * dt; this.py += this.uy * dt; this.pz += this.uz * dt; this.locate(f); this.slip = 0; this.drifting = false;
    // Hebt das Auto kurz ab, hält die Leitplanke trotzdem. Echte Sprünge haben keine.
    if (!this.lost && !tr.air[f.k] && this.h > -1.3 && this.h < 5 && Math.abs(x0) < f.w / 2 + 0.6) this.rails(f, dt); else this.scrape = false;
    // Nase folgt der Flugbahn, Unterboden richtet sich nach der Landefläche
    const v = this.speed || 1, q = 1 - Math.exp(-2.6 * dt); let x = this.fx + (this.ux / v - this.fx) * q, y = this.fy + (this.uy / v - this.fy) * q, z = this.fz + (this.uz / v - this.fz) * q; const l = Math.sqrt(x * x + y * y + z * z) || 1; this.fx = x / l; this.fy = y / l; this.fz = z / l;
    const up = Math.abs(this.h) < 40 && f.ny > 0.2 && !this.lost; this.lean(up ? f.nx : 0, up ? f.ny : 1, up ? f.nz : 0, 1 - Math.exp(-3 * dt));
    const inside = Math.abs(this.x) < f.w / 2 + 0.6, solid = !tr.gap[f.k] && inside;
    if (this.h <= 0 && solid && !this.lost) {
      if (h0 > -0.4 || this.h > -1.3) return this.land(f);
    }
    if (this.h < -1.3 || (this.h < 0 && !inside)) this.lost = true;
    if (this.h < -16 || Math.abs(this.x) > f.w / 2 + 45 || this.h > 130 || this.py < 1.5 || this.airT > 8) this.respawn();
  }

  land(f) {
    const vn = this.ux * f.nx + this.uy * f.ny + this.uz * f.nz, imp = Math.max(0, -vn); this.px -= this.h * f.nx; this.py -= this.h * f.ny; this.pz -= this.h * f.nz; this.h = 0;
    const loss = clamp((imp - 9) * 0.011, 0, 0.32), k = 1 - loss; this.ux = (this.ux - vn * f.nx) * k; this.uy = (this.uy - vn * f.ny) * k; this.uz = (this.uz - vn * f.nz) * k; this.ground = true;
    const good = this.airT > 0.7 && imp < 9; if (good) this.boostV = Math.min(16, this.boostV + 5); if (this.airT > this.airMax) this.airMax = this.airT;
    if (this.airT > 0.12) this.events.push({ type: 'land', imp, air: this.airT, good }); this.rails(f, STEP, true);
  }

  rails(f, dt, soft) {
    const lim = f.w / 2 - HALF_CAR, side = this.x > lim ? 1 : this.x < -lim ? -1 : 0; if (!side) { this.scrape = false; return; }
    const has = this.tr.rail[f.k] & (side > 0 ? 2 : 1); if (!has && !soft) return;
    const ov = this.x - side * lim; this.px -= ov * f.bx; this.py -= ov * f.by; this.pz -= ov * f.bz; this.x -= ov;
    const vb = (this.ux * f.bx + this.uy * f.by + this.uz * f.bz) * side;
    if (vb > 0) {
      const k = 1 - clamp(vb * 0.011, 0, 0.35), o = vb * 1.18 * side; this.ux = (this.ux - f.bx * o) * k; this.uy = (this.uy - f.by * o) * k; this.uz = (this.uz - f.bz * o) * k;
      const q = clamp(0.08 + vb * 0.03, 0, 0.7); let x = this.fx + (f.tx - this.fx) * q, y = this.fy + (f.ty - this.fy) * q, z = this.fz + (f.tz - this.fz) * q; const l = Math.sqrt(x * x + y * y + z * z); this.fx = x / l; this.fy = y / l; this.fz = z / l;
      if (vb > 3) { this.events.push({ type: 'rail', v: vb, side }); if (vb > 7) this.combo = 0; }
    }
    const k = 1 - 0.22 * dt; this.ux *= k; this.uy *= k; this.uz *= k; this.scrape = side;
  }

  lean(x, y, z, q) { x = this.nx + (x - this.nx) * q; y = this.ny + (y - this.ny) * q; z = this.nz + (z - this.nz) * q; const l = Math.sqrt(x * x + y * y + z * z); if (l > 1e-4) { this.nx = x / l; this.ny = y / l; this.nz = z / l; } }

  // nächster Punkt auf der Mittellinie, ausgehend vom letzten
  locate(f) {
    for (let q = 0; q < 3; q++) {
      const dx = this.px - f.px, dy = this.py - f.py, dz = this.pz - f.pz, ds = clamp(dx * f.tx + dy * f.ty + dz * f.tz, -3, 3); this.s = clamp(this.s + ds * 0.98, 0, this.tr.total - 4); frame(this.tr, this.s, f); if (ds < 0.002 && ds > -0.002) break;
    }
    const dx = this.px - f.px, dy = this.py - f.py, dz = this.pz - f.pz; this.x = dx * f.bx + dy * f.by + dz * f.bz; this.h = dx * f.nx + dy * f.ny + dz * f.nz;
    // Vor dem Start ist die Strecke zu Ende
    const back = dx * f.tx + dy * f.ty + dz * f.tz;
    if (this.s === 0 && back < 0) { this.px -= back * f.tx; this.py -= back * f.ty; this.pz -= back * f.tz; const v = Math.min(0, this.ux * f.tx + this.uy * f.ty + this.uz * f.tz); this.ux -= v * f.tx; this.uy -= v * f.ty; this.uz -= v * f.tz; }
  }

  after(dt) {
    const tr = this.tr; this.boostV *= Math.exp(-0.42 * dt); if (this.speed > this.topSpeed) this.topSpeed = this.speed;
    const near = this.h < 1.2 && !this.lost;
    while (this.pad < tr.pads.length && tr.pads[this.pad].s <= this.s) {
      const p = tr.pads[this.pad];
      if (this.s - p.s < 8) { if (near && Math.abs(this.x - p.x) < 2.3) { this.combo++; this.got.add(this.pad); this.hits = this.got.size; if (this.combo > this.best) this.best = this.combo; this.boostV = Math.min(16, this.boostV + 0.9 + Math.min(1, this.combo * 0.06)); this.events.push({ type: 'pad', i: this.pad, combo: this.combo, big: p.big }); } else { if (this.combo > 4) this.events.push({ type: 'miss', combo: this.combo }); this.combo = 0; } }
      this.pad++;
    }
    for (let i = this.blk; i < tr.blocks.length && tr.blocks[i].s < this.s + 3; i++) {
      const b = tr.blocks[i]; if (b.s < this.s - 4) { if (i === this.blk) this.blk++; continue; }
      if (!this.gone.has(i) && Math.abs(b.s - this.s) < 2.4 && Math.abs(b.x - this.x) < 2.1 && this.h < b.h) { this.gone.add(i); this.ux *= 0.68; this.uy *= 0.68; this.uz *= 0.68; this.combo = 0; this.events.push({ type: 'block', i }); }
    }
    if (this.lost) return;                       // im Fallen zählen weder Checkpoint noch Ziel
    while (this.cp < tr.cps.length && this.s >= tr.cps[this.cp]) { this.splits.push(this.t); this.cpSpeed.push(this.speed); this.cp++; this.events.push({ type: 'cp', n: this.cp, t: this.t }); }
    if (this.s >= tr.len) { const vt = Math.max(1, this.ux * this.fr.tx + this.uy * this.fr.ty + this.uz * this.fr.tz); this.time = Math.round((this.t - (this.s - tr.len) / vt) * 1000) / 1000; this.done = true; this.events.push({ type: 'finish', t: this.time }); }
  }
  coast() { const f = this.fr; frame(this.tr, this.s, f); const v = Math.max(0, this.speed - (this.s > this.tr.total - 90 ? 70 : 24) * STEP), s = Math.min(this.tr.total - 6, this.s + v * STEP); this.x *= 0.995; frame(this.tr, s, f); this.s = s; this.px = f.px + f.bx * this.x; this.py = f.py + f.by * this.x; this.pz = f.pz + f.bz * this.x; this.h = 0; this.ground = true; this.ux = f.tx * v; this.uy = f.ty * v; this.uz = f.tz * v; this.fx = f.tx; this.fy = f.ty; this.fz = f.tz; this.nx = f.nx; this.ny = f.ny; this.nz = f.nz; }
}

// Computerfahrer: fährt die Notenlinie. Liefert die Autorenzeit und prüft, ob die Strecke schaffbar ist.
export class Bot {
  constructor(tr, skill = 1) { this.tr = tr; this.skill = skill; this.i = 0; this.f = {}; }
  input(car) {
    const tr = this.tr, v = Math.max(15, car.speed), look = car.s + v * 0.3; while (this.i > 0 && tr.pads[this.i - 1].s > look) this.i--; while (this.i < tr.pads.length && tr.pads[this.i].s < look) this.i++;
    const a = tr.pads[this.i - 1], b = tr.pads[this.i]; let x = 0;
    if (this.skill > 0.5) { if (b && a && b.s - a.s < v * 2.2) x = a.x + (b.x - a.x) * clamp((look - a.s) / (b.s - a.s), 0, 1); else if (b && b.s - look < v * 1.4) x = b.x; else if (a && look - a.s < v * 0.3) x = a.x; }
    const f = car.fr, fb = car.fx * f.bx + car.fy * f.by + car.fz * f.bz, vb = car.ux * f.bx + car.uy * f.by + car.uz * f.bz, vd = clamp((x - car.x) * 2.6, -9, 9);
    // Beschleunigung, die die Kurve verlangt, minus Lenkhilfe und Schräglage
    const need = v * v * f.kg * (1 - ASSIST);
    return { gas: 1, brake: 0, drift: 0, steer: clamp((need + (vd - vb) * 7 - fb * 6) / STEER_A, -1, 1) };
  }
}
export function simulate(tr, skill = 1, maxT = 0, log) {
  const car = new Car(tr), bot = new Bot(tr, skill), lim = (maxT || (tr.t1 - tr.t0) * 2.2 + 30) / STEP; let rails = 0, blocks = 0;
  while (!car.done && car.tick < lim) { car.step(bot.input(car)); for (const e of car.events) { if (e.type === 'rail') rails++; if (e.type === 'block') blocks++; if (log) log(e, car); } car.events.length = 0; }
  return { done: car.done, time: car.time, falls: car.falls, hits: car.hits, best: car.best, rails, blocks, top: car.topSpeed, airMax: car.airMax };
}
