// Fahrphysik. Läuft in festen Schritten von 1/120 s, damit Zeiten auf jedem Rechner vergleichbar sind.
// Das Auto lebt frei im Raum: Es klebt nicht an der Strecke, sondern wird von Fliehkraft, Schwerkraft
// und Abtrieb gehalten, hebt an Rampen ab und fällt herunter, wenn es die Straße verpasst.
// Für Zusammenstöße ist es ein starrer Kasten mit Masse und Drehträgheit: Treffer an der Ecke drehen es weg,
// Treffer von vorn halten es an.
import { clamp } from './dmath.js?v=5844965f';
import { G, DS, E, START } from './track.js?v=5844965f';

export const STEP = 1 / 120;
const STEER_A = 41, GRIP = 64, DOWN = 7, ASSIST = 0.36;
export const HL = 2.45, HW = 1.15;               // halbe Länge und Breite des Autos
const INERTIA = 3.4;                              // Drehträgheit durch Masse
const SLIDE_V = 30, SLIDE_A = 53, SLIDE_B = 0.42; // Drift: ab 108 km/h, Kurvenkraft, Winkel bei vollem Einschlag
const FREE = new Set([E.JUMP, E.DROP, E.WAVES]);  // hier darf das Auto abheben
const SOFT_IMP = 11;                              // so hart darf eine Landung sein, ohne Tempo zu kosten

export function frame(tr, s, o = {}) {
  const q = clamp(s / DS, 0, tr.n - 1.001), i = Math.floor(q), f = q - i, j = i + 1, a = Math.max(0, i - 1), b = Math.min(tr.n - 1, i + 2);
  const c0 = f * (-0.5 + f * (1 - 0.5 * f)), c1 = 1 + f * f * (-2.5 + 1.5 * f), c2 = f * (0.5 + f * (2 - 1.5 * f)), c3 = f * f * (-0.5 + 0.5 * f), g = 1 - f;
  o.px = tr.px[a] * c0 + tr.px[i] * c1 + tr.px[j] * c2 + tr.px[b] * c3; o.py = tr.py[a] * c0 + tr.py[i] * c1 + tr.py[j] * c2 + tr.py[b] * c3; o.pz = tr.pz[a] * c0 + tr.pz[i] * c1 + tr.pz[j] * c2 + tr.pz[b] * c3;
  let x = tr.tx[i] * g + tr.tx[j] * f, y = tr.ty[i] * g + tr.ty[j] * f, z = tr.tz[i] * g + tr.tz[j] * f, l = Math.sqrt(x * x + y * y + z * z); o.tx = x /= l; o.ty = y /= l; o.tz = z /= l;
  let u = tr.nx[i] * g + tr.nx[j] * f, v = tr.ny[i] * g + tr.ny[j] * f, w = tr.nz[i] * g + tr.nz[j] * f; const d = u * x + v * y + w * z; u -= d * x; v -= d * y; w -= d * z; l = Math.sqrt(u * u + v * v + w * w); o.nx = u /= l; o.ny = v /= l; o.nz = w /= l;
  o.bx = y * w - z * v; o.by = z * u - x * w; o.bz = x * v - y * u;
  o.s = i * DS + f * DS; o.i = i; o.k = f < 0.5 ? i : j; o.w = tr.w[i] * g + tr.w[j] * f; o.v = tr.v[i] * g + tr.v[j] * f; o.time = tr.time[i] * g + tr.time[j] * f;
  o.kg = ((tr.tx[j] - tr.tx[i]) * o.bx + (tr.ty[j] - tr.ty[i]) * o.by + (tr.tz[j] - tr.tz[i]) * o.bz) / DS;
  o.tw = ((tr.bx[j] - tr.bx[i]) * o.nx + (tr.by[j] - tr.by[i]) * o.ny + (tr.bz[j] - tr.bz[i]) * o.nz) / DS;
  return o;
}
export const lateral = (c, f) => (c.px - f.px) * f.bx + (c.py - f.py) * f.by + (c.pz - f.pz) * f.bz;

