// Terräng ur öppna höjddata (AWS Terrain Tiles, Terrarium-format, zoom 14 ≈ 4 m/pixel).
// Norr om 60° är källan en ytmodell (hus och trädkronor ingår). Kal mark tas fram med
// husmask + morfologisk öppning (≈ 45 m), lägsta punkt i skog (≈ 70 m) och utjämning.
// Resultatet är ett rutnät med höjder i decimeter relativt älvens vattenyta.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { PNG } from 'pngjs';

const Z = 14, STEP = 20;

export async function buildTerrain({ ORIGIN, LIM, water, pip, cacheDir, buildings, woods, dtm }) {
  await mkdir(cacheDir, { recursive: true });
  const R = 6378137;
  const kx = (Math.PI / 180) * R * Math.cos((ORIGIN.lat * Math.PI) / 180), kz = (Math.PI / 180) * R;
  const tiles = new Map();
  async function tile(tx, ty) {
    const k = `${tx}_${ty}`;
    if (tiles.has(k)) return tiles.get(k);
    const file = new URL(`${Z}_${k}.png`, cacheDir);
    let buf;
    try { buf = await readFile(file); } catch {
      const res = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${Z}/${tx}/${ty}.png`);
      if (!res.ok) throw new Error('höjdruta ' + res.status);
      buf = Buffer.from(await res.arrayBuffer());
      await writeFile(file, buf);
    }
    const png = PNG.sync.read(buf);
    tiles.set(k, png);
    return png;
  }
  const n = 2 ** Z;
  // ---- Rastret i pixlar (≈ 4 m) över hela området ----
  const toPx = (x, z) => {
    const lon = ORIGIN.lon + x / kx, lat = ORIGIN.lat - z / kz, r = (lat * Math.PI) / 180;
    return [((lon + 180) / 360) * n * 256, ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n * 256];
  };
  const M = 400; // marginal (m) så att filtren har data vid kanten
  const [pa, pb] = toPx(LIM.x0 - M, LIM.z0 - M), [pc, pd] = toPx(LIM.x1 + M, LIM.z1 + M);
  const PX0 = Math.floor(pa), PY0 = Math.floor(pb), PW = Math.ceil(pc) - PX0, PH = Math.ceil(pd) - PY0;
  const D = new Float32Array(PW * PH);
  for (let py = 0; py < PH; py++) for (let px = 0; px < PW; px++) {
    const gx = PX0 + px, gy = PY0 + py, t = await tile(Math.floor(gx / 256), Math.floor(gy / 256));
    const i = ((gy % 256) * 256 + (gx % 256)) * 4;
    D[py * PW + px] = t.data[i] * 256 + t.data[i + 1] + t.data[i + 2] / 256 - 32768;
  }
  // Pixel → meter (lokalt nära linjärt)
  const [qx0, qz0] = toPx(0, 0), [qx1, qz1] = toPx(1000, 1000);
  const mPerPx = 1000 / (qx1 - qx0), mPerPy = 1000 / (qz1 - qz0);
  const pxToXZ = (px, py) => [(PX0 + px + 0.5 - qx0) * mPerPx, (PY0 + py + 0.5 - qz0) * mPerPy];
  const rasterize = (rings, cb) => {
    for (const r of rings) {
      let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
      for (const p of r) { const [u, v] = toPx(p[0], p[1]); a = Math.min(a, u); b = Math.min(b, v); c = Math.max(c, u); d = Math.max(d, v); }
      for (let py = Math.max(0, Math.floor(b - PY0)); py <= Math.min(PH - 1, Math.ceil(d - PY0)); py++)
        for (let px = Math.max(0, Math.floor(a - PX0)); px <= Math.min(PW - 1, Math.ceil(c - PX0)); px++) {
          const [x, z] = pxToXZ(px, py); if (pip(x, z, r)) cb(py * PW + px);
        }
    }
  };
  // 1) Hus maskas bort (de är inte mark)
  const mask = new Uint8Array(PW * PH);
  rasterize((buildings || []).map((b) => b.map((p) => p)), (k) => { mask[k] = 1; });
  const wood = new Uint8Array(PW * PH);
  rasterize(woods || [], (k) => { wood[k] = 1; });
  // Separabelt min/max-filter (kvadratiskt fönster), maskade pixlar hoppas över
  const filt = (src, rad, isMin, m) => {
    const tmp = new Float32Array(PW * PH), out = new Float32Array(PW * PH), op = isMin ? Math.min : Math.max, init = isMin ? Infinity : -Infinity;
    for (let y = 0; y < PH; y++) for (let x = 0; x < PW; x++) {
      let v = init; for (let d = -rad; d <= rad; d++) { const xx = x + d; if (xx < 0 || xx >= PW) continue; const k = y * PW + xx; if (m && m[k]) continue; v = op(v, src[k]); }
      tmp[y * PW + x] = v;
    }
    for (let y = 0; y < PH; y++) for (let x = 0; x < PW; x++) {
      let v = init; for (let d = -rad; d <= rad; d++) { const yy = y + d; if (yy < 0 || yy >= PH) continue; const t = tmp[yy * PW + x]; if (Number.isFinite(t)) v = op(v, t); }
      out[y * PW + x] = v;
    }
    return out;
  };
  // 2) Morfologisk öppning (min sedan max, ≈ 45 m): tar bort hus, träd och annat
  //    som är mindre än fönstret men behåller backar och terrasser
  const R1 = Math.round(22 / Math.abs(mPerPx));
  const ero = filt(D, R1, true, mask);
  const open = filt(ero, R1, false, null);
  // 3) I skog räcker inte det (sammanhängande kronor): lägsta punkten inom ≈ 70 m
  const R2 = Math.round(35 / Math.abs(mPerPx));
  const ero2 = filt(D, R2, true, mask);
  const G = new Float32Array(PW * PH);
  for (let k = 0; k < G.length; k++) {
    let v = wood[k] ? Math.min(open[k], ero2[k] + 1) : open[k];
    G[k] = Number.isFinite(v) ? v : NaN;
  }
  // 4) Rutnätet: medel av pixlarna i varje 20 m-ruta
  const x0 = Math.floor(LIM.x0 / STEP) * STEP, z0 = Math.floor(LIM.z0 / STEP) * STEP;
  const nx = Math.ceil((LIM.x1 - x0) / STEP) + 1, nz = Math.ceil((LIM.z1 - z0) / STEP) + 1;
  const H = new Float32Array(nx * nz);
  const hw = Math.max(1, Math.round(STEP / 2 / Math.abs(mPerPx)));
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const [u, v] = toPx(x0 + i * STEP, z0 + j * STEP), cx = Math.floor(u - PX0), cy = Math.floor(v - PY0);
    let s = 0, c = 0;
    for (let dy = -hw; dy <= hw; dy++) for (let dx = -hw; dx <= hw; dx++) { const g = G[(cy + dy) * PW + cx + dx]; if (Number.isFinite(g)) { s += g; c++; } }
    H[j * nx + i] = c ? s / c : NaN;
  }
  // Hål (inne i mycket stora hus) fylls inifrån kanterna
  for (let pass = 0, left = 1; left && pass < 200; pass++) {
    left = 0;
    for (let k = 0; k < H.length; k++) if (Number.isNaN(H[k])) {
      const i = k % nx; let s = 0, c = 0;
      for (const kk of [k - 1, k + 1, k - nx, k + nx]) { if (kk < 0 || kk >= H.length || (kk === k - 1 && i === 0) || (kk === k + 1 && i === nx - 1)) continue; if (!Number.isNaN(H[kk])) { s += H[kk]; c++; } }
      if (c) H[k] = s / c; else left++;
    }
  }

  // Lantmäteriets markhöjdmodell (kal mark, 1 m) ersätter den filtrerade ytmodellen där den finns:
  // medel av 2 m-punkterna i varje ruta.
  let fromDtm = 0;
  if (dtm) {
    const r = Math.max(1, Math.round(STEP / 2 / dtm.res));
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const ci = Math.round((x0 + i * STEP - dtm.x0) / dtm.res), cj = Math.round((z0 + j * STEP - dtm.z0) / dtm.res);
      let s = 0, c = 0;
      for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a++) {
        const ii = ci + a, jj = cj + b; if (ii < 0 || jj < 0 || ii >= dtm.w || jj >= dtm.h) continue;
        const v = dtm.d[jj * dtm.w + ii]; if (Number.isFinite(v)) { s += v; c++; }
      }
      if (c > (2 * r + 1) ** 2 * 0.5) { H[j * nx + i] = s / c; fromDtm++; }
    }
    console.log(`  markhöjdmodell: ${fromDtm} av ${nx * nz} rutnätspunkter`);
  }
  const useDtm = fromDtm > nx * nz * 0.9;

  // Älvens yta: median av punkter i det största vattnet
  const big = water.slice().sort((a, b) => b.A - a.A);
  const river = big.filter((w) => w.A > 50000);
  const inRiver = (x, z) => river.some((w) => pip(x, z, w.r) && !w.holes.some((h) => pip(x, z, h)));
  const wet = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) if (inRiver(x0 + i * STEP, z0 + j * STEP)) wet.push(H[j * nx + i]);
  wet.sort((a, b) => a - b);
  const level = wet[Math.floor(wet.length / 2)] ?? 0;

  // Relativt älven; i älven en botten under ytan
  const rel = new Float32Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const x = x0 + i * STEP, z = z0 + j * STEP;
    rel[j * nx + i] = inRiver(x, z) ? -2 : Math.max(0.4, H[j * nx + i] - level);
  }
  // Mjuka upp land (inte älven) två gånger så att ytor kan draperas utan att skära
  let sm = rel.slice();
  for (let pass = 0; pass < (useDtm ? 1 : 2); pass++) { const src = sm.slice(); for (let j = 1; j < nz - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const k = j * nx + i;
    if (rel[k] < 0) continue;
    let s = 0, c = 0;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const v = src[k + dj * nx + di]; if (v >= 0) { s += v; c++; } }
    sm[k] = s / c;
  } }
  // Strandkant: rutpunkter på land inom 2 rutor från älven sänks mot vattnet
  const near = (i, j, d) => { for (let b = -d; b <= d; b++) for (let a = -d; a <= d; a++) { const ii = i + a, jj = j + b; if (ii >= 0 && jj >= 0 && ii < nx && jj < nz && rel[jj * nx + ii] < 0) return true; } return false; };
  if (!useDtm) for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i;
    if (rel[k] < 0) continue;
    if (near(i, j, 1)) sm[k] = Math.min(sm[k], 0.5 + sm[k] * 0.3);
    else if (near(i, j, 2)) sm[k] = Math.min(sm[k], 0.5 + sm[k] * 0.7);
  }
  // Platå i den bebyggda staden: där det står många hus jämnas marken ut kraftigt
  // (≈ 120 m), så att kvarter och torg ligger plant. Strandbankarna (≤ 3 rutor från
  // älven) och glest bebyggd mark behåller sin form. Behövs inte med markhöjdmodellen.
  if (!useDtm) {
    const dens = new Float32Array(nx * nz);
    for (const r of buildings || []) {
      let cx = 0, cz = 0; for (const p of r) { cx += p[0]; cz += p[1]; } cx /= r.length; cz /= r.length;
      const i = Math.round((cx - x0) / STEP), j = Math.round((cz - z0) / STEP);
      if (i >= 0 && j >= 0 && i < nx && j < nz) dens[j * nx + i]++;
    }
    const box = (src, rad, landOnly) => {
      const out = new Float32Array(nx * nz);
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
        let sum = 0, c = 0;
        for (let b = -rad; b <= rad; b++) for (let q = -rad; q <= rad; q++) {
          const ii = i + q, jj = j + b; if (ii < 0 || jj < 0 || ii >= nx || jj >= nz) continue;
          const k = jj * nx + ii; if (landOnly && sm[k] < 0) continue;
          sum += src[k]; c++;
        }
        out[j * nx + i] = c ? sum / c : src[j * nx + i];
      }
      return out;
    };
    const d5 = box(dens, 4, false);            // hus per ruta inom ≈ 90 m
    let flat = box(sm, 4, true); flat = box(flat, 4, true); flat = box(flat, 3, true);
    let n = 0;
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i; if (sm[k] < 0 || near(i, j, 3)) continue;
      const w = Math.min(1, Math.max(0, (d5[k] - 0.04) / 0.12));
      if (w > 0) { sm[k] = sm[k] * (1 - w) + flat[k] * w; n++; }
    }
    console.log(`  platå i bebyggd stad: ${n} rutnätspunkter`);
  }
  const vals = [...sm].filter((v) => v >= 0).sort((a, b) => a - b);
  console.log(`Terräng ${nx}×${nz} à ${STEP} m, älvens yta ${level.toFixed(1)} m ö.h., land över älven: median ${vals[vals.length >> 1].toFixed(1)} m, max ${vals[vals.length - 1].toFixed(1)} m`);
  return { x0, z0, step: STEP, nx, nz, level: Math.round(level * 10) / 10, h: Array.from(sm, (v) => Math.round(v * 10)) };
}

// Bilinjär höjd (m) ur rutnätet
export function sampler(t) {
  return (x, z) => {
    const fx = Math.min(t.nx - 1.001, Math.max(0, (x - t.x0) / t.step)), fz = Math.min(t.nz - 1.001, Math.max(0, (z - t.z0) / t.step));
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = j * t.nx + i;
    const h = t.h;
    return ((h[k] * (1 - u) + h[k + 1] * u) * (1 - v) + (h[k + t.nx] * (1 - u) + h[k + t.nx + 1] * u) * v) / 10;
  };
}
