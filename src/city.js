import * as THREE from 'three';
import { buildBuildings, BuildingGrid } from './buildings.js';
import { buildTrees } from './trees.js';
import { buildLamps, buildCars, buildCabs, buildMills } from './props.js';
import { buildBoats } from './boats.js';
import { buildArt } from './art.js';
import { setTerrain, groundAt, terrainGeometry, hasTerrain, groundUv } from './terrain.js';

// Markskikten (mark, gräs, vatten, vägar …) ligger bara centimeter ovanför
// varandra. Djupbufferten kan inte skilja dem på avstånd (z-fighting = flimmer),
// så de ritas utan djupskrivning i fast ordning, som en målare: senare skikt
// hamnar alltid överst. Hus, träd och broar ritas efteråt med vanligt djup.
const LAYER = { ground: -9, urban: -8, green: -7, paved: -6, water: -5, rail: -4, road: -3, marking: -2 };
// Terrängen själv skriver djup (så att kullar skymmer det som ligger bakom),
// skikten ovanpå den skriver inte djup men dras fram med polygonOffset.
function flatMat(mat, order, mesh) {
  mat.depthWrite = false;
  mat.polygonOffset = true;
  mat.polygonOffsetFactor = -2;
  mat.polygonOffsetUnits = -8;
  mesh.renderOrder = order;
  return mesh;
}
const gy = (x, z) => Math.max(0, groundAt(x, z));
// Tät ut en linje så att den kan följa terrängen
function densify(pts, step) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step);
    for (let k = 1; k <= n; k++) out.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
  }
  return out;
}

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

// Platta polygoner (vatten, grönytor)
function buildFlat(polys, y, colorOf, drape = true) {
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
    const fixed = p.y != null || !drape;
    const hy = (v) => (p.y != null ? p.y + y : !drape ? y : gy(v[0], v[1]) + y);
    const emit = (a, b, d, depth) => {
      const l = Math.max(Math.hypot(b[0] - a[0], b[1] - a[1]), Math.hypot(d[0] - b[0], d[1] - b[1]), Math.hypot(a[0] - d[0], a[1] - d[1]));
      if (!fixed && l > 12 && depth < 6) {
        const m = (u, v) => [(u[0] + v[0]) / 2, (u[1] + v[1]) / 2];
        const ab = m(a, b), bd = m(b, d), da = m(d, a);
        emit(a, ab, da, depth + 1); emit(ab, b, bd, depth + 1); emit(da, bd, d, depth + 1); emit(ab, bd, da, depth + 1);
        return;
      }
      for (const v of [a, b, d]) { pos.push(v[0], hy(v), v[1]); colr.push(c.r, c.g, c.b); }
    };
    for (const t of tris) {
      let [a, b, d] = t.map((k) => all[k]);
      const cy = (b[1] - a[1]) * (d[0] - a[0]) - (b[0] - a[0]) * (d[1] - a[1]);
      if (cy < 0) [b, d] = [d, b];
      emit(a, b, d, 0);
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
    H.push(heightAt(acc[i] / total, p));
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
  const railG = { pos: [], nor: [], col: [] };
  const marks = { pos: [], nor: [], col: [] };
  const bridge = { pos: [], nor: [], col: [] };
  const asphalt = new THREE.Color('#4a4d52').convertSRGBToLinear();
  const minor = new THREE.Color('#5e6064').convertSRGBToLinear();
  const path = new THREE.Color('#b8ab94').convertSRGBToLinear();
  const stone = new THREE.Color('#b3aca0').convertSRGBToLinear();
  const rail = new THREE.Color('#5a4a40').convertSRGBToLinear();
  const white = new THREE.Color('#e8e8e2').convertSRGBToLinear();
  const pillars = [];

  // Ordning inom meshen = ritordning: gångvägar först, stora vägar sist (överst)
  const rank = (r) => (r.k === 'pedestrian' ? 1 : r.w <= 3 ? 0 : r.w < 8 ? 2 : 3);
  const roads = data.roads.slice().sort((a, b) => rank(a) - rank(b));
  const drape = (lift) => (t, p) => gy(p[0], p[1]) + lift;
  for (const r of roads) {
    const c = r.k === 'pedestrian' ? stone : r.w >= 8 ? asphalt : r.w >= 4 ? minor : path;
    if (r.b) {
      const hAt = bridgeHeight(r.p, r.w >= 6 ? 9 : 6);
      pushRibbon(bridge, densify(r.p, 8), r.w + 1, (t) => hAt(t), c, 1.2);
      pillarsAlong(r.p, hAt, pillars);
    } else {
      const pts = densify(r.p, 10);
      pushRibbon(ground, pts, r.w, drape(r.w <= 3 ? Y.path : Y.road), c);
      if (r.w >= 8 && r.k !== 'pedestrian') dashed(marks, pts, white);
    }
  }
  for (const r of data.rail) {
    if (r.b) { const hAt = bridgeHeight(r.p, 9); pushRibbon(bridge, densify(r.p, 8), 5, (t) => hAt(t), rail, 1.5); pillarsAlong(r.p, hAt, pillars); }
    else pushRibbon(railG, densify(r.p, 10), 3.5, drape(Y.rail), rail);
  }

  const mk = (o, side) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(o.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(o.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(o.col, 3));
    return new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, side }));
  };
  const flat = (o, order) => { const m = mk(o, THREE.FrontSide); return flatMat(m.material, order, m); };
  const meshes = [flat(railG, LAYER.rail), flat(ground, LAYER.road), flat(marks, LAYER.marking), mk(bridge, THREE.DoubleSide)];

  if (pillars.length) {
    const geo = new THREE.BoxGeometry(1.4, 1, 1.4).translate(0, 0.5, 0);
    const inst = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color: '#8d8a84' }), pillars.length);
    const m = new THREE.Matrix4();
    pillars.forEach((p, i) => inst.setMatrixAt(i, m.makeScale(1, p[2], 1).setPosition(p[0], p[3] || 0, p[1])));
    meshes.push(inst);
  }
  return meshes;
}

