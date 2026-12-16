import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { localToSweref, localToLatLon } from './geo.js';

// Export av 3D-kartan som glTF 2.0 (GLB): öppnas i Blender, Unity, Unreal, Godot, three.js m.fl.
// Koordinater: meter, x = öster, y = upp, z = söder (glTF:s högerhänta system med y uppåt).
// y = 0 är älvens vattenyta (terrain.level m ö.h.). Upprepade objekt (träd, lyktor, bilar)
// exporteras som instanser (EXT_mesh_gpu_instancing).

export const ATTRIBUTION = [
  'Kartdata © OpenStreetMap-bidragsgivare, ODbL 1.0 (https://www.openstreetmap.org/copyright)',
  'Höjddata, ortofoto och laserdata © Lantmäteriet, CC BY 4.0 / CC0 (där de använts)',
  'Satellitbild Sentinel-2 cloudless 2016 © EOX IT Services GmbH, CC BY 4.0 (där den använts)',
].join('; ');

// Affin anpassning lokala koordinater → SWEREF 99 TM (EPSG:3006) över hela området
function swerefFit(origin, b) {
  const pts = [];
  for (let i = 0; i <= 6; i++) for (let j = 0; j <= 6; j++) {
    const x = b.x0 + ((b.x1 - b.x0) * i) / 6, z = b.z0 + ((b.z1 - b.z0) * j) / 6;
    pts.push([x, z, ...localToSweref(origin, x, z)]);
  }
  // Minsta kvadrat: [E,N] = [e0,n0] + M·[x,z]
  const solve = (k) => {
    let sxx = 0, sxz = 0, szz = 0, sx = 0, sz = 0, n = pts.length, sv = 0, sxv = 0, szv = 0;
    for (const p of pts) { const [x, z] = p, v = p[k]; sxx += x * x; sxz += x * z; szz += z * z; sx += x; sz += z; sv += v; sxv += x * v; szv += z * v; }
    const A = [[n, sx, sz], [sx, sxx, sxz], [sz, sxz, szz]], y = [sv, sxv, szv];
    // Gauss
    for (let c = 0; c < 3; c++) for (let r = c + 1; r < 3; r++) { const f = A[r][c] / A[c][c]; for (let q = c; q < 3; q++) A[r][q] -= f * A[c][q]; y[r] -= f * y[c]; }
    const s = [0, 0, 0];
    for (let r = 2; r >= 0; r--) { let t = y[r]; for (let q = r + 1; q < 3; q++) t -= A[r][q] * s[q]; s[r] = t / A[r][r]; }
    return s;
  };
  const e = solve(2), nn = solve(3);
  let maxErr = 0;
  for (const [x, z, E, N] of pts) maxErr = Math.max(maxErr, Math.hypot(e[0] + e[1] * x + e[2] * z - E, nn[0] + nn[1] * x + nn[2] * z - N));
  return {
    crs: 'EPSG:3006 (SWEREF 99 TM)',
    formula: 'E = e0 + ex*x + ez*z;  N = n0 + nx*x + nz*z  (x, z = glTF-koordinater i meter)',
    e0: e[0], ex: e[1], ez: e[2], n0: nn[0], nx: nn[1], nz: nn[2],
    maxErrorMeters: Math.round(maxErr * 100) / 100,
  };
}

// Bakar in effekter som annars görs i shadern (busslinjernas bredd)
function bakeGeometry(g) {
  const lat = g.attributes.aLat;
  if (lat) {
    const P = g.attributes.position;
    for (let i = 0; i < P.count; i++) { P.setX(i, P.getX(i) + lat.getX(i) * lat.getZ(i)); P.setZ(i, P.getZ(i) + lat.getY(i) * lat.getZ(i)); }
  }
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k);
  return g;
}

// Behåll bara trianglar vars mittpunkt ligger i rutan
function cropGeometry(g, box) {
  const src = g.index ? g.toNonIndexed() : g.clone();
  if (!box) return src;
  const P = src.attributes.position, keep = [];
  for (let t = 0; t < P.count / 3; t++) {
    const cx = (P.getX(t * 3) + P.getX(t * 3 + 1) + P.getX(t * 3 + 2)) / 3, cz = (P.getZ(t * 3) + P.getZ(t * 3 + 1) + P.getZ(t * 3 + 2)) / 3;
    if (cx >= box.x0 && cx <= box.x1 && cz >= box.z0 && cz <= box.z1) keep.push(t);
  }
  if (keep.length === P.count / 3) return src;
  const out = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(src.attributes)) {
    const n = attr.itemSize, a = attr.array, d = new a.constructor(keep.length * 3 * n);
    keep.forEach((t, k) => d.set(a.subarray(t * 3 * n, t * 3 * n + 3 * n), k * 3 * n));
    out.setAttribute(name, new THREE.BufferAttribute(d, n, attr.normalized));
  }
  return out;
}

