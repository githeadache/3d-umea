// Takytor per hus, anpassade till laserpunkterna (lm-points.mjs).
// Fotavtrycket delas i konvexa delar längs husets egna riktningar där det förklarar punkterna
// bättre (vinkelhus, trappade höjder, tillbyggnader). Varje del får den takform som passar bäst:
// platt, pulpet, sadeltak (fri nock), hel-/halvvalmat eller brutet/mansard. Resultat per hus:
//   b.rp = [{ c: [x, z, …] konvex del, q: [[A, B, C], …] plan }], höjd = min(A·dx + B·dz + C) över marken,
//   dx, dz räknat från husets första hörn (b.r[0]).
// Fristående: node scripts/lm-roofs.mjs  (uppdaterar data/umea.json)
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { keyOf, pip } from './lm-buildings.mjs';
import { roofPoints } from './lm-points.mjs';

const T = 0.8;               // tak för felet per punkt (skorstenar, träd)
const PEN = { plane: 0.02, gable: 0.025, hip: 0.01, gambrel: 0.05 };
const median = (a) => { const s = Float64Array.from(a).sort(); return s[s.length >> 1]; };

function solve3(M, y) {
  const A = M.map((r, i) => [...r, y[i]]);
  for (let c = 0; c < 3; c++) {
    let p = c; for (let r = c + 1; r < 3; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    if (Math.abs(A[p][c]) < 1e-9) return null;
    [A[c], A[p]] = [A[p], A[c]];
    for (let r = 0; r < 3; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let k = c; k < 4; k++) A[r][k] -= f * A[c][k]; }
  }
  return [A[0][3] / A[0][0], A[1][3] / A[1][1], A[2][3] / A[2][2]];
}
// Minsta kvadrat för h = a + b·f1 + c·f2 med två trimningar av avvikare
function lsq(F1, F2, H, n, iters = 2) {
  let s = null;
  for (let it = 0; it <= iters; it++) {
    let m = 0, a = 0, b = 0, aa = 0, bb = 0, ab = 0, h = 0, ah = 0, bh = 0;
    const lim = it === 0 ? Infinity : it === 1 ? 1.0 : 0.45;
    for (let i = 0; i < n; i++) {
      const x = F1[i], y = F2[i], z = H[i];
      if (s && Math.abs(s[0] + s[1] * x + s[2] * y - z) > lim) continue;
      m++; a += x; b += y; aa += x * x; bb += y * y; ab += x * y; h += z; ah += x * z; bh += y * z;
    }
    if (m < 6) return s;
    const r = solve3([[m, a, b], [a, aa, ab], [b, ab, bb]], [h, ah, bh]);
    if (!r) return s;
    s = r;
  }
  return s;
}
const evalQ = (q, x, z) => { let m = Infinity; for (const p of q) { const h = p[0] * x + p[1] * z + p[2]; if (h < m) m = h; } return m; };
function loss(q, P, n) {
  let s = 0;
  for (let i = 0; i < n; i++) { const d = Math.abs(evalQ(q, P.x[i], P.z[i]) - P.h[i]); s += d < T ? d : T; }
  return s / n;
}
const F1 = new Float64Array(60000), F2 = new Float64Array(60000);

function gable(P, n, d, t0, t1, pos) {
  const r = t0 + (t1 - t0) * pos, nx = -d[1], nz = d[0];
  for (let i = 0; i < n; i++) { const t = P.x[i] * nx + P.z[i] * nz - r; F1[i] = t < 0 ? t : 0; F2[i] = t > 0 ? -t : 0; }
  const s = lsq(F1, F2, P.h, n);
  if (!s || s[1] < 0.07 || s[2] < 0.07 || s[1] > 2.6 || s[2] > 2.6) return null;
  const [h, k1, k2] = s;
  return { h, k1, k2, r, d, q: [[k1 * nx, k1 * nz, h - k1 * r], [-k2 * nx, -k2 * nz, h + k2 * r]] };
}
const extent = (poly, nx, nz) => { let a = Infinity, b = -Infinity; for (const p of poly) { const t = p[0] * nx + p[1] * nz; a = Math.min(a, t); b = Math.max(b, t); } return [a, b]; };

