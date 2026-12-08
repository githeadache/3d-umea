import * as THREE from 'three';

// Bygger Umeå ur den förbehandlade OSM-datan. Allt slås ihop till ett fåtal
// meshar (en per materialtyp) så att Quest klarar det med få draw calls.

const Y = { green: 0.04, water: 0.07, rail: 0.1, road: 0.12, path: 0.15 };

function hash(n) {
  n = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  n ^= n >>> 13; n = Math.imul(n, 0xc2b2ae35); n ^= n >>> 16;
  return (n >>> 0) / 4294967296;
}

function stripClosed(r) {
  const a = r[0], b = r[r.length - 1];
  return a[0] === b[0] && a[1] === b[1] ? r.slice(0, -1) : r;
}

function signedArea(r) {
  let s = 0;
  for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s / 2;
}

const PALETTES = {
  house: ['#b3412f', '#a8362a', '#e8dcc0', '#f1e6c8', '#d9c27a', '#c9d3d6', '#9c5a3c'],
  apartments: ['#d8c9a8', '#c4a27a', '#b8735a', '#e3d8c2', '#cfc6b6', '#a9533f', '#e0cf9a'],
  commercial: ['#c9ccd0', '#aeb6bd', '#d6d2c8', '#8f9aa3', '#b9a48a'],
  industrial: ['#9aa0a4', '#b0aca2', '#7f8a8f', '#a39b8b'],
  church: ['#f2efe8', '#e9e4da'],
  default: ['#cbc3b2', '#d7d0c0', '#bcae96', '#c4c9cc', '#b06a50'],
};
function paletteFor(kind, h) {
  if (['house', 'detached', 'cabin', 'semidetached_house', 'terrace'].includes(kind)) return PALETTES.house;
  if (['apartments', 'residential', 'dormitory'].includes(kind)) return PALETTES.apartments;
  if (['commercial', 'retail', 'office', 'university', 'hospital', 'school', 'public', 'civic', 'hotel'].includes(kind)) return PALETTES.commercial;
  if (['industrial', 'warehouse', 'garage', 'garages', 'shed', 'service', 'roof'].includes(kind)) return PALETTES.industrial;
  if (['church', 'cathedral', 'chapel'].includes(kind)) return PALETTES.church;
  return h < 8 ? PALETTES.house : PALETTES.default;
}

function windowTexture(renderer) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 128, 128);
  g.fillStyle = '#5b6773';
  g.fillRect(34, 30, 60, 62);
  g.fillStyle = '#7d8c99';
  g.fillRect(38, 34, 52, 26);
  g.fillStyle = '#e8e8e8';
  g.fillRect(62, 30, 4, 62);
  g.fillStyle = '#d4d4d4';
  g.fillRect(30, 92, 68, 5);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return t;
}