// Streckad mittlinje: 3 m streck, 6 m mellanrum
function dashed(out, pts, color) {
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 0.1) continue;
    const dx = (b[0] - a[0]) / L, dz = (b[1] - a[1]) / L;
    for (let s = Math.ceil(acc / 9) * 9 - acc; s < L; s += 9) {
      const e = Math.min(L, s + 3);
      pushRibbon(out, [[a[0] + dx * s, a[1] + dz * s], [a[0] + dx * e, a[1] + dz * e]], 0.18, (t, p) => gy(p[0], p[1]) + Y.road, color);
    }
    acc += L;
  }
}

// Brohöjd längs bron (t = 0..1): rak linje mellan landfästena plus en båge.
// Broar över älven når minst 8 m över vattnet, andra (över gator) får en båge.
export function bridgeHeight(pts, peak) {
  const n = pts.length, a = pts[0], b = pts[n - 1];
  const g0 = gy(a[0], a[1]), g1 = gy(b[0], b[1]);
  const mid = pts[n >> 1];
  const overWater = groundAt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2) < 0 || groundAt(mid[0], mid[1]) < 0;
  const bump = overWater ? Math.max(1, peak - Math.min(g0, g1)) : peak * 0.6;
  return (t) => Y.road + g0 + (g1 - g0) * t + bump * Math.sin(Math.PI * t) ** 0.6;
}

export function pillarsAlong(pts, hAt, out) {
  if (typeof hAt === 'number') { const pk = hAt; hAt = (t) => pk * Math.sin(Math.PI * t) ** 0.6; }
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
      const x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t, g = gy(x, z);
      const h = hAt(next / total) - 1.2 - g;
      if (h > 2) out.push([x, z, h, g]);
      next += step;
    }
    acc += seg;
  }
}

