// Terräng ur öppna höjddata (AWS Terrain Tiles, Terrarium-format, zoom 14 ≈ 4 m/pixel).
// Resultatet är ett rutnät med höjder i decimeter relativt älvens vattenyta.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { PNG } from 'pngjs';

const Z = 14, STEP = 20;

export async function buildTerrain({ ORIGIN, LIM, water, pip, cacheDir }) {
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
  async function raw(x, z) {
    const lon = ORIGIN.lon + x / kx, lat = ORIGIN.lat - z / kz;
    const fx = ((lon + 180) / 360) * n * 256;
    const r = (lat * Math.PI) / 180;
    const fy = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n * 256;
    // Lägsta värdet i 5×5 pixlar (≈ 20 m): höjddatan är en ytmodell med träd och
    // hus, minimum ligger närmare den kala marken
    let s = Infinity;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const px = Math.floor(fx) + dx, py = Math.floor(fy) + dy;
      const t = await tile(Math.floor(px / 256), Math.floor(py / 256));
      const i = (((py % 256) + 256) % 256 * 256 + (((px % 256) + 256) % 256)) * 4;
      s = Math.min(s, t.data[i] * 256 + t.data[i + 1] + t.data[i + 2] / 256 - 32768);
    }
    return s;
  }

  const x0 = Math.floor(LIM.x0 / STEP) * STEP, z0 = Math.floor(LIM.z0 / STEP) * STEP;
  const nx = Math.ceil((LIM.x1 - x0) / STEP) + 1, nz = Math.ceil((LIM.z1 - z0) / STEP) + 1;
  const H = new Float32Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) H[j * nx + i] = await raw(x0 + i * STEP, z0 + j * STEP);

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
  // Mjuka upp land (inte älven) en gång så att ytor kan draperas utan att skära
  const sm = rel.slice();
  for (let j = 1; j < nz - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const k = j * nx + i;
    if (rel[k] < 0) continue;
    let s = 0, c = 0;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const v = rel[k + dj * nx + di]; if (v >= 0) { s += v; c++; } }
    sm[k] = s / c;
  }
  // Strandkant: rutpunkter på land inom 2 rutor från älven sänks mot vattnet
  const near = (i, j, d) => { for (let b = -d; b <= d; b++) for (let a = -d; a <= d; a++) { const ii = i + a, jj = j + b; if (ii >= 0 && jj >= 0 && ii < nx && jj < nz && rel[jj * nx + ii] < 0) return true; } return false; };
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i;
    if (rel[k] < 0) continue;
    if (near(i, j, 1)) sm[k] = Math.min(sm[k], 0.5 + sm[k] * 0.3);
    else if (near(i, j, 2)) sm[k] = Math.min(sm[k], 0.5 + sm[k] * 0.7);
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
