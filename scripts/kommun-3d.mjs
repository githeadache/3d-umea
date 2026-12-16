// Umeå kommuns 3D-stadsmodell (CC0, ritad efter bygghandlingar t.o.m. 2019): takytor med rätt huskroppar,
// torn, kupor och takvinklar. https://opendata.umea.se/explore/dataset/3d-stadsmodell/
// Filerna är DWG i SWEREF 99 20 15 + RH 2000, med 3DFACE och 3DSOLID (binär ACIS, plana ytor).
// Varje takyta blir en del i b.rp (samma format som lm-roofs.mjs), så väggar, kollision och foton följer med.
// Modellen används bara där den stämmer minst lika bra med laserpunkterna som de anpassade taken.
// Fristående: node scripts/kommun-3d.mjs  (uppdaterar data/umea.json; därefter scripts/facades.mjs)
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { inflateRawSync } from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ShapeUtils, Vector2 } from 'three';
import { pip, bboxOf, keyOf, edgeDist } from './lm-buildings.mjs';
import { nearPoints } from './lm-points.mjs';
import { latLonToLocal } from '../src/geo.js';

// Alla områden i stan (Holmsund/Obbola ligger utanför kartan). CENTER: här byts även hus där modellen bara är lika bra
export const AREAS = [...['Centrum', 'Öst_på_stan', 'Väst_på_stan', 'Haga', 'Berghem', 'Gammlia', 'Grisbacka', 'I20_övningsområde', 'Klockarbäcken', 'Lilljans_området', 'Nydalahöjden', 'Olofsdal', 'Regementet', 'Sjukhusområdet', 'Sofiehem', 'Universitetsområdet', 'Väst_Teg', 'Västerslätt_bostadsområde', 'Ålidhem', 'Ön_norra', 'Ön_södra', 'Öst_Teg_bostadsområde', 'Öst_Teg_industriområde', 'Övriga_Alvik'].map((n) => n + '_RH2000'),
  'Böle_vypunkter', 'Carlshem_vypunkter', 'Grubbe_vypunkter', 'Röbäck_bostadsområde_vypunkter'], CENTER = ['Centrum_RH2000'];
const URL0 = 'https://opendata-images.umea.se/Stadsmodell/';
const CACHE = new URL('./.cache/kommun/', import.meta.url);

// ---------- SWEREF 99 20 15 → lat/lon (Gauss–Krüger, Lantmäteriet) ----------
const GRS = (() => {
  const a = 6378137, f = 1 / 298.257222101, n = f / (2 - f), e2 = f * (2 - f);
  return { A: (a / (1 + n)) * (1 + (n * n) / 4 + n ** 4 / 64), d: [n / 2 - (2 * n * n) / 3 + (37 * n ** 3) / 96, (n * n) / 48 + n ** 3 / 15, (17 * n ** 3) / 480],
    As: e2 + e2 ** 2 + e2 ** 3 + e2 ** 4, Bs: -(7 * e2 ** 2 + 17 * e2 ** 3 + 30 * e2 ** 4) / 6, Cs: (224 * e2 ** 3 + 889 * e2 ** 4) / 120 };
})();
export function sweref2015(E, N) {
  const xi = N / GRS.A, et = (E - 150000) / GRS.A; let x = xi, y = et;
  GRS.d.forEach((d, i) => { const k = 2 * (i + 1); x -= d * Math.sin(k * xi) * Math.cosh(k * et); y -= d * Math.cos(k * xi) * Math.sinh(k * et); });
  const p = Math.asin(Math.sin(x) / Math.cosh(y)), l = Math.atan2(Math.sinh(y), Math.cos(x)), s = Math.sin(p);
  return [((p + s * Math.cos(p) * (GRS.As + GRS.Bs * s * s + GRS.Cs * s ** 4)) * 180) / Math.PI, 20.25 + (l * 180) / Math.PI];
}

// ---------- 3DSOLID: binär ACIS (SAB) ----------
// Poster av taggade fält. Bara plana ytor med raka kanter läses: yta → slinga → kanter → hörn.
function sabFaces(b) {
  const at = b.indexOf('ACIS BinaryFile'); if (at < 0) return [];
  let i = at + 31; const recs = []; let cur = { n: '', f: [] };
  while (i < b.length) {
    const t = b[i++];
    if (t === 0x11) { recs.push(cur); cur = { n: '', f: [] }; continue; }
    if (t === 0x0d || t === 0x0e || t === 7) { const l = b[i++], s = b.toString('latin1', i, i + l); i += l; if (t !== 7) cur.n += (cur.n ? '-' : '') + s; continue; }
    if (t === 8) { i += 2 + b.readUInt16LE(i); continue; }
    if (t === 9 || t === 0x12) { i += 4 + b.readUInt32LE(i); continue; }
    if (t === 0x0a || t === 0x0b) { cur.f.push(['b', t === 0x0a]); continue; }
    if (t === 0x0c) { cur.f.push(['p', b.readInt32LE(i)]); i += 4; continue; }
    if (t === 4 || t === 0x15) { i += 4; continue; }
    if (t === 2) { i += 1; continue; } if (t === 3) { i += 2; continue; } if (t === 5) { i += 4; continue; }
    if (t === 6) { cur.f.push(['d', b.readDoubleLE(i)]); i += 8; continue; }
    if (t === 0x13 || t === 0x14) { cur.f.push(['v', [b.readDoubleLE(i), b.readDoubleLE(i + 8), b.readDoubleLE(i + 16)]]); i += 24; continue; }
    if (t === 0x16) { i += 16; continue; }
    if (t === 0x0f || t === 0x10) continue;
    break; // okänd tagg: slut på läsbara data
  }
  const ref = (r, name) => r.f.filter((q) => q[0] === 'p' && q[1] >= 0 && recs[q[1]]?.n === name).map((q) => q[1]);
  // Solidens egen placering: rotation (3 rader), förflyttning, skala
  const tr = recs.find((r) => r.n === 'transform'), N = tr ? tr.f.flatMap((q) => (q[0] === 'v' ? q[1] : q[0] === 'd' ? [q[1]] : [])) : [], M = N.length >= 13 ? N : [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1];
  const pos = (v) => { const p = recs[ref(recs[v], 'point')[0]]?.f.find((q) => q[0] === 'v')?.[1]; return p && [0, 1, 2].map((k) => (p[0] * M[k] + p[1] * M[3 + k] + p[2] * M[6 + k]) * M[12] + M[9 + k]); };
  const out = [];
  for (const r of recs) {
    if (r.n !== 'face' || !ref(r, 'plane-surface').length) continue;
    const loops = []; let l = ref(r, 'loop')[0]; const seen = new Set();
    while (l != null && !seen.has(l)) {
      seen.add(l); const c0 = ref(recs[l], 'coedge')[0], es = []; let c = c0;
      for (let k = 0; c != null && k < 500; k++) {
        const e = recs[ref(recs[c], 'edge')[0]]; if (!e) break;
        es.push(ref(e, 'vertex').slice(0, 2)); c = ref(recs[c], 'coedge')[0]; if (c === c0) break;
      }
      // Gemensamt hörn mellan kant och nästa kant
      const ring = es.map((e, k) => { const q = es[(k + 1) % es.length]; return e.find((v) => q.includes(v)); });
      if (es.length >= 3 && ring.every((v) => v != null)) loops.push(ring.map(pos));
      l = ref(recs[l], 'loop')[0];
    }
    if (loops.length && loops.every((q) => q.every(Boolean))) out.push(loops);
  }
  return out;
}

