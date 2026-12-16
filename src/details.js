import * as THREE from 'three';
import { groundAt } from './terrain.js';

// Balkonger och entréer: instansierade modeller på väggarna. Sidorna väljs i scripts/building-use.mjs (b.us),
// placeringen följer fönsterfacken. Visas bara nära kameran (setView i city.js).
export const DETAIL_DIST = 520;

// Lådor [x, y, z, bredd, höjd, djup, färg]; z = 0 är väggen, +z utåt, y = 0 är golvet. Färgen '#fff' tonas av instansfärgen.
// faces: vilka sidor som ritas (f framsida, s sidor, t ovansida, b undersida, i insida av framsidan)
function model(list) {
  const pos = [], nor = [], col = [], c = new THREE.Color();
  for (const [x, y, z, w, h, d, hex, faces = 'fstb'] of list) {
    c.set(hex);
    const x0 = x - w / 2, x1 = x + w / 2, y0 = y, y1 = y + h, z0 = z, z1 = z + d;
    const q = (n, ...p) => { for (const k of [0, 1, 2, 0, 2, 3]) { pos.push(...p[k]); nor.push(...n); col.push(c.r, c.g, c.b); } };
    if (faces.includes('f')) q([0, 0, 1], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]);
    if (faces.includes('i')) q([0, 0, -1], [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]);
    if (faces.includes('s')) { q([1, 0, 0], [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]); q([-1, 0, 0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]); }
    if (faces.includes('t')) q([0, 1, 0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]);
    if (faces.includes('b')) q([0, -1, 0], [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]);
  }
  const g = new THREE.BufferGeometry();
  for (const [n, a] of [['position', pos], ['normal', nor], ['color', col]]) g.setAttribute(n, new THREE.Float32BufferAttribute(a, 3));
  return g;
}
const W = 3.1, D = 1.45, GLASS = '#1d2326', FRAME = '#d9d6ce', SLAB = '#b9b6ae', STEEL = '#4a4e50';
const door = [[0, 0, 0, 1.9, 2.2, 0.04, FRAME, 'fst'], [-0.42, 0.06, 0.04, 0.76, 2.04, 0.02, GLASS, 'f'], [0.46, 0.06, 0.04, 0.72, 2.04, 0.02, GLASS, 'f']];
const slab = [0, -0.2, 0, W, 0.2, D, SLAB];
const bars = []; for (let i = 0; i <= 12; i++) bars.push([-W / 2 + 0.05 + (i * (W - 0.1)) / 12, 0, D - 0.04, 0.035, 0.98, 0.03, STEEL, 'fi']);
for (const s of [-1, 1]) for (let i = 1; i < 6; i++) bars.push([s * (W / 2 - 0.03), 0, (i * D) / 6, 0.03, 0.98, 0.035, STEEL, 's']);
const MODELS = {
  // Balkong med tät front (plåt eller skivor i husets färg)
  solid: () => model([...door, slab, [0, -0.1, D - 0.04, W, 1.05, 0.05, '#fff', 'fistb'], [-W / 2 + 0.025, -0.1, 0, 0.05, 1.05, D, '#fff', 'st'], [W / 2 - 0.025, -0.1, 0, 0.05, 1.05, D, '#fff', 'st'], [0, 0.95, D - 0.06, W + 0.04, 0.05, 0.09, FRAME, 'fist']]),
  // Balkong med smidesräcke
  rail: () => model([...door, slab, ...bars, [0, 0.96, D - 0.05, W, 0.05, 0.05, STEEL, 'fitb'], [-W / 2 + 0.03, 0.96, 0, 0.05, 0.05, D, STEEL, 'stb'], [W / 2 - 0.03, 0.96, 0, 0.05, 0.05, D, STEEL, 'stb']]),
  // Trapphusentré: glasad port i mörk omfattning, skärmtak och trappsteg
  entry: () => model([[0, 0, 0, 2.3, 2.75, 0.06, '#fff', 'fst'], [-0.4, 0.04, 0.06, 1.1, 2.2, 0.03, '#33291f', 'fst'], [-0.4, 0.5, 0.09, 0.8, 1.6, 0.01, GLASS, 'f'], [0.66, 0.3, 0.06, 0.7, 1.94, 0.02, GLASS, 'f'], [0, 2.55, 0, 2.7, 0.16, 1.3, '#5a5d5e'], [0, -0.16, 0, 2.5, 0.16, 1.5, SLAB, 'fst'], [0, -0.34, 0, 2.9, 0.18, 1.9, SLAB, 'fst'], [0, -1.6, 0, 3.3, 1.26, 2.3, SLAB, 'fst']]),
  // Huvudentré: bred glasad entré med skärmtak på pelare
  main: () => model([[0, 0, 0, 5.2, 3, 0.08, '#fff', 'fst'], [-1.85, 0.1, 0.08, 1.1, 2.7, 0.02, GLASS, 'f'], [-0.6, 0.1, 0.08, 1.1, 2.7, 0.02, GLASS, 'f'], [0.6, 0.1, 0.08, 1.1, 2.7, 0.02, GLASS, 'f'], [1.85, 0.1, 0.08, 1.1, 2.7, 0.02, GLASS, 'f'], [0, 3, 0, 6.4, 0.28, 2.6, '#5a5d5e'], [-2.8, -0.3, 2.3, 0.14, 3.3, 0.14, STEEL, 'fis'], [2.8, -0.3, 2.3, 0.14, 3.3, 0.14, STEEL, 'fis'], [0, -0.16, 0, 6.4, 0.16, 2.8, SLAB, 'fst'], [0, -0.34, 0, 6.9, 0.18, 3.2, SLAB, 'fst'], [0, -1.6, 0, 7.4, 1.26, 3.6, SLAB, 'fst']]),
  // Villadörr: målad dörr med vitt foder, litet skärmtak och trappa
  villa: () => model([[0, 0, 0, 1.35, 2.3, 0.05, '#e6e3da', 'fst'], [0, 0, 0.05, 0.95, 2.08, 0.04, '#fff', 'fst'], [0, 1.45, 0.09, 0.45, 0.4, 0.01, GLASS, 'f'], [0, 2.42, 0, 1.9, 0.1, 1.1, '#e6e3da'], [0, -0.16, 0, 1.7, 0.16, 1.2, SLAB, 'fst'], [0, -0.34, 0, 1.7, 0.18, 1.55, SLAB, 'fst'], [0, -1.6, 0, 1.7, 1.26, 1.9, SLAB, 'fst']]),
};
const geos = {}; let mat = null;
const FRONT = ['#d8d5cc', '#c9c4b6', '#a9adab', '#8d9a9c', '#a89d8a', '#7a635c', '#dcd2b4'], DOOR = ['#6b2f28', '#2f4a3c', '#33475a', '#7a5a38', '#d8d4ca', '#3a3836'];

