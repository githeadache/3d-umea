// Kameralägen för Umeå kommuns snedbilder (Flygfoton över Umeå 2019, CC0).
// Bilderna saknar läge och riktning; här räknas de fram: ett startvärde ur flyglinjens geometri,
// sedan passning av marken i fotot mot Lantmäteriets ortofoto (data/ortho) och markhöjdmodellen.
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import sharp from 'sharp';
import { loadDTM } from './lm-dtm.mjs';
import { bboxOf, pip } from './lm-buildings.mjs';

export const CACHE = new URL('./.cache/oblique/', import.meta.url), LM = new URL('./.cache/lm/', import.meta.url);
const UA = { 'User-Agent': 'umea-drone-vr/0.7' };
export const add = (a, b, s = 1) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const rot = (v, w) => { const t = Math.hypot(...w); if (t < 1e-12) return v; const k = w.map((x) => x / t), c = Math.cos(t), s = Math.sin(t), x = cross(k, v), d = dot(k, v) * (1 - c); return [v[0] * c + x[0] * s + k[0] * d, v[1] * c + x[1] * s + k[1] * d, v[2] * c + x[2] * s + k[2] * d]; };

// Kamera: { C, R (höger), U (upp), F (framåt), f, w, h }
export const project = (c, p) => { const d = [p[0] - c.C[0], p[1] - c.C[1], p[2] - c.C[2]], z = dot(d, c.F); return z > 1 ? [c.w / 2 + (c.f * dot(d, c.R)) / z, c.h / 2 - (c.f * dot(d, c.U)) / z] : null; };
const ray = (c, u, v) => norm(add(add(c.F, c.R, (u - c.w / 2) / c.f), c.U, -(v - c.h / 2) / c.f));
export const perturb = (c, q) => ({ ...c, C: [c.C[0] + q[0], c.C[1] + q[1], c.C[2] + q[2]], R: rot(c.R, [q[3], q[4], q[5]]), U: rot(c.U, [q[3], q[4], q[5]]), F: rot(c.F, [q[3], q[4], q[5]]), f: c.f * (1 + (q[6] || 0)) });

export async function index() {
  let d; const f = new URL('index.json', CACHE); await mkdir(CACHE, { recursive: true });
  try { d = JSON.parse(await readFile(f, 'utf8')); } catch {
    d = await (await fetch('https://opendata.umea.se/api/explore/v2.1/catalog/datasets/flygfoton-over-umea/exports/json', { headers: UA })).json();
    await writeFile(f, JSON.stringify(d));
  }
  return d;
}
// Exponeringar: nr → { line, x, z (nadirpunkt), hd (flygriktning), cams: { Cam4B: {...} } }
export async function exposures(ORIGIN) {
  const kz = (Math.PI / 180) * 6378137, kx = kz * Math.cos((ORIGIN.lat * Math.PI) / 180), by = new Map();
  for (const q of await index()) {
    const [, line, n, , cam] = q.bildnamn.split('_');
    if (!by.has(n)) by.set(n, { n: +n, line, cams: {} });
    by.get(n).cams[cam] = { name: q.bildnamn, url: q.hogupplost_jpg, x: (q.geopoint.lon - ORIGIN.lon) * kx, z: -(q.geopoint.lat - ORIGIN.lat) * kz };
  }
  const lines = new Map();
  for (const e of by.values()) { if (!e.cams.Cam0N) continue; e.x = e.cams.Cam0N.x; e.z = e.cams.Cam0N.z; if (!lines.has(e.line)) lines.set(e.line, []); lines.get(e.line).push(e); }
  for (const l of lines.values()) { l.sort((a, b) => a.n - b.n); const a = l[0], b = l.at(-1), hd = norm([b.x - a.x, 0, b.z - a.z]); for (const e of l) e.hd = hd; }
  return [...by.values()].filter((e) => e.hd);
}
export async function fetchPhoto(cam) {
  const f = new URL(cam.name + '.jpg', CACHE);
  try { return await readFile(f); } catch { /* hämtas */ }
  for (let t = 0; ; t++) {
    try {
      const r = await fetch(cam.url, { headers: UA, signal: AbortSignal.timeout(180000) });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const b = Buffer.from(await r.arrayBuffer()), tmp = new URL(cam.name + '.tmp', CACHE);
      await writeFile(tmp, b); await rename(tmp, f); return b;
    } catch (e) { if (t > 3) throw e; await new Promise((s) => setTimeout(s, 3000 * (t + 1))); }
  }
}

