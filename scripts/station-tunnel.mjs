// Stationstunneln vid Umeå C: läser golv, ramper och trappor ur Lantmäteriets markhöjdmodell (cachad) och lägger
// data.dig i data/umea.json. Rättar också markrutnätet runt tunneln (schakten hade dragit ned gatan), tar bort
// "träd" som egentligen är tak och stolpar, ersätter de tre enkla tunnelmynningarna och lägger till stationshallen.
// Konturerna finns i src/dig.js. Kan köras flera gånger.
import { readFile, writeFile } from 'node:fs/promises';
import sharp from 'sharp';
import { loadDTM } from './lm-dtm.mjs';
import * as D from '../src/dig.js';
import { setTerrain, surfaceAt } from '../src/terrain.js';

const FD = new URL('../data/umea.json', import.meta.url), data = JSON.parse(await readFile(FD, 'utf8')), T = data.terrain, b = data.bounds;
const dtm = await loadDTM({ ORIGIN: data.origin, LIM: b, cacheDir: new URL('./.cache/lm/', import.meta.url) });
if (!dtm) throw new Error('Markhöjdmodellen saknas i cachen');
const at = (x, z) => { const u = (x - dtm.x0) / dtm.res, v = (z - dtm.z0) / dtm.res, i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j, q = (a, c) => dtm.d[c * dtm.w + a] - T.level; return (q(i, j) * (1 - f) + q(i + 1, j) * f) * (1 - g) + (q(i, j + 1) * (1 - f) + q(i + 1, j + 1) * f) * g; };

// Markytan: noder i och intill schakten får nivån på gatan runt omkring
for (let z = -540; z <= -400; z += 20) for (let x = 100; x <= 240; x += 20) {
  const h = at(x, z), y = z <= -440 ? (h > 11.2 && h < 12.2 ? h : 11.7) : x === 140 ? (z === -420 ? 11.2 : 10.7) : h;
  T.h[Math.round((z - T.z0) / T.step) * T.nx + Math.round((x - T.x0) / T.step)] = Math.round(y * 10);
}
setTerrain(T);

