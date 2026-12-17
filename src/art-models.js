import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Konstverken ritade efter foton (Wikimedia Commons och kommunens konstrunda). Framsidan är +z (mot fotografen),
// x åt höger i bilden, meter. Förenklade tolkningar: form, proportioner och färg följer fotot, inte varje detalj.
// bake() slår ihop varje verk till en eller två meshar med färg i hörnen, så de kostar lite att rita.

// ---------- Material: färg + fläckfärg (patina, rost, stenkorn) ----------
const cache = new Map();
function P(color, alt = null, amt = 0.6, f = 6, shine = 0) {
  const k = [color, alt, amt, f, shine].join(); let m = cache.get(k);
  if (!m) { m = new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide }); m.userData = { art: true, alt: alt && new THREE.Color(alt), amt, f, shine }; cache.set(k, m); }
  return m;
}
const LAM = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
const SHINE = new THREE.MeshPhongMaterial({ vertexColors: true, side: THREE.DoubleSide, specular: '#9a9a9a', shininess: 70 });
// Lite studsljus så att formerna syns även på skuggsidan
for (const m of [LAM, SHINE]) { m.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * 0.07;'); }; m.customProgramCacheKey = () => 'konst'; }
const hash = (x, y, z) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };
function noise(x, y, z) {
  const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z), s = (t) => t * t * (3 - 2 * t), a = s(x - X), b = s(y - Y), c = s(z - Z), L = (p, q, t) => p + (q - p) * t;
  const e = (k) => L(L(hash(X, Y, Z + k), hash(X + 1, Y, Z + k), a), L(hash(X, Y + 1, Z + k), hash(X + 1, Y + 1, Z + k), a), b);
  return L(e(0), e(1), c);
}
export function bake(g) {
  g.updateMatrixWorld(true); const inv = g.matrixWorld.clone().invert(), by = [[], []], rest = [];
  g.traverse((o) => { if (!o.isMesh) return; const u = o.material.userData; if (u?.art) by[u.shine ? 1 : 0].push(o); else rest.push(o); });
  const out = [];
  by.forEach((l, i) => {
    if (!l.length) return;
    const parts = l.map((o) => {
      let q = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone(); for (const n of Object.keys(q.attributes)) if (n !== 'position' && n !== 'normal') q.deleteAttribute(n); q.morphAttributes = {};
      q.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
      const { alt, amt, f } = o.material.userData, p = q.attributes.position, c = new Float32Array(p.count * 3), k = new THREE.Color();
      for (let j = 0; j < p.count; j++) { const x = p.getX(j), y = p.getY(j), z = p.getZ(j); k.copy(o.material.color); if (alt) { const n = noise(x * f, y * f, z * f) * 0.65 + noise(x * f * 3.1, y * f * 3.1, z * f * 3.1) * 0.35; k.lerp(alt, Math.max(0, Math.min(1, (n - 0.35) * 2.2)) * amt); } const l = (k.r * 0.3 + k.g * 0.59 + k.b * 0.11) * 0.36; k.setRGB(Math.min(1, (k.r * 0.64 + l) * 1.2), Math.min(1, (k.g * 0.64 + l) * 1.2), Math.min(1, (k.b * 0.64 + l) * 1.2)); k.toArray(c, j * 3); } // spelets ljus mättar färgerna: dämpas här
      q.setAttribute('color', new THREE.BufferAttribute(c, 3)); return q;
    });
    out.push(new THREE.Mesh(mergeGeometries(parts), i ? SHINE : LAM)); parts.forEach((q) => q.dispose());
  });
  rest.forEach((o) => { const m = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld); o.removeFromParent(); m.decompose(o.position, o.quaternion, o.scale); });
  g.clear(); g.add(...out, ...rest); return g;
}

// ---------- Byggdelar ----------
function add(g, geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); g.add(m); return m; }
const box = (g, mat, w, h, d, x, y, z, rx, ry, rz) => add(g, new THREE.BoxGeometry(w, h, d), mat, x, y + h / 2, z, rx, ry, rz); // y = undersidan
const cyl = (g, mat, r0, r1, h, x, y, z, n = 20) => add(g, new THREE.CylinderGeometry(r1, r0, h, n), mat, x, y + h / 2, z);
const ball = (g, mat, r, x, y, z, sx = 1, sy = 1, sz = 1, rz = 0) => { const m = add(g, new THREE.SphereGeometry(r, 20, 14), mat, x, y, z, 0, 0, rz); m.scale.set(sx, sy, sz); return m; };
const group = (g, x = 0, y = 0, z = 0, ry = 0, k = 1) => { const f = new THREE.Group(); f.position.set(x, y, z); f.rotation.y = ry; f.scale.setScalar(k); g.add(f); return f; };
// Mjuk kropp längs en bana. rader [x, y, z, ra, rb]: ra = halva bredden i sidled, rb = halva djupet mot ref
function loft(g, mat, rows, { seg = 10, sub = 4, ref = [0, 0, 1], cap = true, pow = 1, wob = null } = {}) {
  const V = rows.map((r) => new THREE.Vector3(r[0], r[1], r[2])), R = rows.map((r) => [r[3], r[4] ?? r[3]]), n = (rows.length - 1) * sub, curve = new THREE.CatmullRomCurve3(V, false, 'centripetal');
  const C = [], cr = (a, b, c, d, t) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
  for (let i = 0; i <= n; i++) { const t = i / n, f = t * (rows.length - 1), k = Math.min(rows.length - 2, Math.floor(f)), u = f - k, q = (j) => R[Math.max(0, Math.min(R.length - 1, j))]; C.push({ p: curve.getPoint(t), t: curve.getTangent(t).normalize(), r: [0, 1].map((j) => Math.max(0.002, cr(q(k - 1)[j], q(k)[j], q(k + 1)[j], q(k + 2)[j], u))) }); }
  let B = new THREE.Vector3(...ref); B.addScaledVector(C[0].t, -B.dot(C[0].t)); if (B.lengthSq() < 0.02) { B.set(0, 1, 0); B.addScaledVector(C[0].t, -B.dot(C[0].t)); } B.normalize();
  const rings = [], ring = (p, t, ra, rb, i) => { const A = new THREE.Vector3().crossVectors(B, t).normalize(), o = []; for (let j = 0; j < seg; j++) { const a = (j / seg) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), e = (v) => Math.sign(v) * Math.abs(v) ** pow, w = wob ? wob(i / n, a) : 1; o.push(p.clone().addScaledVector(A, e(c) * ra * w).addScaledVector(B, e(s) * rb * w)); } rings.push(o); };
  const m = (q) => Math.min(...q.r);
  if (cap) for (const a of [1.35, 0.9, 0.45]) ring(C[0].p.clone().addScaledVector(C[0].t, -Math.sin(a) * m(C[0])), C[0].t, C[0].r[0] * Math.cos(a), C[0].r[1] * Math.cos(a), 0);
  C.forEach((q, i) => { B.addScaledVector(q.t, -B.dot(q.t)).normalize(); ring(q.p, q.t, q.r[0], q.r[1], i); });
  const E = C[n]; if (cap) for (const a of [0.45, 0.9, 1.35]) ring(E.p.clone().addScaledVector(E.t, Math.sin(a) * m(E)), E.t, E.r[0] * Math.cos(a), E.r[1] * Math.cos(a), n);
  const pos = rings.flat().flatMap((v) => [v.x, v.y, v.z]), idx = []; for (let i = 1; i < rings.length; i++) for (let j = 0; j < seg; j++) { const a = (i - 1) * seg + j, b = (i - 1) * seg + ((j + 1) % seg); idx.push(a, b, a + seg, b, b + seg, a + seg); }
  for (const [k, f] of [[0, 1], [rings.length - 1, -1]]) for (let j = 1; j < seg - 1; j++) idx.push(k * seg, k * seg + (f > 0 ? j + 1 : j), k * seg + (f > 0 ? j : j + 1));
  const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); q.setIndex(idx); q.computeVertexNormals(); return add(g, q, mat);
}
// Plan form utskuren ur en skiva, ur punkter [x, y]; hål som extra listor
function plate(g, mat, pts, depth, z = 0, holes = [], smooth = false, bevel = 0) {
  const path = (l) => (smooth ? new THREE.SplineCurve([...l, l[0]].map((p) => new THREE.Vector2(...p))).getPoints(l.length * 5).slice(0, -1) : l.map((p) => new THREE.Vector2(...p)));
  const s = new THREE.Shape(path(pts)); for (const h of holes) s.holes.push(new THREE.Path(path(h)));
  return add(g, new THREE.ExtrudeGeometry(s, { depth: depth - 2 * bevel, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2 }), mat, 0, 0, z - depth / 2 + bevel);
}
// Böjt plåtband med skiftande bredd; djupet växlar så att det korsar sig självt
function band(g, mat, pts, w) {
  const c = new THREE.SplineCurve(pts.map((p) => new THREE.Vector2(...p))), N = pts.length * 8, pos = [], idx = []; for (let i = 0; i <= N; i++) { const t = i / N, p = c.getPoint(t), d = c.getTangent(t), u = t * (w.length - 1), k = Math.min(w.length - 2, Math.floor(u)), h = (w[k] + (w[k + 1] - w[k]) * (u - k)) / 2, z = 0.14 * Math.sin(t * Math.PI * 4 + 0.6), v = 0.1 * Math.cos(t * Math.PI * 4); pos.push(p.x - d.y * h, p.y + d.x * h, z + v * h * 2, p.x + d.y * h, p.y - d.x * h, z - v * h * 2); if (i) idx.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2, i * 2 - 1, i * 2 + 1); }
  const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); q.setIndex(idx); q.computeVertexNormals(); return add(g, q, mat);
}
const px = (x0, y0, k) => (l) => l.map(([x, y, r, r2]) => (r == null ? [(x - x0) / k, (y0 - y) / k] : [(x - x0) / k, (y0 - y) / k, 0, r / k, (r2 ?? r) / k])); // avläst ur foto: bildpunkter → meter
// Grov sten: låda med ojämn yta
function rock(g, mat, w, h, d, x, y, z, rough = 0.06, n = 6) {
  const q = new THREE.BoxGeometry(w, h, d, n, n, n), p = q.attributes.position;
  for (let i = 0; i < p.count; i++) { const a = p.getX(i), b = p.getY(i), c = p.getZ(i), s = (k) => (noise(a * 4 + k, b * 4 + k * 2, c * 4 + x) - 0.5) * 2 * rough; p.setXYZ(i, a + s(3), b > h / 2 - 0.001 ? b + s(7) * 0.2 : b + s(7) * 0.6, c + s(11)); }
  q.computeVertexNormals(); return add(g, q, mat, x, y + h / 2, z);
}
function canvasPlane(w, h, W, H, draw, o = {}) {
  const cv = Object.assign(document.createElement('canvas'), { width: W, height: H }), c = cv.getContext('2d'); draw(c, W, H);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshLambertMaterial({ map: t, ...o, ...(o.glow ? { emissiveMap: t, emissive: '#ffffff', glow: undefined } : {}) }));
}

