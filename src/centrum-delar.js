import * as THREE from 'three';
import { plane, rect, box, pane } from './torget.js';

// Byggklossar för de handritade husen i centrum (centrum.js): väggar med verkliga öppningar, gavlar, torn och tak.
const A = 0.9345, S = 0.356; // kvarterens vridning

// Vägg med verkliga öppningar. zones = [[höjd, färg], ...] nedifrån; top = höjd eller funktion av s, kinks = brytpunkter i top
export class Wall {
  constructor(B, a, b, y0, top, zones, kinks = []) { this.B = B; this.w = plane(a, b); this.L = this.w.L; this.y0 = y0; this.top = typeof top === 'function' ? top : () => top; this.z = typeof zones === 'string' ? [[999, zones]] : zones; this.h = []; this.k = kinks; }
  col(y) { return (this.z.find((q) => y < q[0]) || this.z[this.z.length - 1])[1]; }
  // Fönster: s = mitt, y = underkant, W×H. arch = båghöjd, trim = omfattningens färg, tw = dess bredd
  win(s, y, W, H, o = {}) {
    const { B, w } = this, a = s - W / 2, b = s + W / 2, t = y + H, arch = o.arch || 0, d = o.out ?? 0.06;
    this.h.push([a, b, y, t]);
    pane(B, w, a, b, y, t, { cols: [0.5], rows: [0.62], rev: o.trim || '#c9c1b2', ...o });
    const arc = (q) => t - arch + arch * Math.sqrt(Math.max(0, 1 - ((q - s) / (W / 2)) ** 2)), N = 8, c = this.col(t);
    if (arch) for (let i = 0; i < N; i++) { const p = a + (W * i) / N, q = a + (W * (i + 1)) / N; B.quad(w.P(p, arc(p), 0.005), w.P(q, arc(q), 0.005), w.P(q, t, 0.005), w.P(p, t, 0.005), c); }
    if (!o.trim) return;
    const k = o.tw || 0.16, T = t - arch;
    box(B, w, a - k, a, y, T, 0, d, o.trim); box(B, w, b, b + k, y, T, 0, d, o.trim);
    if (!arch) box(B, w, a - k, b + k, t, t + k * 1.2, 0, d + 0.02, o.trim);
    else for (let i = 0; i < N; i++) { const f = (j, r) => { const g = Math.PI - (Math.PI * j) / N; return w.P(s + Math.cos(g) * (W / 2 + r), T + Math.sin(g) * (arch + r), d); }; B.quad(f(i, 0), f(i + 1, 0), f(i + 1, k * 1.3), f(i, k * 1.3), o.trim); }
  }
  hole(a, b, y0, y1) { this.h.push([a, b, y0, y1]); }
  band(y, h, d, c, s0 = 0, s1 = this.L) { box(this.B, this.w, s0, s1, y, y + h, 0, d, c); }
  pil(s, W, y0, y1, d, c) { box(this.B, this.w, s - W / 2, s + W / 2, y0, y1, 0, d, c); }
  // Ritar själva muren runt öppningarna
  done() {
    const { B, w, L, y0 } = this, X = [...new Set([0, L, ...this.k, ...this.h.flatMap((h) => [h[0], h[1]])].filter((s) => s >= 0 && s <= L).map((s) => +s.toFixed(4)))].sort((a, b) => a - b);
    const fill = (a, b, p, q) => { let y = p; for (const [zt, c] of this.z) { if (zt <= y) continue; const e = Math.min(q, zt); rect(B, w, a, b, y, e, c); y = e; if (y >= q) break; } };
    for (let i = 1; i < X.length; i++) {
      const a = X[i - 1], b = X[i], m = (a + b) / 2, ta = this.top(a + 1e-4), tb = this.top(b - 1e-4), lo = Math.min(ta, tb);
      let y = y0; for (const h of this.h.filter((h) => h[0] < m && h[1] > m).sort((p, q) => p[2] - q[2])) { if (h[2] > y) fill(a, b, y, h[2]); y = Math.max(y, h[3]); }
      if (lo > y) fill(a, b, y, lo);
      if (ta - tb > 0.01) tri(B, w.P(a, lo), w.P(b, lo), w.P(a, ta), this.col(lo)); else if (tb - ta > 0.01) tri(B, w.P(a, lo), w.P(b, lo), w.P(b, tb), this.col(lo));
    }
  }
}
export function tri(B, a, b, c, hex) {
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], L = Math.hypot(...n) || 1;
  B.col.set(hex); for (const q of [a, b, c]) { B.p.push(...q); B.n.push(n[0] / L, n[1] / L, n[2] / L); B.c.push(B.col.r, B.col.g, B.col.b); }
}
// Svarvad form (torn, huvar, spiror): profil [[radie, höjd], ...] nedifrån och upp, c = en färg eller en per steg
export function lathe(B, x, z, y, prof, c, n = 12, turn = 0) {
  const P = (i, [r, h]) => { const g = turn + (Math.PI * 2 * i) / n; return [x + Math.sin(g) * r, y + h, z + Math.cos(g) * r]; };
  for (let k = 1; k < prof.length; k++) for (let i = 0; i < n; i++) { const C = Array.isArray(c) ? c[k - 1] : c, a = P(i, prof[k - 1]), b = P(i + 1, prof[k - 1]), d = P(i + 1, prof[k]), e = P(i, prof[k]); if (prof[k - 1][0] > 0.001) tri(B, a, b, d, C); if (prof[k][0] > 0.001) tri(B, a, d, e, C); }
}
// Trappgavel: skiva med en låda per trappsteg och ljusa täckstenar. steps = [[halvbredd, topp], ...] utifrån och in
export function stepGable(B, w, s, y0, steps, c, cap, d0 = -0.55, d1 = 0.03) {
  steps.forEach(([hw, y], i) => {
    const inner = steps[i + 1]?.[0] ?? 0;
    for (const [a, b] of inner ? [[s - hw, s - inner], [s + inner, s + hw]] : [[s - hw, s + hw]]) { box(B, w, a, b, y0, y, d0, d1, c, true); box(B, w, a - 0.08, b + 0.08, y, y + 0.2, d0 - 0.08, d1 + 0.1, cap, true); }
  });
}
// Husets lokala axlar: F(u, v, h) → [x, y, z]; F.p(u, v) → [x, z]
export const frame = (g, cu = 0, cv = 0, a = A, s = S) => { const F = (u, v, h = 0) => { const U = u + cu, V = v + cv; return [a * U - s * V, g + h, s * U + a * V]; }; F.p = (u, v) => { const q = F(u, v); return [q[0], q[2]]; }; F.g = g; return F; };
// Takyta med fyra hörn (två vid takfoten först); out = lokal riktning [du, höjd, dv]
export const slope = (R, F, a, b, c, d, out, col) => { const o = F(0, 0), e = F(out[0], out[2]), n = [e[0] - o[0], out[1], e[2] - o[2]], L = Math.hypot(a[0] - b[0], a[1] - b[1]); R.quad(F(...a), F(...b), F(...c), F(...d), n, col, 0.01, L); };
// Sadel- eller valmtak. axis = nockens riktning, h0/h1 = valmens indrag i ändarna (0 = gavel), over = takutsprång
export function hipRoof(R, F, u0, u1, v0, v1, eave, ridge, axis, h0, h1, c, over = 0.4) {
  const U = axis === 'u', y = eave - over * ((ridge - eave) / ((U ? v1 - v0 : u1 - u0) / 2)), o0 = h0 ? over : 0, o1 = h1 ? over : 0;
  const Q = U ? (p, q, h) => [p, q, h] : (p, q, h) => [q, p, h], O = U ? (p, q) => [p, 1, q] : (p, q) => [q, 1, p];
  const [p0, p1, q0, q1] = U ? [u0 - o0, u1 + o1, v0 - over, v1 + over] : [v0 - o0, v1 + o1, u0 - over, u1 + over], m = (q0 + q1) / 2, a = Q(p0 + h0 + o0, m, ridge), b = Q(p1 - h1 - o1, m, ridge);
  slope(R, F, Q(p0, q0, y), Q(p1, q0, y), b, a, O(0, -1), c); slope(R, F, Q(p0, q1, y), Q(p1, q1, y), b, a, O(0, 1), c);
  if (h0) slope(R, F, Q(p0, q0, y), Q(p0, q1, y), a, a, O(-1, 0), c); if (h1) slope(R, F, Q(p1, q0, y), Q(p1, q1, y), b, b, O(1, 0), c);
}
// Tvärtak bakom en gavel: nocken går från väggen (wall) in till deep
export const cross = (R, F, dir, along, hw, wall, deep, eave, ridge, c, over = 0) => {
  const Q = dir === 'v' ? (t, d, h) => [t, d, h] : (t, d, h) => [d, t, h], e = wall + Math.sign(wall - deep) * over;
  for (const k of [-1, 1]) slope(R, F, Q(along + k * hw, e, eave), Q(along + k * hw, deep, eave), Q(along, deep, ridge), Q(along, e, ridge), dir === 'v' ? [k, 0.7, 0] : [0, 0.7, k], c);
};
export const block = (B, F, u0, u1, v0, v1, h0, h1, c) => { const a = [[u0, v1], [u1, v1], [u1, v0], [u0, v0]]; a.forEach((q, i) => { const r = a[(i + 1) % 4]; B.quad(F(...q, h0), F(...r, h0), F(...r, h1), F(...q, h1), c); }); B.quad(F(u0, v1, h1), F(u1, v1, h1), F(u1, v0, h1), F(u0, v0, h1), c); };
export const chimney = (B, F, u, v, h0, h1, c, cap, a = 0.75, b = 0.5) => { block(B, F, u - a, u + a, v - b, v + b, h0, h1, c); block(B, F, u - a - 0.12, u + a + 0.12, v - b - 0.12, v + b + 0.12, h1 - 0.45, h1 + 0.05, cap); };
export const at = (w, s, d) => { const p = w.P(s, 0, d); return [p[0], p[2]]; };