function buildBuildings(list, renderer) {
  const wallPos = [], wallNor = [], wallUv = [], wallCol = [];
  const roofPos = [], roofCol = [];
  const colliders = [];
  const col = new THREE.Color();

  list.forEach((b, idx) => {
    let ring = stripClosed(b.r);
    if (ring.length < 3) return;
    if (signedArea(ring) > 0) ring = ring.slice().reverse();
    const top = Math.max(2.5, b.h);
    const base = Math.min(b.m || 0, top - 1);
    const pal = paletteFor(b.k, top);
    col.set(pal[Math.floor(hash(idx) * pal.length)]).convertSRGBToLinear();
    const shade = 0.9 + hash(idx + 7) * 0.2;
    const cr = col.r * shade, cg = col.g * shade, cb = col.b * shade;

    // Väggar
    let u = 0;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], c2 = ring[(i + 1) % ring.length];
      const dx = c2[0] - a[0], dz = c2[1] - a[1];
      const len = Math.hypot(dx, dz);
      if (len < 0.01) continue;
      const nx = -dz / len, nz = dx / len;
      const u0 = u / 3.6, u1 = (u + len) / 3.6;
      const v0 = base / 3.2, v1 = top / 3.2;
      const quad = [
        [a[0], base, a[1], u0, v0], [c2[0], base, c2[1], u1, v0], [c2[0], top, c2[1], u1, v1],
        [a[0], base, a[1], u0, v0], [c2[0], top, c2[1], u1, v1], [a[0], top, a[1], u0, v1],
      ];
      for (const q of quad) {
        wallPos.push(q[0], q[1], q[2]);
        wallNor.push(nx, 0, nz);
        wallUv.push(q[3], q[4]);
        wallCol.push(cr, cg, cb);
      }
      u += len;
    }

    // Tak
    const contour = ring.map((p) => new THREE.Vector2(p[0], p[1]));
    const tris = THREE.ShapeUtils.triangulateShape(contour, []);
    const rs = 0.45 + hash(idx + 13) * 0.25;
    const rr = top < 8 && hash(idx + 3) > 0.5 ? 0.35 : rs, rg = rs * 0.95, rb = rs * 0.92;
    for (const t of tris) {
      let [p, q, r] = t.map((i) => ring[i]);
      const cy = (q[1] - p[1]) * (r[0] - p[0]) - (q[0] - p[0]) * (r[1] - p[1]);
      if (cy < 0) [q, r] = [r, q];
      for (const v of [p, q, r]) { roofPos.push(v[0], top, v[1]); roofCol.push(rr * rr, rg * rg, rb * rb); }
    }

    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    for (const p of ring) { minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]); minZ = Math.min(minZ, p[1]); maxZ = Math.max(maxZ, p[1]); }
    colliders.push({ ring, base, top, minX, maxX, minZ, maxZ });
  });

  const wallGeo = new THREE.BufferGeometry();
  wallGeo.setAttribute('position', new THREE.Float32BufferAttribute(wallPos, 3));
  wallGeo.setAttribute('normal', new THREE.Float32BufferAttribute(wallNor, 3));
  wallGeo.setAttribute('uv', new THREE.Float32BufferAttribute(wallUv, 2));
  wallGeo.setAttribute('color', new THREE.Float32BufferAttribute(wallCol, 3));
  const walls = new THREE.Mesh(wallGeo, new THREE.MeshLambertMaterial({ vertexColors: true, map: windowTexture(renderer) }));

  const roofGeo = new THREE.BufferGeometry();
  roofGeo.setAttribute('position', new THREE.Float32BufferAttribute(roofPos, 3));
  roofGeo.setAttribute('color', new THREE.Float32BufferAttribute(roofCol, 3));
  roofGeo.computeVertexNormals();
  const roofs = new THREE.Mesh(roofGeo, new THREE.MeshLambertMaterial({ vertexColors: true }));

  return { meshes: [walls, roofs], colliders };
}

