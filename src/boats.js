import * as THREE from 'three';

// Förtöjda båtar på älven (motorbåt, segelbåt, större båt) och träbryggor.
// data.boats = [x, z, vinkel*100, typ, färg, ...], data.piers = [{ r: däckets polygon }]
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
  // Sjöbris: gammal passagerarångare (1915), nu restaurangbåt
  const L = 28;
  const sjobris = merge([
    hull(L, 5.6, 1.2, '#1c2a3a'),
    paint(hullOnly(L - 0.2, 5.5, 1.3).translate(0, 1.2, 0), '#f4f2ec'),
    box(5.2, 0.12, 22, 0, 2.55, 1.5, '#9c7c55'), // däck
    box(4.4, 2.2, 15, 0, 3.7, 2.5, '#f4f2ec'), // salong
    box(4.45, 0.9, 14.4, 0, 3.9, 2.5, '#26313a'), // fönsterband
    box(4.8, 0.12, 16, 0, 4.86, 2.5, '#f4f2ec'), // soldäck
    box(2.8, 1.6, 3.2, 0, 5.7, -3.6, '#f4f2ec'), // styrhytt
    box(2.85, 0.6, 3.0, 0, 5.9, -3.6, '#26313a'),
    paint(new THREE.CylinderGeometry(0.75, 0.8, 3.2, 10, 1, true).translate(0, 6.5, 0.6), '#1a1a1a'), // skorsten
    paint(new THREE.CylinderGeometry(0.78, 0.78, 0.5, 10, 1, true).translate(0, 7.4, 0.6), '#c9a227'),
    paint(new THREE.CylinderGeometry(0.06, 0.06, 7, 4, 1, true).translate(0, 7.5, -8), '#d8dadc'), // förmast
    paint(new THREE.CylinderGeometry(0.06, 0.06, 4, 4, 1, true).translate(0, 6.5, 11), '#d8dadc'),
    box(0.06, 0.9, 20, 2.55, 3.1, 1.5, '#e8e8e2'), box(0.06, 0.9, 20, -2.55, 3.1, 1.5, '#e8e8e2'), // reling
  ]);
  return [motor, sail, big, sjobris];
}

// Skrovets övre del (samma form), för tvåfärgat skrov
function hullOnly(L, w, h) {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, -L / 2); s.lineTo(w / 2, -L / 2); s.lineTo(w / 2, L * 0.12);
  s.quadraticCurveTo(w / 2, L * 0.4, 0, L / 2); s.quadraticCurveTo(-w / 2, L * 0.4, -w / 2, L * 0.12); s.closePath();
  return new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false, curveSegments: 4 }).rotateX(-Math.PI / 2);
}

const HULL_COLORS = ['#ffffff', '#ffffff', '#ffffff', '#1f3d6b', '#8e1c1c', '#2b4a3a', '#c9c3b5', '#3a3d42'];

export function buildBoats(boats = [], piers = []) {
  const meshes = [];
  let tris = 0;
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const geos = models();
  const n = boats.length / 5;
  const byType = [[], [], [], []];
  for (let i = 0; i < n; i++) byType[boats[i * 5 + 3]]?.push(i);
  const inst = geos.map((g, t) => {
    if (!byType[t].length) return null;
    const m = new THREE.InstancedMesh(g, mat, byType[t].length);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const c = new THREE.Color();
    byType[t].forEach((bi, k) => m.setColorAt(k, c.set(t === 3 ? '#ffffff' : HULL_COLORS[boats[bi * 5 + 4] % HULL_COLORS.length])));
    meshes.push(m);
    tris += (g.attributes.position.count / 3) * byType[t].length;
    return m;
  });

  // Bryggor: trädäck (bryggans polygon) med kant ned i vattnet, stolpar längs kanten
  if (piers.length) {
    const parts = [], postPos = [];
    for (const p of piers) {
      const r = p.r;
      if (r.length < 3) continue;
      const shape = new THREE.Shape(r.map(([x, z]) => new THREE.Vector2(x, -z)));
      const g = new THREE.ExtrudeGeometry(shape, { depth: 0.75, bevelEnabled: false }).rotateX(-Math.PI / 2);
      parts.push(paint(g, '#8a6b4a'));
      for (let i = 0; i < r.length; i++) {
        const a = r[i], b = r[(i + 1) % r.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        for (let d = 0.3; d < L; d += 4) postPos.push([a[0] + (b[0] - a[0]) * d / L, a[1] + (b[1] - a[1]) * d / L]);
      }
    }
    const deck = new THREE.Mesh(merge(parts), mat);
    const posts = new THREE.InstancedMesh(paint(new THREE.CylinderGeometry(0.13, 0.13, 1.6, 5, 1, true).translate(0, 0.5, 0), '#5b4331'), mat, postPos.length);
    const m = new THREE.Matrix4();
    postPos.forEach(([x, z], i) => posts.setMatrixAt(i, m.makeTranslation(x, 0, z)));
    meshes.push(deck, posts);
    tris += deck.geometry.attributes.position.count / 3 + postPos.length * 10;
  }

  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, 'YXZ'), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  function update(t) {
    inst.forEach((mesh, type) => {
      if (!mesh) return;
      byType[type].forEach((bi, k) => {
        const ph = bi * 1.7;
        const amp = type === 3 ? 0.12 : type === 2 ? 0.4 : 1;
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
