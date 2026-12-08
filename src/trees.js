import * as THREE from 'three';
import { groundAt } from './terrain.js';

// Fyra lågpolygonträd som instansieras: 0 gran/tall, 1 björk, 2 lövträd, 3 poppel.
// data.trees är en platt lista [x, z, typ, skala*100, ...].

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
    const merged = new Float32Array(arrs.reduce((s, a) => s + a.length, 0));
    let o = 0;
    for (const a of arrs) { merged.set(a, o); o += a.length; }
    out.setAttribute(name, new THREE.BufferAttribute(merged, 3));
  }
  return out;
}
// Lite oregelbunden krona så att träden inte ser ut som klot
function blob(r, sx, sy, sz, seed, small = false) {
  const g = small ? new THREE.OctahedronGeometry(r, 0) : new THREE.IcosahedronGeometry(r, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const k = 0.85 + (((i * 7919 + seed * 104729) % 97) / 97) * 0.3;
    p.setXYZ(i, p.getX(i) * sx * k, p.getY(i) * sy * k, p.getZ(i) * sz * k);
  }
  g.computeVertexNormals();
  return g;
}

function models() {
  const conifer = merge([
    paint(new THREE.CylinderGeometry(0.18, 0.28, 2.2, 4, 1, true).translate(0, 1.1, 0), '#4a3a2c'),
    paint(new THREE.ConeGeometry(2.6, 6, 7, 1, true).translate(0, 4.6, 0), '#2a4a2e'),
    paint(new THREE.ConeGeometry(1.8, 5, 6, 1, true).translate(0, 8.2, 0), '#2f5233'),
  ]);
  const birch = merge([
    paint(new THREE.CylinderGeometry(0.13, 0.2, 6, 4, 1, true).translate(0, 3, 0), '#e8e6df'),
    paint(blob(2.2, 1, 1.45, 1, 1).translate(0, 8, 0), '#7da84f'),
    paint(blob(1.5, 1, 1.2, 1, 2, true).translate(0.7, 6.3, 0.4), '#6f9c45'),
  ]);
  const broad = merge([
    paint(new THREE.CylinderGeometry(0.22, 0.32, 3.2, 4, 1, true).translate(0, 1.6, 0), '#5b4331'),
    paint(blob(3.1, 1, 0.9, 1, 3).translate(0, 5.6, 0), '#4f7d3c'),
    paint(blob(2.1, 1, 0.9, 1, 4, true).translate(-1.1, 4.6, 0.8), '#5a8a42'),
  ]);
  const poplar = merge([
    paint(new THREE.CylinderGeometry(0.2, 0.3, 3, 4, 1, true).translate(0, 1.5, 0), '#5b4331'),
    paint(blob(1.9, 0.9, 3.2, 0.9, 5).translate(0, 8, 0), '#55803e'),
  ]);
  return [conifer, birch, broad, poplar];
}

let _mat = null, _geos = null;
export function buildTrees(flat) {
  const n = flat.length / 4;
  const counts = [0, 0, 0, 0];
  for (let i = 0; i < n; i++) counts[flat[i * 4 + 2]]++;
  const mat = (_mat ||= new THREE.MeshLambertMaterial({ vertexColors: true }));
  const geos = (_geos ||= models());
  const meshes = geos.map((g, t) => (counts[t] ? new THREE.InstancedMesh(g, mat, counts[t]) : null));
  const used = [0, 0, 0, 0];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const col = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const x = flat[i * 4], z = flat[i * 4 + 1], t = flat[i * 4 + 2], k = flat[i * 4 + 3] / 100;
    const r = ((x * 73856093) ^ (z * 19349663)) >>> 0;
    const rnd = (r % 1000) / 1000;
    q.setFromAxisAngle(up, rnd * Math.PI * 2);
    m.compose(p.set(x, Math.max(0, groundAt(x, z)), z), q, s.set(k, k * (0.9 + rnd * 0.25), k));
    const mesh = meshes[t];
    mesh.setMatrixAt(used[t], m);
    // Nyansvariation, björkar ibland gulare
    const v = 0.85 + ((r >> 10) % 100) / 100 * 0.3;
    col.setRGB(v, v * (t === 1 && rnd > 0.8 ? 0.97 : 1), v * (t === 1 && rnd > 0.8 ? 0.8 : 1));
    mesh.setColorAt(used[t], col);
    used[t]++;
  }
  return { meshes: meshes.filter(Boolean), count: n, tris: geos.reduce((s, g, t) => s + (g.attributes.position.count / 3) * counts[t], 0) };
}
