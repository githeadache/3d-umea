import * as THREE from 'three';
import { groundAt } from './terrain.js';
const gy = (x, z) => Math.max(0, groundAt(x, z));

// Gatlyktor och parkerade bilar i centrum (instansierade, få trianglar).

function paint(g, hex) {
  const c = new THREE.Color(hex);
  g = g.toNonIndexed();
  const a = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < a.length; i += 3) { a[i] = c.r; a[i + 1] = c.g; a[i + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  g.deleteAttribute('uv');
  return g;
}
function merge(geos) {
  const out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'color']) {
    const arrs = geos.map((g) => g.attributes[name].array);
    const m = new Float32Array(arrs.reduce((s, a) => s + a.length, 0));
    let o = 0;
    for (const a of arrs) { m.set(a, o); o += a.length; }
    out.setAttribute(name, new THREE.BufferAttribute(m, 3));
  }
  return out;
}
const triCount = (g) => g.attributes.position.count / 3;

export function buildLamps(flat) {
  const n = flat.length / 3;
  if (!n) return { meshes: [], count: 0, tris: 0 };
  // Stolpe med arm ut över gatan (+z lokalt) och lampkupa
  const geo = merge([
    paint(new THREE.CylinderGeometry(0.07, 0.11, 7, 4, 1, true).translate(0, 3.5, 0), '#3d4144'),
    paint(new THREE.BoxGeometry(0.08, 0.08, 1.6).translate(0, 6.95, 0.8), '#3d4144'),
    paint(new THREE.BoxGeometry(0.34, 0.14, 0.6).translate(0, 6.88, 1.5), '#2e3134'),
  ]);
  const glow = paint(new THREE.BoxGeometry(0.28, 0.03, 0.5).translate(0, 6.8, 1.5), '#fff3d6');
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const lampMesh = new THREE.InstancedMesh(geo, mat, n);
  const glowMesh = new THREE.InstancedMesh(glow, new THREE.MeshBasicMaterial({ vertexColors: true }), n);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    q.setFromAxisAngle(up, (flat[i * 3 + 2] * Math.PI) / 180);
    m.compose(p.set(flat[i * 3], gy(flat[i * 3], flat[i * 3 + 1]), flat[i * 3 + 1]), q, one);
    lampMesh.setMatrixAt(i, m);
    glowMesh.setMatrixAt(i, m);
  }
  return { meshes: [lampMesh, glowMesh], count: n, tris: n * (triCount(geo) + triCount(glow)) };
}

export const CAR_COLORS = ['#e9e9e6', '#1d1f22', '#a9adb2', '#5d6166', '#8e1c1c', '#1f3d6b', '#2b4a3a', '#c9c3b5', '#3a5f8f'];

// Kaross + kupé (tonade rutor), längd längs z (fronten mot +z)
export function carGeometry() {
  return merge([
    paint(new THREE.BoxGeometry(1.75, 0.8, 4.3).translate(0, 0.52, 0), '#ffffff'),
    paint(new THREE.BoxGeometry(1.55, 0.6, 2.3).translate(0, 1.22, -0.15), '#ffffff'),
    paint(new THREE.BoxGeometry(1.6, 0.42, 2.38).translate(0, 1.22, -0.15), '#22282e'),
  ]);
}

export function buildCars(flat) {
  const n = flat.length / 4;
  if (!n) return { meshes: [], count: 0, tris: 0 };
  const geo = carGeometry();
  const mesh = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }), n);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
  const c = new THREE.Color();
  for (let i = 0; i < n; i++) {
    q.setFromAxisAngle(up, flat[i * 4 + 2] / 100);
    m.compose(p.set(flat[i * 4], gy(flat[i * 4], flat[i * 4 + 1]), flat[i * 4 + 1]), q, one);
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, c.set(CAR_COLORS[flat[i * 4 + 3] % CAR_COLORS.length]));
  }
  return { meshes: [mesh], count: n, tris: n * triCount(geo) };
}

