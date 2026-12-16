// Vilka hus är bostäder, och vilka väggar har entré respektive balkonger? Läser OSM-cachen och data/umea.json och sätter
//   b.u   1 = flerbostadshus, 2 = offentligt/kontor/handel, 3 = villa eller radhus
//   b.us  en siffra per väggsida (samma ordning som emitWalls): 1 = balkonger, 2 = entré
// Entrén hamnar på sidan närmast en väg eller gångväg, balkongerna på motsatt sida. Väggar tätt mot ett grannhus får inget.
// Läget är alltså en rimlig gissning, inte uppmätt.
import { readFile, writeFile } from 'node:fs/promises';
const FD = new URL('../data/umea.json', import.meta.url);
const data = JSON.parse(await readFile(FD, 'utf8')), raw = JSON.parse(await readFile(new URL('./.cache/osm-raw.json', import.meta.url), 'utf8')), B = data.buildings;
const { lat, lon } = data.origin, R = 6378137, D = Math.PI / 180;
const proj = (p) => [(p.lon - lon) * D * R * Math.cos(lat * D), -(p.lat - lat) * D * R];
const area = (r) => { let s = 0; for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; };
const pip = (x, z, r) => { let k = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[i], b = r[j]; if ((a[1] > z) !== (b[1] > z) && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) k = !k; } return k; };
const box = (r) => { const x = r.map((p) => p[0]), z = r.map((p) => p[1]); return [Math.min(...x), Math.min(...z), Math.max(...x), Math.max(...z)]; };
class Grid {
  constructor(s) { this.s = s; this.m = new Map(); }
  add(b, o) { for (let i = Math.floor(b[0] / this.s); i <= Math.floor(b[2] / this.s); i++) for (let j = Math.floor(b[1] / this.s); j <= Math.floor(b[3] / this.s); j++) { const k = i + ',' + j; if (!this.m.has(k)) this.m.set(k, []); this.m.get(k).push(o); } }
  at(x, z) { return this.m.get(Math.floor(x / this.s) + ',' + Math.floor(z / this.s)) || []; }
}
const ringsOf = (e) => (e.geometry ? [e.geometry] : (e.members || []).filter((m) => m.role !== 'inner' && m.geometry).map((m) => m.geometry)).map((g) => g.map(proj));

const tags = new Grid(50), houses = new Grid(50), roads = new Grid(50);
for (const e of raw.elements || raw) if (e.tags?.building) for (const r of ringsOf(e)) tags.add(box(r), { r, t: e.tags });
B.forEach((b) => { if (b.r.length > 2) houses.add(box(b.r), b); });
const WAY = new Set(['primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'living_street', 'pedestrian', 'service', 'footway', 'path', 'cycleway']);
for (const r of data.roads) if (WAY.has(r.k) && !r.b) for (let i = 0; i < r.p.length - 1; i++) { const q = box([r.p[i], r.p[i + 1]]); roads.add([q[0] - 50, q[1] - 50, q[2] + 50, q[3] + 50], [r.p[i], r.p[i + 1], ['footway', 'path', 'cycleway'].includes(r.k) ? 4 : 0]); }
const roadDist = (x, z) => { let m = 60; for (const [a, b, add] of roads.at(x, z)) { const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1))); m = Math.min(m, Math.hypot(a[0] + dx * t - x, a[1] + dz * t - z) + add); } return m; };
const free = (x, z, me) => !houses.at(x, z).some((b) => b !== me && pip(x, z, b.r));

const APART = new Set(['apartments', 'residential', 'dormitory']);
const PUBLIC = new Set(['school', 'university', 'college', 'hospital', 'office', 'retail', 'commercial', 'hotel', 'civic', 'government', 'public', 'kindergarten', 'supermarket', 'sports_hall', 'sports_centre', 'library', 'mall']);
const n = { 1: 0, 2: 0, 3: 0, balk: 0, entr: 0 };
for (const b of B) {
  delete b.u; delete b.us;
  if (b.r.length < 3 || b.wt === 0 || b.wt === 4 || b.b || b.ky || b.or || /torn\)/.test(b.n || '')) continue;
  let x = 0, z = 0; for (const p of b.r) { x += p[0] / b.r.length; z += p[1] / b.r.length; }
  const t = tags.at(x, z).find((o) => pip(x, z, o.r))?.t || {}, k = t.building, A = Math.abs(area(b.r));
  const use = t.amenity || t.office || t.tourism || t.healthcare || t.leisure;
  b.u = APART.has(k) && !use ? 1 : PUBLIC.has(k) || (use && b.wt !== 3) ? 2 : b.wt === 3 ? (A > 45 ? 3 : 0) : b.wt === 5 || b.wt === 2 || A > 400 ? 2 : 0;
  if (!b.u) { delete b.u; continue; }
  const r = area(b.r) > 0 ? b.r.slice().reverse() : b.r; // utåtnormal = (-dz, dx)
  const E = r.map((a, i) => {
    const q = r[(i + 1) % r.length], dx = q[0] - a[0], dz = q[1] - a[1], L = Math.hypot(dx, dz) || 1, nx = -dz / L, nz = dx / L, mx = (a[0] + q[0]) / 2, mz = (a[1] + q[1]) / 2;
    const clear = (d) => [0.25, 0.5, 0.75].every((s) => free(a[0] + dx * s + nx * d, a[1] + dz * s + nz * d, b) && !pip(a[0] + dx * s + nx * d, a[1] + dz * s + nz * d, b.r));
    return { i, L, nx, nz, c2: L > 2.5 && clear(1.8), c5: L > 5 && clear(1.8) && clear(5), d: roadDist(mx + nx * 3, mz + nz * 3) };
  });
  const Lm = Math.max(...E.map((e) => e.L)), min = b.u === 3 ? 3 : 6;
  // Närmast väg vinner; korta sidor och gavlar får ett påslag
  let best = null; for (const e of E) if (e.c2 && e.L >= min) { e.s = e.d + (1 - e.L / Lm) * 14; if (!best || e.s < best.s) best = e; }
  if (!best) continue;
  const us = E.map(() => 0); us[best.i] = 2; n[b.u]++; n.entr++;
  if (b.u === 1) {
    const dot = (e) => e.nx * best.nx + e.nz * best.nz;
    for (const e of E) if (e !== best && e.c2 && e.L > 12 && dot(e) > 0.9 && e.d < best.d + 12) us[e.i] = 2;
    if (b.e > 5) {
      let side = E.filter((e) => e.c5 && !us[e.i] && e.L >= 7 && dot(e) < -0.7);
      if (!side.length || b.e > 22) side = side.concat(E.filter((e) => e.c5 && !us[e.i] && e.L >= 7 && Math.abs(dot(e)) <= 0.7 && (b.e > 22 || e.L > 10)));
      for (const e of side) us[e.i] = 1;
      if (side.length) n.balk++;
    }
  }
  b.us = us.join('');
}
await writeFile(FD, JSON.stringify(data));
console.log(`Användning: ${n[1]} flerbostadshus (${n.balk} med balkonger), ${n[2]} offentliga/kontor/handel, ${n[3]} villor och radhus, ${n.entr} hus med entré`);