// ---------- Hämta och läsa ----------
function unzipDwg(z) {
  let e = z.length - 22; while (e > 0 && z.readUInt32LE(e) !== 0x06054b50) e--;
  let o = z.readUInt32LE(e + 16); const n = z.readUInt16LE(e + 10);
  for (let k = 0; k < n; k++) {
    const m = z.readUInt16LE(o + 10), cs = z.readUInt32LE(o + 20), nl = z.readUInt16LE(o + 28), xl = z.readUInt16LE(o + 30), cl = z.readUInt16LE(o + 32), lo = z.readUInt32LE(o + 42);
    if (/\.dwg$/i.test(z.toString('latin1', o + 46, o + 46 + nl))) { const s = lo + 30 + z.readUInt16LE(lo + 26) + z.readUInt16LE(lo + 28), d = z.subarray(s, s + cs); return m ? inflateRawSync(d) : d; }
    o += 46 + nl + xl + cl;
  }
  throw new Error('ingen DWG i zip-filen');
}
let lib = null;
export async function loadArea(name) {
  await mkdir(CACHE, { recursive: true });
  const f = new URL(encodeURIComponent(name) + '.json', CACHE);
  try { return JSON.parse(await readFile(f, 'utf8')); } catch { /* läses nedan */ }
  const { LibreDwg, Dwg_File_Type } = await import('@mlightcad/libredwg-web');
  let buf; for (let k = 0; ; k++) try { const r = await fetch(encodeURI(`${URL0}${name}.zip`)); if (!r.ok) throw new Error(`HTTP ${r.status}`); buf = Buffer.from(await r.arrayBuffer()); break; } catch (e) { if (k > 5) throw e; await new Promise((r) => setTimeout(r, 2500)); }
  const d = unzipDwg(buf);
  lib ||= await LibreDwg.create(fileURLToPath(new URL('./wasm/', new URL('../node_modules/@mlightcad/libredwg-web/', import.meta.url))));
  const db = lib.convert(lib.dwg_read_data(d.buffer.slice(d.byteOffset, d.byteOffset + d.length), Dwg_File_Type.DWG)), out = []; let bad = 0;
  for (const e of db.entities) {
    if (!/tak|vägg|detalj/i.test(e.layer)) continue;
    const l = /tak/i.test(e.layer) ? 't' : /vägg/i.test(e.layer) ? 'v' : 'd';
    if (e.type === '3DFACE') out.push([l, [[e.corner1, e.corner2, e.corner3, e.corner4].filter(Boolean).map((v) => [v.x, v.y, v.z])]]);
    else if (e.type === '3DSOLID') { const q = e.sabBytes ? sabFaces(Buffer.from(Object.values(e.sabBytes))) : []; if (!q.length) bad++; for (const s of q) out.push([l, s]); }
  }
  const far = out.filter(([, l]) => Math.abs(l[0][0][0] - 150000) > 20000 || Math.abs(l[0][0][1] - 7080000) > 20000).length;
  console.log(`${name}: ${far} felplacerade, ${out.length} ytor, ${bad} solider gick inte att läsa`);
  await writeFile(f, JSON.stringify(out));
  return out;
}

