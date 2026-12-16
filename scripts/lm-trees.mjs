// Träd på sina verkliga platser och med verklig höjd, ur Laserdata Skog 2026 (CC0) och
// Lantmäteriets markhöjdmodell. Barr/löv avgörs av färgen i ortofotot (data/ortho).
//   1. Krontak: högsta punkt över marken i ett 1 m-rutnät (utan hus, broar och vatten)
//   2. Trädtoppar: lokala maxima, sökradie efter trädets höjd
// Krontaket cachas i scripts/.cache/lm/canopy_v1.bin.  Fristående: node scripts/lm-trees.mjs
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { auth, swerefAffine, stacSearch, llBox, bboxOf, pip } from './lm-buildings.mjs';
import { eachPoint } from './lm-points.mjs';
import { loadDTM } from './lm-dtm.mjs';

// Modellernas höjd i src/trees.js vid skala 1: gran, björk, lövträd, poppel, tall, litet träd, flerstammig björk
const TOP = [13.8, 12.8, 10, 15.8, 13, 5.2, 11.3];
const hash = (a, b) => { let n = Math.imul((a * 73856093) ^ (b * 19349663), 0x85ebca6b); n ^= n >>> 13; n = Math.imul(n, 0xc2b2ae35); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };

async function canopy({ ORIGIN, LIM, cacheDir }) {
  const x0 = Math.floor(LIM.x0), z0 = Math.floor(LIM.z0), w = Math.ceil(LIM.x1) - x0, h = Math.ceil(LIM.z1) - z0;
  const file = new URL('canopy_v1.bin', cacheDir);
  try { const b = await readFile(file); if (b.length === w * h * 2) return { x0, z0, w, h, d: new Uint8Array(b.buffer, b.byteOffset, w * h), n: new Uint8Array(b.buffer, b.byteOffset + w * h, w * h) }; } catch { /* hämtas */ }
  const headers = auth(); if (!headers) return null;
  const dtm = await loadDTM({ ORIGIN, LIM, cacheDir }); if (!dtm) return null;
  const feats = (await stacSearch('https://api.lantmateriet.se/stac-hojd/v1', { collections: ['dsm-skoglig-copc'], bbox: llBox(ORIGIN, LIM) }));
  const yr = Math.max(...feats.map((f) => +f.properties.datetime.slice(0, 4)));
  const buf = new Uint8Array(w * h * 2), d = buf.subarray(0, w * h), n = buf.subarray(w * h);
  await eachPoint({ ORIGIN, LIM, feats: feats.filter((f) => +f.properties.datetime.slice(0, 4) === yr), aff: swerefAffine(ORIGIN, LIM), headers }, (x, z, y, c) => {
    if (c === 2 || c === 9 || c === 17) return;
    const i = Math.floor(x - x0), j = Math.floor(z - z0); if (i < 0 || j < 0 || i >= w || j >= h) return;
    const g = dtm.d[Math.round((z - dtm.z0) / dtm.res) * dtm.w + Math.round((x - dtm.x0) / dtm.res)], a = y - g;
    if (!(a > 2.2) || a > 38) return;
    const k = j * w + i, v = Math.round(a * 6); if (v > d[k]) d[k] = v; if (n[k] < 255) n[k]++;
  });
  await writeFile(file, buf);
  return { x0, z0, w, h, d, n };
}