export const SIZE = { Cam0N: [13470, 8670], Cam4B: [10300, 7700], Cam7F: [10300, 7700], Cam5R: [7700, 10300], Cam6L: [7700, 10300] };
// Startvärde. rig: uppmätta avvikelser per kamera (höjd, brännvidd, vridning)
export function initial(e, cam, rig = {}) {
  const up = [0, 1, 0], h = e.hd, r = cross(h, up), dir = { Cam7F: h, Cam4B: h.map((v) => -v), Cam5R: r, Cam6L: r.map((v) => -v), Cam0N: h }[cam], [w, hh] = SIZE[cam], s = Math.SQRT1_2;
  const F = cam === 'Cam0N' ? [0, -1, 0] : norm([dir[0] * s, -s, dir[2] * s]), U = cam === 'Cam0N' ? dir : norm([dir[0] * s, s, dir[2] * s]), R = cross(F, U);
  const c = { C: [e.x, rig.H ?? 1105, e.z], F, U, R, f: rig.f ?? (cam === 'Cam0N' ? 15385 : 23077), w, h: hh };
  return c;
}

// ---------- Underlag: ortofoto i gråskala, markhöjd, och en mask över fri mark ----------
export async function reference(data) {
  const m = data.ortho2, P = 1024, W = m.nx * P, H = m.nz * P, f = new URL('ref.bin', CACHE);
  let g; try { g = await readFile(f); } catch {
    g = Buffer.alloc(W * H);
    for (let j = 0; j < m.nz; j++) for (let i = 0; i < m.nx; i++) {
      const b = await sharp(await readFile(new URL(`../data/ortho/t_${i}_${j}.webp`, import.meta.url))).resize(P, P).greyscale().raw().toBuffer();
      for (let y = 0; y < P; y++) b.copy(g, ((j * P + y) * W) + i * P, y * P, (y + 1) * P);
    }
    await writeFile(f, g);
  }
  const dtm = await loadDTM({ ORIGIN: data.origin, LIM: data.bounds, cacheDir: LM }), lvl = data.terrain.level;
  const ground = (x, z) => { const a = Math.max(0, Math.min(dtm.w - 2, (x - dtm.x0) / dtm.res)), b = Math.max(0, Math.min(dtm.h - 2, (z - dtm.z0) / dtm.res)), i = a | 0, j = b | 0, u = a - i, v = b - j, k = j * dtm.w + i, d = dtm.d; const y = (d[k] * (1 - u) + d[k + 1] * u) * (1 - v) + (d[k + dtm.w] * (1 - u) + d[k + dtm.w + 1] * u) * v - lvl; return Number.isFinite(y) ? y : 0; };
  // Ytmodell 1 m: höjd över marken för hus (hela fotavtrycket) och träd
  const L = data.bounds, sx0 = Math.floor(L.x0), sz0 = Math.floor(L.z0), sw = Math.ceil(L.x1) - sx0, sh = Math.ceil(L.z1) - sz0, over = new Uint8Array(sw * sh);
  const can = await readFile(new URL('canopy_v1.bin', LM)); for (let k = 0; k < sw * sh; k++) over[k] = Math.round(can[k] / 6);
  for (const b of data.buildings) { const bb = bboxOf(b.r); for (let j = Math.max(0, Math.floor(bb.z0 - sz0)); j <= Math.min(sh - 1, bb.z1 - sz0); j++) for (let i = Math.max(0, Math.floor(bb.x0 - sx0)); i <= Math.min(sw - 1, bb.x1 - sx0); i++) if (pip(sx0 + i + 0.5, sz0 + j + 0.5, b.r)) over[j * sw + i] = Math.max(over[j * sw + i], Math.min(255, Math.ceil(b.t))); }
  const above = (x, z) => { const i = Math.floor(x - sx0), j = Math.floor(z - sz0); return i < 0 || j < 0 || i >= sw || j >= sh ? 0 : over[j * sw + i]; };
  return { W, H, x0: m.x0, z0: m.z0, rx: m.sx / W, rz: m.sz / H, g, ground, above, bounds: L };
}
// Skärning mellan en siktstråle och marken
export function hitGround(ref, c, u, v) {
  const d = ray(c, u, v); if (d[1] > -0.05) return null;
  let t = (c.C[1] - 10) / -d[1];
  for (let i = 0; i < 6; i++) { const p = add(c.C, d, t); t += (p[1] - ref.ground(p[0], p[2])) / -d[1]; }
  const p = add(c.C, d, t); return [p[0], ref.ground(p[0], p[2]), p[2]];
}