// Senkrechte auf die Fahrbahn an einer Stelle neben der Mittellinie. Wo sich die Straße in die Schräglage dreht,
// steht sie am Rand anders als in der Mitte.
export function surface(tr, f, x, o) {
  const i = f.i, j = i + 1, a = Math.max(0, i - 1), b = Math.min(tr.n - 1, i + 2), g = clamp((f.s - i * DS) / DS, 0, 1), e = 1 - g, q = (p, r) => (p[j] + r[j] * x - p[a] - r[a] * x) * e + (p[b] + r[b] * x - p[i] - r[i] * x) * g;
  const tx = q(tr.px, tr.bx), ty = q(tr.py, tr.by), tz = q(tr.pz, tr.bz), X = f.by * tz - f.bz * ty, Y = f.bz * tx - f.bx * tz, Z = f.bx * ty - f.by * tx, l = Math.sqrt(X * X + Y * Y + Z * Z) || 1; o.x = X / l; o.y = Y / l; o.z = Z / l; o.tx = tx; o.ty = ty; o.tz = tz; return o;
}

export class Car {
  constructor(tr) { this.tr = tr; this.fr = {}; this.sf = {}; this.bf = {}; this.events = []; this.restart(); }
  restart() {
    Object.assign(this, { t: 0, tick: 0, pad: 0, blk: 0, cp: 0, combo: 0, best: 0, hits: 0, falls: 0, crashes: 0, boostV: 0, steer: 0, done: false, splits: [], cpSpeed: [], got: new Set(), topSpeed: 0, airMax: 0 });
    this.place(START, 0);
  }
  place(s, speed) {
    const f = frame(this.tr, s, this.fr); this.s = s; this.x = 0; this.h = 0;
    this.px = f.px; this.py = f.py; this.pz = f.pz; this.fx = f.tx; this.fy = f.ty; this.fz = f.tz; this.nx = f.nx; this.ny = f.ny; this.nz = f.nz;
    this.ux = f.tx * speed; this.uy = f.ty * speed; this.uz = f.tz * speed; this.ground = true; this.airT = 0; this.lost = false; this.steer = 0; this.boostV = 0; this.combo = 0;
    Object.assign(this, { slip: 0, sliding: false, slideT: 0, slideMax: 0, drifting: false, knock: 0, airYaw: 0, hop: false, scrape: false, wallT: 0, wallS: 0, pressT: 0, hitT: 0, stuckT: 0 });
    this.surface();
  }
  respawn() {
    const n = this.cp; this.falls++; let s = START, v = 0; if (n > 0) { s = this.tr.cps[n - 1]; v = Math.max(this.cpSpeed[n - 1], frame(this.tr, s, this.fr).v * 0.8); }
    this.place(s, v); while (this.pad > 0 && this.tr.pads[this.pad - 1].s > s) this.pad--; while (this.blk > 0 && this.tr.blocks[this.blk - 1].s > s) this.blk--;
    this.events.push({ type: 'respawn', s });
  }
  get speed() { return Math.sqrt(this.ux * this.ux + this.uy * this.uy + this.uz * this.uz); }

  step(inp) {
    if (this.done) return this.coast();
    const dt = STEP, tr = this.tr, f = this.fr; this.t = ++this.tick * dt;
    const want = clamp(inp.steer || 0, -1, 1), rate = (want === 0 || want * this.steer < 0 ? 9 : 5.5) * dt; this.steer += clamp(want - this.steer, -rate, rate);
    if (this.hitT > 0) this.hitT -= dt; if (this.pressT > 0) this.pressT -= dt; this.knock *= Math.exp(-7 * dt);
    frame(tr, this.s, f);
    if (this.ground) this.drive(inp, dt, f); else this.fly(inp, dt, f);
    this.after(dt);
  }

