// Das Auto: ein flacher Renner mit freistehenden Rädern, komplett aus Kurven gebaut.
import * as T from '../vendor/three.min.js';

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

export function makeCar(color, accent, ghost = false) {
  const root = new T.Group(), body = new T.Group(); root.add(body);
  const mat = (c, o = {}) => ghost ? new T.MeshBasicMaterial({ color, transparent: true, opacity: 0.26, depthWrite: false }) : new T.MeshPhongMaterial({ color: c, shininess: 90, specular: 0x8899aa, ...o });
  const paint = mat(color), dark = mat(0x15171c, { shininess: 30, specular: 0x333333 }), acc = mat(accent), glass = mat(0x0b1622, { shininess: 200, specular: 0xffffff }), rim = mat(0xd8dde4), tyre = mat(0x101114, { shininess: 8, specular: 0x222222 });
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
  // Räder
  const wheels = [], wg = (r, w) => { const p = [[r * .55, -w / 2], [r * .9, -w / 2], [r, -w * .36], [r, w * .36], [r * .9, w / 2], [r * .55, w / 2]].map(q => new T.Vector2(q[0], q[1])); const g = new T.LatheGeometry(p, 24); g.rotateZ(Math.PI / 2); return g; };
  for (const [x, z, r, w, front] of [[-.92, -1.55, .38, .36, 1], [.92, -1.55, .38, .36, 1], [-.95, 1.35, .44, .5, 0], [.95, 1.35, .44, .5, 0]]) {
    const st = new T.Group(); st.position.set(x, r, z); body.add(st); const sp = new T.Group(); st.add(sp); sp.add(new T.Mesh(wg(r, w), tyre));
    const cg = new T.CylinderGeometry(r * .56, r * .56, w * .8, 20); cg.rotateZ(Math.PI / 2); sp.add(new T.Mesh(cg, dark));
    for (let i = 0; i < 5; i++) { const b = new T.Mesh(new T.BoxGeometry(w * .86, r * 1.02, .07), rim); b.rotation.x = i / 5 * Math.PI; sp.add(b); }
    wheels.push({ st, sp, r, front }); if (front) { const arm = new T.Mesh(new T.BoxGeometry(.7, .04, .05), dark); arm.position.set(-Math.sign(x) * .38, .02, .06); st.add(arm); }
  }
  // Lichter und Auspuff
  const glow = c => new T.MeshBasicMaterial({ color: c, transparent: ghost, opacity: ghost ? .4 : 1 });
  const brake = new T.Mesh(new T.BoxGeometry(.34, .07, .04), glow(0xff2a2a)); brake.position.set(0, .56, 2.18); body.add(brake);
  const flames = []; if (!ghost) for (const s of [-1, 1]) { const g = new T.ConeGeometry(.13, 1, 12, 1, true); g.translate(0, .5, 0); g.rotateX(Math.PI / 2); const m = new T.Mesh(g, new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .9, blending: T.AdditiveBlending, depthWrite: false })); m.position.set(s * .2, .42, 2.1); body.add(m); flames.push(m); }
  return { root, body, wheels, brake, flames, paint, acc };
}

const X = new T.Vector3(), Y = new T.Vector3(), Z = new T.Vector3(), M = new T.Matrix4();
export function poseCar(car, p, f, n) {     // Position, Blickrichtung, oben
  Z.set(-f.x, -f.y, -f.z).normalize(); X.crossVectors(n, Z).normalize(); Y.crossVectors(Z, X); M.makeBasis(X, Y, Z); car.root.quaternion.setFromRotationMatrix(M); car.root.position.copy(p);
}