// Gråbilder i två upplösningar. s = skala (fotopixel per bildpunkt)
export async function greys(buf, w) {
  const mk = async (s) => { const { data, info } = await sharp(buf, { limitInputPixels: false }).resize(Math.round(w / s)).greyscale().raw().toBuffer({ resolveWithObject: true }); return { d: data, w: info.width, h: info.height, s: w / info.width }; };
  return { 12: await mk(12), 4: await mk(4) };
}
const samp = (im, u, v) => { const x = u / im.s - 0.5, y = v / im.s - 0.5; if (x < 0 || y < 0 || x >= im.w - 1 || y >= im.h - 1) return -1; const i = x | 0, j = y | 0, a = x - i, b = y - j, k = j * im.w + i; return (im.d[k] * (1 - a) + im.d[k + 1] * a) * (1 - b) + (im.d[k + im.w] * (1 - a) + im.d[k + im.w + 1] * a) * b; };

// Passar en ruta mark (n × n punkter à step m) mot ortofotot, sökning ± S m. → [dx, dz, ncc] eller null
function matchPatch(ref, c, im, X, n, step, S) {
  const T = [], idx = [], V = norm([c.C[0] - X[0], c.C[1] - X[1], c.C[2] - X[2]]), hl = Math.hypot(V[0], V[2]) || 1e-6;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = X[0] + (i - n / 2) * step, z = X[2] + (j - n / 2) * step;
    if (ref.above(x, z) > 1) continue;
    let occ = false; for (let s = 2; s < 40; s += 2) if (ref.above(x + (V[0] / hl) * s, z + (V[2] / hl) * s) > (s * V[1]) / hl) { occ = true; break; }
    if (occ) continue;
    const q = project(c, [x, ref.ground(x, z), z]); if (!q) continue;
    const g = samp(im, q[0], q[1]); if (g < 0) continue;
    T.push(g); idx.push(i, j);
  }
  const N = T.length; if (N < n * n * 0.25) return null;
  let mt = 0; for (const v of T) mt += v; mt /= N; let vt = 0; for (let k = 0; k < N; k++) { T[k] -= mt; vt += T[k] * T[k]; } if (vt / N < 60) return null;
  const R = Math.round(S / step), M = n + 2 * R, A = new Float32Array(M * M);
  for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) { const a = Math.round((X[0] + (i - n / 2 - R) * step - ref.x0) / ref.rx - 0.5), b = Math.round((X[2] + (j - n / 2 - R) * step - ref.z0) / ref.rz - 0.5); if (a < 1 || b < 1 || a >= ref.W - 1 || b >= ref.H - 1) return null; const k = b * ref.W + a; A[j * M + i] = step > 0.8 ? (ref.g[k] * 2 + ref.g[k - 1] + ref.g[k + 1] + ref.g[k - ref.W] + ref.g[k + ref.W]) / 6 : ref.g[k]; }
  const D = 2 * R + 1, sc = new Float32Array(D * D); let best = -1, bi = 0;
  const off = new Int32Array(N); for (let k = 0; k < N; k++) off[k] = idx[2 * k + 1] * M + idx[2 * k];
  for (let b = 0; b < D; b++) for (let a = 0; a < D; a++) {
    const o = b * M + a; let s = 0, ss = 0, st = 0;
    for (let k = 0; k < N; k++) { const v = A[o + off[k]]; s += v; ss += v * v; st += v * T[k]; }
    const va = ss - (s * s) / N, r = va > 1 ? st / Math.sqrt(va * vt) : 0; sc[b * D + a] = r; if (r > best) { best = r; bi = b * D + a; }
  }
  const a = bi % D, b = (bi / D) | 0; if (a < 1 || b < 1 || a >= D - 1 || b >= D - 1) return null;
  let sec = -1; for (let y = 0; y < D; y++) for (let x = 0; x < D; x++) if (Math.hypot(x - a, y - b) > 5 && sc[y * D + x] > sec) sec = sc[y * D + x];
  const par = (l, m, r) => { const q = l - 2 * m + r; return q < 0 ? (0.5 * (l - r)) / q : 0; };
  return [(a - R + par(sc[bi - 1], best, sc[bi + 1])) * step, (b - R + par(sc[bi - D], best, sc[bi + D])) * step, best, best - sec];
}