  drive(inp, dt, f) {
    const tr = this.tr, N = this.sf, stick = tr.stick[f.k];
    // Blickrichtung in die Fahrbahnebene legen
    let d = this.fx * N.x + this.fy * N.y + this.fz * N.z, x = this.fx - d * N.x, y = this.fy - d * N.y, z = this.fz - d * N.z, l = Math.sqrt(x * x + y * y + z * z) || 1; x /= l; y /= l; z /= l;
    let rx = y * N.z - z * N.y, ry = z * N.x - x * N.z, rz = x * N.y - y * N.x;
    let vf = this.ux * x + this.uy * y + this.uz * z, vr = this.ux * rx + this.uy * ry + this.uz * rz;
    const sp = Math.abs(vf), v = Math.sqrt(vf * vf + vr * vr), st = this.steer, vt = this.ux * f.tx + this.uy * f.ty + this.uz * f.tz, assist = vt * f.kg * (stick ? 1 : ASSIST);

    // Drift wie bei Trackmania: Gas halten, einlenken, Bremse antippen (oder Leertaste). Er hält, solange man lenkt.
    const tap = inp.drift || (inp.brake && inp.gas), beta = v > 3 ? Math.atan2(vr, Math.abs(vf)) : 0;
    if (!this.sliding && tap && Math.abs(st) > 0.25 && vf > SLIDE_V && !stick) { this.sliding = true; this.slideT = 0; this.slideMax = 0; this.events.push({ type: 'slide' }); }
    if (this.sliding) {
      this.slideT += dt; if (Math.abs(beta) > this.slideMax) this.slideMax = Math.abs(beta);
      if (stick || v < 15 || vf < 0 || (this.slideT > 0.22 && Math.abs(beta) < 0.07 && !(tap && Math.abs(st) > 0.25))) this.endSlide();
    }
    let om;
    if (this.sliding) {
      // Winkel zwischen Nase und Fahrtrichtung einregeln. Gegenlenken macht ihn kleiner, Bremse gedrückt größer.
      const goal = -st * SLIDE_B * (tap ? 1.3 : 1) * clamp(v / 45, 0.8, 1.15), path = SLIDE_A * clamp(-beta / 0.24, -1, 1) / Math.max(12, v);
      om = path + assist + clamp((beta - goal) * 5.2, -3.4, 3.4);
    } else om = st * Math.min(2.3 * Math.max(this.pressT > 0 && inp.gas ? 0.35 : 0, Math.min(1, sp / 7)), STEER_A / Math.max(1, sp)) * (vf < -0.5 ? -1 : 1) + assist;
    om += this.knock;
    if (this.wallT > 0) { this.wallT -= dt; const into = (x * f.bx + y * f.by + z * f.bz) * this.wallS; if (into > 0) om -= this.wallS * Math.sign(x * f.tx + y * f.ty + z * f.tz || 1) * Math.min(into * 11, into > 0.8 ? 2.4 : 4.5); }
    const c = Math.cos(om * dt), s = Math.sin(om * dt), qx = x * c + rx * s, qy = y * c + ry * s, qz = z * c + rz * s; rx = rx * c - x * s; ry = ry * c - y * s; rz = rz * c - z * s; x = qx; y = qy; z = qz;
    // In Kunststücken hält sich das Auto in Fahrtrichtung. Mit losgelassenem Lenkrad richtet es sich langsam nach der Straße aus.
    const align = stick ? 2.2 : !this.sliding && Math.abs(st) < 0.05 && vf > 5 ? 1.1 : 0;
    if (align) { const q = align * dt; x += (f.tx - x) * q; y += (f.ty - y) * q; z += (f.tz - z) * q; d = x * N.x + y * N.y + z * N.z; x -= d * N.x; y -= d * N.y; z -= d * N.z; l = Math.sqrt(x * x + y * y + z * z); x /= l; y /= l; z /= l; rx = y * N.z - z * N.y; ry = z * N.x - x * N.z; rz = x * N.y - y * N.x; }
    vf = this.ux * x + this.uy * y + this.uz * z; vr = this.ux * rx + this.uy * ry + this.uz * rz;
    // Dreht sich die Straße in die Schräglage, würde die Drehung das Auto nach außen schleudern. Das nimmt ihm die Spurhilfe ab:
    // Blick und Fahrtrichtung drehen gemeinsam mit.
    const tw = f.tw * f.tw * this.x; if (tw) { const w = -vt * tw / (1 + tw * this.x) * dt, X = x + rx * w, Y = y + ry * w, Z = z + rz * w; rx -= x * w; ry -= y * w; rz -= z * w; x = X; y = Y; z = Z; }

    // Motor: Die Musik gibt das Tempo vor. Wer gut fährt, ist ein paar Prozent schneller als der Song, mehr nicht:
    // So liegt jeder Schlag dort, wo man ihn hört. Wird das Lied schneller oder langsamer, geht das Auto mit.
    const flow = f.v * (0.985 + 0.0065 * this.boostV), vmax = flow + (f.v < 40 ? f.v * 0.03 + 2 : 0), lead = vf < 1.2 * f.v && (vf > 0.8 * f.v || f.v < 40) ? clamp((tr.v[Math.min(tr.n - 1, f.i + 2)] - tr.v[f.i]) / (2 * DS) * vf, -14, 34) : 0; let a = 0;
    if (inp.brake && !this.sliding && !(inp.gas && Math.abs(st) > 0.25 && vf > SLIDE_V)) a = vf > 0.5 ? -46 : vf > -11 ? -24 : 0; else if (inp.gas) a = lead + (vf < vmax ? Math.min(36, (vmax - vf) * (f.v < 40 ? 8 - f.v * 0.14 : 2.4)) : (vmax - vf) * 0.9); else a = -clamp(vf, -1, 1) * 4 - vf * 0.09;
    if (tr.boost[f.k] === 2 && vf < f.v * 1.04) { a = Math.max(a, 75); if (!this.onStrip) this.events.push({ type: 'strip' }); this.onStrip = true; } else this.onStrip = false;
    const gk = stick ? 0.45 : 1; vf += (a - G * gk * y) * dt; vr -= G * gk * ry * dt;
    if (this.sliding) {
      // Reifen rutschen: Kraft quer zur Fahrtrichtung zieht in die Kurve, großer Winkel kostet Tempo
      const w = Math.sqrt(vf * vf + vr * vr) || 1, be = Math.atan2(vr, Math.abs(vf)), side = (SLIDE_A * clamp(-be / 0.24, -1, 1) + assist * w) * dt, drag = (3 + 46 * Math.max(0, Math.abs(be) - 0.3) + (tap ? 5 : 0)) * dt, ef = vf / w, er = vr / w;
      vf += -er * side - ef * drag; vr += ef * side - er * drag;
    } else { const gr = GRIP * dt; if (Math.abs(vr) <= gr) vr = 0; else vr -= Math.sign(vr) * gr; vf -= Math.min(Math.abs(vr), 14) * 0.16 * dt * Math.sign(vf); }
    this.slip = vr; this.drifting = this.sliding && Math.abs(vr) > 3;
    this.ux = x * vf + rx * vr; this.uy = y * vf + ry * vr; this.uz = z * vf + rz * vr; this.fx = x; this.fy = y; this.fz = z;
    this.px += this.ux * dt; this.py += this.uy * dt; this.pz += this.uz * dt;
    this.locate(f); this.surface();
    // Bleibt das Auto am Boden? Starker Abtrieb hält es auf Kuppen und in Steilkurven. Geflogen wird nur an Rampen und Wellen.
    const vn = this.ux * N.x + this.uy * N.y + this.uz * N.z, off = Math.abs(this.x) > f.w / 2 + 0.3, sv = this.speed;
    const hold = (G * f.ny + DOWN + (stick || !FREE.has(tr.el[f.k]) ? 900 : 0)) * dt;
    if (tr.gap[f.k] || off || vn > hold) { this.takeoff(); this.uy -= G * dt; return; }
    const ux = this.ux - vn * N.x, uy = this.uy - vn * N.y, uz = this.uz - vn * N.z, k = sv / (Math.sqrt(ux * ux + uy * uy + uz * uz) || 1); this.ux = ux * k; this.uy = uy * k; this.uz = uz * k;
    this.px -= this.h * f.nx; this.py -= this.h * f.ny; this.pz -= this.h * f.nz; this.h = 0;
    this.rails(f, dt); this.hitBlocks();
    this.lean(N.x, N.y, N.z, 1 - Math.exp(-24 * dt));
  }
  endSlide() {
    // Sauber herausgezogen: Die Reifen greifen wieder und schieben an
    if (this.slideT > 0.55 && this.slideMax > 0.16 && this.speed > SLIDE_V) { const b = clamp(this.slideT * 5, 2.5, 9); this.boostV = Math.min(10, this.boostV + b); this.events.push({ type: 'driftboost', b, time: this.slideT }); }
    this.sliding = false; this.slideT = 0; this.slideMax = 0;
  }
  takeoff() {
    this.ground = false; this.airT = 0; this.sliding = false; this.slideT = 0; this.drifting = false; this.onStrip = false;
    this.airYaw = this.yawError();
  }
  // Winkel der Nase zur Flugrichtung, rechts positiv
  yawError() {
    const v = this.speed; if (v < 8) return 0; const x = this.ux / v, y = this.uy / v, z = this.uz / v, rx = y * this.nz - z * this.ny, ry = z * this.nx - x * this.nz, rz = x * this.ny - y * this.nx;
    return Math.atan2(this.fx * rx + this.fy * ry + this.fz * rz, this.fx * x + this.fy * y + this.fz * z);
  }