export async function treesFromLaser({ ORIGIN, LIM, data, cacheDir, max = 110000 }) {
  const C = await canopy({ ORIGIN, LIM, cacheDir });
  if (!C) { console.log('Träd ur laser: ingen cache och ingen inloggning'); return 0; }
  const { x0, z0, w, h } = C, d = Float32Array.from(C.d, (v) => v / 6);
  // Bort: hus (+1,2 m), broar och vatten
  const wipe = (r, pad, holes = []) => { const b = bboxOf(r); for (let j = Math.max(0, Math.floor(b.z0 - z0 - pad)); j <= Math.min(h - 1, b.z1 - z0 + pad); j++) for (let i = Math.max(0, Math.floor(b.x0 - x0 - pad)); i <= Math.min(w - 1, b.x1 - x0 + pad); i++) { const x = x0 + i + 0.5, z = z0 + j + 0.5; if (!d[j * w + i]) continue; if (holes.some((q) => pip(x, z, q))) continue; if (pip(x, z, r) || (pad && [[pad, 0], [-pad, 0], [0, pad], [0, -pad]].some(([a, c]) => pip(x + a, z + c, r)))) d[j * w + i] = 0; } };
  for (const b of data.buildings) wipe(b.r, 1.2);
  for (const p of data.water) wipe(p.r, 0, p.holes);
  const line = (p, r) => { for (let i = 1; i < p.length; i++) { const L = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]), n = Math.ceil(L); for (let k = 0; k <= n; k++) { const x = p[i - 1][0] + ((p[i][0] - p[i - 1][0]) * k) / (n || 1), z = p[i - 1][1] + ((p[i][1] - p[i - 1][1]) * k) / (n || 1); for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a++) if (a * a + b * b <= r * r) { const I = Math.floor(x - x0 + a), J = Math.floor(z - z0 + b); if (I >= 0 && J >= 0 && I < w && J < h) d[J * w + I] = 0; } } } };
  for (const r of data.roads) line(r.p, r.b ? Math.ceil(r.w / 2 + 2) : Math.max(1, Math.floor(r.w / 2)));
  for (const r of data.rail) line(r.p, 3); // kontaktledningar
  // Toppar
  const tops = [];
  for (let j = 3; j < h - 3; j++) for (let i = 3; i < w - 3; i++) {
    const v = d[j * w + i]; if (v < 3) continue;
    const R = v < 6 ? 2 : v < 14 ? 3 : 4; let ok = true, near = 0, sum = 0;
    for (let b = -R; b <= R && ok; b++) for (let a = -R; a <= R; a++) {
      if ((!a && !b) || a * a + b * b > R * R + 1) continue;
      const I = i + a, J = j + b; if (I < 0 || J < 0 || I >= w || J >= h) continue;
      const q = d[J * w + I]; if (q > v || (q === v && (b < 0 || (b === 0 && a < 0)))) { ok = false; break; }
      if (q > v * 0.35) { near++; sum += q; }
    }
    if (ok && near >= (v < 6 ? 2 : 4)) tops.push({ x: x0 + i + 0.5, z: z0 + j + 0.5, h: v, n: near / (Math.PI * R * R) }); // stolpar och lyktor har inga grannar
  }
  // Färg i ortofotot: mörka, blåaktiga kronor = barr
  const tone = new Float32Array(tops.length).fill(NaN), m = data.ortho2;
  if (m) {
    const { default: sharp } = await import('sharp');
    const tw = m.sx / m.nx, th = m.sz / m.nz, by = new Map();
    tops.forEach((t, k) => { const i = Math.floor((t.x - m.x0) / tw), j = Math.floor((t.z - m.z0) / th), q = i + '_' + j; if (!by.has(q)) by.set(q, []); by.get(q).push(k); });
    for (const [q, list] of by) {
      const [i, j] = q.split('_').map(Number);
      const im = await sharp(await readFile(new URL(`../data/ortho/t_${q}.webp`, import.meta.url))).removeAlpha().raw().toBuffer().catch(() => null); if (!im) continue;
      for (const k of list) {
        const t = tops[k], cx = Math.round(((t.x - m.x0) / tw - i) * m.px), cy = Math.round(((t.z - m.z0) / th - j) * m.px); let r = 0, g = 0, b = 0, n = 0;
        for (let y = cy - 8; y <= cy + 8; y += 2) for (let x = cx - 8; x <= cx + 8; x += 2) { if (x < 0 || y < 0 || x >= m.px || y >= m.px) continue; const p = (y * m.px + x) * 3; r += im[p]; g += im[p + 1]; b += im[p + 2]; n++; }
        if (n) tone[k] = (g / n - b / n) / ((r + g + b) / (3 * n) + 1) + ((r + g + b) / (3 * n) - 70) / 300; // gulgrönt och ljust = löv
        if (n && g <= Math.max(r, b * 0.97)) t.grey = true; // inte grönt
      }
    }
  }
  const woods = data.green.filter((g) => g.k === 'wood').map((g) => ({ r: g.r, b: bboxOf(g.r) })), inWood = (x, z) => woods.some((o) => x >= o.b.x0 && x <= o.b.x1 && z >= o.b.z0 && z <= o.b.z1 && pip(x, z, o.r));
  for (const t of tops) t.wood = inWood(t.x, t.z);
  const wt = [...tone].filter((v, k) => !Number.isNaN(v) && tops[k].wood).sort((a, b) => a - b), lim = wt.length ? wt[(wt.length * 0.6) | 0] : 0;
  const limCity = wt.length ? wt[(wt.length * 0.2) | 0] : -1;
  const out = [], nW = tops.filter((t) => t.wood).length, keepW = Math.min(1, Math.max(0.15, (max - (tops.length - nW)) / Math.max(1, nW))), cnt = [0, 0, 0, 0, 0, 0, 0];
  tops.forEach((t, k) => {
    if (t.grey && t.h < 6) return; // parasoller, tält, skyltar, fordon
    const r = hash(Math.round(t.x), Math.round(t.z));
    if (t.wood && hash(Math.round(t.z) + 7, Math.round(t.x)) > keepW) return;
    const con = tone[k] < (t.wood ? lim : limCity) && t.h > 5;
    const type = t.h < 5.5 ? (r < 0.8 ? 5 : 6) : con ? (r < 0.5 ? 4 : 0) : t.wood ? (r < 0.75 ? 1 : 2) : r < 0.5 ? 1 : t.h > 17 && r < 0.56 ? 3 : 2;
    cnt[type]++;
    out.push(Math.round(t.x), Math.round(t.z), type, Math.round(Math.min(2.2, Math.max(0.4, t.h / TOP[type])) * 100));
  });
  data.trees = out;
  console.log(`Träd ur laser: ${tops.length} toppar (${nW} i skog, ${Math.round(keepW * 100)} % av dem ritas) → ${out.length / 4} träd; gran/björk/löv/poppel/tall/litet/flerstam ${cnt.join('/')}`);
  return out.length / 4;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  await import('./lm-login.mjs');
  const f = new URL('../data/umea.json', import.meta.url), cacheDir = new URL('./.cache/lm/', import.meta.url);
  let d = JSON.parse(await readFile(f, 'utf8'));
  await canopy({ ORIGIN: d.origin, LIM: d.bounds, cacheDir });
  d = JSON.parse(await readFile(f, 'utf8')); // nedladdningen tar tid: läs om så att andra steg inte skrivs över
  await treesFromLaser({ ORIGIN: d.origin, LIM: d.bounds, data: d, cacheDir });
  d.trees = d.trees.filter((_, i, a) => { const k = i - (i % 4); return !(d.art || []).some((t) => Math.hypot(t.x - a[k], t.z - a[k + 1]) < 8); });
  await writeFile(f, JSON.stringify(d));
}