export async function loadCity(renderer, url, version = '') {
  const res = await fetch(url + version);
  const data = await res.json();
  // Satellitbild som mark (Sentinel-2 cloudless 2016, EOX, CC BY 4.0)
  let groundTex = null;
  if (data.ortho) {
    groundTex = await new THREE.TextureLoader().loadAsync(new URL('ground.jpg', url).href + version).catch(() => null);
    if (groundTex) {
      groundTex.colorSpace = THREE.SRGBColorSpace;
      groundTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
      groundTex.wrapS = groundTex.wrapT = THREE.ClampToEdgeWrapping;
    }
  }
  const group = new THREE.Group();

  const b = data.bounds;
  setTerrain(data.terrain);
  if (hasTerrain()) {
    // Stadsmark i datans område, omgiven av en sluttande kant ut mot horisonten
    const t = terrainGeometry();
    const groundMat = groundTex ? new THREE.MeshLambertMaterial({ map: groundTex, color: new THREE.Color(1.18, 1.16, 1.1) }) : new THREE.MeshLambertMaterial({ color: '#8a8b7d' });
    const terrain = new THREE.Mesh(t, groundMat);
    terrain.renderOrder = LAYER.ground;
    group.add(terrain);
    group.add(apron(data.terrain, groundTex));
  } else {
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(20000, 20000).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: '#6d7a5a' }));
    ground.renderOrder = LAYER.ground;
    group.add(ground);
  }

  // Med satellitbild syns gräs och skog redan i marken; då ritas bara idrottsplaner
  const greenPolys = groundTex ? data.green.filter((p) => p.p) : data.green;
  const greenGeo = buildFlat(greenPolys, 0.08, (p, i) => (p.k === 'wood' ? '#3f5e37' : p.p ? '#5f9e4a' : ['#6f9a4f', '#79a457', '#668f4a'][i % 3]));
  const green = new THREE.Mesh(greenGeo, new THREE.MeshLambertMaterial({ vertexColors: true }));
  group.add(flatMat(green.material, LAYER.green, green));

  // Torg (stenbeläggning) och parkeringar (asfalt med ljusare ton)
  const paved = (data.paved || []).slice().sort((p, q) => (p.k === 'sq') - (q.k === 'sq'));
  const pavedMesh = new THREE.Mesh(buildFlat(paved, 0.1, (p) => (p.k === 'sq' ? '#bdb5a7' : '#6c6e72')), new THREE.MeshLambertMaterial({ vertexColors: true }));
  group.add(flatMat(pavedMesh.material, LAYER.paved, pavedMesh));

  const waterGeo = buildFlat(data.water, Y.water, () => '#ffffff', false);
  const water = new THREE.Mesh(waterGeo, new THREE.MeshPhongMaterial({ color: '#3b6f8f', specular: '#9fc4dd', shininess: 60 }));
  group.add(flatMat(water.material, LAYER.water, water));

  for (const m of buildLines(data)) group.add(m);

  // Hus, träd, lyktor och bilar byggs i rutor om TILE × TILE m. Rutor bortom
  // siktavståndet ritas inte alls (setView), och dimman döljer kanten.
  const TILE = 800, TILE_FLAT = 1600, tiles = new Map();
  const tileAt = (x, z, size = TILE) => {
    const gx = Math.floor(x / size), gz = Math.floor(z / size), k = size + ':' + gx + ',' + gz;
    let t = tiles.get(k);
    if (!t) { t = { group: new THREE.Group(), x0: gx * size, z0: gz * size, size, b: [], trees: [], lamps: [], cars: [] }; tiles.set(k, t); group.add(t.group); }
    return t;
  };
  data.buildings.forEach((b, i) => { b.__i = i; tileAt(b.r[0][0], b.r[0][1]).b.push(b); });
  const split = (flat, stride, key) => { for (let i = 0; i < flat.length; i += stride) tileAt(flat[i], flat[i + 1])[key].push(...flat.slice(i, i + stride)); };
  split(data.trees || [], 4, 'trees');
  split(data.lamps || [], 3, 'lamps');
  split(data.cars || [], 4, 'cars');
  const colliders = [];
  let tris = 0;
  const trees = { count: 0, tris: 0 }, lamps = { count: 0, tris: 0 }, cars = { count: 0, tris: 0 };
  for (const t of tiles.values()) {
    const bb = buildBuildings(t.b);
    for (const m of bb.meshes) t.group.add(m);
    colliders.push(...bb.colliders); tris += bb.tris;
    for (const [res, acc] of [[buildTrees(t.trees), trees], [buildLamps(t.lamps), lamps], [buildCars(t.cars), cars]]) {
      for (const m of res.meshes) t.group.add(m);
      acc.count += res.count; acc.tris += res.tris;
    }
    delete t.b; delete t.trees; delete t.lamps; delete t.cars;
  }
  // Stora marklager (vägar, torg, gräs) delas också upp i rutorna; terrängen själv
  // ligger kvar hel så att horisonten aldrig blir tom.
  for (const m of group.children.slice()) {
    if (!m.isMesh || m.isInstancedMesh || m.material.map) continue;
    const g0 = m.geometry, g = g0.index ? g0.toNonIndexed() : g0, P = g.attributes.position;
    if (P.count / 3 < 8000) continue;
    const byTile = new Map();
    for (let t = 0; t < P.count / 3; t++) {
      const cx = (P.getX(t * 3) + P.getX(t * 3 + 1) + P.getX(t * 3 + 2)) / 3, cz = (P.getZ(t * 3) + P.getZ(t * 3 + 1) + P.getZ(t * 3 + 2)) / 3;
      const tile = tileAt(cx, cz, TILE_FLAT);
      let list = byTile.get(tile); if (!list) byTile.set(tile, (list = [])); list.push(t);
    }
    for (const [tile, list] of byTile) {
      const ng = new THREE.BufferGeometry();
      for (const [name, attr] of Object.entries(g.attributes)) {
        const n = attr.itemSize, src = attr.array, dst = new src.constructor(list.length * 3 * n);
        list.forEach((t, k) => dst.set(src.subarray(t * 3 * n, t * 3 * n + 3 * n), k * 3 * n));
        ng.setAttribute(name, new THREE.BufferAttribute(dst, n, attr.normalized));
      }
      const part = new THREE.Mesh(ng, m.material);
      part.renderOrder = m.renderOrder;
      tile.group.add(part);
    }
    group.remove(m); g0.dispose(); if (g !== g0) g.dispose();
  }
  const setView = (pos, dist) => {
    for (const t of tiles.values()) {
      const dx = Math.max(t.x0 - pos.x, 0, pos.x - t.x0 - t.size), dz = Math.max(t.z0 - pos.z, 0, pos.z - t.z0 - t.size);
      t.group.visible = Math.hypot(dx, dz) < dist;
    }
  };

  const boats = buildBoats(data.boats || [], data.piers || []);
  for (const m of boats.meshes) group.add(m);
  const cabs = buildCabs(data.cabs), mills = buildMills(data.mills);
  for (const m of [...cabs.meshes, ...mills.meshes]) group.add(m);
  const art = buildArt(data.art || []);
  group.add(art.group);
  const update = (t) => { boats.update(t); mills.update(t); };

  return {
    group, grid: Object.assign(new BuildingGrid(colliders), { ground: gy }), bounds: b, update, setView, tiles: tiles.size, art: data.art || [],
    stats: { buildings: colliders.length, trees: trees.count, lamps: lamps.count, cars: cars.count, boats: boats.count, tris: Math.round(tris + trees.tris + lamps.tris + cars.tris + boats.tris) },
  };
}

