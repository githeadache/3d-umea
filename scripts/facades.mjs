// Fasadfoton: klipper ut varje vägg ur Umeå kommuns snedbilder (2019, CC0) och packar dem rutvis.
//   data/facades/f_<i>_<j>.webp + .json   samma rutnät som ortofotot
// Varje hus har en remsa per ring: väggarna i ordning runt huset, bredd = omkrets, höjd = y0–y1.
// Ordning: lm-align → lm-roofs → oblique-cam (fetch, solve) → oblique-refine → facades
import { readFile, writeFile, mkdir, readdir, rm } from 'node:fs/promises';
import sharp from 'sharp';
import { selection, reference, project, fetchPhoto, CACHE } from './oblique-cam.mjs';
import { roofAt, orient } from './oblique-refine.mjs';
import { bboxOf, pip, keyOf } from './lm-buildings.mjs';
import { nearPoints } from './lm-points.mjs';

const OUT = new URL('../data/facades/', import.meta.url), FD = new URL('../data/umea.json', import.meta.url);
const data = JSON.parse(await readFile(FD, 'utf8')), L = data.bounds, B = data.buildings;
const only = process.argv[2] ? process.argv[2].split(',').map(Number) : null; // x,z,radie: bara ett område (prov)
const r2 = (v) => Math.round(v * 100) / 100, med = (a) => a.sort((p, q) => p - q)[a.length >> 1];

// Kameror
const cams = []; { const sel = new Map((await selection(data)).map((s) => [s.name, s]));
  for (const f of await readdir(CACHE)) if (/^final_\d+\.json$/.test(f)) for (const [name, r] of Object.entries(JSON.parse(await readFile(new URL(f, CACHE), 'utf8')))) if (!r.fail && r.score > 20 && r.used > 0.8 && r.peak > 3 && r.edges > 30) cams.push({ name, c: r.c, s: sel.get(name) }); }

// Ytmodell 0,5 m över marken: hus (ur takytorna) och träd
const ref = await reference(data), S = 0.5, W = Math.ceil((L.x1 - L.x0) / S), H = Math.ceil((L.z1 - L.z0) / S), hb = new Uint8Array(W * H);
for (const b of B) { const q = bboxOf(b.r); for (let j = Math.max(0, Math.floor((q.z0 - L.z0) / S)); j <= Math.min(H - 1, (q.z1 - L.z0) / S); j++) for (let i = Math.max(0, Math.floor((q.x0 - L.x0) / S)); i <= Math.min(W - 1, (q.x1 - L.x0) / S); i++) { const x = L.x0 + (i + 0.5) * S, z = L.z0 + (j + 0.5) * S; if (!pip(x, z, b.r)) continue; const h = roofAt(b, x, z), v = Math.min(255, Math.round((h > 0 ? h : b.e) * 4)); if (v > hb[j * W + i]) hb[j * W + i] = v; } }
const can = await readFile(new URL('./.cache/lm/canopy_v1.bin', import.meta.url)), cx0 = Math.floor(L.x0), cz0 = Math.floor(L.z0), cw = Math.ceil(L.x1) - cx0;
// 0 = fri sikt, 1 = träd i vägen, 2 = hus i vägen, 3 = dold bakom något tätt intill (syns aldrig)
function blocked(c, x, y, z, nx, nz) {
  const d = [c.C[0] - x, c.C[1] - y, c.C[2] - z], hl = Math.hypot(d[0], d[2]), ux = d[0] / hl, uz = d[2] / hl, up = d[1] / hl; let t = 0;
  x += nx * 0.7; z += nz * 0.7;
  for (let s = 0.3; s < 75; s += s < 12 ? 0.5 : 1) {
    const X = x + ux * s, Z = z + uz * s, Y = y + up * s, i = ((X - L.x0) / S) | 0, j = ((Z - L.z0) / S) | 0; if (i < 0 || j < 0 || i >= W || j >= H) return t;
    const h = hb[j * W + i] / 4, g = h || s > 1.5 ? ref.ground(X, Z) : 0; if (h && Y < g + h - 0.3) return s < 2.5 ? 3 : 2;
    if (!t && s > 1.5 && !h) { const q = can[((Z - cz0) | 0) * cw + ((X - cx0) | 0)] / 6; if (q > 2 && Y < g + q - 0.5 && Y > g + q * 0.2) t = 1; }
  }
  return t;
}