// Bästa takmodell för en del. quick: grovsökning för delningsförsöken
function fit(P, n, reg, dirs, quick) {
  let best = { k: 'flat', q: [[0, 0, median(P.h.subarray(0, n))]] };
  best.l = loss(best.q, P, n); best.c = best.l;
  if (best.l < 0.05) return best;
  const tryQ = (k, q, pen, extra) => { const l = loss(q, P, n), c = l + pen; if (c < best.c) best = { k, q, l, c, ...extra }; return l; };
  for (let i = 0; i < n; i++) { F1[i] = P.x[i]; F2[i] = P.z[i]; }
  const s = lsq(F1, F2, P.h, n);
  if (s && Math.hypot(s[1], s[2]) < 1.2 && Math.hypot(s[1], s[2]) > 0.02) tryQ('plane', [[s[1], s[2], s[0]]], PEN.plane);
  let g = null;
  for (const d of dirs) {
    const [t0, t1] = extent(reg.poly, -d[1], d[0]), w = t1 - t0;
    if (w < 2.5) continue;
    const one = (pos) => {
      const m = gable(P, n, d, t0, t1, pos); if (!m) return;
      const l = loss(m.q, P, n), c = l + PEN.gable + 0.03 * Math.abs(pos - 0.5) + 0.02 * Math.min(1, Math.abs(m.k1 - m.k2));
      if (!g || c < g.c) g = { ...m, l, c, pos, t0, t1 };
    };
    for (const pos of quick ? [0.35, 0.5, 0.65] : [0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8]) one(pos);
  }
  if (g && !quick) {
    for (const st of [0.05, 0.02]) { const p0 = g.pos, d = g.d; for (const o of [-st, st, 2 * st, -2 * st]) { const [t0, t1] = [g.t0, g.t1], m = gable(P, n, d, t0, t1, p0 + o); if (!m) continue; const l = loss(m.q, P, n), c = l + PEN.gable + 0.03 * Math.abs(p0 + o - 0.5) + 0.02 * Math.min(1, Math.abs(m.k1 - m.k2)); if (c < g.c) g = { ...m, l, c, pos: p0 + o, t0, t1 }; } }
  }
  if (!g) return best;
  if (g.c < best.c) best = { k: 'gable', ...g };
  if (quick) return best;
  // Valmade gavlar: ett extra plan per ände som börjar vid takfotshöjden
  const eave = Math.min(g.h - g.k1 * (g.r - g.t0), g.h - g.k2 * (g.t1 - g.r)), [s0, s1] = extent(reg.poly, g.d[0], g.d[1]), k = (g.k1 + g.k2) / 2;
  let hip = { q: g.q, c: g.c, l: g.l, ends: 0 };
  for (const end of [0, 1]) {
    let b = null;
    for (const f of [0.7, 1, 1.4, 2.2]) for (const up of [0, 0.35]) {
      const ke = k * f, e = eave + up * (g.h - eave);
      const pl = end ? [-ke * g.d[0], -ke * g.d[1], e + ke * s1] : [ke * g.d[0], ke * g.d[1], e - ke * s0];
      const q = [...hip.q, pl], l = loss(q, P, n), c = l + PEN.gable + PEN.hip * (hip.ends + 1) + (g.c - g.l - PEN.gable);
      if (c < hip.c - 0.004 && (!b || c < b.c)) b = { q, l, c, ends: hip.ends + 1 };
    }
    if (b) hip = b;
  }
  if (hip.ends && hip.c < best.c) best = { k: 'hip', ...g, ...hip };
  // Brutet tak / mansard: branta plan från takfoten, flackt sadeltak överst
  if (g.t1 - g.t0 > 7 && g.l > 0.16) {
    const top = { x: [], z: [], h: [] }, w = g.t1 - g.t0;
    for (let i = 0; i < n; i++) { const t = -g.d[1] * P.x[i] + g.d[0] * P.z[i]; if (t > g.t0 + w * 0.25 && t < g.t1 - w * 0.25) { top.x.push(P.x[i]); top.z.push(P.z[i]); top.h.push(P.h[i]); } }
    if (top.h.length > 12) {
      const Q = { x: Float64Array.from(top.x), z: Float64Array.from(top.z), h: Float64Array.from(top.h) };
      const m = gable(Q, Q.h.length, g.d, g.t0, g.t1, 0.5), base = m ? m.q : [[0, 0, median(Q.h)]], hTop = m ? m.h : base[0][2];
      for (const ks of [1.1, 1.6, 2.4]) for (const dh of [2, 3, 4, 5]) {
        const e = hTop - dh, nx = -g.d[1], nz = g.d[0], q = [...base, [ks * nx, ks * nz, e - ks * g.t0], [-ks * nx, -ks * nz, e + ks * g.t1]];
        tryQ('gambrel', q, PEN.gambrel, { d: g.d, r: (g.t0 + g.t1) / 2, h: hTop });
        tryQ('gambrel', [...q, [ks * g.d[0], ks * g.d[1], e - ks * s0], [-ks * g.d[0], -ks * g.d[1], e + ks * s1]], PEN.gambrel + 0.01, { d: g.d, r: (g.t0 + g.t1) / 2, h: hTop });
      }
    }
  }
  return best;
}