// Platta polygoner (vatten, grönytor)
function buildFlat(polys, y, colorOf) {
  const pos = [], colr = [];
  const c = new THREE.Color();
  polys.forEach((p, i) => {
    const ring = stripClosed(p.r);
    if (ring.length < 3) return;
    const holes = (p.holes || []).map(stripClosed).filter((h) => h.length >= 3);
    const all = ring.concat(...holes);
    let tris;
    try {
      tris = THREE.ShapeUtils.triangulateShape(
        ring.map((v) => new THREE.Vector2(v[0], v[1])),
        holes.map((h) => h.map((v) => new THREE.Vector2(v[0], v[1]))),
      );
    } catch { return; }
    c.set(colorOf(p, i)).convertSRGBToLinear();
    for (const t of tris) {
      let [a, b, d] = t.map((k) => all[k]);
      const cy = (b[1] - a[1]) * (d[0] - a[0]) - (b[0] - a[0]) * (d[1] - a[1]);
      if (cy < 0) [b, d] = [d, b];
      for (const v of [a, b, d]) { pos.push(v[0], y, v[1]); colr.push(c.r, c.g, c.b); }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3));
  g.computeVertexNormals();
  return g;
}

// Band längs en linje (vägar, räls). heightAt(t) ger y längs linjen (0..1).
function pushRibbon(out, pts, width, heightAt, color, sides = 0) {
  const n = pts.length;
  if (n < 2) return;
  let total = 0;
  const acc = [0];
  for (let i = 1; i < n; i++) { total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); acc.push(total); }
  if (total < 0.5) return;
  const L = [], R = [], H = [];
  const hw = width / 2;
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    let dx = b[0] - a[0], dz = b[1] - a[1];
    const len = Math.hypot(dx, dz) || 1;
    dx /= len; dz /= len;
    let nx = -dz, nz = dx;
    // Gering-skarvar: förläng i skarpa svängar men begränsa.
    if (i > 0 && i < n - 1) {
      const d1x = p[0] - a[0], d1z = p[1] - a[1], l1 = Math.hypot(d1x, d1z) || 1;
      const m = Math.max(0.5, (-d1z / l1) * nx + (d1x / l1) * nz);
      nx /= m; nz /= m;
    }
    L.push([p[0] + nx * hw, p[1] + nz * hw]);
    R.push([p[0] - nx * hw, p[1] - nz * hw]);
    H.push(heightAt(acc[i] / total));
  }
  const { pos, nor, col } = out;
  const push = (x, y, z, nx2, ny, nz2) => { pos.push(x, y, z); nor.push(nx2, ny, nz2); col.push(color.r, color.g, color.b); };
  for (let i = 0; i < n - 1; i++) {
    const l0 = L[i], l1 = L[i + 1], r0 = R[i], r1 = R[i + 1], h0 = H[i], h1 = H[i + 1];
    // Vänd så att normalen pekar uppåt
    const cy = (l1[1] - l0[1]) * (r0[0] - l0[0]) - (l1[0] - l0[0]) * (r0[1] - l0[1]);
    if (cy >= 0) {
      push(l0[0], h0, l0[1], 0, 1, 0); push(l1[0], h1, l1[1], 0, 1, 0); push(r0[0], h0, r0[1], 0, 1, 0);
      push(r0[0], h0, r0[1], 0, 1, 0); push(l1[0], h1, l1[1], 0, 1, 0); push(r1[0], h1, r1[1], 0, 1, 0);
    } else {
      push(l0[0], h0, l0[1], 0, 1, 0); push(r0[0], h0, r0[1], 0, 1, 0); push(l1[0], h1, l1[1], 0, 1, 0);
      push(r0[0], h0, r0[1], 0, 1, 0); push(r1[0], h1, r1[1], 0, 1, 0); push(l1[0], h1, l1[1], 0, 1, 0);
    }
    if (sides > 0) {
      // Brobaneskant ned till brons underkant (dubbelsidigt material)
      for (const [s0, s1] of [[l0, l1], [r0, r1]]) {
        push(s0[0], h0, s0[1], 0, 0, 1); push(s1[0], h1, s1[1], 0, 0, 1); push(s1[0], h1 - sides, s1[1], 0, 0, 1);
        push(s0[0], h0, s0[1], 0, 0, 1); push(s1[0], h1 - sides, s1[1], 0, 0, 1); push(s0[0], h0 - sides, s0[1], 0, 0, 1);
      }
    }
  }
}

