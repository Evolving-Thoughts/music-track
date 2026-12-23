// Das Auto: ein flacher Renner mit freistehenden Rädern, komplett aus Kurven gebaut.
import * as T from '../vendor/three.min.js?v=7fff7fbf';
import { roadAt } from './road.js?v=13c5913e';
import { clamp } from './dmath.js?v=13c5913e';

// Haut über eine Reihe von Querschnitten ziehen: [z, halbe Breite, unten, oben, Rundung]
function loft(secs, n = 20) {
  const pos = [], idx = [];
  for (const [z, w, y0, y1, r] of secs) for (let i = 0; i < n; i++) {
    const a = i / n * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), p = 2 / r;
    pos.push(Math.sign(c) * Math.abs(c) ** p * w, (y0 + y1) / 2 + Math.sign(s) * Math.abs(s) ** p * (y1 - y0) / 2, z);
  }
  for (let k = 0; k + 1 < secs.length; k++) for (let i = 0; i < n; i++) { const a = k * n + i, b = k * n + (i + 1) % n, c = a + n, d = b + n; idx.push(a, b, c, b, d, c); }
  const cap = (k, flip) => { const [z, , y0, y1] = secs[k], c = pos.length / 3; pos.push(0, (y0 + y1) / 2, z); for (let i = 0; i < n; i++) { const a = k * n + i, b = k * n + (i + 1) % n; flip ? idx.push(c, a, b) : idx.push(c, b, a); } };
  cap(0, false); cap(secs.length - 1, true);
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}