// Hus som inte fanns när fotona togs: taket saknas i laserskanningen 2020
const fresh = new Set(), wrongH = new Set(); {
  const rec = await nearPoints({ ORIGIN: data.origin, LIM: L, buildings: B, cacheDir: new URL('./.cache/lm/', import.meta.url) });
  for (const b of B) { const q = rec?.get(keyOf(b));
    // Hus utan uppmätta takytor: modellhöjden måste stämma med laserpunkterna, annars hamnar fel utsnitt på väggen
    if (!b.rp && !b.b && b.t > 6) { const h = []; if (q) for (let i = 0; i < q.p.length; i += 4) { const g = q.g[q.p[i + 3]]; if (g != null && pip(q.p[i], q.p[i + 1], b.r) && q.p[i + 2] - g > 2) h.push(q.p[i + 2] - g); } h.sort((x, y) => x - y); if (h.length < 20 || b.e > h[(h.length * 0.75) | 0] + 2) wrongH.add(b); }
    if (!q || q.g[0] == null || q.g[1] == null) continue; const n = [0, 0], a = [0, 0], lo = Math.max(1.8, b.e * 0.6); for (let i = 0; i < q.p.length; i += 4) { if (!pip(q.p[i], q.p[i + 1], b.r)) continue; const y = q.p[i + 3]; a[y]++; if (Math.abs(q.p[i + 2] - q.g[y] - roofAt(b, q.p[i], q.p[i + 1])) < 1.5 && q.p[i + 2] - q.g[y] > lo) n[y]++; } if (n[1] > 25 && n[0] < 0.2 * n[1]) fresh.add(b); }
  console.log(`${wrongH.size} hus har osäker höjd: ${[...wrongH].map((b) => b.n).filter(Boolean).slice(0, 12).join(', ')}`);
  console.log(`${fresh.size} hus är byggda eller ombyggda efter 2020 års skanning: inget foto`);
}

// ---------- Väggar ----------
const strips = [], walls = [];
B.forEach((b, bi) => {
  if (only && Math.hypot(b.r[0][0] - only[0], b.r[0][1] - only[1]) > only[2]) return;
  if (fresh.has(b) || wrongH.has(b)) return; // fel takhöjd ger fel utsnitt
  const P0 = { 0: 0.2, 5: 0.15, 2: 0.3 }[b.wt ?? 1] ?? 0.65, gf = (b.g || 0) + Math.max(P0, (b.gx || 0) + 0.2);
  [b.r, ...(b.ho || [])].forEach((R0, ri) => {
    if (R0.length < 3) return;
    const R = (orient(R0) > 0) === (ri === 0) ? R0.slice().reverse() : R0, es = []; let u = 0, hi = 0; // samma ordning som emitWalls
    R.forEach((a, k) => {
      const c = R[(k + 1) % R.length], l = Math.hypot(c[0] - a[0], c[1] - a[1]); if (l < 0.05) { es.push(null); return; }
      const nx = -(c[1] - a[1]) / l, nz = (c[0] - a[0]) / l; let h = 0;
      for (let q = 0; q <= 8; q++) { const x = a[0] + ((c[0] - a[0]) * q) / 8 - nx * 0.15, z = a[1] + ((c[1] - a[1]) * q) / 8 - nz * 0.15, v = roofAt(b, x, z); h = Math.max(h, v > 0 ? v : b.rp ? b.e : b.t); }
      es.push({ a, c, l, nx, nz, u, h }); u += l; hi = Math.max(hi, h);
    });
    const y0 = b.b ? b.b + gf : Math.min(b.g || 0, b.gm ?? b.g ?? 0) - 0.4, y1 = (b.rp ? b.g || 0 : gf) + hi + 0.6; if (y1 - y0 < 2 || u < 6) return;
    let res = y1 - y0 > 7 ? 10 : 9; res = Math.min(res, 4000 / u, 1000 / (y1 - y0));
    const st = { bi, ri, y0, y1, res, w: Math.ceil(u * res), h: Math.ceil((y1 - y0) * res), es, b, mask: es.map(() => 0) }; st.px = null; strips.push(st);
    es.forEach((e, k) => { if (e) walls.push({ st, e, k, top: (b.rp ? b.g || 0 : gf) + e.h }); });
  });
});
const ar = strips.reduce((s, t) => s + t.w * t.h, 0);
console.log(`${cams.length} foton, ${strips.length} remsor, ${walls.length} väggar, ${(ar / 1e6).toFixed(0)} Mpixel`);