  fly(inp, dt, f) {
    const tr = this.tr, h0 = this.h, x0 = this.x, N = this.sf, gap0 = tr.gap[f.k]; this.airT += dt; this.uy -= G * dt;
    const as = this.steer * 11 * dt; this.ux += f.bx * as; this.uy += f.by * as * 0.2; this.uz += f.bz * as;
    this.px += this.ux * dt; this.py += this.uy * dt; this.pz += this.uz * dt; this.locate(f); this.surface(); this.slip = 0;
    // Kante der Landebahn getroffen: Das Auto prallt vorn ab
    if (gap0 && !tr.gap[f.k] && !this.lost && this.h < -0.6 && this.h > -4.5 && Math.abs(this.x) < f.w / 2 + 0.6) {
      const v = this.ux * f.tx + this.uy * f.ty + this.uz * f.tz, k = v * 1.12; this.ux -= f.tx * k; this.uy -= f.ty * k; this.uz -= f.tz * k; this.px -= f.tx * 2; this.py -= f.ty * 2; this.pz -= f.tz * 2; this.locate(f); this.surface(); this.lost = true; this.knock = 0; this.crash(v, 0);
    }
    // Hebt das Auto kurz ab, hält die Leitplanke trotzdem. Echte Sprünge haben keine.
    if (!this.lost && !tr.air[f.k] && this.h > -1.3 && this.h < 4 && Math.abs(x0) < f.w / 2 + 0.6) this.rails(f, dt); else this.scrape = false;
    if (!this.lost && this.h < 4.5) this.hitBlocks();
    // Die Nase folgt der Flugbahn. Lenken dreht das Auto in der Luft, Bremsen stellt es gerade.
    this.airYaw = clamp((this.airYaw + (this.steer * (inp.brake ? 0 : 0.7) + this.knock) * dt) * Math.exp(-(inp.brake ? 8 : Math.abs(this.steer) < 0.05 ? 1.6 : 0) * dt), -1.3, 1.3);
    const v = this.speed || 1, ex = this.ux / v, ey = this.uy / v, ez = this.uz / v, c = Math.cos(this.airYaw), s = Math.sin(this.airYaw);
    let rx = ey * this.nz - ez * this.ny, ry = ez * this.nx - ex * this.nz, rz = ex * this.ny - ey * this.nx, l = Math.sqrt(rx * rx + ry * ry + rz * rz) || 1; rx /= l; ry /= l; rz /= l;
    const q = 1 - Math.exp(-4.5 * dt); let x = this.fx + (ex * c + rx * s - this.fx) * q, y = this.fy + (ey * c + ry * s - this.fy) * q, z = this.fz + (ez * c + rz * s - this.fz) * q; l = Math.sqrt(x * x + y * y + z * z) || 1; this.fx = x / l; this.fy = y / l; this.fz = z / l;
    // Über die Kante gerutscht: Das Auto kippt nach außen weg, statt durch die Fahrbahn zu sinken
    const over = Math.abs(this.x) - f.w / 2, side = Math.sign(this.x);
    if (!tr.gap[f.k] && !tr.air[f.k] && over > 0 && over < 3 && this.h < 0.3 && this.h > -4) {
      const o = (this.ux * f.bx + this.uy * f.by + this.uz * f.bz) * side, a = Math.max(0, 5 - o) * Math.min(1, 9 * dt) * side; this.ux += f.bx * a; this.uy += f.by * a; this.uz += f.bz * a;
      this.lean(f.nx * 0.6 + f.bx * side * 0.8, f.ny * 0.6 + f.by * side * 0.8, f.nz * 0.6 + f.bz * side * 0.8, 1 - Math.exp(-9 * dt));
    } else if (!this.lost) { const up = Math.abs(this.h) < 40 && f.ny > 0.2; this.lean(up ? N.x : 0, up ? N.y : 1, up ? N.z : 0, 1 - Math.exp(-3 * dt)); }
    const inside = Math.abs(this.x) < f.w / 2 + 0.6, solid = !tr.gap[f.k] && inside;
    if (this.h <= 0 && solid && !this.lost && (h0 > -0.4 || this.h > -1.3)) return this.land(f);
    if (this.h < -1.3 || (this.h < 0 && !inside)) this.lost = true;
    if (this.h < -16 || Math.abs(this.x) > f.w / 2 + 45 || this.h > 130 || this.py < 1.5 || this.airT > 8) this.respawn();
  }