// Urtavlor och bokstäver, ritade på duk (inga foton). t = { w, s, y, d, r } eller { text, w, s, y, d, W, H }
export function label(t) {
  const cv = document.createElement('canvas'), c = cv.getContext('2d'), W = t.W || t.r * 2, H = t.H || t.r * 2; cv.width = t.text ? 512 : 256; cv.height = Math.round((cv.width * H) / W); const k = cv.width / 2;
  if (t.text) { c.font = `900 ${Math.round(cv.height * 0.9)}px Georgia, serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = t.col || '#d9b968'; const m = c.measureText(t.text).width; c.translate(k, cv.height / 2); c.scale(Math.min(1, (cv.width * 0.96) / m), 1); c.fillText(t.text, 0, 0); }
  else {
    c.fillStyle = '#23282a'; c.beginPath(); c.arc(k, k, k - 1, 0, 7); c.fill(); c.fillStyle = '#eceade'; c.beginPath(); c.arc(k, k, k * 0.93, 0, 7); c.fill(); c.translate(k, k); c.fillStyle = c.strokeStyle = '#1c1f20';
    for (let i = 0; i < 12; i++) { c.save(); c.rotate((i * Math.PI) / 6); c.fillRect(-5, -k * 0.86, 10, k * 0.2); c.restore(); }
    c.lineCap = 'round'; for (const [q, l, b] of [[-1.05, 0.46, 13], [1.05, 0.72, 8]]) { c.lineWidth = b; c.beginPath(); c.moveTo(0, 0); c.lineTo(Math.sin(q) * k * l, -Math.cos(q) * k * l); c.stroke(); }
  }
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshLambertMaterial({ map: tex, transparent: true, alphaTest: 0.4 })), { a, b } = t.w;
  m.position.set(...t.w.P(t.s, t.y, t.d ?? 0.06)); m.rotation.y = Math.atan2(-(b[1] - a[1]), b[0] - a[0]); m.name = t.text || 'urtavla';
  return m;
}