// ---------- Geometri ----------
const area2 = (r) => { let s = 0; for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; };
const ccw = (r) => (area2(r) < 0 ? r.slice().reverse() : r);
const perim = (r) => r.reduce((s, a, i) => { const b = r[(i + 1) % r.length]; return s + Math.hypot(b[0] - a[0], b[1] - a[1]); }, 0);
function clip(poly, a, b, keepLeft = true) {
  const ex = b[0] - a[0], ez = b[1] - a[1], L = Math.hypot(ex, ez) || 1, s = keepLeft ? 1 : -1, f = (p) => (s * (ex * (p[1] - a[1]) - ez * (p[0] - a[0]))) / L, out = [];
  for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length], d = f(p), g = f(q); if (d >= 0) out.push(p); if ((d > 0 && g < 0) || (d < 0 && g > 0)) { const t = d / (d - g); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); } }
  return out;
}
const intersect = (poly, conv) => { let q = poly; for (let i = 0; i < conv.length && q.length > 2; i++) q = clip(q, conv[i], conv[(i + 1) % conv.length]); return q.length > 2 ? q : null; };
function subtract(poly, conv) { // konvex minus konvex → konvexa bitar
  const out = []; let rest = poly;
  for (let i = 0; i < conv.length && rest.length > 2; i++) { const a = conv[i], b = conv[(i + 1) % conv.length], o = clip(rest, a, b, false); if (o.length > 2 && Math.abs(area2(o)) > 1e-4) out.push(o); rest = clip(rest, a, b); }
  return rest.length > 2 && Math.abs(area2(rest)) > 1e-4 ? out : [poly];
}
function hull(P) {
  const p = P.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]), cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), half = (q) => { const h = []; for (const v of q) { while (h.length > 1 && cr(h.at(-2), h.at(-1), v) <= 0.002) h.pop(); h.push(v); } h.pop(); return h; };
  return half(p).concat(half(p.slice().reverse()));
}
function plane(P) { // h = A·x + B·z + C ur punkterna (Newell)
  let nx = 0, ny = 0, nz = 0, cx = 0, cy = 0, cz = 0;
  P.forEach((a, i) => { const b = P[(i + 1) % P.length]; nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]); cx += a[0]; cy += a[1]; cz += a[2]; });
  if (Math.abs(nz) < 1e-6) return null; const A = -nx / nz, B = -ny / nz, n = P.length; return [A, B, cz / n - (A * cx) / n - (B * cy) / n];
}
const ev = (q, x, z) => q[0] * x + q[1] * z + q[2];

// Takytorna i lokala koordinater som konvexa delar { c, q, l }; ytor i samma plan slås ihop
function roofFaces(faces, ORIGIN) {
  const out = [];
  for (const [l, loops0] of faces) {
    if (l !== 't') continue;
    const loops = loops0.map((r) => r.map((v) => [...latLonToLocal(ORIGIN, ...sweref2015(v[0], v[1])), v[2]])), q4 = loops[0];
    const add = (T) => { const q = plane(T), c = ccw(T.map((v) => [v[0], v[1]])); if (!q || Math.hypot(q[0], q[1]) > 12 || Math.abs(area2(c)) < 0.02) return; out.push({ c, q }); };
    if (loops.length === 1 && q4.length === 3) { add(q4); continue; }
    const v2 = (r) => r.map((v) => new Vector2(v[0], v[1])), all = loops.flat();
    if (loops.length === 1 && q4.length === 4) { // 3DFACE: ofta en triangel med dubblerat hörn, eller skev
      const u = q4.filter((v, i) => { const w = q4[(i + 1) % 4]; return Math.hypot(v[0] - w[0], v[1] - w[1], v[2] - w[2]) > 0.005; }); if (u.length < 4) { if (u.length === 3) add(u); continue; }
    }
    try { for (const t of ShapeUtils.triangulateShape(v2(loops[0]), loops.slice(1).map(v2))) add(t.map((i) => all[i])); } catch { /* urartad yta */ }
  }
  return out;
}
function merge(P) {
  for (let again = true; again;) {
    again = false;
    for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) {
      const a = P[i], b = P[j]; if (Math.abs(a.q[0] - b.q[0]) > 0.02 || Math.abs(a.q[1] - b.q[1]) > 0.02) continue;
      if (b.c.some((v) => Math.abs(ev(a.q, ...v) - ev(b.q, ...v)) > 0.05) || a.c.some((v) => Math.abs(ev(a.q, ...v) - ev(b.q, ...v)) > 0.05)) continue;
      const h = hull([...a.c, ...b.c]), A = area2(a.c), B = area2(b.c), H = area2(h); if (H > (A + B) * 1.003 + 0.01) continue;
      P[i] = { c: h, q: A > B ? a.q : b.q }; P.splice(j, 1); j = i; again = true;
    }
  }
  return P;
}

const r2 = (v) => Math.round(v * 100) / 100, r4 = (v) => Math.round(v * 1e4) / 1e4;
const inC = (c, x, z, e = 0.02) => { for (let i = 0; i < c.length; i++) { const a = c[i], b = c[(i + 1) % c.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L > 0.01 && ((b[0] - a[0]) * (z - a[1]) - (b[1] - a[1]) * (x - a[0])) / L < -e) return false; } return true; };
const topAt = (P, x, z) => { let h = -Infinity; for (const p of P) if (x >= p.b.x0 - 0.1 && x <= p.b.x1 + 0.1 && z >= p.b.z0 - 0.1 && z <= p.b.z1 + 0.1 && inC(p.c, x, z)) h = Math.max(h, Math.min(...p.Q.map((q) => ev(q, x, z)))); return h; };
const inside = (b, x, z) => pip(x, z, b.r) && !(b.ho || []).some((h) => pip(x, z, h));