  land(f) {
    const N = this.sf, vn = this.ux * N.x + this.uy * N.y + this.uz * N.z, imp = Math.max(0, -vn), v0 = this.speed, yaw = this.yawError(), nose = Math.asin(clamp(this.fx * N.x + this.fy * N.y + this.fz * N.z, -1, 1));
    this.px -= this.h * f.nx; this.py -= this.h * f.ny; this.pz -= this.h * f.nz; this.h = 0;
    // Flach und gerade aufgekommen kostet nichts. Hart, schief oder auf der Nase kostet Tempo.
    const loss = clamp((imp - SOFT_IMP) * 0.013, 0, 0.3) + clamp((Math.abs(nose) - 0.3) * 0.4, 0, 0.12) + clamp((Math.abs(yaw) - 0.16) * 0.22, 0, 0.12), k = 1 - loss;
    this.ux = (this.ux - vn * N.x) * k; this.uy = (this.uy - vn * N.y) * k; this.uz = (this.uz - vn * N.z) * k;
    const air = this.airT, real = air > 0.45 && !this.hop, clean = real && loss < 0.012 && Math.abs(yaw) < 0.13, perfect = clean && imp < 7 && Math.abs(yaw) < 0.07;
    if (air > this.airMax) this.airMax = air; if (clean) this.boostV = Math.min(10, this.boostV + (perfect ? 6 : 3.5)); else if (loss > 0.1) this.combo = 0;
    if (air > 0.12) this.events.push({ type: 'land', imp, air, real, good: clean, perfect, yaw, loss: v0 * loss });
    // Sehr harte Landung: Das Auto federt noch einmal hoch
    if (imp > 15) { const b = Math.min(5, (imp - 15) * 0.22 + 1.2); this.ux += N.x * b; this.uy += N.y * b; this.uz += N.z * b; this.hop = true; this.airT = 0; this.airYaw = yaw; return; }
    this.ground = true; this.hop = false;
    if (Math.abs(yaw) > 0.2 && this.speed > SLIDE_V) { this.sliding = true; this.slideT = 0; this.slideMax = 0; }      // quer aufgekommen: erst einmal rutschen
    this.rails(f, STEP);
  }