// Robust resektion: obs = [{ u, v, X }]. free = antal fria parametrar (6, eller 7 med brännvidd)
export function resect(c, obs, free = 6, prior = 1) {
  const S = [300, 300, 300, 0.02, 0.02, 0.02, 0.01].map((v) => v * prior); let med = 1e9;
  for (let it = 0; it < 25; it++) {
    const res = obs.map((o) => { const q = project(c, o.X); return q ? [q[0] - o.u, q[1] - o.v] : [1e4, 1e4]; }), e = res.map((r) => Math.hypot(...r)), s = [...e].sort((a, b) => a - b);
    med = s[s.length >> 1]; const k = Math.max(4, med * 1.5), A = Array.from({ length: free }, () => new Float64Array(free + 1));
    const H = [0.5, 0.5, 0.5, 1e-5, 1e-5, 1e-5, 1e-5].slice(0, free), cs = H.map((h, i) => perturb(c, H.map((_, j) => (i === j ? h : 0))));
    obs.forEach((o, n) => {
      const w = 1 / (1 + (e[n] / k) ** 2) ** 2, q0 = project(c, o.X); if (!q0) return;
      const J = cs.map((cc, i) => { const q = project(cc, o.X); return [(q[0] - q0[0]) / H[i], (q[1] - q0[1]) / H[i]]; });
      for (let a = 0; a < free; a++) { for (let b = 0; b < free; b++) A[a][b] += w * (J[a][0] * J[b][0] + J[a][1] * J[b][1]); A[a][free] -= w * (J[a][0] * res[n][0] + J[a][1] * res[n][1]); }
    });
    for (let a = 0; a < free; a++) A[a][a] += (k / S[a]) ** 2;
    for (let a = 0; a < free; a++) { let p = a; for (let r = a + 1; r < free; r++) if (Math.abs(A[r][a]) > Math.abs(A[p][a])) p = r; [A[a], A[p]] = [A[p], A[a]]; for (let r = 0; r < free; r++) if (r !== a) { const f = A[r][a] / A[a][a]; for (let b = a; b <= free; b++) A[r][b] -= f * A[a][b]; } }
    const q = A.map((r, i) => r[free] / r[i]); c = perturb(c, q);
    if (Math.hypot(q[0], q[1], q[2]) < 0.01) break;
  }
  c = { ...c, R: cross(c.F, c.U) };
  const e = obs.map((o) => { const q = project(c, o.X); return q ? Math.hypot(q[0] - o.u, q[1] - o.v) : 1e4; });
  return { c, e, med: [...e].sort((a, b) => a - b)[e.length >> 1] };
}