// ---------- Huvud och kropp ----------
// r = halva huvudhöjden. hair: { mat, top, back, fluff } ritas som ett skal utanför skallen
function head(g, mat, r, x, y, z, { ry = 0, rx = 0, rz = 0, hair = null, beard = null, brow = 1, female = 0, ears = true, eyes = null } = {}) {
  const f = group(g, x, y, z); f.rotation.set(rx, ry, rz, 'YXZ');
  const G = (a, b, u, v, su, sv) => Math.exp(-(((a - u) / su) ** 2) - ((b - v) / sv) ** 2);
  const shape = (a, b, c) => { let X = 0.71 * a, Z = 0.86 * c; if (b < 0) { X *= 1 - (0.3 + female * 0.08) * b * b; Z *= 1 - 0.14 * b * b; } if (c > 0) Z += 0.24 * G(a, b, 0, -0.16, 0.12, 0.15) + 0.1 * G(a, b, 0, 0.02, 0.09, 0.2) - 0.1 * (G(a, b, 0.32, 0.06, 0.15, 0.1) + G(a, b, -0.32, 0.06, 0.15, 0.1)) + 0.045 * brow * G(a, b, 0, 0.23, 0.48, 0.08) + 0.075 * G(a, b, 0, -0.47, 0.2, 0.045) + 0.07 * G(a, b, 0, -0.57, 0.17, 0.04) - 0.03 * G(a, b, 0, -0.66, 0.2, 0.04) + 0.09 * G(a, b, 0, -0.82, 0.2, 0.12) + 0.04 * (G(a, b, 0.45, -0.2, 0.2, 0.2) + G(a, b, -0.45, -0.2, 0.2, 0.2)); return [X, b, Z]; };
  const skin = (fn, seg = 34) => { const q = new THREE.SphereGeometry(1, seg, Math.round(seg * 0.8)), p = q.attributes.position; for (let i = 0; i < p.count; i++) p.setXYZ(i, ...fn(p.getX(i), p.getY(i), p.getZ(i)).map((v) => v * r)); q.computeVertexNormals(); return q; };
  add(f, skin(shape), mat);
  if (ears) for (const s of [-1, 1]) ball(f, mat, r * 0.2, s * r * 0.71, -r * 0.05, -r * 0.05, 0.35, 1, 0.65);
  if (eyes) for (const s of [-1, 1]) ball(f, eyes, r * 0.07, s * r * 0.23, r * 0.06, r * 0.72);
  if (hair) { const { m, line = 0.45, fluff = 0.1, long = 0 } = hair; add(f, skin((a, b, c) => { const [X, Y, Z] = shape(a, b, Math.min(c, 0.75)), edge = c > 0 ? line + 0.15 * (1 - c) - Math.abs(a) * (0.55 + long) : -0.45 - long, k = Math.max(0, Math.min(1, (b - edge) / 0.16)), n = 1 + fluff * (0.6 + 0.8 * noise(a * 5 + 9, b * 5, c * 5)), s = 0.9 + (n - 0.9) * k; return [X * s, Y * s, Z * s]; }), m); }
  if (beard) { ball(f, beard, r * 0.26, 0, -r * 0.8, r * 0.62, 0.8, 1.1, 0.7); for (const s of [-1, 1]) ball(f, beard, r * 0.17, s * r * 0.15, -r * 0.36, r * 0.88, 1.25, 0.42, 0.55, -s * 0.35); }
  return f;
}
const J0 = { hip: [0, 0.94, 0], waist: [0, 1.1, 0], chest: [0, 1.3, 0], neck: [0, 1.5, 0], head: [0, 1.67, 0.02], sh: [0.19, 1.43, 0], el: [0.25, 1.16, -0.03], ha: [0.27, 0.9, 0.04], le: [0.1, 0.9, 0], kn: [0.105, 0.5, 0.03], an: [0.105, 0.09, 0], to: [0.125, 0.04, 0.17] };
// Människa: leder i meter för 1,8 m längd. L = vänster i bilden (x < 0), R = höger. J: { hip, …, elL, elR, knL … }
function human(g, m, J = {}, o = {}) {
  const w = o.w || 1, W = o.legW || w, f = o.f || [0, 0, 1], K = m.skin || m, q = { skin: K, top: m.top || K, legs: m.legs || K, shoe: m.shoe || K, hair: m.hair }, j = (n) => J[n] || J0[n], s = (n, d) => J[n + (d < 0 ? 'L' : 'R')] || [J0[n][0] * d, J0[n][1], J0[n][2]], at = (p, a, b) => [...p, a, b ?? a];
  loft(g, q.top, [at(j('hip'), 0.165 * w, 0.115 * w), at(j('waist'), 0.135 * w, 0.1 * w), at(j('chest'), 0.175 * w, 0.12 * w), at(j('neck').map((v, i) => v + (j('chest')[i] - v) * 0.3), 0.15 * w, 0.085 * w), at(j('neck'), 0.06, 0.06)], { ref: f, seg: 16 });
  loft(g, q.skin, [at(j('neck'), 0.056), at(j('head').map((v, i) => j('neck')[i] + (v - j('neck')[i]) * 0.6), 0.052)], { cap: false });
  { const a = s('sh', -1), b = s('sh', 1), n = j('neck'), c = j('chest'), k = [0, 1, 2].map((i) => (a[i] + b[i]) / 2 * 0.7 + (n[i] * 0.6 + c[i] * 0.4) * 0.3); loft(g, q.top, [at(a, 0.066 * w), at(a.map((v, i) => v * 0.5 + k[i] * 0.5), 0.088 * w), at(k, 0.1 * w), at(b.map((v, i) => v * 0.5 + k[i] * 0.5), 0.088 * w), at(b, 0.066 * w)], { seg: 14 }); }
  for (const d of [-1, 1]) {
    const a = s('sh', d), b = s('el', d), c = s('ha', d), k = [s('le', d), s('kn', d), s('an', d), s('to', d)], mid = (p, r, t) => p.map((v, i) => v + (r[i] - v) * t);
    loft(g, q.top, [at(a, 0.062 * w), at(mid(a, b, 0.4), 0.054 * w), at(b, 0.043 * w)], {}); loft(g, o.bare ? q.skin : q.top, [at(b, 0.043 * w), at(mid(b, c, 0.35), 0.042 * w), at(mid(b, c, 0.9), 0.029 * w)], {});
    const dir = new THREE.Vector3(...c).sub(new THREE.Vector3(...b)).normalize().multiplyScalar(0.09); loft(g, q.skin, [at(c, 0.03, 0.022), [c[0] + dir.x * 0.5, c[1] + dir.y * 0.5, c[2] + dir.z * 0.5, 0.042, 0.022], [c[0] + dir.x, c[1] + dir.y, c[2] + dir.z, 0.028, 0.015]], { ref: [d, 0, 0.3], seg: 8, sub: 3 });
    if (o.legs !== false) { loft(g, q.legs, [at(k[0], 0.092 * W), at(mid(k[0], k[1], 0.45), 0.08 * W), at(k[1], 0.058 * W)], {}); loft(g, o.boots ? q.shoe : q.legs, [at(k[1], 0.058 * W), at(mid(k[1], k[2], 0.35), 0.058 * W), at(k[2], 0.038 * W)], {}); loft(g, q.shoe, [[k[2][0], k[2][1] - 0.02, k[2][2] - 0.03, 0.04 * (o.shoe || 1), 0.045], at(mid(k[2], k[3], 0.6), 0.045 * (o.shoe || 1), 0.035), at(k[3], 0.04 * (o.shoe || 1), 0.025)], { ref: [0, 1, 0], seg: 10, sub: 3 }); }
  }
  if (o.female) { const c = j('chest'); for (const d of [-1, 1]) ball(g, q.top, 0.058, c[0] + d * 0.075 * (f[0] ? 0.6 : 1) + f[0] * 0.09, c[1] + 0.02, c[2] + f[2] * 0.09 + (f[0] ? d * 0.06 : 0)); }
  return head(g, q.skin, 0.122 * (o.head || 1), ...j('head'), { hair: q.hair ? { m: q.hair, ...(o.hair || {}) } : null, female: o.female ? 1 : 0, ...(o.face || {}) });
}
// Byst: axlar med rak nederkant, hals och huvud. r = halva huvudhöjden
function bust(g, mat, r, y, { cut = 'square', ...o } = {}) {
  const W = cut === 'square' ? 1.28 : 1.55; loft(g, mat, [[0, y, 0, r * W, r * 0.72], [0, y + r * 0.75, 0, r * W * 1.02, r * 0.74], [0, y + r * 1.18, -r * 0.03, r * W * 0.8, r * 0.58], [0, y + r * 1.42, 0, r * 0.52, r * 0.5], [0, y + r * 1.9, r * 0.04, r * 0.47, r * 0.48]], { cap: false, seg: 24, pow: cut === 'square' ? 0.75 : 1 });
  head(g, mat, r, 0, y + r * 2.75, r * 0.1, o); return y + r * 3.85;
}

// ---------- Materialfärger avlästa ur fotona ----------
const GRAN = P('#8f8a84', '#6f6a66', 0.5, 9), REDGR = P('#a67c70', '#6d4d47', 0.55, 12), WHITEGR = P('#cfccc6', '#a9a6a1', 0.5, 12), DARKGR = P('#4c4b4d', '#2f2e31', 0.6, 10), ROUGH = P('#b9b5ad', '#8c8880', 0.6, 6), DIABAS = P('#39383a', '#262527', 0.5, 8), CONC = P('#aaa69c', '#85827a', 0.6, 4);
const PATINA = P('#5f8f80', '#36574f', 0.75, 4), TURK = P('#63b39b', '#2f5148', 0.6, 7), GRONBR = P('#67756a', '#3e4a43', 0.6, 4), BRONS = P('#574334', '#2e231b', 0.7, 5), MBRONS = P('#4b443d', '#2c2824', 0.7, 6), RODBR = P('#845543', '#553126', 0.6, 5), CORTEN = P('#8a4a30', '#5d2e20', 0.7, 3), GJUT = P('#6e4433', '#472c24', 0.7, 4);
const INOX = P('#d3d8dc', '#aab1b7', 0.5, 3, 1), ALU = P('#b4b9bb', '#8d9395', 0.5, 5), JARN = P('#73787c', '#565a5f', 0.6, 1.2), TRA = P('#cdb48b', '#a98c62', 0.6, 4), TEGEL = P('#b0492f', '#7d3322', 0.6, 5), SKIFF = P('#55585a', '#3d4042', 0.6, 3), GLOW = new THREE.MeshLambertMaterial({ color: '#fff2c8', emissive: '#ffe2a0' });

// Träd med smal stam och rund krona (Heart of trees)
function crown(g, x, z, h, r) {
  const bark = P('#86725c', '#5f5040', 0.6, 6), leaf = P('#8fb44e', '#5f8634', 0.8, 2); loft(g, bark, [[x, 0, z, 0.09], [x + 0.03, h * 0.35, z, 0.07], [x, h * 0.6, z, 0.06]], { seg: 8 });
  for (let i = 0; i < 9; i++) { const a = i * 2.4, u = 0.35 + 0.6 * hash(i, 1, h); loft(g, bark, [[x, h * 0.55, z, 0.035], [x + Math.cos(a) * r * u * 0.5, h * 0.75, z + Math.sin(a) * r * u * 0.5, 0.022], [x + Math.cos(a) * r * u, h * 0.96, z + Math.sin(a) * r * u, 0.01]], { seg: 5, sub: 3 }); }
  for (let i = 0; i < 46; i++) { const a = i * 2.39996, v = i / 45, e = Math.acos(1 - 1.35 * v), R = r * (0.82 + 0.25 * hash(i, 2, h)); const m = add(g, new THREE.IcosahedronGeometry(r * (0.2 + 0.13 * hash(i, 3, h)), 0), leaf, x + Math.sin(e) * Math.cos(a) * R, h * 0.9 + Math.cos(e) * R * 0.72, z + Math.sin(e) * Math.sin(a) * R, i, i * 2, 0); m.scale.y = 0.6; }
}

