import * as THREE from 'three';
import * as D from './dig.js';
import { surfaceAt } from './terrain.js';
import { orthoMaterial } from './ground.js';

// Stationstunneln under väg och spår vid Umeå C: ramper, trappor, tunnelrum och glasväggen Lev! (FA+, 2012).
const { BOX, FLOOR, CEIL } = D;

// ---------- Hål i marklagren ----------
let mask = null;
function holeMask() {
  if (mask) return mask;
  const k = 4, cv = document.createElement('canvas'); cv.width = (BOX.x1 - BOX.x0) * k; cv.height = (BOX.z1 - BOX.z0) * k;
  const g = cv.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, cv.width, cv.height); g.fillStyle = '#fff';
  for (const r of [D.OPEN_S, D.OPEN_N, D.SIDE]) { g.beginPath(); r.forEach((p, i) => g[i ? 'lineTo' : 'moveTo']((p[0] - BOX.x0) * k, (p[1] - BOX.z0) * k)); g.fill(); }
  mask = new THREE.CanvasTexture(cv); mask.flipY = false; mask.generateMipmaps = false; mask.minFilter = THREE.LinearFilter;
  return mask;
}
export function touchesDig(m) {
  if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
  const b = m.geometry.boundingBox; return b.max.x > BOX.x0 && b.min.x < BOX.x1 && b.max.z > BOX.z0 && b.min.z < BOX.z1;
}
export function cutHole(mat) {
  const prev = mat.onBeforeCompile, key = mat.customProgramCacheKey.call(mat);
  mat.onBeforeCompile = (sh, r) => {
    prev?.call(mat, sh, r);
    sh.uniforms.uDig = { value: holeMask() };
    sh.vertexShader = 'varying vec2 vDig;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nvDig = (modelMatrix * vec4(transformed, 1.0)).xz;');
    sh.fragmentShader = 'varying vec2 vDig;\nuniform sampler2D uDig;\n' + sh.fragmentShader.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
  { vec2 dq = (vDig - vec2(${BOX.x0.toFixed(1)}, ${BOX.z0.toFixed(1)})) / vec2(${(BOX.x1 - BOX.x0).toFixed(1)}, ${(BOX.z1 - BOX.z0).toFixed(1)}); if (dq.x > 0.0 && dq.y > 0.0 && dq.x < 1.0 && dq.y < 1.0 && texture2D(uDig, dq).r > 0.5) discard; }`);
  };
  mat.customProgramCacheKey = () => key + '|dig';
  return mat;
}

// ---------- Ritade ytor ----------
function canvas(w, h, draw) { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; draw(cv.getContext('2d'), w, h); const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t; }
const rng = (s) => () => ((s = (s * 16807) % 2147483647) / 2147483647);
// Glasväggen: grönskimrande björkskog i skivor om 1,5 m (12 m per varv)
const glassTex = () => canvas(2048, 512, (g, w, h) => {
  const r = rng(77), bg = g.createLinearGradient(0, 0, 0, h); bg.addColorStop(0, '#a9d4c6'); bg.addColorStop(0.55, '#7fbfa6'); bg.addColorStop(1, '#5d9f86'); g.fillStyle = bg; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 46; i++) { g.globalAlpha = 0.1 + r() * 0.16; g.fillStyle = ['#2f8a63', '#8fcf5a', '#d6e07a', '#3f9aa0', '#e8f4ee'][Math.floor(r() * 5)]; g.fillRect(r() * w, 0, 20 + r() * 130, h); }
  for (let i = 0; i < 70; i++) { // stammar
    const x = r() * w, t = 3 + r() * 13; g.globalAlpha = 0.28 + r() * 0.35; g.fillStyle = r() < 0.6 ? '#e9f3e6' : '#4f8d6b'; g.fillRect(x, 0, t, h);
    g.fillStyle = '#2d4b3c'; for (let y = r() * 40; y < h; y += 18 + r() * 60) g.fillRect(x, y, t * (0.4 + r() * 0.6), 1.5 + r() * 2);
  }
  g.globalAlpha = 0.5; g.strokeStyle = '#2c5c48'; g.lineWidth = 1.4; // smala grässtrån
  for (let i = 0; i < 160; i++) { const x = r() * w, y = h * (0.5 + r() * 0.5); g.beginPath(); g.moveTo(x, h); g.quadraticCurveTo(x + (r() - 0.5) * 20, y, x + (r() - 0.5) * 60, y - r() * 70); g.stroke(); }
  g.globalAlpha = 0.75; g.fillStyle = '#dff1ea'; for (let i = 0; i < 8; i++) g.fillRect((i * w) / 8, 0, 3, h); g.fillRect(0, h * 0.42, w, 3); g.globalAlpha = 1;
});
const paveTex = () => canvas(512, 512, (g, w) => { const r = rng(5); g.fillStyle = '#8f8c85'; g.fillRect(0, 0, w, w); for (let j = 0; j < 16; j++) for (let i = 0; i < 8; i++) { const v = 150 + r() * 26; g.fillStyle = `rgb(${v},${v - 3},${v - 9})`; g.fillRect(((i + (j % 2) / 2) * 64) % w, j * 32, 62, 30); } });
const ribTex = () => canvas(64, 64, (g, w, h) => { g.fillStyle = '#c3c2bd'; g.fillRect(0, 0, w, h); g.fillStyle = '#8b8a86'; g.fillRect(0, 0, w, 14); g.fillStyle = '#dddcd7'; g.fillRect(0, 34, w, 12); });

// Samlar trianglar med färg
export class Build {
  constructor() { this.p = []; this.n = []; this.c = []; this.col = new THREE.Color(); }
  quad(a, b, c, d, hex) { // moturs sett framifrån
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]], n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], L = Math.hypot(...n) || 1;
    this.col.set(hex);
    for (const q of [a, b, c, a, c, d]) { this.p.push(...q); this.n.push(n[0] / L, n[1] / L, n[2] / L); this.c.push(this.col.r, this.col.g, this.col.b); }
  }
  // Balk från a till b (x, y, z), bredd w och höjd h (y = underkant)
  beam(a, b, w, h, hex) {
    const dx = b[0] - a[0], dz = b[2] - a[2], L = Math.hypot(dx, dz) || 1, ox = (-dz / L) * w / 2, oz = (dx / L) * w / 2, P = (q, s, t) => [q[0] + ox * s, q[1] + t * h, q[2] + oz * s];
    this.quad(P(a, 1, 0), P(b, 1, 0), P(b, 1, 1), P(a, 1, 1), hex); this.quad(P(b, -1, 0), P(a, -1, 0), P(a, -1, 1), P(b, -1, 1), hex);
    this.quad(P(a, 1, 1), P(b, 1, 1), P(b, -1, 1), P(a, -1, 1), hex); this.quad(P(a, -1, 0), P(b, -1, 0), P(b, 1, 0), P(a, 1, 0), hex);
    this.quad(P(a, -1, 0), P(a, 1, 0), P(a, 1, 1), P(a, -1, 1), hex); this.quad(P(b, 1, 0), P(b, -1, 0), P(b, -1, 1), P(b, 1, 1), hex);
  }
  post(x, y, z, w, h, hex) { this.beam([x - w / 2, y, z], [x + w / 2, y, z], w, h, hex); }
  mesh(opt = {}) { const g = new THREE.BufferGeometry(); for (const [k, a] of [['position', this.p], ['normal', this.n], ['color', this.c]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, 3)); return new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, ...opt })); }
}
const densify = (l, step = 1.5) => { const o = [l[0]]; for (let i = 1; i < l.length; i++) { const a = l[i - 1], b = l[i], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step)); for (let k = 1; k <= n; k++) o.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]); } return o; };

// Vägg med textur längs en linje; lo/hi(x, z) ger höjderna
function strip(line, lo, hi, uLen, mat, vOf = null) {
  const p = [], uv = [], n = []; let u = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]), a0 = lo(...a), a1 = hi(...a), b0 = lo(...b), b1 = hi(...b), u1 = u + L / uLen, nx = -(b[1] - a[1]) / L, nz = (b[0] - a[0]) / L;
    if (a1 - a0 > 0.25 || b1 - b0 > 0.25) {
      const V = vOf || ((y) => y / uLen);
      for (const [q, y, w] of [[a, a0, u], [b, b0, u1], [b, Math.max(b0, b1), u1], [a, a0, u], [b, Math.max(b0, b1), u1], [a, Math.max(a0, a1), u]]) { p.push(q[0], y, q[1]); uv.push(w, V(y)); n.push(nx, 0, nz); }
    }
    u = u1;
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return new THREE.Mesh(g, mat);
}
// Plan yta av en polygon, uv i meter / s
function flat(ring, y, s, mat) {
  const tri = THREE.ShapeUtils.triangulateShape(ring.map((p) => new THREE.Vector2(p[0], p[1])), []), p = [], uv = [];
  for (const t of tri) for (const i of t) { p.push(ring[i][0], y, ring[i][1]); uv.push(ring[i][0] / s, ring[i][1] / s); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const n = new Float32Array(p.length); for (let i = 1; i < n.length; i += 3) n[i] = 1; g.setAttribute('normal', new THREE.BufferAttribute(n, 3));
  return new THREE.Mesh(g, mat);
}

export function buildStation(data, url, version, renderer) {
  const out = new THREE.Group(); out.name = 'stationstunneln';
  const add = (m, name) => { m.name = name; out.add(m); return m; };
  const floor = (x, z) => D.stairAt(x, z)?.y ?? (D.isTunnel(x, z) ? FLOOR : D.rasterAt(x, z)), surf = (x, z) => surfaceAt(x, z);
  const CONC = '#a8a59d', LIGHT = '#c9c6bd', STEEL = '#6d7275', DARK = '#33383b';
  const B = new Build();

  // Golv i schakten: flygbilden på den inmätta marken
  {
    const s = 1, nx = (BOX.x1 - BOX.x0) / s, nz = (BOX.z1 - BOX.z0) / s, p = [], uv = [], idx = [], id = new Map();
    const H = (x, z) => { const st = D.stairAt(x, z, 0.6); return st ? st.y - 0.3 : D.isTunnel(x, z) ? FLOOR - 0.06 : D.rasterAt(x, z); };
    const v = (i, j) => { const k = j * (nx + 1) + i; if (!id.has(k)) { const x = BOX.x0 + i * s, z = BOX.z0 + j * s; id.set(k, p.length / 3); p.push(x, H(x, z), z); uv.push(i / nx, 1 - j / nz); } return id.get(k); };
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const x = BOX.x0 + i * s, z = BOX.z0 + j * s; if (![[0, 0], [s, 0], [0, s], [s, s], [s / 2, s / 2]].some(([a, b]) => D.isOpen(x + a, z + b))) continue;
      const a = v(i, j), b = v(i + 1, j), c = v(i, j + 1), d = v(i + 1, j + 1); idx.push(a, c, b, b, c, d);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    const tex = new THREE.TextureLoader().load(new URL('ortho/station.webp', url).href + version); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    add(new THREE.Mesh(g, orthoMaterial(tex, renderer, {})), 'stationsramper');
  }

  // Tunnelgolv: marksten med cykelbana, tak med ribbor och ljuslinjer
  const pave = paveTex();
  add(flat(D.TUNNEL, FLOOR, 3.2, new THREE.MeshLambertMaterial({ map: pave, emissive: '#80899a', emissiveMap: pave, side: THREE.DoubleSide })), 'tunnelgolv');
  { const c = add(flat(D.TUNNEL, CEIL, 1.6, new THREE.MeshLambertMaterial({ map: ribTex(), emissive: '#50555e', side: THREE.DoubleSide })), 'tunneltak'), n = c.geometry.attributes.normal; for (let i = 0; i < n.count; i++) n.setY(i, -1); }
  const MID = [[126.2, -457.2], [138.5, -474], [148.6, -489.6], [154.3, -497.8], [163.2, -511], [168.8, -517.6]];
  const ribbon = (line, off, w, y, hex, dash = 0) => { const l = densify(line, 1); let k = 0; for (let i = 1; i < l.length; i++) { if (dash && Math.floor(k++ / dash) % 2) continue; const a = l[i - 1], b = l[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]), ox = -(b[1] - a[1]) / L, oz = (b[0] - a[0]) / L, P = (q, o) => [q[0] + ox * o, y, q[1] + oz * o]; B.quad(P(a, off + w / 2), P(b, off + w / 2), P(b, off - w / 2), P(a, off - w / 2), hex); } };
  ribbon(MID, 1.2, 3.6, FLOOR + 0.015, '#55565a'); ribbon(MID, 1.2, 0.12, FLOOR + 0.03, '#d8c36a', 3);
  { const L = new Build(); for (const o of [-2.6, 2.6]) { const l = densify(MID.slice(0, -1), 2.4); for (let i = 1; i < l.length; i++) { const a = l[i - 1], b = l[i], k = Math.hypot(b[0] - a[0], b[1] - a[1]), ox = (-(b[1] - a[1]) / k) * o, oz = ((b[0] - a[0]) / k) * o; L.beam([a[0] + ox, CEIL - 0.07, a[1] + oz], [a[0] + (b[0] - a[0]) * 0.85 + ox, CEIL - 0.07, a[1] + (b[1] - a[1]) * 0.85 + oz], 0.16, 0.06, '#ffffff'); } }
    const m = L.mesh(); m.material = new THREE.MeshBasicMaterial({ color: '#fff6e2' }); add(m, 'tunnelljus'); }

  // Glasväggen Lev! längs hela västra sidan, på en låg sockel
  const curve = new THREE.CatmullRomCurve3(D.GLASS.map((p) => new THREE.Vector3(p[0], 0, p[1]))).getSpacedPoints(60).map((p) => [p.x, p.z]);
  const west = [...curve, ...densify(D.WEST).slice(1)], inT = (x, z) => D.isTunnel(x + 0.5, z + 0.2) || D.isTunnel(x + 0.3, z - 0.3);
  const gt = glassTex(), base = (x, z) => floor(x + 0.7, z), top = (x, z) => (inT(x, z) && z < -460.6 ? CEIL : surf(x, z) + 0.25);
  add(strip(west, (x, z) => base(x, z) + 0.3, top, 12, new THREE.MeshLambertMaterial({ map: gt, emissive: '#ffffff', emissiveMap: gt, emissiveIntensity: 0.28, side: THREE.DoubleSide }), (y) => (y - FLOOR) / 4.2), 'Lev!');
  for (let i = 1; i < west.length; i++) { const a = west[i - 1], b = west[i]; B.beam([a[0], base(...a) - 0.3, a[1]], [b[0], base(...b) - 0.3, b[1]], 0.34, 0.6, '#7f7d78'); if (i < curve.length) B.beam([a[0], top(...a), a[1]], [b[0], top(...b), b[1]], 0.3, 0.1, STEEL); }

  // Betongväggar
  const wall = (line, lo, hi, hex = LIGHT) => { const l = densify(line); for (let i = 1; i < l.length; i++) { const a = l[i - 1], b = l[i]; B.quad([a[0], lo(...a), a[1]], [b[0], lo(...b), b[1]], [b[0], hi(...b), b[1]], [a[0], hi(...a), a[1]], hex); } };
  const low = (x, z) => Math.min(floor(x, z), FLOOR) - 0.3, rim = (x, z) => surf(x, z) + 0.12, ceil = () => CEIL;
  wall(D.EAST1, low, ceil, '#d6d3ca'); wall(D.EAST2, low, ceil, '#d6d3ca');
  wall([[132, -453.3], [151.5, -442]], low, rim); wall(D.NORTH_IN, low, rim); wall(D.NORTH_SW, low, rim); wall(D.NORTH_NE, low, rim);
  wall([D.SIDE[0], D.SIDE[3]], low, rim); wall([D.SIDE[1], D.SIDE[2]], low, rim); // trappschaktet
  wall([D.SIDE[0], D.SIDE[1]], ceil, rim);
  // Balkarna över mynningarna bär gata och spår
  const lid = (a, b) => { const y = Math.max(surf(...a), surf(...b)); B.beam([a[0], CEIL - 0.05, a[1]], [b[0], CEIL - 0.05, b[1]], 0.5, y + 0.3 - CEIL, '#b9b6ad'); };
  lid(...D.MOUTH_S); lid([163.2, -521.8], [174.3, -513.4]);

  // Räcken runt schakten
  const rail = (line) => { const l = densify(line, 2); l.forEach((p, i) => { const y = rim(...p); B.post(p[0], y, p[1], 0.06, 1.1, STEEL); if (i) { const q = l[i - 1], z = rim(...q); for (const h of [0.35, 0.7, 1.06]) B.beam([q[0], z + h, q[1]], [p[0], y + h, p[1]], 0.045, 0.045, STEEL); } }); };
  rail(curve.filter((_, i) => i % 2 === 0 && i > 6)); rail(D.MOUTH_S); rail([...D.NORTH_IN, ...D.NORTH_SW.slice(0, -1)]); rail(D.NORTH_NE.slice(0, -1));
  rail([D.SIDE[3], D.SIDE[0], D.SIDE[1], D.SIDE[2]]);

  // Trappor med ledstänger
  D.STAIRS.forEach((s, i) => {
    const y1 = data.dig.top[i] / 100, n = Math.round((y1 - s.y) / 0.16), dx = s.b[0] - s.a[0], dz = s.b[1] - s.a[1], L = Math.hypot(dx, dz), ox = (-dz / L) * s.w, oz = (dx / L) * s.w, hy = (y1 - s.y) / n;
    for (let k = 0; k < n; k++) {
      const P = (t, q, y) => [s.a[0] + dx * t + ox * q, y, s.a[1] + dz * t + oz * q], t0 = k / n, t1 = (k + 1) / n, y = s.y + (k + 1) * hy, c = k % 2 ? '#aaa79f' : '#b3b0a8';
      B.quad(P(t0, -1, y), P(t0, 1, y), P(t1, 1, y), P(t1, -1, y), c); B.quad(P(t0, -1, y - hy), P(t0, 1, y - hy), P(t0, 1, y), P(t0, -1, y), '#86837c');
      for (const q of [-1, 1]) B.quad(P(t0, q, y - hy - 0.7), P(t1, q, y - hy - 0.7), P(t1, q, y), P(t0, q, y), '#98958d');
    }
    for (const q of i === 1 ? [-0.97, 0, 0.97] : [-0.93, 0.93]) { const P = (t, y) => [s.a[0] + dx * t + ox * q, y, s.a[1] + dz * t + oz * q]; B.beam(P(0, s.y + 0.95), P(1, y1 + 0.95), 0.05, 0.05, STEEL); for (let k = 0; k <= 5; k++) { const p = P(k / 5, s.y + ((y1 - s.y) * k) / 5); B.post(p[0], p[1], p[2], 0.05, 0.97, STEEL); } }
  });

  // Terrasserna på Järnvägstorget: låga svängda betongmurar mellan gångarna
  for (const l of [[[127.6, -449], [126.6, -442], [129.5, -433], [134.5, -425.5], [140.5, -417], [145, -411.5]], [[131.6, -446.5], [131, -442], [133.8, -434], [139, -426.5], [144.2, -419.5], [150, -412.5]], [[136.3, -444], [136, -441], [138.4, -435], [143, -428.5], [148.5, -421.5], [153, -416]], [[141, -441.5], [140.6, -439], [143.5, -433.5], [148.5, -428], [154, -421]]]) {
    const c = new THREE.CatmullRomCurve3(l.map((p) => new THREE.Vector3(p[0], 0, p[1]))).getSpacedPoints(18);
    for (let i = 1; i < c.length; i++) { const a = c[i - 1], b = c[i], h = (p) => D.rasterAt(p.x, p.z); B.beam([a.x, h(a) - 0.3, a.z], [b.x, h(b) - 0.3, b.z], 0.4, 0.85, i % 6 === 0 ? '#a39f96' : CONC); }
  }
  // Pollare vid cykelbanan och skärmtak över trappan till plattformen
  for (const [x, z] of [[128.8, -455.2], [127.2, -448], [126.1, -438], [127.8, -430]]) B.post(x, floor(x, z), z, 0.2, 0.95, DARK);
  { const [a, b, c, d] = D.SIDE, y = surf(...c) + 2.9; for (const p of [a, b, c, d]) B.post(p[0], surf(...p), p[1], 0.14, 2.9, DARK);
    B.beam([(a[0] + b[0]) / 2, y, (a[1] + b[1]) / 2], [(c[0] + d[0]) / 2 + 0.8, y, (c[1] + d[1]) / 2 + 0.6], 4.6, 0.18, '#565c60'); }
  add(B.mesh(), 'stationstunnel');
  return out;
}