// ---------- Välj foton ----------
const jobs = new Map(); let none = 0; const t0 = Date.now();
for (const w of walls) {
  const { e, st } = w, mx = (e.a[0] + e.c[0]) / 2, mz = (e.a[1] + e.c[1]) / 2, my = (st.y0 + w.top) / 2, cand = [];
  for (const k of cams) {
    const d = [k.c.C[0] - mx, k.c.C[1] - my, k.c.C[2] - mz]; if (Math.abs(d[0]) > 2000 || Math.abs(d[2]) > 2000) continue; const l = Math.hypot(...d), cs = (d[0] * e.nx + d[2] * e.nz) / l; if (cs < 0.22) continue;
    let ok = true; for (const p of [e.a, e.c]) for (const y of [st.y0, w.top]) { const q = project(k.c, [p[0], y, p[1]]); if (!q || q[0] < 30 || q[1] < 30 || q[0] > k.c.w - 30 || q[1] > k.c.h - 30) ok = false; }
    if (ok) cand.push({ k, cs: Math.min(0.62, cs) * (1500 / l) });
  }
  cand.sort((p, q) => q.cs - p.cs); w.c = [];
  const nx = Math.max(2, Math.min(30, Math.round(e.l / 1.2))), hh = w.top - st.y0 - 0.4, ny = Math.max(2, Math.min(16, Math.round(hh / 1.5))); w.nx = nx; w.ny = ny; w.hh = hh;
  for (const q of cand.slice(0, 7)) {
    const V = new Uint8Array(nx * ny); let f = 0, tr = 0, hid = 0;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const t = (i + 0.5) / nx, v = blocked(q.k.c, e.a[0] + (e.c[0] - e.a[0]) * t, st.y0 + 0.4 + ((j + 0.5) / ny) * hh, e.a[1] + (e.c[1] - e.a[1]) * t, e.nx, e.nz); V[j * nx + i] = v; if (!v) f++; else if (v === 1) tr++; else if (v === 3) hid++; }
    const seen = Math.max(0.2 * nx * ny, nx * ny - hid); f /= seen; tr /= seen; w.c.push({ k: q.k, V, f, tr, s: q.cs * (f + 0.35 * tr) });
  }
  w.c.sort((p, q) => q.s - p.s); w.c = w.c.filter((q) => q.f + q.tr > 0.5 && q.f > 0.3).slice(0, 3);
  if (!w.c.length) { none++; continue; }
  w.c.forEach((q, r) => { if (!jobs.has(q.k)) jobs.set(q.k, []); jobs.get(q.k).push({ w, q, r }); });
}
console.log(`${none} väggar utan fri sikt, ${jobs.size} foton behövs, ${((Date.now() - t0) / 1000) | 0} s`);