// Mark utanför datans område: från terrängens kant ut mot horisonten
function apron(t, tex) {
  const { nx, nz, x0, z0, step, h } = t;
  const loop = [];
  for (let i = 0; i < nx; i++) loop.push([i, 0]);
  for (let j = 1; j < nz; j++) loop.push([nx - 1, j]);
  for (let i = nx - 2; i >= 0; i--) loop.push([i, nz - 1]);
  for (let j = nz - 2; j > 0; j--) loop.push([0, j]);
  const edge = loop.map(([i, j]) => Math.max(0, h[j * nx + i] / 10));
  const avg = edge.reduce((s, v) => s + v, 0) / edge.length;
  const cx = x0 + (nx - 1) * step / 2, cz = z0 + (nz - 1) * step / 2;
  const pos = [], col = [], uvs = [];
  const inner = new THREE.Color('#8a8b7d').convertSRGBToLinear(), outer = new THREE.Color('#6d7a5a').convertSRGBToLinear();
  const P = loop.map(([i, j], k) => {
    const x = x0 + i * step, z = z0 + j * step;
    return { a: [x, edge[k], z], b: [cx + (x - cx) * 4, avg * 0.6, cz + (z - cz) * 4] };
  });
  for (let k = 0; k < P.length; k++) {
    const p = P[k], q = P[(k + 1) % P.length];
    for (const [v, c, src] of [[p.a, inner, p.a], [p.b, outer, p.a], [q.a, inner, q.a], [q.a, inner, q.a], [p.b, outer, p.a], [q.b, outer, q.a]]) {
      pos.push(...v); col.push(c.r, c.g, c.b); uvs.push(...groundUv(src[0], src[2]));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.computeVertexNormals();
  // Med satellitbild: kantpixlarna dras ut mot horisonten (sömlöst)
  const m = new THREE.Mesh(g, tex ? new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide }) : new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  m.renderOrder = LAYER.ground;
  return m;
}