const subset = (P, idx) => ({ x: Float64Array.from(idx, (i) => P.x[i]), z: Float64Array.from(idx, (i) => P.z[i]), h: Float64Array.from(idx, (i) => P.h[i]) });
const thin = (idx, m) => { if (idx.length <= m) return idx; const o = [], s = idx.length / m; for (let i = 0; i < m; i++) o.push(idx[(i * s) | 0]); return o; };
function clip(poly, nx, nz, o, side) { // behåll sida: side·(n·p − o) ≤ 0
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length], a = side * (p[0] * nx + p[1] * nz - o), b = side * (q[0] * nx + q[1] * nz - o);
    if (a <= 0) out.push(p);
    if ((a < 0 && b > 0) || (a > 0 && b < 0)) { const t = a / (a - b); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
  }
  return out;
}

// Husets riktningar: dominerande kantriktning + vinkelrätt, samt avvikande flyglar (> 12°)
function directions(ring) {
  const bins = new Float64Array(90);
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const ang = ((Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI + 360) % 90;
    for (let k = -3; k <= 3; k++) bins[(Math.round(ang) + k + 90) % 90] += L * (4 - Math.abs(k));
  }
  const tot = bins.reduce((s, v) => s + v, 0) / 16, dirs = [];
  for (let n = 0; n < 2; n++) {
    let b = 0; for (let i = 1; i < 90; i++) if (bins[i] > bins[b]) b = i;
    if (n && bins[b] / 4 < tot * 0.25) break;
    // Finjustera med kanterna nära riktningen
    let s = 0, w = 0;
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i], q = ring[(i + 1) % ring.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]);
      let d = ((Math.atan2(q[1] - p[1], q[0] - p[0]) * 180) / Math.PI - b) % 90; if (d > 45) d -= 90; if (d < -45) d += 90;
      if (Math.abs(d) < 5) { s += d * L; w += L; }
    }
    const a = ((b + (w ? s / w : 0)) * Math.PI) / 180;
    dirs.push([Math.cos(a), Math.sin(a)], [-Math.sin(a), Math.cos(a)]);
    for (let k = -12; k <= 12; k++) bins[(b + k + 90) % 90] = 0;
  }
  return dirs;
}