export function observe(ref, c, im, { nu, nv, n, step, S, min }) {
  const obs = [];
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const X = hitGround(ref, c, ((i + 0.5) / nu) * c.w, ((j + 0.5) / nv) * c.h); if (!X) continue;
    if (X[0] < ref.bounds.x0 + 40 || X[0] > ref.bounds.x1 - 40 || X[2] < ref.bounds.z0 + 40 || X[2] > ref.bounds.z1 - 40) continue;
    const m = matchPatch(ref, c, im, X, n, step, S); if (!m || m[2] < min) continue;
    const q = project(c, X); obs.push({ u: q[0], v: q[1], X: [X[0] + m[0], ref.ground(X[0] + m[0], X[2] + m[1]), X[2] + m[1]], d: m });
  }
  return obs;
}

// Slumpvisa minsta urval → den kamera som flest observationer stämmer med. tol i fotopixlar
export function ransac(c, obs, tol, iters = 400, free = 6) {
  let s = 12345; const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const W = obs.map((o) => Math.max(0.05, o.d[2]) ** 3), tot = W.reduce((a, b) => a + b, 0), pick = () => { let r = rnd() * tot; for (let i = 0; i < W.length; i++) if ((r -= W[i]) <= 0) return i; return W.length - 1; };
  const inl = (k, t) => obs.filter((o) => { const q = project(k, o.X); return q && Math.hypot(q[0] - o.u, q[1] - o.v) < t; });
  let best = null, bs = -1;
  for (let i = 0; i < iters && obs.length >= 4; i++) {
    const set = new Set(); for (let t = 0; set.size < 4 && t < 60; t++) set.add(pick()); if (set.size < 4) continue;
    const k = resect(c, [...set].map((j) => obs[j]), 6, 1).c, g = inl(k, tol), sc = g.reduce((a, o) => a + o.d[2], 0);
    if (sc > bs) { bs = sc; best = [k, g]; }
  }
  if (!best || best[1].length < 5) return null;
  let [k, g] = best; for (let i = 0; i < 3; i++) { k = resect(k, g, free, 1).c; const n = inl(k, tol); if (n.length < 5) break; g = n; }
  const r = resect(k, g, free, 1); return { ...r, inliers: g };
}

// Vilka foton som behövs: bildmitten inom området (+ marginal), var tredje–fjärde exponering längs flyglinjen
export async function selection(data) {
  const L = data.bounds, out = [], M = 260;
  for (const e of await exposures(data.origin)) for (const cam of ['Cam4B', 'Cam7F', 'Cam5R', 'Cam6L']) {
    const c = e.cams[cam]; if (!c || e.n % (cam === 'Cam4B' || cam === 'Cam7F' ? 4 : 3)) continue;
    if (c.x < L.x0 - M || c.x > L.x1 + M || c.z < L.z0 - M || c.z > L.z1 + M) continue;
    out.push({ e, cam, name: c.name });
  }
  return out;
}