// Startnummer: das Tempo des Songs in Schlägen pro Minute
function plate(nr, bg, ink) {
  const c = document.createElement('canvas'), t = new T.CanvasTexture(c); c.width = 256; c.height = 128; t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4;
  const draw = () => { const g = c.getContext('2d'); g.fillStyle = bg; g.fillRect(0, 0, 256, 128); g.fillStyle = ink; g.font = 'italic 900 118px Saira, "Arial Narrow", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(nr, 124, 70, 236); t.needsUpdate = true; };
  draw(); document.fonts?.load('italic 900 80px Saira').then(draw).catch(() => {}); return t;
}

export function makeCar(color, accent, ghost = false, nr = '') {
  const root = new T.Group(), body = new T.Group(); root.add(body);
  const mat = (c, o = {}) => ghost ? new T.MeshBasicMaterial({ color, transparent: true, opacity: 0.26, depthWrite: false }) : new T.MeshPhongMaterial({ color: c, shininess: 90, specular: 0x8899aa, ...o });
  const soft = c => new T.Color(c).multiplyScalar(.84), paint = mat(soft(color), { specular: 0x566470 }), dark = mat(0x15171c, { shininess: 30, specular: 0x333333 }), acc = mat(soft(accent), { specular: 0x3c4650 }), glass = mat(0x0b1622, { shininess: 200, specular: 0xffffff }), rim = mat(0xd8dde4), tyre = mat(0x101114, { shininess: 8, specular: 0x222222 });
  const add = (g, m, x = 0, y = 0, z = 0, p = body) => { const q = new T.Mesh(g, m); q.position.set(x, y, z); p.add(q); return q; };
  // vorn ist -z
  add(loft([[-2.55, .1, .24, .36, 2.4], [-2.3, .2, .2, .42, 2.6], [-1.6, .3, .18, .54, 2.8], [-.8, .42, .16, .72, 3], [-.1, .52, .16, .8, 3], [.7, .55, .17, .86, 2.8], [1.5, .42, .2, .8, 2.6], [2.15, .24, .28, .62, 2.4]]), paint);
  for (const s of [-1, 1]) {
    add(loft([[-.55, .12, .2, .42, 2.6], [-.25, .3, .16, .6, 3], [.4, .36, .15, .64, 3], [1.1, .28, .17, .56, 2.8], [1.75, .1, .2, .42, 2.4]]), paint, s * .74);
    add(new T.BoxGeometry(.03, .2, .5), dark, s * 1.0, .42, -.32);
    add(loft([[-.1, .02, -.02, .02, 2], [.9, .05, -.03, .03, 2]], 8), acc, s * .56, .83, .6);
  }
  add(new T.BoxGeometry(1.7, .05, 3.6), dark, 0, .16, .1);
  add(loft([[-.75, .16, .62, .74, 2.2], [-.35, .3, .6, .98, 2.3], [.1, .32, .6, 1.06, 2.3], [.6, .22, .6, .98, 2.2], [1.1, .08, .62, .82, 2]]), glass);
  add(loft([[.45, .06, .8, 1.02, 2.2], [.8, .1, .78, 1.16, 2.4], [1.5, .05, .7, .92, 2.2]]), acc);
  // Flügel
  add(new T.BoxGeometry(1.95, .045, .42), paint, 0, .2, -2.38); add(new T.BoxGeometry(1.9, .035, .16), acc, 0, .28, -2.2);
  for (const s of [-1, 1]) { add(new T.BoxGeometry(.05, .24, .56), acc, s * .98, .28, -2.32); add(new T.BoxGeometry(.05, .62, .72), dark, s * .86, .98, 2.05); add(new T.BoxGeometry(.05, .5, .1), dark, s * .3, .85, 1.95); }
  const wing = add(new T.BoxGeometry(1.76, .05, .46), paint, 0, 1.2, 2.02); wing.rotation.x = .16; add(new T.BoxGeometry(1.76, .04, .16), acc, 0, 1.31, 2.26).rotation.x = .4;
  if (!ghost) { // Lackierung: Mittelstreifen und Startnummern
    const st = (a, b, w) => { const S = [[-2.3, .42], [-1.6, .54], [-.8, .72], [-.1, .8], [.7, .86], [1.5, .8], [2.15, .62]].filter(q => q[0] >= a && q[0] <= b); add(loft(S.map(([z, y]) => [z, w, y - .06, y + .014, 5]), 12), acc); }; st(-2.3, -.8, .1); st(.7, 2.15, .13);
    for (const s of [-1, 1]) add(loft([[-.25, .035, .5, .612, 5], [.4, .04, .5, .652, 5], [1.1, .035, .45, .572, 5]], 10), acc, s * .8);
    if (nr) { const hex = c => '#' + new T.Color(c).getHexString(), m = new T.MeshPhongMaterial({ map: plate(nr, hex(accent), hex(color)), shininess: 40, specular: 0x333333 }), q = (w, h, x, y, z, rx, ry) => { const a = add(new T.PlaneGeometry(w, h), m, x, y, z); a.rotation.set(rx, ry, 0, 'YXZ'); return a; };
      q(.84, .40, 0, 1.232, 2.012, -Math.PI / 2 + .16, 0); for (const s of [-1, 1]) q(.56, .34, s * .889, 1.02, 2.05, 0, s * Math.PI / 2); }
  }
  // Räder
  const wheels = [], wg = (r, w) => { const p = [[r * .55, -w / 2], [r * .9, -w / 2], [r, -w * .36], [r, w * .36], [r * .9, w / 2], [r * .55, w / 2]].map(q => new T.Vector2(q[0], q[1])); const g = new T.LatheGeometry(p, 24); g.rotateZ(Math.PI / 2); return g; };
  for (const [x, z, r, w, front] of [[-.92, -1.55, .38, .36, 1], [.92, -1.55, .38, .36, 1], [-.95, 1.35, .44, .5, 0], [.95, 1.35, .44, .5, 0]]) {
    const st = new T.Group(); st.position.set(x, r, z); root.add(st); const sp = new T.Group(); st.add(sp); sp.add(new T.Mesh(wg(r, w), tyre));
    const cg = new T.CylinderGeometry(r * .56, r * .56, w * .8, 20); cg.rotateZ(Math.PI / 2); sp.add(new T.Mesh(cg, dark));
    for (let i = 0; i < 5; i++) { const b = new T.Mesh(new T.BoxGeometry(w * .86, r * 1.02, .07), rim); b.rotation.x = i / 5 * Math.PI; sp.add(b); }
    wheels.push({ st, sp, r, front, x, z, y: 0 }); if (front) { const arm = new T.Mesh(new T.BoxGeometry(.7, .04, .05), dark); arm.position.set(-Math.sign(x) * .38, .02, .06); st.add(arm); }
  }
  // Lichter und Auspuff
  const glow = c => new T.MeshBasicMaterial({ color: c, transparent: ghost, opacity: ghost ? .4 : 1 });
  const brake = new T.Mesh(new T.BoxGeometry(.34, .07, .04), glow(0xff2a2a)); brake.position.set(0, .56, 2.18); body.add(brake);
  const flames = []; if (!ghost) for (const s of [-1, 1]) { const g = new T.ConeGeometry(.13, 1, 12, 4, true); g.translate(0, .5, 0); g.setAttribute('color', new T.Float32BufferAttribute(Array.from({ length: g.attributes.position.count }, (_, i) => { const y = g.attributes.position.getY(i); return [1 - y * .9, (1 - y) ** 1.5 * .9, (1 - y) ** 3 * .8]; }).flat(), 3)); g.rotateX(Math.PI / 2); const m = new T.Mesh(g, new T.MeshBasicMaterial({ color: 0xffffff, vertexColors: true, transparent: true, opacity: .75, blending: T.AdditiveBlending, depthWrite: false })); m.position.set(s * .2, .42, 2.1); body.add(m); flames.push(m); }
  return { root, body, wheels, brake, flames, paint, acc };
}

// ---------- Lage des Autos ----------
const X = new T.Vector3(), Y = new T.Vector3(), Z = new T.Vector3(), P = new T.Vector3(), Q = new T.Vector3(), M = new T.Matrix4(), qt = new T.Quaternion(), I = new T.Quaternion(), R = {}, H = [0, 0, 0, 0];
const basis = (f, n) => { Z.copy(f).negate().normalize(); X.crossVectors(n, Z).normalize(); Y.crossVectors(Z, X); };
const TIPS = [[-.9, .18, -2.55], [.9, .18, -2.55], [-.8, .14, 1.85], [.8, .14, 1.85]];     // Flügel und Boden dürfen auch nicht eintauchen
// Setzt die vier Räder auf die gezeichnete Fahrbahn. In der Luft folgt das Auto seiner Flugbahn, taucht aber nirgends ein.
// tr: Strecke, p: Ort, f: Blick, n: oben, s: Streckenmeter, ground: am Boden, dt: Zeit seit dem letzten Bild
export function poseCar(car, tr, p, f, n, s, ground, dt) {
  const rig = car.rig ||= { ground: null, off: new T.Quaternion(), last: new T.Quaternion(), s: -99 }, W = car.wheels, root = car.root; basis(f, n); P.copy(p);
  const at = (x, y, z) => { Q.copy(P).addScaledVector(X, x).addScaledVector(Y, y).addScaledVector(Z, z); roadAt(tr, Q.x, Q.y, Q.z, s - z, R); return R; };
  if (ground) {
    let ok = 0; W.forEach((w, i) => { const r = at(w.x, 0, w.z); H[i] = r.ok && Math.abs(r.h) < .9 ? (ok++, r.h) : 0; });
    if (ok > 1) {           // Ebene durch die Aufstandspunkte
      const F = (H[0] + H[1]) / 2, B = (H[2] + H[3]) / 2, k = (F - B) / (W[2].z - W[0].z), l = ((H[1] + H[3]) - (H[0] + H[2])) / 2 / 1.87; P.addScaledVector(Y, -(B + k * W[2].z));
      X.addScaledVector(Y, -l); Z.addScaledVector(Y, k); X.normalize(); Z.addScaledVector(X, -Z.dot(X)).normalize(); Y.crossVectors(Z, X);
    }
  }
  qt.setFromRotationMatrix(M.makeBasis(X, Y, Z));
  // Beim Abheben und Aufsetzen kippt das Auto weich in die neue Lage statt zu springen
  if (rig.ground !== null && Math.abs(s - rig.s) < 12) { if (rig.ground !== ground) rig.off.copy(rig.last).multiply(Q4.copy(qt).invert()); } else rig.off.identity();
  rig.off.slerp(I, 1 - Math.exp(-13 * dt)); qt.premultiply(rig.off); rig.ground = ground; rig.s = s; rig.last.copy(qt); X.set(1, 0, 0).applyQuaternion(qt); Y.set(0, 1, 0).applyQuaternion(qt); Z.set(0, 0, 1).applyQuaternion(qt);
  // Nichts darf unter der Fahrbahn liegen
  let up = 0; W.forEach((w, i) => { const r = at(w.x, 0, w.z); H[i] = r.ok && r.h > -1.6 && r.h < .5 ? r.h : .5; if (H[i] < -up) up = -H[i]; }); const rest = ground ? Math.min(up, .06) : 0;
  const tip = TIPS.map(([x, y, z]) => { const r = at(x, y, z), h = r.ok && r.h > -1.6 ? r.h : 1; if (.02 - h > up - rest) up = .02 - h + rest; return h; }); rig.front = Math.min(tip[0], tip[1]) + up - rest; rig.rear = Math.min(tip[2], tip[3]) + up - rest;
  P.addScaledVector(Y, up - rest); W.forEach((w, i) => { const y = ground ? clamp(-(H[i] + up - rest), -.1, .1) : Math.max(-.1, -(H[i] + up)); w.y += (y - w.y) * (y > w.y ? 1 : 1 - Math.exp(-22 * dt)); w.st.position.y = w.r + w.y; });
  root.quaternion.copy(qt); root.position.copy(P);
}
const Q4 = new T.Quaternion();
// Karosserie auf Federn: taucht bei Landungen ein, nickt beim Bremsen, neigt sich in Kurven. Der Boden bleibt über der Straße.
export function springBody(car, o, dt) {
  const b = car.spring ||= { y: 0, vy: 0, p: 0, vp: 0, r: 0, vr: 0 }; b.vy -= o.kick || 0; b.vp += o.nod || 0;
  for (let left = Math.min(dt, .05); left > 0; left -= .008) { const h = Math.min(left, .008); for (const [x, v, t] of [['y', 'vy', o.lift || 0], ['p', 'vp', o.pitch || 0], ['r', 'vr', o.roll || 0]]) { b[v] += ((t - b[x]) * 230 - b[v] * 19) * h; b[x] += b[v] * h; } }
  b.p = clamp(b.p, -.07, .07); b.r = clamp(b.r, -.1, .1); const low = .025 - Math.min((car.rig?.front ?? .18) - 2.6 * Math.max(0, -b.p) - .95 * Math.abs(b.r), (car.rig?.rear ?? .14) - 1.9 * Math.max(0, b.p) - .85 * Math.abs(b.r)); if (b.y < low) { b.y = low; if (b.vy < 0) b.vy *= -.2; } if (b.y > .16) { b.y = .16; b.vy = Math.min(0, b.vy); }
  car.body.position.y = b.y; car.body.rotation.set(b.p, 0, b.r);
}