// Volvos lastbilshytter (färdiga, utan chassi) på uppställningsytor
const CAB_COLORS = ['#f2f2ee', '#1f3f75', '#9e1b1b', '#e0b21c', '#222426', '#8a9096'];
export function buildCabs(flat = []) {
  const n = flat.length / 4;
  if (!n) return { meshes: [], count: 0, tris: 0 };
  const geo = merge([
    paint(new THREE.BoxGeometry(2.45, 2.6, 2.2).translate(0, 1.7, 0), '#ffffff'),
    paint(new THREE.BoxGeometry(2.3, 1.0, 0.06).translate(0, 2.25, -1.12), '#1e252b'), // vindruta
    paint(new THREE.BoxGeometry(2.0, 0.5, 0.05).translate(0, 0.85, -1.12), '#2a2d30'), // grill
    paint(new THREE.BoxGeometry(2.6, 0.35, 2.6).translate(0, 0.2, 0), '#5b4a3a'), // lastpall
  ]);
  const mesh = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }), n);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3(), c = new THREE.Color();
  for (let i = 0; i < n; i++) {
    q.setFromAxisAngle(up, flat[i * 4 + 2] / 100);
    m.compose(p.set(flat[i * 4], gy(flat[i * 4], flat[i * 4 + 1]), flat[i * 4 + 1]), q, one);
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, c.set(CAB_COLORS[flat[i * 4 + 3] % CAB_COLORS.length]));
  }
  return { meshes: [mesh], count: n, tris: n * triCount(geo) };
}

// Väderkvarn (stolpkvarn som på Gammlia): timrat hus på bock, vingar som snurrar
export function buildMills(flat = []) {
  const meshes = [], rotors = [];
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const body = merge([
    paint(new THREE.CylinderGeometry(1.6, 2.4, 2.2, 8).translate(0, 1.1, 0), '#6f6a62'), // stenfot
    paint(new THREE.CylinderGeometry(0.35, 0.45, 2.4, 6).translate(0, 3.3, 0), '#4b3a2c'), // stolpe
    paint(new THREE.BoxGeometry(3.6, 4.2, 4.4).translate(0, 6.6, 0), '#7a2f24'), // kvarnhus
    paint(new THREE.CylinderGeometry(0.01, 3.3, 2.0, 4, 1).rotateY(Math.PI / 4).scale(1, 1, 1.2).translate(0, 9.7, 0), '#4b3a2c'), // tak
    paint(new THREE.BoxGeometry(0.4, 4.6, 0.2).rotateX(-0.5).translate(0, 3.2, 3.2), '#4b3a2c'), // trappa/stjärt
  ]);
  const sail = merge([0, 1, 2, 3].map((k) => paint(new THREE.BoxGeometry(1.5, 6.8, 0.08).translate(0.45, 3.7, 0).rotateZ((k * Math.PI) / 2), '#d9cfb8')));
  for (let i = 0; i < flat.length; i += 2) {
    const x = flat[i], z = flat[i + 1], y = gy(x, z);
    const b = new THREE.Mesh(body, mat); b.position.set(x, y, z); meshes.push(b);
    const r = new THREE.Mesh(sail, mat); r.position.set(x, y + 7.2, z - 2.35); meshes.push(r); rotors.push(r);
  }
  return { meshes, rotors, update: (t) => rotors.forEach((r) => (r.rotation.z = -t * 0.6)), count: rotors.length, tris: 0 };
}

// Tunnelmynningar (gång- och vägtunnlar): betongram med mörk öppning, ett kort
// tak in över tunneln och vingmurar längs nedfarten. [x, z, riktning*100, bredd*10]
export function buildPortals(flat = []) {
  if (!flat.length) return { meshes: [], count: 0, tris: 0 };
  const geos = [], m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  const box = (w, h, d, x, y, z, hex) => paint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), hex);
  for (const [x, z, a100, w10] of flat) {
    const W = Math.min(14, w10 / 10 + 1.2), H = 3.2, y = gy(x, z);
    const parts = [
      box(0.5, H, 0.6, -W / 2, H / 2 - 0.4, 0, '#b8b4ab'), box(0.5, H, 0.6, W / 2, H / 2 - 0.4, 0, '#b8b4ab'),
      box(W + 0.5, 0.7, 0.6, 0, H - 0.05, 0, '#c4c0b7'),
      box(W - 0.5, H - 0.6, 0.2, 0, (H - 0.6) / 2 - 0.4, 0.45, '#121314'),          // mörk öppning
      box(W + 1.2, 0.5, 4, 0, H + 0.05, 2.3, '#a9a59c'),                            // tak in över tunneln
      box(0.3, 1.3, 5, -W / 2 - 0.1, 0.25, -2.5, '#b8b4ab'), box(0.3, 1.3, 5, W / 2 + 0.1, 0.25, -2.5, '#b8b4ab'), // vingmurar
    ];
    m.compose(new THREE.Vector3(x, y, z), q.setFromAxisAngle(up, a100 / 100), new THREE.Vector3(1, 1, 1));
    for (const g of parts) { g.applyMatrix4(m); geos.push(g); }
  }
  const geo = merge(geos);
  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
  return { meshes: [mesh], count: flat.length, tris: triCount(geo) };
}

