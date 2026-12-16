// Rättar husen från OSM (1–3 m fel läge, ofta fel bredd) mot laserdata: för varje väggsida mäts var
// taket slutar. Hus som sitter ihop flyttas tillsammans, därefter justeras enskilda sidor.
// b.k0 = nyckeln till cacharna (OSM-läget). Kör lm-roofs.mjs efteråt.
// Fristående: node scripts/lm-align.mjs
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { pip, bboxOf, keyOf } from './lm-buildings.mjs';
import { nearPoints } from './lm-points.mjs';

const r2 = (v) => Math.round(v * 100) / 100;
const segD = (x, z, r) => { let m = Infinity; for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length], dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1))); m = Math.min(m, Math.hypot(x - a[0] - t * dx, z - a[1] - t * dz)); } return m; };
const area = (r) => { let s = 0; for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; };
const HALF = 3.5, BIN = 0.25, NB = (2 * HALF) / BIN;

// Var slutar taket vid sidan a–b? → avstånd utåt (m) från nuvarande linje, eller null
function edgeEnd(P, a, b, nx, nz, L) {
  const H = new Float32Array(NB), ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L, m = Math.min(1, L * 0.12);
  for (let k = 0; k < P.length; k += 2) { const x = P[k] - a[0], z = P[k + 1] - a[1], s = x * nx + z * nz; if (s <= -HALF || s >= HALF) continue; const t = x * ux + z * uz; if (t < m || t > L - m) continue; H[Math.floor((s + HALF) / BIN)]++; }
  const tot = H.reduce((p, q) => p + q, 0); if (tot < 14) return null;
  let best = null;
  for (let i = 3; i <= NB - 2; i++) {
    let A = 0, B = 0; for (let k = 0; k < NB; k++) k < i ? (A += H[k]) : (B += H[k]); A /= i; B /= NB - i; if (B > 0.22 * A) continue;
    let e = 0; for (let k = 0; k < NB; k++) e += (H[k] - (k < i ? A : B)) ** 2;
    if (!best || e < best.e) best = { e, i, A, B };
  }
  if (!best || best.A < 1.2) return null;
  // Delbin: andelen av full täthet i gränsbinen
  const f = Math.min(1, H[best.i] / best.A || 0), s = -HALF + (best.i + f) * BIN;
  return Math.abs(s) < 3.2 ? s : null;
}