export const SCULPT = {
  // Sean Henry 2008: målad brons, drygt två meter, svartblå arbetsjacka med uppslagen krage, tunga byxor och bruna kängor
  'Standing man': (g) => {
    const f = group(g, 0, 0, 0, 0, 1.12), jacka = P('#2f343d', '#171a20', 0.7, 7), byx = P('#36404f', '#1f2632', 0.6, 6), hud = P('#b5886a', '#875c45', 0.5, 14), har = P('#26221f', '#3a3430', 0.5, 20), sko = P('#6b5844', '#3c3128', 0.6, 9);
    human(f, { skin: hud, top: jacka, legs: byx, shoe: sko, hair: har }, { elL: [-0.285, 1.16, -0.02], haL: [-0.3, 0.87, 0.03], elR: [0.285, 1.16, -0.02], haR: [0.3, 0.87, 0.03], leL: [-0.1, 0.86, 0], leR: [0.1, 0.86, 0], knL: [-0.125, 0.47, 0.02], knR: [0.125, 0.47, 0.02], anL: [-0.13, 0.1, 0], anR: [0.13, 0.1, 0], toL: [-0.16, 0.05, 0.17], toR: [0.16, 0.05, 0.17] }, { w: 1.22, legW: 1.28, shoe: 1.4, hair: { fluff: 0.14, line: 0.5 } });
    loft(f, jacka, [[0, 0.8, 0, 0.235, 0.16], [0, 0.95, 0, 0.225, 0.155], [0, 1.15, 0, 0.215, 0.15], [0, 1.35, 0, 0.23, 0.15], [0, 1.45, 0, 0.17, 0.11]], { cap: false, seg: 20, wob: (t, a) => 1 + 0.025 * Math.sin(a * 7 + t * 14) });
    loft(f, jacka, [[0, 1.46, -0.01, 0.11, 0.1], [0, 1.53, -0.01, 0.095, 0.095], [0, 1.585, -0.01, 0.112, 0.108]], { cap: false, seg: 18 });
    box(f, P('#1b1e24'), 0.018, 0.62, 0.012, 0, 0.82, 0.158); for (const s of [-1, 1]) { box(f, jacka, 0.15, 0.15, 0.03, s * 0.115, 0.86, 0.148); box(f, jacka, 0.13, 0.03, 0.035, s * 0.11, 1.3, 0.14); box(f, byx, 0.04, 0.17, 0.13, s * 0.205, 0.55, 0); loft(f, byx, [[s * 0.13, 0.17, 0, 0.073], [s * 0.132, 0.1, 0.01, 0.08, 0.085]], { cap: false }); }
    return 2.03;
  },
  // Stig Lindberg 1976: ärgad kopparfontän, fyrkantiga stammar som slår ut i kantiga blad och skålar, en fågel på toppen
  Fontänskulptur: (g) => {
    const K = P('#3f8f80', '#1f4f48', 0.85, 2.2), L = P('#79ad92', '#3f7e6e', 0.8, 2.5), sten = P('#5f6f6c', '#3c4745', 0.6, 3);
    cyl(g, sten, 4.2, 4.3, 0.75, 0, 0, 0, 14); add(g, new THREE.CylinderGeometry(4, 4, 0.04, 28), P('#2f5d63', '#4c8188', 0.6, 2, 1), 0, 0.77, 0); add(g, new THREE.TorusGeometry(4.12, 0.14, 6, 14).rotateX(Math.PI / 2), sten, 0, 0.78, 0);
    const stam = (x, z, w, h, ry = 0) => { const f = group(g, x, 0.6, z, ry); for (let y = 0, i = 0; y < h - 0.01; i++) { const d = Math.min(h - y, 0.85); box(f, i % 2 ? K : L, w * (1 + 0.04 * (i % 2)), d - 0.03, w * (1 + 0.04 * (i % 2)), 0, y, 0); y += d; } return f; };
    // blad: kupad skiva som viker sig utåt
    const blad = (f, y, a, h, w, ut, m = L) => { const b = group(f, 0, y, 0, a), n = 8, pos = [], idx = []; for (let i = 0; i <= n; i++) { const t = i / n, ww = w * (0.45 + 0.75 * Math.sin(Math.PI * (0.15 + 0.72 * t))), zz = 0.22 + ut * t * t, yy = h * t - 0.12 * ut * t * t; pos.push(-ww / 2, yy, zz - 0.14, 0, yy, zz + 0.06, ww / 2, yy, zz - 0.14, ww / 2 - 0.05, yy, zz - 0.26, 0, yy, zz - 0.08, -ww / 2 + 0.05, yy, zz - 0.26); if (i) for (let j = 0; j < 6; j++) { const p = (i - 1) * 6 + j, q = (i - 1) * 6 + ((j + 1) % 6); idx.push(p, q, p + 6, q, q + 6, p + 6); } } idx.push(n * 6, n * 6 + 1, n * 6 + 4, n * 6, n * 6 + 4, n * 6 + 5, n * 6 + 1, n * 6 + 2, n * 6 + 3, n * 6 + 1, n * 6 + 3, n * 6 + 4); let q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); q.setIndex(idx); q = q.toNonIndexed(); q.computeVertexNormals(); add(b, q, m); };
    const A = stam(0.1, 0, 0.62, 3.6); for (let i = 0; i < 6; i++) blad(A, 3.45, (i * Math.PI) / 3 + 0.25, 1.35 + (i % 2) * 0.2, 1.15, 0.95, i % 2 ? K : L); for (let i = 0; i < 4; i++) blad(A, 3.6, (i * Math.PI) / 2, 1.0, 0.8, 0.35, K); cyl(A, K, 0.45, 0.2, 0.5, 0, 3.3, 0, 6);
    const B = stam(-1.6, 0.25, 0.66, 2.7, 0.25); for (const [a, w, u] of [[0.2, 0.95, 0.3], [1.8, 0.9, 0.45], [3.3, 0.95, 0.3], [4.9, 0.9, 0.5]]) blad(B, 2.45, a, 1.35, w, u, a > 3 ? K : L); box(B, K, 1.5, 0.42, 0.5, 0.1, 2.95, 0); blad(B, 1.3, 4.4, 0.6, 0.6, 0.7); blad(B, 1.5, 1.2, 0.5, 0.6, 0.6, K);
    const C = stam(1.5, 0.2, 0.66, 2.5, -0.2); { const s = group(C, 0.15, 3.35, 0.1); s.rotation.set(0.5, 0, -0.3); add(s, new THREE.SphereGeometry(0.95, 12, 8, 0, Math.PI * 2, Math.PI * 0.42, Math.PI * 0.58), L); add(s, new THREE.SphereGeometry(0.55, 10, 6), K, 0, -0.25, 0); for (let i = 0; i < 5; i++) blad(s, -0.5, i * 1.25, 1.1, 0.85, 0.6, i % 2 ? K : L); } loft(C, L, [[0.6, 2.9, 0, 0.3, 0.12], [1.05, 3.2, 0, 0.2, 0.1], [1.2, 3.65, 0, 0.07], [1.4, 3.72, 0, 0.03]], { seg: 8 });
    const D = stam(-0.75, 0.95, 0.6, 1.9, 0.1); ball(D, L, 0.55, 0.05, 2.2, 0, 1.1, 0.85, 0.6); box(D, K, 1.35, 0.16, 0.6, 0.05, 2.05, 0.1); const E = stam(0.75, 1.15, 0.4, 0.8, 0.3); blad(E, 0.6, 0.6, 1, 0.7, 0.5); blad(E, 0.6, 3.5, 1, 0.7, 0.5, K);
    for (const [x, z, a, h] of [[-0.35, 1.8, 0.3, 1.3], [0.25, 1.75, -0.4, 1.15], [1.1, 1.5, 0.5, 1.2], [2.4, 0.5, 1.2, 1.1], [-2.5, 0.6, -1.1, 1.2], [0, -1.7, 3.1, 1.5]]) blad(group(g, x, 0.7, z), 0, a, h, 0.8, 0.55, h > 1.2 ? K : L);
    { const f = group(g, 0.1, 5.85, 0); cyl(f, K, 0.045, 0.045, 0.75, 0, -0.75, 0, 6); plate(f, L, [[-0.5, 0.75], [-0.42, 0], [0.4, 0], [0.5, 0.45], [0.62, 0.5], [0.45, 0.58], [0.35, 0.5], [0.22, 0.28], [-0.16, 0.25], [-0.3, 0.75], [-0.4, 0.82]], 0.26, 0, [], false, 0.03); }
    return 6.65;
  },
  // Jörgen Nilsson 1993: Apollon i rödbrunt järn lutar handen mot en utdragen tubkikare, en fågel sitter på armen
  'Apollon 350': (g) => {
    const m = P('#7d5244', '#543229', 0.6, 5), y = 0.42; box(g, P('#8d7f7b', '#3f3836', 0.8, 16), 1.15, 0.28, 1.15, 0, 0, 0); box(g, m, 0.82, 0.12, 0.62, 0.05, 0.28, 0);
    const f = group(g, 0.08, y, 0);
    human(f, { skin: m, hair: m }, { hip: [0.03, 0.94, 0], waist: [0.01, 1.1, 0.01], chest: [-0.02, 1.3, 0], neck: [-0.01, 1.5, 0], head: [-0.03, 1.68, 0.02], shL: [-0.2, 1.42, 0], elL: [-0.33, 1.2, 0.05], haL: [-0.5, 1.12, 0.14], shR: [0.17, 1.43, 0], elR: [0.25, 1.17, -0.02], haR: [0.16, 1.02, 0.22], leL: [-0.07, 0.9, 0], leR: [0.12, 0.9, 0], knL: [-0.12, 0.5, 0.1], anL: [-0.1, 0.1, -0.02], toL: [-0.15, 0.04, 0.14], knR: [0.12, 0.5, 0.02], anR: [0.12, 0.09, 0], toR: [0.15, 0.04, 0.17] }, { w: 1.08, face: { ry: -0.75 }, hair: { fluff: 0.22, line: 0.42 } });
    loft(f, m, [[0.02, 1.02, 0.01, 0.2, 0.15], [0.03, 0.8, 0.02, 0.2, 0.16], [0.05, 0.5, 0.02, 0.17, 0.14], [0.1, 0.22, 0.01, 0.13, 0.12]], { seg: 24, cap: false, wob: (t, a) => 1 + 0.09 * Math.sin(a * 9 + t * 5) }); loft(f, m, [[0.2, 1.44, -0.04, 0.1, 0.06], [0.29, 1.1, -0.06, 0.1, 0.07], [0.27, 0.6, -0.04, 0.11, 0.08], [0.27, 0.05, 0, 0.12, 0.08]], { seg: 18, wob: (t, a) => 1 + 0.14 * Math.sin(a * 6 + t * 4) });
    loft(f, m, [[0.13, 1.1, 0.24, 0.035], [0.2, 1.17, 0.22, 0.06, 0.055], [0.26, 1.1, 0.2, 0.025], [0.33, 1.02, 0.18, 0.012]], { seg: 8 }); ball(f, m, 0.035, 0.1, 1.2, 0.25); // fågeln
    const t = group(f, -0.5, 1.1, 0.15); t.rotation.z = 0.13; let yy = 0; [0.085, 0.074, 0.064, 0.055, 0.047].forEach((r) => { cyl(t, m, r * 0.97, r, 0.23, 0, yy - 0.23, 0, 14); cyl(t, m, r * 1.1, r * 1.1, 0.025, 0, yy - 0.03, 0, 14); yy -= 0.225; }); return 2.25;
  },
  // Wilhelm Gieseke 1950: kraftig granitbyst med burrigt hår på hög röd granitpelare med skylt
  'Gustav Rosén': (g) => {
    const s = P('#b3a594', '#85786c', 0.55, 14); box(g, REDGR, 0.66, 1.62, 0.6, 0, 0, 0); box(g, P('#403f41'), 0.52, 0.24, 0.02, 0, 1.28, 0.305);
    for (let i = 0; i < 4; i++) box(g, P('#8f8b84'), [0.4, 0.3, 0.42, 0.26][i], 0.022, 0.008, 0, 1.47 - i * 0.05, 0.317);
    const t = bust(g, s, 0.235, 1.62, { hair: { m: s, line: 0.5, fluff: 0.3 }, brow: 1.8 }); ball(g, s, 0.05, 0, 2.2, 0.245, 1.6, 0.45, 0.6); return t;
  },
  // Vicke Lindstrand 1970: två vridna lågor av tusentals skivor grönt glas, på en låg mörk stenplatta (som platsen ser ut i dag)
  'Grön eld': (g) => {
    box(g, P('#55585b', '#3a3d40', 0.6, 1.5), 9, 0.45, 7.5, 0, 0, 0);
    const mat = new THREE.MeshPhongMaterial({ vertexColors: true, transparent: true, opacity: 0.93, emissive: '#05220c', specular: '#b8ffc4', shininess: 60, side: THREE.DoubleSide });
    for (const [x, H, w, tw, ph, le] of [[-0.66, 8.2, 0.66, 1.3, -0.35, 0.45], [0.64, 9.1, 0.62, -1.5, 0.6, 0.05]]) {
      const N = 150, S = 8, pos = [], col = [], c = new THREE.Color(), a = new THREE.Color('#06331a'), b = new THREE.Color('#2c8f34'), ring = (i) => { const t = i / N, ww = w * (0.72 + 0.42 * Math.sin(Math.PI * Math.min(1, t * 1.15))) * Math.min(1, 2.5 * (1 - t) ** 0.5) * (1 + 0.035 * (hash(i, 4, x) - 0.5)), an = ph + tw * t, o = []; for (let j = 0; j < S; j++) { const u = (j / S) * Math.PI * 2, X = Math.cos(u) * ww, Z = Math.sin(u) * ww * 0.62 * (1 - 0.3 * Math.abs(Math.cos(u))); o.push([x + le * t * t + 0.14 * Math.sin(t * 3 + ph) + X * Math.cos(an) - Z * Math.sin(an), 0.45 + t * H, X * Math.sin(an) + Z * Math.cos(an)]); } return o; };
      let p = ring(0); for (let i = 1; i <= N; i++) { const q = ring(i); c.copy(a).lerp(b, hash(i, 7, x) * 0.75); for (let j = 0; j < S; j++) { const k = (j + 1) % S, e = j === 0 || j === S / 2 || k === 0 || k === S / 2 ? 1.5 : 1; for (const v of [p[j], q[j], p[k], p[k], q[j], q[k]]) { pos.push(...v); col.push(c.r * e, c.g * e, c.b * e); } } p = q; }
      const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); q.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); q.computeVertexNormals(); add(g, q, mat);
    }
    for (const [x, z] of [[-3.6, 2.8], [-3.6, -2.8], [3.6, 2.8], [3.6, -2.8]]) { cyl(g, DARKGR, 0.4, 0.62, 0.42, x, 0.45, z, 16); for (let i = 0; i < 9; i++) ball(g, P(i % 3 ? '#4f7a35' : ['#c2416a', '#d9d2c4', '#8a4fa0'][(i / 3) | 0]), 0.2, x + 0.35 * Math.cos(i * 0.7), 0.95 + 0.08 * (i % 2), z + 0.35 * Math.sin(i * 0.7)); }
    return 9.5;
  },
  // Arvi Tynys 1946: kvinna som lutar sig bakåt på armen, handen i håret, på grova stenblock i dammen
  Najad: (g) => {
    const m = P('#80664b', '#56432f', 0.55, 5), s = P('#86705f', '#5c4c42', 0.7, 5); rock(g, s, 1.35, 0.5, 1, 0, 0, 0); rock(g, s, 0.95, 0.34, 0.8, 0, 0.5, 0, 0.09); box(g, m, 0.6, 0.12, 0.45, 0.02, 0.83, 0);
    const f = group(g, 0, 0.9, 0); loft(f, m, [[-0.28, 0.2, 0, 0.1, 0.03], [0, 0.1, 0, 0.2, 0.06], [0.3, 0.14, 0, 0.16, 0.04]], { seg: 10 });
    human(f, { skin: m, hair: m }, { hip: [0.05, 0.22, 0], waist: [0.2, 0.34, 0], chest: [0.3, 0.52, 0], neck: [0.33, 0.73, 0], head: [0.36, 0.9, 0.02], shL: [0.28, 0.66, 0.17], elL: [0.06, 0.82, 0.16], haL: [0.2, 0.98, 0.1], shR: [0.34, 0.66, -0.17], elR: [0.5, 0.42, -0.16], haR: [0.36, 0.18, -0.12], leL: [0, 0.2, 0.09], leR: [0, 0.2, -0.09], knL: [-0.42, 0.42, 0.09], knR: [-0.42, 0.34, -0.06], anL: [-0.8, 0.16, 0.07], anR: [-0.74, 0.04, -0.04], toL: [-0.97, 0.13, 0.07], toR: [-0.9, -0.03, -0.04] }, { f: [-1, 0.4, 0], female: true, w: 0.98, face: { ry: -0.9, rx: -0.1 }, hair: { fluff: 0.3, line: 0.55, long: 0.25 } }); return 2.0;
  },
  // Mikael Richter: soffor gjutna i betong med två lysande glorior på stänger bakom ryggen
  'Laddningsplats för ljushuvuden': (g) => {
    for (const [x, z, ry] of [[0, 0, 0.45], [2.9, -5.2, 0.3], [5.4, -9.5, 0.3]]) {
      const b = group(g, x, 0, z, ry); add(b, new THREE.CylinderGeometry(1.9, 1.9, 0.04, 28), P('#54504e', '#3c3937', 0.6, 5), 0, 0.02, 0.6);
      const ytter = [[0.62, 0.3], [0.2, 0.28], [-0.12, 0.34], [-0.34, 0.58], [-0.45, 1.12]], inner = [[-0.34, 1.12], [-0.22, 0.66], [-0.04, 0.48], [0.22, 0.42], [0.62, 0.44]], s = new THREE.Shape(new THREE.SplineCurve(ytter.map((p) => new THREE.Vector2(...p))).getPoints(14).concat(new THREE.SplineCurve(inner.map((p) => new THREE.Vector2(...p))).getPoints(14)));
      add(b, new THREE.ExtrudeGeometry(s, { depth: 1.9, bevelEnabled: false }).translate(0, 0, -0.95).rotateY(-Math.PI / 2), CONC); for (const q of [-0.6, 0.6]) box(b, CONC, 0.22, 0.3, 0.6, q, 0, 0.1);
      box(b, P('#c4c4be'), 0.22, 0.2, 0.01, -0.7, 0.85, -0.2, -0.25);
      for (const [q, t] of [[-0.45, 0.35], [0.42, -0.5]]) { cyl(b, P('#9a9da0'), 0.022, 0.022, 1.75, q, 0, -0.5, 8); add(b, new THREE.TorusGeometry(0.29, 0.045, 10, 32).rotateX(Math.PI / 2), GLOW, q, 1.86, -0.42, 0.45, 0, t); }
    } return 2.05;
  },
  // Beth Laurin 1987: bronsrelief som spretar ut över en husknut, avritad gren för gren ur fotot
  Väsen: (g) => {
    const vag = P('#c8b29f', '#b09a88', 0.6, 9); box(g, vag, 2.5, 3.4, 0.1, 0, 0, -0.2); box(g, P('#8f7a6a'), 0.03, 3, 0.02, -0.17, 0.4, -0.14); const T = px(215, 1205, 155), m = P('#5b4334', '#33251d', 0.7, 9);
    [[[172, 732, 4], [212, 800, 9], [262, 862, 13], [300, 925, 16]], [[115, 820, 5], [180, 850, 11], [240, 872, 17], [290, 895, 18]], [[120, 882, 4], [190, 888, 14], [240, 888, 22], [285, 900, 18]], [[86, 965, 14], [120, 958, 22], [170, 948, 15], [235, 935, 18], [300, 905, 22]], [[90, 985, 7], [150, 975, 14], [230, 945, 14]], [[165, 991, 4], [230, 968, 12], [300, 935, 17]], [[75, 1090, 7], [120, 1066, 14], [190, 1045, 17], [240, 1000, 24], [290, 950, 26], [325, 905, 20]], [[75, 1172, 6], [115, 1120, 9], [170, 1070, 11], [240, 1005, 14]], [[165, 1198, 6], [205, 1130, 9], [245, 1055, 13], [285, 990, 17], [315, 930, 16]], [[363, 964, 4], [330, 943, 9], [295, 925, 12]], [[348, 985, 4], [310, 968, 9], [285, 960, 11]], [[318, 985, 4], [295, 1000, 14], [270, 1010, 10]], [[325, 905, 18], [350, 880, 9], [330, 862, 8], [318, 838, 9], [334, 812, 4]], [[205, 845, 5], [225, 880, 13], [275, 872, 15], [298, 852, 11]]].forEach((l, i) => { const r = T(l); r.forEach((q, k) => { q[2] = -0.06 + 0.13 * Math.sin((k / (r.length - 1)) * Math.PI) + (i % 3) * 0.03; }); loft(g, m, r, { seg: 9, wob: (t, a) => 1 + 0.13 * Math.sin(a * 4 + t * 22 + i) }); });
    return 3.4;
  },
  // 1867: gråblått litet tempel med hörnkolonner, gavel, medaljong och vapen vid foten, på ljust granitpostament
  Döbelnmonumentet: (g) => {
    const j = P('#8292a0', '#5f6e7b', 0.5, 4), d = P('#5f6f7c', '#4b5863', 0.5, 6); box(g, WHITEGR, 2.5, 0.2, 2.5, 0, 0, 0); box(g, WHITEGR, 2.2, 1.3, 2.2, 0, 0.2, 0); box(g, j, 1.95, 0.16, 1.95, 0, 1.5, 0); box(g, j, 1.1, 2.2, 1.1, 0, 1.66, 0);
    for (const x of [-0.7, 0.7]) for (const z of [-0.7, 0.7]) { cyl(g, j, 0.17, 0.17, 0.12, x, 1.66, z); cyl(g, j, 0.13, 0.11, 1.9, x, 1.75, z); cyl(g, j, 0.12, 0.19, 0.14, x, 3.62, z); } box(g, j, 1.85, 0.22, 1.85, 0, 3.76, 0); box(g, d, 2, 0.08, 2, 0, 3.98, 0);
    for (const r of [0, Math.PI / 2]) { const f = group(g, 0, 4.06, 0, r); plate(f, j, [[-1, 0], [1, 0], [0, 0.42]], 2); } ball(g, d, 0.12, 0, 4.52, 0);
    for (const r of [0, 1, 2, 3]) { const f = group(g, 0, 0, 0, (r * Math.PI) / 2); add(f, new THREE.CylinderGeometry(0.36, 0.36, 0.05, 28).rotateX(Math.PI / 2), d, 0, 3.1, 0.57); add(f, new THREE.TorusGeometry(0.36, 0.04, 6, 28), j, 0, 3.1, 0.6); if (!r) head(f, j, 0.2, 0, 3.1, 0.5, { hair: { m: j } }); box(f, d, 0.75, 0.35, 0.03, 0, 2.3, 0.56); ball(f, d, 0.16, 0, 1.92, 0.68, 1, 1, 0.8); for (const s of [-1, 1]) loft(f, d, [[s * 0.1, 1.75, 0.68, 0.03], [s * 0.42, 2.12, 0.62, 0.02]], { seg: 6 }); }
    return 4.65;
  },
  // David Wretling 1929: grönärgad byst med bakåtkammat hår, mustasch och pipskägg på vit granit
  'Wilhelm Peterson-Berger': (g) => {
    const m = P('#86a79b', '#4d6c65', 0.7, 6); box(g, WHITEGR, 0.82, 1.55, 0.7, 0, 0, 0); box(g, WHITEGR, 0.88, 0.05, 0.76, 0, 1.53, 0); box(g, WHITEGR, 0.94, 0.08, 0.82, 0, 1.58, 0);
    const t = bust(g, m, 0.235, 1.66, { hair: { m, line: 0.62, fluff: 0.2 }, beard: m, rx: -0.16, brow: 1.5 }); box(g, P('#5b7a72'), 0.42, 0.03, 0.01, 0, 1.72, 0.17); return t;
  },
  // Theresa Berg 2007: skrapad grå kula med slät krater och ett djupt spår, på vit cylinder
  '(136199) Eris': (g) => {
    cyl(g, P('#e6e7e5'), 0.2, 0.2, 0.9, 0, 0, 0, 28); const q = new THREE.SphereGeometry(0.35, 64, 48), p = q.attributes.position, n = new THREE.Vector3(-0.5, 0.45, 0.74).normalize(), k = new THREE.Vector3(0.62, 0.5, -0.35).normalize(), v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).normalize(); const a = v.dot(n), s = v.dot(k) + 0.05; let r = 0.35 * (1 + 0.02 * (noise(v.x * 22, v.y * 60, v.z * 22) - 0.5)); if (a > 0.82) r = (0.35 * 0.82) / a; if (Math.abs(s) < 0.025) r *= 0.93; p.setXYZ(i, v.x * r, v.y * r, v.z * r); } q.computeVertexNormals();
    add(g, q, P('#676c66', '#474b47', 0.7, 22), 0, 1.22, 0); for (const [R, d, m] of [[0.197, 0.289, P('#50554f', '#6b706a', 0.3, 6)], [0.15, 0.2895, P('#3b403c')], [0.07, 0.29, P('#101112')]]) add(g, new THREE.CircleGeometry(R, 32), m, n.x * d, 1.22 + n.y * d, n.z * d).lookAt(n.x * 2, 1.22 + n.y * 2, n.z * 2); return 1.57;
  },
  // Mehmet Ali Uysal 2013: jättelik klädnypa i lamellträ som nyper ihop gräsmattan till en ås
  'Skin 4': (g) => {
    const T = px(392, 440, 43.5), gr = P('#5f8c36', '#466f28', 0.7, 1.2), q = new THREE.SphereGeometry(1, 48, 20, 0, Math.PI * 2, 0, Math.PI / 2), p = q.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i), r = Math.hypot(x, z); p.setXYZ(i, x * 6.8, 3.25 * Math.exp(-r * r * 4.2) * (1 - r ** 4) - 0.02, z * 8.2); } q.computeVertexNormals(); add(g, q, gr, -0.8, 0, 0);
    plate(g, TRA, T([[363, 52], [387, 60], [374, 158], [374, 232], [384, 244], [372, 300], [334, 316], [341, 247], [348, 243], [346, 236]]), 1.15); plate(g, TRA, T([[385, 48], [408, 50], [434, 240], [427, 247], [452, 372], [430, 362], [408, 318], [385, 256], [384, 238], [392, 160]]), 1.15);
    const [sx, sy] = T([[380, 170]])[0]; for (let i = 0; i < 5; i++) add(g, new THREE.TorusGeometry(0.27, 0.06, 8, 24), P('#8a8d90'), sx, sy, -0.5 + i * 0.25); add(g, new THREE.CylinderGeometry(0.22, 0.22, 1.18, 20).rotateX(Math.PI / 2), P('#17181a'), sx, sy, 0);
    { const a = T([[384, 180], [432, 246]]); loft(g, P('#8a8d90'), [[...a[0], 0.6, 0.05], [...a[1], 0.6, 0.05]], { seg: 6, sub: 1 }); } return 9;
  },
  // Cristos Gianakos 1998: två rostbruna stålkuber med urtag som en sits
  '2 x 3² Cube': (g) => {
    for (const s of [1, -1]) { const c = group(g, s * 2.4, 0, s * 0.6, s > 0 ? -Math.PI / 2 : Math.PI / 2); box(c, CORTEN, 1.3, 0.62, 1.3, 0, 0, 0); box(c, CORTEN, 1.3, 0.68, 0.43, 0, 0.62, 0.435); for (const x of [-0.45, 0.45]) box(c, CORTEN, 0.4, 0.68, 0.87, x, 0.62, -0.215); } return 1.3;
  },
  // Jaume Plensa 2007: tre mörka bronsmän med text i huden sitter och håller om var sitt levande träd
  'Heart of trees': (g) => {
    const m = P('#4d5049', '#2c2e2a', 0.8, 24);
    [[0, 0, Math.PI, 5.6, 1.9], [-5.4, -4.6, 1.4, 4.4, 1.35], [1.4, -5.6, -1.5, 4.8, 1.4]].forEach(([x, z, ry, h, r]) => {
      const f = group(g, x, 0, z, ry, 1.08); human(f, { skin: m, hair: m }, { hip: [0, 0.16, -0.1], waist: [0, 0.32, -0.14], chest: [0, 0.52, -0.1], neck: [0, 0.73, -0.04], head: [0, 0.9, 0], shL: [-0.2, 0.66, -0.06], shR: [0.2, 0.66, -0.06], elL: [-0.29, 0.46, 0.12], elR: [0.29, 0.46, 0.12], haL: [-0.1, 0.42, 0.36], haR: [0.1, 0.42, 0.36], leL: [-0.11, 0.12, -0.02], leR: [0.11, 0.12, -0.02], knL: [-0.19, 0.46, 0.3], knR: [0.19, 0.46, 0.3], anL: [-0.15, 0.08, 0.48], anR: [0.15, 0.08, 0.48], toL: [-0.16, 0.04, 0.64], toR: [0.16, 0.04, 0.64] }, { w: 1.15, hair: { fluff: 0.06 } });
      crown(g, x + Math.sin(ry) * 0.2, z + Math.cos(ry) * 0.2, h, r);
    }); return 5.6;
  },
  // Arne Jones 1962: band av aluminiumplåt i en liggande åtta och en stor böjd skiva, avritade ur fotot
  'Delad kontinuitet': (g) => {
    const T = px(430, 1475, 185), A = P('#bfc4c7', '#a3a9ad', 0.5, 2, 1);
    band(g, A, T([[290, 1098], [215, 1106], [150, 1160], [124, 1235], [150, 1305], [215, 1325], [300, 1300], [385, 1250], [445, 1200], [520, 1178], [585, 1195], [650, 1245], [692, 1300], [655, 1342], [565, 1345], [470, 1300], [390, 1235], [335, 1165], [300, 1100]]), [46, 88, 66, 36, 42, 46, 44, 42, 40, 34, 36, 40, 44, 50, 52, 50, 48, 46, 40].map((v) => v / 185));
    plate(g, A, T([[348, 1088], [655, 1014], [690, 1028], [735, 1085], [747, 1130], [738, 1175], [700, 1238], [640, 1290], [575, 1315], [505, 1275], [560, 1245], [600, 1190], [585, 1148], [540, 1126], [470, 1128], [455, 1165], [460, 1205], [425, 1235]]), 0.03, -0.24);
    for (const [x, y] of [[300, 1322], [555, 1300], [580, 1365]]) { const p = T([[x, y]])[0]; cyl(g, P('#8f9699'), 0.03, 0.03, p[1], p[0], 0, x === 555 ? -0.2 : 0, 6); box(g, CONC, 0.2, 0.03, 0.2, p[0], 0, x === 555 ? -0.2 : 0); } { const p = T([[300, 1324], [440, 1324]]); box(g, P('#8f9699'), p[1][0] - p[0][0], 0.05, 0.05, (p[0][0] + p[1][0]) / 2, p[0][1], 0); }
    return 2.5;
  },
  // Åke Lagerborg 1997: tre knippen rostbruna stålpelare i trappsteg med ljusa, snett skurna toppar på en gräskulle
  'Delarna och helheten': (g) => {
    const q = new THREE.SphereGeometry(6, 32, 10, 0, Math.PI * 2, 0, Math.PI / 2); add(g, q, P('#7d9a48', '#5c7c34', 0.7, 1), 0, -0.1, 0).scale.set(1, 0.13, 0.75);
    [[-0.95, 3.5], [0.05, 4.2], [1.05, 4.75]].forEach(([x, h], k) => { for (let i = 0; i < 3; i++) { const H = h - i * 0.42, X = x + i * 0.17, Z = 0.45 - k * 0.2 + i * 0.5, f = group(g, X, 0.55, Z, 0.15); box(f, CORTEN, 0.46, H, 0.46, 0, 0, 0); const t = add(f, new THREE.BoxGeometry(0.48, 0.1, 0.72), P('#e8ebec', '#bfc6ca', 0.4, 3, 1), 0, H + 0.12, 0.05); t.rotation.x = 0.85; } }); return 5.6;
  },
  // Ernst Nordin 1969–70: moln av lodräta fyrkantsrör i rostfritt stål, två våningar, på sneda ben
  'Norra skenet': (g) => {
    const M = [INOX, P('#bcc3c9', '#969ea6', 0.5, 3, 1), P('#e4e8ea', '#c2c9ce', 0.4, 2, 1)], w = 0.3, s = 0.36, f = group(g); f.rotation.z = -0.1; f.position.x = -0.65;
    const moln = (cx, cz, R, y, up, ner, k) => { for (let i = -9; i <= 9; i++) for (let j = -9; j <= 9; j++) { const x = i * s, z = j * s, d = Math.hypot(x / R, z / (R * 0.86)); if (d > 1.02) continue; const r = hash(i, j, k), t = y + up * (1 - d ** 1.5) + (r - 0.5) * 0.9, b = y - ner * (1 - d ** 1.3) - hash(j, i, k) * 0.55 - 0.25; box(f, M[(r * 2.99) | 0], w, t - b, w, cx + x, b, cz + z); } };
    moln(0.75, -0.1, 2.35, 7.5, 1.9, 0.6, 1); moln(-0.35, 0.1, 2.75, 5.85, 0.9, 2.1, 2); moln(0.1, 0, 1.2, 4.2, 0.4, 1.1, 3);
    for (const [x, z, X, Z] of [[-1.1, -0.6, -1.0, -0.9], [-0.5, 0.9, -0.35, 1.15], [0.8, -0.8, 1.0, -0.9], [1.4, 0.6, 1.95, 0.8]]) { const a = new THREE.Vector3(X, 0, Z), b = new THREE.Vector3(x, 5, z), d = b.clone().sub(a), m = add(g, new THREE.BoxGeometry(0.3, d.length(), 0.3), M[0]); m.position.copy(a).addScaledVector(d, 0.5); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); box(g, CONC, 0.8, 0.06, 0.8, X, 0, Z); } return 9.3;
  },
  // Camilla Akraka 2019: rytande röd puma på en stålhylla högst upp på sneda rör, 4,3 m. #metoo-monumentet
  Listen: (g) => {
    const r = P('#b3122f', '#6e0a1c', 0.75, 4, 1), st = P('#c3c7ca', '#8d9397', 0.5, 2, 1); for (let i = 0; i < 5; i++) for (const z of [-0.14, 0.14]) loft(g, st, [[-0.3 + i * 0.15, 0, z, 0.042], [0.08 + i * 0.15, 2.95, z, 0.042]], { seg: 10, sub: 1 });
    plate(g, st, [[-0.95, 2.97], [0.9, 2.9], [0.9, 2.99], [-0.95, 3.06]], 0.62); const f = group(g, 0.05, 3.02, 0);
    loft(f, r, [[0.6, 0.28, 0, 0.15, 0.16], [0.46, 0.44, 0, 0.2, 0.2], [0.2, 0.58, 0, 0.18, 0.2], [-0.05, 0.7, 0, 0.17, 0.21], [-0.24, 0.84, 0, 0.185, 0.22], [-0.37, 1.0, 0, 0.16, 0.175], [-0.46, 1.13, 0, 0.14, 0.155]], { seg: 16, ref: [1, 1, 0], wob: (t, a) => 1 + 0.03 * Math.sin(a * 5 + t * 18) });
    loft(f, r, [[-0.4, 1.15, 0, 0.14, 0.16], [-0.53, 1.25, 0, 0.125, 0.155], [-0.66, 1.34, 0, 0.085, 0.105], [-0.74, 1.37, 0, 0.065, 0.08]], { seg: 12, ref: [0.5, -1, 0] }); loft(f, r, [[-0.42, 1.02, 0, 0.11, 0.135], [-0.56, 1.02, 0, 0.07, 0.1], [-0.71, 1.05, 0, 0.045, 0.07]], { seg: 10, ref: [0, 1, 0] }); ball(f, P('#3a0610'), 0.085, -0.53, 1.13, 0, 1.2, 0.75, 1);
    for (const s of [-1, 1]) {
      for (const [x, y, d] of [[-0.73, 1.27, -1], [-0.69, 1.125, 1]]) { const t = add(f, new THREE.ConeGeometry(0.016, 0.1, 6), P('#f1ede2'), x, y, s * 0.045); if (d < 0) t.rotation.x = Math.PI; } ball(f, r, 0.06, -0.36, 1.33, s * 0.115, 0.8, 1.2, 0.5);
      loft(f, r, [[-0.16, 0.8, s * 0.13, 0.135], [-0.2, 0.55, s * 0.17, 0.105], [-0.27, 0.3, s * 0.17, 0.075], [-0.33, 0.08, s * 0.17, 0.06]], {}); loft(f, r, [[-0.31, 0.045, s * 0.16, 0.06, 0.045], [-0.46, 0.04, s * 0.17, 0.085, 0.045]], { ref: [0, 1, 0] });
      loft(f, r, [[0.5, 0.42, s * 0.15, 0.15], [0.32, 0.28, s * 0.2, 0.13], [0.17, 0.2, s * 0.21, 0.08]], {}); loft(f, r, [[0.17, 0.2, s * 0.21, 0.075], [0.36, 0.11, s * 0.2, 0.05], [0.46, 0.05, s * 0.2, 0.045]], {}); loft(f, r, [[0.44, 0.04, s * 0.2, 0.05, 0.04], [0.14, 0.035, s * 0.2, 0.06, 0.035]], { ref: [0, 1, 0] });
    } loft(f, r, [[0.68, 0.22, 0, 0.05], [0.84, 0.04, 0.05, 0.04], [0.88, -0.2, 0.08, 0.032], [0.96, -0.3, 0.1, 0.028]], { seg: 8 }); return 4.4;
  },
  // Otto Strandman: kungen i bredbrättad hatt och krage på röd granitsockel med oval medaljong och tre trappsteg
  'Gustav II Adolf': (g) => {
    const m = P('#4f5c54', '#2f3833', 0.6, 5), s = P('#9c7f75', '#7a615a', 0.5, 12); box(g, GRAN, 2.6, 0.22, 2.6, 0, 0, 0); box(g, GRAN, 1.9, 0.2, 1.9, 0, 0.22, 0); box(g, s, 1, 0.26, 1, 0, 0.42, 0);
    add(g, new THREE.CylinderGeometry(0.5, 0.56, 1.35, 4).rotateY(Math.PI / 4), s, 0, 1.35, 0); box(g, s, 0.86, 0.1, 0.86, 0, 2.02, 0); box(g, s, 0.98, 0.09, 0.98, 0, 2.12, 0); add(g, new THREE.CylinderGeometry(0.23, 0.23, 0.05, 28).rotateX(Math.PI / 2), m, 0, 1.45, 0.38).scale.set(0.85, 1.25, 1); head(g, m, 0.12, 0, 1.45, 0.34, { ears: false }); box(g, m, 0.7, 0.15, 0.5, 0, 2.21, 0);
    const y = 2.34; loft(g, m, [[0, y, 0, 0.3, 0.18], [0, y + 0.14, 0, 0.42, 0.22], [0, y + 0.3, 0, 0.4, 0.2], [0, y + 0.4, 0, 0.14, 0.13], [0, y + 0.5, 0, 0.1, 0.1]], { seg: 24, cap: false }); add(g, new THREE.ConeGeometry(0.33, 0.14, 28, 1, true), m, 0, y + 0.39, 0.02); for (let i = 0; i < 4; i++) ball(g, m, 0.022, 0, y + 0.08 + i * 0.07, 0.215);
    head(g, m, 0.185, 0, y + 0.68, 0.04, { hair: { m, line: 0.6, fluff: 0.25, long: 0.2 }, beard: m }); const h = group(g, 0.01, y + 0.82, 0.02); h.rotation.set(0.06, 0, 0.1); const b = add(h, new THREE.CylinderGeometry(0.36, 0.33, 0.035, 32), m); b.scale.z = 0.9; loft(h, m, [[0, 0, 0, 0.18, 0.18], [0, 0.1, 0, 0.17, 0.16], [0, 0.17, 0, 0.1, 0.1]], { seg: 20 }); loft(h, m, [[0.12, 0.06, 0.12, 0.03], [0.25, 0.1, -0.05, 0.06, 0.03], [0.28, 0.02, -0.25, 0.05, 0.02]], { seg: 8 }); return 3.4;
  },
  // Tony Cragg 2003 ("Ansikten"): lutande pelare av skivade profiler som vrids tills ansikten skymtar i kanten
  'Line of thoughts': (g) => {
    const prof = [0.5, 0.52, 0.5, 0.42, 0.44, 0.56, 0.5, 0.64, 0.82, 0.6, 0.56, 0.68, 0.6, 0.66, 0.52, 0.62, 0.66, 0.5, 0.42, 0.4], N = 110, S = 36, pos = [], idx = [];
    for (let i = 0; i <= N; i++) { const t = i / N, y = 0.1 + t * 4.6, a0 = t * 2.4, lean = 0.5 * Math.sin(t * 3.4), L = (f) => { const u = (((f % 1) + 1) % 1) * (prof.length - 1), k = Math.floor(u); return prof[k] + (prof[Math.min(prof.length - 1, k + 1)] - prof[k]) * (u - k); }; for (let j = 0; j < S; j++) { const a = (j / S) * Math.PI * 2, w = Math.max(0, Math.cos(a)) ** 3, v = Math.max(0, -Math.cos(a)) ** 3, r = (0.46 + w * (L(1 - t * 2.1) - 0.2) + v * (L(0.4 - t * 1.6) - 0.25)) * (0.85 + 0.25 * Math.sin(t * 5)); pos.push(lean + Math.cos(a + a0) * r, y, Math.sin(a + a0) * r * 0.8); if (i && j < S) { const p = (i - 1) * S + j, q = (i - 1) * S + ((j + 1) % S); idx.push(p, p + S, q, q, p + S, q + S); } } }
    for (let j = 1; j < S - 1; j++) idx.push(N * S, N * S + j + 1, N * S + j); const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); q.setIndex(idx); q.computeVertexNormals(); cyl(g, DARKGR, 0.95, 0.95, 0.1, 0, 0, 0, 28); add(g, q, P('#6a4f38', '#3d2b1e', 0.6, 2, 1)); return 4.7;
  },
  // Mikael Åberg 2014: pojke i aluminium på murkrönet med cyklopöga, turkosa stövlar och randig mössa
  Hoppare: (g) => {
    const a = P('#a3a9ad', '#7d8488', 0.6, 10, 1), st = P('#63bfb4', '#48a197', 0.5, 5); const mur = P('#c9a08f', '#a98272', 0.6, 6);
    for (let i = 0; i < 7; i++) for (let j = 0; j < 5; j++) box(g, TEGEL, 0.24, 0.068, 0.5, 0.02 + (i % 2) * 0.06 + j * 0.25, 0.02 + i * 0.08, -0.12); box(g, P('#b9a99c'), 1.3, 0.56, 0.46, 0.55, 0, -0.12); box(g, mur, 1.36, 0.1, 0.56, 0.55, 0.58, -0.12);
    const f = group(g, 0.2, 0.6, -0.05, 0, 0.74), b = human(f, { skin: a, top: a, legs: a, shoe: st }, { hip: [0, 0.2, -0.06], waist: [-0.01, 0.36, -0.08], chest: [-0.02, 0.56, -0.06], neck: [-0.03, 0.74, 0], head: [-0.06, 0.94, 0.06], shL: [-0.17, 0.67, -0.04], shR: [0.14, 0.67, -0.06], elL: [-0.2, 0.42, 0.06], haL: [-0.15, 0.26, 0.2], elR: [0.26, 0.42, -0.1], haR: [0.3, 0.16, -0.02], leL: [-0.1, 0.14, 0.04], leR: [0.1, 0.14, 0.04], knL: [-0.17, 0.16, 0.42], knR: [0.07, 0.16, 0.42], anL: [-0.18, -0.3, 0.4], anR: [0.06, -0.32, 0.42], toL: [-0.2, -0.36, 0.58], toR: [0.03, -0.38, 0.6] }, { head: 1.35, w: 0.88, legW: 0.86, face: { ry: -0.7, rx: 0.2 } });
    for (const [x, y, z] of [[-0.18, -0.3, 0.4], [0.06, -0.32, 0.42]]) { loft(f, st, [[x, y - 0.02, z, 0.062], [x, y + 0.12, z + 0.003, 0.062], [x, y + 0.27, z + 0.005, 0.085]], { cap: false }); loft(f, st, [[x, y - 0.03, z - 0.04, 0.06, 0.05], [x - 0.02, y - 0.05, z + 0.15, 0.065, 0.045]], { ref: [0, 1, 0] }); }
    add(b, new THREE.CylinderGeometry(0.15, 0.13, 0.11, 28).rotateX(Math.PI / 2), a, 0, 0.02, 0.2); add(b, new THREE.TorusGeometry(0.15, 0.015, 8, 28), P('#7c8286'), 0, 0.02, 0.255); add(b, new THREE.TorusGeometry(0.14, 0.018, 6, 24).rotateX(Math.PI / 2), P('#6a7074'), 0, 0.03, 0);
    const blå = P('#23384f', '#172636', 0.5, 12), röd = P('#b5323a'); [[0.06, 0.155, blå], [0.09, 0.158, blå], [0.115, 0.152, röd], [0.145, 0.135, blå], [0.17, 0.11, röd], [0.195, 0.075, blå]].forEach(([y, r, m]) => ball(b, m, r, 0, y, -0.01, 0.92, 0.35, 1)); return 1.45;
  },
  // Ante Dahlstedt 1985: bronsskiva med en halv glob urholkad i kanten, sex granitpollare i en cirkel av gatsten
  Tellus: (g) => {
    const m = P('#5f5a50', '#37342f', 0.7, 2.5), b = P('#a9a499', '#57524a', 0.7, 5, 1); add(g, new THREE.CylinderGeometry(4.2, 4.2, 0.03, 40), P('#a5a094', '#7d786e', 0.8, 9), 0, 0.015, 0); for (let i = 1; i < 7; i++) add(g, new THREE.TorusGeometry(i * 0.62, 0.02, 4, 48).rotateX(Math.PI / 2), P('#7f7a70'), 0, 0.03, 0); cyl(g, GRAN, 0.62, 0.6, 0.14, 0.2, 0, -0.5, 28);
    const f = group(g, 0.1, 0.12, -0.5, 0.15); plate(f, m, [[-0.4, 0], [0.16, 0], [0.18, 1.25], [0.05, 1.45], [-0.02, 1.8], [0.08, 2.12], [0.2, 2.32], [-0.36, 2.42]], 0.3, 0, [], false, 0.015); const s = group(f, 0.32, 1.78, 0.02); add(s, new THREE.SphereGeometry(0.58, 32, 20, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).rotateX(Math.PI / 2), m); add(s, new THREE.SphereGeometry(0.54, 32, 20, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).rotateX(Math.PI / 2), b, 0, 0, 0.005); add(s, new THREE.RingGeometry(0.535, 0.585, 40), b, 0, 0, 0.008); ball(s, m, 0.1, 0, 0, -0.5, 1, 1, 0.4);
    for (const [x, z] of [[-1.5, 0.2], [-1.25, 1.05], [-0.75, -0.3], [0.2, 1.15], [-0.6, -1.4], [1.3, -1.6]]) { cyl(g, P('#b9aca6', '#95877f', 0.5, 14), 0.27, 0.27, 0.72, x, 0, z, 24); cyl(g, P('#a3968f'), 0.27, 0.24, 0.03, x, 0.72, z, 24); } return 2.55;
  },
  // Jaume Plensa: smalt, utdraget flickhuvud i mörkt gjutjärn med slutna ögon, i synliga skikt
  Julia: (g) => {
    const f = group(g, 0, 0, 0, 0.42), q = new THREE.SphereGeometry(1, 72, 64), p = q.attributes.position, G = (a, b, u, v, su, sv) => Math.exp(-(((a - u) / su) ** 2) - ((b - v) / sv) ** 2);
    for (let i = 0; i < p.count; i++) { const a = p.getX(i), b = p.getY(i), c = p.getZ(i); let X = 1.5 * a, Z = 1.95 * c; const Y = 3.9 * b; if (b < -0.1) { X *= 1 - 0.5 * (b + 0.1) ** 2; Z *= 1 - 0.25 * (b + 0.1) ** 2; } if (c > 0) Z += 0.55 * G(a, b, 0, -0.2, 0.15, 0.085) + 0.42 * G(a, b, 0, -0.08, 0.11, 0.17) - 0.34 * (G(a, b, 0.34, 0.03, 0.17, 0.07) + G(a, b, -0.34, 0.02, 0.17, 0.06)) + 0.14 * (G(a, b, 0.33, 0.0, 0.14, 0.03) + G(a, b, -0.33, 0.0, 0.14, 0.03)) + 0.36 * G(a, b, 0, -0.4, 0.2, 0.028) + 0.38 * G(a, b, 0, -0.465, 0.17, 0.032) + 0.22 * G(a, b, 0, -0.66, 0.25, 0.08); else Z -= 0.25 * Math.max(0, 1 - ((b - 0.1) / 0.5) ** 2); if (b > 0.12 && c < 0.8 || c < -0.25) { const s = 1.05 + 0.02 * Math.sin(a * 34 + b * 3); X *= s; Z *= s; } p.setXYZ(i, X, Y, Z); }
    q.computeVertexNormals(); add(f, q, JARN, 0, 5.1, 0); for (const s of [-1, 1]) { const o = ball(f, JARN, 0.55, s * 1.48, 4.75, -0.15, 0.28, 1.15, 0.6); o.rotation.x = 0.15; } loft(f, JARN, [[0, 0.3, -0.35, 1.25, 1.2], [0, 1.2, -0.35, 0.95, 1.0], [0, 2.3, -0.3, 0.95, 1.05]], { seg: 28, cap: false }); loft(f, JARN, [[0, 6.5, -1.5, 1.2, 0.5], [0, 4.2, -1.75, 1.15, 0.45], [0, 2, -1.45, 0.95, 0.35]], { seg: 20 });
    box(g, CONC, 4.4, 0.3, 4.4, 0, 0, 0); return 9;
  },
  // Bror Marklund 1979: staplade runda bronsformer som böjer sig i vinden, med två skålar, på grovhugget block
  'Gestalt i storm': (g) => {
    rock(g, ROUGH, 1.5, 0.92, 1.05, 0, 0, 0, 0.1, 9); box(g, GRONBR, 1.4, 0.14, 0.9, -0.02, 0.94, 0); const T = px(1512, 945, 125), m = GRONBR, el = (x, y, rx, ry, rot = 0, z = 0, d = 1) => { rx *= 1.2; ry *= 1.16; const [X, Y] = T([[x, y]])[0]; ball(g, m, 1, X, Y, z, rx / 125, ry / 125, (Math.min(rx, ry) / 125) * d, rot); };
    [[1505, 648, 22, 24, 0.2], [1514, 683, 22, 15, 0.2], [1500, 715, 18, 34, -0.6, 0.02], [1505, 780, 12, 34, 0.05, 0.06], [1533, 745, 30, 12, -0.3, -0.05], [1540, 785, 12, 18, 0, -0.1], [1522, 797, 8, 13, 0, 0.1], [1478, 597, 19, 30, 0.1, 0.05], [1497, 597, 16, 28, -0.1], [1524, 602, 9, 24, 0.1], [1538, 604, 10, 20, 0], [1553, 600, 12, 24, -0.3], [1548, 792, 16, 8, 0.3, 0.1], [1570, 790, 26, 12, 0.5]].forEach((a) => el(...a));
    const skal = (l, w, z) => { const L = T(l.map(([x, y]) => [x, y])), N = 14, pos = [], idx = [], c = new THREE.SplineCurve(L.map((p) => new THREE.Vector2(...p))); for (let i = 0; i <= N; i++) { const p = c.getPoint(i / N), t = c.getTangent(i / N), n = [-t.y, t.x], ww = w * (0.55 + 0.45 * Math.sin((Math.PI * i) / N)); for (let j = 0; j <= 6; j++) { const u = j / 3 - 1; pos.push(p.x + n[0] * 0.13 * u * u, p.y + n[1] * 0.13 * u * u, z + u * ww); if (i && j) { const a = (i - 1) * 7 + j - 1; idx.push(a, a + 1, a + 7, a + 1, a + 8, a + 7); } } } const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); q.setIndex(idx); q.computeVertexNormals(); add(g, q, m); };
    skal([[1545, 518], [1543, 548], [1560, 568], [1588, 572], [1601, 545], [1597, 520]], 0.22, 0); skal([[1555, 628], [1572, 620], [1590, 595], [1590, 565]], 0.16, 0); skal([[1556, 778], [1590, 790], [1625, 776], [1640, 745], [1625, 715], [1595, 712]], 0.28, 0); return 3.45;
  },
  // Bianca Maria Barmen 1999: liten turkosärgad bronsgrupp, ett huvud på staplade block och en grov stam på ett fat
  Jägmästaren: (g) => {
    box(g, P('#5d5a5e', '#454347', 0.5, 8), 1.35, 0.24, 0.8, 0, 0, 0); for (const [s, y] of [[1, 0.24], [0.97, 0.3]]) { const b = add(g, new THREE.CylinderGeometry(0.4, 0.4, 0.06, 40), TURK, 0, y + 0.03, 0); b.scale.set(1.58 * s, 1, 0.92 * s); }
    const ur = (x, z, w0, w1, h, y, ry) => { add(g, new THREE.CylinderGeometry(w1, w0, h, 4).rotateY(Math.PI / 4 + ry), TURK, x, y + h / 2, z); }; ur(-0.3, 0.08, 0.12, 0.17, 0.25, 0.36, 0.1); loft(g, P('#3f7668', '#274c43', 0.8, 14), [[-0.3, 0.6, 0.08, 0.07], [-0.3, 0.8, 0.08, 0.085], [-0.3, 1.05, 0.08, 0.082], [-0.31, 1.22, 0.08, 0.055]], { seg: 14, wob: (t, a) => 1 + 0.16 * (noise(t * 12, Math.cos(a) * 2 + 4, Math.sin(a) * 2 + 4) - 0.5) });
    ur(0.3, -0.04, 0.19, 0.25, 0.36, 0.36, 0.15); ur(0.31, -0.04, 0.11, 0.14, 0.19, 0.72, 0.15); cyl(g, TURK, 0.05, 0.045, 0.05, 0.31, 0.9, -0.04); head(g, TURK, 0.1, 0.31, 1.03, -0.03, { ry: -0.15, hair: { m: TURK, fluff: 0.06 } }); return 1.25;
  },
  // Renée Lord 1999: fem kägelformade högar av gjutjärnsringar på en rostig plåt
  Eoner: (g) => {
    box(g, P('#a35f42', '#7d4630', 0.7, 2.5), 2.9, 0.03, 1.5, 0, 0, 0); [[-0.95, -0.45], [-0.6, 0.5], [0.05, 0.05], [0.65, -0.4], [0.85, 0.35]].forEach(([x, z], k) => { let y = 0.02; [0.24, 0.245, 0.225, 0.195, 0.16, 0.12, 0.075].forEach((r, i) => { const h = r * (i === 6 ? 1.5 : 0.62), b = ball(g, GJUT, r, x + 0.02 * Math.sin(i * 2.1 + k), y + h * 0.5, z + 0.02 * Math.cos(i * 2.1 + k), 1, h / r / 1.65, 1); b.rotation.set(0.16 * Math.sin(i + k), 0, 0.2 * Math.cos(i * 1.4 + k)); y += h * 0.93; }); }); return 0.95;
  },
  // Eva Löfdahl 2011: en svamp, eller ett π, med två olika ben i matt aluminium på en kalkstenscylinder
  '3D π': (g) => {
    const m = P('#8b857d', '#77716a', 0.4, 8); cyl(g, P('#cdbf9f', '#b3a484', 0.5, 12), 0.34, 0.34, 1.1, 0, 0, 0, 32); cyl(g, m, 0.075, 0.075, 0.3, -0.12, 1.1, -0.05); loft(g, m, [[0.1, 1.17, 0.12, 0.1], [0.1, 1.28, 0.1, 0.085], [0.06, 1.42, 0.06, 0.065]], {});
    const q = new THREE.SphereGeometry(1, 36, 24), p = q.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i); p.setXYZ(i, x * 0.36, (y > 0 ? y * 0.2 : y * 0.07) + 0.02 * Math.sin(x * 4) - 0.03 * x, z * 0.3); } q.computeVertexNormals(); add(g, q, m, 0.02, 1.46, 0); return 1.67;
  },
  // Eva Marklund 2012: åtta bergstoppar i genombruten aluminiumplåt på stolpar i refugen mellan körbanorna
  Snökontinenter: (g) => {
    const m = P('#dfe3e4', '#b9c0c3', 0.5, 2), st = P('#9aa1a4'); for (let k = 0; k < 8; k++) {
      const x0 = (k - 3.5) * 5.2, n = 22, top = [], bot = [], H = 0.95 + 0.6 * hash(k, 1, 5), c = 0.35 + 0.3 * hash(k, 2, 5); for (let i = 0; i <= n; i++) { const t = i / n, d = Math.abs(t - c) / (t < c ? c : 1 - c), y = 0.18 + H * (1 - d) ** 1.5 + 0.1 * hash(i, k, 3) * (1 - d * 0.6); top.push([(t - 0.5) * 3.8, y]); if (i % 1 === 0) bot.push([(t - 0.5) * 3.8, -0.1 * hash(i, k, 9) - (i % 3 === 1 ? 0.12 : 0)]); }
      const f = group(g, x0, 1.15, 0), hol = []; for (let i = 0; i < 6; i++) { const X = (c - 0.5) * 3.8 + (i - 2.5) * 0.38, Y = 0.18 + 0.12 * hash(i, k, 7); hol.push([[X - 0.1, Y - 0.06], [X + 0.12, Y - 0.04], [X + 0.02, Y + 0.14]]); } plate(f, m, [...top, ...bot.reverse()], 0.03, 0, hol); for (const x of [-1.7, -0.6, 0.6, 1.7]) box(g, st, 0.07, 1.35, 0.07, x0 + x, 0, -0.06);
    } return 2.8;
  },
  // Bård Breivik 1986: hög portal av grå, rostfläckig sten med en smal öppning, på mörk häll
  Odelman: (g) => {
    const m = P('#857f78', '#6b4f40', 0.8, 2.5); box(g, DIABAS, 2.1, 0.12, 1.2, 0, 0, 0); plate(g, m, [[-0.68, 0.12], [-0.3, 0.12], [-0.29, 2.05], [0.05, 2.05], [0.07, 0.12], [0.62, 0.12], [0.5, 2.7], [-0.58, 2.7]], 0.5, 0, [], false, 0.02); return 2.75;
  },
  // Sigurður Guðmundsson 1995: rundbågig sten med grova vågräta skikt och en polerad öppning formad som en pil
  Arrow: (g) => {
    const m = P('#8d8674', '#69624f', 0.7, 5); rock(g, P('#7f7a76', '#5c5855', 0.7, 6), 1.5, 0.55, 0.85, 0.05, 0, 0, 0.05); box(g, P('#8f9296'), 1.35, 0.02, 0.7, 0.05, 0.55, 0);
    const N = 18; for (let i = 0; i < N; i++) { const y0 = (i / N) * 2.15, y1 = y0 + 2.15 / N - 0.012, ym = (y0 + y1) / 2, R = 0.62, w = ym < 1.5 ? R : R * Math.sqrt(Math.max(0.03, 1 - ((ym - 1.5) / 0.68) ** 2)), d = 0.46 + 0.05 * hash(i, 1, 2), cut = ym < 1.3 ? [-0.07, 0.27] : ym < 1.68 ? [0.1 - (1.68 - ym) * 0.79, 0.1 + (1.68 - ym) * 0.79] : null, b = (a, c) => c - a > 0.02 && rock(g, m, c - a, y1 - y0, d, (a + c) / 2 + 0.05, 0.57 + y0, 0, 0.02, 2); if (cut) { b(-w, cut[0]); b(cut[1], w); } else b(-w, w); }
    const bl = P('#3d2c2e', '#2a1f21', 0.5, 3, 1); for (const [x, s] of [[-0.065, 1], [0.265, -1]]) box(g, bl, 0.012, 1.3, 0.44, x + 0.05, 0.57, 0); return 2.75;
  },
  // Arvid Källström 1942: grönärgad kvinna på tå med armarna mot solen, på mörk granitpelare
  Solglädje: (g) => {
    const m = P('#6e8f80', '#3d554b', 0.7, 5); box(g, DARKGR, 1.0, 0.16, 0.95, 0, 0, 0); box(g, P('#56565c', '#3d3d42', 0.6, 12), 0.72, 1.25, 0.66, 0, 0.16, 0); box(g, m, 0.6, 0.06, 0.5, 0, 1.41, 0);
    human(group(g, 0, 1.46, 0), { skin: m, hair: m }, { hip: [0.02, 0.96, 0], waist: [0, 1.12, 0.01], chest: [-0.01, 1.31, 0.02], neck: [0, 1.5, -0.01], head: [0.01, 1.66, 0.0], shL: [-0.17, 1.45, 0], elL: [-0.36, 1.64, 0.02], haL: [-0.5, 1.88, 0.04], shR: [0.17, 1.45, 0], elR: [0.38, 1.5, 0.02], haR: [0.44, 1.76, 0.05], leL: [-0.08, 0.92, 0], leR: [0.08, 0.92, 0], knL: [-0.04, 0.5, 0.06], knR: [0.07, 0.5, 0.01], anL: [0, 0.12, 0], anR: [0.06, 0.1, -0.03], toL: [-0.03, 0.04, 0.15], toR: [0.1, 0.04, 0.13] }, { female: true, w: 0.95, face: { rx: -0.6 }, hair: { fluff: 0.15, line: 0.5 } }); return 3.45;
  },
  // Hiroshi Koyama 2000: grov diabas med fönster, och en skjutdörr av cortenstål bakom
  Door: (g) => {
    rock(g, P('#93867c', '#6b605a', 0.7, 4), 1.75, 0.62, 1.15, 0.15, 0, 0, 0.09, 8); plate(g, P('#8f7260', '#5f4a3e', 0.8, 4), [[-0.4, 0.6], [-0.43, 1.1], [-0.34, 1.6], [-0.46, 2.2], [-0.42, 2.9], [-0.28, 3.12], [0.1, 3.02], [0.5, 2.85], [0.64, 2.5], [0.58, 2.1], [0.62, 1.5], [0.5, 1.1], [0.44, 0.6]], 0.42, 0, [[[-0.22, 1.05], [0.32, 1.05], [0.32, 2.6], [-0.22, 2.6]]], false, 0.05);
    box(g, P('#b4552c', '#8a3d20', 0.7, 4), 1.32, 1.65, 0.03, -0.55, 1, -0.3); return 3.15;
  },
  // Mariel Rosendahl 2008: ett rum av grå betong i skogen: spis med skorsten, bänk och matbord med tolv högryggade stolar
  'Taket i mitt rum är stjärnorna': (g) => {
    const m = P('#767e83', '#5c6468', 0.6, 2); box(g, m, 0.85, 2.3, 0.75, -3.4, 0, 0.3); box(g, P('#0e0f10'), 0.5, 0.48, 0.04, -3.35, 0.52, 0.67); box(g, m, 1.15, 0.75, 0.8, -1.6, 0, 0.1); cyl(g, P('#3f4548'), 0.2, 0.2, 0.05, -1.6, 0.75, 0.1);
    box(g, m, 2.9, 0.14, 1.15, 2, 0.75, 0); for (const x of [0.75, 3.25]) box(g, m, 0.3, 0.75, 0.9, x, 0, 0); const stol = (x, z, ry) => { const f = group(g, x, 0, z, ry); box(f, m, 0.55, 0.5, 0.55, 0, 0, 0); box(f, m, 0.55, 1.3, 0.14, 0, 0, -0.27); }; for (const x of [0.95, 1.65, 2.35, 3.05]) { stol(x, -0.95, 0); stol(x, 0.95, Math.PI); } stol(0.15, 0, Math.PI / 2); stol(3.85, 0, -Math.PI / 2); return 2.3;
  },
  // Antony Gormley 1998: två kroppar i rostigt gjutjärn som växer ihop, den ena på en arm, 3,5 m
  'Rhysome II': (g) => {
    const f = group(g, 0, 0, 0, 0, 1.45), m = P('#6d4536', '#44291f', 0.7, 4), o = { w: 1.12, legs: true }, a = group(f, 0, 0, 0); // nedre: står på ett ben, sparkar ut det andra
    human(a, m, { hip: [0, 0.92, 0], waist: [-0.02, 1.08, 0], chest: [-0.05, 1.26, 0], neck: [-0.1, 1.42, 0], head: [-0.2, 1.5, 0.04], elL: [-0.36, 1.3, 0.1], haL: [-0.48, 1.12, 0.2], elR: [0.2, 1.2, 0.1], haR: [0.06, 1.12, 0.22], leR: [0.1, 0.88, 0], knR: [0.36, 0.58, 0.05], anR: [0.6, 0.3, 0.05], toR: [0.74, 0.3, 0.14], knL: [-0.08, 0.5, 0.02], anL: [-0.06, 0.09, 0] }, o);
    const b = group(f, 0.02, 2.42, 0); b.rotation.z = Math.PI + 0.12; human(b, m, { hip: [0, 0.94, 0], head: [0.02, 1.64, 0.05], elL: [-0.3, 1.3, 0.1], haL: [-0.3, 1.05, 0.2], knL: [-0.08, 0.52, 0.05], anL: [-0.02, 0.12, 0], toL: [-0.05, 0.02, 0.12], knR: [0.2, 0.55, 0.02], anR: [0.32, 0.18, 0], toR: [0.4, 0.1, 0.12] }, o); b.position.y = 2.4; box(g, DARKGR, 0.6, 0.03, 0.6, -0.1, 0, 0.05); return 3.5;
  },
  // Asmund Arle 1965: häst i språng med körsven på tvåhjulig kärra, mörk brons på röd sten (står inne i bussterminalen)
  'Man- häst- vagn': (g) => {
    const m = P('#5a2f22', '#2b1a15', 0.75, 9), w = (t, a) => 1 + 0.1 * (noise(t * 9, Math.cos(a) * 2 + 3, Math.sin(a) * 2 + 3) - 0.5) * 2; box(g, P('#a5594a', '#834236', 0.6, 8), 1.9, 0.75, 0.75, 0, 0, 0); box(g, m, 1.95, 0.06, 0.7, 0, 0.75, 0);
    const f = group(g, 0, 0.8, 0), L = (r, o) => loft(f, m, r, { wob: w, seg: 10, ...o }); L([[0.22, 0.58, 0, 0.13, 0.14], [0.05, 0.6, 0, 0.12, 0.13], [-0.16, 0.68, 0, 0.12, 0.15], [-0.3, 0.8, 0, 0.1, 0.14]], { ref: [0, 1, 0] }); L([[-0.27, 0.8, 0, 0.08, 0.13], [-0.34, 1.0, 0, 0.06, 0.1], [-0.4, 1.17, 0, 0.05, 0.07]], { ref: [1, 0.4, 0] }); L([[-0.36, 1.22, 0, 0.05, 0.06], [-0.5, 1.19, 0, 0.04, 0.05], [-0.62, 1.13, 0, 0.035, 0.035]], { ref: [0, 1, 0] });
    for (const s of [-1, 1]) { L([[-0.37, 1.26, s * 0.03, 0.015], [-0.35, 1.34, s * 0.035, 0.006]]); L([[0.22, 0.55, s * 0.08, 0.09], [0.26 + s * 0.06, 0.34, s * 0.08, 0.05], [0.36 + s * 0.1, 0.2, s * 0.08, 0.03], [0.28 + s * 0.12, 0.03, s * 0.08, 0.024]]); } L([[-0.28, 0.68, 0.07, 0.065], [-0.48, 0.56, 0.08, 0.042], [-0.52, 0.38, 0.08, 0.028], [-0.72, 0.28, 0.08, 0.024]]); L([[-0.24, 0.66, -0.07, 0.065], [-0.32, 0.4, -0.08, 0.042], [-0.42, 0.22, -0.08, 0.028], [-0.4, 0.03, -0.08, 0.024]]); L([[0.34, 0.62, 0, 0.04], [0.46, 0.55, 0, 0.035], [0.5, 0.36, 0, 0.02]]);
    for (const z of [-0.16, 0.16]) { add(f, new THREE.TorusGeometry(0.21, 0.016, 6, 28), m, 0.72, 0.23, z); for (let i = 0; i < 3; i++) box(f, m, 0.4, 0.014, 0.014, 0.72, 0.223, z, 0, 0, (i * Math.PI) / 3); L([[0.8, 0.4, z * 0.7, 0.014], [0.3, 0.46, z * 0.8, 0.012], [-0.15, 0.6, z * 0.8, 0.01]]); } box(f, m, 0.36, 0.03, 0.26, 0.7, 0.38, 0); human(group(f, 0.64, 0.4, 0, -Math.PI / 2, 0.42), m, { elL: [-0.24, 1.2, 0.16], haL: [-0.2, 1.3, 0.4], elR: [0.26, 1.2, 0.12], haR: [0.24, 1.42, 0.34] }, {}); return 2.2;
  },
  // Knutte Wester 2016: två barn i mörk brons på en låg vagn, ett står och tittar i sina händer, ett sitter med ryggen till
  'I want to be heard, I want to be found': (g) => {
    const m = MBRONS; box(g, m, 1.45, 0.08, 0.8, 0.1, 0.2, 0); for (const x of [-0.42, 0.62]) for (const z of [-0.3, 0.3]) add(g, new THREE.CylinderGeometry(0.08, 0.08, 0.06, 16).rotateX(Math.PI / 2), m, x, 0.1, z); loft(g, m, [[0.8, 0.24, 0, 0.02], [1.15, 0.3, 0.05, 0.02], [1.4, 0.05, 0.1, 0.02]], { seg: 6 });
    const a = group(g, -0.28, 0.28, 0, -0.5, 0.86); human(a, { skin: m, hair: m }, { elL: [-0.24, 1.16, 0.08], haL: [-0.09, 1.2, 0.27], elR: [0.24, 1.16, 0.08], haR: [0.07, 1.18, 0.28], head: [0, 1.67, 0.05] }, { w: 1.05, legW: 1.12, head: 1.12, shoe: 1.2, face: { rx: 0.35 }, hair: { fluff: 0.12, line: 0.4 } }); loft(a, m, [[0, 1.58, -0.12, 0.05], [0, 1.45, -0.17, 0.035], [0, 1.34, -0.16, 0.02]], { seg: 8 }); loft(a, m, [[0, 0.86, 0, 0.2, 0.14], [0, 1, 0, 0.185, 0.13], [0, 1.2, 0, 0.18, 0.13]], { cap: false, seg: 16, wob: (t, q) => 1 + 0.03 * Math.sin(q * 6) });
    const b = group(g, 0.4, 0.28, 0, Math.PI - 0.5, 0.86); human(b, { skin: m, hair: m }, { hip: [0, 0.12, 0], waist: [0, 0.28, -0.04], chest: [0, 0.48, -0.03], neck: [0, 0.68, 0], head: [0, 0.85, 0.04], shL: [-0.18, 0.6, 0], shR: [0.18, 0.6, 0], elL: [-0.27, 0.36, 0.08], elR: [0.27, 0.36, 0.08], haL: [-0.12, 0.26, 0.28], haR: [0.12, 0.26, 0.28], leL: [-0.1, 0.1, 0.04], leR: [0.1, 0.1, 0.04], knL: [-0.36, 0.2, 0.26], knR: [0.36, 0.2, 0.26], anL: [0.06, 0.08, 0.36], anR: [-0.06, 0.08, 0.42], toL: [0.2, 0.06, 0.38], toR: [-0.2, 0.06, 0.44] }, { w: 1.12, legW: 1.1, head: 1.12, hair: { fluff: 0.12 } }); loft(b, m, [[0, 0.62, -0.1, 0.1, 0.05], [0, 0.55, -0.14, 0.12, 0.05]], { seg: 12 }); return 1.85;
  },
  // Kjersti Dahlstedth 1983: första människoparet (efter titeln, inget fritt foto finns)
  'Ask och Embla': (g) => { box(g, GRAN, 1.7, 0.35, 1, 0, 0, 0); for (const s of [-1, 1]) { const f = group(g, s * 0.32, 0.35, 0, -s * 0.5, s < 0 ? 1.05 : 0.98); human(f, { skin: BRONS, hair: BRONS }, { [s < 0 ? 'elR' : 'elL']: [-s * 0.3, 1.2, 0.12], [s < 0 ? 'haR' : 'haL']: [-s * 0.32, 1.08, 0.34] }, { female: s > 0, w: s > 0 ? 0.95 : 1.05 }); } return 2.25; },
  // Berto Marklund 1967: stam i trä, högrest figur som bär upp ett block (efter titeln, inget fritt foto finns)
  Karyatid: (g) => { const t = P('#8d6a45', '#5f452c', 0.8, 6); box(g, CONC, 0.8, 0.3, 0.8, 0, 0, 0); loft(g, t, [[0, 0.3, 0, 0.3, 0.26], [0, 1, 0, 0.2, 0.2], [0, 1.6, 0, 0.3, 0.22], [0, 2, 0, 0.16, 0.16], [0, 2.3, 0, 0.2, 0.2], [0, 2.6, 0, 0.16, 0.16]], { seg: 10, wob: (a, q) => 1 + 0.05 * Math.sin(q * 5 + a * 9) }); box(g, t, 0.85, 0.28, 0.6, 0, 2.6, 0); return 2.9; },
  // Rombout Frieling Lab 2019: hållplats där smala träkapslar hänger från taket, att luta sig mot i lä för vinden
  'Station of Being': (g) => {
    const t = P('#c69a63', '#a67c49', 0.6, 5); box(g, P('#3a3e42'), 8.4, 0.22, 2.6, 0, 2.95, 0); box(g, t, 8.2, 0.05, 2.4, 0, 2.9, 0); for (const x of [-3.9, 3.9]) box(g, P('#3a3e42'), 0.16, 2.95, 0.16, x, 0, -0.9);
    for (let i = 0; i < 9; i++) { const f = group(g, -3.2 + i * 0.8, 0, 0.1 * Math.sin(i * 2), i * 1.3), q = new THREE.CylinderGeometry(0.36, 0.33, 1.95, 18, 1, true, 0, Math.PI * 1.15); add(f, q, t, 0, 1.6, 0); cyl(f, P('#2c2f32'), 0.03, 0.03, 0.35, 0, 2.58, -0.1, 6); } for (let i = 0; i < 8; i++) add(g, new THREE.BoxGeometry(0.9, 0.04, 0.1), new THREE.MeshLambertMaterial({ color: '#fff', emissive: ['#ffd9a0', '#8fd0ff'][i % 2] }), -3.5 + i, 2.87, 0.9); return 3.2;
  },
};