// Lägger husets balkonger och entréer i listan. o: { ring, fh, floorBase, pitchOf(len), top(x, z), wc, seed }
export function placeDetails(list, b, o) {
  if (!b.us) return;
  let r = o.ring; { let s = 0; r.forEach((p, i) => { const q = r[(i + 1) % r.length]; s += p[0] * q[1] - q[0] * p[1]; }); if (s > 0) r = r.slice().reverse(); }
  const rnd = (k) => (((o.seed + 1) * 2654435761 + k * 40503) >>> 0) % 1000 / 1000, f0 = o.floorBase;
  const kind = rnd(3) < 0.62 ? 'solid' : 'rail', front = new THREE.Color(FRONT[Math.floor(rnd(4) * FRONT.length)]);
  if (rnd(6) < 0.4) front.copy(o.wc).lerp(new THREE.Color('#ffffff'), 0.25);
  for (let i = 0; i < r.length; i++) {
    const s = +b.us[i] || 0; if (!s) continue;
    const a = r[i], q = r[(i + 1) % r.length], dx = q[0] - a[0], dz = q[1] - a[1], L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L, nx = -uz, nz = ux, ang = Math.atan2(nx, nz);
    const p = o.pitchOf(L), n = Math.max(1, Math.round(L / p)), at = (k) => (k + 0.5) * p;
    // Takhöjden strax innanför väggen, det lägsta över hela bredden
    const roof = (u, w) => Math.min(...[-w / 2, 0, w / 2].map((d) => o.top(a[0] + ux * (u + d) - nx * 0.4, a[1] + uz * (u + d) - nz * 0.4)));
    const put = (k, u, y, c) => list.push({ k, x: a[0] + ux * u, z: a[1] + uz * u, y, ang, c });
    if (s === 1) {
      if (L < W + 1.2) continue;
      const step = Math.max(2, Math.round((W + 2.6) / p)), m = Math.max(1, Math.floor((n - 1) / step) + 1), first = (n - 1 - (m - 1) * step) >> 1;
      for (let j = 0; j < m; j++) {
        const u = Math.min(L - W / 2 - 0.3, Math.max(W / 2 + 0.3, at(first + j * step))), h = roof(u, W), g = groundAt(a[0] + ux * u + nx, a[1] + uz * u + nz);
        for (let v = 1; v < 30; v++) { const y = f0 + v * o.fh; if (y + 2.25 > h) break; if (y > g + 2.1) put(kind, u, y + 0.05, front); }
      }
      continue;
    }
    const type = b.u === 1 ? 'entry' : b.u === 2 ? 'main' : 'villa', w = { entry: 3.3, main: 7.4, villa: 1.9 }[type], ht = { entry: 2.8, main: 3.3, villa: 2.55 }[type];
    const kindOf = type === 'main' && (L < 14 || o.area < 450) ? 'entry' : type, wide = kindOf === type ? w : 3.3;
    if (L < wide + 0.4) continue;
    const m = type === 'entry' ? Math.max(1, Math.round(L / 19)) : 1, used = new Set();
    for (let j = 0; j < m; j++) {
      const want = type === 'villa' ? Math.floor(rnd(8) * n) : Math.floor(((j + 0.5) / m) * n);
      // Närmaste fack där marken ligger lagom under golvet och väggen är hög nog
      for (let t = 0; t < n * 2; t++) {
        const k = want + (t & 1 ? -(t + 1) / 2 : t / 2); if (k < 0 || k >= n || used.has(k)) continue;
        const u = at(k); if (u < wide / 2 || u > L - wide / 2) continue;
        const g = groundAt(a[0] + ux * u + nx * 1.2, a[1] + uz * u + nz * 1.2);
        if (g > f0 + 0.12 || g < f0 - 1.5 || roof(u, wide * 0.7) < f0 + ht) continue;
        used.add(k); put(kindOf, u, f0 + 0.02, new THREE.Color(type === 'villa' ? DOOR[Math.floor(rnd(9) * DOOR.length)] : ['#4b4f51', '#6a5a48', '#b9b5aa', '#3c4347'][Math.floor(rnd(9) * 4)])); break;
      }
    }
  }
}

