import * as THREE from 'three';
import { groundAt } from './terrain.js';
const gy = (x, z) => Math.max(0, groundAt(x, z));

// Gatlyktor och parkerade bilar i centrum (instansierade, få trianglar).

function paint(g, hex) {
  const c = new THREE.Color(hex).convertSRGBToLinear();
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

const CAR_COLORS = ['#e9e9e6', '#1d1f22', '#a9adb2', '#5d6166', '#8e1c1c', '#1f3d6b', '#2b4a3a', '#c9c3b5', '#3a5f8f'];

export function buildCars(flat) {
  const n = flat.length / 4;
  if (!n) return { meshes: [], count: 0, tris: 0 };
  // Kaross + kupé (tonade rutor), längd längs z
  const geo = merge([
    paint(new THREE.BoxGeometry(1.75, 0.8, 4.3).translate(0, 0.52, 0), '#ffffff'),
    paint(new THREE.BoxGeometry(1.55, 0.6, 2.3).translate(0, 1.22, -0.15), '#ffffff'),
    paint(new THREE.BoxGeometry(1.6, 0.42, 2.38).translate(0, 1.22, -0.15), '#22282e'),
  ]);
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