  // Leitplanken: Die äußerste Ecke des Autos stößt an. Flach getroffen rutscht es an der Wand entlang und dreht sich parallel zu ihr,
  // steil getroffen bleibt fast nur das Tempo längs der Wand übrig. Je steiler, desto teurer.
  rails(f, dt) {
    const sn = this.fx * f.bx + this.fy * f.by + this.fz * f.bz, cs = this.fx * f.tx + this.fy * f.ty + this.fz * f.tz, lim = f.w / 2 - HL * Math.abs(sn) - HW * Math.abs(cs), side = this.x > lim ? 1 : this.x < -lim ? -1 : 0;
    if (!side || !(this.tr.rail[f.k] & (side > 0 ? 2 : 1)) || Math.abs(this.x) > f.w / 2 + 0.6) { this.scrape = false; return; }
    const ov = this.x - side * lim; this.px -= ov * f.bx; this.py -= ov * f.by; this.pz -= ov * f.bz; this.x -= ov; this.scrape = side; this.wallT = 0.3; this.wallS = side;
    const vb = (this.ux * f.bx + this.uy * f.by + this.uz * f.bz) * side, va = this.ux * f.tx + this.uy * f.ty + this.uz * f.tz; if (vb <= 0) return;
    const hard = vb > 3 && this.hitT <= 0, out = vb > 1 ? Math.min(3, 0.4 + vb * 0.06) : 0, lose = Math.sign(va) * Math.min(Math.abs(va), vb * 0.16 + (hard ? Math.abs(va) * clamp(vb * 0.009, 0, 0.5) : 0)), db = -side * (vb + out);
    this.ux += f.bx * db - f.tx * lose; this.uy += f.by * db - f.ty * lose; this.uz += f.bz * db - f.tz * lose;
    if (hard) { this.hitT = 0.2; this.events.push({ type: 'rail', v: vb, side }); if (vb > 7) { this.combo = 0; this.sliding = false; } }
  }
  // Stoß in einer Ebene (Achsen a und b): Hebel (ra, rb), Wandrichtung (na, nb). Gibt die Aufprallgeschwindigkeit zurück.
  push(ax, ay, az, bx, by, bz, ra, rb, na, nb, mu) {
    let va = this.ux * ax + this.uy * ay + this.uz * az, vb = this.ux * bx + this.uy * by + this.uz * bz; const a0 = va, b0 = vb, w = this.knock;
    const pa = va - w * rb, pb = vb + w * ra, hit = -(pa * na + pb * nb); if (hit <= 0) return 0;
    const arm = ra * nb - rb * na, e = clamp(0.3 - hit * 0.012, 0.05, 0.3), j = (1 + e) * hit / (1 + arm * arm / INERTIA); va += na * j; vb += nb * j; let dw = arm * j / INERTIA;
    // Reibung längs der Wand
    const ta = -nb, tb = na, slide = pa * ta + pb * tb, fr = -Math.sign(slide) * Math.min(Math.abs(slide), mu * j); va += ta * fr; vb += tb * fr; dw += (ra * tb - rb * ta) * fr / INERTIA;
    this.knock = clamp(w + dw, -5, 5); const da = va - a0, db = vb - b0; this.ux += ax * da + bx * db; this.uy += ay * da + by * db; this.uz += az * da + bz * db; return hit;
  }
  crash(v, i) { this.combo = 0; this.crashes++; this.hitT = 0.25; this.sliding = false; this.events.push({ type: 'block', i, v }); }

