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