// Golvet, 1 m-rutor. Nära en lodrät vägg är laserdatan utsmetad: ta nivån 3 m in från väggen i stället.
const segs = (l) => l.slice(1).map((q, i) => [l[i], q]);
const hard = [D.GLASS, D.MOUTH_S, D.NORTH_IN, D.NORTH_SW, D.NORTH_NE].flatMap(segs), soft = [...segs([[151.5, -442], [151, -436], [154, -428], [158, -420], [162, -412], [160, -404], [152, -396.5], [144.5, -394]]), ...segs([[249.5, -471.5], [244.5, -465]]), ...segs([[153, -531], [159, -540.5]])];
const near = (x, z, list) => { let best = { d: 1e9 }; for (const [p, q] of list) { const dx = q[0] - p[0], dz = q[1] - p[1], t = Math.max(0, Math.min(1, ((x - p[0]) * dx + (z - p[1]) * dz) / (dx * dx + dz * dz))), X = p[0] + dx * t, Z = p[1] + dz * t, d = Math.hypot(X - x, Z - z); if (d < best.d) best = { d, X, Z }; } return best; };
const x0 = D.BOX.x0, z0 = D.BOX.z0, nx = D.BOX.x1 - x0 + 1, nz = D.BOX.z1 - z0 + 1, h = [], bad = new Set();
for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
  const x = x0 + i, z = z0 + j, open = D.inPoly(x, z, D.OPEN_S) || D.inPoly(x, z, D.OPEN_N), S = surfaceAt(x, z), w = near(x, z, hard), s = near(x, z, soft);
  let y = at(x, z);
  if (w.d <= 0.01) bad.add(h.length); else if (w.d < 3) { const k = (open ? 3 : -3) / w.d, px = w.X + (x - w.X) * k, pz = w.Z + (z - w.Z) * k; if (D.inPoly(px, pz, D.OPEN_S) || D.inPoly(px, pz, D.OPEN_N)) y = at(px, pz); else if (!D.inPoly(x, z, D.TUNNEL) && s.d > 4) bad.add(h.length); }
  y = Math.min(y, S);
  if (s.d < 4) y = open ? S + (y - S) * (s.d / 4) : s.d < w.d ? S - 0.05 : y;
  if (D.inPoly(x, z, D.TUNNEL)) y = Math.min(y, D.FLOOR);
  h.push(Math.round(y * 100));
}
// Punkter utan säker nivå: medel av säkra grannar, utifrån och in
for (let it = 0; it < 12 && bad.size; it++) { const done = []; for (const k of bad) { let m = 0, n = 0; for (const d of [1, -1, nx, -nx, nx + 1, nx - 1, -nx + 1, -nx - 1]) if (h[k + d] != null && !bad.has(k + d) && h[k + d] < 1135) { m += h[k + d]; n++; } if (n > 1) done.push([k, Math.round(m / n)]); } for (const [k, v] of done) { h[k] = v; bad.delete(k); } }
// Kvarvarande spikar kapas mot medianen av grannarna i det öppna schaktet
for (let it = 0; it < 2; it++) { const o = h.slice(); for (let j = 1; j < nz - 1; j++) for (let i = 1; i < nx - 1; i++) { const k = j * nx + i, x = x0 + i, z = z0 + j; if (near(x, z, hard).d > 3.5 || near(x, z, soft).d < 4) continue; const q = []; for (const a of [-2, -1, 0, 1, 2]) for (const b2 of [-2, -1, 0, 1, 2]) { const I = i + a, J = j + b2; if (I >= 0 && J >= 0 && I < nx && J < nz && (D.inPoly(x0 + I, z0 + J, D.OPEN_S) || D.inPoly(x0 + I, z0 + J, D.OPEN_N))) q.push(o[J * nx + I]); } if (q.length > 3) { const m = q.sort((p, r) => p - r)[q.length >> 1]; if (Math.abs(o[k] - m) > 35) h[k] = m; } } }
// Hagarampen är plan tvärs över: nivån tas längs mittlinjen
const RAMP = segs([[174, -520], [186, -514], [207.5, -498], [228, -483.5], [247, -468]]);
for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const x = x0 + i, z = z0 + j; if (z > -460 || (!D.inPoly(x, z, D.OPEN_N) && near(x, z, [...segs(D.NORTH_SW), ...segs(D.NORTH_NE)]).d > 3)) continue; const c = near(x, z, RAMP), e = near(x, z, [[[249.5, -471.5], [244.5, -465]]]).d, S = surfaceAt(x, z), y = Math.min(S, at(c.X, c.Z)); h[j * nx + i] = Math.round((e < 8 ? S + (y - S) * (e / 8) : y) * 100); }
// Gångar som följer med i markbilden ritas inte en gång till
for (const r of data.roads) { const c = r.p.filter((p) => D.inPoly(p[0], p[1], D.OPEN_S) || D.inPoly(p[0], p[1], D.OPEN_N) || D.inPoly(p[0], p[1], D.SIDE)).length; delete r.hid; if (c * 2 >= r.p.length && /footway|steps|cycleway/.test(r.k)) r.hid = 1; }
data.dig = { x0, z0, step: 1, nx, nz, h, top: D.STAIRS.map((s) => Math.round(surfaceAt(...s.b) * 100)) };