  // Hindernisse: gedrehter Kasten (Auto) gegen Kasten (Block), kleinste Eindringtiefe zählt
  hitBlocks() {
    const B = this.tr.blocks;
    for (let i = this.blk; i < B.length && B[i].s < this.s + 8; i++) {
      const b = B[i]; if (b.s < this.s - 9) { if (i === this.blk) this.blk++; continue; } if (this.h > b.h - 0.25) continue;
      const g = frame(this.tr, b.s, this.bf), ox = this.px - g.px - g.bx * b.x, oy = this.py - g.py - g.by * b.x, oz = this.pz - g.pz - g.bz * b.x;
      const da = ox * g.tx + oy * g.ty + oz * g.tz, db = ox * g.bx + oy * g.by + oz * g.bz; if (Math.abs(da) > HL + b.d + 1 || Math.abs(db) > HL + b.w + 1) continue;
      let ca = this.fx * g.tx + this.fy * g.ty + this.fz * g.tz, cb = this.fx * g.bx + this.fy * g.by + this.fz * g.bz; const cl = Math.sqrt(ca * ca + cb * cb) || 1; ca /= cl; cb /= cl;
      const A = Math.abs(ca), C = Math.abs(cb), p1 = HL * A + HW * C + b.d - Math.abs(da), p2 = HL * C + HW * A + b.w - Math.abs(db); if (p1 <= 0 || p2 <= 0) continue;
      const af = da * ca + db * cb, ar = -da * cb + db * ca, p3 = HL + b.d * A + b.w * C - Math.abs(af), p4 = HW + b.d * C + b.w * A - Math.abs(ar); if (p3 <= 0 || p4 <= 0) continue;
      const m = Math.min(p1, p2, p3 + 0.05, p4 + 0.05); let na, nb, ra, rb;
      if (m === p1 || m === p2) {              // Fläche des Blocks, Ecke des Autos
        if (m === p1) { na = da < 0 ? -1 : 1; nb = 0; } else { na = 0; nb = db < 0 ? -1 : 1; }
        const kf = -(na * ca + nb * cb), kr = -(-na * cb + nb * ca), lf = HL * clamp(kf * 7, -1, 1), lr = HW * clamp(kr * 7, -1, 1); ra = lf * ca - lr * cb; rb = lf * cb + lr * ca;
      } else {                                  // Fläche des Autos, Ecke des Blocks
        const s = m === p3 + 0.05 ? (af < 0 ? -1 : 1) : (ar < 0 ? -1 : 1); if (m === p3 + 0.05) { na = ca * s; nb = cb * s; } else { na = -cb * s; nb = ca * s; }
        ra = b.d * Math.sign(na) - da; rb = b.w * Math.sign(nb) - db;
      }
      const pen = Math.min(m, 1.2); this.px += (g.tx * na + g.bx * nb) * pen; this.py += (g.ty * na + g.by * nb) * pen; this.pz += (g.tz * na + g.bz * nb) * pen;
      const hit = this.push(g.tx, g.ty, g.tz, g.bx, g.by, g.bz, ra, rb, na, nb, 0.25); this.pressT = 0.2; this.locate(this.fr); this.surface();
      if (hit > 3 && this.hitT <= 0) this.crash(hit, i);
    }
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
    if (this.s === 0 && back < 0) { this.pressT = 0.2; this.px -= back * f.tx; this.py -= back * f.ty; this.pz -= back * f.tz; const v = Math.min(0, this.ux * f.tx + this.uy * f.ty + this.uz * f.tz); this.ux -= v * f.tx; this.uy -= v * f.ty; this.uz -= v * f.tz; }
  }
  surface() { return surface(this.tr, this.fr, clamp(this.x, -this.fr.w / 2, this.fr.w / 2), this.sf); }

