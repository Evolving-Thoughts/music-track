// Die gezeichnete Fahrbahn als Fläche. Bild und Räder benutzen dieselben Dreiecke, sonst sinkt das Auto dort ein,
// wo sich die Straße in die Schräglage dreht.
import { clamp } from './dmath.js?v=16216232';
import { DS } from './track.js?v=16216232';

export const COLS = 12;          // so viele Bahnen liegen nebeneinander
export const drawn = (tr, i) => i >= 0 && i < tr.n - 1 && !tr.gap[i + 1];

// Punkt der Fahrbahn unter (oder über) P. o.h ist der Abstand entlang der Senkrechten, o.ok sagt, ob dort Straße liegt.
export function roadAt(tr, px, py, pz, s, o) {
  let i = clamp(Math.floor(s / DS), 0, tr.n - 2), f = clamp(s / DS - i, 0, 1), hw = tr.w[i] / 2;
  let q = ((px - tr.px[i]) * tr.bx[i] + (py - tr.py[i]) * tr.by[i] + (pz - tr.pz[i]) * tr.bz[i]) / hw;
  for (let r = 0; ; r++) {
    const j = i + 1, u0 = (clamp(q, -1, 1) + 1) / 2 * COLS, c = Math.min(COLS - 1, Math.floor(u0)), u = u0 - c, k0 = 2 * c / COLS - 1, k1 = 2 * (c + 1) / COLS - 1, wi = tr.w[i] / 2, wj = tr.w[j] / 2, first = u + f <= 1;
    // Ecken der Zelle: a b hinten, c d vorn. Die Diagonale läuft von b nach c.
    const bx = tr.px[i] + tr.bx[i] * wi * k1, by = tr.py[i] + tr.by[i] * wi * k1, bz = tr.pz[i] + tr.bz[i] * wi * k1, cx = tr.px[j] + tr.bx[j] * wj * k0, cy = tr.py[j] + tr.by[j] * wj * k0, cz = tr.pz[j] + tr.bz[j] * wj * k0;
    let ax, ay, az, ux, uy, uz, vx, vy, vz, g, h;
    if (first) { ax = tr.px[i] + tr.bx[i] * wi * k0; ay = tr.py[i] + tr.by[i] * wi * k0; az = tr.pz[i] + tr.bz[i] * wi * k0; ux = bx - ax; uy = by - ay; uz = bz - az; vx = cx - ax; vy = cy - ay; vz = cz - az; g = u; h = f; }
    else { ax = tr.px[j] + tr.bx[j] * wj * k1; ay = tr.py[j] + tr.by[j] * wj * k1; az = tr.pz[j] + tr.bz[j] * wj * k1; ux = ax - cx; uy = ay - cy; uz = az - cz; vx = ax - bx; vy = ay - by; vz = az - bz; g = u - 1; h = f - 1; }
    const sx = ax + ux * g + vx * h, sy = ay + uy * g + vy * h, sz = az + uz * g + vz * h, ex = px - sx, ey = py - sy, ez = pz - sz;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1; nx /= l; ny /= l; nz /= l;
    if (nx * tr.nx[i] + ny * tr.ny[i] + nz * tr.nz[i] < 0) { nx = -nx; ny = -ny; nz = -nz; }
    if (r === 4) { o.x = sx; o.y = sy; o.z = sz; o.nx = nx; o.ny = ny; o.nz = nz; o.h = ex * nx + ey * ny + ez * nz; o.q = q; o.ok = drawn(tr, i) && Math.abs(q) <= 1.001; return o; }
    // im Dreieck auf P zulaufen
    f += (ex * vx + ey * vy + ez * vz) / (vx * vx + vy * vy + vz * vz); q += (ex * ux + ey * uy + ez * uz) / (ux * ux + uy * uy + uz * uz) * 2 / COLS;
    if (r < 3) while (f > 1 && i < tr.n - 2) { f--; i++; } if (r < 3) while (f < 0 && i > 0) { f++; i--; } f = clamp(f, 0, 1);
  }
}