export function fitRoof(b, rec) {
  const [ox, oz] = b.r[0], ring = b.r.map((p) => [p[0] - ox, p[1] - oz]), holes = (b.ho || []).map((h) => h.map((p) => [p[0] - ox, p[1] - oz]));
  const g1 = rec.g[1] ?? rec.g[0], g0 = rec.g[0] ?? rec.g[1];
  if (g1 == null) return null;
  // Punkterna, båda skanningarna om de säger samma sak (annars har huset ändrats: bara 2026)
  const by = [[], []];
  for (let i = 0; i < rec.p.length; i += 4) {
    const yi = rec.p[i + 3], h = rec.p[i + 2] - (yi ? g1 : g0), x = rec.p[i] - ox, z = rec.p[i + 1] - oz;
    if (h < 1.8 || h > 120 || holes.some((q) => pip(x, z, q))) continue;
    by[yi].push([x, z, h]);
  }
  let pts = by[1];
  if (by[0].length > 5 && by[1].length > 5) {
    const cell = (a) => { const m = new Map(); for (const p of a) { const k = Math.round(p[0] / 2) + ',' + Math.round(p[1] / 2); if (!m.has(k)) m.set(k, []); m.get(k).push(p[2]); } return m; };
    const A = cell(by[0]), B = cell(by[1]), d = [];
    for (const [k, v] of A) if (B.has(k)) d.push(median(v) - median(B.get(k)));
    if (d.length > 3) { const m = median(d), dev = median(d.map((v) => Math.abs(v - m))); if (Math.abs(m) < 0.5 && dev < 0.3) pts = by[1].concat(by[0].map((p) => [p[0], p[1], p[2] - m])); }
  } else if (by[1].length <= 5) pts = by[0];
  if (pts.length < 14) return null;
  const P = { x: Float64Array.from(pts, (p) => p[0]), z: Float64Array.from(pts, (p) => p[1]), h: Float64Array.from(pts, (p) => p[2]) };

  const dirs = directions(ring), [ax, az] = dirs[0];
  const [u0, u1] = extent(ring, ax, az), [v0, v1] = extent(ring, -az, ax);
  const C = (u, v) => [u * ax - v * az, u * az + v * ax];
  const root = { poly: [C(u0, v0), C(u1, v0), C(u1, v1), C(u0, v1)], idx: pts.map((_, i) => i), sam: [] };
  const step = Math.max(0.5, Math.sqrt((u1 - u0) * (v1 - v0)) / 45);
  for (let u = u0 + step / 2; u < u1; u += step) for (let v = v0 + step / 2; v < v1; v += step) { const p = C(u, v); if (pip(p[0], p[1], ring) && !holes.some((h) => pip(p[0], p[1], h))) root.sam.push(p); }
  const cellA = step * step, quickFit = (r, m) => { const i = thin(r.idx, m), S = subset(P, i); return fit(S, i.length, r, dirs, true); };
  const full = (r) => { const i = thin(r.idx, 3000); r.m = fit(subset(P, i), i.length, r, dirs, false); r.A = r.sam.length * cellA; return r; };
  const verts = ring.concat(...holes);
  const parts = [], todo = [full(root)];
  while (todo.length) {
    const r = todo.pop();
    let best = null;
    if (r.m.c > 0.075 && r.A > 24 && r.idx.length > 30 && parts.length + todo.length < 30) {
      const c0 = Math.min(quickFit(r, 260).c, r.m.c) * r.A;
      for (const d of dirs) {
        const nx = -d[1], nz = d[0], [t0, t1] = extent(r.poly, nx, nz), w = t1 - t0;
        if (w < 5) continue;
        const cand = new Set(); const add = (o) => { if (o > t0 + 2.2 && o < t1 - 2.2) cand.add(Math.round(o * 2) / 2); };
        const onV = new Map();
        for (const p of verts) { const o = p[0] * nx + p[1] * nz; add(o); onV.set(Math.round(o * 2) / 2, o); }
        const nS = Math.min(20, Math.floor(w / 1.2)); for (let i = 1; i < nS; i++) add(t0 + (w * i) / nS);
        for (const key of cand) {
          const o = onV.get(key) ?? key;
          const a = { idx: [], sam: 0 }, c = { idx: [], sam: 0 };
          for (const i of r.idx) (P.x[i] * nx + P.z[i] * nz < o ? a : c).idx.push(i);
          if (a.idx.length < 10 || c.idx.length < 10) continue;
          for (const p of r.sam) (p[0] * nx + p[1] * nz < o ? a : c).sam++;
          if (a.sam * cellA < 7 || c.sam * cellA < 7) continue;
          a.poly = clip(r.poly, nx, nz, o, 1); c.poly = clip(r.poly, nx, nz, o, -1);
          const cost = quickFit(a, 160).c * a.sam * cellA + quickFit(c, 160).c * c.sam * cellA - (onV.has(key) ? 0.01 * r.A : 0);
          if (!best || cost < best.cost) best = { cost, nx, nz, o, a, c };
        }
      }
      if (best && !(c0 - best.cost > 3 + 0.03 * r.A && best.cost < 0.8 * c0)) best = null;
    }
    if (best) {
      const { nx, nz, o, a, c } = best;
      a.sam = r.sam.filter((p) => p[0] * nx + p[1] * nz < o); c.sam = r.sam.filter((p) => p[0] * nx + p[1] * nz >= o);
      todo.push(full(a), full(c));
    } else parts.push(r);
  }
  const A = parts.reduce((s, r) => s + r.A, 0) || 1, err = parts.reduce((s, r) => s + r.m.l * r.A, 0) / A;

  // Flyglar: förläng sadeltaket in i granndelens takfall tills nocken möter det (vinkelränna)
  for (const r of parts) {
    if (r.m.k !== 'gable' && r.m.k !== 'hip') continue;
    const { d, r: off, h } = r.m, nx = -d[1], nz = d[0], [s0, s1] = extent(r.poly, d[0], d[1]);
    for (const sg of [-1, 1]) {
      const s = sg < 0 ? s0 : s1, at = (e) => [d[0] * (s + sg * e) + nx * off, d[1] * (s + sg * e) + nz * off];
      const q0 = at(0.4), nb = parts.find((o) => o !== r && o.m.k !== 'flat' && pip(q0[0], q0[1], o.poly));
      if (!nb) continue;
      if (evalQ(r.m.q, ...at(-0.2)) < h - 0.3) continue; // valmad ände
      for (let e = 0.4; e < 14; e += 0.3) {
        const p = at(e); if (!pip(p[0], p[1], nb.poly)) break;
        if (evalQ(nb.m.q, p[0], p[1]) >= h) { r.ext ||= []; r.ext.push([sg, e + 0.2]); break; }
      }
    }
    for (const [sg, e] of r.ext || []) r.poly = r.poly.map((p) => { const t = p[0] * d[0] + p[1] * d[1]; return Math.abs(t - (sg < 0 ? s0 : s1)) < 0.5 ? [p[0] + d[0] * sg * e, p[1] + d[1] * sg * e] : p; });
  }
  return { err, A, n: pts.length, parts };
}