// Ytterväggar: lodräta ytor som når ned mot marken, som sträckor i plan { a, b, z0 }
function wallSegs(faces, ORIGIN) {
  const out = [];
  for (const [l, loops] of faces) {
    if (l !== 'v') continue; const p = loops[0].map((v) => [...latLonToLocal(ORIGIN, ...sweref2015(v[0], v[1])), v[2]]);
    let a = p[0], b = p[0], L = 0; for (const u of p) for (const v of p) { const d = Math.hypot(u[0] - v[0], u[1] - v[1]); if (d > L) { L = d; a = u; b = v; } }
    if (L < 0.15) continue; if (p.some((v) => Math.abs((b[0] - a[0]) * (v[1] - a[1]) - (b[1] - a[1]) * (v[0] - a[0])) / L > 0.08)) continue;
    out.push({ a: [a[0], a[1]], b: [b[0], b[1]], z0: Math.min(...p.map((v) => v[2])) });
  }
  return out;
}
// Husets kontur ur väggsträckorna: dela vid korsningar, ta bort lösa ändar och följ ytterkanten runt
function outline(segs, tol, gap = 0) {
  const V = [], id = (p) => { for (let i = 0; i < V.length; i++) if (Math.hypot(V[i][0] - p[0], V[i][1] - p[1]) < tol) return i; V.push(p); return V.length - 1; };
  for (const s of segs) { id(s.a); id(s.b); }
  const E = new Map(), link = (i, j) => { if (i === j) return; if (!E.has(i)) E.set(i, new Set()); if (!E.has(j)) E.set(j, new Set()); E.get(i).add(j); E.get(j).add(i); };
  const X = []; for (let i = 0; i < segs.length; i++) for (let j = i + 1; j < segs.length; j++) { const { a, b } = segs[i], { a: c, b: d } = segs[j], rx = b[0] - a[0], rz = b[1] - a[1], sx = d[0] - c[0], sz = d[1] - c[1], D = rx * sz - rz * sx; if (Math.abs(D) < 1e-3 * Math.hypot(rx, rz) * Math.hypot(sx, sz)) continue; const t = ((c[0] - a[0]) * sz - (c[1] - a[1]) * sx) / D, u = ((c[0] - a[0]) * rz - (c[1] - a[1]) * rx) / D; if (t > 0 && t < 1 && u > 0 && u < 1) X.push([a[0] + rx * t, a[1] + rz * t]); }
  for (const p of X) id(p);
  for (const { a, b } of segs) { const dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz, L = Math.sqrt(L2), on = []; V.forEach((p, i) => { const t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / L2; if (t > -tol / L && t < 1 + tol / L && Math.abs((p[0] - a[0]) * dz - (p[1] - a[1]) * dx) / L < tol) on.push([t, i]); }); on.sort((p, q) => p[0] - q[0]); for (let k = 1; k < on.length; k++) link(on[k - 1][1], on[k][1]); }
  // Saknade väggbitar: lösa ändar knyts ihop, närmaste par först
  if (gap) { const D = [...E].filter(([, n]) => n.size === 1).map(([i]) => i), Q = []; for (let i = 0; i < D.length; i++) for (let j = i + 1; j < D.length; j++) { const d = Math.hypot(V[D[i]][0] - V[D[j]][0], V[D[i]][1] - V[D[j]][1]); if (d < gap && !E.get(D[i]).has(D[j])) Q.push([d, D[i], D[j]]); } Q.sort((p, q) => p[0] - q[0]); const used = new Set(); for (const [, i, j] of Q) if (!used.has(i) && !used.has(j)) { used.add(i); used.add(j); link(i, j); } }
  for (let again = true; again;) { again = false; for (const [i, n] of E) if (n.size === 1) { const [j] = n; E.get(j).delete(i); E.delete(i); again = true; } else if (!n.size) E.delete(i); }
  // Ytterkanten för varje sammanhängande del, från dess vänstraste hörn; den största vinner
  const seen = new Set(); let best = null;
  for (const s0 of E.keys()) {
    if (seen.has(s0)) continue; const comp = [s0]; seen.add(s0); for (let k = 0; k < comp.length; k++) for (const j of E.get(comp[k])) if (!seen.has(j)) { seen.add(j); comp.push(j); }
    const st = comp.reduce((m, i) => (V[i][0] < V[m][0] ? i : m)), ring = [st]; let cur = st, dir = Math.PI; // riktning tillbaka
    for (let g = 0; g < 2000; g++) { let nx = -1, bt = 9; for (const j of E.get(cur)) { let t = Math.atan2(V[j][1] - V[cur][1], V[j][0] - V[cur][0]) - dir; while (t <= 1e-6) t += 2 * Math.PI; while (t > 2 * Math.PI + 1e-6) t -= 2 * Math.PI; if (t < bt) { bt = t; nx = j; } } if (nx < 0) break; dir = Math.atan2(V[cur][1] - V[nx][1], V[cur][0] - V[nx][0]); cur = nx; if (cur === st) break; ring.push(cur); }
    if (cur !== st || ring.length < 3) continue;
    // Hörn som passeras två gånger (hopsnörd kontur): behåll den större slingan
    const A = (q) => Math.abs(area2(q.map((i) => V[i]))); let R = ring; for (let again = true; again;) { again = false; for (let i = 0; i < R.length && !again; i++) { const j = R.indexOf(R[i], i + 1); if (j > 0) { const p = R.slice(i, j), q = [...R.slice(0, i), ...R.slice(j)]; R = A(p) > A(q) ? p : q; again = true; } } }
    if (R.length < 3) continue; let r = R.map((i) => V[i]); for (let k = 0; k < r.length && r.length > 3;) { const a = r[(k + r.length - 1) % r.length], p = r[k], b = r[(k + 1) % r.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.01 || Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / L < 0.06) r.splice(k, 1); else k++; }
    if (!best || Math.abs(area2(r)) > Math.abs(area2(best))) best = r;
  }
  return best;
}
const crosses = (r) => { const n = r.length, o = (p, q, t) => Math.sign((q[0] - p[0]) * (t[1] - p[1]) - (q[1] - p[1]) * (t[0] - p[0])); for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) { if (!i && j === n - 1) continue; const a = r[i], b = r[i + 1], c = r[j], d = r[(j + 1) % n]; if (o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0) return true; } return false; };
// När konturen inte sluter sig: varje sida av den gamla konturen flyttas till modellens vägg
function snap(ring, segs) {
  const n = ring.length, off = ring.map((a, i) => {
    const b = ring[(i + 1) % n], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 1.5) return null; const ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L, C = []; let W = 0;
    for (const s of segs) { const l = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]), sn = Math.abs((s.b[0] - s.a[0]) * uz - (s.b[1] - s.a[1]) * ux) / l; if (sn > 0.12) continue; const t = [s.a, s.b].map((p) => (p[0] - a[0]) * ux + (p[1] - a[1]) * uz), w = Math.min(L, Math.max(...t)) - Math.max(0, Math.min(...t)), d = [s.a, s.b].reduce((q, p) => q + (-(p[0] - a[0]) * uz + (p[1] - a[1]) * ux) / 2, 0); if (w > 0.5 && Math.abs(d) < 3) { C.push([d, w]); W += w; } }
    if (W < L * 0.3) return null; C.sort((p, q) => p[0] - q[0]); let s = 0; for (const [d, w] of C) { s += w; if (s >= W / 2) return d; } return null;
  });
  if (!off.some((d) => d != null)) return null;
  const known = off.filter((d) => d != null).length; if (known < n * 0.3) return null;
  const line = ring.map((a, i) => { const b = ring[(i + 1) % n], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, d = off[i] ?? 0, ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L; return { p: [a[0] - uz * d, a[1] + ux * d], u: [ux, uz], d }; });
  return ring.map((v, i) => { const P = line[(i + n - 1) % n], Q = line[i], D = P.u[0] * Q.u[1] - P.u[1] * Q.u[0]; if (Math.abs(D) > 0.25) { const t = ((Q.p[0] - P.p[0]) * Q.u[1] - (Q.p[1] - P.p[1]) * Q.u[0]) / D; return [P.p[0] + P.u[0] * t, P.p[1] + P.u[1] * t]; } const d = (P.d + Q.d) / 2; return [v[0] - Q.u[1] * d, v[1] + Q.u[0] * d]; });
}
// Överlapp (snitt/union) mellan två ringar, samplat
function iou(a, b) { const p = bboxOf([...a, ...b]), s = Math.max(0.4, Math.sqrt(((p.x1 - p.x0) * (p.z1 - p.z0)) / 8000)); let i = 0, u = 0; for (let x = p.x0 + s / 2; x < p.x1; x += s) for (let z = p.z0 + s / 2; z < p.z1; z += s) { const A = pip(x, z, a), B = pip(x, z, b); if (A || B) u++; if (A && B) i++; } return u ? i / u : 0; }