function buildLines(data) {
  const ground = { pos: [], nor: [], col: [] };
  const bridge = { pos: [], nor: [], col: [] };
  const asphalt = new THREE.Color('#4a4d52').convertSRGBToLinear();
  const minor = new THREE.Color('#6a6c70').convertSRGBToLinear();
  const path = new THREE.Color('#b8ab94').convertSRGBToLinear();
  const rail = new THREE.Color('#5a4a40').convertSRGBToLinear();
  const pillars = [];

  for (const r of data.roads) {
    const c = r.w >= 8 ? asphalt : r.w >= 4 ? minor : path;
    if (r.b) {
      const peak = r.w >= 6 ? 9 : 6;
      pushRibbon(bridge, r.p, r.w + 1, (t) => Y.road + peak * Math.sin(Math.PI * t) ** 0.6, c, 1.2);
      pillarsAlong(r.p, peak, pillars);
    } else {
      pushRibbon(ground, r.p, r.w, () => (r.w <= 3 ? Y.path : Y.road), c);
    }
  }
  for (const r of data.rail) {
    if (r.b) { pushRibbon(bridge, r.p, 5, (t) => Y.rail + 9 * Math.sin(Math.PI * t) ** 0.6, rail, 1.5); pillarsAlong(r.p, 9, pillars); }
    else pushRibbon(ground, r.p, 3.5, () => Y.rail, rail);
  }

  const mk = (o, side) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(o.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(o.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(o.col, 3));
    return new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, side, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  };
  const meshes = [mk(ground, THREE.FrontSide), mk(bridge, THREE.DoubleSide)];

  if (pillars.length) {
    const geo = new THREE.BoxGeometry(1.4, 1, 1.4).translate(0, 0.5, 0);
    const inst = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color: '#8d8a84' }), pillars.length);
    const m = new THREE.Matrix4();
    pillars.forEach((p, i) => inst.setMatrixAt(i, m.makeScale(1, p[2], 1).setPosition(p[0], 0, p[1])));
    meshes.push(inst);
  }
  return meshes;
}

export function pillarsAlong(pts, peak, out) {
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  if (total < 40) return;
  const step = 35;
  let acc = 0, next = step;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const seg = Math.hypot(b[0] - a[0], b[1] - a[1]);
    while (acc + seg >= next && next < total - 10) {
      const t = (next - acc) / seg;
      const h = peak * Math.sin(Math.PI * (next / total)) ** 0.6 - 1.2;
      if (h > 2) out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, h]);
      next += step;
    }
    acc += seg;
  }
}

function pointInRing(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if ((a[1] > z) !== (b[1] > z) && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

function buildTrees(green) {
  const spots = [];
  const MAX = 18000;
  green.forEach((p, idx) => {
    if (p.k !== 'wood') return;
    const ring = stripClosed(p.r);
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    for (const v of ring) { minX = Math.min(minX, v[0]); maxX = Math.max(maxX, v[0]); minZ = Math.min(minZ, v[1]); maxZ = Math.max(maxZ, v[1]); }
    const area = Math.abs(signedArea(ring));
    const n = Math.min(3000, Math.floor(area / 180));
    for (let i = 0, tries = 0; i < n && tries < n * 4; tries++) {
      const x = minX + hash(idx * 9973 + tries * 2) * (maxX - minX);
      const z = minZ + hash(idx * 7919 + tries * 2 + 1) * (maxZ - minZ);
      if (pointInRing(x, z, ring)) { spots.push([x, z, hash(tries + idx * 31)]); i++; }
    }
  });
  if (spots.length > MAX) spots.length = MAX;
  if (!spots.length) return null;

  const trunk = new THREE.CylinderGeometry(0.25, 0.35, 3, 5).translate(0, 1.5, 0);
  const crown = new THREE.ConeGeometry(2.4, 9, 7).translate(0, 7, 0);
  const paint = (g, hex) => {
    const c = new THREE.Color(hex).convertSRGBToLinear();
    const a = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < a.length; i += 3) { a[i] = c.r; a[i + 1] = c.g; a[i + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    return g;
  };
  paint(trunk, '#5b4331'); paint(crown, '#ffffff');
  const geo = mergeSimple([trunk, crown]);
  const mesh = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }), spots.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const c = new THREE.Color();
  const greens = ['#2f5a33', '#3b6a3a', '#294d2e', '#4a7240', '#355f3b'];
  spots.forEach(([x, z, r], i) => {
    const k = 0.7 + r * 0.7;
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r * 6.28);
    m.compose(p.set(x, 0, z), q, s.set(k, k * (0.85 + r * 0.4), k));
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, c.set(greens[Math.floor(r * 997) % greens.length]));
  });
  return mesh;
}

