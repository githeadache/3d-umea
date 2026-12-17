import * as THREE from 'three';
import { ST, stXZ as X } from './torget-plan.js';
import { Build } from './station.js';
import { GLASS, plane, rect, box, pane, Roof, geo, material } from './torget.js';

// Umeå C, stationshuset från 1896: rött tegel, ljusa band, koppartak, klockgavel och hörntorn. Ritat för hand efter
// foton, kommunens snedbilder och laserdata. u löper längs gatufasaden från väster, v ut mot gatan (torget-plan.js).
const BRICK = '#8f6254', SMYG = '#7a564a', VALV = '#7a4e42', CREAM = '#d0c19c', COP = '#78998c', COP2 = '#8dab9f', RED = '#84392f', DENT = '#53352d', UP = [0, 1, 0], g0 = 10.8;

// Vägg med fri kontur [s, y] och öppningar [mitt, bredd, underkant, överkant, välvd, dörr]
function brick(B, a, b, outline, holes = []) {
  const w = plane(a, b), edge = ([c, ww, y0, y1, arch]) => {
    const r = ww / 2; if (!arch) return [[c - r, y0], [c + r, y0], [c + r, y1], [c - r, y1]];
    const o = [[c - r, y0], [c + r, y0]]; for (let i = 0; i <= 10; i++) { const t = (i / 10) * Math.PI; o.push([c + Math.cos(t) * r, y1 - r + Math.sin(t) * r]); } return o;
  };
  const H = holes.map(edge), V = (l) => l.map((p) => new THREE.Vector2(p[0], p[1])), all = [outline, ...H].flat();
  const tri = (p, q, r, d, c) => one(B, w.P(...p, d), w.P(...q, d), w.P(...r, d), c);
  for (const t of THREE.ShapeUtils.triangulateShape(V(outline), H.map(V))) { const [p, q, r] = t.map((i) => all[i]), A = (q[0] - p[0]) * (r[1] - p[1]) - (r[0] - p[0]) * (q[1] - p[1]); if (A > 0) tri(p, q, r, 0, BRICK); else tri(p, r, q, 0, BRICK); }
  holes.forEach(([c, ww, y0, y1, arch, door], k) => {
    const r = ww / 2;
    if (!arch) { pane(B, w, c - r, c + r, y0, y1, { deep: 0.2, frame: RED, t: 0.09, cols: ww > 1.7 ? [0.33, 0.67] : [0.5], rows: [0.66], rev: SMYG, sill: CREAM, blind: 0 }); box(B, w, c - r - 0.15, c + r + 0.15, y1, y1 + 0.28, 0, 0.05, VALV); return; }
    const o = H[k], i = -0.22, sp = y1 - r, P = w.P, inn = (p) => [c + (p[0] - c) * (1 - 0.1 / r), p[1] < sp ? p[1] + 0.1 : sp + (p[1] - sp) * (1 - 0.1 / r)], n = o.map(inn);
    o.forEach((p, j) => { const q = o[(j + 1) % o.length], z = (j + 1) % o.length; B.quad(P(...p, 0), P(...q, 0), P(...q, i), P(...p, i), SMYG); B.quad(P(...p, i), P(...q, i), P(...n[z], i), P(...n[j], i), RED); });
    for (let j = 1; j < n.length - 1; j++) tri(n[0], n[j], n[j + 1], i, GLASS[k % GLASS.length]);
    for (const x of door ? [-r * 0.5, 0, r * 0.5] : [-r / 3, r / 3]) rect(B, w, c + x - 0.04, c + x + 0.04, y0 + 0.1, sp + Math.sqrt(r * r - x * x) - 0.12, RED, i + 0.04);
    for (const y of door ? [y0 + 2.2] : [y0 + (sp - y0) * 0.5, sp]) rect(B, w, c - r + 0.1, c + r - 0.1, y - 0.05, y + 0.05, RED, i + 0.04);
    if (door) rect(B, w, c - r + 0.1, c + r - 0.1, y0 + 0.05, y0 + 0.9, '#4a1d1a', i + 0.05);
    // Valvbåge i mörkare tegel
    const f = (p, e) => [c + (p[0] - c) * e, sp + (p[1] - sp) * e], e0 = 1 + 0.06 / r, e1 = 1 + 0.42 / r;
    for (let j = 2; j < o.length - 1; j++) { const p = o[j], q = o[j + 1]; B.quad(P(...f(p, e0), 0.05), P(...f(p, e1), 0.05), P(...f(q, e1), 0.05), P(...f(q, e0), 0.05), VALV); B.quad(P(...f(p, e1), 0.05), P(...f(p, e1), 0), P(...f(q, e1), 0), P(...f(q, e1), 0.05), VALV); }
  });
  return w;
}
function one(B, a, b, c, hex) { // en triangel, moturs sett framifrån
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], L = Math.hypot(...n); if (L < 1e-6) return;
  B.col.set(hex); for (const q of [a, b, c]) { B.p.push(...q); B.n.push(n[0] / L, n[1] / L, n[2] / L); B.c.push(B.col.r, B.col.g, B.col.b); }
}
const strip = (B, w, s0, s1, y, h, c, d = 0.05) => box(B, w, s0, s1, y, y + h, 0, d, c);

