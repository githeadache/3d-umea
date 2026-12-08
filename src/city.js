import * as THREE from 'three';
import { buildBuildings, BuildingGrid } from './buildings.js';
import { buildTrees } from './trees.js';
import { buildLamps, buildCars } from './props.js';
import { buildBoats } from './boats.js';

// Markskikten (mark, gräs, vatten, vägar …) ligger bara centimeter ovanför
// varandra. Djupbufferten kan inte skilja dem på avstånd (z-fighting = flimmer),
// så de ritas utan djupskrivning i fast ordning, som en målare: senare skikt
// hamnar alltid överst. Hus, träd och broar ritas efteråt med vanligt djup.
const LAYER = { ground: -9, urban: -8, green: -7, paved: -6, water: -5, rail: -4, road: -3, marking: -2 };
function flatMat(mat, order, mesh) {
  mat.depthWrite = false;
  mesh.renderOrder = order;
  return mesh;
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
  for (const r of roads) {
    const c = r.k === 'pedestrian' ? stone : r.w >= 8 ? asphalt : r.w >= 4 ? minor : path;
    if (r.b) {
      const peak = r.w >= 6 ? 9 : 6;
      pushRibbon(bridge, r.p, r.w + 1, (t) => Y.road + peak * Math.sin(Math.PI * t) ** 0.6, c, 1.2);
      pillarsAlong(r.p, peak, pillars);
    } else {
      pushRibbon(ground, r.p, r.w, () => (r.w <= 3 ? Y.path : Y.road), c);
      if (r.w >= 8 && r.k !== 'pedestrian') dashed(marks, r.p, white);
    }
  }
  for (const r of data.rail) {
    if (r.b) { pushRibbon(bridge, r.p, 5, (t) => Y.rail + 9 * Math.sin(Math.PI * t) ** 0.6, rail, 1.5); pillarsAlong(r.p, 9, pillars); }
    else pushRibbon(railG, r.p, 3.5, () => Y.rail, rail);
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
    pillars.forEach((p, i) => inst.setMatrixAt(i, m.makeScale(1, p[2], 1).setPosition(p[0], 0, p[1])));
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
      pushRibbon(out, [[a[0] + dx * s, a[1] + dz * s], [a[0] + dx * e, a[1] + dz * e]], 0.18, () => Y.road, color);
    }
    acc += L;
  }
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

export async function loadCity(renderer, url) {
  const res = await fetch(url);
  const data = await res.json();
  const group = new THREE.Group();

  const b = data.bounds;
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(20000, 20000).rotateX(-Math.PI / 2),
    new THREE.MeshLambertMaterial({ color: '#6d7a5a' }),
  );
  flatMat(ground.material, LAYER.ground, ground);
  group.add(ground);
  // Lite ljusare "stadsyta" inom datans område
  const urban = new THREE.Mesh(
    new THREE.PlaneGeometry(b.x1 - b.x0, b.z1 - b.z0).rotateX(-Math.PI / 2).translate((b.x0 + b.x1) / 2, 0.01, (b.z0 + b.z1) / 2),
    new THREE.MeshLambertMaterial({ color: '#8a8b7d' }),
  );
  group.add(flatMat(urban.material, LAYER.urban, urban));

  const greenGeo = buildFlat(data.green, Y.green, (p, i) => (p.k === 'wood' ? '#3f5e37' : p.p ? '#5f9e4a' : ['#6f9a4f', '#79a457', '#668f4a'][i % 3]));
  const green = new THREE.Mesh(greenGeo, new THREE.MeshLambertMaterial({ vertexColors: true }));
  group.add(flatMat(green.material, LAYER.green, green));

  // Torg (stenbeläggning) och parkeringar (asfalt med ljusare ton)
  const paved = (data.paved || []).slice().sort((p, q) => (p.k === 'sq') - (q.k === 'sq'));
  const pavedMesh = new THREE.Mesh(buildFlat(paved, Y.green, (p) => (p.k === 'sq' ? '#bdb5a7' : '#6c6e72')), new THREE.MeshLambertMaterial({ vertexColors: true }));
  group.add(flatMat(pavedMesh.material, LAYER.paved, pavedMesh));

  const waterGeo = buildFlat(data.water, Y.water, () => '#ffffff');
  const water = new THREE.Mesh(waterGeo, new THREE.MeshPhongMaterial({ color: '#3b6f8f', specular: '#9fc4dd', shininess: 60 }));
  group.add(flatMat(water.material, LAYER.water, water));

  for (const m of buildLines(data)) group.add(m);

  const { meshes, colliders, tris } = buildBuildings(data.buildings);
  for (const m of meshes) group.add(m);

  const trees = buildTrees(data.trees || []);
  for (const m of trees.meshes) group.add(m);

  const lamps = buildLamps(data.lamps || []);
  const cars = buildCars(data.cars || []);
  for (const m of [...lamps.meshes, ...cars.meshes]) group.add(m);

  const boats = buildBoats(data.boats || [], data.piers || []);
  for (const m of boats.meshes) group.add(m);

  return {
    group, grid: new BuildingGrid(colliders), bounds: b, update: boats.update,
    stats: { buildings: colliders.length, trees: trees.count, lamps: lamps.count, cars: cars.count, boats: boats.count, tris: Math.round(tris + trees.tris + lamps.tris + cars.tris + boats.tris) },
  };
}
