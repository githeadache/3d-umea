// Laserpunkter per byggnad ur Lantmäteriets Laserdata Skog (CC0), båda skanningarna (2020 och 2026)
// för dubbel täthet. Punkterna cachas i scripts/.cache/lm/points_v2.bin (+ .json) så att
// takanpassningen (lm-roofs.mjs) kan köras om utan nedladdning.
// Fristående: node scripts/lm-points.mjs  (läser husen ur data/umea.json)
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { auth, swerefAffine, stacSearch, llBox, pip, bboxOf, keyOf } from './lm-buildings.mjs';

const STAC_HOJD = 'https://api.lantmateriet.se/stac-hojd/v1';
const PAD = 4; // m runt huset, för markpunkter
const NEAR = 3.5; // m utanför fotavtrycket som sparas (för lm-align.mjs)
const edgeDist = (x, z, r) => { let m = Infinity; for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length], dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1))); m = Math.min(m, Math.hypot(x - a[0] - t * dx, z - a[1] - t * dz)); } return m; };

// Läser alla punkter (utom brus) inom LIM ur rutorna: cb(x, z, höjd ö.h., klass, ruta)
export async function eachPoint({ ORIGIN, LIM, feats, aff, headers }, cb) {
  const { Copc } = await import('copc');
  const cor = [[LIM.x0, LIM.z0], [LIM.x1, LIM.z0], [LIM.x0, LIM.z1], [LIM.x1, LIM.z1]].map((c) => aff.toSw(...c));
  const sw = [Math.min(...cor.map((c) => c[0])) - 20, Math.min(...cor.map((c) => c[1])) - 20, Math.max(...cor.map((c) => c[0])) + 20, Math.max(...cor.map((c) => c[1])) + 20];
  for (const f of feats) {
    const href = f.assets.data.href;
    const getter = async (a, b) => {
      const r = await fetch(href, { headers: { ...headers, Range: `bytes=${a}-${b - 1}` } });
      if (!r.ok) throw new Error(`Lantmäteriet svarade ${r.status} för laserdata`);
      return new Uint8Array(await r.arrayBuffer());
    };
    const copc = await Copc.create(getter), cube = copc.info.cube, nodes = {}, pages = [copc.info.rootHierarchyPage];
    while (pages.length) {
      const h = await Copc.loadHierarchyPage(getter, pages.pop());
      Object.assign(nodes, h.nodes);
      for (const p of Object.values(h.pages || {})) if (p) pages.push(p);
    }
    const todo = Object.entries(nodes).filter(([key, node]) => {
      if (!node?.pointCount) return false;
      const [D, X, Y] = key.split('-').map(Number), s = (cube[3] - cube[0]) / 2 ** D, x = cube[0] + X * s, y = cube[1] + Y * s;
      return !(x > sw[2] || x + s < sw[0] || y > sw[3] || y + s < sw[1]);
    });
    let n = 0;
    const work = async () => {
      for (let t; (t = todo.pop());) {
        const v = await Copc.loadPointDataView(getter, copc, t[1]);
        const X = v.getter('X'), Y = v.getter('Y'), Z = v.getter('Z'), K = v.getter('Classification');
        for (let i = 0; i < v.pointCount; i++) {
          const c = K(i); if (c === 7 || c === 18) continue;
          const [x, z] = aff.toLocal(X(i), Y(i));
          cb(x, z, Z(i), c, f); n++;
        }
      }
    };
    await Promise.all([work(), work(), work()]);
    console.log(`  ${f.id}: ${n} punkter`);
  }
}

