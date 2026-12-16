// Lantmäteriets ortofoto (2024, 0,16 m, CC BY 4.0) som marktextur:
//   data/ortho/t_<i>_<j>.webp  16 × 12 rutor à 2048 px (≈ 0,21 m/pixel), laddas nära kameran
//   data/ortho/base.webp       hela området, 4096 px (≈ 1,6 m/pixel), syns på avstånd
// Fristående: node scripts/lm-ortho.mjs  (kräver Geotorget-inloggning i .env)
import { mkdir, readFile, writeFile, access } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { fromUrl } from 'geotiff';
import sharp from 'sharp';
import { auth, swerefAffine, stacSearch, llBox } from './lm-buildings.mjs';

const NX = 16, NZ = 12, PX = 2048;

export async function buildLmOrtho({ ORIGIN, ortho, outDir }) {
  const meta = { nx: NX, nz: NZ, px: PX, x0: ortho.x0, z0: ortho.z0, sx: ortho.sx, sz: ortho.sz };
  const have = (f) => access(new URL(f, outDir)).then(() => true, () => false);
  const names = []; for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) names.push([i, j, `t_${i}_${j}.webp`]);
  const missing = []; for (const t of names) if (!(await have(t[2]))) missing.push(t);
  if (!missing.length && (await have('base.webp'))) { console.log('Ortofoto som mark: finns redan'); return meta; }
  const headers = auth();
  if (!headers) { console.log('Ortofoto som mark: ingen inloggning'); return null; }
  await mkdir(outDir, { recursive: true });
  const LIM = { x0: ortho.x0, x1: ortho.x0 + ortho.sx, z0: ortho.z0, z1: ortho.z0 + ortho.sz };
  const aff = swerefAffine(ORIGIN, LIM);
  const feats = (await stacSearch('https://api.lantmateriet.se/stac-bild/v1', { bbox: llBox(ORIGIN, LIM) })).filter((f) => /^orto-v2-\d{4}$/.test(f.collection) && !/_i[a-z]\d\d$/.test(f.id));
  const year = Math.max(...feats.map((f) => +f.collection.slice(-4)));
  const src = [];
  for (const f of feats.filter((f) => +f.collection.slice(-4) === year)) src.push({ id: f.id, bb: f.assets.data['proj:bbox'] || f.properties['proj:bbox'], href: f.assets.data.href });
  console.log(`Ortofoto ${year}: ${src.length} rutor`);
  const sat = await sharp(await readFile(new URL('../ground.jpg', outDir))).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const tw = ortho.sx / NX, th = ortho.sz / NZ;
  for (const [i, j, name] of missing) {
    const X0 = LIM.x0 + i * tw, Z0 = LIM.z0 + j * th, out = Buffer.alloc(PX * PX * 3), done = new Uint8Array(PX * PX);
    const c = [[X0, Z0], [X0 + tw, Z0], [X0, Z0 + th], [X0 + tw, Z0 + th]].map((p) => aff.toSw(...p));
    const e0 = Math.min(...c.map((p) => p[0])) - 2, e1 = Math.max(...c.map((p) => p[0])) + 2, n0 = Math.min(...c.map((p) => p[1])) - 2, n1 = Math.max(...c.map((p) => p[1])) + 2;
    for (const s of src) {
      const a0 = Math.max(e0, s.bb[0]), a1 = Math.min(e1, s.bb[2]), b0 = Math.max(n0, s.bb[1]), b1 = Math.min(n1, s.bb[3]);
      if (a1 - a0 < 1 || b1 - b0 < 1) continue;
      s.tif ||= await fromUrl(s.href, { headers, allowFullFile: false });
      const res = 0.2, W = Math.ceil((a1 - a0) / res), H = Math.ceil((b1 - b0) / res);
      const r = await s.tif.readRasters({ bbox: [a0, b0, a1, b1], width: W, height: H, samples: [0, 1, 2], interleave: true, resampleMethod: 'bilinear' });
      const kx = W / (a1 - a0), ky = H / (b1 - b0);
      for (let y = 0; y < PX; y++) for (let x = 0; x < PX; x++) {
        const q = y * PX + x; if (done[q]) continue;
        const [E, N] = aff.toSw(X0 + ((x + 0.5) / PX) * tw, Z0 + ((y + 0.5) / PX) * th);
        if (E < a0 || E >= a1 || N < b0 || N >= b1) continue;
        const fx = Math.min(W - 1.001, Math.max(0, (E - a0) * kx - 0.5)), fy = Math.min(H - 1.001, Math.max(0, (b1 - N) * ky - 0.5));
        const ix = fx | 0, iy = fy | 0, u = fx - ix, v = fy - iy, p = (iy * W + ix) * 3, p2 = p + W * 3;
        if (r[p] + r[p + 1] + r[p + 2] === 0) continue;
        for (let k = 0; k < 3; k++) out[q * 3 + k] = (r[p + k] * (1 - u) + r[p + 3 + k] * u) * (1 - v) + (r[p2 + k] * (1 - u) + r[p2 + 3 + k] * u) * v;
        done[q] = 1;
      }
    }
    // Utanför ortofotot: satellitbilden
    let gap = 0;
    for (let q = 0; q < PX * PX; q++) if (!done[q]) {
      gap++;
      const sx = Math.min(sat.info.width - 1, (((i + ((q % PX) + 0.5) / PX) / NX) * sat.info.width) | 0), sy = Math.min(sat.info.height - 1, (((j + (((q / PX) | 0) + 0.5) / PX) / NZ) * sat.info.height) | 0);
      const p = (sy * sat.info.width + sx) * 3; for (let k = 0; k < 3; k++) out[q * 3 + k] = sat.data[p + k];
    }
    const buf = await sharp(out, { raw: { width: PX, height: PX, channels: 3 } }).webp({ quality: 64 }).toBuffer();
    await writeFile(new URL(name, outDir), buf);
    console.log(`  ${name} ${(buf.length / 1e6).toFixed(2)} MB${gap ? `, ${Math.round((gap / PX / PX) * 100)} % satellit` : ''}`);
  }
  const W = 4096, w = W / NX, H = Math.round((W * ortho.sz) / ortho.sx), ys = [...Array(NZ + 1)].map((_, j) => Math.round((j * H) / NZ));
  const comp = [];
  for (const [i, j, name] of names) comp.push({ left: i * w, top: ys[j], input: await sharp(await readFile(new URL(name, outDir))).resize(w, ys[j + 1] - ys[j], { fit: 'fill' }).toBuffer() });
  await writeFile(new URL('base.webp', outDir), await sharp({ create: { width: W, height: H, channels: 3, background: '#777' } }).composite(comp).webp({ quality: 78 }).toBuffer());
  return meta;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  await import('./lm-login.mjs');
  const f = new URL('../data/umea.json', import.meta.url), d = JSON.parse(await readFile(f, 'utf8'));
  const m = await buildLmOrtho({ ORIGIN: d.origin, ortho: d.ortho, outDir: new URL('../data/ortho/', import.meta.url) });
  if (m) { d.ortho2 = m; await writeFile(f, JSON.stringify(d)); }
}