// Reserv för ytor modellen inte täcker: plana block ur laserpunkterna. Rutnät längs huset, största
// rektangel med jämn höjd först; rutor utan takpunkter är innergård.
function blocks(b, R, P, pts, g, taken, spill) {
  let dir = [1, 0], L0 = 0; R.forEach((a, i) => { const c = R[(i + 1) % R.length], l = Math.hypot(c[0] - a[0], c[1] - a[1]); if (l > L0) { L0 = l; dir = [(c[0] - a[0]) / l, (c[1] - a[1]) / l]; } });
  const U = (p) => [p[0] * dir[0] + p[1] * dir[1], -p[0] * dir[1] + p[1] * dir[0]], X = (u, v) => [u * dir[0] - v * dir[1], u * dir[1] + v * dir[0]];
  const q = bboxOf(R.map(U)), S = Math.max(1.5, Math.sqrt(((q.x1 - q.x0) * (q.z1 - q.z0)) / 6000)), nx = Math.ceil((q.x1 - q.x0) / S), nz = Math.ceil((q.z1 - q.z0) / S), H = Array.from({ length: nx * nz }, () => []), at = (p) => { const u = U(p), i = Math.floor((u[0] - q.x0) / S), j = Math.floor((u[1] - q.z0) / S); return i < 0 || j < 0 || i >= nx || j >= nz ? -1 : j * nx + i; };
  // Punkter på eller intill modellens tak räknas inte: de skulle ge taggiga höga block längs dess kant
  const edge = new Uint8Array(nx * nz), O = [[0, 0], [0.8, 0], [-0.8, 0], [0, 0.8], [0, -0.8]];
  for (const p of pts) { const k = at(p); if (k < 0 || taken(p[0], p[1])) continue; if (spill(p[0], p[1], p[2] - g) || P.length && O.some((o) => { const t = topAt(P, p[0] + o[0], p[1] + o[1]); return t > -Infinity && Math.abs(t - (p[2] - g)) < 1.5; })) edge[k] = 1; else H[k].push(p[2] - g); }
  let h = H.map((a, k) => (a.length > (edge[k] ? 1 : 0) ? a.sort((m, n) => m - n)[a.length >> 1] : edge[k] ? NaN : 0));
  const near = (k, f) => { const i = k % nx, j = (k / nx) | 0, n = []; for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) { const a = i + x, c = j + y; if ((x || y) && a >= 0 && c >= 0 && a < nx && c < nz && f(c * nx + a)) n.push(h[c * nx + a]); } return n.sort((m, o) => m - o); };
  const todo = h.map((_, k) => { const c = X(q.x0 + ((k % nx) + 0.5) * S, q.z0 + (Math.floor(k / nx) + 0.5) * S); return inside(b, ...c) && !taken(...c) && topAt(P, ...c) === -Infinity ? 1 : 0; });
  const inn = h.map((_, k) => inside(b, ...X(q.x0 + ((k % nx) + 0.5) * S, q.z0 + (Math.floor(k / nx) + 0.5) * S)));
  for (let it = 0; it < 4; it++) h = h.map((v, k) => { if (v === v) return v; const n = near(k, (m) => todo[m] && h[m] === h[m]); return n.length ? n[n.length >> 1] : v; });
  h = h.map((v) => (v === v ? v : 0));
  // Majoritetsfilter: en ruta som skiljer sig från nästan alla grannar (skorsten, träd, lucka i punkterna) får deras höjd
  for (let it = 0; it < 4; it++) h = h.map((v, k) => {
    if (!inn[k]) return v; const n = near(k, (m) => inn[m] && (todo[m] || !todo[k]));
    if (n.length < 2) return v; const like = n.filter((o) => Math.abs(o - v) < 0.8).length; return like < n.length * 0.36 ? n[n.length >> 1] : v;
  });
  const out = [];
  for (let guard = 0, loose = false; guard < 1200; guard++) {
    let best = null;
    for (let k = 0; k < todo.length; k++) {
      if (todo[k] !== 1) continue; const i = k % nx, j = (k / nx) | 0, ref = h[k], ok = (m) => (todo[m] === 1 || !inn[m]) && (!inn[m] || (ref ? h[m] && Math.abs(h[m] - ref) < (loose ? 2.5 : 0.7) : !h[m]));
      let w = nx; for (let y = j; y < nz && w; y++) { let x = 0; while (x < w && i + x < nx && ok(y * nx + i + x)) x++; w = x; if (!w) break; const a = w * (y - j + 1); if (!best || a > best.a) best = { a, i, j, w, d: y - j + 1 }; }
    }
    if (!best || (best.a < 4 && !loose)) { if (loose) break; loose = true; continue; } const v = [];
    for (let y = best.j; y < best.j + best.d; y++) for (let x = best.i; x < best.i + best.w; x++) { const k = y * nx + x; if (todo[k] === 1) v.push(h[k]); todo[k] = 2; }
    v.sort((m, n) => m - n);
    const u0 = q.x0 + best.i * S, v0 = q.z0 + best.j * S, c = ccw([X(u0, v0), X(u0 + best.w * S, v0), X(u0 + best.w * S, v0 + best.d * S), X(u0, v0 + best.d * S)]);
    out.push({ c, Q: [[0, 0, Math.max(0.1, v[v.length >> 1])]], b: bboxOf(c), yard: !v[v.length >> 1], d: Math.min(best.w, best.d) * S, m: X(u0 + (best.w * S) / 2, v0 + (best.d * S) / 2), hw: [(best.w * S) / 2, (best.d * S) / 2] });
  }
  // Smala pelare högt över allt runt omkring är träd som hänger in över taket: sänks till grannarnas höjd
  const all = [...P.map((p) => ({ c: p.c, b: p.b, Q: p.Q })), ...out];
  for (let it = 0; it < 2; it++) for (const o of out) {
    if (o.d > 4.6) continue; const h = o.Q[0][2], n = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([i, j]) => { const u = i * (o.hw[0] + 0.8), v = j * (o.hw[1] + 0.8), q = X(u, v); return topAt(all, o.m[0] + q[0], o.m[1] + q[1]); }).map((v) => (v === -Infinity ? 0 : v));
    if (n.filter((v) => v < h - 3.5).length >= 3 && o.hw[0] * o.hw[1] * 4 < 45) { const l = n.sort((a, b) => a - b); o.Q = [[0, 0, Math.max(0.1, l[2] < h - 3.5 ? l[2] : l[1])]]; }
  }
  return out;
}

