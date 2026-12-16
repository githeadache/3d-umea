// Mäter fasaderna i väggutsnitten från scripts/facades.mjs (Umeå kommuns flygfoton 2019, CC0). Inga foton visas i
// världen: de är tagna snett uppifrån och får med träd, skuggor och tak. Det här skriptet läser i stället av
//   b.wc        väggfärgen (vanligaste kulören på solsidan, utan växtlighet, fönster och tak), b.wm = 1
//   b.fh        våningshöjd, ur avståndet mellan fönsterraderna
//   b.fw        [fönsteravstånd m, fönsterbredd m, underkant, överkant (andel av våningen), 1 = ljus karm]
//   b.w2        andra väggfärg, om en del av väggarna har tydligt annan kulör
//   b.wx        en siffra per väggsida (samma ordning som emitWalls): +1 = fönsterlös vägg, +2 = färgen b.w2
// Värden sätts bara när tillräckligt många fönster stämmer överens; annars gäller hustypens standard.
import { readFile, writeFile, readdir } from 'node:fs/promises';
import sharp from 'sharp';
import { roofAt, orient } from './oblique-refine.mjs';
import { floorsOf } from '../src/buildings.js';

const DIR = new URL('./.cache/strips/', import.meta.url), FD = new URL('../data/umea.json', import.meta.url);
const data = JSON.parse(await readFile(FD, 'utf8')), B = data.buildings, dbg = process.argv[2] === '--prov' ? [] : null;
const med = (a) => a.slice().sort((p, q) => p - q)[a.length >> 1], r2 = (v) => Math.round(v * 100) / 100;
const lum = (r, g, b) => r * 0.3 + g * 0.59 + b * 0.11, green = (r, g, b) => g > r * 1.06 && g > b * 1.12;
for (const b of B) { delete b.fw; delete b.wx; delete b.w2; if (b.fhm) { delete b.fh; delete b.fhm; } }

// Väggens kulör: största klungan i en grov färgrymd (ljushet + två färgaxlar), förfinad med medelvärde
function mode(px) {
  const H = new Map(); for (const [r, g, b] of px) { const l = lum(r, g, b), k = ((l / 14) | 0) * 10000 + ((r - g + 300) / 10 | 0) * 100 + ((g - b + 300) / 10 | 0); H.set(k, (H.get(k) || 0) + 1); }
  let best = 0, bk = 0; for (const [k, n] of H) { let s = n; for (const d of [1, -1, 100, -100, 10000, -10000]) s += 0.6 * (H.get(k + d) || 0); if (s > best) { best = s; bk = k; } }
  const L = ((bk / 10000) | 0) * 14 + 7, P = (((bk % 10000) / 100) | 0) * 10 - 295, Q = (bk % 100) * 10 - 295, s = [0, 0, 0]; let n = 0;
  for (const [r, g, b] of px) if (Math.abs(lum(r, g, b) - L) < 18 && Math.abs(r - g - P) < 14 && Math.abs(g - b - Q) < 14) { s[0] += r; s[1] += g; s[2] += b; n++; }
  return n ? { c: s.map((v) => v / n), share: n / px.length } : null;
}

// Flygdiset drar kulörerna mot ljusgrått: dra isär dem igen, men aldrig mer än målade fasader brukar ha
function paint(c) {
  const l = lum(...c); let o = c.map((v) => (l + (v - l) * 1.4 - 20) * 1.06);
  if (o[2] > o[0] && lum(...o) < 105) { const q = lum(...o); o = o.map((v) => (q + (v - q) * 0.25) * 1.15 + 12); } // blått och mörkt är oftast skugga
  { const a = Math.max(...o), k = (a - Math.min(...o)) / a; if (k > 0.35) o = o.map((v) => v * (1 - Math.min(0.2, (k - 0.35) * 0.8))); }
  const mx = Math.max(...o), mn = Math.min(...o), cap = o[2] > o[0] ? 0.22 : 0.48, t = mx > 0 && (mx - mn) / mx > cap ? (mx * cap) / (mx - mn) : 1;
  return '#' + o.map((v) => Math.max(26, Math.min(236, Math.round(mx - (mx - v) * t))).toString(16).padStart(2, '0')).join('');
}