export async function alignBuildings({ ORIGIN, LIM, buildings, cacheDir }) {
  const fo = new URL('align_orig.json', cacheDir); let orig = {}; try { orig = JSON.parse(await readFile(fo, 'utf8')); } catch { /* första gången */ }
  const org = new Map(); // takplanens nollpunkt före återställning
  for (const b of buildings) { org.set(b, b.r[0].slice()); if (b.k0 && orig[b.k0]) { const o = orig[b.k0]; b.r = structuredClone(o.r); if (o.ho) b.ho = structuredClone(o.ho); } delete b.k0; delete b.mv; }
  orig = {};
  const rec = await nearPoints({ ORIGIN, LIM, buildings, cacheDir }); if (!rec) return 0;
  const n = buildings.length, par = [...Array(n).keys()], find = (i) => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; };
  const bb = buildings.map((b) => bboxOf(b.r)), C = 40, grid = new Map();
  const cells = (c, p) => { const o = []; for (let i = Math.floor((c.x0 - p) / C); i <= Math.floor((c.x1 + p) / C); i++) for (let j = Math.floor((c.z0 - p) / C); j <= Math.floor((c.z1 + p) / C); j++) o.push(i * 100003 + j); return o; };
  bb.forEach((c, i) => { for (const k of cells(c, 0)) { if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i); } });
  const near = (i, p) => { const s = new Set(); for (const k of cells(bb[i], p)) for (const j of grid.get(k) || []) if (j !== i && bb[j].x0 < bb[i].x1 + p && bb[j].x1 > bb[i].x0 - p && bb[j].z0 < bb[i].z1 + p && bb[j].z1 > bb[i].z0 - p) s.add(j); return [...s]; };
  for (let i = 0; i < n; i++) for (const j of near(i, 0.6)) if (j > i && find(i) !== find(j)) {
    const A = buildings[i].r, B = buildings[j].r;
    if (A.some((p) => pip(p[0], p[1], B) || segD(p[0], p[1], B) < 0.6) || B.some((p) => pip(p[0], p[1], A) || segD(p[0], p[1], A) < 0.6)) par[find(i)] = find(j);
  }
  const G = new Map(); for (let i = 0; i < n; i++) { const k = find(i); if (!G.has(k)) G.set(k, []); G.get(k).push(i); }
  // Mät varje yttersida
  const E = buildings.map((b, i) => {
    const q = rec.get(keyOf(b)); if (!q || b.b > 0 || b.r.length < 3) return [];
    const [ox, oz] = org.get(b), lo = Math.max(1.8, b.e - 1.2), hi = b.t + 0.8, P = [], nb = near(i, 4).map((j) => buildings[j].r);
    for (let k = 0; k < q.p.length; k += 4) {
      const gr = q.g[q.p[k + 3]]; if (gr == null) continue; const x = q.p[k], z = q.p[k + 1], h = q.p[k + 2] - gr; if (h < lo || h > hi) continue;
      if (b.rp && !b.rp.some((p) => Math.abs(Math.min(...p.q.map((a) => a[0] * (x - ox) + a[1] * (z - oz) + a[2])) - h) < 0.7)) continue;
      P.push(x, z);
    }
    const out = [], sg = area(b.r) > 0 ? 1 : -1, eave = b.s && b.s !== 'dome' && !b.c ? 0.4 : 0.1;
    b.r.forEach((a, k) => {
      const c = b.r[(k + 1) % b.r.length], L = Math.hypot(c[0] - a[0], c[1] - a[1]); if (L < 2.5) return;
      const nx = (sg * (c[1] - a[1])) / L, nz = (-sg * (c[0] - a[0])) / L, mx = (a[0] + c[0]) / 2, mz = (a[1] + c[1]) / 2;
      if (nb.some((r) => [0.6, 1.8].some((d) => pip(mx + nx * d, mz + nz * d, r)))) return; // granne utanför
      const s = edgeEnd(P, a, c, nx, nz, L); if (s != null) out.push({ k, nx, nz, L, s: s - eave });
    });
    return out;
  });
  const D = []; let moved = 0, adj = 0, res0 = [], res1 = [];
  const solve = (es) => {
    let d = [0, 0];
    for (let it = 0; it < 12; it++) {
      let a = 1.5, b = 0, c = 1.5, p = 0, q = 0; // svag fjäder mot noll
      for (const e of es) { const r = e.s - e.nx * d[0] - e.nz * d[1], w = Math.min(e.L, 25) / (1 + (r / 0.5) ** 2); a += w * e.nx * e.nx; b += w * e.nx * e.nz; c += w * e.nz * e.nz; p += w * e.nx * e.s; q += w * e.nz * e.s; }
      const det = a * c - b * b; d = [(c * p - b * q) / det, (a * q - b * p) / det];
    }
    return d;
  };
  const glob = solve(E.flat().slice(0, 4000));
  for (const g of G.values()) {
    const es = g.flatMap((i) => E[i]); if (es.length < 2) continue;
    const [dx, dz] = solve(es).map(r2); if (Math.hypot(dx, dz) > 4) continue;
    for (const e of es) { res0.push(Math.abs(e.s)); e.s -= e.nx * dx + e.nz * dz; }
    D.push([Math.hypot(dx, dz), dx, dz]);
    for (const i of g) {
      const b = buildings[i]; b.k0 = keyOf(b); orig[b.k0] = { r: structuredClone(b.r), ...(b.ho ? { ho: structuredClone(b.ho) } : {}) };
      for (const r of [b.r, ...(b.ho || [])]) for (const p of r) { p[0] = r2(p[0] + dx); p[1] = r2(p[1] + dz); }
      moved++;
      // Enskilda sidor
      const off = new Float64Array(b.r.length); let any = false; for (const e of E[i]) if (Math.abs(e.s) > 0.2 && Math.abs(e.s) < 2.6) { off[e.k] = e.s; any = true; }
      if (any && b.r.length <= 24) {
        const R = b.r, m = R.length, sg = area(R) > 0 ? 1 : -1, N = R.map((a, k) => { const c = R[(k + 1) % m], L = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1; return [(sg * (c[1] - a[1])) / L, (-sg * (c[0] - a[0])) / L]; });
        const nr = R.map((p, k) => { const j = (k + m - 1) % m, A = N[j], B = N[k], det = A[0] * B[1] - A[1] * B[0]; if (Math.abs(det) < 0.5) { const o = (off[j] + off[k]) / 2; return [r2(p[0] + ((A[0] + B[0]) / 2) * o), r2(p[1] + ((A[1] + B[1]) / 2) * o)]; } return [r2(p[0] + (off[j] * B[1] - off[k] * A[1]) / det), r2(p[1] + (A[0] * off[k] - B[0] * off[j]) / det)]; });
        const ok = nr.every((p, k) => { const q = nr[(k + 1) % m], a = R[k], c = R[(k + 1) % m]; return (q[0] - p[0]) * (c[0] - a[0]) + (q[1] - p[1]) * (c[1] - a[1]) > 0; }) && Math.abs(area(nr) / area(R) - 1) < 0.45;
        if (ok) { b.r = nr; adj++; for (const e of E[i]) if (off[e.k]) e.s = 0; }
      }
    }
    for (const e of es) res1.push(Math.abs(e.s));
  }
  const s = D.map((v) => v[0]).sort((a, b) => a - b), md = (a, f = 0.5) => [...a].sort((p, q) => p - q)[(a.length * f) | 0]?.toFixed(2);
  await writeFile(fo, JSON.stringify(orig));
  console.log(`Lägen mot laserdata: ${moved} av ${n} hus flyttade (median ${md(s)} m, 90 % ${md(s, 0.9)} m, medel ${glob.map((v) => v.toFixed(2))}), ${adj} hus fick justerade sidor; väggfel median ${md(res0)} → ${md(res1)} m, 90 % ${md(res0, 0.9)} → ${md(res1, 0.9)} m (${res0.length} sidor)`);
  return moved;
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  await import('./lm-login.mjs');
  const f = new URL('../data/umea.json', import.meta.url), d = JSON.parse(await readFile(f, 'utf8'));
  await alignBuildings({ ORIGIN: d.origin, LIM: d.bounds, buildings: d.buildings, cacheDir: new URL('./.cache/lm/', import.meta.url) });
  await writeFile(f, JSON.stringify(d));
}