// ---------- Sampla ----------
let nph = 0, rejected = 0;
for (const [k, list] of jobs) {
  const { data: im, info } = await sharp(await fetchPhoto(k.s.e.cams[k.s.cam]), { limitInputPixels: false }).removeAlpha().raw().toBuffer({ resolveWithObject: true }), iw = info.width, ih = info.height, c = k.c;
  const lum = (u, v) => { let s = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const o = ((v | 0) + j * 2) * iw * 3 + ((u | 0) + i * 2) * 3; s += im[o] + im[o + 1] * 2 + im[o + 2]; } return s / 36; };
  const byB = new Map(); for (const j of list) { if (!byB.has(j.w.st.bi)) byB.set(j.w.st.bi, []); byB.get(j.w.st.bi).push(j); }
  for (const [bi, js] of byB) {
    // Finjustering per hus: takfot, sockel och hörn på de synliga väggarna mot kanter i fotot
    const b = B[bi], ls = [], ov = b.s && !b.c ? 0.4 : 0.05;
    for (const { w } of js) { const e = w.e, st = w.st; if (e.l < 2.5) continue; const n = Math.max(4, Math.min(24, Math.round(e.l))), add = (f, wt) => { const q = []; for (let i = 0; i < n; i++) { const p = project(c, f((i + 0.5) / n)); if (p) q.push(p); } if (q.length < 4) return; const a = q[0], z = q.at(-1), l = Math.hypot(z[0] - a[0], z[1] - a[1]); if (l > 25) ls.push({ q, n: [-(z[1] - a[1]) / l, (z[0] - a[0]) / l], wt: wt * Math.min(3, l / 100) }); };
      add((t) => { const x = e.a[0] + (e.c[0] - e.a[0]) * t, z = e.a[1] + (e.c[1] - e.a[1]) * t, h = roofAt(b, x - e.nx * 0.15, z - e.nz * 0.15); return [x + e.nx * ov, (b.g || 0) + (h > 0 ? h : b.e), z + e.nz * ov]; }, 1);
      add((t) => [e.a[0] + (e.c[0] - e.a[0]) * t, ref.ground(e.a[0] + (e.c[0] - e.a[0]) * t + e.nx * 0.2, e.a[1] + (e.c[1] - e.a[1]) * t + e.nz * 0.2), e.a[1] + (e.c[1] - e.a[1]) * t], 0.6);
      for (const p of [e.a, e.c]) add((t) => [p[0], st.y0 + 1 + (w.top - st.y0 - 1.5) * t, p[1]], 0.7); }
    let du = 0, dv = 0, q = 0;
    if (ls.length) {
      const wt = ls.reduce((s, l) => s + l.wt, 0), sc = (u, v) => { let s = 0; for (const l of ls) { let m = 0; for (const p of l.q) { const x = p[0] + u, y = p[1] + v; if (x < 12 || y < 12 || x > iw - 12 || y > ih - 12) continue; m += lum(x + l.n[0] * 4, y + l.n[1] * 4) - lum(x - l.n[0] * 4, y - l.n[1] * 4); } s += l.wt * Math.min(50, Math.abs(m / l.q.length)); } return s / wt; };
      let best = -1; const all = []; for (let u = -28; u <= 28; u += 7) for (let v = -28; v <= 28; v += 7) { const s = sc(u, v); all.push(s); const t = s * (1 - (u * u + v * v) / 6000); if (t > best) { best = t; du = u; dv = v; } }
      const [u0, v0] = [du, dv]; for (let u = -5; u <= 5; u += 2.5) for (let v = -5; v <= 5; v += 2.5) { const s = sc(u0 + u, v0 + v), t = s * (1 - ((u0 + u) ** 2 + (v0 + v) ** 2) / 6000); if (t > best) { best = t; du = u0 + u; dv = v0 + v; } }
      q = sc(du, dv) / (med(all) + 3);
      const big = js.reduce((s, j) => s + j.w.e.l, 0); if (big > 6 && (q < 1.15 || sc(du, dv) < 9)) { rejected++; for (const j of js) j.q.bad = true; continue; }
    }
    for (const { w, q } of js) {
      const e = w.e, st = w.st, r = st.res, x0 = Math.floor(e.u * r), x1 = Math.min(st.w, Math.ceil((e.u + e.l) * r)), ww = x1 - x0, hh = st.h, o = Buffer.alloc(ww * hh * 3);
      for (let y = 0; y < hh; y++) for (let x = 0; x < ww; x++) {
        let R = 0, G = 0, Bl = 0, n = 0;
        for (const [sx, sy] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {
          const t = Math.max(0, Math.min(1, ((x0 + x + sx) / r - e.u) / e.l)), Y = st.y1 - (y + sy) / r, p = project(c, [e.a[0] + (e.c[0] - e.a[0]) * t, Math.min(Y, w.top + 0.6), e.a[1] + (e.c[1] - e.a[1]) * t]), u = (p[0] + du) | 0, v = (p[1] + dv) | 0;
          if (u < 0 || v < 0 || u >= iw || v >= ih) continue; const i = (v * iw + u) * 3; R += im[i]; G += im[i + 1]; Bl += im[i + 2]; n++;
        }
        if (n) { const i = (y * ww + x) * 3; o[i] = R / n; o[i + 1] = G / n; o[i + 2] = Bl / n; }
      }
      q.o = o; q.x0 = x0; q.ww = ww;
    }
  }
  for (const j of list) if (--((j.w.left ??= { n: j.w.c.length }).n) === 0) finish(j.w);
  if (++nph % 25 === 0) console.log(`${nph}/${jobs.size} foton, ${((Date.now() - t0) / 1000) | 0} s`);
}
// Väg ihop: bästa fotot, men där ett träd eller hus skymmer tas nästa foto som ser väggen
function finish(w) {
  const c = w.c.filter((q) => q.o && !q.bad); if (c.length) {
    const { st, e } = w, A = c[0], hh = st.h, ww = A.ww, o = A.o, cell = (x, y) => { const Y = st.y1 - (y + 0.5) / st.res, j = Math.max(0, Math.min(w.ny - 1, Math.floor(((Y - st.y0 - 0.4) / w.hh) * w.ny))), i = Math.max(0, Math.min(w.nx - 1, Math.floor(((x + 0.5) / ww) * w.nx))); return j * w.nx + i; };
    for (const q of c.slice(1)) { // färganpassning på det båda ser
      const a = [0, 0, 0], b = [0, 0, 0]; let n = 0; for (let y = 0; y < hh; y += 2) for (let x = 0; x < ww; x += 2) { const k = cell(x, y); if (A.V[k] || q.V[k]) continue; const i = (y * ww + x) * 3; for (let t = 0; t < 3; t++) { a[t] += o[i + t]; b[t] += q.o[i + t]; } n++; }
      q.g = a.map((v, t) => (n > 30 ? Math.max(0.6, Math.min(1.6, v / (b[t] || 1))) : 1));
    }
    let seen = 0, dold = 0; for (let y = 0; y < hh; y++) for (let x = 0; x < ww; x++) { const k = cell(x, y); if (!A.V[k]) { seen++; continue; } if (A.V[k] === 3) dold++; const q = c.find((p, i) => i && !p.V[k]) || (A.V[k] === 2 ? c.find((p, i) => i && p.V[k] === 1) : null); if (!q) { if (A.V[k] === 1) seen += 0.5; continue; } const i = (y * ww + x) * 3; for (let t = 0; t < 3; t++) o[i + t] = Math.min(255, q.o[i + t] * q.g[t]); seen++; }
    if (seen / Math.max(1, ww * hh - dold) > 0.55) {
      // Medelfärg utan mörka fönster, och lite ljus i skuggan
      const px = []; const yt = Math.max(0, Math.round((st.y1 - w.top + 0.5) * st.res)), yb = Math.round(hh - 0.8 * st.res); for (let y = yt; y < yb; y += 2) for (let x = 0; x < ww; x += 2) { const i = (y * ww + x) * 3; px.push([o[i] * 0.3 + o[i + 1] * 0.59 + o[i + 2] * 0.11, o[i], o[i + 1], o[i + 2]]); }
      if (px.length > 8) {
        px.sort((p, q) => p[0] - q[0]); const top = px.slice((px.length * 0.5) | 0, Math.max((px.length * 0.5 | 0) + 1, (px.length * 0.9) | 0)), m = [0, 1, 2, 3].map((t) => top.reduce((s, p) => s + p[t], 0) / top.length);
        (st.col ||= []).push({ m, a: e.l * (w.top - st.y0) });
        const g = m[0] < 105 ? Math.min(1.8, (105 / Math.max(20, m[0])) ** 0.6) : 1; if (g > 1.02) for (let i = 0; i < o.length; i += 3) { o[i] = Math.min(255, o[i] * g * 1.02); o[i + 1] = Math.min(255, o[i + 1] * g); o[i + 2] = Math.min(255, o[i + 2] * g * 0.96); }
      }
      st.px ||= Buffer.alloc(st.w * st.h * 3); for (let y = 0; y < hh; y++) o.copy(st.px, (y * st.w + A.x0) * 3, y * ww * 3, (y + 1) * ww * 3); st.mask[w.k] = 1;
    }
  }
  for (const q of w.c) { q.o = null; q.V = null; }
}