// → Map nyckel → { p: Float32Array [x, z, höjd ö.h., skanning] } för punkter i fotavtrycket, g: markhöjd per skanning
// Punkter i husets nuvarande fotavtryck
export async function roofPoints(o) {
  const m = await nearPoints(o); if (!m) return null;
  const out = new Map();
  for (const b of o.buildings) {
    const k = keyOf(b), q = m.get(k); if (!q) continue;
    const p = []; for (let i = 0; i < q.p.length; i += 4) if (pip(q.p[i], q.p[i + 1], b.r)) p.push(q.p[i], q.p[i + 1], q.p[i + 2], q.p[i + 3]);
    out.set(k, { p: Float32Array.from(p), g: q.g });
  }
  return out;
}
// Som ovan men även punkter upp till 3,5 m utanför
export async function nearPoints({ ORIGIN, LIM, buildings, cacheDir }) {
  await mkdir(cacheDir, { recursive: true });
  const fBin = new URL('points_v2.bin', cacheDir), fIdx = new URL('points_v2.json', cacheDir);
  try {
    const idx = JSON.parse(await readFile(fIdx, 'utf8')), buf = await readFile(fBin);
    const all = new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    const m = new Map();
    for (const [k, [o, n, g]] of Object.entries(idx)) m.set(k, { p: all.subarray(o, o + n), g });
    console.log(`Laserpunkter ur cache: ${m.size} hus, ${all.length / 4} punkter`);
    return m;
  } catch { /* hämtas nedan */ }
  const headers = auth();
  if (!headers) { console.log('Laserpunkter: ingen cache och ingen inloggning'); return null; }
  const aff = swerefAffine(ORIGIN, LIM);
  const feats = await stacSearch(STAC_HOJD, { collections: ['dsm-skoglig-copc'], bbox: llBox(ORIGIN, LIM) });
  const years = [...new Set(feats.map((f) => f.properties.datetime.slice(0, 4)))].sort();
  console.log(`Laserdata: ${feats.length} rutor, skanningar ${years.join(', ')}`);
  const C = 25, grid = new Map();
  const seen = new Set(), B = [];
  for (const b of buildings) {
    const k = keyOf(b); if (seen.has(k)) continue; seen.add(k);
    const bb = bboxOf(b.r), o = { k, r: b.r, bb, pts: [], ring: years.map(() => []) };
    B.push(o);
    for (let i = Math.floor((bb.x0 - PAD) / C); i <= Math.floor((bb.x1 + PAD) / C); i++)
      for (let j = Math.floor((bb.z0 - PAD) / C); j <= Math.floor((bb.z1 + PAD) / C); j++) {
        const q = i * 100003 + j; if (!grid.has(q)) grid.set(q, []); grid.get(q).push(o);
      }
  }
  await eachPoint({ ORIGIN, LIM, feats, aff, headers }, (x, z, h, c, f) => {
    const cell = grid.get(Math.floor(x / C) * 100003 + Math.floor(z / C));
    if (!cell) return;
    const yi = years.indexOf(f.properties.datetime.slice(0, 4));
    for (const o of cell) {
      const bb = o.bb;
      if (x < bb.x0 - PAD || x > bb.x1 + PAD || z < bb.z0 - PAD || z > bb.z1 + PAD) continue;
      if (c !== 2 && (pip(x, z, o.r) || edgeDist(x, z, o.r) < NEAR)) o.pts.push(x, z, h, yi); else if (c === 2) o.ring[yi].push(h);
    }
  });
  const med = (a) => (a.length >= 3 ? a.sort((p, q) => p - q)[a.length >> 1] : null);
  const idx = {}; let o = 0;
  for (const b of B) { idx[b.k] = [o, b.pts.length, b.ring.map(med)]; o += b.pts.length; }
  const all = new Float32Array(o);
  for (const b of B) all.set(b.pts, idx[b.k][0]);
  await writeFile(fBin, Buffer.from(all.buffer)); await writeFile(fIdx, JSON.stringify(idx));
  const m = new Map();
  for (const [k, [s, n, g]] of Object.entries(idx)) m.set(k, { p: all.subarray(s, s + n), g });
  console.log(`Laserpunkter: ${m.size} hus, ${o / 4} punkter`);
  return m;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  await import('./lm-login.mjs');
  const d = JSON.parse(await readFile(new URL('../data/umea.json', import.meta.url), 'utf8'));
  await nearPoints({ ORIGIN: d.origin, LIM: d.bounds, buildings: d.buildings, cacheDir: new URL('./.cache/lm/', import.meta.url) });
}
