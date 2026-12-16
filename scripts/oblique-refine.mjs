// Riktar in kommunens snedbilder direkt mot husmodellens takkanter (ur laserdata). Startvärden är de
// kameror som oblique-cam.mjs löst mot ortofotot: samma kamerarigg och flyglinje ger samma vridning.
// node scripts/oblique-refine.mjs <del> <antal delar>  → scripts/.cache/oblique/final_<del>.json
import { readFile, writeFile, readdir } from 'node:fs/promises';
import { selection, fetchPhoto, greys, project, perturb, initial, SIZE, CACHE, add, cross, norm, dot } from './oblique-cam.mjs';

const SHIFT = [0.6, 0, -0.8]; // ortofotot ligger så här mycket fel mot laserdatat
const med = (a) => [...a].sort((p, q) => p - q)[a.length >> 1];

export const inPart = (p, x, z, tol = 0.3) => { let s = 0; const k = p.c.length / 2; for (let i = 0; i < k; i++) { const j = (i + 1) % k, ex = p.c[2 * j] - p.c[2 * i], ez = p.c[2 * j + 1] - p.c[2 * i + 1], r = (ex * (z - p.c[2 * i + 1]) - ez * (x - p.c[2 * i])) / (Math.hypot(ex, ez) || 1); if (r > tol) s |= 1; if (r < -tol) s |= 2; } return s < 3; };
export const roofAt = (b, x, z) => { let h = -Infinity; for (const p of b.rp || []) if (inPart(p, x, z)) h = Math.max(h, Math.min(...p.q.map((q) => q[0] * (x - b.r[0][0]) + q[1] * (z - b.r[0][1]) + q[2]))); return h; };
export const orient = (R) => { let A = 0; R.forEach((a, i) => { const c = R[(i + 1) % R.length]; A += a[0] * c[1] - c[0] * a[1]; }); return A > 0 ? 1 : -1; };

export function roofEdges(data) {
  const segs = [];
  for (const b of data.buildings) {
    if (!b.rp || b.b > 0 || !b.k0) continue;
    const R = b.r, sg = orient(R), ov = b.s && !b.c ? 0.4 : 0.1;
    R.forEach((a, i) => {
      const c = R[(i + 1) % R.length], L = Math.hypot(c[0] - a[0], c[1] - a[1]); if (L < 5) return;
      const nx = (sg * (c[1] - a[1])) / L, nz = (-sg * (c[0] - a[0])) / L, P = [];
      for (let t = 0.6; t < L - 0.6; t += Math.max(0.6, L / 30)) { const x = a[0] + ((c[0] - a[0]) * t) / L, z = a[1] + ((c[1] - a[1]) * t) / L, h = roofAt(b, x - nx * 0.15, z - nz * 0.15); if (h > 1.5) P.push([x + nx * ov, b.g + h, z + nz * ov]); }
      // Raka bitar (gavlar bryts vid nocken)
      let s = 0; for (let k = 2; k <= P.length; k++) { const br = k === P.length || Math.abs(P[k][1] - 2 * P[k - 1][1] + P[k - 2][1]) > 0.12; if (br) { if (k - s >= 5) segs.push({ P: P.slice(s, k), L: Math.hypot(P[k - 1][0] - P[s][0], P[k - 1][2] - P[s][2]) }); s = k; } }
    });
  }
  return segs;
}
const gradMap = (im) => { const n = im.w * im.h, gx = new Int16Array(n), gy = new Int16Array(n), d = im.d; for (let y = 1; y < im.h - 1; y++) for (let x = 1; x < im.w - 1; x++) { const k = y * im.w + x; gx[k] = d[k + 1] - d[k - 1]; gy[k] = d[k + im.w] - d[k - im.w]; } return { ...im, gx, gy }; };
const at = (g, u, v) => { const x = (u / g.s) | 0, y = (v / g.s) | 0; return u < 0 || v < 0 || x >= g.w || y >= g.h ? -1 : y * g.w + x; };