// Parkmöbler [typ, x, z, vinkel*100] – en sammanslagen mesh per ruta.
// Lokalt: framsidan (sitt-/ansiktsriktning) är +z.
let _furnGeo = null;
function furnGeos() {
  if (_furnGeo) return _furnGeo;
  const B = (w, h, d, x, y, z, hex, rx = 0) => { const g = new THREE.BoxGeometry(w, h, d); if (rx) g.rotateX(rx); return paint(g.translate(x, y, z), hex); };
  const C = (rt, rb, h, x, y, z, hex, seg = 8) => paint(new THREE.CylinderGeometry(rt, rb, h, seg).translate(x, y, z), hex);
  const WOOD = '#7a5638', IRON = '#2c3033', RED = '#b8352b', BLUE = '#2f6fb0', YEL = '#e2b52a', GRN = '#3f7d3a';
  const bench = [];
  for (let k = 0; k < 3; k++) bench.push(B(1.8, 0.05, 0.12, 0, 0.45, -0.17 + k * 0.15, WOOD));
  for (let k = 0; k < 2; k++) bench.push(B(1.8, 0.11, 0.04, 0, 0.62 + k * 0.16, -0.27, WOOD, 0.15));
  for (const x of [-0.75, 0.75]) { bench.push(B(0.06, 0.45, 0.06, x, 0.22, 0.12, IRON), B(0.06, 0.8, 0.06, x, 0.4, -0.25, IRON), B(0.06, 0.04, 0.42, x, 0.42, -0.05, IRON)); }
  const bin = [C(0.24, 0.22, 0.75, 0, 0.62, 0, '#2f4a3a'), C(0.05, 0.05, 0.3, 0, 0.12, 0, IRON, 5), C(0.26, 0.26, 0.04, 0, 1.0, 0, '#26302a')];
  const picnic = [B(1.8, 0.05, 0.8, 0, 0.75, 0, WOOD), B(1.8, 0.05, 0.28, 0, 0.45, 0.62, WOOD), B(1.8, 0.05, 0.28, 0, 0.45, -0.62, WOOD)];
  for (const x of [-0.7, 0.7]) picnic.push(B(0.08, 0.05, 1.5, x, 0.42, 0, WOOD), B(0.08, 0.75, 0.08, x, 0.37, 0.3, WOOD), B(0.08, 0.75, 0.08, x, 0.37, -0.3, WOOD));
  const fountain = [C(1.7, 1.8, 0.5, 0, 0.25, 0, '#a9a49a', 20), C(1.5, 1.5, 0.05, 0, 0.47, 0, '#4f88a8', 20), C(0.25, 0.35, 1.2, 0, 0.9, 0, '#a9a49a', 10),
    C(0.7, 0.4, 0.15, 0, 1.5, 0, '#a9a49a', 14), C(0.03, 0.25, 1.2, 0, 2.1, 0, '#d8eef7', 8)];
  const drink = [C(0.12, 0.14, 1.0, 0, 0.5, 0, '#5b6268', 8), C(0.18, 0.18, 0.08, 0, 1.02, 0, '#5b6268', 8)];
  const swing = [];
  for (const x of [-1.6, 1.6]) for (const z of [-0.7, 0.7]) swing.push(B(0.08, 2.5, 0.08, x, 1.2, z * 0.5, IRON, z > 0 ? -0.28 : 0.28));
  swing.push(paint(new THREE.CylinderGeometry(0.05, 0.05, 3.3, 6).rotateZ(Math.PI / 2).translate(0, 2.35, 0), IRON));
  for (const x of [-0.6, 0.6]) { swing.push(B(0.45, 0.05, 0.2, x, 0.5, 0, x < 0 ? RED : BLUE)); for (const dx of [-0.2, 0.2]) swing.push(B(0.02, 1.85, 0.02, x + dx, 1.43, 0, '#777')); }
  const slide = [B(1.2, 0.08, 1.2, 0, 1.5, 0, WOOD), B(1.2, 0.5, 0.06, 0, 1.8, -0.6, YEL), B(0.06, 0.5, 1.2, -0.6, 1.8, 0, YEL), B(0.06, 0.5, 1.2, 0.6, 1.8, 0, YEL)];
  for (const x of [-0.55, 0.55]) for (const z of [-0.55, 0.55]) slide.push(B(0.1, 1.5, 0.1, x, 0.75, z, WOOD));
  slide.push(B(0.6, 0.05, 2.6, 0, 0.82, 1.65, RED, 0.62), B(0.05, 0.15, 2.6, -0.3, 0.9, 1.65, RED, 0.62), B(0.05, 0.15, 2.6, 0.3, 0.9, 1.65, RED, 0.62));
  for (let k = 0; k < 5; k++) slide.push(B(0.6, 0.04, 0.06, 0, 0.25 + k * 0.3, -0.75 - k * 0.06, IRON));
  const climb = [B(1.6, 1.4, 1.6, 0, 1.4, 0, BLUE), paint(new THREE.ConeGeometry(1.3, 0.9, 4).rotateY(Math.PI / 4).translate(0, 2.55, 0), RED), B(0.6, 0.9, 0.05, 0, 1.2, 0.81, '#20303a')];
  for (const x of [-0.7, 0.7]) for (const z of [-0.7, 0.7]) climb.push(B(0.12, 0.7, 0.12, x, 0.35, z, WOOD));
  for (let k = 0; k < 4; k++) climb.push(B(0.05, 0.05, 1.4, 1.2, 0.2 + k * 0.32, 0, GRN), B(0.05, 1.4, 0.05, 1.2, 0.7, -0.7 + k * 0.46, GRN));
  const sand = [B(3, 0.25, 0.2, 0, 0.12, 1.4, WOOD), B(3, 0.25, 0.2, 0, 0.12, -1.4, WOOD), B(0.2, 0.25, 3, 1.4, 0.12, 0, WOOD), B(0.2, 0.25, 3, -1.4, 0.12, 0, WOOD), B(2.6, 0.1, 2.6, 0, 0.08, 0, '#d9c38f')];
  const springy = [C(0.12, 0.12, 0.5, 0, 0.25, 0, IRON, 6), B(0.3, 0.35, 0.8, 0, 0.65, 0, YEL), B(0.25, 0.3, 0.25, 0, 0.95, 0.35, YEL), B(0.4, 0.04, 0.06, 0, 0.95, 0.15, RED)];
  return (_furnGeo = { 1: bench, 2: bin, 3: picnic, 4: fountain, 5: drink, 6: swing, 7: slide, 8: climb, 9: sand, 10: springy });
}
export function buildFurniture(flat = []) {
  const n = flat.length / 4;
  if (!n) return { meshes: [], count: 0, tris: 0 };
  const G = furnGeos(), geos = [], m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
  for (let i = 0; i < flat.length; i += 4) {
    const parts = G[flat[i]]; if (!parts) continue;
    const x = flat[i + 1], z = flat[i + 2];
    m.compose(p.set(x, gy(x, z), z), q.setFromAxisAngle(up, flat[i + 3] / 100), one);
    for (const g of parts) geos.push(g.clone().applyMatrix4(m));
  }
  const geo = merge(geos);
  return { meshes: [new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }))], count: n, tris: triCount(geo) };
}