  after(dt) {
    const tr = this.tr; this.boostV *= Math.exp(-0.42 * dt); if (this.speed > this.topSpeed) this.topSpeed = this.speed;
    this.stuckT = this.speed < 4 && this.t > 3 ? this.stuckT + dt : 0;
    const near = this.h < 1.2 && !this.lost;
    while (this.pad < tr.pads.length && tr.pads[this.pad].s <= this.s) {
      const p = tr.pads[this.pad];
      if (this.s - p.s < 8) { if (near && Math.abs(this.x - p.x) < 2.3) { this.combo++; this.got.add(this.pad); this.hits = this.got.size; if (this.combo > this.best) this.best = this.combo; this.boostV = Math.min(10, this.boostV + 0.9 + Math.min(1, this.combo * 0.06)); this.events.push({ type: 'pad', i: this.pad, combo: this.combo, big: p.big }); } else { if (this.combo > 4) this.events.push({ type: 'miss', combo: this.combo }); this.combo = 0; } }
      this.pad++;
    }
    if (this.lost) return;                       // im Fallen zählen weder Checkpoint noch Ziel
    while (this.cp < tr.cps.length && this.s >= tr.cps[this.cp]) { this.splits.push(this.t); this.cpSpeed.push(this.speed); this.cp++; this.events.push({ type: 'cp', n: this.cp, t: this.t }); }
    if (this.s >= tr.len) { const vt = Math.max(1, this.ux * this.fr.tx + this.uy * this.fr.ty + this.uz * this.fr.tz); this.time = Math.round((this.t - (this.s - tr.len) / vt) * 1000) / 1000; this.done = true; this.sliding = this.drifting = false; this.events.push({ type: 'finish', t: this.time }); }
  }
  coast() { const f = this.fr; frame(this.tr, this.s, f); const v = Math.max(0, this.speed - (this.s > this.tr.total - 90 ? 70 : 24) * STEP), s = Math.min(this.tr.total - 6, this.s + v * STEP); this.x *= 0.995; frame(this.tr, s, f); this.s = s; this.px = f.px + f.bx * this.x; this.py = f.py + f.by * this.x; this.pz = f.pz + f.bz * this.x; this.h = 0; this.ground = true; this.ux = f.tx * v; this.uy = f.ty * v; this.uz = f.tz * v; this.fx = f.tx; this.fy = f.ty; this.fz = f.tz; this.nx = f.nx; this.ny = f.ny; this.nz = f.nz; }
}

// Wann und an welcher Stelle im Song landet das Auto, wenn es so weiterfliegt? null: gar nicht
export function landing(car) {
  const c = Object.assign(Object.create(Car.prototype), car, { fr: { ...car.fr }, sf: { ...car.sf }, bf: { ...car.bf }, events: [], splits: [], cpSpeed: [...car.cpSpeed], got: new Set() }), inp = { gas: 1, steer: 0, brake: 0, drift: 0 };
  for (let i = 0; i < 420; i++) { c.step(inp); if (c.falls > car.falls) return null; if (c.ground) return { t: c.t, T: c.fr.time }; } return null;
}

// Computerfahrer: fährt das Melodieband. Liefert die Autorenzeit und prüft, ob die Strecke schaffbar ist.
export class Bot {
  constructor(tr, skill = 1) { this.tr = tr; this.skill = skill; }
  input(car) {
    const tr = this.tr, v = Math.max(15, car.speed), look = car.s + v * 0.3, x = this.skill > 0.5 ? tr.line.x[Math.min(tr.n - 1, Math.round(look / DS))] : 0;
    const f = car.fr, fb = car.fx * f.bx + car.fy * f.by + car.fz * f.bz, vb = car.ux * f.bx + car.uy * f.by + car.uz * f.bz, vd = clamp((x - car.x) * 2.6, -9, 9);
    // Beschleunigung, die die Kurve verlangt, minus Lenkhilfe und Schräglage
    const need = v * v * f.kg * (1 - ASSIST);
    return { gas: 1, brake: car.ground || car.airT < 0.15 ? 0 : 1, drift: 0, steer: clamp((need + (vd - vb) * 7 - fb * 6) / STEER_A, -1, 1) };
  }
}
export function simulate(tr, skill = 1, maxT = 0, log) {
  const car = new Car(tr), bot = new Bot(tr, skill), lim = (maxT || (tr.t1 - tr.t0) * 2.2 + 30) / STEP; let rails = 0, blocks = 0;
  while (!car.done && car.tick < lim) { car.step(bot.input(car)); for (const e of car.events) { if (e.type === 'rail') rails++; if (e.type === 'block') blocks++; if (log) log(e, car); } car.events.length = 0; }
  return { done: car.done, time: car.time, falls: car.falls, hits: car.hits, best: car.best, rails, blocks, top: car.topSpeed, airMax: car.airMax };
}