// Träd, bilar och mynningar som ligger i vägen. Vid stationen finns inga träd: laserpunkterna var tak och ledningar.
const AREA = [[135, -500], [150, -513], [160, -526], [174, -516], [222, -482], [203, -452], [178, -452], [150, -480]], HALL = [[137.5, -494.5], [145, -504.5], [159, -496], [154, -486.5]];
const gone = (x, z) => [D.OPEN_N, D.TUNNEL, D.SIDE, AREA].some((r) => D.inPoly(x, z, r));
const keep = (flat, n, f) => { const o = []; for (let i = 0; i < flat.length; i += n) if (f(flat.slice(i, i + n))) o.push(...flat.slice(i, i + n)); return o; };
data.trees = keep(data.trees, 4, (t) => !gone(t[0], t[1]) && !(D.inPoly(t[0], t[1], D.OPEN_S)));
data.cars = keep(data.cars, 4, (t) => !gone(t[0], t[1]) && !D.inPoly(t[0], t[1], D.OPEN_S));
for (const [x, z] of [[140.5, -435], [144, -437.5], [147, -430], [150.5, -426], [142, -412], [147, -410], [151, -421]]) data.trees.push(x, z, 5, 75); // unga träd på terrasserna, ur ortofotot
data.portals = data.portals.filter((p) => ![[167.8, -518.3], [124.2, -455.6], [153.1, -492.1]].some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 2));
const lev = data.art.find((a) => a.n === 'Lev!'); if (lev) { lev.x = 118.6; lev.z = -443; }

// Stationshallen från 2012: glasad, taket stiger från väster mot spåren (höjder ur laserdata). Läggs sist: husens ordning används som nyckel.
data.buildings = data.buildings.filter((q) => q.k0 !== 'stationshall');
{ const [o, , c, d] = HALL, mx = (c[0] + d[0]) / 2 - (HALL[0][0] + HALL[1][0]) / 2, mz = (c[1] + d[1]) / 2 - (HALL[0][1] + HALL[1][1]) / 2, L = Math.hypot(mx, mz), k = 4.7 / L, A = (mx / L) * k, B = (mz / L) * k;
  data.buildings.push({ r: HALL, b: 0, e: 4.8, t: 9.6, s: 'skillion', wc: '#cfd6d6', rc: '#b9bcc0', wt: 2, fh: 3.6, g: 11.7, km: 1, k0: 'stationshall', n: 'Umeå C, stationshallen', rp: [{ c: HALL.flat(), q: [[+A.toFixed(4), +B.toFixed(4), 4.8]] }] }); void o; }
await writeFile(FD, JSON.stringify(data));

// Markbilden för ramperna, 8 px/m
{ const m = data.ortho2, tw = m.sx / m.nx, th = m.sz / m.nz, k = 8, W = (D.BOX.x1 - x0) * k, H = (D.BOX.z1 - z0) * k, out = Buffer.alloc(W * H * 3), cache = new Map();
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let X = x0 + x / k, Z = z0 + y / k;
    { const w = near(X, Z, segs(D.GLASS)); if (w.d < 3.2 && w.d > 0.05) { const q = 3.6 / w.d * (D.inPoly(X, Z, D.OPEN_S) ? 1 : -1); X = w.X + (X - w.X) * q; Z = w.Z + (Z - w.Z) * q; } } // glasväggen lutar in över marken i flygbilden
    const i = Math.floor((X - m.x0) / tw), j = Math.floor((Z - m.z0) / th), key = i + '_' + j;
    if (!cache.has(key)) cache.set(key, await sharp(new URL(`../data/ortho/t_${key}.webp`, import.meta.url).pathname.slice(1)).removeAlpha().raw().toBuffer({ resolveWithObject: true }));
    const im = cache.get(key), w = im.info.width, u = Math.min(w - 1.001, ((X - m.x0) / tw - i) * w), v = Math.min(im.info.height - 1.001, ((Z - m.z0) / th - j) * im.info.height), a = Math.floor(u), c = Math.floor(v), f = u - a, g = v - c;
    for (let q = 0; q < 3; q++) { const p = (n, o) => im.data[((c + o) * w + a + n) * 3 + q]; out[(y * W + x) * 3 + q] = (p(0, 0) * (1 - f) + p(1, 0) * f) * (1 - g) + (p(0, 1) * (1 - f) + p(1, 1) * f) * g; }
  }
  await sharp(out, { raw: { width: W, height: H, channels: 3 } }).webp({ quality: 82 }).toFile(new URL('../data/ortho/station.webp', import.meta.url).pathname.slice(1)); }
console.log(`Stationstunneln: ${nx}×${nz} m, krön ${data.dig.top.map((v) => v / 100).join(', ')} m`);