// Häckar: klippta, avrundade lådor längs linjen
export function buildHedges(lines = [], avoid = []) {
  const geos = [], c1 = '#2f5a2a', c2 = '#3a6a32';
  for (const L of lines) for (let i = 2; i < L.length; i += 2) {
    const ax = L[i - 2], az = L[i - 1], bx = L[i], bz = L[i + 1], len = Math.hypot(bx - ax, bz - az);
    if (len < 0.3) continue;
    const x = (ax + bx) / 2, z = (az + bz) / 2;
    if (avoid.some((a) => a.ph && Math.hypot(a.x - x, a.z - z) < 9)) continue; // fri sikt i konstrundan
    const y = Math.min(gy(ax, az), gy(bx, bz));
    const g = paint(new THREE.BoxGeometry(0.8, 1.3, len + 0.4).translate(0, 0.65, 0), i % 4 ? c1 : c2);
    const t = paint(new THREE.BoxGeometry(0.6, 0.15, len + 0.3).translate(0, 1.36, 0), c2);
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(bx - ax, bz - az)), new THREE.Vector3(1, 1, 1));
    geos.push(g.applyMatrix4(m), t.applyMatrix4(m));
  }
  if (!geos.length) return { meshes: [], tris: 0 };
  const geo = merge(geos);
  return { meshes: [new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }))], tris: triCount(geo) };
}