function projected(c, segs, m = 60) {
  const out = [];
  for (const s of segs) {
    const a = project(c, s.P[0]); if (!a || a[0] < m || a[1] < m || a[0] > c.w - m || a[1] > c.h - m) continue;
    const b = project(c, s.P.at(-1)), l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < 50) continue;
    out.push({ s, q: s.P.map((p) => project(c, p)), n: [-(b[1] - a[1]) / l, (b[0] - a[0]) / l], l });
  }
  return out;
}
const str = (g, p, du, dv) => { let m = 0, n = 0; for (const q of p.q) { const k = at(g, q[0] + du, q[1] + dv); if (k < 0) continue; m += g.gx[k] * p.n[0] + g.gy[k] * p.n[1]; n++; } return n > 2 ? m / n : 0; };

function solve6(A) { const n = A.length; for (let a = 0; a < n; a++) { let p = a; for (let r = a + 1; r < n; r++) if (Math.abs(A[r][a]) > Math.abs(A[p][a])) p = r; [A[a], A[p]] = [A[p], A[a]]; for (let r = 0; r < n; r++) if (r !== a) { const f = A[r][a] / A[a][a]; for (let b = a; b <= n; b++) A[r][b] -= f * A[a][b]; } } return A.map((r, i) => r[n] / r[i]); }

export function refine(c, im, segs) {
  const g12 = gradMap(im[12]), g4 = gradMap(im[4]);
  // Förskjutning i bilden, grovt
  let pr = projected(c, segs, 0); if (pr.length < 25) return null;
  const R = 36, sc = []; const sub = pr.length > 700 ? pr.filter((_, i) => i % Math.ceil(pr.length / 700) === 0) : pr;
  let best = [-1, 0, 0]; for (let a = -R; a <= R; a++) for (let b = -R; b <= R; b++) { let s = 0; for (const p of sub) s += Math.min(45, Math.abs(str(g12, p, a * 8, b * 8))); sc.push(s); if (s > best[0]) best = [s, a * 8, b * 8]; }
  sc.sort((a, b) => a - b); const peak = (best[0] - sc[sc.length >> 1]) / (sc[(sc.length * 0.84) | 0] - sc[sc.length >> 1] || 1);
  // Bildförskjutningen blir en vridning
  { const F = norm(add(add(c.F, c.R, -best[1] / c.f), c.U, best[2] / c.f)), Rr = norm(cross(F, c.U)); c = { ...c, F, R: Rr, U: cross(Rr, F) }; }
  // Kant för kant: mät avståndet vinkelrätt mot kanten, minsta kvadrat över läge + vridning
  let rms = 0, used = 0;
  for (const rad of [56, 40, 28, 18, 14, 12]) {
    pr = projected(c, segs); const M = [], step = 3;
    for (const p of pr) { let b = [0, 0], prof = []; for (let d = -rad; d <= rad; d += step) { const v = Math.abs(str(g4, p, p.n[0] * d, p.n[1] * d)); prof.push(v); if (v > b[0]) b = [v, d]; } if (b[0] < 14) continue; const mean = prof.reduce((x, y) => x + y, 0) / prof.length; if (b[0] < 1.8 * mean) continue; M.push({ p, d: b[1], w: Math.min(4, p.l / 150) }); }
    if (M.length < 20) return null;
    let q = [0, 0, 0, 0, 0, 0]; const H = [0.5, 0.5, 0.5, 1e-5, 1e-5, 1e-5], sig = [1.5, 1.5, 1.5, 0.003, 0.003, 0.003], cs = H.map((h, i) => perturb(c, H.map((_, j) => (i === j ? h : 0))));
    for (const m of M) { const mid = m.p.s.P[m.p.s.P.length >> 1], q0 = project(c, mid); m.J = cs.map((k, i) => { const z = project(k, mid); return ((z[0] - q0[0]) * m.p.n[0] + (z[1] - q0[1]) * m.p.n[1]) / H[i]; }); }
    let k = rad / 2;
    for (let it = 0; it < 12; it++) {
      const r = M.map((m) => m.J.reduce((s, j, i) => s + j * q[i], 0) - m.d), md = med(r.map(Math.abs)); k = Math.max(5, md * 2);
      const A = Array.from({ length: 6 }, () => new Float64Array(7)); M.forEach((m, n) => { const w = m.w / (1 + (r[n] / k) ** 2) ** 2; for (let a = 0; a < 6; a++) { for (let b = 0; b < 6; b++) A[a][b] += w * m.J[a] * m.J[b]; A[a][6] += w * m.J[a] * m.d; } });
      for (let a = 0; a < 6; a++) A[a][a] += (k / sig[a]) ** 2; q = solve6(A); const g = r.filter((v) => Math.abs(v) < 12); used = g.length / M.length; rms = med(r.map(Math.abs));
    }
    c = perturb(c, q); c = { ...c, R: norm(cross(c.F, c.U)) }; c.U = cross(c.R, c.F);
  }
  pr = projected(c, segs); const fin = pr.reduce((s, p) => s + Math.min(45, Math.max(...[-4, 0, 4].map((d) => Math.abs(str(g4, p, p.n[0] * d, p.n[1] * d))))), 0) / pr.length;
  return { c, peak, rms, used, edges: pr.length, score: fin, shift: best.slice(1) };
}