export async function roofsFromKommun({ ORIGIN, LIM, buildings, cacheDir, areas = AREAS, center = CENTER, verbose }) {
  const rec = await nearPoints({ ORIGIN, LIM, buildings, cacheDir }); if (!rec) return 0;
  const F = [], Wl = []; for (const a of areas) { const q = await loadArea(a); F.push(...roofFaces(q, ORIGIN)); Wl.push(...wallSegs(q, ORIGIN)); }
  // Centrum: där 99 % av CENTER-ytorna ligger (enstaka ytor är felplacerade i ritningen)
  const box = {}; { const X = [], Z = []; for (const a of center) for (const f of roofFaces(await loadArea(a), ORIGIN)) { X.push(f.c[0][0]); Z.push(f.c[0][1]); } for (const [k, v] of [['x', X], ['z', Z]]) { v.sort((p, q) => p - q); box[k + '0'] = v[(v.length * 0.005) | 0] - 10; box[k + '1'] = v[(v.length * 0.995) | 0] + 10; } }
  const C = 20, grid = new Map();
  for (const f of F) { f.b = bboxOf(f.c); for (let i = Math.floor(f.b.x0 / C); i <= Math.floor(f.b.x1 / C); i++) for (let j = Math.floor(f.b.z0 / C); j <= Math.floor(f.b.z1 / C); j++) { const k = i + ',' + j; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(f); } }
  const st = { snap: 0, ring: 0, tryR: 0, n: 0, less: 0, parts: 0, o: [], e: [] }, rows = [];
  buildings.forEach((b, bi) => {
    if (b.b > 0 || b.r.length < 3 || /\(torn\)/.test(b.n || '')) return;
    const bb = bboxOf(b.r), near = new Set(); for (let i = Math.floor(bb.x0 / C); i <= Math.floor(bb.x1 / C); i++) for (let j = Math.floor(bb.z0 / C); j <= Math.floor(bb.z1 / C); j++) for (const f of grid.get(i + ',' + j) || []) near.add(f);
    const cx = (bb.x0 + bb.x1) / 2, cz = (bb.z0 + bb.z1) / 2; const central = cx > box.x0 && cx < box.x1 && cz > box.z0 && cz < box.z1;
    const R = ccw(b.r), A = area2(R);
    const rec1 = rec.get(keyOf(b)); if (!rec1) return;
    // Ytor som hör till huset: inte grannens takfot som sticker in någon decimeter
    let P = [...near].filter((f) => { const q = intersect(R, f.c); if (!q) return false; const a = Math.abs(area2(q)), w = (2 * a) / perim(q); return w > 0.45 || a > 0.5 * area2(f.c); }).map((f) => ({ c: f.c, q: f.q }));
    // Andra hus som står inne i det här (torn på ett kvarter) ritas för sig
    const sub = buildings.filter((o) => { if (o === b || o.b > 0 || o.r.length < 3 || /\(torn\)/.test(o.n || '') || Math.abs(o.r[0][0] - b.r[0][0]) > 400 || Math.abs(o.r[0][1] - b.r[0][1]) > 400) return false; const q = bboxOf(o.r); return Math.abs(area2(o.r)) < A * 0.7 && inside(b, (q.x0 + q.x1) / 2, (q.z0 + q.z1) / 2); }), taken = (x, z) => sub.some((o) => pip(x, z, o.r)), spill = (x, z, h) => sub.some((o) => h > o.e - 4 && h > 6 && edgeDist(x, z, o.r) < 6);
    if (sub.length) P = P.filter((p) => { const m = [0, 0]; for (const v of p.c) { m[0] += v[0] / p.c.length; m[1] += v[1] / p.c.length; } return !taken(...m) && !sub.some((o) => { const q = intersect(ccw(o.r), p.c); return q && Math.abs(area2(q)) > 0.35 * area2(p.c); }); });
    if (!P.length && (b.rp || A < 150)) return;
    P = merge(P); for (const p of P) { p.b = bboxOf(p.c); p.Q = [p.q]; }
    // Ytor som ligger helt under andra (undersidor, dubbletter) tas bort
    const mid = (c) => { const s = [0, 0]; for (const v of c) { s[0] += v[0] / c.length; s[1] += v[1] / c.length; } return s; };
    P = P.sort((p, q) => area2(q.c) - area2(p.c)); for (let i = P.length - 1; i >= 0; i--) {
      const p = P[i], m = mid(p.c), S = [m]; for (let k = 0; k < p.c.length; k++) { const v = p.c[k], w = p.c[(k + 1) % p.c.length]; for (const t of [0.9, 0.5]) S.push([m[0] + (v[0] - m[0]) * t, m[1] + (v[1] - m[1]) * t], [m[0] + ((v[0] + w[0]) / 2 - m[0]) * t, m[1] + ((v[1] + w[1]) / 2 - m[1]) * t]); }
      const o = P.filter((q) => q !== p); if (S.every((s) => topAt(o, ...s) >= ev(p.q, ...s) - 0.02)) P.splice(i, 1);
    }
    // Laserpunkter: den nyaste skanningen som har nog med punkter
    const per = rec1.g.map(() => []); for (let i = 0; i < rec1.p.length; i += 4) { const y = rec1.p[i + 3], g = rec1.g[y]; if (g != null && inside(b, rec1.p[i], rec1.p[i + 1]) && !taken(rec1.p[i], rec1.p[i + 1]) && rec1.p[i + 2] - g > 1.5) per[y].push([rec1.p[i], rec1.p[i + 1], rec1.p[i + 2]]); }
    let y = per.length - 1; while (y > 0 && per[y].length < Math.max(20, A * 0.3)) y--; let pts = per[y]; if (pts.length < 20) return; const g = rec1.g[y];
    const full = pts; if (pts.length > 3000) { const s = pts.length / 3000; pts = Array.from({ length: 3000 }, (_, i) => pts[(i * s) | 0]); }
    const old = (b.rp || []).map((p) => { const c = []; for (let i = 0; i < p.c.length; i += 2) c.push([p.c[i], p.c[i + 1]]); const [ox, oz] = b.r[0], cc = ccw(c); return { c: cc, b: bboxOf(cc), Q: p.q.map((q) => [q[0], q[1], q[2] - q[0] * ox - q[1] * oz]) }; });
    const errOf = (Q, gr, dx = 0, dz = 0, dy = 0) => { let s = 0, n = 0; for (const v of pts) { const h = topAt(Q, v[0] - dx, v[1] - dz); if (h === -Infinity) continue; n++; s += Math.min(1.5, Math.abs(h - gr + dy - (v[2] - g))); } return [n ? s / n : 9, n / pts.length]; };
    const eOld = old.length ? errOf(old, 0)[0] : pts.reduce((s, v) => s + Math.min(1.5, Math.abs(b.e - (v[2] - g))), 0) / pts.length;
    // Litet lägesfel mellan ritning och laser rättas
    let best = { s: 9, e: 9, c: 0, dx: 0, dz: 0 }; if (P.length) for (let dx = -0.8; dx <= 0.81; dx += 0.4) for (let dz = -0.8; dz <= 0.81; dz += 0.4) { const [e, c] = errOf(P, g, dx, dz); const s = e + 0.03 * Math.hypot(dx, dz) + (1 - c) * 0.5; if (s < best.s) best = { s, e, c, dx, dz }; }
    { const D = []; for (const v of pts) { const h = topAt(P, v[0] - best.dx, v[1] - best.dz); if (h > -Infinity) D.push(v[2] - h); } D.sort((p, q) => p - q); const m = D[D.length >> 1] || 0; best.dy = Math.abs(m) < 1.2 ? m : 0; [best.e, best.c] = errOf(P, g, best.dx, best.dz, best.dy); }
    const row = { bi, n: b.n || '', A: Math.round(A), eOld, e: best.e, c: best.c, np: P.length, op: old.length, dy: best.dy }; rows.push(row);
    for (const p of P) { p.c = p.c.map((v) => [v[0] + best.dx, v[1] + best.dz]); p.q = [p.q[0], p.q[1], p.q[2] - g + best.dy - p.q[0] * best.dx - p.q[1] * best.dz]; p.Q = [p.q]; p.b = bboxOf(p.c); }
    // Delar som inte längre stämmer (rivet eller ombyggt efter ritningen) tas bort; torn och spiror har för få punkter för att dömas
    { const D = new Map(); for (const v of pts) { let t = null, h = -Infinity; for (const p of P) if (v[0] >= p.b.x0 && v[0] <= p.b.x1 && v[1] >= p.b.z0 && v[1] <= p.b.z1 && inC(p.c, v[0], v[1])) { const k = ev(p.q, v[0], v[1]); if (k > h) { h = k; t = p; } } if (t) { if (!D.has(t)) D.set(t, []); D.get(t).push(Math.abs(h - (v[2] - g))); } }
      P = P.filter((p) => { const d = D.get(p); return !d || d.length < 8 || Math.hypot(p.q[0], p.q[1]) > 1.8 || d.sort((m, n) => m - n)[d.length >> 1] < 1.3; }); }
    if (old.length && (!P.length || best.c < 0.3)) return;
    // Det modellen inte täcker behåller taken ur laserdatan
    const rest = []; for (const o of old) { let L = [o.c]; for (const p of P) { if (p.b.x0 > o.b.x1 || p.b.x1 < o.b.x0 || p.b.z0 > o.b.z1 || p.b.z1 < o.b.z0) continue; L = L.flatMap((q) => subtract(q, p.c)); } for (const q of L) { const i = intersect(R, q); if (i && (2 * Math.abs(area2(i))) / perim(i) > 0.5 && Math.abs(area2(i)) > 2) rest.push({ c: q, Q: o.Q, b: bboxOf(q) }); } }
    if (!old.length) rest.push(...blocks(b, R, P, full, g, taken, spill));
    const all = [...P, ...rest]; if (!all.length) return; const [e2, c2] = errOf(all, 0); row.e = e2; row.rest = rest.length; row.np = P.length; row.c2 = c2;
    if (e2 > eOld + (central || !old.length ? 0.03 : -0.02) || c2 < 0.8) { st.less++; return; }
    // Konturen ur modellens ytterväggar när den i stort är samma hus (OSM-konturen är ofta förenklad)
    if (best.c > 0.8 && !sub.length && !(b.ho || []).length) {
      const W = Wl.filter((w) => { if (w.z0 > g + 3) return false; const m = [(w.a[0] + w.b[0]) / 2 + best.dx, (w.a[1] + w.b[1]) / 2 + best.dz]; return m[0] > bb.x0 - 5 && m[0] < bb.x1 + 5 && m[1] > bb.z0 - 5 && m[1] < bb.z1 + 5 && (pip(m[0], m[1], b.r) || edgeDist(m[0], m[1], b.r) < 4.5); }).map((w) => ({ a: [w.a[0] + best.dx, w.a[1] + best.dz], b: [w.b[0] + best.dx, w.b[1] + best.dz] }));
      let o = null, q = 0, shut = false; if (W.length > 2 && W.length < 900) for (const [tol, gap] of [[0.2, 0], [0.45, 0], [0.2, 3], [0.45, 8], [0.45, 25], [0.8, 25]]) { const c = outline(W, tol, gap), v = c && !crosses(c) ? iou(c, b.r) : 0; if (v > q + 0.02) { q = v; o = c; shut = !gap; } if (q > 0.9) break; } row.io = q; st.tryR++;
      if (shut && q > 0.7) q = Math.max(q, 0.83); // slöt sig utan ihopknutna ändar: modellens kontur gäller
      if (q <= 0.82) { const c = W.length ? snap(b.r, W) : null; if (c && !crosses(c) && iou(c, b.r) > 0.75) { o = c; q = 0.83; st.snap++; } }
      if (q > 0.82) { b.k0 ||= keyOf(b); const a0 = b.r[0]; let k0 = 0; o.forEach((p, k) => { if (Math.hypot(p[0] - a0[0], p[1] - a0[1]) < Math.hypot(o[k0][0] - a0[0], o[k0][1] - a0[1])) k0 = k; }); b.r = [...o.slice(k0), ...o.slice(0, k0)].map((p) => [r2(p[0]), r2(p[1])]); st.ring++; }
    }
    const [ox, oz] = b.r[0];
    b.rp = all.map((p) => ({ c: p.c.flatMap((v) => [r2(v[0]), r2(v[1])]), q: p.Q.map((q) => [r4(q[0]), r4(q[1]), r2(q[2] + q[0] * ox + q[1] * oz)]) }));
    b.km = 1; row.use = 1; st.n++; st.parts += all.length; st.o.push(eOld); st.e.push(e2);
    let top = 0; for (const v of pts) { const h = topAt(all, v[0], v[1]); if (h > top) top = h; } for (const p of all) for (const v of p.c) if (inside(b, v[0], v[1])) top = Math.max(top, Math.min(...p.Q.map((q) => ev(q, ...v))));
    b.t = Math.max(b.e, Math.round(top * 10) / 10);
  });
  // Egna torn (landmarks.mjs) utgår där modellen har tornet; posten ligger kvar så att husens nummer inte ändras
  let tw = 0; for (const t of buildings) { if (!/\(torn\)/.test(t.n || '') || t.r.length < 3) continue; const q = bboxOf(t.r), x = (q.x0 + q.x1) / 2, z = (q.z0 + q.z1) / 2, b = buildings.find((o) => o.km && pip(x, z, o.r)); if (b && b.t > b.e + 5) { t.r = [[r2(x), r2(z)]]; tw++; } }
  const med = (a) => a.slice().sort((p, q) => p - q)[a.length >> 1];
  console.log(`Område x ${box.x0 | 0}…${box.x1 | 0}, z ${box.z0 | 0}…${box.z1 | 0}`);
  console.log(`Kommunens 3D-modell: ${F.length} takytor, ${st.n} hus bytta (${st.parts} delar), ${st.less} behåller lasertaket (stämmer bättre); ${st.ring} av ${st.tryR} fick kontur ur modellen (${st.snap} sidvis), ${tw} egna torn ersatta, medianfel ${med(st.o)?.toFixed(2)} → ${med(st.e)?.toFixed(2)} m`);
  if (verbose) for (const r of rows.sort((p, q) => q.A - p.A).slice(0, 60)) console.log(r.bi, r.n, 'yta', r.A, 'fel', r.eOld.toFixed(2), '→', r.e.toFixed(2), 'täckt', r.c.toFixed(2), (r.c2 ?? 0).toFixed(2), 'delar', r.op, '→', r.np, '+', r.rest, 'kontur', (r.io ?? 0).toFixed(2), r.use ? 'BYTT' : '-');
  return st.n;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const f = new URL('../data/umea.json', import.meta.url), d = JSON.parse(await readFile(f, 'utf8'));
  await roofsFromKommun({ ORIGIN: d.origin, LIM: d.bounds, buildings: d.buildings, cacheDir: new URL('./.cache/lm/', import.meta.url), verbose: true });
  if (!process.argv.includes('--prov')) await writeFile(f, JSON.stringify(d));
}
