// Marktextur ur Sentinel-2 cloudless 2016 (EOX, CC BY 4.0, "Contains modified
// Copernicus Sentinel data 2016"). Rutor i zoom 14 samplas om till kartans
// meterrutnät och sparas som data/ground.jpg.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import jpeg from 'jpeg-js';

const Z = 14;
const URL_T = (x, y) => `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/${Z}/${y}/${x}.jpg`;

export async function buildOrtho({ ORIGIN, terrain, cacheDir, outFile, width = 2048 }) {
  await mkdir(cacheDir, { recursive: true });
  const R = 6378137;
  const kx = (Math.PI / 180) * R * Math.cos((ORIGIN.lat * Math.PI) / 180), kz = (Math.PI / 180) * R;
  const tiles = new Map();
  async function tile(tx, ty) {
    const k = `${tx}_${ty}`;
    if (tiles.has(k)) return tiles.get(k);
    const file = new URL(`s2_${Z}_${k}.jpg`, cacheDir);
    let buf;
    try { buf = await readFile(file); } catch {
      for (let a = 0; a < 4 && !buf; a++) {
        try {
          const res = await fetch(URL_T(tx, ty), { headers: { 'User-Agent': 'umea-drone-vr/0.6' } });
          if (res.ok) buf = Buffer.from(await res.arrayBuffer());
        } catch { /* försök igen */ }
      }
      if (!buf) throw new Error('kunde inte hämta satellitruta ' + k);
      await writeFile(file, buf);
    }
    const img = jpeg.decode(buf, { useTArray: true });
    tiles.set(k, img);
    return img;
  }
  const n = 2 ** Z;
  const X0 = terrain.x0, Z0 = terrain.z0, W = (terrain.nx - 1) * terrain.step, H = (terrain.nz - 1) * terrain.step;
  const w = width, h = Math.round((width * H) / W / 4) * 4;
  const out = Buffer.alloc(w * h * 4);
  const px = (img, x, y) => { const i = (y * img.width + x) * 4; return [img.data[i], img.data[i + 1], img.data[i + 2]]; };
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const x = X0 + ((i + 0.5) / w) * W, z = Z0 + ((j + 0.5) / h) * H;
      const lon = ORIGIN.lon + x / kx, lat = ORIGIN.lat - z / kz;
      const fx = ((lon + 180) / 360) * n * 256 - 0.5;
      const r = (lat * Math.PI) / 180;
      const fy = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n * 256 - 0.5;
      const x0 = Math.floor(fx), y0 = Math.floor(fy), u = fx - x0, v = fy - y0;
      const c = [0, 0, 0];
      for (const [dx, dy, wt] of [[0, 0, (1 - u) * (1 - v)], [1, 0, u * (1 - v)], [0, 1, (1 - u) * v], [1, 1, u * v]]) {
        const gx = x0 + dx, gy = y0 + dy;
        const t = await tile(Math.floor(gx / 256), Math.floor(gy / 256));
        const p = px(t, gx & 255, gy & 255);
        c[0] += p[0] * wt; c[1] += p[1] * wt; c[2] += p[2] * wt;
      }
      const k = (j * w + i) * 4;
      // Satellitbilden är mörk och blåstickig: lyft och värm lite
      out[k] = Math.min(255, c[0] * 1.25 + 6); out[k + 1] = Math.min(255, c[1] * 1.2 + 4); out[k + 2] = Math.min(255, c[2] * 1.05);
      out[k + 3] = 255;
    }
  }
  const enc = jpeg.encode({ data: out, width: w, height: h }, 82);
  await writeFile(outFile, enc.data);
  console.log(`Marktextur ${w}×${h} (${(enc.data.length / 1e6).toFixed(1)} MB), ${tiles.size} satellitrutor`);
  return { w, h, x0: X0, z0: Z0, sx: W, sz: H };
}