// ---------- Väggfärg för avstånd och väggar utan foto ----------
let nc = 0, len = 0, lenP = 0; const cols = new Map();
for (const s of strips) { s.es.forEach((e, k) => { if (e) { len += e.l; if (s.mask[k]) lenP += e.l; } }); if (s.col && s.ri === 0) cols.set(s.bi, s.col); }
for (const [bi, col] of cols) { const mx = Math.max(...col.map((q) => q.m[0])), sun = col.filter((q) => q.m[0] > mx * 0.75 && q.a > 4); if (!sun.length) continue; const A = sun.reduce((s, q) => s + q.a, 0), m = [1, 2, 3].map((t) => sun.reduce((s, q) => s + q.m[t] * q.a, 0) / A), g = m[0] * 0.3 + m[1] * 0.59 + m[2] * 0.11 < 90 ? 1.25 : 1; B[bi].wc = '#' + m.map((v) => Math.min(250, Math.round(v * g)).toString(16).padStart(2, '0')).join(''); B[bi].wm = 1; nc++; }
console.log(`Foto på ${((100 * lenP) / len).toFixed(0)} % av vägglängden, ${rejected} hus/foto-par underkända, ${nc} hus fick uppmätt färg`);

// ---------- Packa rutvis ----------
// Väggar utan foto tas bort ur remsan
for (const s of strips) {
  if (!s.px) continue; const keep = []; let u = 0;
  s.es.forEach((e, k) => { if (e && s.mask[k]) { keep.push([e.u, e.l, u]); u += e.l; } });
  const w = Math.max(1, Math.ceil(u * s.res)), px = Buffer.alloc(w * s.h * 3); let i = 0;
  for (let x = 0; x < w; x++) { const p = (x + 0.5) / s.res; while (i < keep.length - 1 && p >= keep[i + 1][2]) i++; const [u0, l, v] = keep[i], sx = Math.min(s.w - 1, Math.floor((u0 + Math.min(l - 0.02, Math.max(0.02, p - v))) * s.res)); for (let y = 0; y < s.h; y++) { const q = (y * s.w + sx) * 3, o = (y * w + x) * 3; px[o] = s.px[q]; px[o + 1] = s.px[q + 1]; px[o + 2] = s.px[q + 2]; } }
  s.px = px; s.w = w; s.len = u;
}
await rm(OUT, { recursive: true, force: true }); await mkdir(OUT, { recursive: true });
const m = data.ortho2, tw = m.sx / m.nx, th = m.sz / m.nz, T = new Map();
for (const s of strips) { if (!s.px) continue; const [x, z] = s.b.r[0], k = Math.floor((x - m.x0) / tw) + '_' + Math.floor((z - m.z0) / th); if (!T.has(k)) T.set(k, []); T.get(k).push(s); }
let bytes = 0, mp = 0; const pages = [];
for (const [k, ss] of T) {
  // Breda remsor delas i rader om högst PW px
  const PW = 4096, G = 4, its = []; for (const s of ss) its.push({ s, w: Math.min(PW - 2 * G, s.w), h: s.h }); its.sort((a, b) => b.h - a.h);
  let x = 0, y = 0, rh = 0, page = 0; const meta = [], comps = [[]], hs = [0];
  for (const t of its) { const w = t.w + 2 * G, h = t.h + 2 * G; if (x + w > PW) { x = 0; y += rh; rh = 0; } if (y + h > 4096) { hs[page] = y + rh; page++; comps.push([]); hs.push(0); x = 0; y = 0; rh = 0; } comps[page].push({ t, x: x + G, y: y + G }); meta.push([t.s.bi, t.s.ri, page, x + G, y + G, t.w, t.h, r2(t.s.y0), r2(t.s.y1), t.s.res === 10 || t.s.res === 9 ? t.s.res : Math.round(t.s.res * 1e4) / 1e4, t.s.mask.join('')]); x += w; rh = Math.max(rh, h); hs[page] = Math.max(hs[page], y + rh); }
  const sz = [];
  for (let p = 0; p <= page; p++) {
    const ph = Math.ceil(hs[p] / 4) * 4, pw = Math.ceil(Math.max(...comps[p].map((q) => q.x + q.t.w + G)) / 4) * 4, buf = Buffer.alloc(pw * ph * 3, 120);
    for (const { t, x: X, y: Y } of comps[p]) { const s = t.s; for (let j = -G; j < s.h + G; j++) { const sy = Math.max(0, Math.min(s.h - 1, j)); for (let i = -G; i < t.w + G; i++) { const q = (sy * s.w + Math.max(0, Math.min(s.w - 1, i))) * 3, o = ((Y + j) * pw + X + i) * 3; buf[o] = s.px[q]; buf[o + 1] = s.px[q + 1]; buf[o + 2] = s.px[q + 2]; } } }
    const out = await sharp(buf, { raw: { width: pw, height: ph, channels: 3 } }).sharpen({ sigma: 0.7, m1: 0.5, m2: 1 }).webp({ quality: 62 }).toBuffer(); bytes += out.length; mp += pw * ph; sz.push([pw, ph]);
    await writeFile(new URL(`f_${k}_${p}.webp`, OUT), out);
  }
  await writeFile(new URL(`f_${k}.json`, OUT), JSON.stringify({ sz, s: meta })); pages.push(k);
}
data.facades = { t: pages }; await writeFile(FD, JSON.stringify(data));
console.log(`${pages.length} rutor, ${(bytes / 1e6).toFixed(1)} MB, ${(mp / 1e6).toFixed(0)} Mpixel, ${((Date.now() - t0) / 1000) | 0} s`);