function station(B, R, K) {
  const G = ST.ground, { wing, wingR, D, L, m0, m1, front: vf, up, eave, ridge, cross, crossR: cR } = ST, P3 = (u, v, y) => { const p = X(u, v); return [p[0], y, p[1]]; };
  // Sockel, ljust band i fönstrens anfangshöjd, gesimsband och tandsnitt
  const band = (w, s0, s1, top) => { strip(B, w, s0, s1, g0, G + 0.65 - g0, '#5f5a55', 0.08); strip(B, w, s0, s1, top - 0.95, 0.4, CREAM, 0.05); strip(B, w, s0, s1, top - 0.32, 0.3, DENT, 0.16); };
  const arch = (c, w = 1.9) => [c, w, 12.75, 16, 1], wall4 = (W, top) => [[0, g0], [W, g0], [W, top], [0, top]];
  // Sadeltak u0–u1, v0–v1 med nock längs u eller v
  const gable = (u0, u1, v0, v1, e, r, axis, o = 0.35) => {
    if (axis === 'u') { const m = (v0 + v1) / 2, k = (r - e) / ((v1 - v0) / 2); for (const [v, s] of [[v0 - o, -1], [v1 + o, 1]]) R.quad(P3(u0, v, e - k * o), P3(u1, v, e - k * o), P3(u1, m, r), P3(u0, m, r), [ST.N[0] * s, 1, ST.N[1] * s], COP, u0 + 0.01, u1 + 0.01); }
    else { const m = (u0 + u1) / 2, k = (r - e) / ((u1 - u0) / 2); for (const [u, s] of [[u0 - o, -1], [u1 + o, 1]]) R.quad(P3(u, v0, e - k * o), P3(u, v1, e - k * o), P3(m, v1, r), P3(m, v0, r), [ST.U[0] * s, 1, ST.U[1] * s], COP, 50, 50 + v1 - v0); }
  };
  // Plåtkam längs en gavel, med små tegeltinnar [s, y, bredd, höjd]
  const coping = (w, pts, tops = []) => {
    const p = w.P; for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i]; R.quad(p(a[0], a[1] + 0.22, 0.22), p(b[0], b[1] + 0.22, 0.22), p(b[0], b[1] + 0.22, -0.4), p(a[0], a[1] + 0.22, -0.4), UP, COP2); K.quad(p(a[0], a[1] - 0.12, 0.2), p(b[0], b[1] - 0.12, 0.2), p(b[0], b[1] + 0.22, 0.2), p(a[0], a[1] + 0.22, 0.2), '#89a89c'); }
    for (const [s, y, k, h] of tops) { box(B, w, s - k / 2, s + k / 2, y - 0.5, y + h, -0.5, 0.3, BRICK, true); for (const q of [-1, 1]) R.quad(p(s - k / 2 - 0.1, y + h, -0.1 + q * 0.5), p(s + k / 2 + 0.1, y + h, -0.1 + q * 0.5), p(s + k / 2 + 0.1, y + h + 0.4, -0.1), p(s - k / 2 - 0.1, y + h + 0.4, -0.1), UP, COP2); }
  };

  // Flyglarna: en våning med sadeltak och två bågfönster åt varje håll
  for (const [u0, u1, holes] of [[0, m0, [arch(2.3), arch(5.4)]], [m1, L, [arch(2.7, 2.1), arch(6.2, 2.1)]]]) {
    const W = u1 - u0; band(brick(B, X(u0, 0), X(u1, 0), wall4(W, wing), holes), 0, W, wing); band(brick(B, X(u1, -D), X(u0, -D), wall4(W, wing), [arch(W * 0.3), arch(W * 0.7)]), 0, W, wing);
    gable(u0, u1, -D, 0, wing, wingR, 'u');
  }
  for (const [a, b] of [[X(0, -D), X(0, 0)], [X(L, 0), X(L, -D)]]) { const w = brick(B, a, b, [[0, g0], [D, g0], [D, wing], [D / 2, wingR + 0.1], [0, wing]], [arch(3.4), arch(D - 3.4), [D / 2, 1.3, 18.3, 19.9]]); band(w, 0, D, wing); coping(w, [[-0.3, wing], [D / 2, wingR + 0.2], [D + 0.3, wing]], [[0.1, wing, 0.7, 0.9], [D / 2, wingR, 0.8, 1.1], [D - 0.1, wing, 0.7, 0.9]]); }

  // Mittkroppens bottenvåning med entré, terrass ovanpå
  const M = m1 - m0, T = wing + 0.1;
  { const w = brick(B, X(m0, vf), X(m1, vf), wall4(M, T), [arch(4.9, 2), [7.9, 2.1, 12, 16, 1, 1], arch(11.2, 2), arch(16, 2)]); band(w, 0, M, T);
    for (const [a, b] of [[X(m0, 0), X(m0, vf)], [X(m1, vf), X(m1, 0)]]) band(brick(B, a, b, wall4(vf, T)), 0, vf, T);
    R.quad(P3(m0, up, T + 0.02), P3(m1, up, T + 0.02), P3(m1, vf + 0.25, T + 0.02), P3(m0, vf + 0.25, T + 0.02), UP, '#6a867b');
    for (const y of [0.35, 0.7, 1.05]) box(B, w, 4.6, M - 0.1, T + y, T + y + 0.04, -0.15, -0.1, '#2c3130', true); for (let s = 4.6; s < M; s += 1.4) box(B, w, s, s + 0.04, T, T + 1.09, -0.15, -0.1, '#2c3130', true);
    box(B, w, 6.7, 9.1, g0, G + 0.5, 0, 1.2, '#8b8781'); box(B, w, 6.7, 9.1, g0, G + 0.33, 1.2, 1.55, '#8b8781'); box(B, w, 6.7, 9.1, g0, G + 0.16, 1.55, 1.9, '#8b8781'); }

  // Övre väggen mot gatan: frontespis med klocka mellan två mindre gavlar
  const c0 = cross[0] - m0, c1 = cross[1] - m0, cm = (c0 + c1) / 2, sR = 25.3, side = [[0, 3.9], [M - 3.9, M]];
  { const w = brick(B, X(m0, up), X(m1, up), [[0, 17], [M, 17], [M, 22.7], [M - 1.95, sR], [M - 3.9, 22.7], [c1 + 0.1, 22.7], [c1 - 0.5, 23], [cm, cR], [c0 + 0.5, 23], [c0 - 0.1, 22.7], [3.9, 22.7], [1.95, sR], [0, 22.7]],
      [[5.9, 1.25, 18, 19.95], [cm, 1.25, 18, 19.95], [12.6, 0.8, 18.1, 19.7, 1], [16.9, 1.4, 18, 20.1], [cm, 1.9, 21.75, 23.7], [1.95, 1.25, 22, 24], [M - 1.95, 1.35, 22, 24]]);
    strip(B, w, 3.9, M - 3.9, 20.75, 0.42, CREAM, 0.05); strip(B, w, 3.9, M - 3.9, 21.2, 0.16, DENT, 0.14); for (const x of [c0 + 1.3, c1 - 1.3]) strip(B, w, x - 0.45, x + 0.45, 22.5, 0.4, CREAM, 0.04);
    for (const [a, b] of side) coping(w, [[a - 0.25, 22.6], [(a + b) / 2, sR + 0.05], [b + 0.25, 22.6]], [[(a + b) / 2, sR, 0.6, 0.6]]);
    coping(w, [[c0 + 0.3, 22.9], [cm, cR + 0.05], [c1 - 0.3, 22.9]], [[c0 + 0.5, 22.9, 0.7, 0.7], [cm, cR, 0.9, 1.1], [c1 - 0.5, 22.9, 0.7, 0.7]]);
    const C = [cm, 25.35], at = (r, t, d, o = 0) => w.P(C[0] + Math.cos(t) * r - Math.sin(t) * o, C[1] + Math.sin(t) * r + Math.cos(t) * o, d);
    for (const [r0, r1, d, c] of [[0, 0.72, 0.1, '#f2f0e8'], [0.72, 0.84, 0.12, '#2a2a28'], [0.84, 1.08, 0.08, VALV]]) for (let i = 0; i < 28; i++) { const a = (i / 14) * Math.PI, b = ((i + 1) / 14) * Math.PI; if (r0) K.quad(at(r0, a, d), at(r1, a, d), at(r1, b, d), at(r0, b, d), c); else one(K, at(0, 0, d), at(r1, a, d), at(r1, b, d), c); }
    const hand = (t, a, b, o, d) => K.quad(at(a, t, d, -o), at(b, t, d, -o), at(b, t, d, o), at(a, t, d, o), '#1b1b1a');
    for (let i = 0; i < 12; i++) hand((i / 6) * Math.PI, 0.54, 0.67, 0.03, 0.13); hand(2.35, -0.08, 0.4, 0.04, 0.14); hand(1.02, -0.08, 0.58, 0.03, 0.15); }

  // Baksidan mot spåren, med glastak längs plattformen
  { const w = brick(B, X(m1, -D), X(m0, -D), [[0, g0], [M, g0], [M, eave], [M - c0, eave + 0.2], [M - cm, cR], [M - c1, eave + 0.2], [0, eave]], [arch(2.6), arch(6.2), arch(M / 2), arch(M - 6.2), arch(M - 2.6), ...[1.9, 5.8, 8.6, 11.4, 14.4, 17.6].map((c) => [c, 1.2, 18.7, 20.5]), [M - cm, 1.8, 22.3, 24.1]]); band(w, 0, M, wing);
    strip(B, w, 0, M, 21.2, 0.3, CREAM, 0.05); coping(w, [[M - c1 - 0.2, eave + 0.2], [M - cm, cR + 0.05], [M - c0 + 0.2, eave + 0.2]], [[M - cm, cR, 0.8, 0.8]]);
    const q = plane(X(L, -D), X(0, -D)); for (let s = 0; s < L - 0.1; s += 1.42) { const e = Math.min(L, s + 1.37); R.quad(q.P(s + 0.05, 15.9, 2.6), q.P(e, 15.9, 2.6), q.P(e, 16.9, 0.02), q.P(s + 0.05, 16.9, 0.02), UP, '#8fa6a2'); K.beam(q.P(s, 15.88, 2.65), q.P(s, 16.88, 0), 0.07, 0.09, '#67857a'); } K.beam(q.P(0, 15.8, 2.62), q.P(L, 15.8, 2.62), 0.1, 0.14, '#67857a'); }
  // Mittkroppens gavlar, taken och skorstenarna
  const dW = up + D; for (const [a, b] of [[X(m0, -D), X(m0, up)], [X(m1, up), X(m1, -D)]]) { const w = brick(B, a, b, [[0, g0], [dW, g0], [dW, eave], [dW / 2, ridge + 0.2], [0, eave]], [[dW / 2 - 1.5, 1.1, 22.3, 23.9], [dW / 2 + 1.5, 1.1, 22.3, 23.9]]); strip(B, w, 0, dW, 21.1, 0.35, CREAM, 0.05); coping(w, [[-0.2, eave], [dW / 2, ridge + 0.25], [dW + 0.2, eave]], [[dW / 2, ridge, 1.5, 1.7]]); }
  gable(m0, m1, -D, up, eave, ridge, 'u'); gable(cross[0], cross[1], -D, up, eave, cR, 'v', 0.1); for (const [a, b] of side) gable(m0 + a, m0 + b, up - 4.2, up, 22.65, sR, 'v', 0.1);
  for (const [u, v] of [[m0 + 5.2, -5.6], [m0 + 14.4, -5.6], [m0 + 17, -8.6], [m0 + 3.1, -8.6]]) { const w = plane(X(u - 0.6, v), X(u + 0.6, v)); box(B, w, 0, 1.2, 24.5, 28.1, -0.45, 0.45, BRICK, true); box(B, w, -0.08, 1.28, 27.6, 27.8, -0.53, 0.53, CREAM, true); box(K, w, -0.12, 1.32, 28.1, 28.35, -0.57, 0.57, COP2, true); }

  // Åttkantigt hörntorn med kopparhuv till vänster om entrén
  { const c = [m0 + 1.3, vf - 0.2], r = 2.15, V = (i, q = r) => X(c[0] + Math.cos(((i + 0.5) * Math.PI) / 4) * q, c[1] + Math.sin(((i + 0.5) * Math.PI) / 4) * q), s = 2 * r * Math.sin(Math.PI / 8), ty = 19.2, pr = [[r + 0.25, ty], [r * 0.93, 20.1], [r * 0.7, 20.85], [r * 0.35, 21.25], [0.02, 21.35]];
    for (let i = 0; i < 8; i++) {
      const w = brick(B, V(i + 1), V(i), wall4(s, ty), [...(i < 3 ? [[s / 2, 1.1, 13, 15.6]] : []), [s / 2, 0.8, 18.05, 18.75]]); band(w, 0, s, T); strip(B, w, 0, s, ty - 0.2, 0.22, DENT, 0.14);
      const t = ((i + 1) * Math.PI) / 4, o = X(c[0] + Math.cos(t), c[1] + Math.sin(t)), m = X(...c), q = (j, k) => { const p = V(j, pr[k][0]); return [p[0], pr[k][1], p[1]]; };
      for (let k = 1; k < pr.length; k++) R.quad(q(i + 1, k - 1), q(i, k - 1), q(i, k), q(i + 1, k), [o[0] - m[0], 0.6, o[1] - m[1]], i % 2 ? COP : '#809f93');
    } }
  // Runda lyktor på gatufasaden
  for (const [u, v] of [[0.9, 0], [3.85, 0], [m0 + 6.45, vf], [m0 + 9.5, vf], [m0 + 13.6, vf], [m1 + 0.9, 0], [m1 + 4.4, 0]]) { const p = X(u, v + 0.35), q = (t, rr, y) => [p[0] + Math.cos(t) * rr, 14.9 + y, p[1] + Math.sin(t) * rr]; for (let i = 0; i < 6; i++) { const a = (i * Math.PI) / 3, b = a + Math.PI / 3; for (const y of [0.22, -0.22]) R.quad(q(a, 0.19, 0), q(b, 0.19, 0), q(b, 0.02, y), q(a, 0.02, y), [Math.cos(a + 0.5), y * 2, Math.sin(a + 0.5)], y > 0 ? '#f0ede2' : '#e2dfd4'); } }
}

export function buildUmeaC() {
  const out = new THREE.Group(), B = new Build(), R = new Roof(), K = new Build(); out.name = 'stationshuset'; station(B, R, K);
  for (const [o, kind, name] of [[B, 'tegel', 'Umeå C'], [R, 'tak', 'Umeå C, koppartak'], [K, 'puts', 'Umeå C, klocka och plåt']]) { const m = new THREE.Mesh(geo(o), material(kind)); m.name = name; out.add(m); }
  return out;
}