const M = new Map(); // hus → mätningar
for (const f of (await readdir(DIR)).filter((f) => f.endsWith('.json'))) {
  const meta = JSON.parse(await readFile(new URL(f, DIR), 'utf8')), img = [];
  for (let p = 0; p < meta.sz.length; p++) img.push(await sharp(await readFile(new URL(f.replace('.json', `_${p}.webp`), DIR))).removeAlpha().raw().toBuffer({ resolveWithObject: true }));
  for (const [bi, ri, pg, X, Y, W, H, y0, y1, res, mask] of meta.s) {
    if (ri) continue; const b = B[bi]; if (!b || b.r.length !== mask.length) continue;
    const R = orient(b.r) > 0 ? b.r.slice().reverse() : b.r, { data: d, info } = img[pg], st = info.width, m = { walls: [], mask }; M.set(bi, m); let u = 0;
    for (let k = 0; k < R.length; k++) {
      if (mask[k] !== '1') continue; const a = R[k], c = R[(k + 1) % R.length], l = Math.hypot(c[0] - a[0], c[1] - a[1]), x0 = Math.ceil(u * res) + 1, x1 = Math.min(W, Math.floor((u + l) * res)) - 1; u += l; if (x1 - x0 < 12) continue;
      const nx = -(c[1] - a[1]) / l, nz = (c[0] - a[0]) / l, w = x1 - x0, floor = floorsOf(b).floorBase, yB = Math.min(H, Math.floor((y1 - floor - 0.3) * res)), top = [];
      for (let x = 0; x < w; x++) { const t = (x + 1) / res / l, h = roofAt(b, a[0] + (c[0] - a[0]) * t - nx * 0.15, a[1] + (c[1] - a[1]) * t - nz * 0.15); top.push(Math.max(0, Math.ceil((y1 - ((b.g || 0) + (h > 0 ? h : b.e)) + 0.55) * res))); }
      const at = (x, y) => ((Y + y) * st + X + x0 + x) * 3, px = []; let gr = 0, tot = 0;
      for (let x = 0; x < w; x++) for (let y = top[x]; y < yB; y++) { const o = at(x, y), r = d[o], g = d[o + 1], q = d[o + 2]; tot++; if (green(r, g, q)) { gr++; continue; } px.push([r, g, q]); }
      if (tot < 60 || px.length < tot * 0.5) { m.walls.push({ k, l, bad: 1 }); continue; }
      const mo = mode(px); if (!mo) continue; const wl = lum(...mo.c), wall = { k, l, c: mo.c, share: mo.share, lum: wl, gr: gr / tot, win: [], a: tot / res / res };
      // Fönster: sammanhängande fält som tydligt skiljer sig från väggen, i rimlig storlek och någorlunda rektangulära
      const N = new Int32Array(w * H), q = []; let id = 0; const off = (x, y) => { const o = at(x, y), r = d[o], g = d[o + 1], p = d[o + 2]; return !green(r, g, p) && Math.abs(lum(r, g, p) - wl) + 0.5 * Math.abs(r - g - mo.c[0] + mo.c[1]) > Math.max(20, wl * 0.2); };
      for (let x = 0; x < w; x++) for (let y = top[x]; y < yB; y++) {
        if (N[y * w + x] || !off(x, y)) continue; id++; N[y * w + x] = id; q.length = 0; q.push(x, y); let n = 0, ax = x, bx = x, ay = y, by = y, sl = 0, hi = 0;
        while (q.length) { const v = q.pop(), z = q.pop(); n++; { const o = at(z, v), L = lum(d[o], d[o + 1], d[o + 2]); sl += L; if (L > wl + 25) hi++; } ax = Math.min(ax, z); bx = Math.max(bx, z); ay = Math.min(ay, v); by = Math.max(by, v); for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const s = z + i, t = v + j; if (s < 0 || s >= w || t < top[s] || t >= yB || N[t * w + s] || !off(s, t)) continue; N[t * w + s] = id; q.push(s, t); } }
        const ww = (bx - ax + 1) / res, hh = (by - ay + 1) / res; if (ww < 0.5 || ww > 3.2 || hh < 0.6 || hh > 2.4 || n < 0.5 * (bx - ax + 1) * (by - ay + 1) || ax < 2 || bx > w - 3) continue;
        wall.win.push({ u: (ax + bx + 1) / 2 / res, y: y1 - (ay + by + 1) / 2 / res, w: ww, h: hh, hi: hi / n });
      }
      m.walls.push(wall);
    }
  }
}