const matCache = new Map();
function exportMaterial(m) {
  if (Array.isArray(m)) return m.map(exportMaterial);
  if (matCache.has(m)) return matCache.get(m);
  const o = new THREE.MeshStandardMaterial({
    name: m.name || '',
    color: m.color ? m.color.clone() : new THREE.Color(1, 1, 1),
    map: m.map || null,
    vertexColors: !!m.vertexColors,
    transparent: !!m.transparent && m.opacity < 1,
    opacity: m.opacity ?? 1,
    alphaTest: m.alphaTest || 0,
    side: m.side,
    roughness: 0.9, metalness: 0,
  });
  if (m.emissive && (m.emissive.r || m.emissive.g || m.emissive.b)) { o.emissive = m.emissive.clone(); o.emissiveIntensity = m.emissiveIntensity ?? 1; }
  matCache.set(m, o);
  return o;
}

// Samlar en exportkopia av stadens meshar. box = {x0,x1,z0,z1} eller null (hela staden).
function collect(city, box) {
  const root = new THREE.Group();
  root.name = 'Umea';
  city.group.updateMatrixWorld(true);
  const m4 = new THREE.Matrix4(), v = new THREE.Vector3();
  const walk = (o, parentOut) => {
    if (o.userData.noExport) return;
    if (o.isMesh && !o.visible && !o.userData.detail) return; // t.ex. förarhytten
    let out = parentOut;
    if (o.isInstancedMesh) {
      const keep = [];
      for (let i = 0; i < o.count; i++) {
        o.getMatrixAt(i, m4); m4.premultiply(o.matrixWorld);
        v.setFromMatrixPosition(m4);
        if (m4.determinant() === 0) continue; // dolda instanser (skala 0)
        if (!box || (v.x >= box.x0 && v.x <= box.x1 && v.z >= box.z0 && v.z <= box.z1)) keep.push(m4.clone());
      }
      if (keep.length) {
        const im = new THREE.InstancedMesh(bakeGeometry(o.geometry.clone()), exportMaterial(o.material), keep.length);
        im.name = o.name;
        keep.forEach((m, i) => im.setMatrixAt(i, m));
        // Instansfärger: hämtas i samma ordning
        if (o.instanceColor && !o.userData.detail) {
          let k = 0; const c = new THREE.Color();
          for (let i = 0; i < o.count; i++) {
            o.getMatrixAt(i, m4); m4.premultiply(o.matrixWorld); v.setFromMatrixPosition(m4);
            if (m4.determinant() === 0) continue;
            if (!box || (v.x >= box.x0 && v.x <= box.x1 && v.z >= box.z0 && v.z <= box.z1)) { o.getColorAt(i, c); im.setColorAt(k++, c); }
          }
        }
        parentOut.add(im);
      }
    } else if (o.isMesh) {
      const g = bakeGeometry(o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone());
      g.applyMatrix4(o.matrixWorld);
      const gc = box ? cropGeometry(g, box) : g;
      if (gc.attributes.position.count) {
        // Platta skikt ritas i appen med renderOrder/polygonOffset; i andra program behöver de
        // ligga en aning ovanför varandra för att inte flimra
        if (o.material.depthWrite === false && o.renderOrder < 0) gc.translate(0, (o.renderOrder + 10) * 0.03, 0);
        if (!gc.attributes.normal) gc.computeVertexNormals();
        const mesh = new THREE.Mesh(gc, exportMaterial(o.material));
        mesh.name = o.name;
        parentOut.add(mesh);
      }
    } else if (o.children.length) {
      out = new THREE.Group();
      out.name = o.name;
      parentOut.add(out);
    }
    for (const c of o.children) walk(c, out);
    if (out !== parentOut && !out.children.length) parentOut.remove(out);
  };
  for (const c of city.group.children) walk(c, root);
  return root;
}

// Returnerar en Blob med GLB. opts: { center: {x,z}, radius } för ett område, annars hela staden.
export async function exportCity(city, data, opts = {}) {
  matCache.clear();
  const box = opts.radius ? { x0: opts.center.x - opts.radius, x1: opts.center.x + opts.radius, z0: opts.center.z - opts.radius, z1: opts.center.z + opts.radius } : null;
  const root = collect(city, box);
  const b = box || data.bounds;
  const [clat, clon] = localToLatLon(data.origin, 0, 0);
  root.userData = {
    title: 'Umeå 3D',
    attribution: ATTRIBUTION,
    units: 'meter',
    axes: 'x = öster, y = upp, z = söder',
    origin: { lat: clat, lon: clon, sweref99tm: localToSweref(data.origin, 0, 0).map((n) => Math.round(n * 100) / 100) },
    heightDatum: `y = 0 vid Umeälvens vattenyta ≈ ${data.terrain?.level ?? 0} m ö.h. (RH 2000 när Lantmäteriets markhöjdmodell använts)`,
    bounds: { x0: b.x0, x1: b.x1, z0: b.z0, z1: b.z1 },
    georeference: swerefFit(data.origin, data.bounds),
    generator: 'Umeå drönare – https://github.com/githeadache/3d-umea',
  };
  const exporter = new GLTFExporter();
  exporter.register((writer) => ({ afterParse() { writer.json.asset.copyright = ATTRIBUTION; } }));
  const glb = await exporter.parseAsync(root, { binary: true, onlyVisible: true, maxTextureSize: 4096 });
  return new Blob([glb], { type: 'model/gltf-binary' });
}

export function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