// ---------- Verk på husväggar: origo vid marken, väggen i z = 0. a.pv = { y0, hh } ----------
export const ONWALL = {
  // Stig Lindberg 1962: glaserade plattor, blåsvarta tecken på ljust gråblått band, speglade runt en figur i mitten
  'TIllvarons former': (a) => {
    const g = new THREE.Group(), h = a.pv.hh * 0.72, W = 5.1, y = a.pv.y0 + a.pv.hh / 2, draw = (c, w, H) => {
      c.fillStyle = '#7f93b3'; c.fillRect(0, 0, w, H); for (let x = 0; x < w; x += H / 4) for (let i = 0; i < 4; i++) { c.fillStyle = `rgba(${hash(x, i, 1) > 0.5 ? '255,255,255' : '20,30,70'},${0.05 + 0.07 * hash(x, i, 2)})`; c.fillRect(x + 1, (i * H) / 4 + 1, H / 4 - 2, H / 4 - 2); }
      c.fillStyle = '#131a33'; const m = H / 2, u = H * 0.36, el = (x, Y, rx, ry) => { c.beginPath(); c.ellipse(x, Y, rx, ry, 0, 0, 7); c.fill(); };
      for (const s of [-1, 1]) { c.save(); c.translate(w / 2, 0); c.scale(s, 1);
        c.fillRect(0, m + u * 0.75, u * 0.75, u * 0.25); c.fillRect(0, m - u * 0.9, u * 0.28, u * 1.8); c.beginPath(); c.moveTo(0, m - u * 0.55); c.quadraticCurveTo(u * 0.9, m - u * 0.9, u * 1.35, m - u * 0.45); c.quadraticCurveTo(u * 0.8, m - u * 0.1, 0, m - u * 0.05); c.fill(); // figuren i mitten
        el(u * 1.75, m + u * 0.55, u * 0.17, u * 0.17); for (const k of [-1, 1]) { c.beginPath(); c.ellipse(u * 2.75 + k * u * 0.1, m, u * 0.62, u, 0, k > 0 ? -Math.PI / 2 : Math.PI / 2, k > 0 ? Math.PI / 2 : Math.PI * 1.5); c.fill(); } c.fillStyle = '#7f93b3'; el(u * 3.02, m, u * 0.13, u * 0.4); c.fillStyle = '#131a33';
        for (let i = 0; i < 4; i++) el(u * (3.85 + i * 0.42), m, u * 0.17, u * (0.98 - i * 0.04)); for (let i = 0; i < 3; i++) { c.beginPath(); c.moveTo(u * (5.5 + i * 0.62), m - u); c.quadraticCurveTo(u * (6.25 + i * 0.62), m, u * (5.5 + i * 0.62), m + u); c.lineTo(u * (5.85 + i * 0.62), m + u * 0.5); c.quadraticCurveTo(u * (5.95 + i * 0.62), m, u * (5.85 + i * 0.62), m - u * 0.5); c.fill(); }
        for (const k of [-1, 0, 1]) { c.beginPath(); c.moveTo(u * 7.5, m + k * u * 0.68 - u * 0.24); c.lineTo(u * 8.5, m + k * u * 0.68); c.lineTo(u * 7.5, m + k * u * 0.68 + u * 0.24); c.fill(); } c.fillRect(u * 7.4, m - u * 0.92, u * 0.3, u * 1.84); c.restore(); } };
    for (const k of [-1, 0, 1]) { const m = canvasPlane(W, h, 1024, Math.round((1024 * h) / W), draw); m.position.set(k * (W + 0.42), y, 0.04); g.add(m); } add(g, new THREE.BoxGeometry(3 * W + 1.3, h + 0.2, 0.06), P('#cfccc4'), 0, y, 0); return g;
  },
  // Sisters of Jam 2008: handskriven neontext i vitt högt på fasaden
  'Nobody puts Baby in a corner': (a) => { const g = new THREE.Group(), m = canvasPlane(a.pv.hh * 7.6, a.pv.hh, 1536, 202, (c, w, h) => { c.clearRect(0, 0, w, h); c.font = 'italic 108px "Segoe Script", "Brush Script MT", "Snell Roundhand", cursive'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round'; const f = Math.min(1, (w * 0.94) / c.measureText(a.n).width); c.translate(w / 2, h / 2); c.scale(f, f); c.shadowColor = '#dfefff'; c.shadowBlur = 22; c.strokeStyle = '#f4faff'; c.lineWidth = 4; c.strokeText(a.n, 0, 0); c.fillStyle = '#ffffff'; c.fillText(a.n, 0, 0); }, { transparent: true, depthWrite: false, glow: true }); m.position.set(0, a.pv.y0 + a.pv.hh / 2, 0.15); g.add(m); return g; },
  // Einar Höste 1967–69: väldig böjd betongskärm som bryter sig ut ur värmeverkets fasad
  'Utbrytande plan': (a) => {
    const g = new THREE.Group(), N = 40, M = 10, L = a.pv.w || 22, pos = [], idx = [], { y0, hh } = a.pv; for (const bak of [0, 0.3]) for (let i = 0; i <= N; i++) for (let j = 0; j <= M; j++) { const t = i / N, v = j / M, s = Math.abs(t * 2 - 1); pos.push((t - 0.5) * L, y0 + hh * (0.12 * t + v * (1 - 0.28 * t)) + 0.5 * (1 - t) * v, 0.35 + 1.5 * s * s * (0.35 + 0.65 * v) + 1.1 * (v - 0.35) ** 2 * 2 - bak); }
    const K = (N + 1) * (M + 1), at = (b, i, j) => b * K + i * (M + 1) + j, q4 = (a1, b, c, d) => idx.push(a1, b, c, a1, c, d); for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) { q4(at(0, i, j), at(0, i + 1, j), at(0, i + 1, j + 1), at(0, i, j + 1)); q4(at(1, i, j), at(1, i, j + 1), at(1, i + 1, j + 1), at(1, i + 1, j)); } for (let i = 0; i < N; i++) for (const j of [0, M]) q4(at(0, i, j), at(0, i + 1, j), at(1, i + 1, j), at(1, i, j)); for (let j = 0; j < M; j++) for (const i of [0, N]) q4(at(0, i, j), at(0, i, j + 1), at(1, i, j + 1), at(1, i, j));
    let q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); q.setIndex(idx); q.computeVertexNormals(); add(g, q, P('#9a8a72', '#6f6351', 0.7, 0.8)); for (const t of [-0.3, 0, 0.3]) box(g, CONC, 0.6, 0.5, 0.9, t * L, y0 + hh * 0.35, -0.2); return bake(g);
  },
};