const NEUTRAL = ['#cfc8ba', '#c3beb4', '#d6d0c4', '#bdb6a8'];
const st = { col: 0, two: 0, grey: 0, fh: 0, fw: 0, wx: 0 };
for (const [bi, m] of M) {
  const b = B[bi], W = m.walls.filter((w) => !w.bad && w.a > 5);
  if (W.length) {
    // Färg: den kulör (oberoende av ljusstyrka) som täcker störst yta över husets väggar; ljusstyrkan från dess solsida.
    // Vita markiser, tak och skuggblå väggar får då inte avgöra
    const L1 = Math.max(...W.filter((w) => w.a > 8 || W.length < 3).map((w) => w.lum), 0), shade = (w) => w.lum < 95 && w.c[2] >= w.c[0] - 2, g = W.filter((w) => w.share > 0.2 && w.lum > Math.max(45, L1 * 0.45) && !shade(w)), ch = (c) => { const l = lum(...c); return [(c[0] - c[1]) / l, (c[1] - c[2]) / l]; };
    if (g.length) {
      let best = null; for (const p of g) { const [x, y] = ch(p.c), m = g.filter((w) => { const [u, v] = ch(w.c); return Math.hypot(u - x, v - y) < 0.1; }), A = m.reduce((s, w) => s + w.a * w.share * (w.lum > 80 ? 1 : 0.4), 0); if (!best || A > best.A) best = { A, m }; }
      const big = best.m.slice().sort((p, q) => q.lum - p.lum), mx = med(big.slice(0, Math.max(1, Math.ceil(big.length / 3))).map((w) => w.lum)), sun = big.filter((w) => w.lum > mx * 0.75 && w.lum < mx * 1.15), A = sun.reduce((s, w) => s + w.a * w.share, 0), c = [0, 1, 2].map((i) => sun.reduce((s, w) => s + w.c[i] * w.a * w.share, 0) / A);
      b.wc = paint(c); b.wm = 1; st.col++;
      // Andra kulören: egna väggar med tydligt annan färg (t.ex. röda partier på en grå hall)
      const c1 = ch(c), all = g.reduce((s, w) => s + w.a, 0); let two = null;
      for (const p of g) { const [x, y] = ch(p.c); if (Math.hypot(x - c1[0], y - c1[1]) < 0.16 || p.lum < 70 || p.share < 0.3) continue; const m = g.filter((w) => { const [u, v] = ch(w.c); return Math.hypot(u - x, v - y) < 0.1 && w.lum >= 70; }), A2 = m.reduce((s, w) => s + w.a, 0); if (A2 > all * 0.12 && (!two || A2 > two.A)) two = { A: A2, m }; }
      if (two) { const q = two.m.reduce((s, w) => s + w.a, 0); b.w2 = paint([0, 1, 2].map((i) => two.m.reduce((s, w) => s + w.c[i] * w.a, 0) / q)); m.two = new Set(two.m.map((w) => w.k)); st.two++; }
    } else { b.wc = NEUTRAL[bi % NEUTRAL.length]; b.wm = 1; st.grey++; } // bara skuggsidor synliga
  }
  const win = W.flatMap((w) => w.win.map((q) => ({ ...q, k: w.k })));
  // Våningshöjd: den delning som samlar flest fönster i samma läge inom våningen
  if (win.length >= 6 && Math.max(...win.map((w) => w.y)) - Math.min(...win.map((w) => w.y)) > 2.2 && !(b.wt === 2 || b.wt === 4)) {
    let best = null; for (let fh = 2.5; fh <= 4.4; fh += 0.05) { let s = 0, c = 0; for (const w of win) { const t = (w.y / fh) * 2 * Math.PI; s += Math.sin(t); c += Math.cos(t); } const v = Math.hypot(s, c) / win.length - 0.04 * Math.abs(fh - 3); if (!best || v > best.v) best = { v, fh }; }
    if (best.v > 0.6) { b.fh = r2(best.fh); b.fhm = 1; st.fh++; }
  }
  // Fönstrens mått och avstånd
  if (win.length >= 5 && !(b.wt === 2 || b.wt === 4)) {
    const { floorBase, fh } = floorsOf(b), gap = []; for (const w of W) { const s = w.win.slice().sort((p, q) => p.u - q.u); for (let i = 0; i < s.length; i++) { const n = s.slice(i + 1).find((q) => Math.abs(q.y - s[i].y) < 0.5 && q.u - s[i].u > 1.1); if (n && n.u - s[i].u < 7.5) gap.push(n.u - s[i].u); } }
    let s = 0, c = 0; for (const w of win) { const t = ((w.y - floorBase) / fh) * 2 * Math.PI; s += Math.sin(t); c += Math.cos(t); }
    const tight = Math.hypot(s, c) / win.length, mid = Math.min(0.68, Math.max(0.42, (Math.atan2(s, c) / (2 * Math.PI) + 1) % 1)), ww = Math.min(2.4, med(win.map((w) => w.w))), hh = Math.min(fh * 0.66, med(win.map((w) => w.h)));
    if (gap.length >= 3) {
      const p = Math.max(ww + 0.5, Math.min(7, med(gap))), lo = Math.max(0.12, mid - hh / fh / 2), hi = Math.min(0.9, lo + hh / fh);
      b.fw = [r2(p), r2(ww), r2(tight > 0.5 ? lo : 0.3), r2(tight > 0.5 ? hi : Math.min(0.85, 0.3 + hh / fh)), med(win.map((w) => w.hi)) > 0.3 ? 1 : 0]; st.fw++;
    }
  }
  // Fönsterlösa väggar: bra sikt, en enda kulör och inget fönster – bara på hus där fönster annars hittas
  { const x = Array(m.mask.length).fill(0); for (const w of W) { if (win.length >= 4 && !w.win.length && w.share > 0.6 && w.gr < 0.1 && w.l > 3) { x[w.k] |= 1; st.wx++; } if (m.two?.has(w.k)) x[w.k] |= 2; } if (x.some(Boolean)) b.wx = x.join(''); }
  dbg?.push([bi, win.length, b.fh, b.fw, b.wc]);
}
// Glashus speglar omgivningen: ingen andra färg. Stora hus är sällan svarta – mörk mätning är oftast glas eller skugga
for (const b of B) {
  if (b.wt === 2) { delete b.w2; if (b.wx) { b.wx = b.wx.replace(/2/g, '0').replace(/3/g, '1'); if (!/1/.test(b.wx)) delete b.wx; } }
  if (!b.wm || (b.wt ?? 1) === 3) continue; const c = [1, 3, 5].map((i) => parseInt(b.wc.slice(i, i + 2), 16)), l = lum(...c); let A = 0; b.r.forEach((p, i) => { const q = b.r[(i + 1) % b.r.length]; A += p[0] * q[1] - q[0] * p[1]; });
  if (Math.abs(A / 2) > 600 && l < 135) b.wc = '#' + c.map((v) => Math.min(236, Math.round(v + (135 - l) * 0.8)).toString(16).padStart(2, '0')).join('');
}
// Facit: hus där gatufasaden ligger i skugga i flygfotona men färgen är känd från foton på plats (nyckel = b.k0)
const FACIT = { '-632,-12': '#93503f' }; // rött tegel, huset med frisen Tillvarons former
for (const b of B) if (FACIT[b.k0]) { b.wc = FACIT[b.k0]; delete b.w2; b.wm = 1; b.fm = 1; }
// Kyrkor: höga spetsbågiga fönster i en rad
for (const b of B) if (/kyrka/i.test(b.n || '') && !/torn|center|församling/i.test(b.n)) { b.ky = 1; delete b.fh; delete b.fhm; delete b.fw; }
delete data.facades;
const F = B.filter((b) => b.fw); console.log(`Fasader: ${M.size} hus mätta, färg på ${st.col} (${st.two} med två färger, ${st.grey} bara skuggsidor), våningshöjd på ${st.fh}, fönstermått på ${st.fw}, ${st.wx} fönsterlösa väggar; median avstånd ${med(F.map((b) => b.fw[0]))} m, bredd ${med(F.map((b) => b.fw[1]))} m, underkant ${med(F.map((b) => b.fw[2]))}, överkant ${med(F.map((b) => b.fw[3]))}, ljus karm ${(100 * F.filter((b) => b.fw[4]).length / F.length) | 0} %`);
if (!dbg) await writeFile(FD, JSON.stringify(data)); else for (const i of [2073, 2071, 2294, 5947, 2238, 10514, 2099, 1244]) console.log(i, B[i].n, JSON.stringify(dbg.find((q) => q[0] === i)));