const r2 = (v) => Math.round(v * 100) / 100, r3 = (v) => Math.round(v * 1000) / 1000;
export async function roofsFromLaser({ ORIGIN, LIM, buildings, cacheDir }) {
  const rec = await roofPoints({ ORIGIN, LIM, buildings, cacheDir });
  if (!rec) return 0;
  const t = Date.now(), kinds = {}, errs = []; let n = 0, bad = 0, multi = 0;
  // Hus utan säker mätning: den uppskattade takresningen får inte bli orimligt brant (högst ~35°)
  const tame = (b) => {
    if (b.n || !b.s) return;
    const [d] = directions(b.r), [u0, u1] = extent(b.r, d[0], d[1]), [v0, v1] = extent(b.r, -d[1], d[0]), cap = 0.7 * Math.min(u1 - u0, v1 - v0) / 2;
    if (b.t - b.e > cap) b.t = Math.round((b.e + cap) * 10) / 10;
  };
  for (const b of buildings) {
    delete b.rp;
    if (b.b > 0 || /\(torn\)/.test(b.n || '') || b.s === 'dome') continue;
    const q = rec.get(keyOf(b)); if (!q) { tame(b); continue; }
    const f = fitRoof(b, q);
    if (!f) { tame(b); continue; }
    if (f.err > 0.42) { tame(b); bad++; continue; } // träd över huset eller huset ombyggt: behåll enkel form
    const [ox, oz] = b.r[0];
    b.rp = f.parts.map((p) => ({ c: p.poly.flatMap((v) => [r2(v[0] + ox), r2(v[1] + oz)]), q: p.m.q.map((v) => [r3(v[0]), r3(v[1]), r2(v[2])]) }));
    // Takfot och nock i sammandrag (skyltar, listverk, kollision)
    let top = 0, eave = 0;
    for (const p of f.parts) { let hi = -Infinity; const lo = []; for (const s of p.sam) hi = Math.max(hi, evalQ(p.m.q, s[0], s[1])); for (const s of p.poly) lo.push(evalQ(p.m.q, s[0], s[1])); top = Math.max(top, hi); if (p.A > (eave.A || 0)) eave = Object.assign(new Number(Math.max(1.8, Math.min(...lo))), { A: p.A }); }
    b.e = Math.round(+eave * 10) / 10; b.t = Math.max(b.e, Math.round(top * 10) / 10);
    const big = f.parts.reduce((m, p) => (p.A > m.A ? p : m)); b.s = { gable: 'gabled', hip: 'hipped', gambrel: 'mansard', plane: undefined, flat: undefined }[big.m.k];
    for (const p of f.parts) kinds[p.m.k] = (kinds[p.m.k] || 0) + 1;
    errs.push(f.err); n++; if (f.parts.length > 1) multi++;
  }
  errs.sort((a, b) => a - b);
  console.log(`Takytor ur laser: ${n} hus (${multi} med flera delar, ${bad} för osäkra), ${JSON.stringify(kinds)}, medelfel median ${errs[errs.length >> 1]?.toFixed(2)} m, 90 % ${errs[(errs.length * 0.9) | 0]?.toFixed(2)} m, ${((Date.now() - t) / 1000) | 0} s`);
  return n;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  await import('./lm-login.mjs');
  const f = new URL('../data/umea.json', import.meta.url), d = JSON.parse(await readFile(f, 'utf8'));
  await roofsFromLaser({ ORIGIN: d.origin, LIM: d.bounds, buildings: d.buildings, cacheDir: new URL('./.cache/lm/', import.meta.url) });
  await writeFile(f, JSON.stringify(d));
}
