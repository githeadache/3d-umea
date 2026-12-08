import * as THREE from 'three';

// Förtöjda båtar på älven (motorbåt, segelbåt, större båt) och träbryggor.
// data.boats = [x, z, vinkel*100, typ, färg, ...], data.piers = [x, z, vinkel*100, längd, ...]
// Båtarna gungar lätt; update(t) anropas varje bildruta.

const WATER_Y = 0.07;

function paint(g, hex) {
  const c = new THREE.Color(hex).convertSRGBToLinear();
  g = g.index ? g.toNonIndexed() : g;
  const a = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < a.length; i += 3) { a[i] = c.r; a[i + 1] = c.g; a[i + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  if (g.attributes.uv) g.deleteAttribute('uv');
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

// Skrov: spetsig för (mot -z), rak akter, extruderat uppåt
function hull(L, w, h, hex) {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, -L / 2);
  s.lineTo(w / 2, -L / 2);
  s.lineTo(w / 2, L * 0.12);
  s.quadraticCurveTo(w / 2, L * 0.4, 0, L / 2);
  s.quadraticCurveTo(-w / 2, L * 0.4, -w / 2, L * 0.12);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false, curveSegments: 4 });
  g.rotateX(-Math.PI / 2);
  return paint(g, hex);
}
const box = (w, h, d, x, y, z, hex) => paint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), hex);

function models() {
  const motor = merge([
    hull(6, 2.2, 0.8, '#ffffff'),
    box(2.1, 0.12, 4.6, 0, 0.84, 0.3, '#c9b48f'), // däck
    box(1.7, 0.75, 1.5, 0, 1.2, 0.2, '#ffffff'),
    box(1.75, 0.4, 1.0, 0, 1.25, -0.25, '#1e252b'), // vindruta
    box(0.6, 0.15, 0.4, 0, 0.95, 2.6, '#2a2a2a'), // utombordare
  ]);
  const sail = merge([
    hull(9.5, 3, 1.0, '#ffffff'),
    box(2.8, 0.12, 7.5, 0, 1.04, 0.6, '#c9b48f'),
    box(2.0, 0.6, 3.2, 0, 1.4, 0.4, '#f2f2ee'),
    box(2.05, 0.22, 2.6, 0, 1.5, 0.4, '#1e252b'),
    paint(new THREE.CylinderGeometry(0.07, 0.09, 12, 5, 1, true).translate(0, 7, -0.6), '#d8dadc'),
    box(0.12, 0.12, 4.2, 0, 2.2, 1.5, '#d8dadc'), // bom
    box(0.42, 0.34, 4.0, 0, 2.45, 1.5, '#1f3d6b'), // segelkapell
  ]);
  const big = merge([
    hull(15, 4.2, 1.6, '#ffffff'),
    box(4.0, 0.12, 12, 0, 1.64, 0.5, '#b89f78'),
    box(3.2, 1.9, 7.5, 0, 2.65, 1.2, '#f4f2ec'),
    box(3.25, 0.55, 7.0, 0, 2.95, 1.2, '#1e252b'),
    box(2.6, 1.3, 3.0, 0, 4.25, 0.2, '#f4f2ec'),
    box(2.65, 0.45, 2.6, 0, 4.4, 0.2, '#1e252b'),
    paint(new THREE.CylinderGeometry(0.45, 0.5, 1.8, 8, 1, true).translate(0, 5.6, 1.6), '#1a1a1a'), // skorsten
    paint(new THREE.CylinderGeometry(0.06, 0.06, 4, 4, 1, true).translate(0, 6.5, -1.8), '#d8dadc'),
  ]);
  return [motor, sail, big];
}

const HULL_COLORS = ['#ffffff', '#ffffff', '#ffffff', '#1f3d6b', '#8e1c1c', '#2b4a3a', '#c9c3b5', '#3a3d42'];

export function buildBoats(boats = [], piers = []) {
  const meshes = [];
  let tris = 0;
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const geos = models();
  const n = boats.length / 5;
  const byType = [[], [], []];
  for (let i = 0; i < n; i++) byType[boats[i * 5 + 3]]?.push(i);
  const inst = geos.map((g, t) => {
    if (!byType[t].length) return null;
    const m = new THREE.InstancedMesh(g, mat, byType[t].length);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const c = new THREE.Color();
    byType[t].forEach((bi, k) => m.setColorAt(k, c.set(HULL_COLORS[boats[bi * 5 + 4] % HULL_COLORS.length])));
    meshes.push(m);
    tris += (g.attributes.position.count / 3) * byType[t].length;
    return m;
  });

  // Bryggor: trädäck + stolpar var 4:e meter
  const np = piers.length / 4;
  if (np) {
    const deck = new THREE.InstancedMesh(paint(new THREE.BoxGeometry(2.4, 0.22, 1), '#8a6b4a'), mat, np);
    const postPos = [];
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < np; i++) {
      const x = piers[i * 4], z = piers[i * 4 + 1], ang = piers[i * 4 + 2] / 100, len = piers[i * 4 + 3];
      q.setFromAxisAngle(up, ang);
      m.compose(new THREE.Vector3(x, 0.55, z), q, new THREE.Vector3(1, 1, len));
      deck.setMatrixAt(i, m);
      const dx = Math.sin(ang), dz = Math.cos(ang);
      for (let d = -len / 2 + 0.3; d <= len / 2; d += 4) for (const sd of [1, -1])
        postPos.push([x + dx * d + dz * 1.15 * sd, z + dz * d - dx * 1.15 * sd]);
    }
    const posts = new THREE.InstancedMesh(paint(new THREE.CylinderGeometry(0.12, 0.12, 1.4, 5, 1, true).translate(0, 0.45, 0), '#5b4331'), mat, postPos.length);
    postPos.forEach(([x, z], i) => posts.setMatrixAt(i, m.makeTranslation(x, 0, z)));
    meshes.push(deck, posts);
    tris += np * 12 + postPos.length * 10;
  }

  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, 'YXZ'), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  function update(t) {
    inst.forEach((mesh, type) => {
      if (!mesh) return;
      byType[type].forEach((bi, k) => {
        const ph = bi * 1.7;
        const amp = type === 2 ? 0.4 : 1;
        e.set(Math.sin(t * 0.8 + ph) * 0.012 * amp, boats[bi * 5 + 2] / 100 + Math.sin(t * 0.3 + ph) * 0.02, Math.sin(t * 1.1 + ph * 1.3) * 0.035 * amp);
        q.setFromEuler(e);
        m.compose(p.set(boats[bi * 5], WATER_Y - 0.25 + Math.sin(t * 1.3 + ph) * 0.05 * amp, boats[bi * 5 + 1]), q, one);
        mesh.setMatrixAt(k, m);
      });
      mesh.instanceMatrix.needsUpdate = true;
    });
  }
  update(0);
  return { meshes, update, count: n, tris };
}