function mergeSimple(geos) {
  const out = new THREE.BufferGeometry();
  const parts = geos.map((g) => g.toNonIndexed());
  for (const name of ['position', 'normal', 'color']) {
    const arrs = parts.map((g) => g.attributes[name].array);
    const total = arrs.reduce((s, a) => s + a.length, 0);
    const merged = new Float32Array(total);
    let o = 0;
    for (const a of arrs) { merged.set(a, o); o += a.length; }
    out.setAttribute(name, new THREE.BufferAttribute(merged, 3));
  }
  return out;
}

// Rutnät för snabb kollisionsuppslagning mot byggnader.
class BuildingGrid {
  constructor(colliders, cell = 40) {
    this.cell = cell;
    this.map = new Map();
    colliders.forEach((c) => {
      for (let gx = Math.floor(c.minX / cell); gx <= Math.floor(c.maxX / cell); gx++)
        for (let gz = Math.floor(c.minZ / cell); gz <= Math.floor(c.maxZ / cell); gz++) {
          const k = gx * 100003 + gz;
          if (!this.map.has(k)) this.map.set(k, []);
          this.map.get(k).push(c);
        }
    });
  }
  // Returnerar byggnaden punkten (x,y,z) ligger i (med radie r), eller null.
  hit(x, y, z, r = 0.4) {
    const k = Math.floor(x / this.cell) * 100003 + Math.floor(z / this.cell);
    const list = this.map.get(k);
    if (!list) return null;
    for (const c of list) {
      if (x < c.minX - r || x > c.maxX + r || z < c.minZ - r || z > c.maxZ + r) continue;
      if (y < c.base - r || y > c.top + r) continue;
      if (pointInRing(x, z, c.ring)) return c;
    }
    return null;
  }
}

export async function loadCity(renderer, url) {
  const res = await fetch(url);
  const data = await res.json();
  const group = new THREE.Group();

  const b = data.bounds;
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(20000, 20000).rotateX(-Math.PI / 2),
    new THREE.MeshLambertMaterial({ color: '#6d7a5a' }),
  );
  group.add(ground);
  // Lite ljusare "stadsyta" inom datans område
  const urban = new THREE.Mesh(
    new THREE.PlaneGeometry(b.x1 - b.x0, b.z1 - b.z0).rotateX(-Math.PI / 2).translate((b.x0 + b.x1) / 2, 0.01, (b.z0 + b.z1) / 2),
    new THREE.MeshLambertMaterial({ color: '#8a8b7d', polygonOffset: true, polygonOffsetFactor: -1 }),
  );
  group.add(urban);

  const greenGeo = buildFlat(data.green, Y.green, (p, i) => (p.k === 'wood' ? '#3f5e37' : ['#6f9a4f', '#79a457', '#668f4a'][i % 3]));
  group.add(new THREE.Mesh(greenGeo, new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -1.5, polygonOffsetUnits: -1 })));

  const waterGeo = buildFlat(data.water, Y.water, () => '#ffffff');
  const water = new THREE.Mesh(waterGeo, new THREE.MeshPhongMaterial({
    color: '#3b6f8f', specular: '#9fc4dd', shininess: 60, polygonOffset: true, polygonOffsetFactor: -1.8, polygonOffsetUnits: -1,
  }));
  group.add(water);

  for (const m of buildLines(data)) group.add(m);

  const { meshes, colliders } = buildBuildings(data.buildings, renderer);
  for (const m of meshes) group.add(m);

  const trees = buildTrees(data.green);
  if (trees) group.add(trees);

  return { group, grid: new BuildingGrid(colliders), bounds: b, stats: { buildings: colliders.length } };
}