export function detailMeshes(list) {
  if (!mat) {
    mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    // Instansfärgen gäller bara de vita delarna (balkongfront, dörrblad), inte trappa, skärmtak och räcke
    mat.onBeforeCompile = (sh) => { sh.vertexShader = sh.vertexShader.replace('#include <color_vertex>', '#include <color_vertex>\n#ifdef USE_INSTANCING_COLOR\nif (min(color.r, min(color.g, color.b)) < 0.99) vColor.rgb = color.rgb;\n#endif'); };
    mat.customProgramCacheKey = () => 'detaljer';
  }
  const by = {}, out = [], m4 = new THREE.Matrix4(), Y = new THREE.Vector3(0, 1, 0), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
  for (const d of list) (by[d.k + '|' + Math.floor(d.x / 400) + ',' + Math.floor(d.z / 400)] ||= []).push(d); // 400 m-rutor: döljs var för sig
  let tris = 0;
  for (const [key, l] of Object.entries(by)) {
    const k = key.split('|')[0];
    const g = (geos[k] ||= MODELS[k]()), im = new THREE.InstancedMesh(g, mat, l.length);
    l.forEach((d, i) => { im.setMatrixAt(i, m4.compose(p.set(d.x, d.y, d.z), q.setFromAxisAngle(Y, d.ang), one)); im.setColorAt(i, d.c); });
    im.name = 'detaljer'; im.userData.detail = true; tris += (l.length * g.attributes.position.count) / 3; out.push(im);
  }
  return { meshes: out, tris };
}