if (process.argv[1]?.endsWith('oblique-refine.mjs')) {
  const [, , k = 0, n = 1, only] = process.argv, data = JSON.parse(await readFile(new URL('../data/umea.json', import.meta.url), 'utf8'));
  const sel = await selection(data), segs = roofEdges(data), solved = {};
  for (const f of await readdir(CACHE)) if (/^cams_\d+\.json$/.test(f)) Object.assign(solved, JSON.parse(await readFile(new URL(f, CACHE), 'utf8')));
  // Riggen: läge och vridning i flygriktningens system, median per kamera (och flyglinje)
  const rel = {}, byName = new Map(sel.map((s) => [s.name, s]));
  for (const [name, r] of Object.entries(solved)) {
    const s = byName.get(name); if (!s || !r.ok || r.n < 25) continue;
    const i = initial(s.e, s.cam), h = s.e.hd, d = [r.c.C[0] - s.e.x, 0, r.c.C[2] - s.e.z], v = [dot(d, h), r.c.C[1], dot(d, cross(h, [0, 1, 0])), ...[r.c.F, r.c.U].flatMap((q) => [dot(q, i.R), dot(q, i.U), dot(q, i.F)])];
    for (const key of [s.cam, s.cam + s.e.line]) (rel[key] ||= []).push(v);
  }
  const start = (s) => { const L = rel[s.cam + s.e.line], l = L?.length >= 2 ? L : rel[s.cam], v = l[0].map((_, i) => med(l.map((q) => q[i]))), i = initial(s.e, s.cam), h = s.e.hd, r = cross(h, [0, 1, 0]), mk = (a) => add(add(i.R.map((x) => x * a[0]), i.U, a[1]), i.F, a[2]), F = norm(mk(v.slice(3, 6))), R = norm(cross(F, mk(v.slice(6, 9)))); return { ...i, C: [s.e.x + h[0] * v[0] + r[0] * v[2], v[1], s.e.z + h[2] * v[0] + r[2] * v[2]], F, R, U: cross(R, F) }; };
  const f = new URL(`final_${k}.json`, CACHE); let out = {}; if (!only) try { out = JSON.parse(await readFile(f, 'utf8')); } catch { /* nytt */ }
  let cnt = 0;
  for (const s of sel.filter((s, i) => i % n == k)) {
    if (out[s.name]) continue; if (only && cnt >= +only) break; cnt++;
    const buf = await fetchPhoto(s.e.cams[s.cam]); if (!buf) continue;
    const im = await greys(buf, SIZE[s.cam][0]), own = solved[s.name]?.ok ? solved[s.name].c : null;
    const tries = [own, start(s)].filter(Boolean).map((c) => refine({ ...c, C: add(c.C, SHIFT) }, im, segs)).filter(Boolean).sort((a, b) => b.score - a.score), r = tries[0];
    out[s.name] = r ? { cam: s.cam, e: s.e.n, line: s.e.line, ...r } : { fail: 1 };
    console.log(s.name.slice(6, 15), s.cam, r ? `kanter ${r.edges} topp ${r.peak.toFixed(1)} inom ${(r.used * 100) | 0}% rest ${r.rms.toFixed(1)} px poäng ${r.score.toFixed(1)} flytt ${r.shift} H ${r.c.C[1] | 0}` : 'misslyckades', own ? '' : '(ny)');
    if (cnt % 10 === 0 && !only) await writeFile(f, JSON.stringify(out));
  }
  await writeFile(only ? new URL('final_test.json', CACHE) : f, JSON.stringify(out)); console.log('klart');
}