// Hela kedjan för ett foto: grov sökning → fin. rig = { H, tilt, yaw } ur redan lösta foton
export function solve(ref, e, cam, im, start) {
  let c = start || initial(e, cam, { H: 1025 }), q;
  const pass = (lvl, o, tol, it) => { const ob = observe(ref, c, im[lvl], o); q = ransac(c, ob, tol, it); if (q) c = q.c; return !!q; };
  if (!pass(12, { nu: 10, nv: 10, n: 90, step: 1.6, S: start ? 60 : 130, min: 0.3 }, 60, 500)) return null;
  if (!pass(12, { nu: 12, nv: 12, n: 70, step: 1.6, S: 30, min: 0.4 }, 28, 300)) return null;
  if (!pass(4, { nu: 18, nv: 18, n: 90, step: 0.5, S: 8, min: 0.4 }, 22, 300)) return null;
  if (!pass(4, { nu: 22, nv: 22, n: 90, step: 0.5, S: 4, min: 0.4 }, 16, 300)) return null;
  const in4 = new Set(q.inliers.map((o) => (o.u > c.w / 2 ? 1 : 0) + (o.v > c.h / 2 ? 2 : 0))).size;
  return { c, n: q.inliers.length, med: q.med, spread: in4, ncc: q.inliers.reduce((a, o) => a + o.d[2], 0) / q.inliers.length };
}
// Vridning relativt startvärdet, så att lösta foton kan ge startvärden åt andra från samma kamera
export function relative(e, cam, c) { const i = initial(e, cam); return { dC: [c.C[0] - e.x, c.C[1], c.C[2] - e.z], m: [c.R, c.U, c.F].map((v) => [dot(v, i.R), dot(v, i.U), dot(v, i.F)]), hd: e.hd }; }
export function fromRelative(e, cam, r) {
  const i = initial(e, cam), mk = (m) => add(add([0, 0, 0].map((_, k) => i.R[k] * m[0]), i.U, m[1]), i.F, m[2]), F = norm(mk(r.m[2])), R = norm(cross(F, mk(r.m[1]))), U = cross(R, F);
  return { ...i, C: [e.x + r.dC[0], r.dC[1], e.z + r.dC[2]], R, U, F };
}

if (process.argv[1] && import.meta.url === (await import('node:url')).pathToFileURL(process.argv[1]).href) {
  const data = JSON.parse(await readFile(new URL('../data/umea.json', import.meta.url), 'utf8')), sel = await selection(data);
  const [, , mode, k = 0, n = 1] = process.argv;
  if (mode === 'count') { const c = {}; for (const s of sel) c[s.cam] = (c[s.cam] || 0) + 1; console.log(sel.length, c); }
  if (mode === 'fetch') {
    let i = 0, bytes = 0; const t = Date.now();
    await Promise.all([0, 1, 2, 3].map(async () => { while (i < sel.length) { const s = sel[i++]; const b = await fetchPhoto(s.e.cams[s.cam]); bytes += b?.length || 0; if (i % 40 === 0) console.log(`${i}/${sel.length} ${(bytes / 1e9).toFixed(2)} GB ${((Date.now() - t) / 1000) | 0}s`); } }));
    console.log('klart', (bytes / 1e9).toFixed(2), 'GB');
  }
  if (mode === 'solve') {
    const ref = await reference(data), f = new URL(`cams_${k}.json`, CACHE); let done = {}; try { done = JSON.parse(await readFile(f, 'utf8')); } catch { /* nytt */ }
    const prior = {}; let cnt = 0;
    for (const s of sel.filter((_, i) => i % n == k)) {
      if (done[s.name]) continue;
      const buf = await fetchPhoto(s.e.cams[s.cam]); if (!buf) continue;
      const im = await greys(buf, SIZE[s.cam][0]), good = (r) => r && r.n >= 14 && r.spread >= 3;
      let r = null; const key = s.cam + s.e.line; if (prior[key]) r = solve(ref, s.e, s.cam, im, fromRelative(s.e, s.cam, prior[key]));
      if (!good(r)) { const r2 = solve(ref, s.e, s.cam, im); if (!r || (r2 && r2.n > r.n)) r = r2; }
      if (good(r)) prior[key] = relative(s.e, s.cam, r.c);
      done[s.name] = r ? { cam: s.cam, e: s.e.n, line: s.e.line, ok: good(r), ...r } : { ok: false };
      console.log(s.name, r ? `${r.n} punkter, ${r.med.toFixed(1)} px, ncc ${r.ncc.toFixed(2)}, H ${r.c.C[1] | 0}` : 'misslyckades');
      if (++cnt % 5 === 0) await writeFile(f, JSON.stringify(done));
    }
    await writeFile(f, JSON.stringify(done)); console.log('klart', k);
  }
}
